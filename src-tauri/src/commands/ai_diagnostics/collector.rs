use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Deserialize;
use sysinfo::{Disks, System};
use tokio::sync::watch;

use super::scrub::Scrubber;
use super::types::{
    AiFinding, AiProgressEvent, AiScanMode, DeterministicStats, EvidenceDossier, EvidenceItem,
    MutedPatternEntry, RedactionReport, SecurityTelemetrySummary,
};
use super::validator::{
    compute_pattern_key, normalize_target_page, resolve_vetted_solution,
};
use crate::commands::bsod_analyzer::{get_minidumps, parse_dump_file_fast, MinidumpInfo};
use crate::commands::error_intelligence::{
    is_benign_event_noise, run_issue_analysis_sync, DiagnosedIssue, IssueAnalysisReport,
    SolutionAction,
};
use crate::commands::health_score::{get_health_score, SystemHealthScore};
use crate::commands::reliability_history::{
    get_reliability_records, get_stability_index, ReliabilityRecord, StabilityIndexEntry,
};
use crate::commands::security_dashboard::{get_security_dashboard, SecurityDashboardData};
use crate::utils::powershell::run_powershell_with_timeout;

pub const MAX_DOSSIER_TOKENS: usize = 3_800;
const DEFAULT_SUMMARY_CHARS: usize = 180;

#[derive(Debug, Clone)]
pub struct EventClusterInput {
    pub log_name: String,
    pub provider: String,
    pub event_id: u32,
    pub level: String, // "critical" | "error" | "warning"
    pub count: usize,
    pub sample_message: String,
}

#[derive(Debug, Clone)]
pub struct MinidumpSummaryInput {
    pub filename: String,
    pub date_created: String,
    pub bug_check_code: Option<String>,
    pub faulting_module: Option<String>,
}

#[derive(Debug, Clone)]
pub struct DiskHealthSummaryInput {
    pub name: String,
    pub media_type: String,
    pub health_status: String,
    pub wear_percentage: Option<f64>,
    pub read_errors: Option<u64>,
}

#[derive(Debug, Clone)]
pub struct OpenPortSummaryInput {
    pub port: u16,
    pub protocol: String,
    pub process_display: String, // e.g. "svchost(TermService)" or "chrome.exe" (no cmdline)
    pub suspicious: bool,
    pub reason: String,
}

#[derive(Debug, Clone, Default)]
pub struct CollectorInputs {
    pub is_admin: bool,
    pub health_score: u32,
    pub health_grade: String,
    pub cpu_usage_pct: f64,
    pub ram_usage_pct: f64,
    pub available_ram_gb: f64,
    pub total_ram_gb: f64,
    pub min_disk_free_pct: f64,
    pub stopped_auto_services: usize,
    pub probes_passed: usize,
    pub probes_warning: usize,
    pub probes_critical: usize,
    pub probe_summaries: Vec<(String, String, String)>, // (probe_id, status, summary)
    pub disk_health: Vec<DiskHealthSummaryInput>,
    pub minidumps: Vec<MinidumpSummaryInput>,
    pub reliability_failures_count: usize,
    pub stability_index_latest: Option<f64>,
    pub reliability_samples: Vec<String>,
    pub raw_events: Vec<EventClusterInput>,
    pub benign_noise_pre_filtered: usize,
    pub defender_enabled: bool,
    pub rtp_enabled: bool,
    pub firewall_enabled: bool,
    pub uac_enabled: bool,
    pub open_ports: Vec<OpenPortSummaryInput>,
    pub security_admin_collected: bool,
    pub security_skipped_reason: Option<String>,
    pub failed_logons_24h: Option<usize>,
    pub account_lockouts_7d: Option<usize>,
    pub admin_account_changes_7d: Option<usize>,
    pub audit_log_cleared_7d: Option<usize>,
    pub defender_threat_events_7d: usize,
    pub path_anomaly_flag: bool,
    pub encoded_powershell_flag: bool,
}

pub struct CollectedDossierBundle {
    pub dossier: EvidenceDossier,
    pub legacy_issues: Vec<DiagnosedIssue>,
}

pub fn estimate_tokens(text: &str) -> usize {
    text.chars().count().div_ceil(4)
}

fn truncate_chars(s: &str, max_chars: usize) -> String {
    let trimmed = s.split_whitespace().collect::<Vec<_>>().join(" ");
    let count = trimmed.chars().count();
    if count <= max_chars {
        return trimmed;
    }
    if max_chars <= 3 {
        return trimmed.chars().take(max_chars).collect();
    }
    let mut out: String = trimmed.chars().take(max_chars - 3).collect();
    out.push_str("...");
    out
}

fn xml_escape_attr(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('"', "&quot;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn xml_escape_text(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

/// Normalizes legacy `error_intelligence` `DiagnosedIssue` routes (`hardware-health`, etc.)
/// to canonical `navigation.ts` IDs.
pub fn normalize_legacy_issues(issues: Vec<DiagnosedIssue>) -> Vec<DiagnosedIssue> {
    issues
        .into_iter()
        .map(|mut issue| {
            for sol in &mut issue.solutions {
                if let SolutionAction::Navigate { page, .. } = &mut sol.action {
                    *page = normalize_target_page(page);
                }
            }
            issue
        })
        .collect()
}

/// Pure deterministic dossier builder shared by both live collection and `eval.rs` synthetic fixtures.
/// Runs `Scrubber` on all free-text fields, computes `DeterministicStats`, enforces the `<= 3,800`
/// token ceiling via priority trimming, and wraps the payload in `<evidence_dossier>...</evidence_dossier>`.
pub fn build_dossier_from_inputs(
    scan_id: &str,
    scan_mode: AiScanMode,
    generated_at: &str,
    inputs: &CollectorInputs,
    scrubber: &Scrubber,
) -> EvidenceDossier {
    let mut redaction_report = RedactionReport::default();
    let mut scrub_and_cap = |raw: &str, max_len: usize| -> String {
        let (cleaned, rep) = scrubber.scrub(raw);
        redaction_report.merge(&rep);
        truncate_chars(&cleaned, max_len)
    };

    // 1. Filter & deduplicate events deterministically in Rust
    let mut benign_noise_filtered = inputs.benign_noise_pre_filtered;
    let mut critical_events_count = 0usize;
    let mut error_events_count = 0usize;
    let mut warning_events_count = 0usize;

    #[derive(Clone)]
    struct MergedCluster {
        log_name: String,
        provider: String,
        event_id: u32,
        severity: String,
        count: usize,
        sample: String,
    }

    let mut cluster_map: HashMap<(String, String, u32, String), MergedCluster> = HashMap::new();
    for ev in &inputs.raw_events {
        if is_benign_event_noise(&ev.provider, ev.event_id) {
            benign_noise_filtered += ev.count.max(1);
            continue;
        }

        let cnt = ev.count.max(1);
        let lvl_lower = ev.level.trim().to_ascii_lowercase();
        let sev = match lvl_lower.as_str() {
            "critical" | "1" => {
                critical_events_count += cnt;
                "critical".to_string()
            }
            "error" | "2" => {
                error_events_count += cnt;
                "critical".to_string()
            }
            _ => {
                warning_events_count += cnt;
                "warning".to_string()
            }
        };

        let key = (
            ev.log_name.clone(),
            ev.provider.to_ascii_lowercase(),
            ev.event_id,
            sev.clone(),
        );
        let entry = cluster_map.entry(key).or_insert_with(|| MergedCluster {
            log_name: ev.log_name.clone(),
            provider: ev.provider.clone(),
            event_id: ev.event_id,
            severity: sev.clone(),
            count: 0,
            sample: scrub_and_cap(&ev.sample_message, DEFAULT_SUMMARY_CHARS),
        });
        entry.count += cnt;
    }

    let mut clusters: Vec<MergedCluster> = cluster_map.into_values().collect();
    clusters.sort_by(|a, b| {
        let rank = |s: &str| if s == "critical" { 0u8 } else { 1u8 };
        rank(&a.severity)
            .cmp(&rank(&b.severity))
            .then_with(|| b.count.cmp(&a.count))
            .then_with(|| a.provider.cmp(&b.provider))
            .then_with(|| a.event_id.cmp(&b.event_id))
    });

    // 2. Build candidate evidence items (un-numbered first, assign E01..En after trimming)
    #[derive(Clone)]
    struct DraftItem {
        source: String,
        category: String,
        severity: String,
        summary: String,
        count: usize,
        priority: u8, // 0 = critical/high security/BSOD/SMART, 1 = warning, 2 = info
    }

    let mut drafts: Vec<DraftItem> = Vec::new();

    // Baseline hardware/resource summary (always useful context, low priority if healthy)
    let baseline_sev = if inputs.ram_usage_pct >= 90.0
        || inputs.cpu_usage_pct >= 90.0
        || inputs.min_disk_free_pct < 10.0
    {
        "warning"
    } else {
        "info"
    };
    let baseline_prefix = if baseline_sev == "info" {
        "status=pass; "
    } else {
        "status=warning; "
    };
    drafts.push(DraftItem {
        source: "SystemTelemetry".to_string(),
        category: "Resources".to_string(),
        severity: baseline_sev.to_string(),
        summary: format!(
            "{}HealthScore={}/100 ({}); CPU={:.0}%, RAM={:.0}% ({:.1}/{:.1} GB free/total), MinDiskFree={:.1}%, StoppedAutoServices={}",
            baseline_prefix,
            inputs.health_score,
            inputs.health_grade,
            inputs.cpu_usage_pct,
            inputs.ram_usage_pct,
            inputs.available_ram_gb,
            inputs.total_ram_gb,
            inputs.min_disk_free_pct,
            inputs.stopped_auto_services
        ),
        count: 1,
        priority: if baseline_sev == "info" { 2 } else { 0 },
    });

    // Disk S.M.A.R.T. health items
    for disk in &inputs.disk_health {
        let h_low = disk.health_status.trim().to_ascii_lowercase();
        let unhealthy = !h_low.is_empty() && h_low != "healthy" && h_low != "unknown";
        let high_wear = disk.wear_percentage.map(|w| w >= 80.0).unwrap_or(false);
        let read_errs = disk.read_errors.unwrap_or(0);
        let sev = if unhealthy || read_errs > 0 {
            "critical"
        } else if high_wear {
            "warning"
        } else {
            "info"
        };
        let wear_str = disk
            .wear_percentage
            .map(|w| format!(", Wear={:.0}%", w))
            .unwrap_or_default();
        let err_str = disk
            .read_errors
            .map(|e| format!(", ReadErrors={}", e))
            .unwrap_or_default();
        drafts.push(DraftItem {
            source: "StorageSMART".to_string(),
            category: "Hardware".to_string(),
            severity: sev.to_string(),
            summary: scrub_and_cap(
                &format!(
                    "Disk {} ({}): HealthStatus={}{}{}",
                    disk.name, disk.media_type, disk.health_status, wear_str, err_str
                ),
                DEFAULT_SUMMARY_CHARS,
            ),
            count: 1,
            priority: if sev == "info" { 2 } else { 0 },
        });
    }

    // Minidump items
    for dump in &inputs.minidumps {
        let bc = dump.bug_check_code.as_deref().unwrap_or("Unknown");
        let fm = dump.faulting_module.as_deref().unwrap_or("Unattributed");
        drafts.push(DraftItem {
            source: "Minidump".to_string(),
            category: "BSOD".to_string(),
            severity: "critical".to_string(),
            summary: scrub_and_cap(
                &format!(
                    "BSOD Minidump {} ({}): BugCheck={}, FaultingModule={}",
                    dump.filename, dump.date_created, bc, fm
                ),
                DEFAULT_SUMMARY_CHARS,
            ),
            count: 1,
            priority: 0,
        });
    }

    // Probe summaries
    for (probe_id, status, summary) in &inputs.probe_summaries {
        let sev = match status.as_str() {
            "critical" => "critical",
            "warning" => "warning",
            _ => "info",
        };
        if status == "skipped" {
            continue;
        }
        drafts.push(DraftItem {
            source: format!("Probe:{}", probe_id),
            category: "Diagnostics".to_string(),
            severity: sev.to_string(),
            summary: scrub_and_cap(
                &format!("status={}; {}", status, summary),
                DEFAULT_SUMMARY_CHARS,
            ),
            count: 1,
            priority: if sev == "critical" {
                0
            } else if sev == "warning" {
                1
            } else {
                2
            },
        });
    }

    // Security posture & anomalies
    if !inputs.defender_enabled || !inputs.rtp_enabled || !inputs.firewall_enabled || !inputs.uac_enabled
    {
        drafts.push(DraftItem {
            source: "SecurityPosture".to_string(),
            category: "Security".to_string(),
            severity: "critical".to_string(),
            summary: format!(
                "Security protection degraded: Defender={}, RTP={}, Firewall={}, UAC={}",
                inputs.defender_enabled,
                inputs.rtp_enabled,
                inputs.firewall_enabled,
                inputs.uac_enabled
            ),
            count: 1,
            priority: 0,
        });
    }

    if inputs.defender_threat_events_7d > 0 {
        drafts.push(DraftItem {
            source: "DefenderOperational".to_string(),
            category: "Security".to_string(),
            severity: "critical".to_string(),
            summary: format!(
                "Microsoft Defender Operational log recorded {} threat/protection event(s) (IDs 1116/1117/5001) in 7d.",
                inputs.defender_threat_events_7d
            ),
            count: inputs.defender_threat_events_7d,
            priority: 0,
        });
    }

    if let Some(failed) = inputs.failed_logons_24h {
        if failed >= 10 {
            drafts.push(DraftItem {
                source: "SecurityEventCounters".to_string(),
                category: "Security".to_string(),
                severity: if failed >= 50 { "critical" } else { "warning" }.to_string(),
                summary: format!(
                    "Security Log Event 4625: failed_logons_24h={} (numeric counter only; raw Security log omitted).",
                    failed
                ),
                count: failed,
                priority: 0,
            });
        }
    }
    if let Some(lockouts) = inputs.account_lockouts_7d {
        if lockouts > 0 {
            drafts.push(DraftItem {
                source: "SecurityEventCounters".to_string(),
                category: "Security".to_string(),
                severity: "warning".to_string(),
                summary: format!("Security Log Event 4740: account_lockouts_7d={}.", lockouts),
                count: lockouts,
                priority: 0,
            });
        }
    }
    if let Some(admin_chg) = inputs.admin_account_changes_7d {
        if admin_chg > 0 {
            drafts.push(DraftItem {
                source: "SecurityEventCounters".to_string(),
                category: "Security".to_string(),
                severity: "warning".to_string(),
                summary: format!(
                    "Security Log Events 4720/4732: admin_account_changes_7d={}.",
                    admin_chg
                ),
                count: admin_chg,
                priority: 0,
            });
        }
    }
    if let Some(cleared) = inputs.audit_log_cleared_7d {
        if cleared > 0 {
            drafts.push(DraftItem {
                source: "SecurityEventCounters".to_string(),
                category: "Security".to_string(),
                severity: "critical".to_string(),
                summary: format!("Security Log Event 1102: audit_log_cleared_7d={}.", cleared),
                count: cleared,
                priority: 0,
            });
        }
    }

    if inputs.path_anomaly_flag || inputs.encoded_powershell_flag {
        drafts.push(DraftItem {
            source: "AnomalyFlags".to_string(),
            category: "Security".to_string(),
            severity: if inputs.encoded_powershell_flag {
                "critical"
            } else {
                "warning"
            }
            .to_string(),
            summary: format!(
                "Anomaly flags: path_anomaly_flag={}, encoded_powershell_flag={}.",
                inputs.path_anomaly_flag, inputs.encoded_powershell_flag
            ),
            count: 1,
            priority: 0,
        });
    }

    // Open listening ports (prioritize suspicious or RDP 3389 / SSH 22)
    for port in &inputs.open_ports {
        if port.suspicious || port.port == 3389 || port.port == 22 {
            let sev = if port.suspicious { "critical" } else { "warning" };
            let note = if port.reason.is_empty() {
                "Externally reachable listening socket".to_string()
            } else {
                port.reason.clone()
            };
            drafts.push(DraftItem {
                source: "OpenPorts".to_string(),
                category: "Security".to_string(),
                severity: sev.to_string(),
                summary: scrub_and_cap(
                    &format!(
                        "Listening {}/{} on {} ({})",
                        port.protocol, port.port, port.process_display, note
                    ),
                    DEFAULT_SUMMARY_CHARS,
                ),
                count: 1,
                priority: 0,
            });
        }
    }

    // Deduplicated Event Log clusters
    let mut warning_cluster_seen = 0usize;
    for cl in clusters {
        let is_crit = cl.severity == "critical";
        if !is_crit {
            warning_cluster_seen += 1;
        }
        let priority = if is_crit {
            0
        } else if warning_cluster_seen <= 10 {
            1
        } else {
            2
        };
        drafts.push(DraftItem {
            source: format!("EventLog:{}:{}", cl.log_name, cl.provider),
            category: format!("Event {}", cl.event_id),
            severity: cl.severity,
            summary: format!(
                "{} Event {} (x{}): {}",
                cl.provider, cl.event_id, cl.count, cl.sample
            ),
            count: cl.count,
            priority,
        });
    }

    // Reliability failures summary (Full mode / when > 0)
    if inputs.reliability_failures_count > 0 {
        let sample_txt = if inputs.reliability_samples.is_empty() {
            String::new()
        } else {
            let joined = inputs.reliability_samples.join("; ");
            format!(" Samples: {}", scrub_and_cap(&joined, 130))
        };
        drafts.push(DraftItem {
            source: "ReliabilityHistory".to_string(),
            category: "Reliability".to_string(),
            severity: if inputs.reliability_failures_count >= 5 {
                "warning"
            } else {
                "info"
            }
            .to_string(),
            summary: format!(
                "{} reliability failure(s) in 7d (StabilityIndex={:.1}/10).{}",
                inputs.reliability_failures_count,
                inputs.stability_index_latest.unwrap_or(10.0),
                sample_txt
            ),
            count: inputs.reliability_failures_count,
            priority: 1,
        });
    }

    let stats = DeterministicStats {
        health_score: inputs.health_score,
        health_grade: inputs.health_grade.clone(),
        cpu_usage_pct: inputs.cpu_usage_pct,
        ram_usage_pct: inputs.ram_usage_pct,
        available_ram_gb: inputs.available_ram_gb,
        total_ram_gb: inputs.total_ram_gb,
        critical_events_count,
        error_events_count,
        warning_events_count,
        benign_noise_filtered,
        minidump_count: inputs.minidumps.len(),
        reliability_failures_count: inputs.reliability_failures_count,
        probes_passed: inputs.probes_passed,
        probes_warning: inputs.probes_warning,
        probes_critical: inputs.probes_critical,
        stopped_auto_services: inputs.stopped_auto_services,
    };

    let security_summary = SecurityTelemetrySummary {
        is_admin: inputs.is_admin,
        security_admin_collected: inputs.security_admin_collected,
        skipped_reason: inputs.security_skipped_reason.clone(),
        defender_enabled: inputs.defender_enabled,
        rtp_enabled: inputs.rtp_enabled,
        firewall_enabled: inputs.firewall_enabled,
        uac_enabled: inputs.uac_enabled,
        open_ports_count: inputs.open_ports.len(),
        failed_logons_24h: inputs.failed_logons_24h,
        account_lockouts_7d: inputs.account_lockouts_7d,
        admin_account_changes_7d: inputs.admin_account_changes_7d,
        audit_log_cleared_7d: inputs.audit_log_cleared_7d,
        defender_threat_events_7d: inputs.defender_threat_events_7d,
        path_anomaly_flag: inputs.path_anomaly_flag,
        encoded_powershell_flag: inputs.encoded_powershell_flag,
    };

    // 3. Enforce <= 3,800 token budget via priority trimming
    let build_xml_and_items = |active: &[DraftItem]| -> (Vec<EvidenceItem>, String, usize) {
        let items: Vec<EvidenceItem> = active
            .iter()
            .enumerate()
            .map(|(idx, d)| EvidenceItem {
                id: format!("E{:02}", idx + 1),
                source: d.source.clone(),
                category: d.category.clone(),
                severity: d.severity.clone(),
                summary: d.summary.clone(),
                count: d.count,
            })
            .collect();
        let xml = format_evidence_dossier_xml(
            scan_mode,
            &stats,
            &security_summary,
            &redaction_report,
            &items,
        );
        let tokens = estimate_tokens(&xml);
        (items, xml, tokens)
    };

    let mut active = drafts;
    let (mut items, mut prompt_xml, mut tokens) = build_xml_and_items(&active);

    // Trim Pass 1: Drop priority >= 2 (`info` items and >10 warning clusters)
    if tokens > MAX_DOSSIER_TOKENS {
        active.retain(|d| d.priority < 2);
        (items, prompt_xml, tokens) = build_xml_and_items(&active);
    }

    // Trim Pass 2: Shorten summaries to 100 chars
    if tokens > MAX_DOSSIER_TOKENS {
        for d in &mut active {
            d.summary = truncate_chars(&d.summary, 100);
        }
        (items, prompt_xml, tokens) = build_xml_and_items(&active);
    }

    // Trim Pass 3: Drop priority 1 (`warning` items) from the tail until within budget
    while tokens > MAX_DOSSIER_TOKENS {
        if let Some(pos) = active.iter().rposition(|d| d.priority >= 1) {
            active.remove(pos);
            (items, prompt_xml, tokens) = build_xml_and_items(&active);
        } else {
            break;
        }
    }

    // Trim Pass 4: Shorten remaining critical summaries to 60 chars and cap count if still over
    if tokens > MAX_DOSSIER_TOKENS {
        for d in &mut active {
            d.summary = truncate_chars(&d.summary, 60);
        }
        (items, prompt_xml, tokens) = build_xml_and_items(&active);
        while tokens > MAX_DOSSIER_TOKENS && active.len() > 1 {
            active.pop();
            (items, prompt_xml, tokens) = build_xml_and_items(&active);
        }
    }

    EvidenceDossier {
        scan_id: scan_id.to_string(),
        scan_mode: scan_mode.as_str().to_string(),
        generated_at: generated_at.to_string(),
        is_admin: inputs.is_admin,
        deterministic_stats: stats,
        security_summary,
        evidence_items: items,
        redaction_report,
        estimated_tokens: tokens,
        prompt_xml,
    }
}

fn format_evidence_dossier_xml(
    scan_mode: AiScanMode,
    stats: &DeterministicStats,
    sec: &SecurityTelemetrySummary,
    redactions: &RedactionReport,
    items: &[EvidenceItem],
) -> String {
    let mut out = String::with_capacity(2048);
    out.push_str(&format!(
        "<evidence_dossier mode=\"{}\" is_admin=\"{}\">\n",
        scan_mode.as_str(),
        sec.is_admin
    ));
    out.push_str(&format!(
        "  <deterministic_stats health_score=\"{}\" grade=\"{}\" cpu_pct=\"{:.0}\" ram_pct=\"{:.0}\" crit_events=\"{}\" err_events=\"{}\" warn_events=\"{}\" noise_filtered=\"{}\" minidumps=\"{}\" reliability_failures_7d=\"{}\" probes_crit=\"{}\" probes_warn=\"{}\" stopped_auto_services=\"{}\" />\n",
        stats.health_score,
        xml_escape_attr(&stats.health_grade),
        stats.cpu_usage_pct,
        stats.ram_usage_pct,
        stats.critical_events_count,
        stats.error_events_count,
        stats.warning_events_count,
        stats.benign_noise_filtered,
        stats.minidump_count,
        stats.reliability_failures_count,
        stats.probes_critical,
        stats.probes_warning,
        stats.stopped_auto_services
    ));

    let failed_logons = sec
        .failed_logons_24h
        .map(|v| v.to_string())
        .unwrap_or_else(|| "Skipped(Admin)".to_string());
    let lockouts = sec
        .account_lockouts_7d
        .map(|v| v.to_string())
        .unwrap_or_else(|| "Skipped(Admin)".to_string());
    let admin_changes = sec
        .admin_account_changes_7d
        .map(|v| v.to_string())
        .unwrap_or_else(|| "Skipped(Admin)".to_string());
    let audit_cleared = sec
        .audit_log_cleared_7d
        .map(|v| v.to_string())
        .unwrap_or_else(|| "Skipped(Admin)".to_string());

    out.push_str(&format!(
        "  <security_summary admin_collected=\"{}\" defender=\"{}\" rtp=\"{}\" firewall=\"{}\" uac=\"{}\" open_ports=\"{}\" failed_logons_24h=\"{}\" lockouts_7d=\"{}\" admin_changes_7d=\"{}\" audit_cleared_7d=\"{}\" defender_threats_7d=\"{}\" path_anomaly=\"{}\" encoded_ps=\"{}\" />\n",
        sec.security_admin_collected,
        sec.defender_enabled,
        sec.rtp_enabled,
        sec.firewall_enabled,
        sec.uac_enabled,
        sec.open_ports_count,
        failed_logons,
        lockouts,
        admin_changes,
        audit_cleared,
        sec.defender_threat_events_7d,
        sec.path_anomaly_flag,
        sec.encoded_powershell_flag
    ));

    out.push_str(&format!(
        "  <redaction_counts total=\"{}\" user_paths=\"{}\" domain_users=\"{}\" sids=\"{}\" ips=\"{}\" hostnames=\"{}\" emails=\"{}\" />\n",
        redactions.total_redactions,
        redactions.user_paths_redacted,
        redactions.domain_users_redacted,
        redactions.sids_redacted,
        redactions.ips_redacted,
        redactions.hostnames_redacted,
        redactions.emails_redacted
    ));

    out.push_str("  <evidence_items>\n");
    for item in items {
        out.push_str(&format!(
            "    <item id=\"{}\" source=\"{}\" category=\"{}\" severity=\"{}\" count=\"{}\">{}</item>\n",
            xml_escape_attr(&item.id),
            xml_escape_attr(&item.source),
            xml_escape_attr(&item.category),
            xml_escape_attr(&item.severity),
            item.count,
            xml_escape_text(&item.summary),
        ));
    }
    out.push_str("  </evidence_items>\n");
    out.push_str("</evidence_dossier>");
    out
}

/// Deterministic fallback findings builder when local AI is unavailable, skipped for low RAM,
/// timed out, or run in deterministic-only mode. Produces validated `AiFinding`s citing real
/// `EvidenceItem` IDs, clamped `target_page`, and vetted read-only `SolutionAction`s.
pub fn build_deterministic_fallback_findings(
    dossier: &EvidenceDossier,
    legacy_issues: &[DiagnosedIssue],
    muted_patterns: &[MutedPatternEntry],
) -> (String, Vec<AiFinding>, usize) {
    let muted_set: HashSet<&str> = muted_patterns
        .iter()
        .map(|m| m.pattern_key.as_str())
        .collect();

    let mut findings: Vec<AiFinding> = Vec::new();
    let mut muted_count = 0usize;
    let mut covered_evidence_ids: HashSet<String> = HashSet::new();

    // 1. Convert `error_intelligence` diagnosed issues into cited `AiFinding`s
    for issue in legacy_issues {
        let sev_norm = match issue.severity.to_ascii_lowercase().as_str() {
            "critical" => "critical",
            "warning" => "warning",
            _ => "info",
        };
        if sev_norm == "info" {
            continue;
        }

        let target_page = issue
            .solutions
            .iter()
            .find_map(|s| match &s.action {
                SolutionAction::Navigate { page, .. } => Some(normalize_target_page(page)),
                _ => None,
            })
            .unwrap_or_else(|| infer_target_page_from_category(&issue.category));

        let raw_sol_id = issue
            .solutions
            .iter()
            .find_map(|s| match &s.action {
                SolutionAction::RunCliTool { tool_id } => Some(tool_id.as_str()),
                _ => None,
            })
            .unwrap_or("none");
        let (recommended_solution_id, resolved_solution) = resolve_vetted_solution(raw_sol_id);

        // Match dossier evidence items relevant to this legacy issue
        let matched_items = match_evidence_for_legacy_issue(issue, &dossier.evidence_items);
        if matched_items.is_empty() {
            continue;
        }

        let evidence_ids: Vec<String> = matched_items.iter().map(|e| e.id.clone()).collect();
        for id in &evidence_ids {
            covered_evidence_ids.insert(id.clone());
        }

        let pattern_key = compute_pattern_key(&target_page, &issue.title, &matched_items);
        if muted_set.contains(pattern_key.as_str()) {
            muted_count += 1;
            continue;
        }

        findings.push(AiFinding {
            id: format!("det_{}_{}", findings.len() + 1, pattern_key),
            pattern_key,
            severity: sev_norm.to_string(),
            confidence: issue.confidence.clone(),
            title: issue.title.clone(),
            explanation: issue.plain_explanation.clone(),
            evidence_ids,
            cited_evidence: matched_items,
            target_page,
            recommended_solution_id,
            resolved_solution,
            source: "deterministic".to_string(),
        });
    }

    // 2. Synthesize deterministic findings for security/anomaly/event signals not already covered
    for item in &dossier.evidence_items {
        if item.severity == "info" || covered_evidence_ids.contains(&item.id) {
            continue;
        }
        // Avoid duplicating probe summary rows if legacy issues already covered that area
        if item.source.starts_with("Probe:") && !legacy_issues.is_empty() {
            continue;
        }

        let (title, target_page, sol_id) = match item.source.as_str() {
            "SecurityPosture" => (
                "Core Windows Security Protection Degraded".to_string(),
                "security".to_string(),
                "none",
            ),
            "DefenderOperational" => (
                "Windows Defender Threat Events Detected (7d)".to_string(),
                "security".to_string(),
                "none",
            ),
            "SecurityEventCounters" => (
                format!("Security Audit Anomaly ({})", item.category),
                "security".to_string(),
                "none",
            ),
            "AnomalyFlags" => (
                "Suspicious Process or PATH Anomaly Flagged".to_string(),
                "security".to_string(),
                "none",
            ),
            "OpenPorts" => (
                "Potentially Risky Listening Network Port".to_string(),
                "firewall".to_string(),
                "none",
            ),
            "Minidump" => (
                "BSOD Crash Minidump Recorded".to_string(),
                "bsod".to_string(),
                "dxdiag",
            ),
            "StorageSMART" => (
                "Storage Drive S.M.A.R.T. Health Warning".to_string(),
                "hardware".to_string(),
                "systeminfo",
            ),
            _ if item.source.starts_with("EventLog:") => (
                format!("Recurring {} ({}x)", item.category, item.count),
                "eventviewer".to_string(),
                "none",
            ),
            _ => (
                format!("Diagnostic Warning: {}", item.category),
                infer_target_page_from_category(&item.category),
                "none",
            ),
        };

        let cited = vec![item.clone()];
        let pattern_key = compute_pattern_key(&target_page, &title, &cited);
        if muted_set.contains(pattern_key.as_str()) {
            muted_count += 1;
            continue;
        }
        let (recommended_solution_id, resolved_solution) = resolve_vetted_solution(sol_id);

        findings.push(AiFinding {
            id: format!("det_{}_{}", findings.len() + 1, pattern_key),
            pattern_key,
            severity: item.severity.clone(),
            confidence: if item.severity == "critical" {
                "High".to_string()
            } else {
                "Medium".to_string()
            },
            title,
            explanation: item.summary.clone(),
            evidence_ids: vec![item.id.clone()],
            cited_evidence: cited,
            target_page,
            recommended_solution_id,
            resolved_solution,
            source: "deterministic".to_string(),
        });
    }

    findings.sort_by(|a, b| {
        let rank = |s: &str| match s {
            "critical" => 0u8,
            "warning" => 1u8,
            _ => 2u8,
        };
        rank(&a.severity).cmp(&rank(&b.severity))
    });

    let crit_n = findings.iter().filter(|f| f.severity == "critical").count();
    let warn_n = findings.iter().filter(|f| f.severity == "warning").count();

    let assessment = if findings.is_empty() {
        format!(
            "Deterministic analysis passed (Health Score {}/100). No actionable issues detected ({} benign noise events filtered).",
            dossier.deterministic_stats.health_score,
            dossier.deterministic_stats.benign_noise_filtered
        )
    } else {
        format!(
            "Deterministic analysis identified {} critical and {} warning finding(s) from verified Windows telemetry (Health Score {}/100).",
            crit_n, warn_n, dossier.deterministic_stats.health_score
        )
    };

    (assessment, findings, muted_count)
}

fn infer_target_page_from_category(category: &str) -> String {
    let lower = category.to_ascii_lowercase();
    if lower.contains("bsod") || lower.contains("crash") {
        "bsod".to_string()
    } else if lower.contains("disk") || lower.contains("storage capacity") {
        "diskanalyzer".to_string()
    } else if lower.contains("smart") || lower.contains("thermal") || lower.contains("hardware") || lower.contains("whea") {
        "hardware".to_string()
    } else if lower.contains("power") || lower.contains("battery") {
        "powerplans".to_string()
    } else if lower.contains("driver") {
        "drivers".to_string()
    } else if lower.contains("service") {
        "services".to_string()
    } else if lower.contains("network") || lower.contains("dns") {
        "network".to_string()
    } else if lower.contains("security") {
        "security".to_string()
    } else if lower.contains("reliability") {
        "reliability".to_string()
    } else if lower.contains("process") || lower.contains("memory") || lower.contains("cpu") {
        "processes".to_string()
    } else if lower.contains("event") || lower.contains("application") {
        "eventviewer".to_string()
    } else {
        "dashboard".to_string()
    }
}

fn match_evidence_for_legacy_issue(
    issue: &DiagnosedIssue,
    items: &[EvidenceItem],
) -> Vec<EvidenceItem> {
    let cat_low = issue.category.to_ascii_lowercase();
    let title_low = issue.title.to_ascii_lowercase();

    let mut matched: Vec<EvidenceItem> = items
        .iter()
        .filter(|e| {
            if e.severity == "info" {
                return false;
            }
            let esrc = e.source.to_ascii_lowercase();
            let ecat = e.category.to_ascii_lowercase();
            let esum = e.summary.to_ascii_lowercase();
            if cat_low.contains("bsod") && (esrc.contains("minidump") || esrc.contains("crash_dumps")) {
                return true;
            }
            if cat_low.contains("s.m.a.r.t") && (esrc.contains("storagesmart") || esrc.contains("hardware")) {
                return true;
            }
            if cat_low.contains("whea") && (esum.contains("whea") || ecat.contains("whea")) {
                return true;
            }
            if title_low.contains("4101") && (esum.contains("4101") || ecat.contains("4101")) {
                return true;
            }
            if let Some(ref code) = issue.matched_error_code {
                let code_low = code.to_ascii_lowercase();
                if esum.contains(&code_low) || ecat.contains(&code_low) {
                    return true;
                }
            }
            esrc.contains("probe:") && esum.contains(&cat_low)
        })
        .cloned()
        .collect();

    if matched.is_empty() {
        // Fall back to any non-info evidence item if the legacy issue itself was critical/warning
        if let Some(first_non_info) = items.iter().find(|e| e.severity != "info") {
            matched.push(first_non_info.clone());
        } else if let Some(first_any) = items.first() {
            matched.push(first_any.clone());
        }
    }

    matched
}

// ─── Live Windows Telemetry Collection ───

#[derive(Debug, Deserialize)]
struct PsEventRow {
    #[serde(alias = "LogName", default)]
    log_name: String,
    #[serde(alias = "Provider", default)]
    provider: String,
    #[serde(alias = "Id", default)]
    id: u32,
    #[serde(alias = "Level", default)]
    level: String,
    #[serde(alias = "Message", default)]
    message: String,
}

#[derive(Debug, Deserialize, Default)]
struct PsSecurityExtra {
    #[serde(alias = "FailedLogons24h", default)]
    failed_logons_24h: Option<usize>,
    #[serde(alias = "AccountLockouts7d", default)]
    account_lockouts_7d: Option<usize>,
    #[serde(alias = "AdminAccountChanges7d", default)]
    admin_account_changes_7d: Option<usize>,
    #[serde(alias = "AuditLogCleared7d", default)]
    audit_log_cleared_7d: Option<usize>,
    #[serde(alias = "DefenderThreatEvents7d", default)]
    defender_threat_events_7d: usize,
    #[serde(alias = "EncodedPowerShellFlag", default)]
    encoded_powershell_flag: bool,
    #[serde(alias = "SvchostMap", default)]
    svchost_map: HashMap<String, String>,
}

fn collect_event_clusters_sync(mode: AiScanMode) -> Vec<EventClusterInput> {
    let lookback_clause = match mode {
        AiScanMode::Quick => "(Get-Date).AddHours(-24)",
        AiScanMode::Full => "(Get-Date).AddDays(-7)",
    };
    let max_events = match mode {
        AiScanMode::Quick => 200,
        AiScanMode::Full => 450,
    };

    let script = format!(
        r#"
$since = {lookback_clause}
$evts = @(Get-WinEvent -FilterHashtable @{{
    LogName   = @('System', 'Application')
    Level     = @(1, 2, 3)
    StartTime = $since
}} -MaxEvents {max_events} -ErrorAction SilentlyContinue)

if ($evts.Count -eq 0) {{
    '[]'
}} else {{
    $evts | ForEach-Object {{
        $m = if ($_.Message) {{ ($_.Message -replace '\s+', ' ').Trim() }} else {{ '' }}
        if ($m.Length -gt 220) {{ $m = $m.Substring(0, 220) }}
        $lvl = switch ([int]$_.Level) {{
            1 {{ 'critical' }}
            2 {{ 'error' }}
            default {{ 'warning' }}
        }}
        [PSCustomObject]@{{
            LogName  = [string]$_.LogName
            Provider = [string]$_.ProviderName
            Id       = [uint32]$_.Id
            Level    = $lvl
            Message  = $m
        }}
    }} | ConvertTo-Json -Depth 3 -Compress
}}
"#
    );

    let raw = run_powershell_with_timeout(&script, Duration::from_secs(18)).unwrap_or_default();
    let trimmed = raw.trim();
    let rows: Vec<PsEventRow> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).unwrap_or_default()
    } else if trimmed.starts_with('{') {
        serde_json::from_str::<PsEventRow>(trimmed)
            .map(|r| vec![r])
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    rows.into_iter()
        .map(|r| EventClusterInput {
            log_name: if r.log_name.is_empty() {
                "System".to_string()
            } else {
                r.log_name
            },
            provider: r.provider,
            event_id: r.id,
            level: r.level,
            count: 1,
            sample_message: r.message,
        })
        .collect()
}

fn check_path_anomaly_flag() -> bool {
    let Ok(path_val) = std::env::var("PATH") else {
        return false;
    };
    for entry in path_val.split(';').map(str::trim).filter(|s| !s.is_empty()) {
        let lower = entry.to_ascii_lowercase();
        if lower.contains(r"\appdata\local\temp")
            || lower.contains(r"\windows\temp")
            || lower.contains(r"\users\public")
            || lower == "."
        {
            return true;
        }
    }
    false
}

fn collect_security_extra_sync(is_admin: bool) -> PsSecurityExtra {
    let admin_flag = if is_admin { "$true" } else { "$false" };
    let script = format!(
        r#"
$isAdmin = {admin_flag}
$res = @{{
    FailedLogons24h = $null
    AccountLockouts7d = $null
    AdminAccountChanges7d = $null
    AuditLogCleared7d = $null
    DefenderThreatEvents7d = 0
    EncodedPowerShellFlag = $false
    SvchostMap = @{{}}
}}

if ($isAdmin) {{
    try {{
        $s24 = (Get-Date).AddHours(-24)
        $s7d = (Get-Date).AddDays(-7)
        $res['FailedLogons24h'] = @(Get-WinEvent -FilterHashtable @{{LogName='Security'; Id=4625; StartTime=$s24}} -MaxEvents 500 -ErrorAction SilentlyContinue).Count
        $res['AccountLockouts7d'] = @(Get-WinEvent -FilterHashtable @{{LogName='Security'; Id=4740; StartTime=$s7d}} -MaxEvents 200 -ErrorAction SilentlyContinue).Count
        $res['AdminAccountChanges7d'] = @(Get-WinEvent -FilterHashtable @{{LogName='Security'; Id=@(4720,4732); StartTime=$s7d}} -MaxEvents 200 -ErrorAction SilentlyContinue).Count
        $res['AuditLogCleared7d'] = @(Get-WinEvent -FilterHashtable @{{LogName='Security'; Id=1102; StartTime=$s7d}} -MaxEvents 50 -ErrorAction SilentlyContinue).Count
    }} catch {{}}
}}

try {{
    $d7 = (Get-Date).AddDays(-7)
    $res['DefenderThreatEvents7d'] = @(Get-WinEvent -FilterHashtable @{{
        LogName='Microsoft-Windows-Windows Defender/Operational'
        Id=@(1116,1117,5001)
        StartTime=$d7
    }} -MaxEvents 100 -ErrorAction SilentlyContinue).Count
}} catch {{}}

try {{
    $psProcs = Get-CimInstance Win32_Process -Filter "Name='powershell.exe' OR Name='pwsh.exe'" -ErrorAction SilentlyContinue
    foreach ($p in $psProcs) {{
        $cmd = [string]$p.CommandLine
        if ($cmd -match '(?i)(?:^|\s)-(?:enc|encodedcommand)\s+') {{
            $res['EncodedPowerShellFlag'] = $true
            break
        }}
    }}
}} catch {{}}

try {{
    $svcs = Get-CimInstance Win32_Service -Filter "State='Running' AND PathName LIKE '%svchost%'" -ErrorAction SilentlyContinue
    $map = @{{}}
    foreach ($s in $svcs) {{
        if ($s.ProcessId -gt 0) {{
            $k = [string]$s.ProcessId
            if ($map.ContainsKey($k)) {{
                $map[$k] = $map[$k] + ',' + $s.Name
            }} else {{
                $map[$k] = [string]$s.Name
            }}
        }}
    }}
    $res['SvchostMap'] = $map
}} catch {{}}

$res | ConvertTo-Json -Depth 3 -Compress
"#
    );

    let raw = run_powershell_with_timeout(&script, Duration::from_secs(15)).unwrap_or_default();
    serde_json::from_str(raw.trim()).unwrap_or_default()
}

fn emit_step<F>(
    on_progress: &mut F,
    start: Instant,
    step: (u8, &str, &str),
    detail: &str,
    status: &str,
    counts: Option<HashMap<String, usize>>,
) where
    F: FnMut(AiProgressEvent),
{
    let (step_index, step_id, title) = step;
    on_progress(AiProgressEvent {
        step_index,
        total_steps: 8,
        step_id: step_id.to_string(),
        title: title.to_string(),
        detail: detail.to_string(),
        status: status.to_string(),
        elapsed_ms: start.elapsed().as_millis() as u64,
        counts,
    });
}

fn check_cancelled(cancel: &watch::Receiver<bool>) -> Result<(), String> {
    if *cancel.borrow() {
        Err("AI diagnostic scan was cancelled.".to_string())
    } else {
        Ok(())
    }
}

/// Runs the fixed parallel read-only collector sweep (steps 1..6), returning the scrubbed,
/// token-budgeted `EvidenceDossier` and normalized `DiagnosedIssue` list.
pub async fn collect_diagnostic_dossier<F>(
    scan_id: &str,
    mode: AiScanMode,
    sys_arc: Arc<Mutex<System>>,
    cancel: watch::Receiver<bool>,
    mut on_progress: F,
    start_instant: Instant,
) -> Result<CollectedDossierBundle, String>
where
    F: FnMut(AiProgressEvent),
{
    let is_admin = crate::commands::admin::is_admin().await.unwrap_or(false);
    check_cancelled(&cancel)?;

    emit_step(
        &mut on_progress,
        start_instant,
        (1, "hardware_resources", "Hardware, RAM, GPU & Disk Health"),
        "Collecting physical memory, storage S.M.A.R.T. health, and hardware probes...",
        "running",
        None,
    );
    emit_step(
        &mut on_progress,
        start_instant,
        (2, "health_score", "System Health Score & Power State"),
        "Evaluating system health categories and active power scheme...",
        "running",
        None,
    );
    emit_step(
        &mut on_progress,
        start_instant,
        (3, "crash_reliability", "BSOD Minidumps & Reliability History"),
        "Inspecting recent minidump headers and reliability records...",
        "running",
        None,
    );
    emit_step(
        &mut on_progress,
        start_instant,
        (4, "event_logs", "Deduplicated Event Logs (Noise Filtered)"),
        if mode == AiScanMode::Quick {
            "Clustering last 24h System/Application events and filtering benign noise..."
        } else {
            "Clustering last 7d System/Application events and filtering benign noise..."
        },
        "running",
        None,
    );
    emit_step(
        &mut on_progress,
        start_instant,
        (5, "security_posture", "Defender, Firewall, Ports & Security Audit"),
        if is_admin {
            "Checking Defender, Firewall, UAC, listening sockets, and Security log counters..."
        } else {
            "Checking Defender, Firewall, UAC, and listening sockets (Admin Security log skipped)..."
        },
        "running",
        None,
    );

    let analysis_scope = match mode {
        AiScanMode::Quick => "slow-pc",
        AiScanMode::Full => "full",
    };
    let sys_clone = Arc::clone(&sys_arc);

    let issue_fut = tokio::task::spawn_blocking(move || run_issue_analysis_sync(analysis_scope, &sys_clone));
    let health_fut = get_health_score();
    let hw_fut = tokio::task::spawn_blocking(crate::commands::hardware_health::collect_hardware_health_sync);
    let minidumps_fut = get_minidumps();
    let reliability_fut = async {
        if mode == AiScanMode::Full {
            let recs = get_reliability_records().await.unwrap_or_default();
            let stab = get_stability_index().await.unwrap_or_default();
            (recs, stab)
        } else {
            (Vec::new(), Vec::new())
        }
    };
    let events_fut = tokio::task::spawn_blocking(move || collect_event_clusters_sync(mode));
    let security_fut = get_security_dashboard();
    let sec_extra_fut = tokio::task::spawn_blocking(move || collect_security_extra_sync(is_admin));
    let sys_stats_fut = tokio::task::spawn_blocking(|| {
        let mut sys = System::new();
        sys.refresh_cpu_usage();
        std::thread::sleep(Duration::from_millis(120));
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        let cpu = sys.global_cpu_usage() as f64;
        let used = sys.used_memory() as f64;
        let total = sys.total_memory() as f64;
        let avail = sys.available_memory() as f64;
        let ram_pct = if total > 0.0 { (used / total) * 100.0 } else { 0.0 };

        let disks = Disks::new_with_refreshed_list();
        let mut min_free_pct = 100.0_f64;
        for d in disks.list() {
            if d.total_space() < 20 * 1_073_741_824 {
                continue;
            }
            let pct = (d.available_space() as f64 / d.total_space() as f64) * 100.0;
            if pct < min_free_pct {
                min_free_pct = pct;
            }
        }
        (
            cpu,
            ram_pct,
            (avail / 1_073_741_824.0 * 100.0).round() / 100.0,
            (total / 1_073_741_824.0 * 100.0).round() / 100.0,
            min_free_pct,
        )
    });

    let (
        issue_res,
        health_res,
        hw_res,
        minidumps_res,
        (rel_records, stab_index),
        events_res,
        security_res,
        sec_extra_res,
        sys_stats_res,
    ) = tokio::join!(
        issue_fut,
        health_fut,
        hw_fut,
        minidumps_fut,
        reliability_fut,
        events_fut,
        security_fut,
        sec_extra_fut,
        sys_stats_fut
    );

    check_cancelled(&cancel)?;

    let issue_report: IssueAnalysisReport = issue_res.map_err(|e| format!("Probe task error: {}", e))?;
    let health: SystemHealthScore = health_res.unwrap_or(SystemHealthScore {
        overall_score: 75,
        overall_status: "good".to_string(),
        categories: Vec::new(),
    });
    let hw = hw_res.ok();
    let minidump_list: Vec<MinidumpInfo> = minidumps_res.unwrap_or_default();
    let raw_events = events_res.unwrap_or_default();
    let security: Option<SecurityDashboardData> = security_res.ok();
    let sec_extra: PsSecurityExtra = sec_extra_res.unwrap_or_default();
    let (cpu_usage_pct, ram_usage_pct, available_ram_gb, total_ram_gb, min_disk_free_pct) =
        sys_stats_res.unwrap_or((0.0, 0.0, 0.0, 0.0, 100.0));

    // Step 1 done
    let disk_health: Vec<DiskHealthSummaryInput> = hw
        .as_ref()
        .map(|h| {
            h.disk_health
                .iter()
                .map(|d| DiskHealthSummaryInput {
                    name: d.name.clone(),
                    media_type: d.media_type.clone(),
                    health_status: d.health_status.clone(),
                    wear_percentage: d.wear_percentage,
                    read_errors: d.read_errors,
                })
                .collect()
        })
        .unwrap_or_default();
    let mut step1_counts = HashMap::new();
    step1_counts.insert("disks".to_string(), disk_health.len());
    emit_step(
        &mut on_progress,
        start_instant,
        (1, "hardware_resources", "Hardware, RAM, GPU & Disk Health"),
        &format!(
            "Checked {} physical disk(s); CPU {:.0}%, RAM {:.0}%.",
            disk_health.len(),
            cpu_usage_pct,
            ram_usage_pct
        ),
        "done",
        Some(step1_counts),
    );

    // Step 2 done
    let mut probes_passed = 0usize;
    let mut probes_warning = 0usize;
    let mut probes_critical = 0usize;
    let mut probe_summaries = Vec::new();
    for p in &issue_report.probes {
        match p.status.as_str() {
            "pass" => probes_passed += 1,
            "warning" => probes_warning += 1,
            "critical" => probes_critical += 1,
            _ => {}
        }
        probe_summaries.push((p.probe_id.clone(), p.status.clone(), p.summary.clone()));
    }
    let mut step2_counts = HashMap::new();
    step2_counts.insert("health_score".to_string(), health.overall_score as usize);
    emit_step(
        &mut on_progress,
        start_instant,
        (2, "health_score", "System Health Score & Power State"),
        &format!(
            "Health Score {}/100 ({}); {} probe(s) passed, {} warning, {} critical.",
            health.overall_score,
            health.overall_status,
            probes_passed,
            probes_warning,
            probes_critical
        ),
        "done",
        Some(step2_counts),
    );

    // Step 3 done: Minidumps + Reliability (Full)
    let parsed_dumps: Vec<MinidumpSummaryInput> = tokio::task::spawn_blocking(move || {
        minidump_list
            .into_iter()
            .take(5)
            .map(|m| {
                let parsed = parse_dump_file_fast(Path::new(&m.full_path));
                MinidumpSummaryInput {
                    filename: m.filename,
                    date_created: m.date_created,
                    bug_check_code: parsed.as_ref().and_then(|p| p.bug_check_code.clone()),
                    faulting_module: parsed.as_ref().and_then(|p| p.faulting_module.clone()),
                }
            })
            .collect()
    })
    .await
    .unwrap_or_default();

    let rel_failures: Vec<&ReliabilityRecord> = rel_records
        .iter()
        .filter(|r| {
            matches!(
                r.record_type.as_str(),
                "ApplicationFailure" | "WindowsFailure" | "MiscellaneousFailure"
            )
        })
        .collect();
    let reliability_samples: Vec<String> = rel_failures
        .iter()
        .take(3)
        .map(|r| format!("{} ({})", r.source_name, r.record_type))
        .collect();
    let stability_index_latest: Option<f64> = stab_index.last().map(|s: &StabilityIndexEntry| s.stability_index);
    let mut step3_counts = HashMap::new();
    step3_counts.insert("minidumps".to_string(), parsed_dumps.len());
    step3_counts.insert("reliability_failures".to_string(), rel_failures.len());
    emit_step(
        &mut on_progress,
        start_instant,
        (3, "crash_reliability", "BSOD Minidumps & Reliability History"),
        &format!(
            "Inspected {} recent minidump(s) and {} reliability failure record(s).",
            parsed_dumps.len(),
            rel_failures.len()
        ),
        "done",
        Some(step3_counts),
    );

    // Step 4 done: Event logs
    let mut step4_counts = HashMap::new();
    step4_counts.insert("raw_events".to_string(), raw_events.len());
    emit_step(
        &mut on_progress,
        start_instant,
        (4, "event_logs", "Deduplicated Event Logs (Noise Filtered)"),
        &format!("Collected {} event entries for clustering.", raw_events.len()),
        "done",
        Some(step4_counts),
    );

    // Step 5 done: Security posture + svchost resolution + anomaly flags
    let (defender_enabled, rtp_enabled, firewall_enabled, uac_enabled, open_ports) =
        if let Some(ref sec) = security {
            let def_en = sec.defender.as_ref().map(|d| d.enabled).unwrap_or(false);
            let rtp = sec
                .defender
                .as_ref()
                .map(|d| d.real_time_protection)
                .unwrap_or(false);
            let fw_en = !sec.firewall_profiles.is_empty()
                && sec.firewall_profiles.iter().all(|p| p.enabled);
            let uac_en = sec.uac.as_ref().map(|u| u.level > 0).unwrap_or(true);
            let ports: Vec<OpenPortSummaryInput> = sec
                .open_ports
                .iter()
                .map(|p| {
                    let proc_display = if p.process_name.eq_ignore_ascii_case("svchost") {
                        if let Some(svc_names) = sec_extra.svchost_map.get(&p.process_id.to_string()) {
                            format!("svchost({})", svc_names)
                        } else {
                            "svchost".to_string()
                        }
                    } else {
                        p.process_name.clone()
                    };
                    OpenPortSummaryInput {
                        port: p.port,
                        protocol: p.protocol.clone(),
                        process_display: proc_display,
                        suspicious: p.suspicious,
                        reason: p.reason.clone(),
                    }
                })
                .collect();
            (def_en, rtp, fw_en, uac_en, ports)
        } else {
            (true, true, true, true, Vec::new())
        };

    let path_anomaly_flag = check_path_anomaly_flag();
    let mut step5_counts = HashMap::new();
    step5_counts.insert("open_ports".to_string(), open_ports.len());
    step5_counts.insert(
        "defender_threats_7d".to_string(),
        sec_extra.defender_threat_events_7d,
    );
    emit_step(
        &mut on_progress,
        start_instant,
        (5, "security_posture", "Defender, Firewall, Ports & Security Audit"),
        if is_admin {
            "Collected Defender, Firewall, UAC, listening sockets, and Security audit counters."
        } else {
            "Collected Defender, Firewall, UAC, and listening sockets (Admin Security log skipped)."
        },
        "done",
        Some(step5_counts),
    );

    // Step 6: PII Redaction & Token-Budgeted Dossier
    emit_step(
        &mut on_progress,
        start_instant,
        (6, "scrubber", "PII Redaction & Token-Budgeted Dossier"),
        "Scrubbing usernames, SIDs, hostnames, and external IPs before AI analysis...",
        "running",
        None,
    );

    let stopped_auto_services = issue_report
        .issues
        .iter()
        .filter(|i| i.id == "stopped_auto_services")
        .map(|i| i.evidence.len())
        .sum();

    let inputs = CollectorInputs {
        is_admin,
        health_score: health.overall_score,
        health_grade: health.overall_status,
        cpu_usage_pct,
        ram_usage_pct,
        available_ram_gb,
        total_ram_gb,
        min_disk_free_pct,
        stopped_auto_services,
        probes_passed,
        probes_warning,
        probes_critical,
        probe_summaries,
        disk_health,
        minidumps: parsed_dumps,
        reliability_failures_count: rel_failures.len(),
        stability_index_latest,
        reliability_samples,
        raw_events,
        benign_noise_pre_filtered: issue_report.benign_noise_filtered,
        defender_enabled,
        rtp_enabled,
        firewall_enabled,
        uac_enabled,
        open_ports,
        security_admin_collected: is_admin,
        security_skipped_reason: if is_admin {
            None
        } else {
            Some("Skipped (requires Admin)".to_string())
        },
        failed_logons_24h: sec_extra.failed_logons_24h,
        account_lockouts_7d: sec_extra.account_lockouts_7d,
        admin_account_changes_7d: sec_extra.admin_account_changes_7d,
        audit_log_cleared_7d: sec_extra.audit_log_cleared_7d,
        defender_threat_events_7d: sec_extra.defender_threat_events_7d,
        path_anomaly_flag,
        encoded_powershell_flag: sec_extra.encoded_powershell_flag,
    };

    let scrubber = Scrubber::from_env();
    let generated_at = chrono::Utc::now().to_rfc3339();
    let dossier = build_dossier_from_inputs(scan_id, mode, &generated_at, &inputs, &scrubber);

    let mut step6_counts = HashMap::new();
    step6_counts.insert("evidence_items".to_string(), dossier.evidence_items.len());
    step6_counts.insert("estimated_tokens".to_string(), dossier.estimated_tokens);
    step6_counts.insert(
        "redactions".to_string(),
        dossier.redaction_report.total_redactions,
    );
    emit_step(
        &mut on_progress,
        start_instant,
        (6, "scrubber", "PII Redaction & Token-Budgeted Dossier"),
        &format!(
            "Built {} evidence items (~{} tokens, {} PII redaction(s)).",
            dossier.evidence_items.len(),
            dossier.estimated_tokens,
            dossier.redaction_report.total_redactions
        ),
        "done",
        Some(step6_counts),
    );

    let legacy_issues = normalize_legacy_issues(issue_report.issues);

    Ok(CollectedDossierBundle {
        dossier,
        legacy_issues,
    })
}
