use std::time::Duration;

use serde::Serialize;
use winreg::enums::*;
use winreg::RegKey;

use crate::utils::powershell::{run_powershell, run_powershell_env_with_timeout};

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

/// List all installed programs from the registry Uninstall keys.
#[tauri::command]
pub async fn get_installed_programs() -> Result<Vec<InstalledProgram>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            $paths = @(
                'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
                'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
                'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
            )
            $seen = @{}
            $programs = foreach ($path in $paths) {
                Get-ItemProperty $path -ErrorAction SilentlyContinue | Where-Object {
                    $_.DisplayName -and $_.DisplayName.Trim() -ne ''
                } | ForEach-Object {
                    $key = $_.DisplayName + '|' + $_.DisplayVersion
                    if (-not $seen.ContainsKey($key)) {
                        $seen[$key] = $true
                        $isSys = $false
                        if ($_.SystemComponent -eq 1 -or $_.ParentKeyName) { $isSys = $true }
                        [PSCustomObject]@{
                            Name            = $_.DisplayName
                            Version         = if ($_.DisplayVersion) { $_.DisplayVersion } else { "" }
                            Publisher       = if ($_.Publisher) { $_.Publisher } else { "" }
                            InstallDate     = if ($_.InstallDate) { $_.InstallDate } else { "" }
                            InstallLocation = if ($_.InstallLocation) { $_.InstallLocation } else { "" }
                            EstimatedSizeKB = if ($_.EstimatedSize) { [uint64]$_.EstimatedSize } else { 0 }
                            UninstallString = if ($_.UninstallString) { $_.UninstallString } else { "" }
                            IsSystemComponent = $isSys
                        }
                    }
                }
            }
            $programs | Sort-Object Name | ConvertTo-Json -Depth 3 -Compress
        "#;

        let output = run_powershell(script)
            .map_err(|e| format!("Failed to get installed programs: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "[]" || trimmed == "null" {
            return Ok(Vec::new());
        }

        let arr: Vec<serde_json::Value> = if trimmed.starts_with('{') {
            vec![serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?]
        } else {
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?
        };

        let mut programs = Vec::new();
        for item in &arr {
            programs.push(InstalledProgram {
                name: item["Name"].as_str().unwrap_or("").to_string(),
                version: item["Version"].as_str().unwrap_or("").to_string(),
                publisher: item["Publisher"].as_str().unwrap_or("").to_string(),
                install_date: item["InstallDate"].as_str().unwrap_or("").to_string(),
                install_location: item["InstallLocation"].as_str().unwrap_or("").to_string(),
                estimated_size_kb: item["EstimatedSizeKB"].as_u64().unwrap_or(0),
                uninstall_string: item["UninstallString"].as_str().unwrap_or("").to_string(),
                is_system_component: item["IsSystemComponent"].as_bool().unwrap_or(false),
            });
        }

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
}
