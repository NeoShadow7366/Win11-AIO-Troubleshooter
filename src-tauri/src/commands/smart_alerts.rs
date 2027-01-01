/// smart_alerts.rs
///
/// Background alert monitoring: checks system thresholds and returns a list
/// of fired conditions. The frontend polls this on a configurable interval
/// and surfaces results as toasts / in-app notifications.
///
/// Uses shared `Arc<Mutex<System>>` state, native `sysinfo::Disks`, and
/// native `std::fs::read_dir` for zero-PowerShell CPU/RAM/disk/minidump checks.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use sysinfo::{Disks, System};

use crate::commands::ai_diagnostics::ai_inference_active;
use crate::utils::cache::TtlCache;
use crate::utils::powershell::run_powershell;

// ─── Cache for periodic checks (disk + event log + minidump) ───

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

static ALERT_SYS: OnceLock<Mutex<System>> = OnceLock::new();
fn get_alert_sys() -> &'static Mutex<System> {
    ALERT_SYS.get_or_init(|| {
        let mut sys = System::new();
        sys.refresh_cpu_usage();
        std::thread::sleep(Duration::from_millis(150));
        Mutex::new(sys)
    })
}

// ─── Types ───

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AlertRule {
    pub id: String,
    pub enabled: bool,
    pub category: String, // "cpu" | "ram" | "disk" | "temp" | "events" | "minidump"
    pub threshold: f64,   // semantic depends on category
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
    pub severity: String, // "warning" | "critical"
    pub title: String,
    pub message: String,
    pub timestamp: u64,
    pub value: f64, // actual measured value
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

    const ONE_GB: f64 = 1_073_741_824.0;
    let sys_disks = Disks::new_with_refreshed_list();
    let mut disks = Vec::new();

    for d in sys_disks.list() {
        let total = d.total_space();
        let free = d.available_space();
        let used = total.saturating_sub(free);
        if total == 0 || used == 0 {
            continue;
        }
        let drive = d
            .mount_point()
            .to_string_lossy()
            .trim_end_matches('\\')
            .to_string();
        let free_pct = ((free as f64 / total as f64) * 1000.0).round() / 10.0;
        let free_gb = ((free as f64 / ONE_GB) * 100.0).round() / 100.0;
        let total_gb = ((total as f64 / ONE_GB) * 100.0).round() / 100.0;
        disks.push(DiskFreeInfo {
            drive,
            free_pct,
            free_gb,
            total_gb,
        });
    }

    get_disk_cache().set(disks.clone());
    disks
}

fn get_recent_critical_events(window_minutes: u64) -> Vec<RecentCriticalEvent> {
    if let Some(cached) = get_event_cache().get() {
        return cached;
    }

    let ps = format!(
        r#"
$since = (Get-Date).AddMinutes(-{window_minutes})
Get-WinEvent -FilterHashtable @{{LogName='System','Application'; Level=1,2; StartTime=$since}} -MaxEvents 100 -ErrorAction SilentlyContinue |
Select-Object -First 50 ProviderName, @{{n='Msg';e={{$m = ($_.Message -replace "`r`n"," "); if ($m) {{ $m.Substring(0, [Math]::Min($m.Length, 120)) }} else {{ '' }}}}}} |
ConvertTo-Json -Compress
"#
    );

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

    let empty_vec = Vec::new();
    let events: Vec<RecentCriticalEvent> = arr
        .as_array()
        .unwrap_or(&empty_vec)
        .iter()
        .map(|v| RecentCriticalEvent {
            source: v["ProviderName"].as_str().unwrap_or("Unknown").to_string(),
            message: v["Msg"].as_str().unwrap_or("").to_string(),
        })
        .collect();

    get_event_cache().set(events.clone());
    events
}

fn find_recent_minidump_in_dir(dir: &Path, max_age: Duration) -> Option<String> {
    let entries = std::fs::read_dir(dir).ok()?;
    let now = SystemTime::now();
    let mut newest: Option<(SystemTime, String)> = None;

    for entry in entries.flatten() {
        let path = entry.path();
        let is_dmp = path
            .extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.eq_ignore_ascii_case("dmp"))
            .unwrap_or(false);
        if !is_dmp {
            continue;
        }
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let Ok(modified) = meta.modified() else {
            continue;
        };
        if let Ok(age) = now.duration_since(modified) {
            if age > max_age {
                continue;
            }
        }
        let file_name = entry.file_name().to_string_lossy().to_string();
        match &newest {
            Some((best_time, _)) if modified <= *best_time => {}
            _ => newest = Some((modified, file_name)),
        }
    }

    newest.map(|(_, name)| name)
}

fn check_new_minidump() -> Option<String> {
    if let Some(cached) = get_dump_cache().get() {
        return cached;
    }

    let sys_root = std::env::var("SystemRoot")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| r"C:\Windows".to_string());
    let dump_dir = PathBuf::from(sys_root).join("Minidump");

    let val = find_recent_minidump_in_dir(&dump_dir, Duration::from_secs(600));
    get_dump_cache().set(val.clone());
    val
}

fn evaluate_rule_with_metrics(
    rule: &AlertRule,
    cpu_pct: f64,
    ram_used: f64,
    ram_total: f64,
    now: u64,
    inference_active: bool,
) -> Option<FiredAlert> {
    if !rule.enabled {
        return None;
    }
    if inference_active && matches!(rule.category.as_str(), "cpu" | "ram") {
        return None;
    }

    let ram_pct = if ram_total > 0.0 {
        (ram_used / ram_total) * 100.0
    } else {
        0.0
    };

    match rule.category.as_str() {
        "cpu" if cpu_pct >= rule.threshold => Some(FiredAlert {
            rule_id: rule.id.clone(),
            category: "cpu".into(),
            severity: if cpu_pct >= 95.0 {
                "critical".into()
            } else {
                "warning".into()
            },
            title: "High CPU Usage".into(),
            message: format!(
                "CPU at {:.0}% (threshold: {:.0}%)",
                cpu_pct, rule.threshold
            ),
            timestamp: now,
            value: cpu_pct,
            threshold: rule.threshold,
        }),
        "ram" if ram_pct >= rule.threshold => Some(FiredAlert {
            rule_id: rule.id.clone(),
            category: "ram".into(),
            severity: if ram_pct >= 95.0 {
                "critical".into()
            } else {
                "warning".into()
            },
            title: "High Memory Usage".into(),
            message: format!(
                "RAM at {:.0}% ({:.1} GB used, threshold: {:.0}%)",
                ram_pct,
                ram_used / 1_073_741_824.0,
                rule.threshold
            ),
            timestamp: now,
            value: ram_pct,
            threshold: rule.threshold,
        }),
        _ => None,
    }
}

// ─── Main command ───

#[tauri::command]
pub async fn check_alerts(
    rules: Vec<AlertRule>,
    _sys_state: tauri::State<'_, Arc<Mutex<System>>>,
) -> Result<AlertCheckResult, String> {
    let (cpu_pct, ram_used, ram_total) = tokio::task::spawn_blocking(move || {
        let mut sys = get_alert_sys().lock().unwrap_or_else(|e| e.into_inner());
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        (
            sys.global_cpu_usage() as f64,
            sys.used_memory() as f64,
            sys.total_memory() as f64,
        )
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?;

    let ram_pct = if ram_total > 0.0 {
        (ram_used / ram_total) * 100.0
    } else {
        0.0
    };

    let now = now_secs();
    let inference_active = ai_inference_active();
    let mut fired: Vec<FiredAlert> = vec![];

    for rule in &rules {
        if !rule.enabled {
            continue;
        }

        match rule.category.as_str() {
            "cpu" | "ram" => {
                if let Some(alert) = evaluate_rule_with_metrics(
                    rule,
                    cpu_pct,
                    ram_used,
                    ram_total,
                    now,
                    inference_active,
                ) {
                    fired.push(alert);
                }
            }
            "disk" => {
                let disks = tokio::task::spawn_blocking(get_disk_free)
                    .await
                    .unwrap_or_default();
                for disk in &disks {
                    if disk.free_pct < rule.threshold {
                        fired.push(FiredAlert {
                            rule_id: rule.id.clone(),
                            category: "disk".into(),
                            severity: if disk.free_pct < 5.0 {
                                "critical".into()
                            } else {
                                "warning".into()
                            },
                            title: format!("Low Disk Space on {}", disk.drive),
                            message: format!(
                                "{} has {:.1}% free ({:.1} GB of {:.1} GB)",
                                disk.drive, disk.free_pct, disk.free_gb, disk.total_gb
                            ),
                            timestamp: now,
                            value: disk.free_pct,
                            threshold: rule.threshold,
                        });
                    }
                }
            }
            "events" => {
                let events = tokio::task::spawn_blocking(|| get_recent_critical_events(5))
                    .await
                    .unwrap_or_default();
                let count = events.len() as f64;
                if count >= rule.threshold {
                    let sample = events.first().map(|e| e.source.clone()).unwrap_or_default();
                    fired.push(FiredAlert {
                        rule_id: rule.id.clone(),
                        category: "events".into(),
                        severity: if count >= rule.threshold * 3.0 {
                            "critical".into()
                        } else {
                            "warning".into()
                        },
                        title: "Critical System Events".into(),
                        message: format!(
                            "{:.0} Critical/Error events in the last 5 minutes (latest: {})",
                            count, sample
                        ),
                        timestamp: now,
                        value: count,
                        threshold: rule.threshold,
                    });
                }
            }
            "minidump" => {
                let dump = tokio::task::spawn_blocking(check_new_minidump)
                    .await
                    .unwrap_or(None);
                if let Some(name) = dump {
                    fired.push(FiredAlert {
                        rule_id: rule.id.clone(),
                        category: "minidump".into(),
                        severity: "critical".into(),
                        title: "New BSOD Detected".into(),
                        message: format!(
                            "New minidump created: {}. Your system crashed in the last 10 minutes.",
                            name
                        ),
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_native_disk_free_and_minidump_dir_scan() {
        let disks = get_disk_free();
        assert!(!disks.is_empty(), "at least system drive should be reported");
        for d in &disks {
            assert!(!d.drive.is_empty());
            assert!(d.total_gb > 0.0);
        }

        let temp_dir = std::env::temp_dir().join(format!(
            "aio_minidump_test_{}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&temp_dir);
        std::fs::create_dir_all(&temp_dir).expect("create temp minidump dir");

        std::fs::write(temp_dir.join("notes.txt"), b"ignore").expect("write txt");
        std::fs::write(temp_dir.join("041526-12345-01.dmp"), b"dump").expect("write dmp");

        let found = find_recent_minidump_in_dir(&temp_dir, Duration::from_secs(600));
        assert_eq!(found.as_deref(), Some("041526-12345-01.dmp"));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn test_cpu_and_ram_alerts_suppressed_during_ai_inference() {
        use crate::commands::ai_diagnostics::types::AiInferenceGuard;

        let rules = AlertRule::defaults();
        let cpu_rule = rules.iter().find(|r| r.category == "cpu").expect("cpu rule");
        let ram_rule = rules.iter().find(|r| r.category == "ram").expect("ram rule");

        // When AI inference is inactive, 96% CPU and 95% RAM fire alerts.
        assert!(!ai_inference_active());
        assert!(
            evaluate_rule_with_metrics(cpu_rule, 96.0, 9.5, 10.0, 1000, ai_inference_active())
                .is_some()
        );
        assert!(
            evaluate_rule_with_metrics(ram_rule, 96.0, 9.5, 10.0, 1000, ai_inference_active())
                .is_some()
        );

        // When AI_INFERENCE_ACTIVE is true, cpu & ram rules must be suppressed.
        {
            let _guard = AiInferenceGuard::acquire();
            assert!(ai_inference_active());
            assert!(
                evaluate_rule_with_metrics(cpu_rule, 98.0, 9.8, 10.0, 1000, ai_inference_active())
                    .is_none()
            );
            assert!(
                evaluate_rule_with_metrics(ram_rule, 98.0, 9.8, 10.0, 1000, ai_inference_active())
                    .is_none()
            );
        }

        // Guard dropped -> back to false
        assert!(!ai_inference_active());
    }
}
