use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

use crate::utils::powershell::run_powershell_with_timeout;

/// Represents a point-in-time snapshot of the system's software configuration.
/// Captures installed programs, services, startup items, drivers, and environment variables.
/// Can be compared against another snapshot to identify what changed.
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SystemSnapshot {
    /// Unique identifier for this snapshot
    pub id: String,
    /// User-provided label for this snapshot
    pub label: String,
    /// ISO 8601 timestamp of when the snapshot was taken
    pub timestamp: String,
    /// List of installed programs with version info
    pub programs: Vec<SnapshotProgram>,
    /// List of Windows services with their start types
    pub services: Vec<SnapshotService>,
    /// List of startup items
    pub startup_items: Vec<SnapshotStartupItem>,
    /// List of installed drivers
    pub drivers: Vec<SnapshotDriver>,
    /// Environment variables (user + system, with sensitive secrets redacted)
    pub env_vars: Vec<SnapshotEnvVar>,
    /// Summary counts for quick comparison
    pub counts: SnapshotCounts,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct SnapshotCounts {
    pub programs: usize,
    pub services: usize,
    pub startup_items: usize,
    pub drivers: usize,
    pub env_vars: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct SnapshotProgram {
    pub name: String,
    pub version: String,
    pub publisher: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct SnapshotService {
    pub name: String,
    pub display_name: String,
    pub status: String,
    pub start_type: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct SnapshotStartupItem {
    pub name: String,
    pub command: String,
    pub location: String,
    pub enabled: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct SnapshotDriver {
    pub name: String,
    pub version: String,
    pub provider: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct SnapshotEnvVar {
    pub name: String,
    pub value: String,
    pub scope: String,
}

/// The result of diffing two snapshots.
#[derive(Debug, Serialize, Clone)]
pub struct SnapshotDiff {
    pub before_id: String,
    pub after_id: String,
    pub before_label: String,
    pub after_label: String,
    pub before_timestamp: String,
    pub after_timestamp: String,
    /// Programs added in the "after" snapshot
    pub programs_added: Vec<SnapshotProgram>,
    /// Programs removed (present in "before" but not in "after")
    pub programs_removed: Vec<SnapshotProgram>,
    /// Programs with changed versions
    pub programs_changed: Vec<ChangedItem<SnapshotProgram>>,
    /// Services added
    pub services_added: Vec<SnapshotService>,
    /// Services removed
    pub services_removed: Vec<SnapshotService>,
    /// Services with changed status/start type
    pub services_changed: Vec<ChangedItem<SnapshotService>>,
    /// Startup items added
    pub startup_added: Vec<SnapshotStartupItem>,
    /// Startup items removed
    pub startup_removed: Vec<SnapshotStartupItem>,
    /// Startup items changed
    pub startup_changed: Vec<ChangedItem<SnapshotStartupItem>>,
    /// Drivers added
    pub drivers_added: Vec<SnapshotDriver>,
    /// Drivers removed
    pub drivers_removed: Vec<SnapshotDriver>,
    /// Drivers with changed versions
    pub drivers_changed: Vec<ChangedItem<SnapshotDriver>>,
    /// Env vars added
    pub env_vars_added: Vec<SnapshotEnvVar>,
    /// Env vars removed
    pub env_vars_removed: Vec<SnapshotEnvVar>,
    /// Env vars changed
    pub env_vars_changed: Vec<ChangedItem<SnapshotEnvVar>>,
    /// Total number of changes across all categories
    pub total_changes: usize,
}

#[derive(Debug, Serialize, Clone)]
pub struct ChangedItem<T> {
    pub before: T,
    pub after: T,
}

/// Summary of a saved snapshot (used for listing without loading full data).
#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SnapshotSummary {
    pub id: String,
    pub label: String,
    pub timestamp: String,
    pub counts: SnapshotCounts,
}

// ─── Raw PS deserialization ───

#[derive(Debug, Deserialize, Default)]
struct RawProgram {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Version", default)]
    version: Option<String>,
    #[serde(alias = "Publisher", default)]
    publisher: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawService {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "DisplayName", default)]
    display_name: Option<String>,
    #[serde(alias = "Status", default)]
    status: Option<String>,
    #[serde(alias = "StartType", default)]
    start_type: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawStartupItem {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Command", default)]
    command: Option<String>,
    #[serde(alias = "Location", default)]
    location: Option<String>,
    #[serde(alias = "Enabled", default)]
    enabled: Option<bool>,
}

#[derive(Debug, Deserialize, Default)]
struct RawDriver {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Version", default)]
    version: Option<String>,
    #[serde(alias = "Provider", default)]
    provider: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawEnvVar {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Value", default)]
    value: Option<String>,
    #[serde(alias = "Scope", default)]
    scope: Option<String>,
}

// ─── Helpers ───

const SENSITIVE_ENV_SUBSTRINGS: &[&str] = &[
    "TOKEN",
    "SECRET",
    "PASSWORD",
    "API_KEY",
    "PRIVATE_KEY",
    "CREDENTIAL",
    "AUTH",
];

fn redact_sensitive_env_value(key: &str, value: String) -> String {
    let upper = key.to_ascii_uppercase();
    if SENSITIVE_ENV_SUBSTRINGS
        .iter()
        .any(|pattern| upper.contains(pattern))
    {
        "[REDACTED]".to_string()
    } else {
        value
    }
}

/// Validate a snapshot ID to prevent path traversal.
/// Only alphanumeric characters and underscores are allowed.
fn validate_snapshot_id(id: &str) -> Result<(), String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
        return Err(format!(
            "Invalid snapshot ID '{}': only alphanumeric and underscores allowed.",
            id
        ));
    }
    Ok(())
}

/// Resolve the per-user snapshot storage directory.
/// Never falls back to world-readable `C:\Users\Public`.
fn get_snapshot_dir() -> Result<PathBuf, String> {
    let base = std::env::var("APPDATA")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var("LOCALAPPDATA")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .map(PathBuf::from)
        })
        .or_else(|| {
            std::env::var("USERPROFILE")
                .ok()
                .filter(|s| !s.trim().is_empty())
                .map(|p| PathBuf::from(p).join("AppData").join("Roaming"))
        })
        .ok_or_else(|| {
            "Unable to resolve per-user APPDATA directory for storing system snapshots.".to_string()
        })?;

    let dir = base.join("AIO-Troubleshooter").join("snapshots");
    std::fs::create_dir_all(&dir)
        .map_err(|e| format!("Failed to create snapshot directory: {}", e))?;
    Ok(dir)
}

fn generate_id() -> String {
    let now = chrono::Local::now();
    now.format("snap_%Y%m%d_%H%M%S").to_string()
}

fn parse_json_array<T: serde::de::DeserializeOwned + Default>(raw: &str) -> Vec<T> {
    if raw.is_empty() || raw.trim() == "[]" {
        return vec![];
    }
    serde_json::from_str::<Vec<T>>(raw)
        .or_else(|_| serde_json::from_str::<T>(raw).map(|s| vec![s]))
        .unwrap_or_default()
}

// ─── Commands ───

/// Take a snapshot of the current system state.
#[tauri::command]
pub async fn take_snapshot(label: String) -> Result<SnapshotSummary, String> {
    tokio::task::spawn_blocking(move || {
        let dir = get_snapshot_dir()?;
        let timeout = Duration::from_secs(60);

        // 1. Installed Programs
        let prog_script = r#"
            $paths = @(
                'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*',
                'HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*',
                'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*'
            )
            $seen = @{}
            $results = foreach ($path in $paths) {
                Get-ItemProperty $path -EA SilentlyContinue | Where-Object {
                    $_.DisplayName -and $_.DisplayName.Trim() -ne ''
                } | ForEach-Object {
                    $key = $_.DisplayName + '|' + $_.DisplayVersion
                    if (-not $seen.ContainsKey($key)) {
                        $seen[$key] = $true
                        [PSCustomObject]@{
                            Name = $_.DisplayName
                            Version = if ($_.DisplayVersion) { $_.DisplayVersion } else { "" }
                            Publisher = if ($_.Publisher) { $_.Publisher } else { "" }
                        }
                    }
                }
            }
            $results | Sort-Object Name | ConvertTo-Json -Depth 2 -Compress
        "#;

        // 2. Services
        let svc_script = r#"
            Get-Service | Select-Object Name, DisplayName, Status, StartType |
            ForEach-Object {
                [PSCustomObject]@{
                    Name = $_.Name
                    DisplayName = $_.DisplayName
                    Status = $_.Status.ToString()
                    StartType = $_.StartType.ToString()
                }
            } | ConvertTo-Json -Depth 2 -Compress
        "#;

        // 3. Startup Items
        let startup_script = r#"
            $results = @()
            # Registry Run keys
            $runKeys = @(
                'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run',
                'HKCU:\SOFTWARE\Microsoft\Windows\CurrentVersion\Run'
            )
            foreach ($key in $runKeys) {
                try {
                    $props = Get-ItemProperty $key -EA Stop
                    $props.PSObject.Properties | Where-Object {
                        $_.Name -notlike 'PS*' -and $_.Name -ne ''
                    } | ForEach-Object {
                        $results += [PSCustomObject]@{
                            Name = $_.Name
                            Command = $_.Value.ToString()
                            Location = $key
                            Enabled = $true
                        }
                    }
                } catch {}
            }
            # Task Manager startup (CIM)
            try {
                Get-CimInstance Win32_StartupCommand -EA Stop | ForEach-Object {
                    $results += [PSCustomObject]@{
                        Name = $_.Name
                        Command = $_.Command
                        Location = $_.Location
                        Enabled = $true
                    }
                }
            } catch {}
            $results | Sort-Object Name | ConvertTo-Json -Depth 2 -Compress
        "#;

        // 4. Drivers
        let driver_script = r#"
            Get-CimInstance Win32_PnPSignedDriver -EA SilentlyContinue |
            Where-Object { $_.DeviceName } |
            ForEach-Object {
                [PSCustomObject]@{
                    Name = $_.DeviceName
                    Version = if ($_.DriverVersion) { $_.DriverVersion } else { "" }
                    Provider = if ($_.DriverProviderName) { $_.DriverProviderName } else { "" }
                }
            } | Sort-Object Name | ConvertTo-Json -Depth 2 -Compress
        "#;

        // 5. Environment Variables
        let env_script = r#"
            $results = @()
            # User vars
            [System.Environment]::GetEnvironmentVariables('User').GetEnumerator() | ForEach-Object {
                $results += [PSCustomObject]@{
                    Name = $_.Key
                    Value = $_.Value
                    Scope = 'User'
                }
            }
            # Machine vars
            [System.Environment]::GetEnvironmentVariables('Machine').GetEnumerator() | ForEach-Object {
                $results += [PSCustomObject]@{
                    Name = $_.Key
                    Value = $_.Value
                    Scope = 'Machine'
                }
            }
            $results | Sort-Object Scope, Name | ConvertTo-Json -Depth 2 -Compress
        "#;

        // Execute all 5 PowerShell scripts concurrently (bounded by acquire_ps_permit())
        let (raw_progs, raw_svcs, raw_startup, raw_drivers, raw_env) = std::thread::scope(|s| {
            let h_progs = s.spawn(|| run_powershell_with_timeout(prog_script, timeout).unwrap_or_default());
            let h_svcs = s.spawn(|| run_powershell_with_timeout(svc_script, timeout).unwrap_or_default());
            let h_startup = s.spawn(|| run_powershell_with_timeout(startup_script, timeout).unwrap_or_default());
            let h_drivers = s.spawn(|| run_powershell_with_timeout(driver_script, timeout).unwrap_or_default());
            let h_env = s.spawn(|| run_powershell_with_timeout(env_script, timeout).unwrap_or_default());

            (
                h_progs.join().unwrap_or_default(),
                h_svcs.join().unwrap_or_default(),
                h_startup.join().unwrap_or_default(),
                h_drivers.join().unwrap_or_default(),
                h_env.join().unwrap_or_default(),
            )
        });

        // Parse
        let raw_progs: Vec<RawProgram> = parse_json_array(&raw_progs);
        let raw_svcs: Vec<RawService> = parse_json_array(&raw_svcs);
        let raw_startup: Vec<RawStartupItem> = parse_json_array(&raw_startup);
        let raw_drivers: Vec<RawDriver> = parse_json_array(&raw_drivers);
        let raw_env: Vec<RawEnvVar> = parse_json_array(&raw_env);

        let programs: Vec<SnapshotProgram> = raw_progs
            .into_iter()
            .map(|r| SnapshotProgram {
                name: r.name.unwrap_or_default(),
                version: r.version.unwrap_or_default(),
                publisher: r.publisher.unwrap_or_default(),
            })
            .collect();

        let services: Vec<SnapshotService> = raw_svcs
            .into_iter()
            .map(|r| SnapshotService {
                name: r.name.unwrap_or_default(),
                display_name: r.display_name.unwrap_or_default(),
                status: r.status.unwrap_or_default(),
                start_type: r.start_type.unwrap_or_default(),
            })
            .collect();

        let startup_items: Vec<SnapshotStartupItem> = raw_startup
            .into_iter()
            .map(|r| SnapshotStartupItem {
                name: r.name.unwrap_or_default(),
                command: r.command.unwrap_or_default(),
                location: r.location.unwrap_or_default(),
                enabled: r.enabled.unwrap_or(true),
            })
            .collect();

        let drivers: Vec<SnapshotDriver> = raw_drivers
            .into_iter()
            .map(|r| SnapshotDriver {
                name: r.name.unwrap_or_default(),
                version: r.version.unwrap_or_default(),
                provider: r.provider.unwrap_or_default(),
            })
            .collect();

        let env_vars: Vec<SnapshotEnvVar> = raw_env
            .into_iter()
            .map(|r| {
                let name = r.name.unwrap_or_default();
                let value = redact_sensitive_env_value(&name, r.value.unwrap_or_default());
                SnapshotEnvVar {
                    name,
                    value,
                    scope: r.scope.unwrap_or_default(),
                }
            })
            .collect();

        let counts = SnapshotCounts {
            programs: programs.len(),
            services: services.len(),
            startup_items: startup_items.len(),
            drivers: drivers.len(),
            env_vars: env_vars.len(),
        };

        let id = generate_id();
        let timestamp = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

        let snapshot = SystemSnapshot {
            id: id.clone(),
            label: label.clone(),
            timestamp: timestamp.clone(),
            programs,
            services,
            startup_items,
            drivers,
            env_vars,
            counts: counts.clone(),
        };

        // Save to disk
        let path = dir.join(format!("{}.json", id));
        let json = serde_json::to_string(&snapshot)
            .map_err(|e| format!("Failed to serialize snapshot: {}", e))?;
        std::fs::write(&path, json).map_err(|e| format!("Failed to save snapshot: {}", e))?;

        Ok(SnapshotSummary {
            id,
            label,
            timestamp,
            counts,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// List all saved snapshots (summaries only, without full data).
#[tauri::command]
pub async fn list_snapshots() -> Result<Vec<SnapshotSummary>, String> {
    tokio::task::spawn_blocking(|| {
        let dir = get_snapshot_dir()?;
        if !dir.exists() {
            return Ok(vec![]);
        }

        let mut summaries: Vec<SnapshotSummary> = Vec::new();
        let entries = std::fs::read_dir(&dir)
            .map_err(|e| format!("Failed to read snapshot directory: {}", e))?;

        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            if let Ok(content) = std::fs::read_to_string(&path) {
                if let Ok(snap) = serde_json::from_str::<SystemSnapshot>(&content) {
                    summaries.push(SnapshotSummary {
                        id: snap.id,
                        label: snap.label,
                        timestamp: snap.timestamp,
                        counts: snap.counts,
                    });
                }
            }
        }

        // Sort newest first
        summaries.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
        Ok(summaries)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Delete a saved snapshot.
#[tauri::command]
pub async fn delete_snapshot(snapshot_id: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || {
        validate_snapshot_id(&snapshot_id)?;
        let dir = get_snapshot_dir()?;
        let path = dir.join(format!("{}.json", snapshot_id));
        if path.exists() {
            std::fs::remove_file(&path)
                .map_err(|e| format!("Failed to delete snapshot: {}", e))?;
        }
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Compare two snapshots and return the differences.
#[tauri::command]
pub async fn compare_snapshots(before_id: String, after_id: String) -> Result<SnapshotDiff, String> {
    tokio::task::spawn_blocking(move || {
        validate_snapshot_id(&before_id)?;
        validate_snapshot_id(&after_id)?;
        let dir = get_snapshot_dir()?;

        let before_path = dir.join(format!("{}.json", before_id));
        let after_path = dir.join(format!("{}.json", after_id));

        let before_json = std::fs::read_to_string(&before_path)
            .map_err(|e| format!("Failed to read 'before' snapshot: {}", e))?;
        let after_json = std::fs::read_to_string(&after_path)
            .map_err(|e| format!("Failed to read 'after' snapshot: {}", e))?;

        let before: SystemSnapshot = serde_json::from_str(&before_json)
            .map_err(|e| format!("Failed to parse 'before' snapshot: {}", e))?;
        let after: SystemSnapshot = serde_json::from_str(&after_json)
            .map_err(|e| format!("Failed to parse 'after' snapshot: {}", e))?;

        // Diff programs by name
        let (programs_added, programs_removed, programs_changed) =
            diff_by_key(&before.programs, &after.programs, |p| p.name.clone());

        // Diff services by name
        let (services_added, services_removed, services_changed) =
            diff_by_key(&before.services, &after.services, |s| s.name.clone());

        // Diff startup items by name
        let (startup_added, startup_removed, startup_changed) =
            diff_by_key(&before.startup_items, &after.startup_items, |s| s.name.clone());

        // Diff drivers by name
        let (drivers_added, drivers_removed, drivers_changed) =
            diff_by_key(&before.drivers, &after.drivers, |d| d.name.clone());

        // Diff env vars by scope+name
        let (env_vars_added, env_vars_removed, env_vars_changed) = diff_by_key(
            &before.env_vars,
            &after.env_vars,
            |e| format!("{}:{}", e.scope, e.name),
        );

        let total_changes = programs_added.len()
            + programs_removed.len()
            + programs_changed.len()
            + services_added.len()
            + services_removed.len()
            + services_changed.len()
            + startup_added.len()
            + startup_removed.len()
            + startup_changed.len()
            + drivers_added.len()
            + drivers_removed.len()
            + drivers_changed.len()
            + env_vars_added.len()
            + env_vars_removed.len()
            + env_vars_changed.len();

        Ok(SnapshotDiff {
            before_id: before.id,
            after_id: after.id,
            before_label: before.label,
            after_label: after.label,
            before_timestamp: before.timestamp,
            after_timestamp: after.timestamp,
            programs_added,
            programs_removed,
            programs_changed,
            services_added,
            services_removed,
            services_changed,
            startup_added,
            startup_removed,
            startup_changed,
            drivers_added,
            drivers_removed,
            drivers_changed,
            env_vars_added,
            env_vars_removed,
            env_vars_changed,
            total_changes,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Generic diff function: given two lists and a key function, find added/removed/changed items.
fn diff_by_key<T: Clone + PartialEq>(
    before: &[T],
    after: &[T],
    key_fn: impl Fn(&T) -> String,
) -> (Vec<T>, Vec<T>, Vec<ChangedItem<T>>) {
    let before_map: HashMap<String, &T> =
        before.iter().map(|item| (key_fn(item), item)).collect();
    let after_map: HashMap<String, &T> = after.iter().map(|item| (key_fn(item), item)).collect();

    let added: Vec<T> = after
        .iter()
        .filter(|item| !before_map.contains_key(&key_fn(item)))
        .cloned()
        .collect();

    let removed: Vec<T> = before
        .iter()
        .filter(|item| !after_map.contains_key(&key_fn(item)))
        .cloned()
        .collect();

    let changed: Vec<ChangedItem<T>> = before
        .iter()
        .filter_map(|b_item| {
            let key = key_fn(b_item);
            after_map.get(&key).and_then(|a_item| {
                if b_item != *a_item {
                    Some(ChangedItem {
                        before: b_item.clone(),
                        after: (*a_item).clone(),
                    })
                } else {
                    None
                }
            })
        })
        .collect();

    (added, removed, changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_env_secret_redaction() {
        for secret_key in [
            "GITHUB_TOKEN",
            "aws_secret_access_key",
            "DB_PASSWORD",
            "OPENAI_API_KEY",
            "SSH_PRIVATE_KEY",
            "GOOGLE_APPLICATION_CREDENTIALS",
            "OAUTH_CLIENT_ID",
        ] {
            assert_eq!(
                redact_sensitive_env_value(secret_key, "super-secret-123".to_string()),
                "[REDACTED]",
                "key '{}' should be redacted",
                secret_key
            );
        }

        assert_eq!(
            redact_sensitive_env_value("PATH", r"C:\Windows\System32".to_string()),
            r"C:\Windows\System32"
        );
        assert_eq!(
            redact_sensitive_env_value("PROCESSOR_ARCHITECTURE", "AMD64".to_string()),
            "AMD64"
        );
    }

    #[test]
    fn test_snapshot_dir_never_uses_users_public() {
        if let Ok(dir) = get_snapshot_dir() {
            let lower = dir.to_string_lossy().to_lowercase();
            assert!(!lower.contains(r"users\public"));
        }
    }
}
