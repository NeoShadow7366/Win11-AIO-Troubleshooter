/// smart_alerts.rs
///
/// Background alert monitoring: checks system thresholds and returns a list
/// of fired conditions. The frontend polls this on a configurable interval
/// and surfaces results as toasts / in-app notifications.
///
/// All checks are lightweight — uses sysinfo (already a dependency) and a
/// single PowerShell call (cached for 30s) for disk/event checks.

use serde::{Deserialize, Serialize};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use sysinfo::System;

use crate::utils::cache::TtlCache;
use crate::utils::powershell::run_powershell;

// ─── Cache for expensive checks (disk + event log) ───

static DISK_CACHE: OnceLock<TtlCache<Vec<DiskFreeInfo>>> = OnceLock::new();
fn get_disk_cache() -> &'static TtlCache<Vec<DiskFreeInfo>> {
    DISK_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(30)))
}

static EVENT_CACHE: OnceLock<TtlCache<Vec<RecentCriticalEvent>>> = OnceLock::new();
fn get_event_cache() -> &'static TtlCache<Vec<RecentCriticalEvent>> {
    EVENT_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(60)))
}

static DUMP_CACHE: OnceLock<TtlCache<Option<String>>> = OnceLock::new();
fn get_dump_cache() -> &'static TtlCache<Option<String>> {
    DUMP_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(30)))
}

// ─── Types ───

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AlertRule {
    pub id: String,
    pub enabled: bool,
    pub category: String,   // "cpu" | "ram" | "disk" | "temp" | "events" | "minidump"
    pub threshold: f64,     // semantic depends on category
    pub label: String,
    pub description: String,
}

impl AlertRule {
    pub fn defaults() -> Vec<AlertRule> {
        vec![
            AlertRule {
                id: "cpu_high".into(),
                enabled: true,
                category: "cpu".into(),
                threshold: 90.0,
                label: "High CPU Usage".into(),
                description: "Alert when CPU usage exceeds threshold %".into(),
            },
            AlertRule {
                id: "ram_high".into(),
                enabled: true,
                category: "ram".into(),
                threshold: 90.0,
                label: "High RAM Usage".into(),
                description: "Alert when RAM usage exceeds threshold %".into(),
            },
            AlertRule {
                id: "disk_low".into(),
                enabled: true,
                category: "disk".into(),
                threshold: 10.0,
                label: "Low Disk Space".into(),
                description: "Alert when any drive has less than threshold % free".into(),
            },
            AlertRule {
                id: "critical_events".into(),
                enabled: true,
                category: "events".into(),
                threshold: 5.0,
                label: "Critical Event Log Errors".into(),
                description: "Alert when more than threshold Critical/Error events appear in the last 5 minutes".into(),
            },
            AlertRule {
                id: "new_minidump".into(),
                enabled: true,
                category: "minidump".into(),
                threshold: 0.0,
                label: "New BSOD Minidump".into(),
                description: "Alert when a new minidump file is created (BSOD occurred)".into(),
            },
        ]
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FiredAlert {
    pub rule_id: String,
    pub category: String,
    pub severity: String,   // "warning" | "critical"
    pub title: String,
    pub message: String,
    pub timestamp: u64,
    pub value: f64,         // actual measured value
    pub threshold: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AlertCheckResult {
    pub fired: Vec<FiredAlert>,
    pub cpu_pct: f64,
    pub ram_pct: f64,
    pub checked_at: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct DiskFreeInfo {
    drive: String,
    free_pct: f64,
    free_gb: f64,
    total_gb: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
struct RecentCriticalEvent {
    source: String,
    message: String,
}

// ─── Internal helpers ───

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn get_disk_free() -> Vec<DiskFreeInfo> {
    if let Some(cached) = get_disk_cache().get() {
        return cached;
    }

    let ps = r#"
Get-PSDrive -PSProvider FileSystem | Where-Object { $_.Used -ne $null -and $_.Free -ne $null -and $_.Used -gt 0 } |
Select-Object Name, @{n='FreePct';e={[math]::Round($_.Free/($_.Used+$_.Free)*100,1)}},
    @{n='FreeGB';e={[math]::Round($_.Free/1GB,2)}},
    @{n='TotalGB';e={[math]::Round(($_.Used+$_.Free)/1GB,2)}} |
ConvertTo-Json -Compress
"#;

    let result = match run_powershell(ps) {
        Ok(s) => s,
        Err(_) => return vec![],
    };

    let raw = result.trim();
    // Handle both array and single object
    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or(serde_json::Value::Array(vec![]))
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else {
        return vec![];
    };

    let disks: Vec<DiskFreeInfo> = arr
        .as_array()
        .unwrap_or(&vec![])
        .iter()
        .filter_map(|v| {
            Some(DiskFreeInfo {
                drive: format!("{}:", v["Name"].as_str()?),
                free_pct: v["FreePct"].as_f64().unwrap_or(0.0),
                free_gb: v["FreeGB"].as_f64().unwrap_or(0.0),
                total_gb: v["TotalGB"].as_f64().unwrap_or(0.0),
            })
        })
        .collect();

    get_disk_cache().set(disks.clone());
    disks
}

fn get_recent_critical_events(window_minutes: u64) -> Vec<RecentCriticalEvent> {
    if let Some(cached) = get_event_cache().get() {
        return cached;
    }

    let ps = format!(r#"
$since = (Get-Date).AddMinutes(-{window_minutes})
Get-WinEvent -FilterHashtable @{{LogName='System','Application'; Level=1,2; StartTime=$since}} -MaxEvents 100 -ErrorAction SilentlyContinue |
Select-Object -First 50 ProviderName, @{{n='Msg';e={{$_.Message -replace "`r`n"," " | Select-Object -First 120}}}} |
ConvertTo-Json -Compress
"#);

    let result = match run_powershell(&ps) {
        Ok(s) => s,
        Err(_) => {
            get_event_cache().set(vec![]);
            return vec![];
        }
    };

    let raw = result.trim();
    if raw.is_empty() || raw == "null" {
        get_event_cache().set(vec![]);
        return vec![];
    }

    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or_default()
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else {
        serde_json::Value::Array(vec![])
    };

    let events: Vec<RecentCriticalEvent> = arr
        .as_array()
        .unwrap_or(&vec![])
        .iter()
        .filter_map(|v| {
            Some(RecentCriticalEvent {
                source: v["ProviderName"].as_str().unwrap_or("Unknown").to_string(),
                message: v["Msg"].as_str().unwrap_or("").to_string(),
            })
        })
        .collect();

    get_event_cache().set(events.clone());
    events
}

fn check_new_minidump() -> Option<String> {
    if let Some(cached) = get_dump_cache().get() {
        return cached;
    }

    let dump_dir = r"C:\Windows\Minidump";
    let ps = format!(
        r#"
$f = Get-ChildItem '{dump_dir}' -Filter '*.dmp' -ErrorAction SilentlyContinue |
     Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($f -and $f.LastWriteTime -gt (Get-Date).AddMinutes(-10)) {{
    $f.Name
}} else {{
    ""
}}
"#
    );

    let result = run_powershell(&ps).unwrap_or_default();
    let name = result.trim().to_string();
    let val = if name.is_empty() { None } else { Some(name) };
    get_dump_cache().set(val.clone());
    val
}

// ─── Main command ───

#[tauri::command]
pub async fn check_alerts(rules: Vec<AlertRule>) -> Result<AlertCheckResult, String> {
    let mut sys = System::new();
    sys.refresh_cpu_usage();
    // H5: Use async sleep to avoid blocking the tokio runtime
    tokio::time::sleep(Duration::from_millis(300)).await;
    sys.refresh_cpu_usage();
    sys.refresh_memory();

    let cpu_pct = sys.global_cpu_usage() as f64;
    let ram_total = sys.total_memory() as f64;
    let ram_used = sys.used_memory() as f64;
    let ram_pct = if ram_total > 0.0 { (ram_used / ram_total) * 100.0 } else { 0.0 };

    let now = now_secs();
    let mut fired: Vec<FiredAlert> = vec![];

    for rule in &rules {
        if !rule.enabled {
            continue;
        }

        match rule.category.as_str() {
            "cpu" => {
                if cpu_pct >= rule.threshold {
                    fired.push(FiredAlert {
                        rule_id: rule.id.clone(),
                        category: "cpu".into(),
                        severity: if cpu_pct >= 95.0 { "critical".into() } else { "warning".into() },
                        title: "High CPU Usage".into(),
                        message: format!("CPU at {:.0}% (threshold: {:.0}%)", cpu_pct, rule.threshold),
                        timestamp: now,
                        value: cpu_pct,
                        threshold: rule.threshold,
                    });
                }
            }
            "ram" => {
                if ram_pct >= rule.threshold {
                    fired.push(FiredAlert {
                        rule_id: rule.id.clone(),
                        category: "ram".into(),
                        severity: if ram_pct >= 95.0 { "critical".into() } else { "warning".into() },
                        title: "High Memory Usage".into(),
                        message: format!("RAM at {:.0}% ({:.1} GB used, threshold: {:.0}%)", ram_pct, ram_used / 1_073_741_824.0, rule.threshold),
                        timestamp: now,
                        value: ram_pct,
                        threshold: rule.threshold,
                    });
                }
            }
            "disk" => {
                let disks = tokio::task::spawn_blocking(get_disk_free).await.unwrap_or_default();
                for disk in &disks {
                    if disk.free_pct < rule.threshold {
                        fired.push(FiredAlert {
                            rule_id: rule.id.clone(),
                            category: "disk".into(),
                            severity: if disk.free_pct < 5.0 { "critical".into() } else { "warning".into() },
                            title: format!("Low Disk Space on {}", disk.drive),
                            message: format!("{} has {:.1}% free ({:.1} GB of {:.1} GB)", disk.drive, disk.free_pct, disk.free_gb, disk.total_gb),
                            timestamp: now,
                            value: disk.free_pct,
                            threshold: rule.threshold,
                        });
                    }
                }
            }
            "events" => {
                let events = tokio::task::spawn_blocking(|| get_recent_critical_events(5)).await.unwrap_or_default();
                let count = events.len() as f64;
                if count >= rule.threshold {
                    let sample = events.first().map(|e| e.source.clone()).unwrap_or_default();
                    fired.push(FiredAlert {
                        rule_id: rule.id.clone(),
                        category: "events".into(),
                        severity: if count >= rule.threshold * 3.0 { "critical".into() } else { "warning".into() },
                        title: "Critical System Events".into(),
                        message: format!("{:.0} Critical/Error events in the last 5 minutes (latest: {})", count, sample),
                        timestamp: now,
                        value: count,
                        threshold: rule.threshold,
                    });
                }
            }
            "minidump" => {
                let dump = tokio::task::spawn_blocking(check_new_minidump).await.unwrap_or(None);
                if let Some(name) = dump {
                    fired.push(FiredAlert {
                        rule_id: rule.id.clone(),
                        category: "minidump".into(),
                        severity: "critical".into(),
                        title: "New BSOD Detected".into(),
                        message: format!("New minidump created: {}. Your system crashed in the last 10 minutes.", name),
                        timestamp: now,
                        value: 1.0,
                        threshold: 0.0,
                    });
                }
            }
            _ => {}
        }
    }

    Ok(AlertCheckResult {
        fired,
        cpu_pct,
        ram_pct,
        checked_at: now,
    })
}

/// Return the default rule set so the frontend can bootstrap from it.
#[tauri::command]
pub fn get_default_alert_rules() -> Vec<AlertRule> {
    AlertRule::defaults()
}
