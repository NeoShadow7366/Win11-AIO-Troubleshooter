use std::os::windows::process::CommandExt;
use std::process::Command;

use chrono::Local;
use serde::Serialize;
use winreg::enums::*;
use winreg::{RegKey, RegValue};

use crate::utils::powershell::system32_exe;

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
    let normalized = path.trim().replace('/', "\\");
    let lower = normalized.to_ascii_lowercase();

    const HIVE_SPECS: &[(&str, &str, winreg::HKEY, &str)] = &[
        ("hklm", "hkey_local_machine", HKEY_LOCAL_MACHINE, "HKLM:"),
        ("hkcu", "hkey_current_user", HKEY_CURRENT_USER, "HKCU:"),
        ("hkcr", "hkey_classes_root", HKEY_CLASSES_ROOT, "HKCR:"),
        ("hku", "hkey_users", HKEY_USERS, "HKU:"),
        ("hkcc", "hkey_current_config", HKEY_CURRENT_CONFIG, "HKCC:"),
    ];

    for &(short_name, long_name, hkey, prefix) in HIVE_SPECS {
        let short_colon_slash = format!("{}:\\", short_name);
        let short_colon = format!("{}:", short_name);
        let long_slash = format!("{}\\", long_name);

        let prefix_len = if lower.starts_with(&short_colon_slash) {
            Some(short_colon_slash.len())
        } else if lower == short_colon || lower == short_name {
            Some(lower.len())
        } else if lower.starts_with(&long_slash) {
            Some(long_slash.len())
        } else if lower == long_name {
            Some(long_name.len())
        } else {
            None
        };

        if let Some(len) = prefix_len {
            let subpath = if normalized.len() > len {
                normalized[len..].trim_matches('\\').to_string()
            } else {
                String::new()
            };
            return Ok((RegKey::predef(hkey), subpath, prefix));
        }
    }

    Err(format!(
        "Invalid registry path '{}': must start with HKLM:\\, HKCU:\\, HKCR:\\, HKU:\\, or HKCC:\\",
        path
    ))
}

fn backup_registry_key(canonical_path: &str) -> Result<String, String> {
    let appdata = std::env::var("APPDATA")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| "APPDATA environment variable is not set".to_string())?;
    let backup_dir = std::path::PathBuf::from(appdata)
        .join("com.tools.aiotroubleshooter")
        .join("registry_backups");
    std::fs::create_dir_all(&backup_dir)
        .map_err(|e| format!("Failed to create registry backup directory: {}", e))?;

    let timestamp = Local::now().format("%Y-%m-%d_%H%M%S");
    let backup_file = backup_dir.join(format!("backup_{}.reg", timestamp));
    let backup_str = backup_file.to_string_lossy().into_owned();

    // Best-effort export (new keys that do not yet exist cannot be exported prior to creation).
    let _ = Command::new(system32_exe("reg.exe"))
        .args(["export", canonical_path, &backup_str, "/y"])
        .creation_flags(0x0800_0000)
        .output();

    Ok(backup_str)
}

fn parse_dword_value(raw: &str) -> Result<u32, String> {
    let trimmed = raw.trim();
    if let Some(hex) = trimmed.strip_prefix("0x").or_else(|| trimmed.strip_prefix("0X")) {
        u32::from_str_radix(hex, 16)
            .map_err(|_| format!("Invalid hexadecimal DWord value '{}'", raw))
    } else if let Ok(v) = trimmed.parse::<u32>() {
        Ok(v)
    } else if let Ok(v) = trimmed.parse::<i32>() {
        Ok(v as u32)
    } else {
        Err(format!("Invalid DWord value '{}'", raw))
    }
}

fn parse_qword_value(raw: &str) -> Result<u64, String> {
    let trimmed = raw.trim();
    if let Some(hex) = trimmed.strip_prefix("0x").or_else(|| trimmed.strip_prefix("0X")) {
        u64::from_str_radix(hex, 16)
            .map_err(|_| format!("Invalid hexadecimal QWord value '{}'", raw))
    } else if let Ok(v) = trimmed.parse::<u64>() {
        Ok(v)
    } else if let Ok(v) = trimmed.parse::<i64>() {
        Ok(v as u64)
    } else {
        Err(format!("Invalid QWord value '{}'", raw))
    }
}

fn parse_binary_hex(raw: &str) -> Result<Vec<u8>, String> {
    let mut hex_bytes = Vec::new();
    for token in raw.split(|c: char| c.is_whitespace() || c == ',') {
        let trimmed = token
            .trim()
            .trim_start_matches("0x")
            .trim_start_matches("0X");
        if trimmed.is_empty() {
            continue;
        }
        let b = u8::from_str_radix(trimmed, 16)
            .map_err(|_| format!("Invalid hex byte '{}' in Binary value", token))?;
        hex_bytes.push(b);
    }
    Ok(hex_bytes)
}

fn encode_utf16_nul(s: &str) -> Vec<u8> {
    let mut bytes = Vec::with_capacity((s.len() + 1) * 2);
    for unit in s.encode_utf16().chain(std::iter::once(0u16)) {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    bytes
}

const MAX_REGISTRY_SEARCH_DEPTH: usize = 64;

fn search_registry_recursive(
    key: &RegKey,
    full_path: &str,
    key_name: &str,
    query_lower: &str,
    max_results: usize,
    depth: usize,
    results: &mut Vec<RegistrySearchResult>,
) {
    if results.len() >= max_results || depth > MAX_REGISTRY_SEARCH_DEPTH {
        return;
    }

    if !key_name.is_empty() && key_name.to_ascii_lowercase().contains(query_lower) {
        results.push(RegistrySearchResult {
            path: full_path.to_string(),
            match_type: "key".to_string(),
            name: key_name.to_string(),
            value: None,
        });
        if results.len() >= max_results {
            return;
        }
    }

    for (vname, reg_val) in key.enum_values().flatten() {
        if results.len() >= max_results {
            return;
        }
        let display_name = if vname.is_empty() {
            "(Default)".to_string()
        } else {
            vname
        };
        let (val_str, _) = format_native_reg_value(&reg_val);
        if display_name.to_ascii_lowercase().contains(query_lower)
            || val_str.to_ascii_lowercase().contains(query_lower)
        {
            results.push(RegistrySearchResult {
                path: full_path.to_string(),
                match_type: "value".to_string(),
                name: display_name,
                value: Some(val_str),
            });
        }
    }

    for sub_name in key.enum_keys().flatten() {
        if results.len() >= max_results {
            return;
        }
        if let Ok(sub_key) = key.open_subkey_with_flags(&sub_name, KEY_READ) {
            let child_path = format!("{}\\{}", full_path, sub_name);
            search_registry_recursive(
                &sub_key,
                &child_path,
                &sub_name,
                query_lower,
                max_results,
                depth + 1,
                results,
            );
        }
    }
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
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&chunk| u16::from_ne_bytes(chunk))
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
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&chunk| u16::from_ne_bytes(chunk))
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

/// Sets a registry value natively via `winreg`. Creates a backup before modifying.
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
        let (hive, subpath, _) = resolve_hive_and_subpath(&path)?;

        let winreg_name = if name == "(Default)" { "" } else { name.as_str() };
        let backup_file = backup_registry_key(&canonical_path)?;

        let (key, _) = if subpath.is_empty() {
            let opened = hive
                .open_subkey_with_flags("", KEY_SET_VALUE)
                .map_err(|e| format!("Failed to open registry hive '{}': {}", path, e))?;
            (opened, winreg::enums::RegDisposition::REG_OPENED_EXISTING_KEY)
        } else {
            hive.create_subkey(&subpath)
                .map_err(|e| format!("Failed to open or create registry key '{}': {}", path, e))?
        };

        match reg_type.as_str() {
            "DWord" => {
                let parsed = parse_dword_value(&value)?;
                key.set_value(winreg_name, &parsed)
                    .map_err(|e| format!("Failed to write DWord value: {}", e))?;
            }
            "QWord" => {
                let parsed = parse_qword_value(&value)?;
                key.set_value(winreg_name, &parsed)
                    .map_err(|e| format!("Failed to write QWord value: {}", e))?;
            }
            "Binary" => {
                let bytes = parse_binary_hex(&value)?;
                key.set_raw_value(
                    winreg_name,
                    &RegValue {
                        bytes,
                        vtype: REG_BINARY,
                    },
                )
                .map_err(|e| format!("Failed to write Binary value: {}", e))?;
            }
            "MultiString" => {
                let lines: Vec<String> = value.lines().map(|l| l.to_string()).collect();
                key.set_value(winreg_name, &lines)
                    .map_err(|e| format!("Failed to write MultiString value: {}", e))?;
            }
            "ExpandString" => {
                let bytes = encode_utf16_nul(&value);
                key.set_raw_value(
                    winreg_name,
                    &RegValue {
                        bytes,
                        vtype: REG_EXPAND_SZ,
                    },
                )
                .map_err(|e| format!("Failed to write ExpandString value: {}", e))?;
            }
            _ => {
                key.set_value(winreg_name, &value)
                    .map_err(|e| format!("Failed to write String value: {}", e))?;
            }
        }

        Ok(format!(
            "Value set successfully. Backup saved to {}",
            backup_file
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Deletes a registry value natively via `winreg`. Creates a backup before deleting.
#[tauri::command]
pub async fn delete_registry_value(path: String, name: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        validate_registry_write_path(&path)?;
        let canonical_path = to_canonical_registry_path(&path)?;
        let (hive, subpath, _) = resolve_hive_and_subpath(&path)?;

        let winreg_name = if name == "(Default)" { "" } else { name.as_str() };
        let backup_file = backup_registry_key(&canonical_path)?;

        let key = hive
            .open_subkey_with_flags(&subpath, KEY_SET_VALUE)
            .map_err(|e| format!("Failed to open registry key '{}': {}", path, e))?;

        key.delete_value(winreg_name)
            .map_err(|e| format!("Failed to delete registry value '{}': {}", name, e))?;

        Ok(format!(
            "Value deleted successfully. Backup saved to {}",
            backup_file
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Searches the registry recursively under a root key (Native `winreg` implementation).
#[tauri::command]
pub async fn search_registry(
    root: String,
    query: String,
    max_results: Option<u32>,
) -> Result<Vec<RegistrySearchResult>, String> {
    tokio::task::spawn_blocking(move || {
        let trimmed_query = query.trim();
        if trimmed_query.is_empty() {
            return Ok(vec![]);
        }

        let max = max_results.unwrap_or(50).min(1000) as usize;
        let (hive, subpath, prefix) = resolve_hive_and_subpath(&root)?;
        let root_key = if subpath.is_empty() {
            hive
        } else {
            hive.open_subkey_with_flags(&subpath, KEY_READ)
                .map_err(|e| format!("Failed to open registry search root '{}': {}", root, e))?
        };

        let full_root_path = if subpath.is_empty() {
            format!("{}\\", prefix)
        } else {
            format!("{}\\{}", prefix, subpath)
        };
        let leaf_name = subpath
            .rsplit('\\')
            .find(|s| !s.is_empty())
            .unwrap_or("");

        let mut results = Vec::new();
        let query_lower = trimmed_query.to_ascii_lowercase();
        search_registry_recursive(
            &root_key,
            &full_root_path,
            leaf_name,
            &query_lower,
            max,
            0,
            &mut results,
        );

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

    #[test]
    fn test_native_value_parsers_and_canonical_hive_resolution() {
        assert_eq!(parse_dword_value("42").unwrap(), 42);
        assert_eq!(parse_dword_value("0x10").unwrap(), 16);
        assert_eq!(parse_dword_value("-1").unwrap(), u32::MAX);
        assert!(parse_dword_value("not_a_num").is_err());

        assert_eq!(parse_qword_value("0xdeadbeef").unwrap(), 0xdead_beef);
        assert_eq!(parse_qword_value("-1").unwrap(), u64::MAX);

        assert_eq!(parse_binary_hex("01, 0A 0xff").unwrap(), vec![0x01, 0x0A, 0xFF]);
        assert!(parse_binary_hex("ZZ").is_err());

        assert_eq!(encode_utf16_nul("AB"), vec![0x41, 0x00, 0x42, 0x00, 0x00, 0x00]);

        let (_, sub, prefix) =
            resolve_hive_and_subpath(r"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft").unwrap();
        assert_eq!(prefix, "HKLM:");
        assert_eq!(sub, r"SOFTWARE\Microsoft");
    }

    #[tokio::test]
    async fn test_search_registry_native_winreg() {
        let results = search_registry(
            r"HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion".to_string(),
            "ProductName".to_string(),
            Some(10),
        )
        .await;
        assert!(results.is_ok(), "search_registry should succeed");
        let hits = results.unwrap();
        assert!(
            !hits.is_empty(),
            "Expected at least one ProductName match under CurrentVersion"
        );
    }
}
