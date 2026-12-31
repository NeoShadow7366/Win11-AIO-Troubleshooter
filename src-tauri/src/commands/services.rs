use serde::{Deserialize, Serialize};

use crate::utils::powershell::{
    reject_ps_wildcards, run_powershell_env, run_powershell_json,
};

/// Critical system services that must NEVER be stopped, restarted, or reconfigured
/// to prevent OS instability, security bypass, or system crash.
const CRITICAL_SERVICES: &[&str] = &[
    "wuauserv",
    "WinDefend",
    "RpcSs",
    "RpcEptMapper",
    "DcomLaunch",
    "LSM",
    "SamSs",
    "lsass",
    "csrss",
    "smss",
    "wininit",
    "services",
    "CryptSvc",
    "BrokerInfrastructure",
    "SystemEventsBroker",
    "Power",
    "PlugPlay",
    "EventLog",
    "Winmgmt",
    "profsvc",
    "bfe",
    "mpssvc",
    "dhcp",
    "dnscache",
    "nsi",
    "schedule",
    "trustedinstaller",
    "gpsvc",
];

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ServiceInfo {
    pub name: String,
    pub display_name: String,
    pub status: String,
    pub start_type: String,
}

/// Raw deserialization target matching PowerShell's property names before normalization.
#[derive(Debug, Deserialize)]
struct RawServiceInfo {
    #[serde(alias = "Name")]
    name: Option<String>,
    #[serde(alias = "DisplayName")]
    display_name: Option<String>,
    #[serde(alias = "Status")]
    status: Option<serde_json::Value>,
    #[serde(alias = "StartType")]
    start_type: Option<serde_json::Value>,
}

/// Retrieves all Windows services and their status via PowerShell.
#[tauri::command]
pub async fn get_services() -> Result<Vec<ServiceInfo>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"Get-Service | Select-Object Name, DisplayName, @{Name='Status';Expression={$_.Status.ToString()}}, @{Name='StartType';Expression={$_.StartType.ToString()}} | ConvertTo-Json -Depth 3"#;

        let raw_services: Vec<RawServiceInfo> = run_powershell_json(script)?;

        let services: Vec<ServiceInfo> = raw_services
            .into_iter()
            .map(|raw| ServiceInfo {
                name: raw.name.unwrap_or_default(),
                display_name: raw.display_name.unwrap_or_default(),
                status: match raw.status {
                    Some(serde_json::Value::String(s)) => s,
                    Some(serde_json::Value::Number(n)) => match n.as_u64() {
                        Some(1) => "Stopped".to_string(),
                        Some(4) => "Running".to_string(),
                        _ => format!("Unknown({})", n),
                    },
                    _ => "Unknown".to_string(),
                },
                start_type: match raw.start_type {
                    Some(serde_json::Value::String(s)) => s,
                    Some(serde_json::Value::Number(n)) => match n.as_u64() {
                        Some(0) => "Boot".to_string(),
                        Some(1) => "System".to_string(),
                        Some(2) => "Automatic".to_string(),
                        Some(3) => "Manual".to_string(),
                        Some(4) => "Disabled".to_string(),
                        _ => format!("Unknown({})", n),
                    },
                    _ => "Unknown".to_string(),
                },
            })
            .collect();

        Ok(services)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

fn is_critical_service(name: &str) -> bool {
    let trimmed = name.trim();
    CRITICAL_SERVICES
        .iter()
        .any(|&s| s.eq_ignore_ascii_case(trimmed))
}

/// Start a Windows service by name. Blocked for critical system services.
#[tauri::command]
pub async fn start_service(name: String) -> Result<String, String> {
    reject_ps_wildcards(&name, "Service name")?;
    if is_critical_service(&name) {
        return Err(format!(
            "Service '{}' is a critical system service and cannot be modified through this tool.",
            name
        ));
    }

    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            "Start-Service -Name $env:AIO_SVC_NAME -ErrorAction Stop",
            &[("AIO_SVC_NAME", &name)],
        )?;
        Ok(format!("Service '{}' started successfully.", name))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Stop a Windows service by name. Blocked for critical system services.
#[tauri::command]
pub async fn stop_service(name: String) -> Result<String, String> {
    reject_ps_wildcards(&name, "Service name")?;
    if is_critical_service(&name) {
        return Err(format!(
            "Service '{}' is a critical system service and cannot be stopped through this tool.",
            name
        ));
    }

    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            "Stop-Service -Name $env:AIO_SVC_NAME -Force -ErrorAction Stop",
            &[("AIO_SVC_NAME", &name)],
        )?;
        Ok(format!("Service '{}' stopped successfully.", name))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Restart a Windows service by name (stop then start). Blocked for critical system services.
#[tauri::command]
pub async fn restart_service(name: String) -> Result<String, String> {
    reject_ps_wildcards(&name, "Service name")?;
    if is_critical_service(&name) {
        return Err(format!(
            "Service '{}' is a critical system service and cannot be modified through this tool.",
            name
        ));
    }

    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            "Restart-Service -Name $env:AIO_SVC_NAME -Force -ErrorAction Stop",
            &[("AIO_SVC_NAME", &name)],
        )?;
        Ok(format!("Service '{}' restarted successfully.", name))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Change a Windows service's startup type (Automatic, Manual, Disabled). Blocked for critical services.
#[tauri::command]
pub async fn set_service_start_type(name: String, start_type: String) -> Result<String, String> {
    reject_ps_wildcards(&name, "Service name")?;
    if is_critical_service(&name) {
        return Err(format!(
            "Service '{}' is a critical system service and its startup type cannot be modified.",
            name
        ));
    }

    let normalized = match start_type.trim() {
        "Automatic" => "Automatic",
        "Manual" => "Manual",
        "Disabled" => "Disabled",
        other => {
            return Err(format!(
                "Invalid startup type '{}'. Allowed values: Automatic, Manual, Disabled.",
                other
            ));
        }
    };

    tokio::task::spawn_blocking(move || {
        let script = format!(
            "Set-Service -Name $env:AIO_SVC_NAME -StartupType {} -ErrorAction Stop",
            normalized
        );
        run_powershell_env(&script, &[("AIO_SVC_NAME", &name)])?;
        Ok(format!(
            "Service '{}' startup type set to {}.",
            name, normalized
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get detailed insights for a specific Windows service: executable path and description.
#[tauri::command]
pub async fn get_service_insights(service_id: String) -> Result<ServiceInsightResult, String> {
    reject_ps_wildcards(&service_id, "Service ID")?;
    tokio::task::spawn_blocking(move || {
        let script = r#"$wql = $env:AIO_SVC_ID.Replace('\', '\\').Replace("'", "\'")
$svc = Get-CimInstance Win32_Service -Filter ("Name='" + $wql + "'") -ErrorAction SilentlyContinue
if ($svc) {
    [PSCustomObject]@{
        PathName = $svc.PathName
        Description = $svc.Description
        StartMode = $svc.StartMode
        State = $svc.State
        ProcessId = $svc.ProcessId
    } | ConvertTo-Json -Depth 3
} else {
    Write-Output '{}'
}"#;

        let raw = run_powershell_env(script, &[("AIO_SVC_ID", &service_id)])?;
        if raw.is_empty() || raw == "{}" {
            return Ok(ServiceInsightResult {
                executable_path: None,
                description: None,
                start_mode: None,
                state: None,
                process_id: None,
            });
        }

        let parsed: serde_json::Value =
            serde_json::from_str(&raw).map_err(|e| format!("JSON parse error: {}", e))?;

        Ok(ServiceInsightResult {
            executable_path: parsed.get("PathName").and_then(|v| v.as_str()).map(String::from),
            description: parsed
                .get("Description")
                .and_then(|v| v.as_str())
                .map(String::from),
            start_mode: parsed
                .get("StartMode")
                .and_then(|v| v.as_str())
                .map(String::from),
            state: parsed.get("State").and_then(|v| v.as_str()).map(String::from),
            process_id: parsed
                .get("ProcessId")
                .and_then(|v| v.as_u64())
                .map(|n| n as u32),
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[derive(Debug, Serialize, Clone)]
pub struct ServiceInsightResult {
    pub executable_path: Option<String>,
    pub description: Option<String>,
    pub start_mode: Option<String>,
    pub state: Option<String>,
    pub process_id: Option<u32>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::powershell::escape_ps_single_quoted;

    #[test]
    fn escapes_ascii_and_unicode_single_quotes() {
        let raw = "Svc'A\u{2018}B\u{2019}C\u{201A}D\u{201B}E";
        assert_eq!(escape_ps_single_quoted(raw), "Svc''A''B''C''D''E");
    }

    #[tokio::test]
    async fn rejects_wildcard_service_names() {
        for bad in ["*", "wuauserv?", "svc[1]", ""] {
            assert!(start_service(bad.to_string()).await.is_err());
            assert!(stop_service(bad.to_string()).await.is_err());
            assert!(restart_service(bad.to_string()).await.is_err());
            assert!(set_service_start_type(bad.to_string(), "Manual".to_string()).await.is_err());
        }
    }

    #[tokio::test]
    async fn blocks_critical_service_start_type_and_stop() {
        let err = set_service_start_type("RpcSs".to_string(), "Disabled".to_string()).await;
        assert!(err.is_err());
        assert!(err.unwrap_err().contains("critical system service"));

        for svc in [
            "profsvc",
            "bfe",
            "mpssvc",
            "dhcp",
            "dnscache",
            "nsi",
            "schedule",
            "trustedinstaller",
            "gpsvc",
        ] {
            let stop_res = stop_service(svc.to_string()).await;
            assert!(stop_res.is_err(), "stop_service must block {}", svc);
        }
    }

    #[tokio::test]
    async fn rejects_invalid_service_startup_type() {
        let err = set_service_start_type("Spooler".to_string(), "Boot".to_string()).await;
        assert!(err.is_err());
        assert!(err.unwrap_err().contains("Allowed values"));
    }
}
