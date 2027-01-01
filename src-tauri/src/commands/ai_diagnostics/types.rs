use std::collections::HashMap;
use std::fmt;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use serde::{Deserialize, Serialize};

use crate::commands::error_intelligence::RecommendedSolution;

/// Global flag indicating whether local AI inference is actively running.
/// Read by `smart_alerts.rs` to suppress transient CPU/RAM threshold alerts during inference.
pub static AI_INFERENCE_ACTIVE: AtomicBool = AtomicBool::new(false);
static AI_INFERENCE_DEPTH: AtomicUsize = AtomicUsize::new(0);

/// Returns `true` if one or more AI inference operations are currently active.
pub fn ai_inference_active() -> bool {
    AI_INFERENCE_ACTIVE.load(Ordering::Acquire)
}

/// RAII guard that keeps `AI_INFERENCE_ACTIVE` set while in scope, safely supporting
/// concurrent or nested guards via an atomic reference count.
pub struct AiInferenceGuard {
    _private: (),
}

impl AiInferenceGuard {
    pub fn acquire() -> Self {
        let prev = AI_INFERENCE_DEPTH.fetch_add(1, Ordering::AcqRel);
        if prev == 0 {
            AI_INFERENCE_ACTIVE.store(true, Ordering::Release);
        }
        Self { _private: () }
    }
}

impl Drop for AiInferenceGuard {
    fn drop(&mut self) {
        let prev = AI_INFERENCE_DEPTH.fetch_sub(1, Ordering::AcqRel);
        if prev == 1 {
            AI_INFERENCE_ACTIVE.store(false, Ordering::Release);
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiScanMode {
    Quick,
    Full,
}

impl AiScanMode {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Quick => "quick",
            Self::Full => "full",
        }
    }

    pub fn timeout_secs(self) -> u64 {
        match self {
            Self::Quick => 90,
            Self::Full => 120,
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AiProviderKind {
    Ollama,
    OpenAiCompat,
}

impl AiProviderKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Ollama => "ollama",
            Self::OpenAiCompat => "openai_compat",
        }
    }

    pub fn default_endpoint(self) -> &'static str {
        match self {
            Self::Ollama => "http://127.0.0.1:11434",
            Self::OpenAiCompat => "http://127.0.0.1:1234",
        }
    }
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiScanConfig {
    pub mode: AiScanMode,
    pub provider_kind: AiProviderKind,
    pub endpoint: String,
    pub model: String,
    #[serde(default)]
    pub auto_start_ollama: bool,
    #[serde(default)]
    pub deterministic_only: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum LocalAiDetectionState {
    OllamaMissing,
    OllamaStopped,
    NoModels,
    Ready,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ModelRecommendation {
    pub name: String,
    pub label: String,
    pub size_gb: f64,
    pub tier: String,
    pub description: String,
    pub recommended_for_hardware: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HardwareTierProfile {
    pub tier: String, // "high" | "mid" | "compact"
    pub total_ram_gb: f64,
    pub available_ram_gb: f64,
    pub gpu_name: Option<String>,
    pub gpu_vram_gb: Option<f64>,
    pub gpu_vram_wmi_capped: bool,
    pub free_disk_gb: f64,
    pub recommended_models: Vec<ModelRecommendation>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiModelInfo {
    pub name: String,
    pub size_bytes: Option<u64>,
    pub modified_at: Option<String>,
    pub parameter_size: Option<String>,
    pub quantization_level: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct LocalAiStatus {
    pub state: LocalAiDetectionState,
    pub provider_kind: AiProviderKind,
    pub endpoint: String,
    pub provider_reachable: bool,
    pub ollama_installed: bool,
    pub ollama_path: Option<String>,
    pub installed_models: Vec<AiModelInfo>,
    pub hardware: HardwareTierProfile,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct PullProgressEvent {
    pub model: String,
    pub status: String,
    pub completed: Option<u64>,
    pub total: Option<u64>,
    pub percent: Option<f64>,
    pub done: bool,
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiProgressEvent {
    pub step_index: u8,
    pub total_steps: u8,
    pub step_id: String,
    pub title: String,
    pub detail: String,
    pub status: String, // "running" | "done" | "skipped" | "warning" | "error"
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counts: Option<HashMap<String, usize>>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct EvidenceItem {
    pub id: String,
    pub source: String,
    pub category: String,
    pub severity: String, // "critical" | "warning" | "info"
    pub summary: String,
    pub count: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default, PartialEq, Eq)]
pub struct RedactionReport {
    pub user_paths_redacted: usize,
    pub domain_users_redacted: usize,
    pub sids_redacted: usize,
    pub ips_redacted: usize,
    pub hostnames_redacted: usize,
    pub emails_redacted: usize,
    pub total_redactions: usize,
}

impl RedactionReport {
    pub fn recompute_total(&mut self) {
        self.total_redactions = self.user_paths_redacted
            + self.domain_users_redacted
            + self.sids_redacted
            + self.ips_redacted
            + self.hostnames_redacted
            + self.emails_redacted;
    }

    pub fn merge(&mut self, other: &RedactionReport) {
        self.user_paths_redacted += other.user_paths_redacted;
        self.domain_users_redacted += other.domain_users_redacted;
        self.sids_redacted += other.sids_redacted;
        self.ips_redacted += other.ips_redacted;
        self.hostnames_redacted += other.hostnames_redacted;
        self.emails_redacted += other.emails_redacted;
        self.recompute_total();
    }
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct DeterministicStats {
    pub health_score: u32,
    pub health_grade: String,
    pub cpu_usage_pct: f64,
    pub ram_usage_pct: f64,
    pub available_ram_gb: f64,
    pub total_ram_gb: f64,
    pub critical_events_count: usize,
    pub error_events_count: usize,
    pub warning_events_count: usize,
    pub benign_noise_filtered: usize,
    pub minidump_count: usize,
    pub reliability_failures_count: usize,
    pub probes_passed: usize,
    pub probes_warning: usize,
    pub probes_critical: usize,
    pub stopped_auto_services: usize,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct SecurityTelemetrySummary {
    pub is_admin: bool,
    pub security_admin_collected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped_reason: Option<String>,
    pub defender_enabled: bool,
    pub rtp_enabled: bool,
    pub firewall_enabled: bool,
    pub uac_enabled: bool,
    pub open_ports_count: usize,
    pub failed_logons_24h: Option<usize>,
    pub account_lockouts_7d: Option<usize>,
    pub admin_account_changes_7d: Option<usize>,
    pub audit_log_cleared_7d: Option<usize>,
    pub defender_threat_events_7d: usize,
    pub path_anomaly_flag: bool,
    pub encoded_powershell_flag: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct EvidenceDossier {
    pub scan_id: String,
    pub scan_mode: String,
    pub generated_at: String,
    pub is_admin: bool,
    pub deterministic_stats: DeterministicStats,
    pub security_summary: SecurityTelemetrySummary,
    pub evidence_items: Vec<EvidenceItem>,
    pub redaction_report: RedactionReport,
    pub estimated_tokens: usize,
    pub prompt_xml: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiFinding {
    pub id: String,
    pub pattern_key: String,
    pub severity: String,   // "critical" | "warning" | "info"
    pub confidence: String, // "High" | "Medium" | "Low"
    pub title: String,
    pub explanation: String,
    pub evidence_ids: Vec<String>,
    pub cited_evidence: Vec<EvidenceItem>,
    pub target_page: String,
    pub recommended_solution_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_solution: Option<RecommendedSolution>,
    pub source: String, // "ai" | "deterministic"
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiTrendDiff {
    pub previous_scan_id: String,
    pub previous_scanned_at: String,
    pub health_score_delta: i32,
    pub critical_delta: i32,
    pub warning_delta: i32,
    pub new_finding_titles: Vec<String>,
    pub resolved_finding_titles: Vec<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiDiagnosticReport {
    pub scan_id: String,
    pub scanned_at: String,
    pub scan_mode: String,
    pub provider_kind: String,
    pub model_used: String,
    pub ai_status: String, // "completed" | "fallback_deterministic" | "skipped_low_ram" | "timeout_fallback" | "cancelled"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fallback_reason: Option<String>,
    pub duration_ms: u64,
    pub overall_assessment: String,
    pub deterministic_stats: DeterministicStats,
    pub findings: Vec<AiFinding>,
    pub muted_count: usize,
    pub blocked_findings_count: usize,
    pub dossier: EvidenceDossier,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trend_diff: Option<AiTrendDiff>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiFollowupTurn {
    pub role: String, // "user" | "assistant"
    pub content: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiFollowupResponse {
    pub answer: String,
    pub cited_evidence_ids: Vec<String>,
    pub blocked_by_guardrail: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct MutedPatternEntry {
    pub pattern_key: String,
    pub title: String,
    pub category: String,
    pub muted_at: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AiScanHistorySummary {
    pub scan_id: String,
    pub scanned_at: String,
    pub scan_mode: String,
    pub model_used: String,
    pub ai_status: String,
    pub health_score: u32,
    pub critical_count: usize,
    pub warning_count: usize,
    pub findings_count: usize,
    pub duration_ms: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProviderHealth {
    pub reachable: bool,
    pub provider_kind: AiProviderKind,
    pub endpoint: String,
    pub models_count: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AiCallError {
    Timeout,
    Cancelled,
    LowRam(String),
    Http(String),
    Parse(String),
    Connection(String),
}

impl fmt::Display for AiCallError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Timeout => write!(f, "Local AI inference timed out."),
            Self::Cancelled => write!(f, "Local AI inference was cancelled."),
            Self::LowRam(msg) => write!(f, "Insufficient available RAM for inference: {}", msg),
            Self::Http(msg) => write!(f, "AI provider HTTP error: {}", msg),
            Self::Parse(msg) => write!(f, "AI provider response parse error: {}", msg),
            Self::Connection(msg) => write!(f, "AI provider connection error: {}", msg),
        }
    }
}

impl std::error::Error for AiCallError {}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct RawLlmFinding {
    #[serde(default)]
    pub severity: String,
    #[serde(default)]
    pub confidence: String,
    #[serde(default)]
    pub title: String,
    #[serde(default)]
    pub explanation: String,
    #[serde(default)]
    pub evidence_ids: Vec<String>,
    #[serde(default)]
    pub target_page: String,
    #[serde(default)]
    pub recommended_solution_id: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct RawLlmOutput {
    #[serde(default)]
    pub overall_assessment: String,
    #[serde(default)]
    pub findings: Vec<RawLlmFinding>,
}
