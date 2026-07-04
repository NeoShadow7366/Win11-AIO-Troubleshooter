use serde::Serialize;

use crate::utils::powershell::run_powershell;

#[derive(Debug, Serialize, Clone)]
pub struct PowerPlan {
    pub guid: String,
    pub name: String,
    pub is_active: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct PowerSetting {
    pub name: String,
    pub subgroup: String,
    pub ac_value: String,
    pub dc_value: String,
}

/// Well-known built-in power plan GUIDs that cannot be deleted.
const BUILTIN_PLAN_GUIDS: &[&str] = &[
    "381b4222-f694-41f0-9685-ff5bb260df2e", // Balanced
    "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", // High performance
    "a1841308-3541-4fab-bc81-f71556f20b4a", // Power saver
    "e9a42b02-d5df-448d-aa00-03f14749eb61", // Ultimate Performance
];

/// List all power plans and identify the active one.
#[tauri::command]
pub async fn get_power_plans() -> Result<Vec<PowerPlan>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
$plans = @()
$activeGuid = ((powercfg /getactivescheme) -replace '.*:\s*', '' -replace '\s*\(.*', '').Trim()
$output = powercfg /list
foreach ($line in $output) {
    if ($line -match 'GUID:\s*(\S+)\s+\((.+?)\)(\s+\*)?') {
        $plans += [PSCustomObject]@{
            guid = $Matches[1]
            name = $Matches[2]
            is_active = ($Matches[1] -eq $activeGuid)
        }
    }
}
$plans | ConvertTo-Json -Depth 3
"#;

        let output = run_powershell(script)
            .map_err(|e| format!("Failed to get power plans: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "null" {
            return Ok(Vec::new());
        }

        let arr: Vec<serde_json::Value> = if trimmed.starts_with('{') {
            vec![serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?]
        } else {
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?
        };

        let mut plans = Vec::new();
        for item in &arr {
            plans.push(PowerPlan {
                guid: item["guid"].as_str().unwrap_or("").to_string(),
                name: item["name"].as_str().unwrap_or("").to_string(),
                is_active: item["is_active"].as_bool().unwrap_or(false),
            });
        }

        Ok(plans)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Set the active power plan by GUID.
#[tauri::command]
pub async fn set_active_power_plan(guid: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        // Validate GUID format to prevent injection
        if !guid.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
            return Err("Invalid GUID format".to_string());
        }
        let script = format!("powercfg /setactive {}; 'OK'", guid);
        run_powershell(&script)
            .map_err(|e| format!("Failed to set active power plan: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get the settings for a specific power plan by GUID.
/// Parses the verbose output of `powercfg /query` into structured settings.
#[tauri::command]
pub async fn get_power_plan_settings(guid: String) -> Result<Vec<PowerSetting>, String> {
    tokio::task::spawn_blocking(move || {
        if !guid.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
            return Err("Invalid GUID format".to_string());
        }

        let script = format!(
            r#"
$output = powercfg /query {} 2>&1
$subgroup = 'General'
$settingName = ''
$settings = @()
$acValue = ''
$dcValue = ''

foreach ($line in $output) {{
    if ($line -match 'Subgroup GUID:.*\((.+)\)') {{
        $subgroup = $Matches[1].Trim()
    }}
    elseif ($line -match 'Power Setting GUID:.*\((.+)\)') {{
        # Save previous setting if we have one
        if ($settingName -ne '') {{
            $settings += [PSCustomObject]@{{
                name = $settingName
                subgroup = $subgroup
                ac_value = $acValue
                dc_value = $dcValue
            }}
        }}
        $settingName = $Matches[1].Trim()
        $acValue = ''
        $dcValue = ''
    }}
    elseif ($line -match 'Current AC Power Setting Index:\s*(.+)') {{
        $acValue = $Matches[1].Trim()
    }}
    elseif ($line -match 'Current DC Power Setting Index:\s*(.+)') {{
        $dcValue = $Matches[1].Trim()
    }}
}}

# Save the last setting
if ($settingName -ne '') {{
    $settings += [PSCustomObject]@{{
        name = $settingName
        subgroup = $subgroup
        ac_value = $acValue
        dc_value = $dcValue
    }}
}}

$settings | ConvertTo-Json -Depth 3
"#,
            guid
        );

        let output = run_powershell(&script)
            .map_err(|e| format!("Failed to get power plan settings: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "null" {
            return Ok(Vec::new());
        }

        let arr: Vec<serde_json::Value> = if trimmed.starts_with('{') {
            vec![serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?]
        } else {
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?
        };

        let mut settings = Vec::new();
        for item in &arr {
            settings.push(PowerSetting {
                name: item["name"].as_str().unwrap_or("").to_string(),
                subgroup: item["subgroup"].as_str().unwrap_or("").to_string(),
                ac_value: item["ac_value"].as_str().unwrap_or("").to_string(),
                dc_value: item["dc_value"].as_str().unwrap_or("").to_string(),
            });
        }

        Ok(settings)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Delete a custom power plan by GUID.
/// Built-in plans (Balanced, High Performance, Power Saver, Ultimate Performance) are protected.
#[tauri::command]
pub async fn delete_power_plan(guid: String) -> Result<String, String> {
    // Validate GUID format
    if !guid.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("Invalid GUID format".to_string());
    }

    // Block deletion of built-in plans
    let guid_lower = guid.to_lowercase();
    if BUILTIN_PLAN_GUIDS.iter().any(|&g| g == guid_lower) {
        return Err("Cannot delete a built-in power plan. Only custom plans can be deleted.".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let script = format!("powercfg /delete {}; 'OK'", guid);
        run_powershell(&script)
            .map_err(|e| format!("Failed to delete power plan: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}
