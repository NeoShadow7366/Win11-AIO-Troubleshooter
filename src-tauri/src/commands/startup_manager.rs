use std::path::{Component, Path};

use serde::{Deserialize, Serialize};

use crate::utils::powershell::{run_powershell_env, run_powershell_json};

// ─── Public Structs ───

#[derive(Debug, Serialize, Clone)]
pub struct StartupItem {
    pub name: String,
    pub command: Option<String>,
    pub location: String,
    pub source: String, // "Registry", "StartupFolder", "ScheduledTask"
    pub enabled: bool,
    pub publisher: Option<String>,
}

// ─── Deserialization helpers ───

#[derive(Debug, Deserialize)]
struct PsRegistryItem {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Command", default)]
    command: Option<String>,
    #[serde(alias = "Location", default)]
    location: Option<String>,
    #[serde(alias = "Enabled", default)]
    enabled: Option<bool>,
    #[serde(alias = "Publisher", default)]
    publisher: Option<String>,
}

#[derive(Debug, Deserialize)]
struct PsScheduledTaskItem {
    #[serde(alias = "TaskName", default)]
    task_name: Option<String>,
    #[serde(alias = "Command", default)]
    command: Option<String>,
    #[serde(alias = "TaskPath", default)]
    task_path: Option<String>,
    #[serde(alias = "State", default)]
    state: Option<String>,
}

// ─── Location Validation Helpers ───

const ALLOWED_REGISTRY_RUN_PREFIXES: &[&str] = &[
    r"hklm:\software\microsoft\windows\currentversion\run",
    r"hklm:\software\microsoft\windows\currentversion\runonce",
    r"hklm:\software\wow6432node\microsoft\windows\currentversion\run",
    r"hklm:\software\wow6432node\microsoft\windows\currentversion\runonce",
    r"hkcu:\software\microsoft\windows\currentversion\run",
    r"hkcu:\software\microsoft\windows\currentversion\runonce",
    r"hkcu:\software\wow6432node\microsoft\windows\currentversion\run",
    r"hkcu:\software\wow6432node\microsoft\windows\currentversion\runonce",
];

fn validate_registry_startup_location(location: &str) -> Result<(), String> {
    let norm = location
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();

    let allowed = ALLOWED_REGISTRY_RUN_PREFIXES
        .iter()
        .any(|prefix| norm == *prefix || norm.starts_with(&format!("{}\\", prefix)));

    if allowed {
        Ok(())
    } else {
        Err(format!(
            "Disallowed startup registry location '{}': must be a standard Run/RunOnce key.",
            location
        ))
    }
}

fn validate_startup_folder_location(location: &str) -> Result<(), String> {
    let trimmed = location.trim();
    if trimmed.is_empty() {
        return Err("Startup folder location cannot be empty.".to_string());
    }
    let path = Path::new(trimmed);
    if path
        .components()
        .any(|c| matches!(c, Component::ParentDir))
    {
        return Err("Startup folder location must not contain parent traversal ('..').".to_string());
    }

    let norm = trimmed
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_ascii_lowercase();

    let mut allowed_roots = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        if !appdata.trim().is_empty() {
            allowed_roots.push(format!(
                r"{}\microsoft\windows\start menu\programs\startup",
                appdata.trim().replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase()
            ));
        }
    }
    let prog_data = std::env::var("ProgramData")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| r"C:\ProgramData".to_string());
    allowed_roots.push(format!(
        r"{}\microsoft\windows\start menu\programs\startup",
        prog_data.trim().replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase()
    ));

    let allowed = allowed_roots
        .iter()
        .any(|root| norm == *root || norm.starts_with(&format!("{}\\", root)));

    if allowed {
        Ok(())
    } else {
        Err(format!(
            "Disallowed Startup folder path '{}': must be inside user or common Startup directory.",
            location
        ))
    }
}

// ─── Commands ───

/// List all startup items from Registry, Startup Folder, and Scheduled Tasks (logon triggers).
#[tauri::command]
pub async fn get_startup_items() -> Result<Vec<StartupItem>, String> {
    tokio::task::spawn_blocking(|| {
        let mut items = Vec::new();

        // 1. Registry Run keys (both enabled and disabled with ~DISABLED~ prefix)
        if let Ok(reg_items) = get_registry_startup() {
            items.extend(reg_items);
        }

        // 2. Startup Folder
        if let Ok(folder_items) = get_startup_folder() {
            items.extend(folder_items);
        }

        // 3. Scheduled Tasks with logon triggers
        if let Ok(task_items) = get_scheduled_tasks() {
            items.extend(task_items);
        }

        // Sort by name
        items.sort_by_key(|a| a.name.to_lowercase());

        Ok(items)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Toggle a startup item on or off.
#[tauri::command]
pub async fn toggle_startup_item(
    name: String,
    source: String,
    location: String,
    enabled: bool,
) -> Result<(), String> {
    tokio::task::spawn_blocking(move || match source.as_str() {
        "Registry" => toggle_registry_item(&name, &location, enabled),
        "StartupFolder" => toggle_folder_item(&name, &location, enabled),
        "ScheduledTask" => toggle_scheduled_task(&name, &location, enabled),
        _ => Err(format!("Unknown source: {}", source)),
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

// ─── Registry Startup (publisher extracted inline) ───

fn get_registry_startup() -> Result<Vec<StartupItem>, String> {
    // Publisher extraction is done inline in the PowerShell script
    // to avoid spawning a separate PowerShell process per item
    let script = r#"
$items = @()
$paths = @(
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
    'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
    'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce'
)
foreach ($path in $paths) {
    if (Test-Path $path) {
        $props = Get-ItemProperty $path -ErrorAction SilentlyContinue
        if ($props) {
            $props.PSObject.Properties | Where-Object {
                $_.Name -notlike 'PS*' -and $_.Name -ne '(default)'
            } | ForEach-Object {
                $isDisabled = $_.Name.StartsWith('~DISABLED~')
                $displayName = if ($isDisabled) { $_.Name.Substring(10) } else { $_.Name }
                $cmd = $_.Value

                # Extract publisher inline
                $pub = $null
                try {
                    $exePath = $null
                    if ($cmd -match '^"([^"]+)"') { $exePath = $Matches[1] }
                    elseif ($cmd -match '^([^\s]+)') { $exePath = $Matches[1] }
                    if ($exePath -and ($exePath -like '*\*' -or $exePath -like '*/*') -and (Test-Path $exePath -ErrorAction SilentlyContinue)) {
                        $pub = (Get-Item $exePath -ErrorAction SilentlyContinue).VersionInfo.CompanyName
                    }
                } catch {}

                $items += [PSCustomObject]@{
                    Name = $displayName
                    Command = $cmd
                    Location = $path
                    Enabled = -not $isDisabled
                    Publisher = if ($pub) { $pub } else { $null }
                }
            }
        }
    }
}
$items | ConvertTo-Json -Depth 3
"#;

    let parsed: Vec<PsRegistryItem> = run_powershell_json(script).unwrap_or_default();

    Ok(parsed
        .into_iter()
        .filter_map(|item| {
            let name = item.name?;
            if name.is_empty() {
                return None;
            }
            let publisher = item.publisher.filter(|p| !p.is_empty());
            Some(StartupItem {
                name,
                command: item.command,
                location: item.location.unwrap_or_default(),
                source: "Registry".to_string(),
                enabled: item.enabled.unwrap_or(true),
                publisher,
            })
        })
        .collect())
}

// ─── Startup Folder (publisher extracted inline) ───

fn get_startup_folder() -> Result<Vec<StartupItem>, String> {
    let script = r#"
$items = @()
$startup = [Environment]::GetFolderPath('Startup')
$common = [Environment]::GetFolderPath('CommonStartup')
@($startup, $common) | ForEach-Object {
    if ($_ -and (Test-Path $_)) {
        Get-ChildItem $_ -File -ErrorAction SilentlyContinue | ForEach-Object {
            $isDisabled = $_.Extension -eq '.disabled'
            $displayName = $_.BaseName

            # Extract publisher inline for .exe and .lnk files
            $pub = $null
            try {
                if ($_.Extension -eq '.lnk') {
                    $shell = New-Object -ComObject WScript.Shell
                    $target = $shell.CreateShortcut($_.FullName).TargetPath
                    if ($target -and (Test-Path $target -ErrorAction SilentlyContinue)) {
                        $pub = (Get-Item $target -ErrorAction SilentlyContinue).VersionInfo.CompanyName
                    }
                } elseif ($_.Extension -eq '.exe') {
                    $pub = $_.VersionInfo.CompanyName
                }
            } catch {}

            $items += [PSCustomObject]@{
                Name = $displayName
                Command = $_.FullName
                Location = $_.DirectoryName
                Enabled = -not $isDisabled
                Publisher = if ($pub) { $pub } else { $null }
            }
        }
    }
}
$items | ConvertTo-Json -Depth 3
"#;

    let parsed: Vec<PsRegistryItem> = run_powershell_json(script).unwrap_or_default();

    Ok(parsed
        .into_iter()
        .filter_map(|item| {
            let name = item.name?;
            let publisher = item.publisher.filter(|p| !p.is_empty());
            Some(StartupItem {
                name,
                command: item.command,
                location: item.location.unwrap_or_default(),
                source: "StartupFolder".to_string(),
                enabled: item.enabled.unwrap_or(true),
                publisher,
            })
        })
        .collect())
}

// ─── Scheduled Tasks ───

fn get_scheduled_tasks() -> Result<Vec<StartupItem>, String> {
    let script = r#"
@(Get-ScheduledTask -ErrorAction SilentlyContinue | Where-Object {
    $_.Triggers | Where-Object { $_.CimClass.CimClassName -eq 'MSFT_TaskLogonTrigger' }
} | Select-Object TaskName,
    @{N='Command';E={($_.Actions | Select-Object -First 1).Execute}},
    TaskPath,
    State) | ConvertTo-Json -Depth 3
"#;

    let parsed: Vec<PsScheduledTaskItem> = run_powershell_json(script).unwrap_or_default();

    Ok(parsed
        .into_iter()
        .filter_map(|item| {
            let name = item.task_name?;
            let state = item.state.unwrap_or_default();
            Some(StartupItem {
                name,
                command: item.command,
                location: item.task_path.unwrap_or_else(|| "\\".to_string()),
                source: "ScheduledTask".to_string(),
                enabled: state != "Disabled",
                publisher: None,
            })
        })
        .collect())
}

// ─── Toggle helpers ───

fn toggle_registry_item(name: &str, location: &str, enabled: bool) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("Startup item name cannot be empty.".to_string());
    }
    validate_registry_startup_location(location)?;

    let script = if enabled {
        r#"Rename-ItemProperty -LiteralPath $env:AIO_LOC -Name ('~DISABLED~' + $env:AIO_NAME) -NewName $env:AIO_NAME -ErrorAction Stop"#
    } else {
        r#"Rename-ItemProperty -LiteralPath $env:AIO_LOC -Name $env:AIO_NAME -NewName ('~DISABLED~' + $env:AIO_NAME) -ErrorAction Stop"#
    };

    run_powershell_env(script, &[("AIO_LOC", location), ("AIO_NAME", name)]).map(|_| ())
}

fn toggle_folder_item(name: &str, location: &str, enabled: bool) -> Result<(), String> {
    if name.trim().is_empty() || name.contains('\\') || name.contains('/') || name.contains("..") {
        return Err("Invalid startup file name.".to_string());
    }
    validate_startup_folder_location(location)?;

    let script = if enabled {
        r#"
$escaped = [Management.Automation.WildcardPattern]::Escape($env:AIO_NAME)
Get-ChildItem -LiteralPath $env:AIO_LOC -File -ErrorAction Stop |
    Where-Object { $_.Extension -eq '.disabled' -and ($_.BaseName -eq $env:AIO_NAME -or $_.BaseName -like "$escaped.*") } |
    Rename-Item -NewName { $_.Name -replace '\.disabled$','' } -ErrorAction Stop
"#
    } else {
        r#"
$escaped = [Management.Automation.WildcardPattern]::Escape($env:AIO_NAME)
Get-ChildItem -LiteralPath $env:AIO_LOC -File -ErrorAction Stop |
    Where-Object { $_.Extension -ne '.disabled' -and ($_.BaseName -eq $env:AIO_NAME -or $_.Name -like "$escaped.*") } |
    Select-Object -First 1 |
    Rename-Item -NewName { $_.Name + '.disabled' } -ErrorAction Stop
"#
    };

    run_powershell_env(script, &[("AIO_LOC", location), ("AIO_NAME", name)]).map(|_| ())
}

fn toggle_scheduled_task(name: &str, location: &str, enabled: bool) -> Result<(), String> {
    if name.trim().is_empty() {
        return Err("Scheduled task name cannot be empty.".to_string());
    }
    let norm_loc = location.trim().replace('/', "\\").to_ascii_lowercase();
    if !enabled
        && (norm_loc == r"\microsoft\windows" || norm_loc.starts_with(r"\microsoft\windows\"))
    {
        return Err(format!(
            "Refusing to disable protected Windows system task '{}'.",
            name
        ));
    }

    let script = match (enabled, !location.trim().is_empty()) {
        (true, true) => {
            r#"Enable-ScheduledTask -TaskName $env:AIO_NAME -TaskPath $env:AIO_LOC -ErrorAction Stop | Out-Null"#
        }
        (true, false) => {
            r#"Enable-ScheduledTask -TaskName $env:AIO_NAME -ErrorAction Stop | Out-Null"#
        }
        (false, true) => {
            r#"Disable-ScheduledTask -TaskName $env:AIO_NAME -TaskPath $env:AIO_LOC -ErrorAction Stop | Out-Null"#
        }
        (false, false) => {
            r#"Disable-ScheduledTask -TaskName $env:AIO_NAME -ErrorAction Stop | Out-Null"#
        }
    };

    run_powershell_env(script, &[("AIO_LOC", location), ("AIO_NAME", name)]).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_startup_location_validation() {
        assert!(validate_registry_startup_location(
            r"HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run"
        )
        .is_ok());
        assert!(validate_registry_startup_location(
            r"HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\RunOnce"
        )
        .is_ok());
        assert!(validate_registry_startup_location(r"HKLM:\SYSTEM\CurrentControlSet").is_err());

        assert!(validate_startup_folder_location(
            r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs\Startup"
        )
        .is_ok());
        assert!(validate_startup_folder_location(r"C:\Windows\System32").is_err());
        assert!(validate_startup_folder_location(
            r"C:\ProgramData\Microsoft\Windows\Start Menu\Programs\Startup\..\..\Temp"
        )
        .is_err());
    }
}
