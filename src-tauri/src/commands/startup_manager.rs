use std::collections::HashMap;
use std::path::{Component, Path};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use winreg::enums::*;
use winreg::{RegKey, RegValue, HKEY};

use crate::utils::cache::TtlCache;
use crate::utils::powershell::{reject_ps_wildcards, run_powershell_env, run_powershell_json};

// Number of 100-nanosecond intervals between 1601-01-01T00:00:00Z and 1970-01-01T00:00:00Z
const EPOCH_DIFF_100NS: u64 = 116_444_736_000_000_000;

const STARTUP_APPROVED_RUN: &str =
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const STARTUP_APPROVED_RUN32: &str =
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32";
const STARTUP_APPROVED_FOLDER: &str =
    r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder";

static BOOT_PERF_CACHE: OnceLock<TtlCache<BootPerformanceSummary>> = OnceLock::new();

fn get_boot_perf_cache() -> &'static TtlCache<BootPerformanceSummary> {
    BOOT_PERF_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(30)))
}

// ─── Public Structs ───

#[derive(Debug, Serialize, Clone)]
pub struct StartupItem {
    pub name: String,
    pub command: Option<String>,
    pub location: String,
    pub source: String, // "Registry", "StartupFolder", "ScheduledTask"
    pub enabled: bool,
    pub publisher: Option<String>,
    pub boot_impact_ms: Option<u64>,
    pub signature_status: Option<String>,
    pub binary_path: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BootDegradationApp {
    pub name: String,
    pub path: String,
    pub degradation_ms: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct BootPerformanceSummary {
    pub last_boot_duration_ms: Option<u64>,
    pub main_path_boot_ms: Option<u64>,
    pub boot_post_boot_ms: Option<u64>,
    pub last_boot_timestamp: Option<String>,
    pub degradation_apps: Vec<BootDegradationApp>,
}

// ─── Deserialization helpers ───

#[derive(Debug, Deserialize)]
struct PsStartupEntry {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "FileName", default)]
    file_name: Option<String>,
    #[serde(alias = "Scope", default)]
    scope: Option<String>,
    #[serde(alias = "Command", default)]
    command: Option<String>,
    #[serde(alias = "Location", default)]
    location: Option<String>,
    #[serde(alias = "LegacyDisabled", default)]
    legacy_disabled: Option<bool>,
    #[serde(alias = "Publisher", default)]
    publisher: Option<String>,
    #[serde(alias = "SignatureStatus", default)]
    signature_status: Option<String>,
    #[serde(alias = "BinaryPath", default)]
    binary_path: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PsScheduledTaskItem {
    #[serde(alias = "TaskName", default)]
    task_name: Option<String>,
    #[serde(alias = "Command", default)]
    command: Option<String>,
    #[serde(alias = "TaskPath", default)]
    task_path: Option<String>,
    #[serde(alias = "State", default)]
    state: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct PsBootPerfApp {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Path", default)]
    path: Option<String>,
    #[serde(alias = "DegradationMs", default)]
    degradation_ms: Option<u64>,
}

#[derive(Debug, Deserialize, Default)]
struct PsBootPerfSummary {
    #[serde(alias = "LastBootDurationMs", default)]
    last_boot_duration_ms: Option<u64>,
    #[serde(alias = "MainPathBootMs", default)]
    main_path_boot_ms: Option<u64>,
    #[serde(alias = "BootPostBootMs", default)]
    boot_post_boot_ms: Option<u64>,
    #[serde(alias = "LastBootTimestamp", default)]
    last_boot_timestamp: Option<String>,
    #[serde(alias = "Apps", default)]
    apps: Vec<PsBootPerfApp>,
}

// ─── StartupApproved 12-byte Binary Helpers ───

/// Decode a Windows `StartupApproved` binary registry value.
/// In Windows' 12-byte `StartupApproved` format:
/// - `bytes[0]` odd (`0x01`, `0x03`, `0x05`, ...) -> **Disabled** (`false`)
/// - `bytes[0]` even (`0x02`, `0x06`, ...) or absent/empty -> **Enabled** (`true`)
fn decode_startup_approved_enabled(bytes: &[u8]) -> bool {
    match bytes.first() {
        Some(&flag) => (flag & 1) == 0,
        None => true,
    }
}

/// Encode a 12-byte Windows `StartupApproved` binary registry value matching Task Manager.
/// - Enabled: `[0x02, 0,0,0, 0,0,0,0, 0,0,0,0]`
/// - Disabled: `[0x03, 0,0,0, <8-byte Win32 FILETIME little-endian>]`
fn encode_startup_approved_value(enabled: bool, filetime_100ns: u64) -> [u8; 12] {
    let mut buf = [0u8; 12];
    if enabled {
        buf[0] = 0x02;
    } else {
        buf[0] = 0x03;
        buf[4..12].copy_from_slice(&filetime_100ns.to_le_bytes());
    }
    buf
}

fn current_win32_filetime() -> u64 {
    let dur = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let unix_100ns = dur
        .as_secs()
        .saturating_mul(10_000_000)
        .saturating_add(u64::from(dur.subsec_nanos() / 100));
    EPOCH_DIFF_100NS.saturating_add(unix_100ns)
}

fn read_startup_approved_map(hive: HKEY, subkey: &str) -> HashMap<String, bool> {
    let mut map = HashMap::new();
    let root = RegKey::predef(hive);
    if let Ok(key) = root.open_subkey_with_flags(subkey, KEY_READ) {
        for (name, val) in key.enum_values().flatten() {
            let is_enabled = decode_startup_approved_enabled(&val.bytes);
            map.insert(name.to_lowercase(), is_enabled);
        }
    }
    map
}

// ─── Location Validation Helpers ───

const ALLOWED_REGISTRY_RUN_PREFIXES: &[&str] = &[
    r"hklm:\software\microsoft\windows\currentversion\run",
    r"hklm:\software\microsoft\windows\currentversion\runonce",
    r"hklm:\software\wow6432node\microsoft\windows\currentversion\run",
    r"hklm:\software\wow6432node\microsoft\windows\currentversion\runonce",
    r"hkcu:\software\microsoft\windows\currentversion\run",
    r"hkcu:\software\microsoft\windows\currentversion\runonce",
    r"hkcu:\software\wow6432node\microsoft\windows\currentversion\run",
    r"hkcu:\software\wow6432node\microsoft\windows\currentversion\runonce",
];

fn validate_registry_startup_location(location: &str) -> Result<(), String> {
    let norm = location
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();

    let allowed = ALLOWED_REGISTRY_RUN_PREFIXES
        .iter()
        .any(|prefix| norm == *prefix || norm.starts_with(&format!("{}\\", prefix)));

    if allowed {
        Ok(())
    } else {
        Err(format!(
            "Disallowed startup registry location '{}': must be a standard Run/RunOnce key.",
            location
        ))
    }
}

fn parse_registry_run_location(location: &str) -> Result<(HKEY, String, &'static str), String> {
    validate_registry_startup_location(location)?;
    let trimmed = location.trim().replace('/', "\\");
    let head = trimmed
        .get(..6)
        .ok_or_else(|| format!("Invalid registry startup location '{}'", location))?;

    let hive = if head.eq_ignore_ascii_case("hklm:\\") {
        HKEY_LOCAL_MACHINE
    } else if head.eq_ignore_ascii_case("hkcu:\\") {
        HKEY_CURRENT_USER
    } else {
        return Err(format!(
            "Unsupported startup registry hive in '{}'",
            location
        ));
    };

    let subkey = trimmed[6..].trim_end_matches('\\').to_string();
    let approved_subkey = if subkey.to_ascii_lowercase().contains(r"wow6432node\") {
        STARTUP_APPROVED_RUN32
    } else {
        STARTUP_APPROVED_RUN
    };

    Ok((hive, subkey, approved_subkey))
}

fn validate_startup_folder_location(location: &str) -> Result<(), String> {
    let trimmed = location.trim();
    if trimmed.is_empty() {
        return Err("Startup folder location cannot be empty.".to_string());
    }
    let path = Path::new(trimmed);
    if path.components().any(|c| matches!(c, Component::ParentDir)) {
        return Err(
            "Startup folder location must not contain parent traversal ('..').".to_string(),
        );
    }

    let norm = trimmed
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();

    let mut allowed_roots = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        if !appdata.trim().is_empty() {
            allowed_roots.push(format!(
                r"{}\microsoft\windows\start menu\programs\startup",
                appdata
                    .trim()
                    .replace('/', "\\")
                    .trim_end_matches('\\')
                    .to_ascii_lowercase()
            ));
        }
    }
    let prog_data = std::env::var("ProgramData")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| r"C:\ProgramData".to_string());
    allowed_roots.push(format!(
        r"{}\microsoft\windows\start menu\programs\startup",
        prog_data
            .trim()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase()
    ));

    let allowed = allowed_roots
        .iter()
        .any(|root| norm == *root || norm.starts_with(&format!("{}\\", root)));

    if allowed {
        Ok(())
    } else {
        Err(format!(
            "Disallowed Startup folder path '{}': must be inside user or common Startup directory.",
            location
        ))
    }
}

fn is_common_startup_folder(location: &str) -> bool {
    let prog_data = std::env::var("ProgramData")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| r"C:\ProgramData".to_string());
    let common_root = format!(
        r"{}\microsoft\windows\start menu\programs\startup",
        prog_data
            .trim()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase()
    );
    let norm = location
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();
    norm == common_root || norm.starts_with(&format!("{}\\", common_root))
}

// ─── Boot Impact Matching Helpers ───

fn extract_exe_filename_lower(path_or_cmd: &str) -> Option<String> {
    let trimmed = path_or_cmd.trim().trim_matches('"');
    if trimmed.is_empty() {
        return None;
    }
    let normalized = trimmed.replace('/', "\\");
    // If command string has arguments after `.exe`, isolate up to `.exe`
    let lower = normalized.to_lowercase();
    let slice = if let Some(idx) = lower.find(".exe") {
        &lower[..idx + 4]
    } else {
        lower.as_str()
    };
    let file_name = slice.rsplit('\\').next()?.trim();
    if file_name.is_empty() {
        None
    } else {
        Some(file_name.to_string())
    }
}

fn find_boot_impact_ms(item: &StartupItem, apps: &[BootDegradationApp]) -> Option<u64> {
    if apps.is_empty() {
        return None;
    }

    let item_exe = item
        .binary_path
        .as_deref()
        .and_then(extract_exe_filename_lower)
        .or_else(|| item.command.as_deref().and_then(extract_exe_filename_lower));

    let item_name_stem = item
        .name
        .trim()
        .to_lowercase()
        .strip_suffix(".exe")
        .map(str::to_string)
        .unwrap_or_else(|| item.name.trim().to_lowercase());

    for app in apps {
        let app_exe = extract_exe_filename_lower(&app.path)
            .or_else(|| extract_exe_filename_lower(&app.name));
        if let (Some(ref i_exe), Some(ref a_exe)) = (&item_exe, &app_exe) {
            if i_exe == a_exe {
                return Some(app.degradation_ms);
            }
        }

        let app_stem = app
            .name
            .trim()
            .to_lowercase()
            .strip_suffix(".exe")
            .map(str::to_string)
            .unwrap_or_else(|| app.name.trim().to_lowercase());

        if !item_name_stem.is_empty() && item_name_stem == app_stem {
            return Some(app.degradation_ms);
        }
    }

    None
}

// ─── Boot Performance Query (Event ID 100 & 101) ───

fn query_boot_performance_sync() -> BootPerformanceSummary {
    if let Some(cached) = get_boot_perf_cache().get() {
        return cached;
    }

    let script = r#"
$out = [PSCustomObject]@{
    LastBootDurationMs = $null
    MainPathBootMs = $null
    BootPostBootMs = $null
    LastBootTimestamp = $null
    Apps = @()
}
try {
    $ev100 = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Diagnostics-Performance/Operational'; Id = 100 } -MaxEvents 1 -ErrorAction SilentlyContinue
    if ($ev100) {
        $xml = [xml]$ev100.ToXml()
        $data = @{}
        foreach ($d in $xml.Event.EventData.Data) {
            if ($null -ne $d.Name) { $data[$d.Name] = $d.'#text' }
        }
        if ($data['BootTime']) { $out.LastBootDurationMs = [uint64]$data['BootTime'] }
        if ($data['MainPathBootTime']) { $out.MainPathBootMs = [uint64]$data['MainPathBootTime'] }
        if ($data['BootPostBootTime']) { $out.BootPostBootMs = [uint64]$data['BootPostBootTime'] }
        if ($ev100.TimeCreated) { $out.LastBootTimestamp = $ev100.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss') }
    }
} catch {}
try {
    $ev101s = Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-Diagnostics-Performance/Operational'; Id = 101 } -MaxEvents 25 -ErrorAction SilentlyContinue
    $seen = @{}
    $apps = @()
    foreach ($ev in @($ev101s)) {
        if ($null -eq $ev) { continue }
        $xml = [xml]$ev.ToXml()
        $data = @{}
        foreach ($d in $xml.Event.EventData.Data) {
            if ($null -ne $d.Name) { $data[$d.Name] = $d.'#text' }
        }
        $rawName = if ($data['FriendlyName']) { $data['FriendlyName'] } elseif ($data['Name']) { $data['Name'] } else { '' }
        $exeName = if ($data['Name']) { $data['Name'] } else { $rawName }
        $path = if ($data['Path']) { $data['Path'] } else { $exeName }
        $deg = [uint64]0
        if ($data['DegradationTime'] -and ([uint64]$data['DegradationTime'] -gt 0)) {
            $deg = [uint64]$data['DegradationTime']
        } elseif ($data['TotalTime']) {
            $deg = [uint64]$data['TotalTime']
        }
        $key = ($exeName + '|' + $path).ToLowerInvariant()
        if ($rawName -and $deg -gt 0 -and -not $seen.ContainsKey($key)) {
            $seen[$key] = $true
            $apps += [PSCustomObject]@{
                Name = $rawName
                Path = $path
                DegradationMs = $deg
            }
        }
    }
    $out.Apps = $apps
} catch {}
$out | ConvertTo-Json -Depth 4 -Compress
"#;

    let raw: PsBootPerfSummary = run_powershell_json(script).unwrap_or_default();
    let degradation_apps = raw
        .apps
        .into_iter()
        .filter_map(|a| {
            let name = a.name?.trim().to_string();
            let deg = a.degradation_ms?;
            if name.is_empty() || deg == 0 {
                return None;
            }
            Some(BootDegradationApp {
                path: a.path.unwrap_or_else(|| name.clone()),
                name,
                degradation_ms: deg,
            })
        })
        .collect();

    let summary = BootPerformanceSummary {
        last_boot_duration_ms: raw.last_boot_duration_ms,
        main_path_boot_ms: raw.main_path_boot_ms,
        boot_post_boot_ms: raw.boot_post_boot_ms,
        last_boot_timestamp: raw.last_boot_timestamp.filter(|s| !s.is_empty()),
        degradation_apps,
    };

    get_boot_perf_cache().set(summary.clone());
    summary
}

// ─── Commands ───

/// Read Windows Diagnostics-Performance Event ID 100 (boot duration) and Event ID 101 (degradation apps).
#[tauri::command]
pub async fn get_boot_performance() -> Result<BootPerformanceSummary, String> {
    tokio::task::spawn_blocking(|| Ok(query_boot_performance_sync()))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// List all startup items from Registry, Startup Folder, and Scheduled Tasks (logon triggers).
#[tauri::command]
pub async fn get_startup_items() -> Result<Vec<StartupItem>, String> {
    tokio::task::spawn_blocking(|| {
        let mut items = Vec::new();

        // 1. Registry Run & WOW6432Node\Run keys + winreg StartupApproved\Run & Run32
        if let Ok(reg_items) = get_registry_startup() {
            items.extend(reg_items);
        }

        // 2. Startup Folder + winreg StartupApproved\StartupFolder
        if let Ok(folder_items) = get_startup_folder() {
            items.extend(folder_items);
        }

        // 3. Scheduled Tasks with logon triggers
        if let Ok(task_items) = get_scheduled_tasks() {
            items.extend(task_items);
        }

        // 4. Merge Diagnostics-Performance Event 101 boot impact ms onto matching startup items
        let boot_perf = query_boot_performance_sync();
        if !boot_perf.degradation_apps.is_empty() {
            for item in &mut items {
                item.boot_impact_ms = find_boot_impact_ms(item, &boot_perf.degradation_apps);
            }
        }

        // Sort by name
        items.sort_by_key(|a| a.name.to_lowercase());

        Ok(items)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Toggle a startup item on or off.
#[tauri::command]
pub async fn toggle_startup_item(
    name: String,
    source: String,
    location: String,
    enabled: bool,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || match source.as_str() {
        "Registry" => toggle_registry_item(&name, &location, enabled),
        "StartupFolder" => toggle_folder_item(&name, &location, enabled),
        "ScheduledTask" => toggle_scheduled_task(&name, &location, enabled),
        _ => Err(format!("Unknown source: {}", source)),
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

// ─── Registry Startup (StartupApproved + Publisher + Authenticode inline) ───

fn get_registry_startup() -> Result<Vec<StartupItem>, String> {
    let hklm_run_approved = read_startup_approved_map(HKEY_LOCAL_MACHINE, STARTUP_APPROVED_RUN);
    let hklm_run32_approved = read_startup_approved_map(HKEY_LOCAL_MACHINE, STARTUP_APPROVED_RUN32);
    let hkcu_run_approved = read_startup_approved_map(HKEY_CURRENT_USER, STARTUP_APPROVED_RUN);
    let hkcu_run32_approved = read_startup_approved_map(HKEY_CURRENT_USER, STARTUP_APPROVED_RUN32);

    let script = r#"
$items = @()
$sigCache = @{}

function Resolve-BinaryPath([string]$rawCmd) {
    if ([string]::IsNullOrWhiteSpace($rawCmd)) { return $null }
    $expanded = [Environment]::ExpandEnvironmentVariables($rawCmd.Trim())
    $candidate = $null
    if ($expanded -match '^"([^"]+)"') {
        $candidate = $Matches[1]
    } elseif ($expanded -match '^([a-zA-Z]:\\[^/:*?"<>|\r\n]*?\.(?:exe|dll|bat|cmd|ps1|vbs|msc))\b') {
        $candidate = $Matches[1]
    } elseif ($expanded -match '^([^\s]+)') {
        $candidate = $Matches[1]
    }
    if (-not $candidate) { return $null }
    if (Test-Path -LiteralPath $candidate -PathType Leaf -ErrorAction SilentlyContinue) {
        return (Get-Item -LiteralPath $candidate -ErrorAction SilentlyContinue).FullName
    }
    if ($candidate -notlike '*\*' -and $candidate -notlike '*/*') {
        $sysCandidate = Join-Path $env:SystemRoot "System32\$candidate"
        if (Test-Path -LiteralPath $sysCandidate -PathType Leaf -ErrorAction SilentlyContinue) {
            return $sysCandidate
        }
        if (-not $candidate.EndsWith('.exe', [System.StringComparison]::OrdinalIgnoreCase)) {
            $sysExe = "$sysCandidate.exe"
            if (Test-Path -LiteralPath $sysExe -PathType Leaf -ErrorAction SilentlyContinue) {
                return $sysExe
            }
        }
    }
    return $null
}

function Get-BinaryMetadata([string]$binPath) {
    if (-not $binPath) {
        return @{ Publisher = $null; SignatureStatus = $null }
    }
    $key = $binPath.ToLowerInvariant()
    if ($sigCache.ContainsKey($key)) {
        return $sigCache[$key]
    }
    $pub = $null
    $sigStatus = 'Unknown'
    try {
        $pub = (Get-Item -LiteralPath $binPath -ErrorAction SilentlyContinue).VersionInfo.CompanyName
    } catch {}
    try {
        $sig = Get-AuthenticodeSignature -LiteralPath $binPath -ErrorAction SilentlyContinue
        if ($null -ne $sig) {
            switch ($sig.Status.ToString()) {
                'Valid' { $sigStatus = 'Valid' }
                'NotSigned' { $sigStatus = 'Unsigned' }
                'HashMismatch' { $sigStatus = 'Invalid' }
                'NotTrusted' { $sigStatus = 'Invalid' }
                default { $sigStatus = 'Unknown' }
            }
        }
    } catch {}
    $meta = @{ Publisher = $pub; SignatureStatus = $sigStatus }
    $sigCache[$key] = $meta
    return $meta
}

$paths = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run',
    'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\RunOnce',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce',
    'HKCU:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run',
    'HKCU:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\RunOnce'
)

foreach ($path in $paths) {
    if (Test-Path -LiteralPath $path) {
        $props = Get-ItemProperty -LiteralPath $path -ErrorAction SilentlyContinue
        if ($props) {
            $props.PSObject.Properties | Where-Object {
                $_.Name -notlike 'PS*' -and $_.Name -ne '(default)'
            } | ForEach-Object {
                $legacyDisabled = $_.Name.StartsWith('~DISABLED~')
                $displayName = if ($legacyDisabled) { $_.Name.Substring(10) } else { $_.Name }
                $cmd = [string]$_.Value
                $binPath = Resolve-BinaryPath $cmd
                $meta = Get-BinaryMetadata $binPath

                $items += [PSCustomObject]@{
                    Name = $displayName
                    Command = $cmd
                    Location = $path
                    LegacyDisabled = $legacyDisabled
                    Publisher = if ($meta.Publisher) { $meta.Publisher } else { $null }
                    SignatureStatus = $meta.SignatureStatus
                    BinaryPath = $binPath
                }
            }
        }
    }
}
$items | ConvertTo-Json -Depth 3
"#;

    let parsed: Vec<PsStartupEntry> = run_powershell_json(script).unwrap_or_default();

    Ok(parsed
        .into_iter()
        .filter_map(|item| {
            let name = item.name?;
            if name.is_empty() {
                return None;
            }
            let location = item.location.unwrap_or_default();
            let loc_lower = location.to_ascii_lowercase();
            let is_hklm = loc_lower.starts_with("hklm:");
            let is_wow64 = loc_lower.contains("wow6432node");

            let approved_map = match (is_hklm, is_wow64) {
                (true, false) => &hklm_run_approved,
                (true, true) => &hklm_run32_approved,
                (false, false) => &hkcu_run_approved,
                (false, true) => &hkcu_run32_approved,
            };

            let approved_enabled = approved_map
                .get(&name.to_lowercase())
                .copied()
                .unwrap_or(true);
            let legacy_disabled = item.legacy_disabled.unwrap_or(false);

            Some(StartupItem {
                name,
                command: item.command,
                location,
                source: "Registry".to_string(),
                enabled: !legacy_disabled && approved_enabled,
                publisher: item.publisher.filter(|p| !p.is_empty()),
                boot_impact_ms: None,
                signature_status: item.signature_status.filter(|s| !s.is_empty()),
                binary_path: item.binary_path.filter(|p| !p.is_empty()),
            })
        })
        .collect())
}

// ─── Startup Folder (StartupApproved\StartupFolder + Publisher + Authenticode inline) ───

fn get_startup_folder() -> Result<Vec<StartupItem>, String> {
    let hkcu_folder_approved = read_startup_approved_map(HKEY_CURRENT_USER, STARTUP_APPROVED_FOLDER);
    let hklm_folder_approved =
        read_startup_approved_map(HKEY_LOCAL_MACHINE, STARTUP_APPROVED_FOLDER);

    let script = r#"
$items = @()
$sigCache = @{}
$shell = $null

function Get-BinaryMetadata([string]$binPath) {
    if (-not $binPath) {
        return @{ Publisher = $null; SignatureStatus = $null }
    }
    $key = $binPath.ToLowerInvariant()
    if ($sigCache.ContainsKey($key)) {
        return $sigCache[$key]
    }
    $pub = $null
    $sigStatus = 'Unknown'
    try {
        $pub = (Get-Item -LiteralPath $binPath -ErrorAction SilentlyContinue).VersionInfo.CompanyName
    } catch {}
    try {
        $sig = Get-AuthenticodeSignature -LiteralPath $binPath -ErrorAction SilentlyContinue
        if ($null -ne $sig) {
            switch ($sig.Status.ToString()) {
                'Valid' { $sigStatus = 'Valid' }
                'NotSigned' { $sigStatus = 'Unsigned' }
                'HashMismatch' { $sigStatus = 'Invalid' }
                'NotTrusted' { $sigStatus = 'Invalid' }
                default { $sigStatus = 'Unknown' }
            }
        }
    } catch {}
    $meta = @{ Publisher = $pub; SignatureStatus = $sigStatus }
    $sigCache[$key] = $meta
    return $meta
}

$folders = @(
    @{ Scope = 'User'; Path = [Environment]::GetFolderPath('Startup') },
    @{ Scope = 'Common'; Path = [Environment]::GetFolderPath('CommonStartup') }
)

foreach ($entry in $folders) {
    $dir = $entry.Path
    $scope = $entry.Scope
    if ($dir -and (Test-Path -LiteralPath $dir)) {
        Get-ChildItem -LiteralPath $dir -File -ErrorAction SilentlyContinue | Where-Object {
            $_.Name -ine 'desktop.ini'
        } | ForEach-Object {
            $legacyDisabled = $_.Extension -ieq '.disabled'
            $displayName = if ($legacyDisabled) {
                [System.IO.Path]::GetFileNameWithoutExtension($_.BaseName)
            } else {
                $_.BaseName
            }
            if ([string]::IsNullOrWhiteSpace($displayName)) {
                $displayName = $_.BaseName
            }

            $binPath = $null
            try {
                if ($_.Extension -ieq '.lnk') {
                    if ($null -eq $shell) {
                        $shell = New-Object -ComObject WScript.Shell
                    }
                    $target = $shell.CreateShortcut($_.FullName).TargetPath
                    if ($target -and (Test-Path -LiteralPath $target -PathType Leaf -ErrorAction SilentlyContinue)) {
                        $binPath = $target
                    }
                } elseif ($_.Extension -ieq '.exe' -or ($legacyDisabled -and $_.BaseName.EndsWith('.exe', [System.StringComparison]::OrdinalIgnoreCase))) {
                    $binPath = $_.FullName
                }
            } catch {}

            $meta = Get-BinaryMetadata $binPath

            $items += [PSCustomObject]@{
                Name = $displayName
                FileName = $_.Name
                Scope = $scope
                Command = $_.FullName
                Location = $_.DirectoryName
                LegacyDisabled = $legacyDisabled
                Publisher = if ($meta.Publisher) { $meta.Publisher } else { $null }
                SignatureStatus = $meta.SignatureStatus
                BinaryPath = $binPath
            }
        }
    }
}
$items | ConvertTo-Json -Depth 3
"#;

    let parsed: Vec<PsStartupEntry> = run_powershell_json(script).unwrap_or_default();

    Ok(parsed
        .into_iter()
        .filter_map(|item| {
            let name = item.name?;
            if name.is_empty() {
                return None;
            }
            let approved_map = if item.scope.as_deref() == Some("Common") {
                &hklm_folder_approved
            } else {
                &hkcu_folder_approved
            };

            let approved_enabled = item
                .file_name
                .as_deref()
                .and_then(|fn_raw| approved_map.get(&fn_raw.to_lowercase()).copied())
                .or_else(|| approved_map.get(&name.to_lowercase()).copied())
                .unwrap_or(true);
            let legacy_disabled = item.legacy_disabled.unwrap_or(false);

            Some(StartupItem {
                name,
                command: item.command,
                location: item.location.unwrap_or_default(),
                source: "StartupFolder".to_string(),
                enabled: !legacy_disabled && approved_enabled,
                publisher: item.publisher.filter(|p| !p.is_empty()),
                boot_impact_ms: None,
                signature_status: item.signature_status.filter(|s| !s.is_empty()),
                binary_path: item.binary_path.filter(|p| !p.is_empty()),
            })
        })
        .collect())
}

// ─── Scheduled Tasks ───

fn get_scheduled_tasks() -> Result<Vec<StartupItem>, String> {
    let script = r#"
@(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {
    $_.Triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' }
} | Select-Object TaskName,
    @{N='Command';E={($_.Actions | Select-Object -First 1).Execute}},
    TaskPath,
    State) | ConvertTo-Json -Depth 3
"#;

    let parsed: Vec<PsScheduledTaskItem> = run_powershell_json(script).unwrap_or_default();

    Ok(parsed
        .into_iter()
        .filter_map(|item| {
            let name = item.task_name?;
            let state = item.state.unwrap_or_default();
            Some(StartupItem {
                name,
                command: item.command,
                location: item.task_path.unwrap_or_else(|| "\\".to_string()),
                source: "ScheduledTask".to_string(),
                enabled: state != "Disabled",
                publisher: None,
                boot_impact_ms: None,
                signature_status: None,
                binary_path: None,
            })
        })
        .collect())
}

// ─── Toggle helpers ───

fn toggle_registry_item(name: &str, location: &str, enabled: bool) -> Result<(), String> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty() {
        return Err("Startup item name cannot be empty.".to_string());
    }
    let (hive, run_subkey, approved_subkey) = parse_registry_run_location(location)?;
    let root = RegKey::predef(hive);
    let legacy_name = format!("~DISABLED~{}", trimmed_name);

    // Verify entry exists and seamlessly migrate legacy `~DISABLED~<name>` back to `<name>` first
    let run_key_ro = root
        .open_subkey_with_flags(&run_subkey, KEY_READ)
        .map_err(|e| format!("Failed to open startup key '{}': {}", location, e))?;

    if let Ok(legacy_val) = run_key_ro.get_raw_value(&legacy_name) {
        let run_key_rw = root
            .open_subkey_with_flags(&run_subkey, KEY_READ | KEY_WRITE)
            .map_err(|e| {
                format!(
                    "Failed to migrate legacy startup entry '{}' in '{}' (Administrator privileges may be required): {}",
                    trimmed_name, location, e
                )
            })?;
        if run_key_rw.get_raw_value(trimmed_name).is_err() {
            run_key_rw
                .set_raw_value(trimmed_name, &legacy_val)
                .map_err(|e| {
                    format!(
                        "Failed to restore legacy startup entry '{}': {}",
                        trimmed_name, e
                    )
                })?;
        }
        let _ = run_key_rw.delete_value(&legacy_name);
    } else if run_key_ro.get_raw_value(trimmed_name).is_err() {
        return Err(format!(
            "Startup registry entry '{}' not found in '{}'.",
            trimmed_name, location
        ));
    }

    // Write official 12-byte StartupApproved\Run (or Run32) binary value matching Task Manager
    let (approved_key, _) = root
        .create_subkey_with_flags(approved_subkey, KEY_WRITE)
        .map_err(|e| {
            format!(
                "Failed to open StartupApproved registry key for '{}' (Administrator privileges may be required): {}",
                trimmed_name, e
            )
        })?;

    let bytes = encode_startup_approved_value(enabled, current_win32_filetime());
    let reg_val = RegValue {
        bytes: bytes.to_vec(),
        vtype: REG_BINARY,
    };
    approved_key
        .set_raw_value(trimmed_name, &reg_val)
        .map_err(|e| {
            format!(
                "Failed to write StartupApproved state for '{}': {}",
                trimmed_name, e
            )
        })?;

    Ok(())
}

fn toggle_folder_item(name: &str, location: &str, enabled: bool) -> Result<(), String> {
    let trimmed_name = name.trim();
    if trimmed_name.is_empty()
        || trimmed_name.contains('\\')
        || trimmed_name.contains('/')
        || trimmed_name.contains("..")
    {
        return Err("Invalid startup file name.".to_string());
    }
    validate_startup_folder_location(location)?;

    let dir_path = Path::new(location.trim());
    let entries = std::fs::read_dir(dir_path)
        .map_err(|e| format!("Failed to read startup folder '{}': {}", location, e))?;

    let target_lower = trimmed_name.to_lowercase();
    let mut target_filename: Option<String> = None;

    for entry in entries.flatten() {
        let Ok(file_type) = entry.file_type() else {
            continue;
        };
        if !file_type.is_file() {
            continue;
        }
        let fname = entry.file_name().to_string_lossy().to_string();
        let fname_lower = fname.to_lowercase();

        // Check for legacy `<name>.<ext>.disabled` or `<name>.disabled` and migrate back to active filename
        if let Some(restored) = fname
            .strip_suffix(".disabled")
            .or_else(|| fname.strip_suffix(".DISABLED"))
        {
            let restored_stem = Path::new(restored)
                .file_stem()
                .map(|s| s.to_string_lossy().to_lowercase())
                .unwrap_or_default();
            if restored.eq_ignore_ascii_case(trimmed_name) || restored_stem == target_lower {
                let new_path = dir_path.join(restored);
                std::fs::rename(entry.path(), &new_path).map_err(|e| {
                    format!(
                        "Failed to migrate legacy disabled startup file '{}': {}",
                        fname, e
                    )
                })?;
                target_filename = Some(restored.to_string());
                break;
            }
        }

        let stem_lower = entry
            .path()
            .file_stem()
            .map(|s| s.to_string_lossy().to_lowercase())
            .unwrap_or_default();
        if fname_lower == target_lower || stem_lower == target_lower {
            target_filename = Some(fname);
            break;
        }
    }

    let file_name = target_filename.ok_or_else(|| {
        format!(
            "Startup folder item '{}' not found in '{}'.",
            trimmed_name, location
        )
    })?;

    let hive = if is_common_startup_folder(location) {
        HKEY_LOCAL_MACHINE
    } else {
        HKEY_CURRENT_USER
    };
    let root = RegKey::predef(hive);
    let (approved_key, _) = root
        .create_subkey_with_flags(STARTUP_APPROVED_FOLDER, KEY_WRITE)
        .map_err(|e| {
            format!(
                "Failed to open StartupApproved\\StartupFolder for '{}' (Administrator privileges may be required): {}",
                file_name, e
            )
        })?;

    let bytes = encode_startup_approved_value(enabled, current_win32_filetime());
    let reg_val = RegValue {
        bytes: bytes.to_vec(),
        vtype: REG_BINARY,
    };
    approved_key
        .set_raw_value(&file_name, &reg_val)
        .map_err(|e| {
            format!(
                "Failed to update StartupApproved\\StartupFolder for '{}': {}",
                file_name, e
            )
        })?;

    Ok(())
}

fn toggle_scheduled_task(name: &str, location: &str, enabled: bool) -> Result<(), String> {
    reject_ps_wildcards(name, "Scheduled task name")?;
    if !location.trim().is_empty() {
        reject_ps_wildcards(location, "Scheduled task path")?;
    }
    let mut norm_loc = location.trim().replace('/', "\\").to_ascii_lowercase();
    if !norm_loc.is_empty() && !norm_loc.starts_with('\\') {
        norm_loc.insert(0, '\\');
    }
    if !enabled
        && (norm_loc == r"\microsoft\windows" || norm_loc.starts_with(r"\microsoft\windows\"))
    {
        return Err(format!(
            "Refusing to disable protected Windows system task '{}'.",
            name
        ));
    }

    let script = match (enabled, !location.trim().is_empty()) {
        (true, true) => {
            r#"Enable-ScheduledTask -TaskName $env:AIO_NAME -TaskPath $env:AIO_LOC -ErrorAction Stop | Out-Null"#
        }
        (true, false) => {
            r#"Enable-ScheduledTask -TaskName $env:AIO_NAME -ErrorAction Stop | Out-Null"#
        }
        (false, true) => {
            r#"Disable-ScheduledTask -TaskName $env:AIO_NAME -TaskPath $env:AIO_LOC -ErrorAction Stop | Out-Null"#
        }
        (false, false) => {
            r#"Disable-ScheduledTask -TaskName $env:AIO_NAME -ErrorAction Stop | Out-Null"#
        }
    };

    run_powershell_env(script, &[("AIO_LOC", location), ("AIO_NAME", name)]).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_startup_approved_binary_encoding_and_decoding() {
        // Absent / empty -> Enabled
        assert!(decode_startup_approved_enabled(&[]));

        // Enabled byte flags (0x02, 0x06)
        let enabled_bytes = encode_startup_approved_value(true, 133_500_000_000_000_000);
        assert_eq!(enabled_bytes.len(), 12);
        assert_eq!(enabled_bytes, [0x02, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        assert!(decode_startup_approved_enabled(&enabled_bytes));
        assert!(decode_startup_approved_enabled(&[
            0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0
        ]));

        // Disabled byte flags (odd: 0x01, 0x03, 0x05) + 8-byte little-endian FILETIME
        let sample_ft: u64 = 0x01DA_8F3C_44B2_1190;
        let disabled_bytes = encode_startup_approved_value(false, sample_ft);
        assert_eq!(disabled_bytes.len(), 12);
        assert_eq!(disabled_bytes[0], 0x03);
        assert_eq!(&disabled_bytes[1..4], &[0, 0, 0]);
        assert_eq!(
            u64::from_le_bytes(disabled_bytes[4..12].try_into().expect("8 bytes")),
            sample_ft
        );
        assert!(!decode_startup_approved_enabled(&disabled_bytes));
        assert!(!decode_startup_approved_enabled(&[
            0x01, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8
        ]));
        assert!(!decode_startup_approved_enabled(&[
            0x05, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8
        ]));
    }

    #[test]
    fn test_startup_location_validation_and_run32_routing() {
        assert!(validate_registry_startup_location(
            r"HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
        )
        .is_ok());
        assert!(validate_registry_startup_location(
            r"HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\RunOnce"
        )
        .is_ok());
        assert!(validate_registry_startup_location(r"HKLM:\SYSTEM\CurrentControlSet").is_err());

        let (_, sub_std, approved_std) =
            parse_registry_run_location(r"HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run")
                .expect("valid HKCU Run");
        assert_eq!(sub_std, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Run");
        assert_eq!(approved_std, STARTUP_APPROVED_RUN);

        let (_, sub_wow, approved_wow) = parse_registry_run_location(
            r"HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run",
        )
        .expect("valid HKLM WOW6432Node Run");
        assert_eq!(
            sub_wow,
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Run"
        );
        assert_eq!(approved_wow, STARTUP_APPROVED_RUN32);

        assert!(validate_startup_folder_location(
            r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs\Startup"
        )
        .is_ok());
        assert!(validate_startup_folder_location(r"C:\Windows\System32").is_err());
        assert!(validate_startup_folder_location(
            r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs\Startup\..\..\Temp"
        )
        .is_err());
    }

    #[test]
    fn test_find_boot_impact_ms_matches_nt_device_and_dos_paths() {
        let apps = vec![
            BootDegradationApp {
                name: "Discord".to_string(),
                path: r"\Device\HarddiskVolume3\Users\Alice\AppData\Local\Discord\app-1.0.9000\Discord.exe".to_string(),
                degradation_ms: 1840,
            },
            BootDegradationApp {
                name: "Steam Client Bootstrapper".to_string(),
                path: r"C:\Program Files (x86)\Steam\steam.exe".to_string(),
                degradation_ms: 920,
            },
        ];

        let discord_item = StartupItem {
            name: "Update".to_string(),
            command: Some(r#""C:\Users\Alice\AppData\Local\Discord\app-1.0.9000\Discord.exe" --processStart Discord.exe"#.to_string()),
            location: r"HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run".to_string(),
            source: "Registry".to_string(),
            enabled: true,
            publisher: Some("Discord Inc.".to_string()),
            boot_impact_ms: None,
            signature_status: Some("Valid".to_string()),
            binary_path: Some(r"C:\Users\Alice\AppData\Local\Discord\app-1.0.9000\Discord.exe".to_string()),
        };
        assert_eq!(find_boot_impact_ms(&discord_item, &apps), Some(1840));

        let unmatched_item = StartupItem {
            name: "Notepad".to_string(),
            command: Some(r"C:\Windows\System32\notepad.exe".to_string()),
            location: r"HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run".to_string(),
            source: "Registry".to_string(),
            enabled: true,
            publisher: Some("Microsoft Corporation".to_string()),
            boot_impact_ms: None,
            signature_status: Some("Valid".to_string()),
            binary_path: Some(r"C:\Windows\System32\notepad.exe".to_string()),
        };
        assert_eq!(find_boot_impact_ms(&unmatched_item, &apps), None);
    }

    #[tokio::test]
    async fn test_live_boot_performance_and_registry_startup_queries() {
        let summary = get_boot_performance()
            .await
            .expect("get_boot_performance should succeed gracefully");
        let _ = summary.degradation_apps.len();

        let reg_items = get_registry_startup().expect("get_registry_startup should succeed");
        for item in &reg_items {
            assert_eq!(item.source, "Registry");
            if let Some(ref sig) = item.signature_status {
                assert!(
                    matches!(sig.as_str(), "Valid" | "Unsigned" | "Invalid" | "Unknown"),
                    "unexpected signature_status: {}",
                    sig
                );
            }
        }
    }
}
