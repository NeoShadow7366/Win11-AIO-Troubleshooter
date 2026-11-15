use serde::Serialize;
use winreg::enums::*;
use winreg::{RegKey, RegValue};

use crate::utils::powershell::run_powershell_env;

/// Validate that a registry path starts with a recognised hive prefix.
fn validate_registry_path(path: &str) -> Result<(), String> {
    let lower = path.trim().to_ascii_lowercase();
    let valid_prefixes = ["hklm:\\", "hkcu:\\", "hkcr:\\", "hku:\\", "hkcc:\\"];
    if valid_prefixes.iter().any(|p| lower.starts_with(p)) {
        Ok(())
    } else {
        Err(format!(
            "Invalid registry path '{}': must start with HKLM:\\, HKCU:\\, HKCR:\\, HKU:\\, or HKCC:\\",
            path
        ))
    }
}

/// Validate that a write/delete target is a valid hive path and NOT inside protected
/// OS security/boot hives (`HKLM:\SAM`, `HKLM:\SECURITY`, `HKLM:\BCD00000000`).
fn validate_registry_write_path(path: &str) -> Result<(), String> {
    validate_registry_path(path)?;

    let normalized = path
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();

    const BLOCKED_HIVES: &[&str] = &[
        r"hklm:\sam",
        r"hklm:\security",
        r"hklm:\bcd00000000",
    ];

    for blocked in BLOCKED_HIVES {
        if normalized == *blocked || normalized.starts_with(&format!("{}\\", blocked)) {
            return Err(format!(
                "Refusing to modify protected system registry hive '{}'.",
                path
            ));
        }
    }

    Ok(())
}

/// Convert short-form PowerShell hive prefix (`HKLM:\...`) into canonical Win32 hive name
/// (`HKEY_LOCAL_MACHINE\...`) for both `reg.exe export` and PowerShell `Registry::` provider paths.
fn to_canonical_registry_path(path: &str) -> Result<String, String> {
    let trimmed = path.trim().replace('/', "\\");
    let lower = trimmed.to_ascii_lowercase();

    let mappings = [
        ("hklm:\\", r"HKEY_LOCAL_MACHINE\"),
        ("hkcu:\\", r"HKEY_CURRENT_USER\"),
        ("hkcr:\\", r"HKEY_CLASSES_ROOT\"),
        ("hku:\\", r"HKEY_USERS\"),
        ("hkcc:\\", r"HKEY_CURRENT_CONFIG\"),
    ];

    for (short_prefix, full_prefix) in mappings {
        if lower.starts_with(short_prefix) {
            let rest = &trimmed[short_prefix.len()..];
            return Ok(format!("{}{}", full_prefix, rest));
        }
    }

    Err(format!("Invalid registry path '{}'", path))
}

#[derive(Debug, Serialize, Clone)]
pub struct RegistryKey {
    pub name: String,
    pub path: String,
    pub child_count: u32,
}

#[derive(Debug, Serialize, Clone)]
pub struct RegistryValue {
    pub name: String,
    pub data: String,
    pub reg_type: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct RegistrySearchResult {
    pub path: String,
    pub match_type: String,
    pub name: String,
    pub value: Option<String>,
}

fn resolve_hive_and_subpath(path: &str) -> Result<(RegKey, String, &'static str), String> {
    let lower = path.to_lowercase();
    let (hive, prefix_len, prefix) =
        if lower.starts_with("hklm:\\") || lower == "hklm:" || lower == "hklm" {
            (
                RegKey::predef(HKEY_LOCAL_MACHINE),
                if lower.starts_with("hklm:\\") { 6 } else { 5 },
                "HKLM:",
            )
        } else if lower.starts_with("hkcu:\\") || lower == "hkcu:" || lower == "hkcu" {
            (
                RegKey::predef(HKEY_CURRENT_USER),
                if lower.starts_with("hkcu:\\") { 6 } else { 5 },
                "HKCU:",
            )
        } else if lower.starts_with("hkcr:\\") || lower == "hkcr:" || lower == "hkcr" {
            (
                RegKey::predef(HKEY_CLASSES_ROOT),
                if lower.starts_with("hkcr:\\") { 6 } else { 5 },
                "HKCR:",
            )
        } else if lower.starts_with("hku:\\") || lower == "hku:" || lower == "hku" {
            (
                RegKey::predef(HKEY_USERS),
                if lower.starts_with("hku:\\") { 5 } else { 4 },
                "HKU:",
            )
        } else if lower.starts_with("hkcc:\\") || lower == "hkcc:" || lower == "hkcc" {
            (
                RegKey::predef(HKEY_CURRENT_CONFIG),
                if lower.starts_with("hkcc:\\") { 6 } else { 5 },
                "HKCC:",
            )
        } else {
            return Err(format!(
                "Invalid registry path '{}': must start with HKLM:\\, HKCU:\\, HKCR:\\, HKU:\\, or HKCC:\\",
                path
            ));
        };

    let subpath = if path.len() > prefix_len {
        path[prefix_len..].trim_matches('\\').to_string()
    } else {
        String::new()
    };

    Ok((hive, subpath, prefix))
}

fn format_native_reg_value(val: &RegValue) -> (String, String) {
    match val.vtype {
        REG_SZ => (decode_utf16_string(&val.bytes), "String".to_string()),
        REG_EXPAND_SZ => (decode_utf16_string(&val.bytes), "ExpandString".to_string()),
        REG_DWORD => {
            let num = if val.bytes.len() >= 4 {
                u32::from_ne_bytes([val.bytes[0], val.bytes[1], val.bytes[2], val.bytes[3]])
            } else {
                0
            };
            (format!("0x{:08X} ({})", num, num), "DWord".to_string())
        }
        REG_QWORD => {
            let num = if val.bytes.len() >= 8 {
                u64::from_ne_bytes(val.bytes[0..8].try_into().unwrap_or([0; 8]))
            } else {
                0
            };
            (format!("0x{:016X} ({})", num, num), "QWord".to_string())
        }
        REG_BINARY => {
            let hex = val
                .bytes
                .iter()
                .map(|b| format!("{:02X}", b))
                .collect::<Vec<_>>()
                .join(" ");
            (hex, "Binary".to_string())
        }
        REG_MULTI_SZ => (decode_multi_sz(&val.bytes), "MultiString".to_string()),
        _ => {
            let hex = val
                .bytes
                .iter()
                .map(|b| format!("{:02X}", b))
                .collect::<Vec<_>>()
                .join(" ");
            (hex, format!("{:?}", val.vtype))
        }
    }
}

fn decode_utf16_string(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    let u16_slice: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|chunk| u16::from_ne_bytes([chunk[0], chunk[1]]))
        .collect();
    let trimmed = match u16_slice.iter().position(|&c| c == 0) {
        Some(pos) => &u16_slice[..pos],
        None => &u16_slice[..],
    };
    String::from_utf16_lossy(trimmed)
}

fn decode_multi_sz(bytes: &[u8]) -> String {
    if bytes.is_empty() {
        return String::new();
    }
    let u16_slice: Vec<u16> = bytes
        .chunks_exact(2)
        .map(|chunk| u16::from_ne_bytes([chunk[0], chunk[1]]))
        .collect();
    let mut lines = Vec::new();
    let mut current = Vec::new();
    for &ch in &u16_slice {
        if ch == 0 {
            if !current.is_empty() {
                lines.push(String::from_utf16_lossy(&current));
                current.clear();
            }
        } else {
            current.push(ch);
        }
    }
    if !current.is_empty() {
        lines.push(String::from_utf16_lossy(&current));
    }
    lines.join("\n")
}

/// Gets child subkeys of a registry path (Native Win32 implementation).
#[tauri::command]
pub async fn get_registry_children(path: String) -> Result<Vec<RegistryKey>, String> {
    tokio::task::spawn_blocking(move || {
        let (hive, subpath, prefix) = resolve_hive_and_subpath(&path)?;
        let key = if subpath.is_empty() {
            hive
        } else {
            hive.open_subkey_with_flags(&subpath, KEY_READ)
                .map_err(|e| format!("Failed to open registry key '{}': {}", path, e))?
        };

        let mut keys = Vec::new();
        for subkey_name in key.enum_keys().filter_map(|r| r.ok()) {
            let child_path = if subpath.is_empty() {
                format!("{}\\{}", prefix, subkey_name)
            } else {
                format!("{}\\{}\\{}", prefix, subpath, subkey_name)
            };

            let child_count = match key.open_subkey_with_flags(&subkey_name, KEY_READ) {
                Ok(child_key) => child_key.enum_keys().count() as u32,
                Err(_) => 0,
            };

            keys.push(RegistryKey {
                name: subkey_name,
                path: child_path,
                child_count,
            });
        }

        // Alphabetical sort by key name
        keys.sort_by_key(|a| a.name.to_lowercase());
        Ok(keys)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Gets all values at a registry path (Native Win32 implementation).
#[tauri::command]
pub async fn get_registry_values(path: String) -> Result<Vec<RegistryValue>, String> {
    tokio::task::spawn_blocking(move || {
        let (hive, subpath, _) = resolve_hive_and_subpath(&path)?;
        let key = if subpath.is_empty() {
            hive
        } else {
            hive.open_subkey_with_flags(&subpath, KEY_READ)
                .map_err(|e| format!("Failed to open registry key '{}': {}", path, e))?
        };

        let mut values = Vec::new();
        for (name, val) in key.enum_values().filter_map(|r| r.ok()) {
            let (data, reg_type) = format_native_reg_value(&val);
            let display_name = if name.is_empty() {
                "(Default)".to_string()
            } else {
                name
            };
            values.push(RegistryValue {
                name: display_name,
                data,
                reg_type,
            });
        }

        // Sort: (Default) first, then alphabetical
        values.sort_by(|a, b| {
            if a.name == "(Default)" {
                std::cmp::Ordering::Less
            } else if b.name == "(Default)" {
                std::cmp::Ordering::Greater
            } else {
                a.name.to_lowercase().cmp(&b.name.to_lowercase())
            }
        });

        Ok(values)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Sets a registry value. Creates a backup before modifying.
#[tauri::command]
pub async fn set_registry_value(
    path: String,
    name: String,
    value: String,
    reg_type: String,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        validate_registry_write_path(&path)?;
        let canonical_path = to_canonical_registry_path(&path)?;

        let actual_name = if name == "(Default)" {
            "(Default)".to_string()
        } else {
            name.clone()
        };

        let ps_type = match reg_type.as_str() {
            "DWord" => "DWord",
            "QWord" => "QWord",
            "Binary" => "Binary",
            "MultiString" => "MultiString",
            "ExpandString" => "ExpandString",
            _ => "String",
        };

        // Pre-validate Binary hex bytes in Rust before launching PowerShell
        let normalized_value = if ps_type == "Binary" {
            let mut hex_bytes = Vec::new();
            for token in value.split(|c: char| c.is_whitespace() || c == ',') {
                let trimmed = token.trim().trim_start_matches("0x").trim_start_matches("0X");
                if trimmed.is_empty() {
                    continue;
                }
                let b = u8::from_str_radix(trimmed, 16)
                    .map_err(|_| format!("Invalid hex byte '{}' in Binary value", token))?;
                hex_bytes.push(format!("{:02X}", b));
            }
            hex_bytes.join(",")
        } else {
            value.clone()
        };

        let script = r#"
$ErrorActionPreference = 'Stop'
$backupPath = Join-Path $env:APPDATA 'com.tools.aiotroubleshooter\registry_backups'
$timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$backupFile = Join-Path $backupPath "backup_$timestamp.reg"
New-Item -Path $backupPath -ItemType Directory -Force | Out-Null
& "$env:SystemRoot\System32\reg.exe" export $env:AIO_REG_FULL $backupFile /y 2>$null | Out-Null

$regPath = 'Registry::' + $env:AIO_REG_FULL
if (-not (Test-Path -LiteralPath $regPath)) {
    New-Item -Path $regPath -Force | Out-Null
}

$typedVal = switch ($env:AIO_REG_TYPE) {
    'DWord'       { [int]$env:AIO_REG_VAL }
    'QWord'       { [long]$env:AIO_REG_VAL }
    'Binary'      {
        if ([string]::IsNullOrWhiteSpace($env:AIO_REG_VAL)) { [byte[]]@() }
        else { [byte[]]@($env:AIO_REG_VAL -split ',' | ForEach-Object { [Convert]::ToByte($_, 16) }) }
    }
    'MultiString' { [string[]]($env:AIO_REG_VAL -split "`r?`n") }
    default       { $env:AIO_REG_VAL }
}

Set-ItemProperty -LiteralPath $regPath -Name $env:AIO_REG_NAME -Value $typedVal -Type $env:AIO_REG_TYPE -ErrorAction Stop
Write-Output "Value set successfully. Backup saved to $backupFile"
"#;

        let result = run_powershell_env(
            script,
            &[
                ("AIO_REG_FULL", &canonical_path),
                ("AIO_REG_NAME", &actual_name),
                ("AIO_REG_VAL", &normalized_value),
                ("AIO_REG_TYPE", ps_type),
            ],
        )?;
        Ok(result.trim().to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Deletes a registry value. Creates a backup before deleting.
#[tauri::command]
pub async fn delete_registry_value(path: String, name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        validate_registry_write_path(&path)?;
        let canonical_path = to_canonical_registry_path(&path)?;

        let actual_name = if name == "(Default)" {
            "(Default)".to_string()
        } else {
            name.clone()
        };

        let script = r#"
$ErrorActionPreference = 'Stop'
$backupPath = Join-Path $env:APPDATA 'com.tools.aiotroubleshooter\registry_backups'
$timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$backupFile = Join-Path $backupPath "backup_$timestamp.reg"
New-Item -Path $backupPath -ItemType Directory -Force | Out-Null
& "$env:SystemRoot\System32\reg.exe" export $env:AIO_REG_FULL $backupFile /y 2>$null | Out-Null

$regPath = 'Registry::' + $env:AIO_REG_FULL
Remove-ItemProperty -LiteralPath $regPath -Name $env:AIO_REG_NAME -ErrorAction Stop
Write-Output "Value deleted successfully. Backup saved to $backupFile"
"#;

        let result = run_powershell_env(
            script,
            &[
                ("AIO_REG_FULL", &canonical_path),
                ("AIO_REG_NAME", &actual_name),
            ],
        )?;
        Ok(result.trim().to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Searches the registry recursively under a root key.
#[tauri::command]
pub async fn search_registry(
    root: String,
    query: String,
    max_results: Option<u32>,
) -> Result<Vec<RegistrySearchResult>, String> {
    tokio::task::spawn_blocking(move || {
        let max = max_results.unwrap_or(50).min(1000);

        let script = format!(
            r#"
$results = [System.Collections.ArrayList]@()
$maxResults = {max}
$query = $env:AIO_REG_QUERY
$escapedQuery = [regex]::Escape($query)

function Search-Key($path) {{
    if ($results.Count -ge $maxResults) {{ return }}
    try {{
        $key = Get-Item -LiteralPath "Registry::$path" -ErrorAction Stop
        if ($key.PSChildName -match $escapedQuery) {{
            $shortPath = $path -replace '^HKEY_CURRENT_USER', 'HKCU:' -replace '^HKEY_LOCAL_MACHINE', 'HKLM:' -replace '^HKEY_CLASSES_ROOT', 'HKCR:' -replace '^HKEY_USERS', 'HKU:' -replace '^HKEY_CURRENT_CONFIG', 'HKCC:'
            [void]$results.Add([PSCustomObject]@{{ path=$shortPath; match_type='key'; name=$key.PSChildName; value=$null }})
        }}
        foreach ($vname in $key.GetValueNames()) {{
            if ($results.Count -ge $maxResults) {{ return }}
            $displayName = if ($vname -eq '') {{ '(Default)' }} else {{ $vname }}
            $val = try {{ [string]$key.GetValue($vname) }} catch {{ '' }}
            if ($displayName -match $escapedQuery -or $val -match $escapedQuery) {{
                $shortPath = $path -replace '^HKEY_CURRENT_USER', 'HKCU:' -replace '^HKEY_LOCAL_MACHINE', 'HKLM:' -replace '^HKEY_CLASSES_ROOT', 'HKCR:' -replace '^HKEY_USERS', 'HKU:' -replace '^HKEY_CURRENT_CONFIG', 'HKCC:'
                [void]$results.Add([PSCustomObject]@{{ path=$shortPath; match_type='value'; name=$displayName; value=$val }})
            }}
        }}
        Get-ChildItem -LiteralPath "Registry::$path" -ErrorAction SilentlyContinue | ForEach-Object {{
            if ($results.Count -lt $maxResults) {{ Search-Key $_.Name }}
        }}
    }} catch {{}}
}}

Search-Key $env:AIO_REG_ROOT
if ($results.Count -gt 0) {{ $results | ConvertTo-Json -Depth 3 -Compress }} else {{ '[]' }}
"#,
            max = max,
        );

        let raw = run_powershell_env(
            &script,
            &[("AIO_REG_ROOT", &root), ("AIO_REG_QUERY", &query)],
        )?;
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed == "[]" {
            return Ok(vec![]);
        }

        let parsed: serde_json::Value =
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?;

        let items = match &parsed {
            serde_json::Value::Array(arr) => arr.clone(),
            serde_json::Value::Object(_) => vec![parsed],
            _ => return Ok(vec![]),
        };

        let results: Vec<RegistrySearchResult> = items
            .iter()
            .filter_map(|v| {
                Some(RegistrySearchResult {
                    path: v.get("path")?.as_str()?.to_string(),
                    match_type: v.get("match_type")?.as_str()?.to_string(),
                    name: v.get("name")?.as_str()?.to_string(),
                    value: v.get("value").and_then(|val| {
                        if val.is_null() {
                            None
                        } else {
                            Some(val.as_str().unwrap_or("").to_string())
                        }
                    }),
                })
            })
            .collect();

        Ok(results)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn test_native_registry_children() {
        let keys = get_registry_children("HKLM:\\SOFTWARE".to_string()).await;
        assert!(keys.is_ok(), "HKLM:\\SOFTWARE should resolve");
        let list = keys.unwrap();
        assert!(!list.is_empty(), "HKLM:\\SOFTWARE should have child keys");
        assert!(list.iter().any(|k| k.name.to_lowercase() == "microsoft"));
    }

    #[tokio::test]
    async fn test_native_registry_values() {
        let values = get_registry_values(
            "HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion".to_string(),
        )
        .await;
        assert!(values.is_ok(), "CurrentVersion key should resolve");
        let list = values.unwrap();
        assert!(!list.is_empty(), "CurrentVersion key should have values");
        assert!(list
            .iter()
            .any(|v| v.name == "ProductName" || v.name == "EditionID"));
    }

    #[test]
    fn test_blocks_protected_system_registry_hives() {
        assert!(validate_registry_write_path(r"HKLM:\SAM").is_err());
        assert!(validate_registry_write_path(r"hklm:\sam\SAM\Domains").is_err());
        assert!(validate_registry_write_path(r"HKLM:\SECURITY").is_err());
        assert!(validate_registry_write_path(r"HKLM:\SECURITY\Policy").is_err());
        assert!(validate_registry_write_path(r"HKLM:\BCD00000000").is_err());
        assert!(validate_registry_write_path(r"HKLM:\BCD00000000\Objects").is_err());

        assert!(validate_registry_write_path(r"HKCU:\Software\TestApp").is_ok());
        assert!(validate_registry_write_path(r"HKLM:\SOFTWARE\SampleVendor").is_ok());
    }
}
