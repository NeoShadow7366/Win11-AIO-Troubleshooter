use serde::Serialize;
use crate::utils::powershell::run_powershell;

#[derive(Debug, Serialize, Clone)]
pub struct DriverInfo {
    pub name: String,
    pub device_name: String,
    pub manufacturer: String,
    pub status: String,
    pub driver_version: String,
    pub driver_date: String,
    pub device_class: String,
    pub inf_name: String,
    pub is_signed: bool,
    pub has_problem: bool,
    pub problem_code: Option<u32>,
    pub pnp_problem_code: Option<u32>,
    pub problem_description: Option<String>,
}

/// Map Windows ConfigManagerErrorCode to a human-readable description.
fn problem_code_description(code: u32) -> &'static str {
    match code {
        0 => "Working properly",
        1 => "Device is not configured correctly",
        3 => "Driver for this device might be corrupted",
        10 => "Device cannot start",
        12 => "Cannot find enough free resources to use",
        14 => "Device cannot work properly until you restart your computer",
        16 => "Windows cannot identify all the resources this device uses",
        18 => "Reinstall the drivers for this device",
        19 => "Windows cannot start this hardware device (registry problem)",
        21 => "Windows is removing this device",
        22 => "Device is disabled",
        24 => "Device is not present or not working properly",
        28 => "Drivers for this device are not installed",
        29 => "Device is disabled (firmware did not provide required resources)",
        31 => "Device is not working properly (Windows cannot load required drivers)",
        32 => "A driver for this device has been disabled",
        33 => "Windows cannot determine which resources are required for this device",
        34 => "Windows cannot determine the settings for this device",
        35 => "System firmware does not include enough information to configure this device",
        37 => "Windows cannot initialize the device driver",
        39 => "Windows cannot load the device driver (may be corrupted or missing)",
        41 => "Windows loaded the device driver but cannot find the device",
        43 => "Windows has stopped this device because it has reported problems",
        44 => "An application or service has shut down this device",
        45 => "Device is not currently connected to the computer",
        46 => "Windows cannot gain access to this hardware device",
        47 => "Windows cannot use this device (prepared for safe removal)",
        48 => "Software for this device has been blocked from starting",
        49 => "Windows cannot start new hardware devices (System Hive too large)",
        52 => "Windows cannot verify the digital signature for the drivers",
        _ => "Unknown device problem",
    }
}

/// Map Get-PnpDevice CM_PROB_ problem codes to human-readable descriptions.
/// Used as a fallback when ConfigManagerErrorCode is 0 but the device still has a problem.
fn pnp_problem_code_description(code: u32) -> Option<&'static str> {
    match code {
        0 => None, // No problem
        1 => Some("Not configured"),
        3 => Some("Out of memory"),
        10 => Some("Device cannot start"),
        12 => Some("Resource conflict"),
        14 => Some("Restart required"),
        16 => Some("Partially configured"),
        18 => Some("Reinstall required"),
        21 => Some("Device is being removed"),
        22 => Some("Device is disabled"),
        24 => Some("Device is not present"),
        28 => Some("Drivers not installed"),
        29 => Some("Disabled by firmware"),
        31 => Some("Failed to add device"),
        32 => Some("Service disabled"),
        34 => Some("Upper/lower filter driver missing"),
        43 => Some("Device stopped responding"),
        44 => Some("Device has been halted"),
        47 => Some("Previous instance still running"),
        50 => Some("Firmware stuck during reset"),
        52 => Some("Could not set device properties"),
        _ => Some("Unknown device problem"),
    }
}

/// List all installed PnP device drivers with status and version info.
#[tauri::command]
pub async fn get_drivers() -> Result<Vec<DriverInfo>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            try {
                # Single bulk CIM query for all signed drivers
                $signed = @{}
                Get-CimInstance Win32_PnPSignedDriver -ErrorAction SilentlyContinue | ForEach-Object {
                    $signed[$_.DeviceID] = $_
                }

                # Bulk query for driver versions from PnP device properties (fallback)
                $verMap = @{}
                try {
                    Get-PnpDeviceProperty -KeyName 'DEVPKEY_Device_DriverVersion' -ErrorAction SilentlyContinue | ForEach-Object {
                        if ($_.Data) { $verMap[$_.InstanceId] = $_.Data }
                    }
                } catch {}

                # Bulk query Win32_PnPEntity to get ConfigManagerErrorCode for all devices at once
                $entityMap = @{}
                try {
                    Get-CimInstance Win32_PnPEntity -ErrorAction SilentlyContinue |
                        Where-Object { $_.ConfigManagerErrorCode -ne $null } |
                        ForEach-Object { $entityMap[$_.PNPDeviceID] = $_.ConfigManagerErrorCode }
                } catch {}

                # Get device status from Get-PnpDevice (single call)
                $devices = Get-PnpDevice -ErrorAction Stop | ForEach-Object {
                    $drv = $signed[$_.InstanceId]

                    $dateStr = ""
                    if ($drv.DriverDate) {
                        try { $dateStr = $drv.DriverDate.ToString("yyyy-MM-dd") } catch {}
                    }

                    # Driver version: try signed driver first, then PnP property fallback
                    $ver = if ($drv.DriverVersion) { $drv.DriverVersion } else { "" }
                    if (-not $ver -and $verMap[$_.InstanceId]) { $ver = $verMap[$_.InstanceId] }

                    # Problem code from pre-built lookup
                    $errCode = $entityMap[$_.InstanceId]
                    $probCode = if ($errCode -ne $null -and $errCode -ne 0) { $errCode } else { $null }

                    [PSCustomObject]@{
                        Name         = $_.FriendlyName
                        DeviceName   = $_.Name
                        Manufacturer = if ($drv.Manufacturer) { $drv.Manufacturer } else { $_.Manufacturer }
                        Status       = $_.Status
                        Version      = $ver
                        DriverDate   = $dateStr
                        Class        = $_.Class
                        InfName      = if ($drv.InfName) { $drv.InfName } else { "" }
                        IsSigned     = if ($drv.IsSigned -ne $null) { [bool]$drv.IsSigned } else { $true }
                        HasProblem   = $_.Problem -ne $null -and $_.Problem -ne ""
                        ProblemCode  = $probCode
                        PnpProblemCode = try { if ($_.Problem -ne $null -and $_.Problem -ne "") { [int]$_.Problem } else { $null } } catch { $null }
                    }
                }
                $devices | ConvertTo-Json -Depth 3 -Compress
            } catch {
                "[]"
            }
        "#;

        let output = run_powershell(script)
            .map_err(|e| format!("Failed to get drivers: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "[]" || trimmed == "null" {
            return Ok(Vec::new());
        }

        let arr: Vec<serde_json::Value> = if trimmed.starts_with('{') {
            vec![serde_json::from_str(trimmed)
                .map_err(|e| format!("JSON parse error: {}", e))?]
        } else {
            serde_json::from_str(trimmed)
                .map_err(|e| format!("JSON parse error: {}", e))?
        };

        let mut drivers = Vec::new();
        for item in &arr {
            let name = item["Name"].as_str().unwrap_or("").to_string();
            let device_name = item["DeviceName"].as_str().unwrap_or("").to_string();
            let display = if name.is_empty() { device_name.clone() } else { name };

            let problem_code = item["ProblemCode"].as_u64().map(|c| c as u32);
            let pnp_problem_code = item["PnpProblemCode"].as_u64().map(|c| c as u32);
            let has_problem = item["HasProblem"].as_bool().unwrap_or(false);

            // Use ConfigManagerErrorCode first; fall back to PnpDevice Problem code
            let problem_description = if let Some(c) = problem_code {
                Some(problem_code_description(c).to_string())
            } else if has_problem {
                if let Some(pnp_code) = pnp_problem_code {
                    pnp_problem_code_description(pnp_code).map(|d| d.to_string())
                } else {
                    Some("Device has a problem".to_string())
                }
            } else {
                None
            };

            drivers.push(DriverInfo {
                name: display,
                device_name,
                manufacturer: item["Manufacturer"].as_str().unwrap_or("Unknown").to_string(),
                status: item["Status"].as_str().unwrap_or("Unknown").to_string(),
                driver_version: item["Version"].as_str().unwrap_or("").to_string(),
                driver_date: item["DriverDate"].as_str().unwrap_or("").to_string(),
                device_class: item["Class"].as_str().unwrap_or("Other").to_string(),
                inf_name: item["InfName"].as_str().unwrap_or("").to_string(),
                is_signed: item["IsSigned"].as_bool().unwrap_or(true),
                has_problem,
                problem_code,
                pnp_problem_code,
                problem_description,
            });
        }

        // Sort: problems first, then by class, then by name
        drivers.sort_by(|a, b| {
            b.has_problem.cmp(&a.has_problem)
                .then_with(|| a.device_class.cmp(&b.device_class))
                .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
        });

        Ok(drivers)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}
