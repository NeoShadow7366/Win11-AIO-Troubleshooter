use serde::{Deserialize, Serialize};
use winreg::enums::*;
use winreg::{RegKey, RegValue, HKEY};

use crate::utils::powershell::reject_ps_wildcards;

const HWND_BROADCAST: isize = 0xFFFF;
const WM_SETTINGCHANGE: u32 = 0x001A;
const SMTO_ABORTIFHUNG: u32 = 0x0002;

#[link(name = "user32")]
extern "system" {
    fn SendMessageTimeoutW(
        hWnd: isize,
        Msg: u32,
        wParam: usize,
        lParam: *const u16,
        fuFlags: u32,
        uTimeout: u32,
        lpdwResult: *mut usize,
    ) -> isize;
}

fn broadcast_environment_change() {
    let wide: Vec<u16> = "Environment\0".encode_utf16().collect();
    let mut result: usize = 0;
    unsafe {
        let _ = SendMessageTimeoutW(
            HWND_BROADCAST,
            WM_SETTINGCHANGE,
            0,
            wide.as_ptr(),
            SMTO_ABORTIFHUNG,
            5000,
            &mut result,
        );
    }
}

fn decode_reg_utf16(bytes: &[u8]) -> String {
    let mut units = Vec::with_capacity(bytes.len() / 2);
    for chunk in bytes.chunks_exact(2) {
        let unit = u16::from_le_bytes([chunk[0], chunk[1]]);
        if unit == 0 {
            break;
        }
        units.push(unit);
    }
    String::from_utf16_lossy(&units)
}

fn encode_reg_utf16(value: &str) -> Vec<u8> {
    value
        .encode_utf16()
        .chain(std::iter::once(0))
        .flat_map(|u| u.to_le_bytes())
        .collect()
}

fn expand_percent_vars(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after_start = &rest[start + 1..];
        if let Some(end) = after_start.find('%') {
            let var_name = &after_start[..end];
            if !var_name.is_empty() {
                if let Ok(val) = std::env::var(var_name) {
                    out.push_str(&val);
                    rest = &after_start[end + 1..];
                    continue;
                }
            }
            out.push('%');
            out.push_str(var_name);
            out.push('%');
            rest = &after_start[end + 1..];
        } else {
            out.push_str(&rest[start..]);
            return out;
        }
    }
    out.push_str(rest);
    out
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EnvVar {
    pub name: String,
    pub value: String,
    pub expanded_value: String,
    pub var_type: String,
    pub scope: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EnvVarsData {
    pub user_vars: Vec<EnvVar>,
    pub system_vars: Vec<EnvVar>,
}

const CRITICAL_SYSTEM_ENV_VARS: &[&str] = &[
    "Path",
    "ComSpec",
    "SystemRoot",
    "windir",
    "PATHEXT",
    "TEMP",
    "TMP",
];

#[cfg_attr(not(test), allow(dead_code))]
fn resolve_scope_reg_path(scope: &str) -> Result<&'static str, String> {
    match scope {
        "User" => Ok(r"HKCU:\Environment"),
        "System" => Ok(r"HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
        _ => Err(format!(
            "Invalid environment variable scope '{}': must be 'User' or 'System'.",
            scope
        )),
    }
}

fn resolve_scope_key(scope: &str) -> Result<(HKEY, &'static str), String> {
    match scope {
        "User" => Ok((HKEY_CURRENT_USER, "Environment")),
        "System" => Ok((
            HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
        )),
        _ => Err(format!(
            "Invalid environment variable scope '{}': must be 'User' or 'System'.",
            scope
        )),
    }
}

fn read_env_vars_native(hive: HKEY, subkey: &str, scope: &str) -> Vec<EnvVar> {
    let root = RegKey::predef(hive);
    let Ok(key) = root.open_subkey_with_flags(subkey, KEY_READ) else {
        return Vec::new();
    };

    let mut vars = Vec::new();
    for item in key.enum_values().flatten() {
        let (name, reg_val) = item;
        if name.is_empty() {
            continue;
        }
        let var_type = match reg_val.vtype {
            REG_EXPAND_SZ => "REG_EXPAND_SZ",
            _ => "REG_SZ",
        };
        let value = match reg_val.vtype {
            REG_DWORD if reg_val.bytes.len() >= 4 => {
                u32::from_le_bytes(reg_val.bytes[0..4].try_into().unwrap_or([0; 4])).to_string()
            }
            _ => decode_reg_utf16(&reg_val.bytes),
        };
        let expanded_value = expand_percent_vars(&value);
        vars.push(EnvVar {
            name,
            value,
            expanded_value,
            var_type: var_type.to_string(),
            scope: scope.to_string(),
        });
    }
    vars.sort_by_key(|a| a.name.to_ascii_lowercase());
    vars
}

fn is_critical_system_env_var(name: &str) -> bool {
    let trimmed = name.trim();
    CRITICAL_SYSTEM_ENV_VARS
        .iter()
        .any(|crit| crit.eq_ignore_ascii_case(trimmed))
}

/// Reads both User and System environment variables natively from the registry via `winreg`.
#[tauri::command]
pub async fn get_env_vars() -> Result<EnvVarsData, String> {
    tokio::task::spawn_blocking(|| {
        let user_vars = read_env_vars_native(HKEY_CURRENT_USER, "Environment", "User");
        let system_vars = read_env_vars_native(
            HKEY_LOCAL_MACHINE,
            r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment",
            "System",
        );

        Ok(EnvVarsData {
            user_vars,
            system_vars,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Writes or updates an environment variable natively in the registry and broadcasts
/// WM_SETTINGCHANGE.
#[tauri::command]
pub async fn set_env_var(
    scope: String,
    name: String,
    value: String,
    var_type: String,
) -> Result<String, String> {
    reject_ps_wildcards(&name, "Environment variable name")?;
    if name.contains('=') {
        return Err("Invalid environment variable name".to_string());
    }
    let (hive, subkey) = resolve_scope_key(&scope)?;

    tokio::task::spawn_blocking(move || {
        let vtype = if var_type == "REG_EXPAND_SZ" {
            REG_EXPAND_SZ
        } else {
            REG_SZ
        };
        let root = RegKey::predef(hive);
        let key = root
            .open_subkey_with_flags(subkey, KEY_SET_VALUE)
            .map_err(|e| format!("Failed to open {} environment registry key: {}", scope, e))?;
        let reg_val = RegValue {
            bytes: encode_reg_utf16(&value),
            vtype,
        };
        key.set_raw_value(&name, &reg_val)
            .map_err(|e| format!("Failed to write environment variable '{}': {}", name, e))?;
        broadcast_environment_change();
        Ok(format!("Variable '{}' saved to {} scope", name, scope))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Deletes an environment variable natively from the registry and broadcasts
/// WM_SETTINGCHANGE.
#[tauri::command]
pub async fn delete_env_var(scope: String, name: String) -> Result<String, String> {
    reject_ps_wildcards(&name, "Environment variable name")?;
    let (hive, subkey) = resolve_scope_key(&scope)?;

    if scope == "System" && is_critical_system_env_var(&name) {
        return Err(format!(
            "Refusing to delete critical system environment variable '{}'.",
            name
        ));
    }

    tokio::task::spawn_blocking(move || {
        let root = RegKey::predef(hive);
        let key = root
            .open_subkey_with_flags(subkey, KEY_SET_VALUE)
            .map_err(|e| format!("Failed to open {} environment registry key: {}", scope, e))?;
        key.delete_value(&name)
            .map_err(|e| format!("Failed to delete environment variable '{}': {}", name, e))?;
        broadcast_environment_change();
        Ok(format!("Variable '{}' deleted from {} scope", name, scope))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Exports all environment variables for a given scope as a formatted JSON string.
#[tauri::command]
pub async fn export_env_vars(scope: String) -> Result<String, String> {
    let (hive, subkey) = resolve_scope_key(&scope)?;

    tokio::task::spawn_blocking(move || {
        #[derive(Serialize)]
        struct ExportEnvRow {
            name: String,
            value: String,
            #[serde(rename = "type")]
            var_type: String,
        }

        let rows: Vec<ExportEnvRow> = read_env_vars_native(hive, subkey, &scope)
            .into_iter()
            .map(|v| ExportEnvRow {
                name: v.name,
                value: v.value,
                var_type: v.var_type,
            })
            .collect();

        serde_json::to_string_pretty(&rows)
            .map_err(|e| format!("JSON serialization error: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_scope_validation_and_critical_system_env_protection() {
        assert!(resolve_scope_reg_path("User").is_ok());
        assert!(resolve_scope_reg_path("System").is_ok());
        assert!(resolve_scope_reg_path("Machine").is_err());
        assert!(resolve_scope_reg_path("Invalid").is_err());

        for crit in ["Path", "PATH", "ComSpec", "SystemRoot", "windir", "PATHEXT", "TEMP", "TMP"] {
            assert!(is_critical_system_env_var(crit));
        }
        assert!(!is_critical_system_env_var("MY_CUSTOM_VAR"));
    }

    #[tokio::test]
    async fn test_delete_env_var_blocks_system_path_and_unknown_scope() {
        let res = delete_env_var("System".to_string(), "Path".to_string()).await;
        assert!(res.is_err());

        let bad_scope = delete_env_var("Global".to_string(), "FOO".to_string()).await;
        assert!(bad_scope.is_err());

        for bad in ["*", "Pat?", "Path[1]", ""] {
            assert!(delete_env_var("System".to_string(), bad.to_string()).await.is_err());
            assert!(set_env_var("User".to_string(), bad.to_string(), "1".to_string(), "REG_SZ".to_string()).await.is_err());
        }
    }

    #[tokio::test]
    async fn test_get_env_vars_native_winreg() {
        let data = get_env_vars().await.expect("native get_env_vars should succeed");
        assert!(!data.system_vars.is_empty(), "system env vars should not be empty");
    }
}
