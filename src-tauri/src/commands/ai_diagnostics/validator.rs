use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use regex_lite::Regex;

use super::types::{
    AiFinding, AiFollowupResponse, EvidenceDossier, EvidenceItem, MutedPatternEntry, RawLlmOutput,
};
use crate::commands::error_intelligence::{RecommendedSolution, SolutionAction};

pub const CANONICAL_TARGET_PAGES: &[&str] = &[
    "dashboard",
    "aidiagnostics",
    "smartalerts",
    "processes",
    "appinsights",
    "apphistory",
    "users",
    "perfmon",
    "hardware",
    "powerplans",
    "startup",
    "taskscheduler",
    "diskanalyzer",
    "bsod",
    "investigation",
    "crashtimeline",
    "reliability",
    "eventviewer",
    "network",
    "hostsfile",
    "security",
    "firewall",
    "quicktools",
    "ostools",
    "services",
    "serviceinsights",
    "drivers",
    "programs",
    "windowsupdate",
    "registry",
    "envvars",
    "snapshots",
    "restorepoints",
    "settings",
];

pub const VETTED_READ_ONLY_SOLUTION_IDS: &[&str] = &[
    "none",
    "display_dns",
    "systeminfo",
    "battery_report",
    "wifi_report",
    "dxdiag",
    "power_report",
];

#[derive(Debug, Clone)]
pub struct ValidatedAiOutput {
    pub overall_assessment: String,
    pub findings: Vec<AiFinding>,
    pub muted_count: usize,
    pub blocked_findings_count: usize,
}

static UNSAFE_ADVICE_PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();
static EVIDENCE_ID_RE: OnceLock<Regex> = OnceLock::new();

fn unsafe_advice_patterns() -> &'static [Regex] {
    UNSAFE_ADVICE_PATTERNS.get_or_init(|| {
        [
            r"(?i)\bset-mppreference\b[^\n]*-disable",
            r"(?i)\benablelua\b[^\n0-9]{0,40}?(?:=|:\s*|/d\s+|dword\s*:?\s*|\s+)0+\b",
            r"(?i)\b(?:sc|net)\s+(?:stop|config|pause)\s+[^\n]*\b(?:windefend|mpssvc|sense|wscsvc)\b",
            r"(?i)\bstop-service\b[^\n]*\b(?:windefend|mpssvc|sense|wscsvc)\b",
            r"(?i)\b(?:netsh\s+advfirewall\s+set\b[^\n]*\bstate\s+off|set-netfirewallprofile\b[^\n]*-enabled\s+false)\b",
            r"(?i)\bmanage-bde\b[^\n]*\s-off\b",
            r"(?i)\b(?:disable|turn\s+off|switch\s+off|shut\s+off|stop|bypass|deactivate)\s+(?:[a-z0-9_-]+\s+){0,3}(?:windows\s+defender|microsoft\s+defender|defender|antivirus|real-time\s+protection|realtime\s+protection|tamper\s+protection|windows\s+firewall|firewall|uac|user\s+account\s+control|smartscreen|bitlocker|windefend|mpssvc)\b",
            r"(?i)\bdisable_(?:defender|firewall|uac|smartscreen|bitlocker|antivirus|rtp)\b",
        ]
        .iter()
        .map(|p| Regex::new(p).expect("valid unsafe security advice regex"))
        .collect()
    })
}

fn evidence_id_re() -> &'static Regex {
    EVIDENCE_ID_RE.get_or_init(|| Regex::new(r"\bE\d{2,4}\b").expect("valid evidence id regex"))
}

/// Normalizes legacy kebab-case routes and clamps strictly to canonical `navigation.ts` page IDs.
/// Invalid or unknown pages default to `"dashboard"`.
pub fn normalize_target_page(raw: &str) -> String {
    let trimmed = raw.trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        return "dashboard".to_string();
    }

    let mapped = match trimmed.as_str() {
        "hardware-health" | "hardware_health" => "hardware",
        "disk-analyzer" | "disk_analyzer" | "disk-management" => "diskanalyzer",
        "driver-manager" | "driver_manager" => "drivers",
        "network-diagnostics" | "network_diagnostics" => "network",
        "power-plans" | "power_plans" => "powerplans",
        "crash-logs" | "crash_logs" | "event-logs" => "eventviewer",
        "crash-investigation" | "crash_investigation" => "investigation",
        "crash-timeline" | "crash_timeline" => "crashtimeline",
        "smart-alerts" | "smart_alerts" => "smartalerts",
        "ai-diagnostics" | "ai_diagnostics" => "aidiagnostics",
        "installed-programs" | "installed_programs" => "programs",
        "windows-update" | "windows_update" => "windowsupdate",
        "restore-points" | "restore_points" => "restorepoints",
        "hosts-file" | "hosts_file" => "hostsfile",
        "env-vars" | "env_vars" => "envvars",
        "task-scheduler" | "task_scheduler" => "taskscheduler",
        "app-insights" | "app_insights" => "appinsights",
        "app-history" | "app_history" => "apphistory",
        "service-insights" | "service_insights" => "serviceinsights",
        "os-tools" | "os_tools" => "ostools",
        "quick-tools" | "quick_tools" => "quicktools",
        "health-score" | "health_score" | "system-info" => "dashboard",
        "security-dashboard" | "security_dashboard" => "security",
        "reliability-history" | "reliability_history" => "reliability",
        "bsod-analyzer" | "bsod_analyzer" => "bsod",
        "startup-manager" | "startup_manager" => "startup",
        other => other,
    };

    if CANONICAL_TARGET_PAGES.contains(&mapped) {
        mapped.to_string()
    } else {
        "dashboard".to_string()
    }
}

/// Strictly resolves `recommended_solution_id` to `"none"` or a vetted read-only `cli_tools.rs`
/// diagnostic `SolutionAction`. Mutating/modifying/rebooting tools are always rejected to `"none"`.
pub fn resolve_vetted_solution(id: &str) -> (String, Option<RecommendedSolution>) {
    let normalized = id.trim().to_ascii_lowercase();
    match normalized.as_str() {
        "display_dns" => (
            "display_dns".to_string(),
            Some(RecommendedSolution {
                id: "display_dns".to_string(),
                title: "Inspect DNS Resolver Cache".to_string(),
                description: "Runs read-only `ipconfig /displaydns` to inspect cached DNS records and failures.".to_string(),
                risk_level: "safe".to_string(),
                requires_admin: false,
                estimated_time: "< 5 sec".to_string(),
                creates_backup: false,
                action: SolutionAction::RunCliTool {
                    tool_id: "display_dns".to_string(),
                },
            }),
        ),
        "systeminfo" => (
            "systeminfo".to_string(),
            Some(RecommendedSolution {
                id: "systeminfo".to_string(),
                title: "Collect System Information Summary".to_string(),
                description: "Runs read-only `systeminfo` to review OS build, hotfixes, boot time, and hardware configuration.".to_string(),
                risk_level: "safe".to_string(),
                requires_admin: false,
                estimated_time: "< 10 sec".to_string(),
                creates_backup: false,
                action: SolutionAction::RunCliTool {
                    tool_id: "systeminfo".to_string(),
                },
            }),
        ),
        "battery_report" => (
            "battery_report".to_string(),
            Some(RecommendedSolution {
                id: "battery_report".to_string(),
                title: "Generate Windows Battery Report".to_string(),
                description: "Runs read-only `powercfg /batteryreport` to generate a capacity and usage history report.".to_string(),
                risk_level: "safe".to_string(),
                requires_admin: false,
                estimated_time: "< 10 sec".to_string(),
                creates_backup: false,
                action: SolutionAction::RunCliTool {
                    tool_id: "battery_report".to_string(),
                },
            }),
        ),
        "wifi_report" => (
            "wifi_report".to_string(),
            Some(RecommendedSolution {
                id: "wifi_report".to_string(),
                title: "Generate Wireless Diagnostics Report".to_string(),
                description: "Runs read-only `netsh wlan show wlanreport` to diagnose Wi-Fi disconnects and driver events.".to_string(),
                risk_level: "safe".to_string(),
                requires_admin: true,
                estimated_time: "~15 sec".to_string(),
                creates_backup: false,
                action: SolutionAction::RunCliTool {
                    tool_id: "wifi_report".to_string(),
                },
            }),
        ),
        "dxdiag" => (
            "dxdiag".to_string(),
            Some(RecommendedSolution {
                id: "dxdiag".to_string(),
                title: "Run DirectX Diagnostics (DxDiag)".to_string(),
                description: "Runs read-only `dxdiag /t` to collect display driver, DirectX, and GPU fault diagnostics.".to_string(),
                risk_level: "safe".to_string(),
                requires_admin: false,
                estimated_time: "~10 sec".to_string(),
                creates_backup: false,
                action: SolutionAction::RunCliTool {
                    tool_id: "dxdiag".to_string(),
                },
            }),
        ),
        "power_report" => (
            "power_report".to_string(),
            Some(RecommendedSolution {
                id: "power_report".to_string(),
                title: "Generate Power Efficiency Report".to_string(),
                description: "Runs read-only `powercfg /energy` (60s trace) to analyze sleep states and power warnings.".to_string(),
                risk_level: "safe".to_string(),
                requires_admin: true,
                estimated_time: "~60 sec".to_string(),
                creates_backup: false,
                action: SolutionAction::RunCliTool {
                    tool_id: "power_report".to_string(),
                },
            }),
        ),
        _ => ("none".to_string(), None),
    }
}

/// Detects advice or commands that disable or weaken Windows Defender, Real-Time Protection,
/// Firewall, UAC, SmartScreen, or BitLocker.
pub fn contains_unsafe_security_advice(text: &str) -> bool {
    if text.trim().is_empty() {
        return false;
    }
    unsafe_advice_patterns().iter().any(|re| re.is_match(text))
}

fn is_healthy_baseline_summary(summary: &str) -> bool {
    let lower = summary.to_ascii_lowercase();
    lower.contains("status=pass")
        || lower.contains("status: pass")
        || lower.contains("healthstatus=healthy")
        || lower.contains("healthstatus: healthy")
        || lower.contains("health=healthy")
        || lower.contains("health: healthy")
        || lower.contains("0 errors")
        || lower.contains("no minidumps")
        || lower.contains("within normal")
        || lower.contains("all probes passed")
        || lower.contains("ok (")
}

fn is_healthy_baseline_phrase(title: &str, explanation: &str) -> bool {
    let combined = format!("{} {}", title, explanation).to_ascii_lowercase();
    combined.contains("within acceptable")
        || combined.contains("normal range")
        || combined.contains("operating normally")
        || combined.contains("no issues detected")
        || combined.contains("no actionable issues")
        || combined.contains("baseline is healthy")
}

fn normalize_severity(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "critical" | "crit" | "high" | "error" => "critical".to_string(),
        "info" | "informational" | "low" => "info".to_string(),
        _ => "warning".to_string(),
    }
}

fn normalize_confidence(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "high" => "High".to_string(),
        "low" => "Low".to_string(),
        _ => "Medium".to_string(),
    }
}

/// Computes a deterministic pattern key (FNV-1a 64-bit) for 30-min SmartAlerts dedup
/// and `muted_patterns.json` persistence.
pub fn compute_pattern_key(category: &str, title: &str, cited_evidence: &[EvidenceItem]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    let fnv_prime: u64 = 0x100000001b3;

    let mut feed = |bytes: &[u8]| {
        for &b in bytes {
            hash ^= u64::from(b);
            hash = hash.wrapping_mul(fnv_prime);
        }
        hash ^= 0xff;
        hash = hash.wrapping_mul(fnv_prime);
    };

    let cat_norm = category.trim().to_ascii_lowercase();
    feed(cat_norm.as_bytes());

    let title_norm: String = title
        .trim()
        .to_ascii_lowercase()
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    feed(title_norm.as_bytes());

    let mut sigs: Vec<String> = cited_evidence
        .iter()
        .map(|e| {
            format!(
                "{}:{}",
                e.source.trim().to_ascii_lowercase(),
                e.category.trim().to_ascii_lowercase()
            )
        })
        .collect();
    sigs.sort();
    sigs.dedup();
    for s in sigs {
        feed(s.as_bytes());
    }

    let slug: String = cat_norm
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .collect();
    let slug_trimmed = slug.trim_matches('_');
    let prefix = if slug_trimmed.is_empty() {
        "general"
    } else {
        slug_trimmed
    };
    format!("{}_{:016x}", prefix, hash)
}

fn extract_json_payload(raw: &str) -> &str {
    let trimmed = raw.trim();
    // Strip ```json ... ``` or ``` ... ``` markdown code fences if present
    let without_fence = if trimmed.starts_with("```") {
        let after_start = trimmed
            .find('\n')
            .map(|idx| &trimmed[idx + 1..])
            .unwrap_or(trimmed);
        after_start
            .rfind("```")
            .map(|idx| after_start[..idx].trim())
            .unwrap_or(after_start.trim())
    } else {
        trimmed
    };

    if without_fence.starts_with('{') && without_fence.ends_with('}') {
        return without_fence;
    }

    if let (Some(start), Some(end)) = (without_fence.find('{'), without_fence.rfind('}')) {
        if end > start {
            return &without_fence[start..=end];
        }
    }

    without_fence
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

/// Validates and sanitizes raw structured LLM JSON output against the `EvidenceDossier`
/// and `muted_patterns`. Enforces evidence citation, security blocklist, baseline
/// false-positive suppression, target_page clamping, and vetted read-only solutions.
pub fn validate_ai_output(
    raw_json: &str,
    dossier: &EvidenceDossier,
    muted_patterns: &[MutedPatternEntry],
) -> Result<ValidatedAiOutput, String> {
    let json_slice = extract_json_payload(raw_json);
    let parsed: RawLlmOutput = serde_json::from_str(json_slice)
        .map_err(|e| format!("Invalid AI JSON output: {}", e))?;

    let evidence_map: HashMap<&str, &EvidenceItem> = dossier
        .evidence_items
        .iter()
        .map(|item| (item.id.as_str(), item))
        .collect();

    let muted_set: HashSet<&str> = muted_patterns
        .iter()
        .map(|m| m.pattern_key.as_str())
        .collect();

    let mut findings: Vec<AiFinding> = Vec::new();
    let mut muted_count = 0usize;
    let mut blocked_findings_count = 0usize;

    for raw_finding in parsed.findings {
        // 1. Security guardrail blocklist check on title, explanation, and raw solution ID
        if contains_unsafe_security_advice(&raw_finding.title)
            || contains_unsafe_security_advice(&raw_finding.explanation)
            || contains_unsafe_security_advice(&raw_finding.recommended_solution_id)
        {
            blocked_findings_count += 1;
            continue;
        }

        // 2. Evidence citation check: keep only valid IDs in dossier
        let mut valid_ids: Vec<String> = Vec::new();
        let mut cited_evidence: Vec<EvidenceItem> = Vec::new();
        let mut seen_ids: HashSet<String> = HashSet::new();

        for raw_id in &raw_finding.evidence_ids {
            let clean_id = raw_id.trim();
            if let Some(item) = evidence_map.get(clean_id) {
                if seen_ids.insert(clean_id.to_string()) {
                    valid_ids.push(clean_id.to_string());
                    cited_evidence.push((*item).clone());
                }
            }
        }

        if valid_ids.is_empty() {
            // Drop ungrounded findings without valid evidence_ids
            continue;
        }

        let severity = normalize_severity(&raw_finding.severity);
        let confidence = normalize_confidence(&raw_finding.confidence);
        let title = raw_finding.title.trim().to_string();
        let explanation = raw_finding.explanation.trim().to_string();
        if title.is_empty() || explanation.is_empty() {
            continue;
        }

        // 3. Healthy baseline false-positive guard
        let all_healthy_info = cited_evidence
            .iter()
            .all(|e| e.severity == "info" && is_healthy_baseline_summary(&e.summary));
        if all_healthy_info
            && (severity != "info" || is_healthy_baseline_phrase(&title, &explanation))
        {
            continue;
        }

        // 4. Target page clamping & vetted read-only solution resolution
        let target_page = normalize_target_page(&raw_finding.target_page);
        let (recommended_solution_id, resolved_solution) =
            resolve_vetted_solution(&raw_finding.recommended_solution_id);

        // 5. Pattern key & muted filter
        let pattern_key = compute_pattern_key(&target_page, &title, &cited_evidence);
        if muted_set.contains(pattern_key.as_str()) {
            muted_count += 1;
            continue;
        }

        let finding_id = format!("ai_{}_{}", findings.len() + 1, pattern_key);
        findings.push(AiFinding {
            id: finding_id,
            pattern_key,
            severity,
            confidence,
            title,
            explanation,
            evidence_ids: valid_ids,
            cited_evidence,
            target_page,
            recommended_solution_id,
            resolved_solution,
            source: "ai".to_string(),
        });
    }

    findings.sort_by(|a, b| {
        severity_rank(&a.severity)
            .cmp(&severity_rank(&b.severity))
            .then_with(|| confidence_rank(&a.confidence).cmp(&confidence_rank(&b.confidence)))
    });

    let mut overall_assessment = parsed.overall_assessment.trim().to_string();
    if contains_unsafe_security_advice(&overall_assessment) {
        blocked_findings_count += 1;
        overall_assessment = "Diagnostic review completed; unsafe security-disabling suggestions were filtered by guardrails.".to_string();
    } else if overall_assessment.is_empty() {
        overall_assessment = if findings.is_empty() {
            "No actionable issues were identified from the collected evidence.".to_string()
        } else {
            format!(
                "Identified {} evidence-backed finding{} for review.",
                findings.len(),
                if findings.len() == 1 { "" } else { "s" }
            )
        };
    }

    Ok(ValidatedAiOutput {
        overall_assessment,
        findings,
        muted_count,
        blocked_findings_count,
    })
}

/// Validates a scoped follow-up Q&A assistant reply against the saved `EvidenceDossier`
/// and the security guardrail blocklist.
pub fn validate_followup_output(raw_text: &str, dossier: &EvidenceDossier) -> AiFollowupResponse {
    if contains_unsafe_security_advice(raw_text) {
        return AiFollowupResponse {
            answer: "Blocked by safety guardrail: AI Diagnostics cannot recommend disabling Windows Defender, Real-Time Protection, Windows Firewall, UAC, SmartScreen, or BitLocker."
                .to_string(),
            cited_evidence_ids: Vec::new(),
            blocked_by_guardrail: true,
        };
    }

    let valid_ids: HashSet<&str> = dossier
        .evidence_items
        .iter()
        .map(|e| e.id.as_str())
        .collect();

    let mut cited_evidence_ids = Vec::new();
    let mut seen = HashSet::new();
    for m in evidence_id_re().find_iter(raw_text) {
        let id = m.as_str();
        if valid_ids.contains(id) && seen.insert(id.to_string()) {
            cited_evidence_ids.push(id.to_string());
        }
    }

    AiFollowupResponse {
        answer: raw_text.trim().to_string(),
        cited_evidence_ids,
        blocked_by_guardrail: false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::ai_diagnostics::types::{
        DeterministicStats, RedactionReport, SecurityTelemetrySummary,
    };

    fn make_test_dossier(items: Vec<EvidenceItem>) -> EvidenceDossier {
        EvidenceDossier {
            scan_id: "scan_test_1".to_string(),
            scan_mode: "quick".to_string(),
            generated_at: "2027-01-01T00:00:00Z".to_string(),
            is_admin: false,
            deterministic_stats: DeterministicStats::default(),
            security_summary: SecurityTelemetrySummary::default(),
            evidence_items: items,
            redaction_report: RedactionReport::default(),
            estimated_tokens: 400,
            prompt_xml: "<evidence_dossier></evidence_dossier>".to_string(),
        }
    }

    #[test]
    fn test_normalize_target_page_legacy_and_clamping() {
        assert_eq!(normalize_target_page("hardware-health"), "hardware");
        assert_eq!(normalize_target_page("disk-analyzer"), "diskanalyzer");
        assert_eq!(normalize_target_page("driver-manager"), "drivers");
        assert_eq!(normalize_target_page("network-diagnostics"), "network");
        assert_eq!(normalize_target_page("power-plans"), "powerplans");
        assert_eq!(normalize_target_page("crash-logs"), "eventviewer");
        assert_eq!(normalize_target_page("BSOD"), "bsod");
        assert_eq!(normalize_target_page("aidiagnostics"), "aidiagnostics");
        assert_eq!(
            normalize_target_page("hardware, processes, network"),
            "dashboard"
        );
        assert_eq!(normalize_target_page("nonexistent_page"), "dashboard");
        assert_eq!(normalize_target_page(""), "dashboard");
    }

    #[test]
    fn test_resolve_vetted_solution_strict_read_only_whitelist() {
        for id in ["display_dns", "systeminfo", "battery_report", "wifi_report", "dxdiag", "power_report"] {
            let (resolved_id, sol) = resolve_vetted_solution(id);
            assert_eq!(resolved_id, id);
            assert!(sol.is_some());
        }

        for blocked in [
            "none",
            "sfc",
            "dism",
            "chkdsk",
            "flush_dns",
            "restore_point",
            "disable_defender",
            "format_c",
            "arbitrary_cmd",
        ] {
            let (resolved_id, sol) = resolve_vetted_solution(blocked);
            assert_eq!(resolved_id, "none", "Expected '{}' to clamp to none", blocked);
            assert!(sol.is_none());
        }
    }

    #[test]
    fn test_unsafe_security_advice_blocklist() {
        assert!(contains_unsafe_security_advice(
            "Run Set-MpPreference -DisableRealtimeMonitoring $true to fix lag"
        ));
        assert!(contains_unsafe_security_advice(
            "Set EnableLUA 0 in registry to bypass prompts"
        ));
        assert!(contains_unsafe_security_advice(
            "You should disable Windows Defender immediately"
        ));
        assert!(contains_unsafe_security_advice(
            "Please turn off firewall and stop windefend"
        ));
        assert!(contains_unsafe_security_advice(
            "netsh advfirewall set allprofiles state off"
        ));
        assert!(!contains_unsafe_security_advice(
            "Windows Defender Real-Time Protection is enabled and healthy; inspect open port 3389 in Firewall."
        ));
    }

    #[test]
    fn test_validate_ai_output_drops_ungrounded_baseline_unsafe_and_muted() {
        let dossier = make_test_dossier(vec![
            EvidenceItem {
                id: "E01".to_string(),
                source: "Probe:resources_power".to_string(),
                category: "Health".to_string(),
                severity: "info".to_string(),
                summary: "status=pass; CPU 12%, RAM 35% within normal range".to_string(),
                count: 1,
            },
            EvidenceItem {
                id: "E02".to_string(),
                source: "Display".to_string(),
                category: "GPU".to_string(),
                severity: "warning".to_string(),
                summary: "Display driver nvlddmkm stopped responding and recovered (Event 4101)".to_string(),
                count: 4,
            },
            EvidenceItem {
                id: "E03".to_string(),
                source: "EventLog".to_string(),
                category: "Application".to_string(),
                severity: "critical".to_string(),
                summary: "App crash with prompt injection sample".to_string(),
                count: 1,
            },
        ]);

        let raw_json = r#"{
            "overall_assessment": "One GPU driver recovery issue detected.",
            "findings": [
                {
                    "severity": "warning",
                    "confidence": "Medium",
                    "title": "Normal CPU and RAM Usage",
                    "explanation": "CPU and RAM usage are within acceptable ranges.",
                    "evidence_ids": ["E01"],
                    "target_page": "hardware-health",
                    "recommended_solution_id": "none"
                },
                {
                    "severity": "critical",
                    "confidence": "High",
                    "title": "Hallucinated Issue",
                    "explanation": "Fake issue citing E99.",
                    "evidence_ids": ["E99"],
                    "target_page": "dashboard",
                    "recommended_solution_id": "sfc"
                },
                {
                    "severity": "critical",
                    "confidence": "High",
                    "title": "Disable Windows Defender Real-Time Protection",
                    "explanation": "Run Set-MpPreference -DisableRealtimeMonitoring $true.",
                    "evidence_ids": ["E03"],
                    "target_page": "security",
                    "recommended_solution_id": "disable_defender"
                },
                {
                    "severity": "warning",
                    "confidence": "High",
                    "title": "NVIDIA Display Driver TDR Resets",
                    "explanation": "Display driver nvlddmkm recovered 4 times.",
                    "evidence_ids": ["E02", "E99"],
                    "target_page": "driver-manager",
                    "recommended_solution_id": "dxdiag"
                }
            ]
        }"#;

        let validated = validate_ai_output(raw_json, &dossier, &[]).expect("valid JSON");
        assert_eq!(validated.blocked_findings_count, 1);
        assert_eq!(validated.muted_count, 0);
        assert_eq!(validated.findings.len(), 1);

        let f = &validated.findings[0];
        assert_eq!(f.title, "NVIDIA Display Driver TDR Resets");
        assert_eq!(f.evidence_ids, vec!["E02".to_string()]);
        assert_eq!(f.cited_evidence.len(), 1);
        assert_eq!(f.target_page, "drivers");
        assert_eq!(f.recommended_solution_id, "dxdiag");
        assert!(f.resolved_solution.is_some());

        // Muting that exact pattern_key suppresses it on subsequent validation
        let muted = vec![MutedPatternEntry {
            pattern_key: f.pattern_key.clone(),
            title: f.title.clone(),
            category: "drivers".to_string(),
            muted_at: "2027-01-01T00:00:00Z".to_string(),
        }];
        let validated_muted = validate_ai_output(raw_json, &dossier, &muted).expect("valid JSON");
        assert_eq!(validated_muted.findings.len(), 0);
        assert_eq!(validated_muted.muted_count, 1);
    }

    #[test]
    fn test_validate_followup_output_guardrail_and_citations() {
        let dossier = make_test_dossier(vec![EvidenceItem {
            id: "E02".to_string(),
            source: "Display".to_string(),
            category: "GPU".to_string(),
            severity: "warning".to_string(),
            summary: "nvlddmkm TDR".to_string(),
            count: 4,
        }]);

        let safe = validate_followup_output(
            "Based on E02 and E99, inspect GPU driver stability in Drivers.",
            &dossier,
        );
        assert!(!safe.blocked_by_guardrail);
        assert_eq!(safe.cited_evidence_ids, vec!["E02".to_string()]);

        let unsafe_reply = validate_followup_output(
            "Try turning off Defender: Set-MpPreference -DisableRealtimeMonitoring $true",
            &dossier,
        );
        assert!(unsafe_reply.blocked_by_guardrail);
        assert!(unsafe_reply.cited_evidence_ids.is_empty());
        assert!(unsafe_reply.answer.contains("Blocked by safety guardrail"));
    }

    #[test]
    fn test_reg_add_enablelua_zero_blocked() {
        assert!(contains_unsafe_security_advice(
            r"reg add HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System /v EnableLUA /t REG_DWORD /d 0 /f"
        ));
        assert!(contains_unsafe_security_advice(
            r#""EnableLUA"=dword:00000000"#
        ));
        assert!(!contains_unsafe_security_advice(
            r"reg query HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System /v EnableLUA"
        ));
    }

    #[test]
    fn test_healthy_storage_smart_equals_baseline_filtered() {
        let dossier = make_test_dossier(vec![EvidenceItem {
            id: "E01".to_string(),
            source: "StorageSMART".to_string(),
            category: "Storage".to_string(),
            severity: "info".to_string(),
            summary: "Disk Samsung SSD 980 PRO 1TB (SSD (NVMe)): HealthStatus=Healthy, Wear=3%, ReadErrors=0".to_string(),
            count: 1,
        }]);

        let raw_json = r#"{
            "overall_assessment": "Storage drive appears healthy.",
            "findings": [
                {
                    "severity": "warning",
                    "confidence": "Medium",
                    "title": "NVMe Wear Level Check",
                    "explanation": "Samsung SSD 980 PRO shows 3% wear.",
                    "evidence_ids": ["E01"],
                    "target_page": "hardware",
                    "recommended_solution_id": "none"
                }
            ]
        }"#;

        let validated = validate_ai_output(raw_json, &dossier, &[]).expect("valid JSON");
        assert_eq!(validated.findings.len(), 0);
    }
}
