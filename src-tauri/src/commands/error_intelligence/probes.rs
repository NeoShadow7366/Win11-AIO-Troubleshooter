use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde::Deserialize;
use sysinfo::{Disks, System};
use winreg::enums::*;
use winreg::RegKey;

use crate::utils::powershell::run_powershell_with_timeout;

use super::kb::{
    lookup_bugcheck_insight, lookup_cm_prob, lookup_event_insight, sol_cli, sol_fix_dumps,
    sol_nav, sol_power_balanced, sol_start_service,
};
use super::{DiagnosedIssue, DiagnosticProbeSummary, SolutionAction};
// ─── 6. Intelligent Issue Analysis Engine (`run_issue_analysis`) ───

#[derive(Debug, Deserialize)]
struct PsEventProbeItem {
    #[serde(alias = "Id", default)]
    id: u32,
    #[serde(alias = "Provider", default)]
    provider: Option<String>,
    #[serde(alias = "Time", default)]
    time: Option<String>,
    #[serde(alias = "Message", default)]
    message: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct PsDriversServicesProbe {
    #[serde(alias = "ProblemDevices", default)]
    problem_devices: Option<Vec<PsProblemDevice>>,
    #[serde(alias = "StoppedAutoServices", default)]
    stopped_auto_services: Option<Vec<PsStoppedService>>,
}

#[derive(Debug, Deserialize)]
struct PsProblemDevice {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Code", default)]
    code: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct PsStoppedService {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "DisplayName", default)]
    display_name: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct PsNetworkProbe {
    #[serde(alias = "UpCount", default)]
    up_count: Option<u32>,
    #[serde(alias = "ActiveAdapter", default)]
    active_adapter: Option<String>,
    #[serde(alias = "Gateway", default)]
    gateway: Option<String>,
    #[serde(alias = "DnsOk", default)]
    dns_ok: Option<bool>,
}

///Services guarded by `services::CRITICAL_SERVICES` where `start_service` refuses mutation.
const PROTECTED_SERVICE_NAMES: &[&str] = &[
    "wuauserv",
    "windefend",
    "rpcss",
    "rpceptmapper",
    "dcomlaunch",
    "lsm",
    "samss",
    "lsass",
    "csrss",
    "smss",
    "wininit",
    "services",
    "cryptsvc",
    "brokerinfrastructure",
    "systemeventsbroker",
    "power",
    "plugplay",
    "eventlog",
    "winmgmt",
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

fn is_protected_service(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    PROTECTED_SERVICE_NAMES.contains(&lower.as_str())
}

pub(super) fn is_benign_event_noise(provider: &str, event_id: u32) -> bool {
    let p = provider.to_ascii_lowercase();
    (event_id == 10016 && (p.contains("dcom") || p.contains("distributedcom")))
        || (event_id == 2 && p.contains("eventtracing"))
        || (matches!(event_id, 16384 | 1003) && p.contains("spp"))
        || (event_id == 360 && p.contains("user device registration"))
}

/// Determine which probes should run for a given scope.
pub(super) fn scope_enables_probe(scope: &str, probe_id: &str) -> bool {
    match scope {
        "crashed-bsod" => matches!(
            probe_id,
            "crash_dumps" | "event_intelligence" | "drivers_services" | "hardware_thermals"
        ),
        "slow-pc" => matches!(
            probe_id,
            "resources_power" | "event_intelligence" | "drivers_services" | "hardware_thermals"
        ),
        "network-issues" => matches!(
            probe_id,
            "network_dns" | "drivers_services" | "event_intelligence"
        ),
        "disk-full" => matches!(
            probe_id,
            "resources_power" | "hardware_thermals" | "event_intelligence"
        ),
        "app-crashes" => matches!(
            probe_id,
            "resources_power" | "crash_dumps" | "event_intelligence"
        ),
        "windows-update" => matches!(
            probe_id,
            "resources_power" | "event_intelligence" | "drivers_services"
        ),
        _ => true, // "full" and any unknown scope run all 6 probes
    }
}

/// Probe 1: Resource & Power Probe (`sysinfo` CPU/RAM/Processes/Disks + active Power Plan check via `winreg`).
pub(super) fn run_resource_power_probe(
    _sys_arc: &Arc<Mutex<System>>,
    issues: &mut Vec<DiagnosedIssue>,
) -> DiagnosticProbeSummary {
    // Use a dedicated local System instance so the 150ms CPU delta window never
    // locks out live telemetry or resets get_system_stats()'s CPU baseline.
    let (cpu_pct, ram_pct, ram_used_gb, ram_total_gb, top_cpu, top_mem) = {
        let mut sys = System::new();
        sys.refresh_cpu_usage();
        std::thread::sleep(Duration::from_millis(150));
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

        let cpu = sys.global_cpu_usage();
        let ram_used = sys.used_memory();
        let ram_total = sys.total_memory();
        let ram_p = if ram_total > 0 {
            (ram_used as f64 / ram_total as f64) * 100.0
        } else {
            0.0
        };

        let cpu_count = sys.cpus().len().max(1) as f32;
        let mut best_cpu: Option<(String, f32)> = None;
        let mut best_mem: Option<(String, u64)> = None;
        for proc in sys.processes().values() {
            let pid_u32 = proc.pid().as_u32();
            if pid_u32 == 0 {
                continue;
            }
            let name = proc.name().to_string_lossy().to_string();
            let norm_cpu = (proc.cpu_usage() / cpu_count).clamp(0.0, 100.0);
            if best_cpu.as_ref().map(|(_, c)| norm_cpu > *c).unwrap_or(true) {
                best_cpu = Some((name.clone(), norm_cpu));
            }
            let mem_mb = proc.memory() / (1024 * 1024);
            if best_mem.as_ref().map(|(_, m)| mem_mb > *m).unwrap_or(true) {
                best_mem = Some((name, mem_mb));
            }
        }

        (
            cpu,
            ram_p,
            ram_used as f64 / 1_073_741_824.0,
            ram_total as f64 / 1_073_741_824.0,
            best_cpu,
            best_mem,
        )
    };

    let mut worst_status = "pass";
    let mut low_disks = Vec::new();

    let disks = Disks::new_with_refreshed_list();
    let mut seen_mounts = HashSet::new();
    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_string();
        if !seen_mounts.insert(mount.clone()) {
            continue;
        }
        let total = disk.total_space();
        // Ignore tiny EFI / recovery / optical mounts (< 20 GB)
        if total < 20 * 1_073_741_824 {
            continue;
        }
        let avail = disk.available_space();
        let free_gb = avail as f64 / 1_073_741_824.0;
        let free_pct = (avail as f64 / total as f64) * 100.0;

        if free_pct < 10.0 || free_gb < 15.0 {
            let is_crit = free_pct < 5.0 || free_gb < 5.0;
            if is_crit {
                worst_status = "critical";
            } else if worst_status == "pass" {
                worst_status = "warning";
            }
            low_disks.push((mount.clone(), free_gb, free_pct, is_crit));
        }
    }

    for (mount, free_gb, free_pct, is_crit) in &low_disks {
        issues.push(DiagnosedIssue {
            id: format!("low_disk_{}", mount.trim_end_matches(['\\', ':']).to_ascii_lowercase()),
            severity: if *is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Storage Capacity".to_string(),
            title: format!(
                "Low Free Space on {} ({:.1} GB / {:.0}% Free)",
                mount.trim_end_matches('\\'),
                free_gb,
                free_pct
            ),
            plain_explanation: "When a drive drops below 10% or 15 GB free space, SSD wear-leveling slows down, Windows Updates fail to stage, and virtual memory paging or crash dumps may fail.".to_string(),
            evidence: vec![format!(
                "Drive {} has {:.1} GB ({:.1}%) free remaining.",
                mount.trim_end_matches('\\'),
                free_gb,
                free_pct
            )],
            matched_error_code: None,
            solutions: vec![
                sol_cli(
                    "cleanup_low_disk",
                    "Run Deterministic Disk Cleanup",
                    "Safely cleans %TEMP%, Windows Temp, Explorer thumbcache, and old WER crash archives.",
                    "disk_cleanup",
                    "safe",
                    false,
                    "< 30 sec",
                ),
                sol_nav(
                    "nav_disk_space",
                    "Open Disk Space Analyzer",
                    "Locate the largest folders and files consuming space.",
                    "disk-analyzer",
                    None,
                    None,
                    None,
                ),
            ],
        });
    }

    if ram_pct >= 90.0 {
        let is_crit = ram_pct >= 95.0;
        if is_crit {
            worst_status = "critical";
        } else if worst_status == "pass" {
            worst_status = "warning";
        }
        let mut evidence = vec![format!(
            "Physical RAM usage: {:.1} / {:.1} GB ({:.0}%)",
            ram_used_gb, ram_total_gb, ram_pct
        )];
        if let Some((ref name, mb)) = top_mem {
            evidence.push(format!("Top memory consumer: {} ({} MB)", name, mb));
        }
        issues.push(DiagnosedIssue {
            id: "high_ram_pressure".to_string(),
            severity: if is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Performance / Memory".to_string(),
            title: format!("High Memory Pressure ({:.0}% RAM Used)", ram_pct),
            plain_explanation: "System physical memory is nearly exhausted, forcing Windows to page heavily to disk and risking application hangs or out-of-memory crashes.".to_string(),
            evidence,
            matched_error_code: None,
            solutions: vec![sol_nav(
                "nav_proc_ram",
                "Inspect Memory Hogs in Process Manager",
                "Sort running processes by RAM usage and close unneeded apps.",
                "processes",
                None,
                None,
                None,
            )],
        });
    }

    if cpu_pct >= 90.0 {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        let mut evidence = vec![format!("Global CPU utilization: {:.0}%", cpu_pct)];
        if let Some((ref name, pct)) = top_cpu {
            evidence.push(format!("Top CPU consumer: {} ({:.1}%)", name, pct));
        }
        issues.push(DiagnosedIssue {
            id: "high_cpu_load".to_string(),
            severity: "warning".to_string(),
            confidence: "Medium".to_string(),
            category: "Performance / CPU".to_string(),
            title: format!("Sustained High CPU Load ({:.0}%)", cpu_pct),
            plain_explanation: "Your processor is heavily saturated, which can cause UI stutter, audio crackling, and thermal throttling.".to_string(),
            evidence,
            matched_error_code: None,
            solutions: vec![sol_nav(
                "nav_proc_cpu",
                "Inspect CPU Usage in Process Manager",
                "Identify runaway background processes.",
                "processes",
                None,
                None,
                None,
            )],
        });
    }

    // Sub-millisecond Power Saver check via `winreg`
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let active_guid: String = hklm
        .open_subkey_with_flags(
            r"SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes",
            KEY_READ,
        )
        .and_then(|k| k.get_value("ActivePowerScheme"))
        .unwrap_or_default();

    if active_guid.eq_ignore_ascii_case("a1841308-3541-4fab-bc81-f71556f20b4a") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        issues.push(DiagnosedIssue {
            id: "power_saver_active".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Power & Performance".to_string(),
            title: "Power Saver Plan Is Throttling CPU Performance".to_string(),
            plain_explanation: "Windows is currently using the 'Power saver' scheme, which caps processor clock frequencies and increases UI and application latency.".to_string(),
            evidence: vec![
                "ActivePowerScheme GUID: a1841308-3541-4fab-bc81-f71556f20b4a (Power saver)".to_string(),
            ],
            matched_error_code: None,
            solutions: vec![
                sol_power_balanced(),
                sol_nav(
                    "nav_power_plans",
                    "Open Power Plans",
                    "Compare and switch active Windows power plans.",
                    "power-plans",
                    None,
                    None,
                    None,
                ),
            ],
        });
    }

    DiagnosticProbeSummary {
        probe_id: "resources_power".to_string(),
        label: "Resource & Power".to_string(),
        status: worst_status.to_string(),
        summary: format!(
            "CPU {:.0}%, RAM {:.0}% ({:.1}/{:.0} GB), {} low-space drive(s)",
            cpu_pct,
            ram_pct,
            ram_used_gb,
            ram_total_gb,
            low_disks.len()
        ),
    }
}

/// Read `CrashControl` registry settings natively via `winreg` in < 1 ms.
pub(super) fn read_crash_control_fast() -> (u32, String) {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    if let Ok(cc) = hklm.open_subkey_with_flags(
        r"SYSTEM\CurrentControlSet\Control\CrashControl",
        KEY_READ,
    ) {
        let enabled: u32 = cc.get_value("CrashDumpEnabled").unwrap_or(7);
        let raw_dir: String = cc
            .get_value("MinidumpDir")
            .unwrap_or_else(|_| r"C:\Windows\Minidump".to_string());
        let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
        let expanded = raw_dir.replace("%SystemRoot%", &sys_root);
        (enabled, expanded)
    } else {
        (7, r"C:\Windows\Minidump".to_string())
    }
}

/// Probe 2: Crash & Minidump Forensics Probe (last 14 days `.dmp` scan + native MDMP parse + `winreg` `CrashControl`).
pub(super) fn run_crash_dump_probe(
    scope: &str,
    issues: &mut Vec<DiagnosedIssue>,
) -> (DiagnosticProbeSummary, u32) {
    let (dump_enabled_val, minidump_dir) = read_crash_control_fast();
    let dir_path = Path::new(&minidump_dir);
    let cutoff = SystemTime::now()
        .checked_sub(Duration::from_secs(14 * 86400))
        .unwrap_or(SystemTime::UNIX_EPOCH);

    let mut recent_dumps: Vec<(SystemTime, String, std::path::PathBuf)> = Vec::new();
    if dir_path.exists() {
        if let Ok(entries) = std::fs::read_dir(dir_path) {
            for entry in entries.flatten() {
                let p = entry.path();
                let is_dmp = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("dmp"))
                    .unwrap_or(false);
                if !is_dmp {
                    continue;
                }
                if let Ok(meta) = entry.metadata() {
                    let ts = meta
                        .modified()
                        .or_else(|_| meta.created())
                        .unwrap_or(SystemTime::UNIX_EPOCH);
                    if ts >= cutoff {
                        let fname = p
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_default();
                        recent_dumps.push((ts, fname, p));
                    }
                }
            }
        }
    }

    recent_dumps.sort_by_key(|b| std::cmp::Reverse(b.0));

    let mut status = "pass";

    if !recent_dumps.is_empty() {
        status = "critical";
        let newest_path = &recent_dumps[0].2;
        let parsed = crate::commands::bsod_analyzer::parse_dump_file_fast(newest_path);

        let mut evidence: Vec<String> = recent_dumps
            .iter()
            .take(4)
            .map(|(ts, fname, _)| {
                let dt: chrono::DateTime<chrono::Local> = (*ts).into();
                format!("Minidump: {} ({})", fname, dt.format("%Y-%m-%d %H:%M:%S"))
            })
            .collect();

        let mut matched_code: Option<String> = None;
        let mut plain_exp = format!(
            "{} Blue Screen minidump file(s) were recorded in the last 14 days.",
            recent_dumps.len()
        );
        let mut solutions = vec![sol_nav(
            "nav_bsod_recent",
            "Analyze Minidump in BSOD Analyzer",
            "Inspect binary call stack modules, parameters, and root-cause explanation.",
            "bsod",
            None,
            None,
            None,
        )];

        if let Some(ref md) = parsed {
            if let Some(ref bc) = md.bug_check_code {
                matched_code = Some(bc.clone());
                evidence.insert(0, format!("Newest BugCheck code: {}", bc));
            }
            if let Some(ref fm) = md.faulting_module {
                evidence.insert(1.min(evidence.len()), format!("Attributed kernel driver: {}", fm));
            }
            if let Some(ref bc) = md.bug_check_code {
                if let Some(ins) =
                    lookup_bugcheck_insight(bc, &md.parameters, md.faulting_module.as_deref())
                {
                    plain_exp = format!("{} ({}) — {}", ins.name, ins.code, ins.plain_explanation);
                    for s in ins.solutions.into_iter().take(3) {
                        solutions.push(s);
                    }
                }
            }
        }

        issues.push(DiagnosedIssue {
            id: "recent_bsod_minidumps".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "BSOD / Kernel Crash".to_string(),
            title: format!("{} Recent BSOD Minidump(s) Detected", recent_dumps.len()),
            plain_explanation: plain_exp,
            evidence,
            matched_error_code: matched_code,
            solutions,
        });
    }

    if dump_enabled_val == 0 && (!recent_dumps.is_empty() || scope == "crashed-bsod" || scope == "full") {
        if status == "pass" {
            status = "warning";
        }
        issues.push(DiagnosedIssue {
            id: "crash_dumps_disabled".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Crash Diagnostics".to_string(),
            title: "Windows Crash Dump Recording Is Disabled".to_string(),
            plain_explanation: "CrashDumpEnabled is set to 0 in the registry. If a Blue Screen occurs, Windows will reboot without saving any forensic minidump file.".to_string(),
            evidence: vec![
                "HKLM\\SYSTEM\\CurrentControlSet\\Control\\CrashControl\\CrashDumpEnabled = 0".to_string(),
            ],
            matched_error_code: None,
            solutions: vec![sol_fix_dumps()],
        });
    }

    let summary = if !recent_dumps.is_empty() {
        format!("{} minidump(s) in last 14 days", recent_dumps.len())
    } else if dump_enabled_val == 0 {
        "No recent dumps, but CrashDumpEnabled = 0".to_string()
    } else {
        "No BSOD minidumps in last 14 days; dump config active".to_string()
    };

    (
        DiagnosticProbeSummary {
            probe_id: "crash_dumps".to_string(),
            label: "Crash & Minidump Forensics".to_string(),
            status: status.to_string(),
            summary,
        },
        dump_enabled_val,
    )
}

/// Probe 3: System & App Event Intelligence Probe (single fast PS query, noise filtering, deduplication).
pub(super) fn run_event_intelligence_probe(
    dump_enabled_val: u32,
    issues: &mut Vec<DiagnosedIssue>,
) -> (DiagnosticProbeSummary, usize) {
    let script = r#"
$since = (Get-Date).AddDays(-7)
$evts = @(Get-WinEvent -FilterHashtable @{
    LogName   = @('System', 'Application')
    Level     = @(1, 2, 3)
    StartTime = $since
} -MaxEvents 150 -ErrorAction SilentlyContinue)

if ($evts.Count -eq 0) {
    '[]'
} else {
    $evts | ForEach-Object {
        $m = if ($_.Message) { ($_.Message -replace '\s+', ' ').Trim() } else { '' }
        if ($m.Length -gt 220) { $m = $m.Substring(0, 220) }
        [PSCustomObject]@{
            Id       = [uint32]$_.Id
            Provider = [string]$_.ProviderName
            Time     = $_.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
            Message  = $m
        }
    } | ConvertTo-Json -Depth 3 -Compress
}
"#;

    let raw = run_powershell_with_timeout(script, Duration::from_secs(15)).unwrap_or_default();
    let trimmed = raw.trim();
    let events: Vec<PsEventProbeItem> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).unwrap_or_default()
    } else if trimmed.starts_with('{') {
        serde_json::from_str::<PsEventProbeItem>(trimmed)
            .map(|single| vec![single])
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    let mut noise_filtered = 0usize;
    let mut buckets: HashMap<&'static str, Vec<&PsEventProbeItem>> = HashMap::new();

    for ev in &events {
        let prov = ev.provider.as_deref().unwrap_or("");
        if is_benign_event_noise(prov, ev.id) {
            noise_filtered += 1;
            continue;
        }
        let p_low = prov.to_ascii_lowercase();
        let bucket_key: Option<&'static str> = if (ev.id == 41 && p_low.contains("kernel-power"))
            || (ev.id == 6008 && p_low.contains("eventlog"))
        {
            Some("unexpected_power_reboot")
        } else if matches!(ev.id, 18 | 46) && p_low.contains("whea") {
            Some("whea_fatal")
        } else if matches!(ev.id, 17 | 19) && p_low.contains("whea") {
            Some("whea_corrected")
        } else if ev.id == 4101 && p_low.contains("display") {
            Some("gpu_tdr_4101")
        } else if (matches!(ev.id, 7 | 11 | 51 | 153)
            && (p_low.contains("disk") || p_low.contains("stornvme") || p_low.contains("storport")))
            || (matches!(ev.id, 55 | 98) && p_low.contains("ntfs"))
        {
            Some("disk_ntfs_io")
        } else if ev.id == 1000 && p_low.contains("application error") {
            Some("app_crash_1000")
        } else if ev.id == 1002 && p_low.contains("hang") {
            Some("app_hang_1002")
        } else if ev.id == 20 && p_low.contains("windowsupdate") {
            Some("windows_update_20")
        } else if ev.id == 1014 && p_low.contains("dns") {
            Some("dns_timeout_1014")
        } else {
            None
        };

        if let Some(key) = bucket_key {
            buckets.entry(key).or_default().push(ev);
        }
    }

    let mut worst_status = "pass";
    let mut actionable_groups = 0usize;

    let build_evidence = |items: &[&PsEventProbeItem]| -> Vec<String> {
        let mut ev_list = vec![format!("Occurrences in last 7 days (sampled): {}", items.len())];
        for item in items.iter().take(3) {
            let t = item.time.as_deref().unwrap_or("Unknown");
            let p = item.provider.as_deref().unwrap_or("Event");
            let m: String = item
                .message
                .as_deref()
                .unwrap_or("")
                .chars()
                .take(140)
                .collect();
            ev_list.push(format!("[{}] {} (ID {}): {}", t, p, item.id, m));
        }
        ev_list
    };

    if let Some(items) = buckets.get("unexpected_power_reboot") {
        worst_status = "critical";
        actionable_groups += 1;
        let mut ins = lookup_event_insight(Some("kernel-power"), 41);
        let mut sols = ins
            .as_mut()
            .map(|i| std::mem::take(&mut i.solutions))
            .unwrap_or_default();
        if dump_enabled_val != 0 {
            sols.retain(|s| !matches!(s.action, SolutionAction::FixDumpConfig));
        }
        issues.push(DiagnosedIssue {
            id: "evt_kernel_power_41".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "System Crash / Power".to_string(),
            title: format!("{} Unexpected Reboot / Power-Loss Event(s)", items.len()),
            plain_explanation: ins
                .map(|i| i.plain_explanation)
                .unwrap_or_else(|| "Windows rebooted without shutting down cleanly.".to_string()),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 41 (Kernel-Power)".to_string()),
            solutions: sols,
        });
    }

    if let Some(items) = buckets.get("whea_fatal") {
        worst_status = "critical";
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("whea"), 18);
        issues.push(DiagnosedIssue {
            id: "evt_whea_fatal".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "Hardware Fault (WHEA)".to_string(),
            title: format!("{} Fatal WHEA Hardware Error(s) Logged", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 18 (WHEA-Logger)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("whea_corrected") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let sample_id = items[0].id;
        let ins = lookup_event_insight(Some("whea"), sample_id);
        issues.push(DiagnosedIssue {
            id: "evt_whea_corrected".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Hardware Fault (WHEA)".to_string(),
            title: format!("{} Corrected WHEA Hardware Warning(s)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some(format!("Event {} (WHEA-Logger)", sample_id)),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("gpu_tdr_4101") {
        let is_crit = items.len() >= 3;
        if is_crit {
            worst_status = "critical";
        } else if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("display"), 4101);
        issues.push(DiagnosedIssue {
            id: "evt_display_4101".to_string(),
            severity: if is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Graphics / GPU".to_string(),
            title: format!("{} Display Driver Timeout (TDR Event 4101) Reset(s)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 4101 (Display)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("disk_ntfs_io") {
        let has_severe = items.iter().any(|e| matches!(e.id, 7 | 11 | 55));
        if has_severe {
            worst_status = "critical";
        } else if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let sample_id = items[0].id;
        let ins = lookup_event_insight(Some("disk"), if sample_id == 55 || sample_id == 98 { 7 } else { sample_id });
        issues.push(DiagnosedIssue {
            id: "evt_disk_ntfs_errors".to_string(),
            severity: if has_severe { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Storage / File System".to_string(),
            title: format!("{} Disk I/O or NTFS Error Event(s)", items.len()),
            plain_explanation: "Windows logged storage block, controller, I/O timeout, or NTFS corruption events in the System log.".to_string(),
            evidence: build_evidence(items),
            matched_error_code: Some(format!("Event {}", sample_id)),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("app_crash_1000") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("application error"), 1000);
        issues.push(DiagnosedIssue {
            id: "evt_app_crash_1000".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Application Stability".to_string(),
            title: format!("{} Application Crash(es) Logged (Event 1000)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 1000 (Application Error)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("app_hang_1002") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("hang"), 1002);
        issues.push(DiagnosedIssue {
            id: "evt_app_hang_1002".to_string(),
            severity: "warning".to_string(),
            confidence: "Medium".to_string(),
            category: "Application Stability".to_string(),
            title: format!("{} Application Hang(s) Logged (Event 1002)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 1002 (Application Hang)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("windows_update_20") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("windowsupdate"), 20);
        issues.push(DiagnosedIssue {
            id: "evt_windows_update_20".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Windows Update".to_string(),
            title: format!("{} Windows Update Failure(s) (Event 20)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 20 (WindowsUpdateClient)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("dns_timeout_1014") {
        if items.len() >= 2 {
            if worst_status == "pass" {
                worst_status = "warning";
            }
            actionable_groups += 1;
            let ins = lookup_event_insight(Some("dns"), 1014);
            issues.push(DiagnosedIssue {
                id: "evt_dns_1014".to_string(),
                severity: "warning".to_string(),
                confidence: "Medium".to_string(),
                category: "Network / DNS".to_string(),
                title: format!("{} DNS Resolution Timeout(s) (Event 1014)", items.len()),
                plain_explanation: ins
                    .as_ref()
                    .map(|i| i.plain_explanation.clone())
                    .unwrap_or_default(),
                evidence: build_evidence(items),
                matched_error_code: Some("Event 1014 (DNS Client)".to_string()),
                solutions: ins.map(|i| i.solutions).unwrap_or_default(),
            });
        }
    }

    (
        DiagnosticProbeSummary {
            probe_id: "event_intelligence".to_string(),
            label: "Event Log Intelligence".to_string(),
            status: worst_status.to_string(),
            summary: format!(
                "Scanned {} recent events ({} actionable pattern(s), {} benign OS noise filtered)",
                events.len(),
                actionable_groups,
                noise_filtered
            ),
        },
        noise_filtered,
    )
}

/// Probe 4: Drivers & Services Probe (problem PnP devices != 0 & stopped non-trigger Automatic services).
pub(super) fn run_drivers_services_probe(issues: &mut Vec<DiagnosedIssue>) -> DiagnosticProbeSummary {
    let script = r#"
$res = @{}
try {
    $res['ProblemDevices'] = @(Get-CimInstance Win32_PnPEntity -ErrorAction Stop |
        Where-Object { $null -ne $_.ConfigManagerErrorCode -and $_.ConfigManagerErrorCode -ne 0 -and $_.ConfigManagerErrorCode -ne 45 } |
        Select-Object -First 15 @{N='Name';E={$_.Name}}, @{N='Code';E={[uint32]$_.ConfigManagerErrorCode}})
} catch {
    $res['ProblemDevices'] = @()
}

try {
    $idleOk = @('sppsvc','RemoteRegistry','TrustedInstaller','WbioSrvc','MapsBroker','DoSvc','ShellHWDetection','CDPSvc','StateRepository','gupdate','edgeupdate','brave','GoogleUpdaterInternalService','GoogleUpdaterService','wuauserv','BITS')
    $stopped = @()
    $autoSvcs = Get-CimInstance Win32_Service -Filter "StartMode='Auto' AND State='Stopped'" -ErrorAction Stop
    foreach ($s in $autoSvcs) {
        $n = [string]$s.Name
        if ($idleOk -contains $n) { continue }
        # Skip Trigger-Start services and Delayed-Auto services that exited cleanly (ExitCode 0)
        $svcReg = "HKLM:\SYSTEM\CurrentControlSet\Services\$n"
        if (Test-Path "$svcReg\TriggerInfo") { continue }
        $delayed = (Get-ItemProperty -LiteralPath $svcReg -Name 'DelayedAutoStart' -ErrorAction SilentlyContinue).DelayedAutoStart
        if ($delayed -eq 1 -and $s.ExitCode -eq 0) { continue }
        if ($s.ExitCode -eq 0 -and $n -match 'Update|Telemetry|Sync|OneSync|cbdhsvc|CDPUserSvc|PimIndex|Unistore|UserData') { continue }
        $stopped += [PSCustomObject]@{
            Name        = $n
            DisplayName = [string]$s.DisplayName
        }
        if ($stopped.Count -ge 10) { break }
    }
    $res['StoppedAutoServices'] = $stopped
} catch {
    $res['StoppedAutoServices'] = @()
}

$res | ConvertTo-Json -Depth 4 -Compress
"#;

    let raw = run_powershell_with_timeout(script, Duration::from_secs(15)).unwrap_or_default();
    let parsed: PsDriversServicesProbe = serde_json::from_str(raw.trim()).unwrap_or_default();

    let problem_devs = parsed.problem_devices.unwrap_or_default();
    let stopped_svcs = parsed.stopped_auto_services.unwrap_or_default();

    let mut status = "pass";

    // Filter out user-disabled (Code 22) into info/skip vs real errors
    let active_fault_devs: Vec<&PsProblemDevice> = problem_devs
        .iter()
        .filter(|d| d.code.unwrap_or(0) != 22)
        .collect();

    if !active_fault_devs.is_empty() {
        status = "warning";
        let first_code = active_fault_devs[0].code.unwrap_or(0);
        let cm_insight = lookup_cm_prob(first_code);
        let evidence: Vec<String> = active_fault_devs
            .iter()
            .take(6)
            .map(|d| {
                format!(
                    "{} — Code {}",
                    d.name.as_deref().unwrap_or("Unknown Device"),
                    d.code.unwrap_or(0)
                )
            })
            .collect();

        issues.push(DiagnosedIssue {
            id: "pnp_problem_devices".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Drivers & Hardware".to_string(),
            title: format!("{} Hardware Device(s) Reporting Driver Errors", active_fault_devs.len()),
            plain_explanation: cm_insight
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_else(|| {
                    "One or more Plug-and-Play devices reported a non-zero ConfigManagerErrorCode in Device Manager.".to_string()
                }),
            evidence,
            matched_error_code: Some(format!("Code {}", first_code)),
            solutions: vec![sol_nav(
                "nav_drv_problems",
                "Inspect Problem Devices in Driver Manager",
                "Review device error codes, driver versions, and signing status.",
                "driver-manager",
                None,
                None,
                None,
            )],
        });
    }

    if !stopped_svcs.is_empty() {
        if status == "pass" {
            status = "warning";
        }
        let mut evidence = Vec::new();
        let mut solutions = Vec::new();

        for svc in stopped_svcs.iter().take(5) {
            let name = svc.name.as_deref().unwrap_or("").trim();
            let disp = svc.display_name.as_deref().unwrap_or(name).trim();
            if name.is_empty() {
                continue;
            }
            evidence.push(format!("{} ({}) — Automatic, currently Stopped", disp, name));
            if !is_protected_service(name) && solutions.len() < 3 {
                solutions.push(sol_start_service(name, disp));
            }
        }
        solutions.push(sol_nav(
            "nav_svcs_stopped",
            "Open Services Manager",
            "Inspect service status and startup types.",
            "services",
            None,
            None,
            None,
        ));

        issues.push(DiagnosedIssue {
            id: "stopped_auto_services".to_string(),
            severity: "warning".to_string(),
            confidence: "Medium".to_string(),
            category: "Windows Services".to_string(),
            title: format!("{} Non-Trigger Automatic Service(s) Stopped", stopped_svcs.len()),
            plain_explanation: "One or more services configured to run automatically (without trigger-start conditions) are currently stopped.".to_string(),
            evidence,
            matched_error_code: None,
            solutions,
        });
    }

    DiagnosticProbeSummary {
        probe_id: "drivers_services".to_string(),
        label: "Drivers & Critical Services".to_string(),
        status: status.to_string(),
        summary: format!(
            "{} problem device(s), {} stopped automatic service(s)",
            active_fault_devs.len(),
            stopped_svcs.len()
        ),
    }
}

/// Probe 5: Hardware, Thermal & Battery Probe (`HardwareHealth` S.M.A.R.T., temps >= 85°C, WHEA > 0, battery wear >= 30%).
pub(super) fn run_hardware_thermal_probe(issues: &mut Vec<DiagnosedIssue>) -> DiagnosticProbeSummary {
    let hw = crate::commands::hardware_health::collect_hardware_health_sync();
    let mut status = "pass";

    // 1. S.M.A.R.T. Disk Health & Wear
    for disk in &hw.disk_health {
        let h_low = disk.health_status.trim().to_ascii_lowercase();
        let is_unhealthy = !h_low.is_empty() && h_low != "healthy" && h_low != "unknown";
        let high_wear = disk.wear_percentage.map(|w| w > 80.0).unwrap_or(false);

        if is_unhealthy || high_wear {
            let is_crit = is_unhealthy;
            if is_crit {
                status = "critical";
            } else if status == "pass" {
                status = "warning";
            }
            let mut evidence = vec![format!(
                "{} ({}) — HealthStatus: {}, OperationalStatus: {}",
                disk.name, disk.media_type, disk.health_status, disk.operational_status
            )];
            if let Some(wear) = disk.wear_percentage {
                evidence.push(format!("S.M.A.R.T. Wear Indicator: {:.0}%", wear));
            }
            if let Some(re) = disk.read_errors.filter(|&e| e > 0) {
                evidence.push(format!("Total uncorrectable read errors: {}", re));
            }

            issues.push(DiagnosedIssue {
                id: format!("smart_disk_{}", disk.name.replace(' ', "_").to_ascii_lowercase()),
                severity: if is_crit { "critical" } else { "warning" }.to_string(),
                confidence: "High".to_string(),
                category: "Hardware / S.M.A.R.T.".to_string(),
                title: format!("Storage Drive Health Warning: {}", disk.name),
                plain_explanation: "Physical storage reliability telemetry reports degraded drive health or high NAND flash wear (>80%). Back up important files immediately.".to_string(),
                evidence,
                matched_error_code: None,
                solutions: vec![sol_nav(
                    "nav_hw_smart",
                    "Inspect Drive S.M.A.R.T. Telemetry",
                    "View full physical disk health metrics.",
                    "hardware-health",
                    None,
                    None,
                    None,
                )],
            });
        }
    }

    // 2. CPU / GPU Thermal Check (>= 85°C)
    let max_cpu_temp = hw
        .cpu_temps
        .iter()
        .map(|c| c.temperature_c)
        .fold(0.0_f64, f64::max);
    let gpu_temp = hw.gpu_info.as_ref().and_then(|g| g.temperature_c).unwrap_or(0.0);

    if max_cpu_temp >= 85.0 || gpu_temp >= 85.0 {
        let is_crit = max_cpu_temp >= 95.0 || gpu_temp >= 92.0;
        if is_crit {
            status = "critical";
        } else if status == "pass" {
            status = "warning";
        }
        let mut evidence = Vec::new();
        if max_cpu_temp >= 85.0 {
            evidence.push(format!("Peak CPU thermal sensor: {:.1} °C", max_cpu_temp));
        }
        if gpu_temp >= 85.0 {
            evidence.push(format!("GPU temperature: {:.1} °C", gpu_temp));
        }

        issues.push(DiagnosedIssue {
            id: "thermal_throttling_risk".to_string(),
            severity: if is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Thermals & Cooling".to_string(),
            title: "High Component Temperature Detected (>= 85 °C)".to_string(),
            plain_explanation: "CPU or GPU temperatures are in the thermal throttling zone, which reduces sustained clock speeds and can cause sudden shutdowns or TDR resets.".to_string(),
            evidence,
            matched_error_code: None,
            solutions: vec![sol_nav(
                "nav_hw_temps",
                "Monitor Live Temperatures",
                "Inspect CPU, GPU, and drive thermal zones.",
                "hardware-health",
                None,
                None,
                None,
            )],
        });
    }

    // 3. WHEA Errors Summary (only add if Event Probe didn't already create `evt_whea_*`)
    if let Some(ref whea) = hw.whea_errors {
        if whea.total_count > 0 && !issues.iter().any(|i| i.id.starts_with("evt_whea_")) {
            let is_crit = whea.fatal_count > 0;
            if is_crit {
                status = "critical";
            } else if status == "pass" {
                status = "warning";
            }
            issues.push(DiagnosedIssue {
                id: "hw_whea_errors".to_string(),
                severity: if is_crit { "critical" } else { "warning" }.to_string(),
                confidence: "High".to_string(),
                category: "Hardware Fault (WHEA)".to_string(),
                title: format!(
                    "{} WHEA Hardware Error(s) in Last 30 Days ({} Fatal)",
                    whea.total_count, whea.fatal_count
                ),
                plain_explanation: "Windows Hardware Error Architecture logged low-level processor, memory, or PCIe bus errors.".to_string(),
                evidence: whea
                    .recent_entries
                    .iter()
                    .take(3)
                    .map(|e| format!("[{}] Event {} ({}): {}", e.timestamp, e.event_id, e.component, e.message))
                    .collect(),
                matched_error_code: Some("0x00000124".to_string()),
                solutions: vec![sol_nav(
                    "nav_hw_whea_probe",
                    "View WHEA Error Details",
                    "Open Hardware Health to review recent WHEA events.",
                    "hardware-health",
                    None,
                    None,
                    None,
                )],
            });
        }
    }

    // 4. Battery Wear (>= 30%)
    if let Some(ref bat) = hw.battery {
        if bat.present {
            if let Some(wear) = bat.wear_percent {
                if wear >= 30.0 {
                    if status == "pass" {
                        status = "warning";
                    }
                    let mut evidence = vec![format!("Battery capacity wear: {:.1}%", wear)];
                    if let (Some(d), Some(f)) = (bat.design_capacity_mwh, bat.full_charge_capacity_mwh) {
                        evidence.push(format!(
                            "Full charge capacity: {} mWh vs {} mWh design capacity",
                            f, d
                        ));
                    }
                    issues.push(DiagnosedIssue {
                        id: "battery_degraded_wear".to_string(),
                        severity: "warning".to_string(),
                        confidence: "High".to_string(),
                        category: "Battery Health".to_string(),
                        title: format!("Laptop Battery Degraded ({:.0}% Wear)", wear),
                        plain_explanation: "Your battery holds significantly less energy than its factory design capacity, reducing unplugged runtime and risking sudden shutdowns under peak load.".to_string(),
                        evidence,
                        matched_error_code: None,
                        solutions: vec![
                            sol_cli(
                                "gen_bat_report",
                                "Generate Windows Battery Report",
                                "Creates a detailed HTML battery capacity history report.",
                                "battery_report",
                                "safe",
                                false,
                                "< 10 sec",
                            ),
                            sol_nav(
                                "nav_hw_bat",
                                "Inspect Battery Telemetry",
                                "View charge rate, cycle count, and capacity in Hardware Health.",
                                "hardware-health",
                                None,
                                None,
                                None,
                            ),
                        ],
                    });
                }
            }
        }
    }

    let whea_cnt = hw.whea_errors.as_ref().map(|w| w.total_count).unwrap_or(0);
    DiagnosticProbeSummary {
        probe_id: "hardware_thermals".to_string(),
        label: "Hardware, S.M.A.R.T. & Thermals".to_string(),
        status: status.to_string(),
        summary: format!(
            "{} disk(s) checked, WHEA 30d: {}",
            hw.disk_health.len(),
            whea_cnt
        ),
    }
}

/// Probe 6: Network & DNS Connectivity Probe.
pub(super) fn run_network_dns_probe(issues: &mut Vec<DiagnosedIssue>) -> DiagnosticProbeSummary {
    let script = r#"
$up = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceDescription -notmatch 'Loopback' })
$gw = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Select-Object -First 1
$dnsOk = $false
if ($up.Count -gt 0) {
    try {
        $null = [System.Net.Dns]::GetHostAddresses('dns.msftncsi.com')
        $dnsOk = $true
    } catch {
        $dnsOk = $false
    }
}
[PSCustomObject]@{
    UpCount       = $up.Count
    ActiveAdapter = if ($up.Count -gt 0) { [string]$up[0].Name } else { '' }
    Gateway       = if ($gw) { [string]$gw.NextHop } else { '' }
    DnsOk         = $dnsOk
} | ConvertTo-Json -Compress
"#;

    let raw = run_powershell_with_timeout(script, Duration::from_secs(10)).unwrap_or_default();
    let net: PsNetworkProbe = serde_json::from_str(raw.trim()).unwrap_or_default();

    let up_count = net.up_count.unwrap_or(0);
    let gw = net.gateway.unwrap_or_default();
    let dns_ok = net.dns_ok.unwrap_or(false);
    let adapter = net.active_adapter.unwrap_or_default();

    if up_count == 0 {
        issues.push(DiagnosedIssue {
            id: "net_no_active_adapter".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "Network Connectivity".to_string(),
            title: "No Active Network Adapter Connected".to_string(),
            plain_explanation: "No physical or virtual network adapter is currently in the 'Up' link state.".to_string(),
            evidence: vec!["Get-NetAdapter reported 0 adapters with Status = 'Up'.".to_string()],
            matched_error_code: None,
            solutions: vec![
                sol_cli(
                    "net_restart_adapters",
                    "Restart Network Adapters",
                    "Cycles all network interfaces via Restart-NetAdapter.",
                    "restart_adapters",
                    "safe",
                    true,
                    "< 15 sec",
                ),
                sol_nav(
                    "nav_net_down",
                    "Open Network Diagnostics",
                    "Inspect disabled or disconnected adapters.",
                    "network-diagnostics",
                    None,
                    None,
                    None,
                ),
            ],
        });
        return DiagnosticProbeSummary {
            probe_id: "network_dns".to_string(),
            label: "Network & DNS Connectivity".to_string(),
            status: "critical".to_string(),
            summary: "0 active network adapters".to_string(),
        };
    }

    if gw.trim().is_empty() {
        issues.push(DiagnosedIssue {
            id: "net_missing_gateway".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "Network Connectivity".to_string(),
            title: "Missing Default IPv4 Gateway".to_string(),
            plain_explanation: "Your network adapter is connected, but no default gateway route (0.0.0.0/0) is configured — usually caused by DHCP failure (169.254.x.x APIPA).".to_string(),
            evidence: vec![format!("Adapter '{}' is Up, but no 0.0.0.0/0 route exists.", adapter)],
            matched_error_code: None,
            solutions: vec![
                sol_cli(
                    "net_release_renew",
                    "Release & Renew DHCP Lease",
                    "Requests a fresh IPv4 address and gateway from your router.",
                    "release_renew",
                    "safe",
                    false,
                    "< 15 sec",
                ),
                sol_cli(
                    "net_reset_ip",
                    "Reset TCP/IP Stack",
                    "Resets Windows IPv4/IPv6 routing tables.",
                    "reset_ip",
                    "moderate",
                    true,
                    "< 15 sec",
                ),
            ],
        });
        return DiagnosticProbeSummary {
            probe_id: "network_dns".to_string(),
            label: "Network & DNS Connectivity".to_string(),
            status: "critical".to_string(),
            summary: format!("Adapter '{}' Up, missing default gateway", adapter),
        };
    }

    if !dns_ok {
        issues.push(DiagnosedIssue {
            id: "net_dns_resolution_failed".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Network / DNS".to_string(),
            title: "DNS Name Resolution Failed".to_string(),
            plain_explanation: "Your network link and default gateway are present, but resolving internet hostnames failed.".to_string(),
            evidence: vec![format!(
                "Adapter '{}' (Gateway {}) failed to resolve dns.msftncsi.com.",
                adapter, gw
            )],
            matched_error_code: Some("0x8024402C".to_string()),
            solutions: vec![
                sol_cli(
                    "net_flush_dns",
                    "Flush DNS Resolver Cache",
                    "Clears cached negative DNS responses.",
                    "flush_dns",
                    "safe",
                    false,
                    "Instant",
                ),
                sol_nav(
                    "nav_net_dns",
                    "Open Network Diagnostics",
                    "Test ping and inspect configured DNS servers.",
                    "network-diagnostics",
                    None,
                    None,
                    None,
                ),
            ],
        });
        return DiagnosticProbeSummary {
            probe_id: "network_dns".to_string(),
            label: "Network & DNS Connectivity".to_string(),
            status: "warning".to_string(),
            summary: format!("Adapter '{}' Up (GW {}), DNS failed", adapter, gw),
        };
    }

    DiagnosticProbeSummary {
        probe_id: "network_dns".to_string(),
        label: "Network & DNS Connectivity".to_string(),
        status: "pass".to_string(),
        summary: format!("Adapter '{}' Up, gateway {}, DNS healthy", adapter, gw),
    }
}

