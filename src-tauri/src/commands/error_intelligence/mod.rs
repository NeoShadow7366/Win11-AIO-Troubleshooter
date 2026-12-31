use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use sysinfo::System;
use tauri::State;

mod kb;
mod probes;

pub use kb::{classify_error_query, lookup_bugcheck_insight};

// ─── Shared Data Contracts (matches `src/types/index.ts` 100%) ───

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SolutionAction {
    RunCliTool {
        tool_id: String,
    },
    FixDumpConfig,
    StartService {
        service_name: String,
    },
    SetPowerBalanced,
    Navigate {
        page: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        tab: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        query: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        severity: Option<String>,
    },
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RecommendedSolution {
    pub id: String,
    pub title: String,
    pub description: String,
    pub risk_level: String, // "safe" | "moderate" | "advanced"
    pub requires_admin: bool,
    pub estimated_time: String,
    pub creates_backup: bool,
    pub action: SolutionAction,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ErrorInsight {
    pub code: String,
    pub name: String,
    pub category: String,
    pub classification: String, // "critical" | "error" | "warning" | "benign_noise" | "info"
    pub confidence: String,     // "High" | "Medium" | "Low"
    pub plain_explanation: String,
    pub likely_causes: Vec<String>,
    pub is_safe_to_ignore: bool,
    pub solutions: Vec<RecommendedSolution>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DiagnosedIssue {
    pub id: String,
    pub severity: String,   // "critical" | "warning" | "info"
    pub confidence: String, // "High" | "Medium" | "Low"
    pub category: String,
    pub title: String,
    pub plain_explanation: String,
    pub evidence: Vec<String>,
    pub matched_error_code: Option<String>,
    pub solutions: Vec<RecommendedSolution>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DiagnosticProbeSummary {
    pub probe_id: String,
    pub label: String,
    pub status: String, // "pass" | "warning" | "critical" | "skipped"
    pub summary: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct IssueAnalysisReport {
    pub scope: String,
    pub scanned_at: String,
    pub health_verdict: String, // "healthy" | "attention_needed" | "critical_issues"
    pub headline: String,
    pub probes: Vec<DiagnosticProbeSummary>,
    pub issues: Vec<DiagnosedIssue>,
    pub benign_noise_filtered: usize,
}

#[tauri::command]
pub async fn lookup_error_code(query: String) -> Result<Option<ErrorInsight>, String> {
    Ok(classify_error_query(&query))
}

fn severity_rank(s: &str) -> u8 {
    match s {
        "critical" => 0,
        "warning" => 1,
        _ => 2,
    }
}

fn confidence_rank(c: &str) -> u8 {
    match c {
        "High" => 0,
        "Medium" => 1,
        _ => 2,
    }
}

/// Pure, deterministic report finalizer sorting issues and computing `health_verdict` + `headline`.
pub fn finalize_issue_report(
    scope: &str,
    probes: Vec<DiagnosticProbeSummary>,
    mut issues: Vec<DiagnosedIssue>,
    benign_noise_filtered: usize,
) -> IssueAnalysisReport {
    issues.sort_by(|a, b| {
        severity_rank(&a.severity)
            .cmp(&severity_rank(&b.severity))
            .then_with(|| confidence_rank(&a.confidence).cmp(&confidence_rank(&b.confidence)))
    });

    let crit_count = issues.iter().filter(|i| i.severity == "critical").count();
    let warn_count = issues.iter().filter(|i| i.severity == "warning").count();

    let (health_verdict, headline) = if crit_count > 0 {
        let msg = if warn_count > 0 {
            format!(
                "Detected {} critical issue{} and {} warning{} requiring attention.",
                crit_count,
                if crit_count == 1 { "" } else { "s" },
                warn_count,
                if warn_count == 1 { "" } else { "s" }
            )
        } else {
            format!(
                "Detected {} critical issue{} requiring immediate attention.",
                crit_count,
                if crit_count == 1 { "" } else { "s" }
            )
        };
        ("critical_issues".to_string(), msg)
    } else if warn_count > 0 {
        (
            "attention_needed".to_string(),
            format!(
                "No critical failures found, but {} warning{} should be reviewed.",
                warn_count,
                if warn_count == 1 { "" } else { "s" }
            ),
        )
    } else {
        let suffix = if benign_noise_filtered > 0 {
            format!(
                " ({} harmless Windows noise event{} automatically filtered out.)",
                benign_noise_filtered,
                if benign_noise_filtered == 1 { "" } else { "s" }
            )
        } else {
            String::new()
        };
        (
            "healthy".to_string(),
            format!(
                "All diagnostic probes passed — no actionable issues found.{}",
                suffix
            ),
        )
    };

    IssueAnalysisReport {
        scope: scope.to_string(),
        scanned_at: chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        health_verdict,
        headline,
        probes,
        issues,
        benign_noise_filtered,
    }
}

fn skipped_probe(probe_id: &str, label: &str) -> (DiagnosticProbeSummary, Vec<DiagnosedIssue>, usize) {
    (
        DiagnosticProbeSummary {
            probe_id: probe_id.to_string(),
            label: label.to_string(),
            status: "skipped".to_string(),
            summary: "Skipped for selected diagnostic scope".to_string(),
        },
        Vec::new(),
        0,
    )
}

#[tauri::command]
pub async fn run_issue_analysis(
    scope: String,
    system: State<'_, Arc<Mutex<System>>>,
) -> Result<IssueAnalysisReport, String> {
    let sys_arc = Arc::clone(&system);
    let normalized_scope = if scope.trim().is_empty() {
        "full".to_string()
    } else {
        scope.trim().to_ascii_lowercase()
    };

    tokio::task::spawn_blocking(move || {
        // Pre-read CrashControl via winreg (<0.1ms) so probes 2 and 3 can execute concurrently.
        let dump_enabled_val = probes::read_crash_control_fast().0;
        let scope_ref = normalized_scope.as_str();

        let results = std::thread::scope(|s| {
            let h1 = s.spawn(|| {
                if probes::scope_enables_probe(scope_ref, "resources_power") {
                    let mut local_issues = Vec::new();
                    let summary = probes::run_resource_power_probe(&sys_arc, &mut local_issues);
                    (summary, local_issues, 0usize)
                } else {
                    skipped_probe("resources_power", "Resource & Power")
                }
            });

            let h2 = s.spawn(|| {
                if probes::scope_enables_probe(scope_ref, "crash_dumps") {
                    let mut local_issues = Vec::new();
                    let (summary, _) = probes::run_crash_dump_probe(scope_ref, &mut local_issues);
                    (summary, local_issues, 0usize)
                } else {
                    skipped_probe("crash_dumps", "Crash & Minidump Forensics")
                }
            });

            let h3 = s.spawn(|| {
                if probes::scope_enables_probe(scope_ref, "event_intelligence") {
                    let mut local_issues = Vec::new();
                    let (summary, filtered) =
                        probes::run_event_intelligence_probe(dump_enabled_val, &mut local_issues);
                    (summary, local_issues, filtered)
                } else {
                    skipped_probe("event_intelligence", "Event Log Intelligence")
                }
            });

            let h4 = s.spawn(|| {
                if probes::scope_enables_probe(scope_ref, "drivers_services") {
                    let mut local_issues = Vec::new();
                    let summary = probes::run_drivers_services_probe(&mut local_issues);
                    (summary, local_issues, 0usize)
                } else {
                    skipped_probe("drivers_services", "Drivers & Critical Services")
                }
            });

            let h5 = s.spawn(|| {
                if probes::scope_enables_probe(scope_ref, "hardware_thermals") {
                    let mut local_issues = Vec::new();
                    let summary = probes::run_hardware_thermal_probe(&mut local_issues);
                    (summary, local_issues, 0usize)
                } else {
                    skipped_probe("hardware_thermals", "Hardware, S.M.A.R.T. & Thermals")
                }
            });

            let h6 = s.spawn(|| {
                if probes::scope_enables_probe(scope_ref, "network_dns") {
                    let mut local_issues = Vec::new();
                    let summary = probes::run_network_dns_probe(&mut local_issues);
                    (summary, local_issues, 0usize)
                } else {
                    skipped_probe("network_dns", "Network & DNS Connectivity")
                }
            });

            [
                h1.join().unwrap_or_else(|_| skipped_probe("resources_power", "Resource & Power")),
                h2.join().unwrap_or_else(|_| skipped_probe("crash_dumps", "Crash & Minidump Forensics")),
                h3.join().unwrap_or_else(|_| skipped_probe("event_intelligence", "Event Log Intelligence")),
                h4.join().unwrap_or_else(|_| skipped_probe("drivers_services", "Drivers & Critical Services")),
                h5.join().unwrap_or_else(|_| skipped_probe("hardware_thermals", "Hardware, S.M.A.R.T. & Thermals")),
                h6.join().unwrap_or_else(|_| skipped_probe("network_dns", "Network & DNS Connectivity")),
            ]
        });

        let mut summaries = Vec::with_capacity(6);
        let mut issues = Vec::new();
        let mut benign_noise_filtered = 0usize;

        for (summary, mut probe_issues, filtered) in results {
            summaries.push(summary);
            issues.append(&mut probe_issues);
            benign_noise_filtered += filtered;
        }

        Ok(finalize_issue_report(
            &normalized_scope,
            summaries,
            issues,
            benign_noise_filtered,
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::kb::BUGCHECK_DB;
    use super::probes::is_benign_event_noise;
    use super::*;

    #[test]
    fn test_bugcheck_lookup_and_whea_param1_decoding() {
        assert!(BUGCHECK_DB.len() >= 30, "Must support 30+ BugCheck codes");

        let tdr = lookup_bugcheck_insight("0x116", &[], Some("nvlddmkm.sys"))
            .expect("0x116 must resolve");
        assert_eq!(tdr.name, "VIDEO_TDR_FAILURE");
        assert_eq!(tdr.classification, "critical");
        assert!(tdr.plain_explanation.contains("nvlddmkm.sys"));

        let whea_nvme =
            lookup_bugcheck_insight("0x00000124", &["0x0000000000000010".to_string()], None)
                .expect("0x124 must resolve");
        assert_eq!(whea_nvme.name, "WHEA_UNCORRECTABLE_ERROR");
        assert!(whea_nvme.plain_explanation.contains("NVMe"));
    }

    #[test]
    fn test_hresult_and_ntstatus_lookup() {
        let wu = classify_error_query("0x800f081f").expect("CBS_E_SOURCE_MISSING");
        assert_eq!(wu.name, "CBS_E_SOURCE_MISSING");
        assert!(!wu.is_safe_to_ignore);

        let av = classify_error_query("0xc0000005").expect("STATUS_ACCESS_VIOLATION");
        assert_eq!(av.name, "STATUS_ACCESS_VIOLATION");
    }

    #[test]
    fn test_event_10016_benign_noise_classification() {
        let dcom = classify_error_query("Event 10016").expect("Event 10016 must resolve");
        assert_eq!(dcom.classification, "benign_noise");
        assert!(dcom.is_safe_to_ignore);

        let dcom_bare = classify_error_query("10016").expect("Bare 10016 must resolve");
        assert_eq!(dcom_bare.classification, "benign_noise");
        assert!(dcom_bare.is_safe_to_ignore);

        let etw = classify_error_query("Event 2").expect("Event 2 must resolve");
        assert_eq!(etw.classification, "benign_noise");
        assert!(etw.is_safe_to_ignore);

        let kp = classify_error_query("Kernel-Power 41").expect("Kernel-Power 41 must resolve");
        assert_eq!(kp.classification, "critical");
        assert!(!kp.is_safe_to_ignore);

        assert!(is_benign_event_noise("Microsoft-Windows-DistributedCOM", 10016));
        assert!(is_benign_event_noise("Microsoft-Windows-Kernel-EventTracing", 2));
        assert!(is_benign_event_noise("Microsoft-Windows-Security-SPP", 16384));
    }

    #[test]
    fn test_device_manager_code_43_and_sys_driver_lookup() {
        let c43 = classify_error_query("Code 43").expect("Code 43 must resolve");
        assert_eq!(c43.code, "Code 43");
        assert_eq!(c43.name, "CM_PROB_FAILED_POST_START");

        let ntos = classify_error_query("ntoskrnl.exe").expect("ntoskrnl.exe must resolve");
        assert!(ntos.plain_explanation.contains("almost NEVER"));

        let vgk = classify_error_query("vgk.sys").expect("vgk.sys must resolve");
        assert!(vgk.name.contains("Vanguard"));
    }

    #[test]
    fn test_solution_action_serde_tag_and_verdict_calculation() {
        let nav = SolutionAction::Navigate {
            page: "bsod".to_string(),
            tab: None,
            query: Some("0x116".to_string()),
            severity: None,
        };
        let json = serde_json::to_value(&nav).expect("serialize SolutionAction");
        assert_eq!(json["kind"], "navigate");
        assert_eq!(json["page"], "bsod");
        assert_eq!(json["query"], "0x116");
        assert!(json.get("tab").is_none());

        let healthy = finalize_issue_report("full", vec![], vec![], 12);
        assert_eq!(healthy.health_verdict, "healthy");
        assert_eq!(healthy.benign_noise_filtered, 12);

        let warn_issue = DiagnosedIssue {
            id: "w1".into(),
            severity: "warning".into(),
            confidence: "Medium".into(),
            category: "Test".into(),
            title: "Warning".into(),
            plain_explanation: "Warn".into(),
            evidence: vec![],
            matched_error_code: None,
            solutions: vec![],
        };
        let crit_issue = DiagnosedIssue {
            id: "c1".into(),
            severity: "critical".into(),
            confidence: "High".into(),
            category: "Test".into(),
            title: "Critical".into(),
            plain_explanation: "Crit".into(),
            evidence: vec![],
            matched_error_code: None,
            solutions: vec![],
        };

        let attn = finalize_issue_report("full", vec![], vec![warn_issue.clone()], 0);
        assert_eq!(attn.health_verdict, "attention_needed");

        let crit = finalize_issue_report("full", vec![], vec![warn_issue, crit_issue], 3);
        assert_eq!(crit.health_verdict, "critical_issues");
        assert_eq!(crit.issues[0].severity, "critical", "Critical issues must sort first");
    }
}
