use serde::{Deserialize, Serialize};

use crate::utils::powershell::run_powershell;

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


/// Reads both User and System environment variables from the registry.
#[tauri::command]
pub async fn get_env_vars() -> Result<EnvVarsData, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
function Get-EnvVarsFromPath($path, $scope) {
    $item = Get-Item $path -ErrorAction SilentlyContinue
    if (!$item) { return @() }
    $results = @()
    foreach ($name in $item.GetValueNames()) {
        if ($name -eq '') { continue }
        $value = $item.GetValue($name, '', 'DoNotExpandEnvironmentNames')
        $expanded = [Environment]::ExpandEnvironmentVariables($value)
        $kind = $item.GetValueKind($name)
        $typeStr = if ($kind -eq 'ExpandString') { 'REG_EXPAND_SZ' } else { 'REG_SZ' }
        $results += [PSCustomObject]@{
            name = $name
            value = $value
            expanded_value = $expanded
            var_type = $typeStr
            scope = $scope
        }
    }
    $results
}
$user = @(Get-EnvVarsFromPath 'HKCU:\Environment' 'User')
$system = @(Get-EnvVarsFromPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment' 'System')
[PSCustomObject]@{ user_vars = $user; system_vars = $system } | ConvertTo-Json -Depth 5
"#;

        let raw = run_powershell(script)?;
        if raw.trim().is_empty() {
            return Ok(EnvVarsData {
                user_vars: vec![],
                system_vars: vec![],
            });
        }

        let parsed: serde_json::Value =
            serde_json::from_str(&raw).map_err(|e| format!("JSON parse error: {}", e))?;

        fn parse_vars(val: &serde_json::Value) -> Vec<EnvVar> {
            match val {
                serde_json::Value::Array(arr) => arr
                    .iter()
                    .filter_map(|v| {
                        Some(EnvVar {
                            name: v.get("name")?.as_str()?.to_string(),
                            value: v.get("value")?.as_str().unwrap_or_default().to_string(),
                            expanded_value: v
                                .get("expanded_value")?
                                .as_str()
                                .unwrap_or_default()
                                .to_string(),
                            var_type: v
                                .get("var_type")?
                                .as_str()
                                .unwrap_or("REG_SZ")
                                .to_string(),
                            scope: v.get("scope")?.as_str()?.to_string(),
                        })
                    })
                    .collect(),
                serde_json::Value::Object(_) => {
                    // Single object (PowerShell unwraps single-element arrays)
                    if let Some(name) = val.get("name").and_then(|v| v.as_str()) {
                        vec![EnvVar {
                            name: name.to_string(),
                            value: val
                                .get("value")
                                .and_then(|v| v.as_str())
                                .unwrap_or_default()
                                .to_string(),
                            expanded_value: val
                                .get("expanded_value")
                                .and_then(|v| v.as_str())
                                .unwrap_or_default()
                                .to_string(),
                            var_type: val
                                .get("var_type")
                                .and_then(|v| v.as_str())
                                .unwrap_or("REG_SZ")
                                .to_string(),
                            scope: val
                                .get("scope")
                                .and_then(|v| v.as_str())
                                .unwrap_or_default()
                                .to_string(),
                        }]
                    } else {
                        vec![]
                    }
                }
                _ => vec![],
            }
        }

        let user_vars = parsed
            .get("user_vars")
            .map(|v| parse_vars(v))
            .unwrap_or_default();
        let system_vars = parsed
            .get("system_vars")
            .map(|v| parse_vars(v))
            .unwrap_or_default();

        Ok(EnvVarsData {
            user_vars,
            system_vars,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// PowerShell snippet that broadcasts WM_SETTINGCHANGE so other processes
/// pick up the environment change immediately.
const BROADCAST_SETTING_CHANGE: &str = r#"
if (-not ([System.Management.Automation.PSTypeName]'Win32.NativeMethods').Type) {
    Add-Type -Namespace Win32 -Name NativeMethods -MemberDefinition @'
[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern IntPtr SendMessageTimeout(
    IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam,
    uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
'@
}
$result = [UIntPtr]::Zero
[Win32.NativeMethods]::SendMessageTimeout(
    [IntPtr]0xFFFF, 0x001A, [UIntPtr]::Zero, 'Environment',
    0x0002, 5000, [ref]$result) | Out-Null
"#;

/// Writes or updates an environment variable in the registry and broadcasts
/// WM_SETTINGCHANGE.
#[tauri::command]
pub async fn set_env_var(
    scope: String,
    name: String,
    value: String,
    var_type: String,
) -> Result<String, String> {
    // Basic validation
    if name.trim().is_empty() {
        return Err("Variable name cannot be empty".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let reg_path = if scope == "User" {
            "HKCU:\\Environment"
        } else {
            "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"
        };

        let ps_type = if var_type == "REG_EXPAND_SZ" {
            "ExpandString"
        } else {
            "String"
        };

        let sanitized_name = name.replace('\'', "''");
        let sanitized_value = value.replace('\'', "''");

        let script = format!(
            r#"Set-ItemProperty -Path '{}' -Name '{}' -Value '{}' -Type {}
{}"#,
            reg_path, sanitized_name, sanitized_value, ps_type, BROADCAST_SETTING_CHANGE
        );

        run_powershell(&script)?;
        Ok(format!(
            "Variable '{}' saved to {} scope",
            name, scope
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Deletes an environment variable from the registry and broadcasts
/// WM_SETTINGCHANGE.
#[tauri::command]
pub async fn delete_env_var(scope: String, name: String) -> Result<String, String> {
    if name.trim().is_empty() {
        return Err("Variable name cannot be empty".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let reg_path = if scope == "User" {
            "HKCU:\\Environment"
        } else {
            "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"
        };

        let sanitized_name = name.replace('\'', "''");

        let script = format!(
            r#"Remove-ItemProperty -Path '{}' -Name '{}' -ErrorAction Stop
{}"#,
            reg_path, sanitized_name, BROADCAST_SETTING_CHANGE
        );

        run_powershell(&script)?;
        Ok(format!(
            "Variable '{}' deleted from {} scope",
            name, scope
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Exports all environment variables for a given scope as a formatted JSON string.
#[tauri::command]
pub async fn export_env_vars(scope: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let reg_path = if scope == "User" {
            "HKCU:\\Environment"
        } else {
            "HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment"
        };

        let script = format!(
            r#"
$item = Get-Item '{}' -ErrorAction SilentlyContinue
if (!$item) {{ Write-Output '[]'; return }}
$results = @()
foreach ($name in $item.GetValueNames()) {{
    if ($name -eq '') {{ continue }}
    $value = $item.GetValue($name, '', 'DoNotExpandEnvironmentNames')
    $kind = $item.GetValueKind($name)
    $typeStr = if ($kind -eq 'ExpandString') {{ 'REG_EXPAND_SZ' }} else {{ 'REG_SZ' }}
    $results += [PSCustomObject]@{{
        name = $name
        value = $value
        type = $typeStr
    }}
}}
$results | ConvertTo-Json -Depth 5
"#,
            reg_path
        );

        let raw = run_powershell(&script)?;
        // Re-format to ensure valid JSON output
        let parsed: serde_json::Value =
            serde_json::from_str(raw.trim()).map_err(|e| format!("JSON parse error: {}", e))?;
        serde_json::to_string_pretty(&parsed)
            .map_err(|e| format!("JSON serialization error: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}
