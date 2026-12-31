use std::collections::HashSet;
use std::time::Duration;

use serde::Serialize;
use winreg::enums::*;
use winreg::RegKey;

use crate::utils::powershell::run_powershell_env_with_timeout;

#[derive(Debug, Serialize, Clone)]
pub struct InstalledProgram {
    pub name: String,
    pub version: String,
    pub publisher: String,
    pub install_date: String,
    pub install_location: String,
    pub estimated_size_kb: u64,
    pub uninstall_string: String,
    pub is_system_component: bool,
}

/// Expand `%VAR%` environment placeholders so `REG_EXPAND_SZ` values in `winreg`
/// match strings already expanded by PowerShell's `Get-ItemProperty`.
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

/// Verify via native `winreg` that `target_uninstall` exactly matches a registered
/// `UninstallString` under `HKLM` (64-bit), `HKLM\SOFTWARE\WOW6432Node`, or `HKCU`,
/// and reject if `SystemComponent == 1`.
fn validate_registered_uninstall_string(target_uninstall: &str) -> Result<String, String> {
    let target = target_uninstall.trim();
    if target.is_empty() {
        return Err("No uninstall command available".to_string());
    }

    let roots = [
        (
            RegKey::predef(HKEY_LOCAL_MACHINE),
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            KEY_READ | KEY_WOW64_64KEY,
        ),
        (
            RegKey::predef(HKEY_LOCAL_MACHINE),
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
            KEY_READ,
        ),
        (
            RegKey::predef(HKEY_CURRENT_USER),
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            KEY_READ,
        ),
    ];

    let mut matched_command: Option<String> = None;

    for (hive, subkey_path, flags) in roots {
        let Ok(uninstall_root) = hive.open_subkey_with_flags(subkey_path, flags) else {
            continue;
        };

        for entry_name in uninstall_root.enum_keys().flatten() {
            let Ok(subkey) = uninstall_root.open_subkey_with_flags(&entry_name, flags) else {
                continue;
            };

            let Ok(reg_uninstall) = subkey.get_value::<String, _>("UninstallString") else {
                continue;
            };

            let raw_trimmed = reg_uninstall.trim();
            let expanded = expand_percent_vars(raw_trimmed);
            let expanded_trimmed = expanded.trim();

            if raw_trimmed == target || expanded_trimmed == target {
                let sys_dword = subkey.get_value::<u32, _>("SystemComponent").ok() == Some(1);
                let sys_str = subkey
                    .get_value::<String, _>("SystemComponent")
                    .ok()
                    .map(|v| v.trim() == "1")
                    .unwrap_or(false);

                if sys_dword || sys_str {
                    return Err(
                        "Refusing to uninstall a protected Windows system component.".to_string(),
                    );
                }

                matched_command = Some(expanded_trimmed.to_string());
            }
        }
    }

    matched_command.ok_or_else(|| {
        "Uninstall command does not match any registered installed program in the Windows Registry."
            .to_string()
    })
}

/// List all installed programs natively from the registry Uninstall keys via `winreg`.
#[tauri::command]
pub async fn get_installed_programs() -> Result<Vec<InstalledProgram>, String> {
    tokio::task::spawn_blocking(|| {
        let roots = [
            (
                RegKey::predef(HKEY_LOCAL_MACHINE),
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
                KEY_READ | KEY_WOW64_64KEY,
            ),
            (
                RegKey::predef(HKEY_LOCAL_MACHINE),
                r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
                KEY_READ,
            ),
            (
                RegKey::predef(HKEY_CURRENT_USER),
                r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
                KEY_READ,
            ),
        ];

        let mut seen: HashSet<String> = HashSet::new();
        let mut programs: Vec<InstalledProgram> = Vec::new();

        for (hive, subkey_path, flags) in roots {
            let Ok(uninstall_root) = hive.open_subkey_with_flags(subkey_path, flags) else {
                continue;
            };

            for entry_name in uninstall_root.enum_keys().flatten() {
                let Ok(subkey) = uninstall_root.open_subkey_with_flags(&entry_name, flags) else {
                    continue;
                };

                let Ok(display_name) = subkey.get_value::<String, _>("DisplayName") else {
                    continue;
                };
                if display_name.trim().is_empty() {
                    continue;
                }

                let version = subkey
                    .get_value::<String, _>("DisplayVersion")
                    .unwrap_or_default();
                let dedup_key = format!("{}|{}", display_name, version);
                if !seen.insert(dedup_key) {
                    continue;
                }

                let sys_dword = subkey.get_value::<u32, _>("SystemComponent").ok() == Some(1);
                let sys_str = subkey
                    .get_value::<String, _>("SystemComponent")
                    .ok()
                    .map(|v| v.trim() == "1")
                    .unwrap_or(false);
                let has_parent = subkey
                    .get_value::<String, _>("ParentKeyName")
                    .ok()
                    .map(|v| !v.trim().is_empty())
                    .unwrap_or(false);

                let publisher = subkey
                    .get_value::<String, _>("Publisher")
                    .unwrap_or_default();
                let install_date = subkey
                    .get_value::<String, _>("InstallDate")
                    .unwrap_or_default();
                let install_location = subkey
                    .get_value::<String, _>("InstallLocation")
                    .map(|v| expand_percent_vars(&v))
                    .unwrap_or_default();
                let estimated_size_kb = subkey
                    .get_value::<u32, _>("EstimatedSize")
                    .map(u64::from)
                    .or_else(|_| subkey.get_value::<u64, _>("EstimatedSize"))
                    .unwrap_or(0);
                let uninstall_string = subkey
                    .get_value::<String, _>("UninstallString")
                    .map(|v| expand_percent_vars(&v))
                    .unwrap_or_default();

                programs.push(InstalledProgram {
                    name: display_name,
                    version,
                    publisher,
                    install_date,
                    install_location,
                    estimated_size_kb,
                    uninstall_string,
                    is_system_component: sys_dword || sys_str || has_parent,
                });
            }
        }

        programs.sort_by_key(|a| a.name.to_ascii_lowercase());
        Ok(programs)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Uninstall a program using its verified Registry `UninstallString`. Runs elevated.
#[tauri::command]
pub async fn uninstall_program(uninstall_string: String) -> Result<String, String> {
    if uninstall_string.trim().is_empty() {
        return Err("No uninstall command available".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let verified_cmd = validate_registered_uninstall_string(&uninstall_string)?;

        let script = r#"
$cmd = $env:AIO_UNINSTALL
if ([string]::IsNullOrWhiteSpace($cmd)) { throw 'Empty uninstall command' }
$cmdExe = Join-Path $env:SystemRoot 'System32\cmd.exe'
$argsStr = '/d /s /c "' + $cmd + '"'
Start-Process -FilePath $cmdExe -ArgumentList $argsStr -WindowStyle Hidden -Wait -ErrorAction Stop
"#;
        run_powershell_env_with_timeout(
            script,
            &[("AIO_UNINSTALL", &verified_cmd)],
            Duration::from_secs(600),
        )
        .map(|_| "Uninstall process completed".to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_rejects_unregistered_uninstall_command() {
        let res = validate_registered_uninstall_string("calc.exe && whoami");
        assert!(res.is_err());
    }

    #[tokio::test]
    async fn test_get_installed_programs_native_winreg() {
        let programs = get_installed_programs()
            .await
            .expect("native get_installed_programs should succeed");
        assert!(
            !programs.is_empty(),
            "installed programs list should be non-empty on Windows"
        );
    }
}
