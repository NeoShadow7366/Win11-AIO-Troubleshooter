use serde::Serialize;
use std::os::windows::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::time::Duration;
use winreg::enums::{HKEY_CURRENT_USER, KEY_READ};
use winreg::RegKey;

use crate::utils::powershell::{
    run_powershell, run_powershell_env, run_powershell_env_with_timeout,
};

/// Parse and validate a Windows drive letter (`"C"`, `"C:"`, `"C:\\"`, `"d:/"` -> `'C'` / `'D'`).
/// Rejects empty strings, digits, punctuation, multi-letter words, and relative/UNC paths.
fn parse_drive_letter(s: &str) -> Result<char, String> {
    let trimmed = s.trim().trim_end_matches(['\\', '/']);
    let letter_str = trimmed.strip_suffix(':').unwrap_or(trimmed);
    let mut chars = letter_str.chars();
    match (chars.next(), chars.next()) {
        (Some(c), None) if c.is_ascii_alphabetic() => Ok(c.to_ascii_uppercase()),
        _ => Err(format!(
            "Invalid drive letter '{}': expected an ASCII drive letter A-Z.",
            s
        )),
    }
}

/// Resolve the OS `%SystemDrive%` drive letter (defaults to `'C'` if unset or malformed).
fn system_drive_letter_from_env(val: Option<&str>) -> char {
    val.and_then(|v| parse_drive_letter(v).ok()).unwrap_or('C')
}

fn get_system_drive_letter() -> char {
    let env_val = std::env::var("SystemDrive").ok();
    system_drive_letter_from_env(env_val.as_deref())
}

fn ensure_not_system_drive(letter: char, system_letter: char) -> Result<(), String> {
    if letter.eq_ignore_ascii_case(&system_letter) {
        Err(format!(
            "Refusing destructive operation on system drive '{}:' (%SystemDrive%).",
            letter.to_ascii_uppercase()
        ))
    } else {
        Ok(())
    }
}

// ─── Structs ───────────────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
pub struct PartitionInfo {
    pub partition_number: u32,
    pub drive_letter: Option<String>,
    pub size_bytes: u64,
    pub offset_bytes: u64,
    pub type_name: String,
    pub gpt_type: String,
    pub is_active: bool,
    pub is_boot: bool,
    pub is_system: bool,
    pub is_hidden: bool,
    pub disk_number: u32,
    pub access_paths: Vec<String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct PhysicalDiskLayout {
    pub disk_number: u32,
    pub friendly_name: String,
    pub media_type: String,
    pub bus_type: String,
    pub size_bytes: u64,
    pub partition_style: String,
    pub is_offline: bool,
    pub is_read_only: bool,
    pub health_status: String,
    pub serial_number: String,
    pub firmware_version: String,
    pub partitions: Vec<PartitionInfo>,
}

#[derive(Debug, Serialize, Clone)]
pub struct CleanupTarget {
    pub id: String,
    pub name: String,
    pub size_bytes: u64,
    pub description: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct OptimizeStatus {
    pub drive_letter: String,
    pub media_type: String,
    pub last_optimized: String,
    pub current_status: String,
    pub fragment_percent: Option<f64>,
}

#[derive(Debug, Serialize, Clone)]
pub struct ErrorCheckResult {
    pub drive_letter: String,
    pub status: String,
    pub details: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct BitLockerStatus {
    pub drive_letter: String,
    pub protection_status: String,
    pub encryption_method: String,
    pub volume_status: String,
    pub lock_status: String,
    pub key_protectors: Vec<String>,
    pub encryption_percentage: f64,
}

#[derive(Debug, Serialize, Clone)]
pub struct StorageSenseConfig {
    pub enabled: bool,
    pub run_frequency_days: u32,
    pub delete_temp_files: bool,
    pub delete_recycle_bin_days: u32,
    pub delete_downloads_days: u32,
}

#[derive(Debug, Serialize, Clone)]
pub struct DiskQuotaEntry {
    pub user: String,
    pub used_bytes: u64,
    pub limit_bytes: u64,
    pub warning_bytes: u64,
    pub status: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct ShadowCopy {
    pub id: String,
    pub volume: String,
    pub creation_time: String,
    pub size_bytes: u64,
    pub provider: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct StorageBreakdownCategory {
    pub category: String,
    pub size_bytes: u64,
    pub file_count: u64,
    pub description: String,
}

/// Ensure a JSON value is always an array (handles PowerShell single-object output).
fn ensure_array(val: serde_json::Value) -> Vec<serde_json::Value> {
    match val {
        serde_json::Value::Array(arr) => arr,
        serde_json::Value::Null => Vec::new(),
        other => vec![other],
    }
}

/// Calculate directory size recursively with a depth limit.
const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0400;

/// Calculate recursive directory size and file count in a single pass with a depth limit,
/// skipping NTFS junctions/reparse points to avoid loops or double-counting.
fn calc_dir_size_and_count(path: &Path, current_depth: u32, max_depth: u32) -> (u64, u64) {
    if current_depth > max_depth {
        return (0, 0);
    }

    let read_dir = match std::fs::read_dir(path) {
        Ok(rd) => rd,
        Err(_) => return (0, 0),
    };

    let mut total_bytes: u64 = 0;
    let mut total_files: u64 = 0;
    for entry in read_dir {
        let entry = match entry {
            Ok(e) => e,
            Err(_) => continue,
        };
        let entry_path = entry.path();
        let meta = match std::fs::symlink_metadata(&entry_path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        if (meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT) != 0 {
            continue;
        }
        if meta.is_dir() {
            let (sub_bytes, sub_files) =
                calc_dir_size_and_count(&entry_path, current_depth + 1, max_depth);
            total_bytes = total_bytes.saturating_add(sub_bytes);
            total_files = total_files.saturating_add(sub_files);
        } else {
            total_bytes = total_bytes.saturating_add(meta.len());
            total_files = total_files.saturating_add(1);
        }
    }
    (total_bytes, total_files)
}

/// Get total used bytes on a drive using sysinfo Disks API.
fn fs2_total_used(path: &Path) -> Result<u64, String> {
    use sysinfo::Disks;

    let disks = Disks::new_with_refreshed_list();
    let path_str = path.to_string_lossy().to_uppercase();

    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_uppercase();
        if path_str.starts_with(&mount) || mount.starts_with(&path_str) {
            let total = disk.total_space();
            let available = disk.available_space();
            return Ok(total.saturating_sub(available));
        }
    }

    Err("Disk not found".to_string())
}

// ─── Commands ──────────────────────────────────────────────────────────────────

/// Get physical disk layout with partitions for all installed disks.
#[tauri::command]
pub async fn get_physical_disks() -> Result<Vec<PhysicalDiskLayout>, String> {
    let ps_script = r#"
$disks = Get-PhysicalDisk | ForEach-Object {
    $disk = $_
    $diskNumber = $disk.DeviceId
    $diskInfo = Get-Disk -Number $diskNumber
    $partitions = Get-Partition -DiskNumber $diskNumber -ErrorAction SilentlyContinue | ForEach-Object {
        [PSCustomObject]@{
            PartitionNumber = $_.PartitionNumber
            DriveLetter = if ($_.DriveLetter) { [string]$_.DriveLetter } else { $null }
            SizeBytes = $_.Size
            OffsetBytes = $_.Offset
            TypeName = $_.Type
            GptType = if ($_.GptType) { $_.GptType } else { '' }
            IsActive = $_.IsActive
            IsBoot = $_.IsBoot
            IsSystem = $_.IsSystem
            IsHidden = $_.IsHidden
            DiskNumber = [int]$diskNumber
            AccessPaths = @($_.AccessPaths | Where-Object { $_ })
        }
    }
    [PSCustomObject]@{
        DiskNumber = [int]$diskNumber
        FriendlyName = $disk.FriendlyName
        MediaType = [string]$disk.MediaType
        BusType = [string]$disk.BusType
        SizeBytes = $disk.Size
        PartitionStyle = [string]$diskInfo.PartitionStyle
        IsOffline = $diskInfo.IsOffline
        IsReadOnly = $diskInfo.IsReadOnly
        HealthStatus = [string]$disk.HealthStatus
        SerialNumber = if ($disk.SerialNumber) { $disk.SerialNumber.Trim() } else { '' }
        FirmwareVersion = if ($disk.FirmwareVersion) { $disk.FirmwareVersion.Trim() } else { '' }
        Partitions = @($partitions)
    }
}
$disks | ConvertTo-Json -Depth 4
"#;

    let stdout = tokio::task::spawn_blocking(move || run_powershell(ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

    if stdout.is_empty() {
        return Ok(Vec::new());
    }

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Failed to parse disk data: {}. Output: {}", e, stdout))?;

    let disks = ensure_array(json);
    let mut results = Vec::new();

    for d in &disks {
        let partitions_raw = ensure_array(d["Partitions"].clone());
        let mut partitions = Vec::new();

        for p in &partitions_raw {
            let access_paths: Vec<String> = match p["AccessPaths"].as_array() {
                Some(arr) => arr
                    .iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect(),
                None => Vec::new(),
            };

            partitions.push(PartitionInfo {
                partition_number: p["PartitionNumber"].as_u64().unwrap_or(0) as u32,
                drive_letter: p["DriveLetter"].as_str().map(|s| s.to_string()),
                size_bytes: p["SizeBytes"].as_u64().unwrap_or(0),
                offset_bytes: p["OffsetBytes"].as_u64().unwrap_or(0),
                type_name: p["TypeName"].as_str().unwrap_or("").to_string(),
                gpt_type: p["GptType"].as_str().unwrap_or("").to_string(),
                is_active: p["IsActive"].as_bool().unwrap_or(false),
                is_boot: p["IsBoot"].as_bool().unwrap_or(false),
                is_system: p["IsSystem"].as_bool().unwrap_or(false),
                is_hidden: p["IsHidden"].as_bool().unwrap_or(false),
                disk_number: p["DiskNumber"].as_u64().unwrap_or(0) as u32,
                access_paths,
            });
        }

        results.push(PhysicalDiskLayout {
            disk_number: d["DiskNumber"].as_u64().unwrap_or(0) as u32,
            friendly_name: d["FriendlyName"].as_str().unwrap_or("Unknown").to_string(),
            media_type: d["MediaType"].as_str().unwrap_or("Unknown").to_string(),
            bus_type: d["BusType"].as_str().unwrap_or("Unknown").to_string(),
            size_bytes: d["SizeBytes"].as_u64().unwrap_or(0),
            partition_style: d["PartitionStyle"].as_str().unwrap_or("Unknown").to_string(),
            is_offline: d["IsOffline"].as_bool().unwrap_or(false),
            is_read_only: d["IsReadOnly"].as_bool().unwrap_or(false),
            health_status: d["HealthStatus"].as_str().unwrap_or("Unknown").to_string(),
            serial_number: d["SerialNumber"].as_str().unwrap_or("").to_string(),
            firmware_version: d["FirmwareVersion"].as_str().unwrap_or("").to_string(),
            partitions,
        });
    }

    Ok(results)
}

/// Rescan/refresh host storage cache to detect newly attached disks.
#[tauri::command]
pub async fn rescan_disks() -> Result<String, String> {
    tokio::task::spawn_blocking(|| run_powershell("Update-HostStorageCache; 'OK'"))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Get disk cleanup targets with estimated recoverable space.
#[tauri::command]
pub async fn get_cleanup_targets(drive: String) -> Result<Vec<CleanupTarget>, String> {
    let letter = parse_drive_letter(&drive)?;

    let ps_script = format!(
        r#"
$targets = @()

# Temp files
$tempPath = $env:TEMP
$tempSize = 0
if (Test-Path $tempPath) {{
    $tempSize = (Get-ChildItem -Path $tempPath -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum -ErrorAction SilentlyContinue).Sum
    if (-not $tempSize) {{ $tempSize = 0 }}
}}
$targets += [PSCustomObject]@{{ Id='temp'; Name='Temporary Files'; SizeBytes=[long]$tempSize; Description='User temp files in %TEMP%' }}

# Windows Temp
$winTempPath = '{drive}:\Windows\Temp'
$winTempSize = 0
if (Test-Path $winTempPath) {{
    $winTempSize = (Get-ChildItem -Path $winTempPath -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum -ErrorAction SilentlyContinue).Sum
    if (-not $winTempSize) {{ $winTempSize = 0 }}
}}
$targets += [PSCustomObject]@{{ Id='win_temp'; Name='Windows Temp'; SizeBytes=[long]$winTempSize; Description='System temp files in Windows\Temp' }}

# Recycle Bin
$rbSize = 0
try {{
    $shell = New-Object -ComObject Shell.Application
    $rb = $shell.NameSpace(0xa)
    if ($rb) {{
        $rbSize = ($rb.Items() | Measure-Object -Property Size -Sum -ErrorAction SilentlyContinue).Sum
        if (-not $rbSize) {{ $rbSize = 0 }}
    }}
}} catch {{ $rbSize = 0 }}
$targets += [PSCustomObject]@{{ Id='recycle_bin'; Name='Recycle Bin'; SizeBytes=[long]$rbSize; Description='Deleted files in the Recycle Bin' }}

# Thumbnails
$thumbPath = "$env:LOCALAPPDATA\Microsoft\Windows\Explorer"
$thumbSize = 0
if (Test-Path $thumbPath) {{
    $thumbSize = (Get-ChildItem -Path $thumbPath -Filter 'thumbcache_*.db' -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum -ErrorAction SilentlyContinue).Sum
    if (-not $thumbSize) {{ $thumbSize = 0 }}
}}
$targets += [PSCustomObject]@{{ Id='thumbnails'; Name='Thumbnail Cache'; SizeBytes=[long]$thumbSize; Description='Windows Explorer thumbnail cache files' }}

# Windows Update
$wuPath = '{drive}:\Windows\SoftwareDistribution\Download'
$wuSize = 0
if (Test-Path $wuPath) {{
    $wuSize = (Get-ChildItem -Path $wuPath -Recurse -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum -ErrorAction SilentlyContinue).Sum
    if (-not $wuSize) {{ $wuSize = 0 }}
}}
$targets += [PSCustomObject]@{{ Id='win_update'; Name='Windows Update Cache'; SizeBytes=[long]$wuSize; Description='Downloaded Windows Update files' }}

$targets | ConvertTo-Json -Depth 2
"#,
        drive = letter
    );

    let stdout = tokio::task::spawn_blocking(move || run_powershell(&ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

    if stdout.is_empty() {
        return Ok(Vec::new());
    }

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Failed to parse cleanup targets: {}. Output: {}", e, stdout))?;

    let items = ensure_array(json);
    let mut results = Vec::new();

    for item in &items {
        results.push(CleanupTarget {
            id: item["Id"].as_str().unwrap_or("").to_string(),
            name: item["Name"].as_str().unwrap_or("").to_string(),
            size_bytes: item["SizeBytes"].as_u64().unwrap_or(0),
            description: item["Description"].as_str().unwrap_or("").to_string(),
        });
    }

    Ok(results)
}

/// Run disk cleanup for the specified target IDs.
#[tauri::command]
pub async fn run_cleanup(drive: String, targets: Vec<String>) -> Result<String, String> {
    let letter = parse_drive_letter(&drive)?;

    let mut script_parts: Vec<String> = Vec::new();
    script_parts.push("$cleaned = @()".to_string());

    for target in &targets {
        match target.as_str() {
            "temp" => {
                script_parts.push(
                    "try { if (Test-Path -LiteralPath $env:TEMP) { Get-ChildItem -LiteralPath $env:TEMP -Force -ErrorAction SilentlyContinue | Where-Object { -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue } }; $cleaned += 'Temporary Files' } catch {}".to_string()
                );
            }
            "win_temp" => {
                script_parts.push(format!(
                    "try {{ $d = '{}:\\Windows\\Temp'; if (Test-Path -LiteralPath $d) {{ Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue | Where-Object {{ -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) }} | ForEach-Object {{ Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }} }}; $cleaned += 'Windows Temp' }} catch {{}}",
                    letter
                ));
            }
            "recycle_bin" => {
                script_parts.push(
                    "try { Clear-RecycleBin -Force -ErrorAction SilentlyContinue; $cleaned += 'Recycle Bin' } catch {}".to_string()
                );
            }
            "thumbnails" => {
                script_parts.push(
                    "try { Remove-Item -Path \"$env:LOCALAPPDATA\\Microsoft\\Windows\\Explorer\\thumbcache_*.db\" -Force -ErrorAction SilentlyContinue; $cleaned += 'Thumbnail Cache' } catch {}".to_string()
                );
            }
            "win_update" => {
                script_parts.push(format!(
                    "try {{ Stop-Service wuauserv -Force -ErrorAction SilentlyContinue; $d = '{}:\\Windows\\SoftwareDistribution\\Download'; if (Test-Path -LiteralPath $d) {{ Get-ChildItem -LiteralPath $d -Force -ErrorAction SilentlyContinue | Where-Object {{ -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) }} | ForEach-Object {{ Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }} }}; Start-Service wuauserv -ErrorAction SilentlyContinue; $cleaned += 'Windows Update Cache' }} catch {{}}",
                    letter
                ));
            }
            _ => {}
        }
    }

    script_parts.push(
        "if ($cleaned.Count -gt 0) { 'Cleaned: ' + ($cleaned -join ', ') } else { 'No targets cleaned' }"
            .to_string(),
    );

    let ps_script = script_parts.join("\n");

    tokio::task::spawn_blocking(move || run_powershell(&ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Get optimization status for fixed drives.
#[tauri::command]
pub async fn get_optimize_status(_drive: String) -> Result<Vec<OptimizeStatus>, String> {

    let ps_script = r#"
Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' } | ForEach-Object {
    $letter = $_.DriveLetter
    $mediaType = 'Unknown'
    try {
        $partition = Get-Partition -DriveLetter $letter -ErrorAction SilentlyContinue
        if ($partition) {
            $pd = Get-PhysicalDisk -ErrorAction SilentlyContinue | Where-Object { $_.DeviceId -eq $partition.DiskNumber }
            if ($pd) { $mediaType = [string]$pd.MediaType }
        }
    } catch {}
    [PSCustomObject]@{
        DriveLetter = [string]$letter
        MediaType = $mediaType
        LastOptimized = ''
        CurrentStatus = if ($_.HealthStatus -eq 'Healthy') { 'OK' } else { [string]$_.HealthStatus }
        FragmentPercent = $null
    }
} | ConvertTo-Json -Depth 2
"#;

    let stdout = tokio::task::spawn_blocking(move || run_powershell(ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

    if stdout.is_empty() {
        return Ok(Vec::new());
    }

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Failed to parse optimize status: {}. Output: {}", e, stdout))?;

    let items = ensure_array(json);
    let mut results = Vec::new();

    for item in &items {
        results.push(OptimizeStatus {
            drive_letter: item["DriveLetter"].as_str().unwrap_or("").to_string(),
            media_type: item["MediaType"].as_str().unwrap_or("Unknown").to_string(),
            last_optimized: item["LastOptimized"].as_str().unwrap_or("").to_string(),
            current_status: item["CurrentStatus"].as_str().unwrap_or("Unknown").to_string(),
            fragment_percent: item["FragmentPercent"].as_f64(),
        });
    }

    Ok(results)
}

/// Run drive optimization (defrag for HDD, TRIM for SSD).
#[tauri::command]
pub async fn run_optimize(drive: String) -> Result<String, String> {
    let letter = parse_drive_letter(&drive)?;

    let ps_script = format!(
        "Optimize-Volume -DriveLetter '{}' -Verbose 4>&1 | Out-String",
        letter
    );

    tokio::task::spawn_blocking(move || run_powershell(&ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Run error check (scan or spot-fix) on a volume.
#[tauri::command]
pub async fn run_error_check(drive: String, fix: bool) -> Result<ErrorCheckResult, String> {
    let letter = parse_drive_letter(&drive)?;

    let ps_script = format!(
        r#"
$result = if ({fix}) {{ Repair-Volume -DriveLetter '{letter}' -SpotFix }} else {{ Repair-Volume -DriveLetter '{letter}' -Scan }}
[PSCustomObject]@{{ DriveLetter = '{letter}'; Status = [string]$result; Details = [string]$result }} | ConvertTo-Json
"#,
        fix = if fix { "$true" } else { "$false" },
        letter = letter
    );

    let stdout = tokio::task::spawn_blocking(move || run_powershell(&ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Failed to parse error check result: {}. Output: {}", e, stdout))?;

    Ok(ErrorCheckResult {
        drive_letter: json["DriveLetter"].as_str().unwrap_or("").to_string(),
        status: json["Status"].as_str().unwrap_or("Unknown").to_string(),
        details: json["Details"].as_str().unwrap_or("").to_string(),
    })
}

/// Mount an ISO or VHD/VHDX disk image and return the assigned drive letter.
#[tauri::command]
pub async fn mount_disk_image(path: String) -> Result<String, String> {
    // Validate path: must be a local absolute path with a safe extension
    let p = Path::new(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "iso" | "vhd" | "vhdx") {
        return Err(format!(
            "Invalid image extension '{}'. Only .iso, .vhd, .vhdx are allowed.",
            ext
        ));
    }
    if !p.is_absolute() || path.starts_with(r"\\") {
        return Err("Image path must be an absolute local path (no UNC paths).".to_string());
    }

    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            "Mount-DiskImage -ImagePath $env:AIO_IMG_PATH -PassThru | Get-Volume | Select-Object -ExpandProperty DriveLetter",
            &[("AIO_IMG_PATH", &path)],
        )
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Dismount an ISO or VHD/VHDX disk image.
#[tauri::command]
pub async fn dismount_disk_image(path: String) -> Result<String, String> {
    let p = Path::new(&path);
    let ext = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase())
        .unwrap_or_default();
    if !matches!(ext.as_str(), "iso" | "vhd" | "vhdx") {
        return Err(format!(
            "Invalid image extension '{}'. Only .iso, .vhd, .vhdx are allowed.",
            ext
        ));
    }
    if !p.is_absolute() || path.starts_with(r"\\") {
        return Err("Image path must be an absolute local path (no UNC paths).".to_string());
    }

    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            "Dismount-DiskImage -ImagePath $env:AIO_IMG_PATH; 'OK'",
            &[("AIO_IMG_PATH", &path)],
        )
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Change the drive letter of a partition.
#[tauri::command]
pub async fn change_drive_letter(
    disk_number: u32,
    partition_number: u32,
    new_letter: String,
) -> Result<String, String> {
    let letter = parse_drive_letter(&new_letter)?;
    let sys_letter = get_system_drive_letter();
    ensure_not_system_drive(letter, sys_letter)?;

    let ps_script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$part = Get-Partition -DiskNumber {disk} -PartitionNumber {part} -ErrorAction Stop
if ($part.IsBoot -or $part.IsSystem -or ([string]$part.DriveLetter).ToUpper() -eq '{sys}') {{
    throw "Refusing to change drive letter of a boot, system, or OS partition."
}}
Set-Partition -DiskNumber {disk} -PartitionNumber {part} -NewDriveLetter '{letter}' -ErrorAction Stop
'OK'
"#,
        disk = disk_number,
        part = partition_number,
        sys = sys_letter,
        letter = letter
    );

    tokio::task::spawn_blocking(move || run_powershell(&ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Format a volume with the specified file system and label.
#[tauri::command]
pub async fn format_volume(
    drive_letter: String,
    file_system: String,
    label: String,
    quick: bool,
) -> Result<String, String> {
    // Strict allowlist — prevents injection via file_system parameter
    const ALLOWED_FS: &[&str] = &["NTFS", "FAT32", "exFAT", "ReFS"];
    if !ALLOWED_FS.contains(&file_system.as_str()) {
        return Err(format!(
            "Unsupported file system '{}'. Allowed: NTFS, FAT32, exFAT, ReFS.",
            file_system
        ));
    }

    let letter = parse_drive_letter(&drive_letter)?;
    ensure_not_system_drive(letter, get_system_drive_letter())?;

    let full_flag = if quick { "" } else { " -Full" };
    let mode_label = if quick { "quick" } else { "full" };
    let timeout = if quick {
        Duration::from_secs(60)
    } else {
        Duration::from_secs(3600)
    };

    let ps_script = format!(
        r#"
$ErrorActionPreference = 'Stop'
$part = Get-Partition -DriveLetter '{letter}' -ErrorAction Stop
if ($part.IsBoot -or $part.IsSystem) {{
    throw "Refusing to format a boot or system partition ({letter}:)."
}}
Format-Volume -DriveLetter '{letter}' -FileSystem {fs} -NewFileSystemLabel $env:AIO_LABEL -Confirm:$false{full} -ErrorAction Stop | Out-Null
'Formatted {letter}: as {fs} ({mode})'
"#,
        letter = letter,
        fs = file_system, // safe: validated against ALLOWED_FS above
        full = full_flag,
        mode = mode_label
    );

    tokio::task::spawn_blocking(move || {
        run_powershell_env_with_timeout(&ps_script, &[("AIO_LABEL", &label)], timeout)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get BitLocker encryption status for all volumes.
#[tauri::command]
pub async fn get_bitlocker_status(_drive: String) -> Result<Vec<BitLockerStatus>, String> {

    let ps_script = r#"
try {
    Get-BitLockerVolume -ErrorAction Stop | ForEach-Object {
        [PSCustomObject]@{
            DriveLetter = [string]$_.MountPoint
            ProtectionStatus = [string]$_.ProtectionStatus
            EncryptionMethod = [string]$_.EncryptionMethod
            VolumeStatus = [string]$_.VolumeStatus
            LockStatus = [string]$_.LockStatus
            KeyProtectors = @($_.KeyProtector | ForEach-Object { [string]$_.KeyProtectorType })
            EncryptionPercentage = [double]$_.EncryptionPercentage
        }
    } | ConvertTo-Json -Depth 3
} catch {
    '[]'
}
"#;

    let stdout = tokio::task::spawn_blocking(move || run_powershell(ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

    if stdout.is_empty() || stdout == "[]" {
        return Ok(Vec::new());
    }

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Failed to parse BitLocker status: {}. Output: {}", e, stdout))?;

    let items = ensure_array(json);
    let mut results = Vec::new();

    for item in &items {
        let key_protectors: Vec<String> = match item["KeyProtectors"].as_array() {
            Some(arr) => arr
                .iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect(),
            None => Vec::new(),
        };

        results.push(BitLockerStatus {
            drive_letter: item["DriveLetter"].as_str().unwrap_or("").to_string(),
            protection_status: item["ProtectionStatus"]
                .as_str()
                .unwrap_or("Unknown")
                .to_string(),
            encryption_method: item["EncryptionMethod"]
                .as_str()
                .unwrap_or("None")
                .to_string(),
            volume_status: item["VolumeStatus"]
                .as_str()
                .unwrap_or("Unknown")
                .to_string(),
            lock_status: item["LockStatus"]
                .as_str()
                .unwrap_or("Unknown")
                .to_string(),
            key_protectors,
            encryption_percentage: item["EncryptionPercentage"].as_f64().unwrap_or(0.0),
        });
    }

    Ok(results)
}

/// Get Storage Sense configuration from the registry natively via `winreg`.
#[tauri::command]
pub async fn get_storage_sense_config() -> Result<StorageSenseConfig, String> {
    tokio::task::spawn_blocking(|| {
        const SUBKEY: &str =
            r"Software\Microsoft\Windows\CurrentVersion\StorageSense\Parameters\StoragePolicy";
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(key) = hkcu.open_subkey_with_flags(SUBKEY, KEY_READ) else {
            return Ok(StorageSenseConfig {
                enabled: false,
                run_frequency_days: 0,
                delete_temp_files: false,
                delete_recycle_bin_days: 0,
                delete_downloads_days: 0,
            });
        };

        let enabled = key.get_value::<u32, _>("01").unwrap_or(0) != 0;
        let run_frequency_days = key.get_value::<u32, _>("2048").unwrap_or(0);
        let delete_temp_files = key.get_value::<u32, _>("04").unwrap_or(0) != 0;
        let delete_recycle_bin_days = key.get_value::<u32, _>("08").unwrap_or(0);
        let delete_downloads_days = key.get_value::<u32, _>("32").unwrap_or(0);

        Ok(StorageSenseConfig {
            enabled,
            run_frequency_days,
            delete_temp_files,
            delete_recycle_bin_days,
            delete_downloads_days,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Enable or disable Storage Sense via the registry natively via `winreg`.
#[tauri::command]
pub async fn set_storage_sense_enabled(enabled: bool) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        const SUBKEY: &str =
            r"Software\Microsoft\Windows\CurrentVersion\StorageSense\Parameters\StoragePolicy";
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(SUBKEY)
            .map_err(|e| format!("Failed to open Storage Sense registry key: {}", e))?;
        let val: u32 = if enabled { 1 } else { 0 };
        key.set_value("01", &val)
            .map_err(|e| format!("Failed to update Storage Sense state: {}", e))?;
        Ok("OK".to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get disk quota entries for a drive.
#[tauri::command]
pub async fn get_disk_quotas(drive: String) -> Result<Vec<DiskQuotaEntry>, String> {
    let letter = parse_drive_letter(&drive)?;

    let ps_script = format!(
        r#"
try {{
    $quotas = @()
    $output = fsutil quota query {letter}:\ 2>&1
    if ($LASTEXITCODE -ne 0 -or $output -match 'not enabled' -or $output -match 'are disabled') {{
        '[]'
    }} else {{
        # Parse fsutil output — each user block starts with SID
        $current = $null
        foreach ($line in $output) {{
            $trimmed = $line.Trim()
            if ($trimmed -match '^SID\s*[:=]\s*(.+)') {{
                if ($current) {{ $quotas += $current }}
                $current = [PSCustomObject]@{{ User=$Matches[1]; UsedBytes=0; LimitBytes=0; WarningBytes=0; Status='OK' }}
            }}
            if ($current) {{
                if ($trimmed -match 'Change\s*[:=]\s*(\d+)') {{ $current.WarningBytes = [long]$Matches[1] }}
                if ($trimmed -match 'Limit\s*[:=]\s*(\d+)') {{ $current.LimitBytes = [long]$Matches[1] }}
                if ($trimmed -match 'Used\s*[:=]\s*(\d+)') {{ $current.UsedBytes = [long]$Matches[1] }}
            }}
        }}
        if ($current) {{ $quotas += $current }}
        if ($quotas.Count -eq 0) {{ '[]' }} else {{ $quotas | ConvertTo-Json -Depth 2 }}
    }}
}} catch {{
    '[]'
}}
"#,
        letter = letter
    );

    let stdout = tokio::task::spawn_blocking(move || run_powershell(&ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

    if stdout.is_empty() || stdout == "[]" {
        return Ok(Vec::new());
    }

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Failed to parse disk quotas: {}. Output: {}", e, stdout))?;

    let items = ensure_array(json);
    let mut results = Vec::new();

    for item in &items {
        results.push(DiskQuotaEntry {
            user: item["User"].as_str().unwrap_or("").to_string(),
            used_bytes: item["UsedBytes"].as_u64().unwrap_or(0),
            limit_bytes: item["LimitBytes"].as_u64().unwrap_or(0),
            warning_bytes: item["WarningBytes"].as_u64().unwrap_or(0),
            status: item["Status"].as_str().unwrap_or("OK").to_string(),
        });
    }

    Ok(results)
}

/// Get shadow copies (Volume Shadow Copy Service snapshots).
#[tauri::command]
pub async fn get_shadow_copies(drive: String) -> Result<Vec<ShadowCopy>, String> {
    let letter = parse_drive_letter(&drive)?;

    let ps_script = format!(
        r#"
try {{
    $copies = Get-CimInstance Win32_ShadowCopy -ErrorAction Stop | Where-Object {{
        $_.VolumeName -like '*{letter}*' -or '{letter}' -eq ''
    }} | ForEach-Object {{
        [PSCustomObject]@{{
            Id = $_.ID
            Volume = $_.VolumeName
            CreationTime = $_.InstallDate.ToString('yyyy-MM-dd HH:mm:ss')
            SizeBytes = if ($_.MaximumSize) {{ [long]$_.MaximumSize }} else {{ 0 }}
            Provider = $_.ProviderID
        }}
    }}
    if ($copies) {{ $copies | ConvertTo-Json -Depth 2 }} else {{ '[]' }}
}} catch {{
    '[]'
}}
"#,
        letter = letter
    );

    let stdout = tokio::task::spawn_blocking(move || run_powershell(&ps_script))
        .await
        .map_err(|e| format!("Task join error: {}", e))??;

    if stdout.is_empty() || stdout == "[]" {
        return Ok(Vec::new());
    }

    let json: serde_json::Value = serde_json::from_str(&stdout)
        .map_err(|e| format!("Failed to parse shadow copies: {}. Output: {}", e, stdout))?;

    let items = ensure_array(json);
    let mut results = Vec::new();

    for item in &items {
        results.push(ShadowCopy {
            id: item["Id"].as_str().unwrap_or("").to_string(),
            volume: item["Volume"].as_str().unwrap_or("").to_string(),
            creation_time: item["CreationTime"].as_str().unwrap_or("").to_string(),
            size_bytes: item["SizeBytes"].as_u64().unwrap_or(0),
            provider: item["Provider"].as_str().unwrap_or("").to_string(),
        });
    }

    Ok(results)
}

/// Get full storage breakdown by category for a drive.
#[tauri::command]
pub async fn get_full_storage_breakdown(
    drive: String,
) -> Result<Vec<StorageBreakdownCategory>, String> {
    tokio::task::spawn_blocking(move || {
        let drive_root = if drive.ends_with('\\') || drive.ends_with('/') {
            drive.clone()
        } else {
            format!("{}\\", drive)
        };

        // Category definitions: (category_name, description, list of paths)
        let categories: Vec<(&str, &str, Vec<PathBuf>)> = vec![
            (
                "System",
                "Windows OS and boot files",
                vec![
                    PathBuf::from(format!("{}Windows", drive_root)),
                ],
            ),
            (
                "Apps",
                "Installed applications and program data",
                vec![
                    PathBuf::from(format!("{}Program Files", drive_root)),
                    PathBuf::from(format!("{}Program Files (x86)", drive_root)),
                    PathBuf::from(format!("{}ProgramData", drive_root)),
                ],
            ),
            (
                "Temporary",
                "Temp files and update caches",
                vec![
                    PathBuf::from(format!("{}Windows\\Temp", drive_root)),
                    PathBuf::from(format!("{}Windows\\SoftwareDistribution", drive_root)),
                ],
            ),
            (
                "Documents",
                "User documents across all profiles",
                Vec::new(), // Handled dynamically below
            ),
            (
                "Media",
                "Videos, pictures, and music files",
                Vec::new(), // Handled dynamically below
            ),
        ];

        // Discover user profile directories
        let users_dir = PathBuf::from(format!("{}Users", drive_root));
        let mut doc_paths: Vec<PathBuf> = Vec::new();
        let mut media_paths: Vec<PathBuf> = Vec::new();

        if users_dir.exists() {
            if let Ok(entries) = std::fs::read_dir(&users_dir) {
                for entry in entries.flatten() {
                    if let Ok(meta) = entry.metadata() {
                        if meta.is_dir() {
                            let user_dir = entry.path();
                            let docs = user_dir.join("Documents");
                            if docs.exists() {
                                doc_paths.push(docs);
                            }
                            for sub in &["Videos", "Pictures", "Music"] {
                                let media = user_dir.join(sub);
                                if media.exists() {
                                    media_paths.push(media);
                                }
                            }
                        }
                    }
                }
            }
        }

        let mut results: Vec<StorageBreakdownCategory> = Vec::new();
        let mut accounted: u64 = 0;

        for (cat_name, description, paths) in &categories {
            let actual_paths = match *cat_name {
                "Documents" => &doc_paths,
                "Media" => &media_paths,
                _ => paths,
            };

            let mut total_size: u64 = 0;
            let mut total_files: u64 = 0;

            for p in actual_paths {
                if p.exists() && p.is_dir() {
                    let (bytes, files) = calc_dir_size_and_count(p, 0, 4);
                    total_size = total_size.saturating_add(bytes);
                    total_files = total_files.saturating_add(files);
                }
            }

            accounted += total_size;

            results.push(StorageBreakdownCategory {
                category: cat_name.to_string(),
                size_bytes: total_size,
                file_count: total_files,
                description: description.to_string(),
            });
        }

        // Calculate "Other" as total used minus accounted
        let disk_path = PathBuf::from(&drive_root);
        if let Ok(total_used) = fs2_total_used(&disk_path) {
            let other_size = total_used.saturating_sub(accounted);
            results.push(StorageBreakdownCategory {
                category: "Other".to_string(),
                size_bytes: other_size,
                file_count: 0,
                description: "All other files not categorized above".to_string(),
            });
        }

        results.sort_by_key(|b| std::cmp::Reverse(b.size_bytes));
        Ok(results)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_drive_letter_accepts_valid_and_rejects_invalid() {
        assert_eq!(parse_drive_letter("c").unwrap(), 'C');
        assert_eq!(parse_drive_letter("D:").unwrap(), 'D');
        assert_eq!(parse_drive_letter("e:\\").unwrap(), 'E');
        assert_eq!(parse_drive_letter(" F:/ ").unwrap(), 'F');

        assert!(parse_drive_letter("").is_err());
        assert!(parse_drive_letter("   ").is_err());
        assert!(parse_drive_letter("1:").is_err());
        assert!(parse_drive_letter("CD").is_err());
        assert!(parse_drive_letter(r"C:\Windows").is_err());
        assert!(parse_drive_letter("'; Format-Volume").is_err());
    }

    #[test]
    fn test_system_drive_rejection() {
        assert_eq!(system_drive_letter_from_env(Some("C:")), 'C');
        assert_eq!(system_drive_letter_from_env(Some("d:")), 'D');
        assert_eq!(system_drive_letter_from_env(None), 'C');

        assert!(ensure_not_system_drive('C', 'C').is_err());
        assert!(ensure_not_system_drive('c', 'C').is_err());
        assert!(ensure_not_system_drive('E', 'C').is_ok());
    }

    #[tokio::test]
    async fn test_format_volume_blocks_system_drive_and_empty_drive() {
        let sys_drive = format!("{}:", get_system_drive_letter());
        let res = format_volume(sys_drive, "NTFS".to_string(), "Test".to_string(), true).await;
        assert!(res.is_err());

        let empty_res =
            format_volume("".to_string(), "NTFS".to_string(), "Test".to_string(), true).await;
        assert!(empty_res.is_err());
    }
}
