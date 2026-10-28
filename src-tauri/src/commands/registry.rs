use serde::Serialize;

use crate::utils::powershell::run_powershell;

/// Escape a string for safe interpolation inside PowerShell single-quoted strings.
/// Escapes: single-quote → '', backtick → ``, dollar sign → `$
fn ps_escape(s: &str) -> String {
    s.replace('`', "``")
     .replace('$', "`$")
     .replace('\'', "''")
}

/// Validate that a registry path starts with a recognised hive prefix.
fn validate_registry_path(path: &str) -> Result<(), String> {
    let lower = path.to_lowercase();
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

use winreg::enums::*;
use winreg::{RegKey, RegValue};

fn resolve_hive_and_subpath(path: &str) -> Result<(RegKey, String, &'static str), String> {
    let lower = path.to_lowercase();
    let (hive, prefix_len, prefix) = if lower.starts_with("hklm:\\") || lower == "hklm:" || lower == "hklm" {
        (RegKey::predef(HKEY_LOCAL_MACHINE), if lower.starts_with("hklm:\\") { 6 } else { 5 }, "HKLM:")
    } else if lower.starts_with("hkcu:\\") || lower == "hkcu:" || lower == "hkcu" {
        (RegKey::predef(HKEY_CURRENT_USER), if lower.starts_with("hkcu:\\") { 6 } else { 5 }, "HKCU:")
    } else if lower.starts_with("hkcr:\\") || lower == "hkcr:" || lower == "hkcr" {
        (RegKey::predef(HKEY_CLASSES_ROOT), if lower.starts_with("hkcr:\\") { 6 } else { 5 }, "HKCR:")
    } else if lower.starts_with("hku:\\") || lower == "hku:" || lower == "hku" {
        (RegKey::predef(HKEY_USERS), if lower.starts_with("hku:\\") { 5 } else { 4 }, "HKU:")
    } else if lower.starts_with("hkcc:\\") || lower == "hkcc:" || lower == "hkcc" {
        (RegKey::predef(HKEY_CURRENT_CONFIG), if lower.starts_with("hkcc:\\") { 6 } else { 5 }, "HKCC:")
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
        REG_SZ => {
            (decode_utf16_string(&val.bytes), "String".to_string())
        }
        REG_EXPAND_SZ => {
            (decode_utf16_string(&val.bytes), "ExpandString".to_string())
        }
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
            let hex = val.bytes.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ");
            (hex, "Binary".to_string())
        }
        REG_MULTI_SZ => {
            (decode_multi_sz(&val.bytes), "MultiString".to_string())
        }
        _ => {
            let hex = val.bytes.iter().map(|b| format!("{:02X}", b)).collect::<Vec<_>>().join(" ");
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
        keys.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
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
        // C1: Validate path prefix before processing
        validate_registry_path(&path)?;

        let sanitized_path = ps_escape(&path);
        let sanitized_name = ps_escape(&name);
        let sanitized_value = ps_escape(&value);

        // Convert short-form path to full registry path for reg export
        let full_path = sanitized_path
            .replace("HKCU:", "HKEY_CURRENT_USER")
            .replace("HKLM:", "HKEY_LOCAL_MACHINE")
            .replace("HKCR:", "HKEY_CLASSES_ROOT")
            .replace("HKU:", "HKEY_USERS")
            .replace("HKCC:", "HKEY_CURRENT_CONFIG");

        let actual_name = if sanitized_name == "(Default)" {
            String::new()
        } else {
            sanitized_name.clone()
        };

        let ps_type = match reg_type.as_str() {
            "DWord" => "DWord",
            "QWord" => "QWord",
            "Binary" => "Binary",
            "MultiString" => "MultiString",
            "ExpandString" => "ExpandString",
            _ => "String",
        };

        // For DWord/QWord, parse the value as numeric; for Binary, validate hex bytes
        let value_expr = match reg_type.as_str() {
            "DWord" => format!("([int]'{}')", sanitized_value),
            "QWord" => format!("([long]'{}')", sanitized_value),
            "Binary" => {
                let mut byte_literals = Vec::new();
                for token in value.split(|c: char| c.is_whitespace() || c == ',') {
                    let trimmed = token.trim().trim_start_matches("0x").trim_start_matches("0X");
                    if trimmed.is_empty() {
                        continue;
                    }
                    let b = u8::from_str_radix(trimmed, 16)
                        .map_err(|_| format!("Invalid hex byte '{}' in Binary value", token))?;
                    byte_literals.push(format!("0x{:02X}", b));
                }
                format!("([byte[]]@({}))", byte_literals.join(","))
            }
            "MultiString" => format!("@('{}')", sanitized_value.replace('\n', "','")),
            _ => format!("'{}'", sanitized_value),
        };

        let script = format!(
            r#"
# Create backup
$backupPath = "$env:APPDATA\com.tools.aiotroubleshooter\registry_backups"
$timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$backupFile = Join-Path $backupPath "backup_$timestamp.reg"
New-Item $backupPath -ItemType Directory -Force | Out-Null
reg export '{full_path}' $backupFile /y 2>$null

# Ensure the key exists
if (-not (Test-Path "Registry::{sanitized_path}")) {{
    New-Item -Path "Registry::{sanitized_path}" -Force | Out-Null
}}

# Set value
Set-ItemProperty -Path "Registry::{sanitized_path}" -Name '{actual_name}' -Value {value_expr} -Type {ps_type} -ErrorAction Stop
Write-Output "Value set successfully. Backup saved to $backupFile"
"#,
            full_path = full_path,
            sanitized_path = sanitized_path,
            actual_name = actual_name,
            value_expr = value_expr,
            ps_type = ps_type,
        );

        let result = run_powershell(&script)?;
        Ok(result.trim().to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Deletes a registry value. Creates a backup before deleting.
#[tauri::command]
pub async fn delete_registry_value(path: String, name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        // C1: Validate path prefix before processing
        validate_registry_path(&path)?;

        let sanitized_path = ps_escape(&path);
        let sanitized_name = ps_escape(&name);

        let full_path = sanitized_path
            .replace("HKCU:", "HKEY_CURRENT_USER")
            .replace("HKLM:", "HKEY_LOCAL_MACHINE")
            .replace("HKCR:", "HKEY_CLASSES_ROOT")
            .replace("HKU:", "HKEY_USERS")
            .replace("HKCC:", "HKEY_CURRENT_CONFIG");

        let actual_name = if sanitized_name == "(Default)" {
            String::new()
        } else {
            sanitized_name.clone()
        };

        let script = format!(
            r#"
# Create backup
$backupPath = "$env:APPDATA\com.tools.aiotroubleshooter\registry_backups"
$timestamp = Get-Date -Format 'yyyy-MM-dd_HHmmss'
$backupFile = Join-Path $backupPath "backup_$timestamp.reg"
New-Item $backupPath -ItemType Directory -Force | Out-Null
reg export '{full_path}' $backupFile /y 2>$null

# Delete value
Remove-ItemProperty -Path "Registry::{sanitized_path}" -Name '{actual_name}' -ErrorAction Stop
Write-Output "Value deleted successfully. Backup saved to $backupFile"
"#,
            full_path = full_path,
            sanitized_path = sanitized_path,
            actual_name = actual_name,
        );

        let result = run_powershell(&script)?;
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
        let sanitized_root = root.replace('\'', "''");
        let sanitized_query = query.replace('\'', "''");
        let max = max_results.unwrap_or(50);

        let script = format!(
            r#"
$results = [System.Collections.ArrayList]@()
$maxResults = {max}
$query = '{sanitized_query}'

function Search-Key($path) {{
    if ($results.Count -ge $maxResults) {{ return }}
    try {{
        $key = Get-Item "Registry::$path" -ErrorAction Stop
        # Check key name
        if ($key.PSChildName -match [regex]::Escape($query)) {{
            $shortPath = $path -replace '^HKEY_CURRENT_USER', 'HKCU:' -replace '^HKEY_LOCAL_MACHINE', 'HKLM:' -replace '^HKEY_CLASSES_ROOT', 'HKCR:' -replace '^HKEY_USERS', 'HKU:' -replace '^HKEY_CURRENT_CONFIG', 'HKCC:'
            [void]$results.Add([PSCustomObject]@{{ path=$shortPath; match_type='key'; name=$key.PSChildName; value=$null }})
        }}
        # Check values
        foreach ($vname in $key.GetValueNames()) {{
            if ($results.Count -ge $maxResults) {{ return }}
            $displayName = if ($vname -eq '') {{ '(Default)' }} else {{ $vname }}
            $val = try {{ [string]$key.GetValue($vname) }} catch {{ '' }}
            if ($displayName -match [regex]::Escape($query) -or $val -match [regex]::Escape($query)) {{
                $shortPath = $path -replace '^HKEY_CURRENT_USER', 'HKCU:' -replace '^HKEY_LOCAL_MACHINE', 'HKLM:' -replace '^HKEY_CLASSES_ROOT', 'HKCR:' -replace '^HKEY_USERS', 'HKU:' -replace '^HKEY_CURRENT_CONFIG', 'HKCC:'
                [void]$results.Add([PSCustomObject]@{{ path=$shortPath; match_type='value'; name=$displayName; value=$val }})
            }}
        }}
        # Recurse children
        Get-ChildItem "Registry::$path" -ErrorAction SilentlyContinue | ForEach-Object {{
            if ($results.Count -lt $maxResults) {{ Search-Key $_.Name }}
        }}
    }} catch {{}}
}}

Search-Key '{sanitized_root}'
if ($results.Count -gt 0) {{ $results | ConvertTo-Json -Depth 3 -Compress }} else {{ '[]' }}
"#,
            max = max,
            sanitized_query = sanitized_query,
            sanitized_root = sanitized_root,
        );

        let raw = run_powershell(&script)?;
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
                    value: v
                        .get("value")
                        .and_then(|val| {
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
        let values = get_registry_values("HKLM:\\SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion".to_string()).await;
        assert!(values.is_ok(), "CurrentVersion key should resolve");
        let list = values.unwrap();
        assert!(!list.is_empty(), "CurrentVersion key should have values");
        assert!(list.iter().any(|v| v.name == "ProductName" || v.name == "EditionID"));
    }
}

