import { useEffect, useId, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Ban,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clock,
  Download,
  EyeOff,
  FileCode2,
  FileText,
  History,
  Info,
  Loader2,
  MessageSquare,
  Pin,
  Play,
  Send,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  Volume2,
  Wrench,
  X,
} from "lucide-react";
import {
  CANONICAL_AI_SCAN_STEPS,
  useAiDiagnostics,
} from "../contexts/AiDiagnosticsContext";
import { useNavigate } from "../contexts/AppContexts";
import { useSettings } from "../hooks/useSettings";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import { usePlaybook } from "./PlaybookDrawer";
import { useToast } from "./ToastProvider";
import AiDiagnosticsSetupWizard from "./AiDiagnosticsSetupWizard";
import AiDiagnosticsDossierDrawer from "./AiDiagnosticsDossierDrawer";
import { PAGE_TITLES } from "../config/navigation";
import type {
  AiDiagnosticReport,
  AiFinding,
  AiScanMode,
  DiagnosedIssue,
  RecommendedSolution,
} from "../types";

export const MAX_FOLLOWUP_TURNS = 6;

export function toDiagnosedIssue(finding: AiFinding): DiagnosedIssue {
  return {
    id: finding.id,
    severity: finding.severity,
    confidence: finding.confidence,
    category: "AI Diagnostics",
    title: finding.title,
    plain_explanation: finding.explanation,
    evidence: finding.cited_evidence.map((e) => `[${e.id}] ${e.summary}`),
    matched_error_code: null,
    solutions: finding.resolved_solution ? [finding.resolved_solution] : [],
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildMarkdownReport(report: AiDiagnosticReport): string {
  const stats = report.deterministic_stats;
  const sec = report.dossier.security_summary;
  const lines: string[] = [
    `# Local AI Diagnostic Report (${report.scan_id})`,
    "",
    `- **Scanned At**: ${report.scanned_at}`,
    `- **Mode**: ${report.scan_mode}`,
    `- **Provider / Model**: ${report.provider_kind} / ${report.model_used || "Deterministic"}`,
    `- **AI Status**: ${report.ai_status}`,
    ...(report.fallback_reason ? [`- **Fallback Reason**: ${report.fallback_reason}`] : []),
    `- **Duration**: ${(report.duration_ms / 1000).toFixed(1)}s`,
    "",
    `## Overall Assessment`,
    report.overall_assessment,
    "",
    `## Deterministic System Statistics`,
    `- **Health Score**: ${stats.health_score}/100 (Grade ${stats.health_grade})`,
    `- **Benign Noise Filtered**: ${stats.benign_noise_filtered}`,
    `- **Critical / Error / Warning Events**: ${stats.critical_events_count} / ${stats.error_events_count} / ${stats.warning_events_count}`,
    `- **Minidumps**: ${stats.minidump_count} | **Reliability Failures**: ${stats.reliability_failures_count}`,
    `- **Security Counters**: ${
      sec.security_admin_collected
        ? `Failed Logons (24h)=${sec.failed_logons_24h ?? 0}, Lockouts (7d)=${sec.account_lockouts_7d ?? 0}, Admin Changes (7d)=${sec.admin_account_changes_7d ?? 0}, Audit Cleared (7d)=${sec.audit_log_cleared_7d ?? 0}`
        : sec.skipped_reason || "Skipped (requires Admin)"
    }`,
    "",
    `## Findings (${report.findings.length})`,
  ];

  if (report.findings.length === 0) {
    lines.push("No actionable issues detected.");
  } else {
    for (const f of report.findings) {
      lines.push(
        `### [${f.severity.toUpperCase()} | ${f.confidence} Confidence | ${f.source}] ${f.title}`,
        "",
        f.explanation,
        "",
        `- **Evidence IDs**: ${f.evidence_ids.join(", ") || "None"}`,
        `- **Target Hub**: ${PAGE_TITLES[f.target_page] || f.target_page}`,
        ""
      );
      for (const ev of f.cited_evidence) {
        lines.push(`  - **[${ev.id}]** (${ev.source} / ${ev.category} x${ev.count}): ${ev.summary}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n");
}

export function buildHtmlReport(report: AiDiagnosticReport): string {
  const stats = report.deterministic_stats;
  const sec = report.dossier.security_summary;
  const securitySummaryText = sec.security_admin_collected
    ? `Failed Logons (24h): ${sec.failed_logons_24h ?? 0} | Lockouts (7d): ${sec.account_lockouts_7d ?? 0} | Admin Changes (7d): ${sec.admin_account_changes_7d ?? 0} | Audit Cleared (7d): ${sec.audit_log_cleared_7d ?? 0}`
    : sec.skipped_reason || "Skipped (requires Admin)";

  const findingsHtml =
    report.findings.length === 0
      ? "<p>No actionable issues detected.</p>"
      : report.findings
          .map((f) => {
            const evList = f.cited_evidence
              .map(
                (ev) =>
                  `<li><code>[${escapeHtml(ev.id)}]</code> <strong>${escapeHtml(ev.source)}</strong> (${escapeHtml(ev.category)}, x${ev.count}): ${escapeHtml(ev.summary)}</li>`
              )
              .join("");
            return `
              <section class="finding finding-${escapeHtml(f.severity)}">
                <h3>[${escapeHtml(f.severity.toUpperCase())} | ${escapeHtml(f.confidence)} | ${escapeHtml(f.source)}] ${escapeHtml(f.title)}</h3>
                <p>${escapeHtml(f.explanation)}</p>
                <p class="meta">Evidence: ${escapeHtml(f.evidence_ids.join(", "))} | Hub: ${escapeHtml(PAGE_TITLES[f.target_page] || f.target_page)}</p>
                ${evList ? `<ul>${evList}</ul>` : ""}
              </section>
            `;
          })
          .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>AI Diagnostic Report - ${escapeHtml(report.scan_id)}</title>
  <style>
    body { font-family: "Segoe UI", system-ui, sans-serif; background: #0d1117; color: #e6edf3; max-width: 960px; margin: 2rem auto; padding: 0 1.5rem; line-height: 1.5; }
    h1, h2, h3 { color: #ffffff; }
    .meta { color: #8b949e; font-size: 0.9rem; }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 0.75rem; margin: 1rem 0; }
    .card { background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 0.75rem 1rem; }
    .finding { background: #161b22; border: 1px solid #30363d; border-left: 4px solid #58a6ff; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; }
    .finding-critical { border-left-color: #f85149; }
    .finding-warning { border-left-color: #d29922; }
    code { background: #21262d; padding: 0.1rem 0.35rem; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>Local AI Diagnostic Report</h1>
  <p class="meta">Scan ID: ${escapeHtml(report.scan_id)} | Scanned At: ${escapeHtml(report.scanned_at)} | Mode: ${escapeHtml(String(report.scan_mode))} | Model: ${escapeHtml(report.model_used || "Deterministic")} | Status: ${escapeHtml(report.ai_status)}</p>
  ${report.fallback_reason ? `<p class="meta">Fallback Reason: ${escapeHtml(report.fallback_reason)}</p>` : ""}
  <h2>Overall Assessment</h2>
  <p>${escapeHtml(report.overall_assessment)}</p>
  <h2>Deterministic Statistics</h2>
  <div class="grid">
    <div class="card"><strong>Health Score</strong><div>${stats.health_score}/100 (Grade ${escapeHtml(stats.health_grade)})</div></div>
    <div class="card"><strong>Noise Filtered</strong><div>${stats.benign_noise_filtered}</div></div>
    <div class="card"><strong>Critical / Error / Warn</strong><div>${stats.critical_events_count} / ${stats.error_events_count} / ${stats.warning_events_count}</div></div>
    <div class="card"><strong>Minidumps</strong><div>${stats.minidump_count}</div></div>
    <div class="card"><strong>Security Counters</strong><div>${escapeHtml(securitySummaryText)}</div></div>
  </div>
  <h2>Findings (${report.findings.length})</h2>
  ${findingsHtml}
</body>
</html>`;
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function severityBadgeClass(severity: string): string {
  switch (severity) {
    case "critical":
      return "bg-danger/15 text-danger border-danger/30";
    case "warning":
      return "bg-warning/15 text-warning border-warning/30";
    default:
      return "bg-accent/15 text-accent border-accent/30";
  }
}

export default function AiDiagnostics() {
  const settings = useSettings();
  const navigate = useNavigate();
  const { intent, clearIntent } = useNavigationIntent();
  const { pinIssue } = usePlaybook();
  const { showToast } = useToast();

  const {
    localAiStatus,
    detectingLocalAi,
    installingOllama,
    startingOllama,
    pullingModel,
    pullProgress,
    isScanning,
    scanStartedAt,
    scanMode,
    scanProgress,
    currentReport,
    history,
    mutedPatterns,
    followupHistory,
    askingFollowup,
    pendingFollowupQuestion,
    error,
    clearError,
    refreshLocalAi,
    installOllama,
    startOllamaService,
    runScan,
    cancelScan,
    loadHistory,
    loadReport,
    clearHistory,
    loadMutedPatterns,
    mutePattern,
    unmutePattern,
    askFollowup,
  } = useAiDiagnostics();

  const isOptedIn = settings.aiDiagnosticsEnabled && settings.aiConsentAccepted;
  const [showSetupWizard, setShowSetupWizard] = useState(() => !isOptedIn);
  const prevOptedInRef = useRef(isOptedIn);
  const didAutoDetectRef = useRef(false);
  const [scanElapsedSec, setScanElapsedSec] = useState(0);
  const [followupElapsedSec, setFollowupElapsedSec] = useState(0);
  const [dossierOpen, setDossierOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [mutedOpen, setMutedOpen] = useState(false);
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<Record<string, boolean>>({});
  const [highlightedFindingId, setHighlightedFindingId] = useState<string | null>(null);
  const [followupInput, setFollowupInput] = useState("");
  const [lastGuardrailBlocked, setLastGuardrailBlocked] = useState(false);
  const [lastFollowupCited, setLastFollowupCited] = useState<string[]>([]);

  const mutedDialogRef = useRef<HTMLDivElement>(null);
  const mutedTitleId = useId();
  useDialogFocusTrap(mutedDialogRef, mutedOpen, { onClose: () => setMutedOpen(false) });

  // Keep the Setup Wizard mounted when consenting in Step 1 (including after disabling & re-enabling)
  useEffect(() => {
    if (!prevOptedInRef.current && isOptedIn && !isScanning && !currentReport && scanProgress.length === 0) {
      setShowSetupWizard(true);
    }
    prevOptedInRef.current = isOptedIn;
  }, [isOptedIn, isScanning, currentReport, scanProgress.length]);

  // Auto-check local AI readiness once when opening the Hub while opted-in
  const shouldRenderSetupPreview =
    showSetupWizard || (!isOptedIn && !isScanning && !currentReport && scanProgress.length === 0);
  useEffect(() => {
    if (
      !isOptedIn ||
      shouldRenderSetupPreview ||
      localAiStatus ||
      detectingLocalAi ||
      didAutoDetectRef.current
    ) {
      return;
    }
    didAutoDetectRef.current = true;
    void refreshLocalAi();
  }, [isOptedIn, shouldRenderSetupPreview, localAiStatus, detectingLocalAi, refreshLocalAi]);

  // Live elapsed timer for active scan
  useEffect(() => {
    if (!isScanning) {
      setScanElapsedSec(0);
      return;
    }
    const base = scanStartedAt ?? Date.now();
    const tick = () => {
      setScanElapsedSec(Math.max(0, Math.floor((Date.now() - base) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 250);
    return () => window.clearInterval(id);
  }, [isScanning, scanStartedAt]);

  // Live elapsed timer for follow-up Q&A
  useEffect(() => {
    if (!askingFollowup) {
      setFollowupElapsedSec(0);
      return;
    }
    const base = Date.now();
    const id = window.setInterval(() => {
      setFollowupElapsedSec(Math.max(0, Math.floor((Date.now() - base) / 1000)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [askingFollowup]);

  // Handle cross-hub navigation intents:
  // 1) Command Palette action-ai-quick-scan -> { toolId: "run-quick" }
  // 2) SmartAlerts click -> { query: scan_id, toolId: finding_id }
  useEffect(() => {
    if (!intent) return;
    if (intent.targetPage && intent.targetPage !== "aidiagnostics") return;

    if (intent.toolId === "run-quick") {
      clearIntent(intent.nonce);
      const deterministicOnly = !(settings.aiDiagnosticsEnabled && settings.aiConsentAccepted);
      void runScan({ mode: "quick", deterministicOnly });
      return;
    }

    if (intent.query) {
      const scanId = intent.query;
      const findingId = intent.toolId ?? null;
      clearIntent(intent.nonce);
      setHighlightedFindingId(findingId);
      setShowSetupWizard(false);
      void loadReport(scanId);
    }
  }, [
    intent,
    clearIntent,
    runScan,
    loadReport,
    settings.aiDiagnosticsEnabled,
    settings.aiConsentAccepted,
  ]);

  const handleRunMode = (mode: AiScanMode, deterministicOnly = false) => {
    setShowSetupWizard(false);
    setHighlightedFindingId(null);
    void runScan({ mode, deterministicOnly });
  };

  const toggleEvidenceExpand = (findingId: string) => {
    setExpandedEvidenceIds((prev) => ({
      ...prev,
      [findingId]: !prev[findingId],
    }));
  };

  const handleRunSolution = (solution: RecommendedSolution) => {
    const act = solution.action;
    if (act.kind === "run_cli_tool") {
      navigate("quicktools", { tab: "quicktools", toolId: act.tool_id, query: act.tool_id });
    } else if (act.kind === "navigate") {
      navigate(act.page, { tab: act.tab, query: act.query, severity: act.severity });
    }
  };

  const handlePinFinding = (finding: AiFinding) => {
    pinIssue(toDiagnosedIssue(finding));
    showToast(`Pinned "${finding.title}" to Investigation Playbook`, "success");
  };

  const handleMuteFinding = async (finding: AiFinding) => {
    await mutePattern(finding.pattern_key, finding.title);
    showToast(`Muted pattern "${finding.title}"`, "info");
  };

  const handleAskFollowup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentReport || !followupInput.trim() || askingFollowup) return;
    const question = followupInput.trim();
    setFollowupInput("");
    const resp = await askFollowup(currentReport.scan_id, question);
    if (resp) {
      setLastGuardrailBlocked(resp.blocked_by_guardrail);
      setLastFollowupCited(resp.cited_evidence_ids);
    }
  };

  // Show setup wizard when opted-out AND no active scan/report is displayed, or when explicitly opened
  const shouldRenderSetup =
    showSetupWizard || (!isOptedIn && !isScanning && !currentReport && scanProgress.length === 0);

  if (shouldRenderSetup) {
    return (
      <div className="flex flex-col gap-5 h-full overflow-y-auto pb-6 animate-fade-in">
        <AiDiagnosticsSetupWizard
          initialStep={isOptedIn ? 2 : 1}
          onComplete={() => setShowSetupWizard(false)}
          onRunDeterministic={() => handleRunMode(scanMode, true)}
          onRunScan={(mode) => handleRunMode(mode, false)}
          onClose={currentReport || isOptedIn ? () => setShowSetupWizard(false) : undefined}
        />
      </div>
    );
  }

  const turnsForReport = currentReport ? followupHistory[currentReport.scan_id] ?? [] : [];
  const turnCount = Math.floor(turnsForReport.length / 2);
  const turnsRemaining = Math.max(0, MAX_FOLLOWUP_TURNS - turnCount);
  const canFollowupWithAi =
    Boolean(currentReport) &&
    isOptedIn &&
    Boolean(settings.aiSelectedModel || currentReport?.model_used) &&
    turnsRemaining > 0;

  // Build readiness status pill metadata
  const readinessPill = (() => {
    if (detectingLocalAi) {
      return {
        label: "Checking Local AI...",
        className: "bg-accent/15 text-accent border-accent/30",
        spinning: true,
      };
    }
    if (!isOptedIn) {
      return {
        label: "Setup Needed · AI Off",
        className: "bg-warning/15 text-warning border-warning/30",
        spinning: false,
      };
    }
    if (localAiStatus?.state === "ollama_missing") {
      return {
        label: "Action Needed · Ollama Missing",
        className: "bg-warning/15 text-warning border-warning/30",
        spinning: false,
      };
    }
    if (localAiStatus?.state === "ollama_stopped") {
      return settings.aiAutoStartOllama
        ? {
            label: "Ollama Sleeping · Auto-Start On",
            className: "bg-accent/15 text-accent border-accent/30",
            spinning: false,
          }
        : {
            label: "Action Needed · Ollama Stopped",
            className: "bg-warning/15 text-warning border-warning/30",
            spinning: false,
          };
    }
    if (localAiStatus?.state === "no_models") {
      return {
        label: "Action Needed · No Model",
        className: "bg-warning/15 text-warning border-warning/30",
        spinning: false,
      };
    }
    if (localAiStatus?.state === "ready") {
      const modelLabel =
        settings.aiSelectedModel || localAiStatus.installed_models[0]?.name || "Local";
      return {
        label: `AI Ready · ${modelLabel}`,
        className: "bg-success/15 text-success border-success/30",
        spinning: false,
      };
    }
    return null;
  })();

  // Merge canonical 8 steps with live emitted events so upcoming steps are always visible
  const progressByIndex = new Map(scanProgress.map((e) => [e.step_index, e]));
  const mergedSteps = CANONICAL_AI_SCAN_STEPS.map((tpl) => {
    const emitted = progressByIndex.get(tpl.step_index);
    if (emitted) return emitted;
    return {
      step_index: tpl.step_index,
      total_steps: 8,
      step_id: tpl.step_id,
      title: tpl.title,
      detail: "Waiting for earlier steps...",
      status: "pending",
      elapsed_ms: 0,
      counts: null,
    };
  });
  const completedStepsCount = mergedSteps.filter(
    (s) =>
      s.status === "done" ||
      s.status === "skipped" ||
      s.status === "warning" ||
      s.status === "error"
  ).length;
  const runningSteps = mergedSteps.filter((s) => s.status === "running");
  const progressPercent = Math.round((completedStepsCount / 8) * 100);
  const formattedElapsed = `${Math.floor(scanElapsedSec / 60)}:${String(
    scanElapsedSec % 60
  ).padStart(2, "0")}`;
  const activeStepDisplayCount = Math.min(8, completedStepsCount + (runningSteps.length > 0 ? 1 : 0));

  const happeningNowMessage = (() => {
    if (runningSteps.length === 0) {
      return isScanning
        ? "Initializing diagnostic pipeline and checking privileges..."
        : "Pipeline finished.";
    }
    const hasParallelCollectors = runningSteps.filter((s) => s.step_index <= 5).length >= 2;
    if (hasParallelCollectors) {
      return `Collecting ${runningSteps.length} system telemetry sources in parallel (Hardware, Health, Crashes, Events, Security)...`;
    }
    const current = runningSteps[0];
    if (current.step_index === 7) {
      return "Running local AI model — first run may take 10–30 seconds while the model loads into memory...";
    }
    return `${current.title}: ${current.detail}`;
  })();

  const hasSetupActionBanner =
    !isScanning &&
    (!isOptedIn ||
      localAiStatus?.state === "ollama_missing" ||
      (localAiStatus?.state === "ollama_stopped" && !settings.aiAutoStartOllama) ||
      localAiStatus?.state === "no_models");

  return (
    <div className="flex flex-col gap-5 h-full overflow-y-auto pb-8 animate-fade-in">
      {/* Top Action Toolbar */}
      <div className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-accent/15 text-accent shrink-0">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14px] font-semibold text-text-primary truncate">
                Local AI Diagnostics Hub
              </h2>
              {readinessPill && (
                <span
                  className={`inline-flex items-center gap-1 text-[10.5px] px-2 py-0.5 rounded-full font-semibold border shrink-0 ${readinessPill.className}`}
                >
                  {readinessPill.spinning && <Loader2 className="w-3 h-3 animate-spin" />}
                  <span>{readinessPill.label}</span>
                </span>
              )}
            </div>
            <p className="text-[11.5px] text-text-secondary truncate">
              {isOptedIn
                ? `Provider: ${settings.aiProviderKind === "ollama" ? "Ollama" : "OpenAI-Compatible"} · Model: ${settings.aiSelectedModel || "Auto"}`
                : "Deterministic-only mode (AI opt-in disabled)"}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isScanning}
            onClick={() => handleRunMode("quick", !isOptedIn)}
            className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 transition-colors"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run Quick Check</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => handleRunMode("full", !isOptedIn)}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-primary hover:bg-surface-hover disabled:opacity-50 transition-colors"
          >
            <Sparkles className="w-3.5 h-3.5 text-accent" />
            <span>Run Full Deep Scan</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => handleRunMode(scanMode, true)}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover disabled:opacity-50 transition-colors"
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Run Deterministic Scan</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSetupWizard(true)}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
          >
            <Settings2 className="w-3.5 h-3.5" />
            <span>Setup / Settings</span>
          </button>

          {currentReport && (
            <>
              <button
                type="button"
                onClick={() => setDossierOpen(true)}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                <FileCode2 className="w-3.5 h-3.5 text-accent" />
                <span>Inspect Evidence Dossier</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const md = buildMarkdownReport(currentReport);
                  downloadTextFile(
                    `AI-Diagnostics-${currentReport.scan_id}.md`,
                    md,
                    "text/markdown;charset=utf-8"
                  );
                  showToast("Exported Markdown report", "success");
                }}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export MD</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const html = buildHtmlReport(currentReport);
                  downloadTextFile(
                    `AI-Diagnostics-${currentReport.scan_id}.html`,
                    html,
                    "text/html;charset=utf-8"
                  );
                  showToast("Exported HTML report", "success");
                }}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Export HTML</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setHistoryOpen((v) => !v);
              void loadHistory();
            }}
            aria-expanded={historyOpen}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
          >
            <History className="w-3.5 h-3.5" />
            <span>History ({history.length})</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setMutedOpen(true);
              void loadMutedPatterns();
            }}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
          >
            <EyeOff className="w-3.5 h-3.5" />
            <span>Muted ({mutedPatterns.length})</span>
          </button>
        </div>
      </div>

      {/* Live Background Setup Activity Banner (when running outside wizard) */}
      {(installingOllama || startingOllama || Boolean(pullingModel)) && (
        <div
          role="status"
          aria-live="polite"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-accent/10 border border-accent/30 text-[12.5px] text-text-primary animate-fade-in"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
            <span className="truncate">
              {installingOllama
                ? "Installing Ollama via winget — downloading and running installer (typically 1–3 min)..."
                : startingOllama
                  ? "Starting local Ollama service and waiting for 127.0.0.1 to respond..."
                  : `Pulling model ${pullingModel}${
                      pullProgress?.percent != null && pullProgress.percent > 0
                        ? ` (${pullProgress.percent.toFixed(0)}%)`
                        : "..."
                    }`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowSetupWizard(true)}
            className="text-[11.5px] font-medium text-accent hover:underline shrink-0"
          >
            View Setup Progress
          </button>
        </div>
      )}

      {/* Actionable Setup Needed Banner */}
      {hasSetupActionBanner && !installingOllama && !startingOllama && !pullingModel && (
        <div
          role="region"
          aria-label="Setup Required"
          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-xl bg-warning/10 border border-warning/30 animate-fade-in"
        >
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
            <div className="min-w-0">
              <span className="text-[13px] font-semibold text-text-primary block">
                {!isOptedIn
                  ? "Local AI Is Currently Off (Deterministic-Only Mode)"
                  : localAiStatus?.state === "ollama_missing"
                    ? "Ollama Is Not Installed — Setup Required"
                    : localAiStatus?.state === "ollama_stopped"
                      ? "Ollama Is Installed but Stopped"
                      : "No Local AI Model Downloaded Yet"}
              </span>
              <span className="text-[12px] text-text-secondary block mt-0.5">
                {!isOptedIn
                  ? "Scans run deterministic rules only until you opt in and configure a local provider."
                  : localAiStatus?.state === "ollama_missing"
                    ? "Install Ollama via winget or switch to LM Studio / OpenAI-Compatible Localhost to enable AI analysis."
                    : localAiStatus?.state === "ollama_stopped"
                      ? "Start Ollama to run AI-assisted reasoning, or enable Auto-Start Ollama in Setup."
                      : "Download a hardware-matched model in the Setup Wizard to enable AI-assisted reasoning."}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isOptedIn && localAiStatus?.state === "ollama_missing" && (
              <button
                type="button"
                onClick={() => void installOllama()}
                disabled={installingOllama}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Install Ollama (winget)</span>
              </button>
            )}
            {isOptedIn && localAiStatus?.state === "ollama_stopped" && (
              <button
                type="button"
                onClick={() => void startOllamaService()}
                disabled={startingOllama}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Start Ollama Now</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowSetupWizard(true)}
              className={`flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold transition-colors ${
                !isOptedIn || localAiStatus?.state === "no_models"
                  ? "bg-accent text-on-accent hover:bg-accent-hover"
                  : "bg-surface border border-border text-text-primary hover:bg-surface-hover"
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>
                {!isOptedIn
                  ? "Open Local AI Setup"
                  : localAiStatus?.state === "no_models"
                    ? "Download a Model"
                    : "Open Setup Wizard"}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Error Alert */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-danger/10 border border-danger/25 text-[12.5px] text-danger"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <button type="button" onClick={clearError} className="text-[11.5px] underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* History Drawer Panel */}
      {historyOpen && (
        <section
          aria-label="Scan History"
          className="glass-panel p-4 flex flex-col gap-3 animate-fade-in"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[13px] font-semibold text-text-primary">
                Recent Diagnostic Scans (Last 15)
              </h3>
              <p className="text-[11px] text-text-tertiary">
                Stored locally with scrubbed Evidence Dossiers only
              </p>
            </div>
            <div className="flex items-center gap-2">
              {history.length > 0 && (
                <button
                  type="button"
                  onClick={() => void clearHistory()}
                  className="flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-medium bg-danger/10 text-danger border border-danger/25 hover:bg-danger/20 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear All AI History</span>
                </button>
              )}
              <button
                type="button"
                aria-label="Close history panel"
                onClick={() => setHistoryOpen(false)}
                className="flex items-center justify-center w-7 h-7 rounded-md text-text-tertiary hover:text-text-primary hover:bg-surface-hover"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {history.length === 0 ? (
            <p className="text-[12px] text-text-tertiary py-3">No saved AI diagnostic scans yet.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
              {history.map((item) => (
                <button
                  key={item.scan_id}
                  type="button"
                  onClick={() => {
                    void loadReport(item.scan_id);
                    setHistoryOpen(false);
                  }}
                  className={`text-left p-3 rounded-xl border transition-colors ${
                    currentReport?.scan_id === item.scan_id
                      ? "bg-accent/10 border-accent/40"
                      : "bg-surface border-border hover:border-border-hover"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold font-mono text-text-primary truncate">
                      {item.scan_id}
                    </span>
                    <span className="text-[11px] font-mono text-accent">
                      Score {item.health_score}
                    </span>
                  </div>
                  <div className="text-[11px] text-text-tertiary mt-0.5 truncate">
                    {item.scanned_at} · {item.scan_mode} · {item.model_used || "Deterministic"}
                  </div>
                  <div className="flex items-center gap-2 mt-1.5 text-[11px]">
                    <span className="text-danger">{item.critical_count} crit</span>
                    <span className="text-warning">{item.warning_count} warn</span>
                    <span className="text-text-secondary">{item.findings_count} findings</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Live 8-Step Progress Feed */}
      {(isScanning || (scanProgress.length > 0 && !currentReport)) && (
        <section
          aria-label="Live Scan Progress"
          className="glass-panel p-4 flex flex-col gap-3 animate-fade-in"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {isScanning ? (
                <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
              )}
              <h3 className="text-[13px] font-semibold text-text-primary truncate">
                {isScanning
                  ? `Running 8-Step Diagnostic Pipeline (${scanMode === "full" ? "Full Deep Scan" : "Quick Check"})...`
                  : "Scan Pipeline Progress"}
              </h3>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <span className="text-[11px] font-mono text-text-secondary">
                Step {activeStepDisplayCount} of 8 · {progressPercent}%
                {isScanning ? ` · Elapsed ${formattedElapsed}` : ""}
              </span>
              {isScanning && (
                <button
                  type="button"
                  onClick={() => void cancelScan()}
                  className="flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-medium bg-danger/15 text-danger border border-danger/25 hover:bg-danger/25 transition-colors"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Cancel</span>
                </button>
              )}
            </div>
          </div>

          {/* Progress Bar */}
          <div
            role="progressbar"
            aria-label="Diagnostic scan progress"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-2 w-full rounded-full bg-surface overflow-hidden border border-border/60"
          >
            <div
              className="h-full bg-accent transition-all duration-300 rounded-full"
              style={{ width: `${Math.max(isScanning ? 4 : 0, progressPercent)}%` }}
            />
          </div>

          {/* Happening Now Live Callout */}
          {isScanning && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-accent/10 border border-accent/25 text-[12px] text-text-primary"
            >
              <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
              <div className="min-w-0">
                <span className="font-semibold text-accent mr-1.5">Happening Now:</span>
                <span>{happeningNowMessage}</span>
              </div>
            </div>
          )}

          {/* All 8 Canonical Steps */}
          <div className="flex flex-col gap-2">
            {mergedSteps.map((evt) => {
              const isRunning = evt.status === "running";
              const isPending = evt.status === "pending";
              return (
                <div
                  key={evt.step_index}
                  className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border transition-all ${
                    isRunning
                      ? "bg-accent/10 border-accent/40"
                      : isPending
                        ? "bg-surface/40 border-border/50 opacity-65"
                        : "bg-surface border-border"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <span className="shrink-0 flex items-center justify-center w-4 h-4">
                      {isRunning ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                      ) : evt.status === "done" ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                      ) : evt.status === "warning" ? (
                        <AlertTriangle className="w-3.5 h-3.5 text-warning" />
                      ) : evt.status === "error" ? (
                        <AlertCircle className="w-3.5 h-3.5 text-danger" />
                      ) : (
                        <Circle className="w-3.5 h-3.5 text-text-tertiary" />
                      )}
                    </span>
                    <span className="text-[11px] font-mono px-1.5 py-0.5 rounded bg-bg-card border border-border text-accent shrink-0">
                      {evt.step_index}/{evt.total_steps}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[12.5px] font-medium text-text-primary">
                          {evt.title}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded-full uppercase font-semibold ${
                            evt.status === "done"
                              ? "bg-success/15 text-success"
                              : evt.status === "warning"
                                ? "bg-warning/15 text-warning"
                                : evt.status === "error"
                                  ? "bg-danger/15 text-danger"
                                  : evt.status === "skipped" || isPending
                                    ? "bg-surface text-text-tertiary"
                                    : "bg-accent/15 text-accent"
                          }`}
                        >
                          {evt.status}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-text-secondary truncate">{evt.detail}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {evt.counts &&
                      Object.entries(evt.counts).map(([k, v]) => (
                        <span
                          key={k}
                          className="text-[10.5px] font-mono px-2 py-0.5 rounded bg-bg-card border border-border text-text-tertiary"
                        >
                          {k}: {v}
                        </span>
                      ))}
                    {!isPending && (
                      <span className="text-[11px] font-mono text-text-tertiary">
                        {evt.elapsed_ms} ms
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Empty State before first scan */}
      {!currentReport && !isScanning && (
        <div className="glass-panel p-8 flex flex-col items-center justify-center text-center gap-3">
          <Bot className="w-10 h-10 text-accent/70" />
          <h3 className="text-[15px] font-semibold text-text-primary">
            Ready to Analyze System Telemetry Locally
          </h3>
          <p className="text-[12.5px] text-text-secondary max-w-[520px]">
            Run a Quick Check (24h critical errors + health + security) or Full Deep Scan (7-day
            events, BSOD, Reliability, and S.M.A.R.T.) using local AI or instant deterministic
            statistics.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
            <button
              type="button"
              onClick={() => handleRunMode("quick", !isOptedIn)}
              className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-semibold bg-accent text-on-accent hover:bg-accent-hover transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Run Quick Check</span>
            </button>
            <button
              type="button"
              onClick={() => handleRunMode("full", !isOptedIn)}
              className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-medium bg-surface border border-border text-text-primary hover:bg-surface-hover transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              <span>Run Full Deep Scan</span>
            </button>
          </div>
        </div>
      )}

      {/* Report Dashboard */}
      {currentReport && (
        <div
          className={`flex flex-col gap-5 transition-opacity ${
            isScanning ? "opacity-60 pointer-events-none" : ""
          }`}
        >
          {isScanning && (
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border text-[11.5px] text-text-tertiary">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>Previous scan shown below — new scan running above...</span>
            </div>
          )}
          {/* Status / Fallback / Guardrail Banner */}
          {(currentReport.ai_status !== "completed" ||
            currentReport.blocked_findings_count > 0 ||
            currentReport.muted_count > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-surface border border-border text-[12px]">
              <div className="flex items-center gap-2 text-text-secondary">
                <Info className="w-4 h-4 text-accent shrink-0" />
                <span>
                  {currentReport.ai_status !== "completed"
                    ? `Mode: ${currentReport.ai_status}${currentReport.fallback_reason ? ` — ${currentReport.fallback_reason}` : ""}`
                    : `AI analysis completed using ${currentReport.model_used}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {currentReport.blocked_findings_count > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-danger/15 text-danger border border-danger/25">
                    {currentReport.blocked_findings_count} unsafe finding(s) blocked
                  </span>
                )}
                {currentReport.muted_count > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] bg-surface text-text-tertiary border border-border">
                    {currentReport.muted_count} muted
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Overall Assessment */}
          <div className="glass-panel p-4 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
                Overall Assessment · {currentReport.scan_id}
              </span>
              <span className="text-[11px] text-text-tertiary font-mono flex items-center gap-1.5">
                <Clock className="w-3 h-3" />
                {currentReport.scanned_at} · {(currentReport.duration_ms / 1000).toFixed(1)}s
              </span>
            </div>
            <p className="text-[13px] text-text-primary leading-relaxed">
              {currentReport.overall_assessment}
            </p>
          </div>

          {/* Scan-to-Scan Trend Diff Banner */}
          {currentReport.trend_diff && (
            <div
              aria-label="Scan-to-Scan Trend Diff"
              className="glass-panel p-4 flex flex-wrap items-center justify-between gap-3 border-accent/25"
            >
              <div className="flex items-center gap-2.5">
                {currentReport.trend_diff.health_score_delta >= 0 ? (
                  <TrendingUp className="w-4 h-4 text-success shrink-0" />
                ) : (
                  <TrendingDown className="w-4 h-4 text-danger shrink-0" />
                )}
                <div>
                  <span className="text-[12.5px] font-semibold text-text-primary">
                    Trend vs. {currentReport.trend_diff.previous_scan_id}
                  </span>
                  <span className="text-[11px] text-text-tertiary block">
                    Compared against {currentReport.trend_diff.previous_scanned_at}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-[11.5px] font-mono">
                <span
                  className={`px-2 py-0.5 rounded-md border ${
                    currentReport.trend_diff.health_score_delta >= 0
                      ? "bg-success/10 text-success border-success/25"
                      : "bg-danger/10 text-danger border-danger/25"
                  }`}
                >
                  Health {currentReport.trend_diff.health_score_delta >= 0 ? "+" : ""}
                  {currentReport.trend_diff.health_score_delta}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-surface border border-border text-text-secondary">
                  Critical {currentReport.trend_diff.critical_delta >= 0 ? "+" : ""}
                  {currentReport.trend_diff.critical_delta}
                </span>
                <span className="px-2 py-0.5 rounded-md bg-surface border border-border text-text-secondary">
                  Warning {currentReport.trend_diff.warning_delta >= 0 ? "+" : ""}
                  {currentReport.trend_diff.warning_delta}
                </span>
                {currentReport.trend_diff.new_finding_titles.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-warning/10 text-warning border border-warning/25">
                    +{currentReport.trend_diff.new_finding_titles.length} new:{" "}
                    {currentReport.trend_diff.new_finding_titles.join(", ")}
                  </span>
                )}
                {currentReport.trend_diff.resolved_finding_titles.length > 0 && (
                  <span className="px-2 py-0.5 rounded-md bg-success/10 text-success border border-success/25">
                    Resolved: {currentReport.trend_diff.resolved_finding_titles.join(", ")}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Deterministic Statistics Cards */}
          <section aria-label="Deterministic Statistics">
            <h3 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-2.5 px-1">
              Deterministic System Statistics
            </h3>
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="glass-panel p-3.5">
                <span className="text-[11px] text-text-tertiary block">Health Score</span>
                <span className="text-[20px] font-bold font-mono text-accent">
                  {currentReport.deterministic_stats.health_score}
                </span>
                <span className="text-[11px] text-text-secondary block">
                  Grade {currentReport.deterministic_stats.health_grade} · CPU{" "}
                  {currentReport.deterministic_stats.cpu_usage_pct.toFixed(0)}% · RAM{" "}
                  {currentReport.deterministic_stats.ram_usage_pct.toFixed(0)}%
                </span>
              </div>

              <div className="glass-panel p-3.5">
                <span className="text-[11px] text-text-tertiary block">Noise Filtered</span>
                <span className="text-[20px] font-bold font-mono text-text-primary">
                  {currentReport.deterministic_stats.benign_noise_filtered}
                </span>
                <span className="text-[11px] text-text-secondary block">
                  Benign events suppressed
                </span>
              </div>

              <div className="glass-panel p-3.5">
                <span className="text-[11px] text-text-tertiary block">
                  Critical / Error / Warn
                </span>
                <span className="text-[18px] font-bold font-mono text-text-primary">
                  <span className="text-danger">
                    {currentReport.deterministic_stats.critical_events_count}
                  </span>
                  {" / "}
                  <span className="text-warning">
                    {currentReport.deterministic_stats.error_events_count}
                  </span>
                  {" / "}
                  <span>{currentReport.deterministic_stats.warning_events_count}</span>
                </span>
                <span className="text-[11px] text-text-secondary block">
                  Deduplicated event counts
                </span>
              </div>

              <div className="glass-panel p-3.5">
                <span className="text-[11px] text-text-tertiary block">Minidumps</span>
                <span className="text-[20px] font-bold font-mono text-text-primary">
                  {currentReport.deterministic_stats.minidump_count}
                </span>
                <span className="text-[11px] text-text-secondary block">
                  {currentReport.deterministic_stats.reliability_failures_count} reliability fail(s)
                </span>
              </div>

              <div className="glass-panel p-3.5">
                <span className="text-[11px] text-text-tertiary block">Security Counters</span>
                {currentReport.dossier.security_summary.security_admin_collected ? (
                  <>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <ShieldCheck className="w-4 h-4 text-success shrink-0" />
                      <span className="text-[13px] font-mono font-semibold text-text-primary">
                        4625: {currentReport.dossier.security_summary.failed_logons_24h ?? 0}
                      </span>
                    </div>
                    <span className="text-[11px] text-text-secondary block mt-0.5">
                      Lockouts: {currentReport.dossier.security_summary.account_lockouts_7d ?? 0} ·
                      Defender: {currentReport.dossier.security_summary.defender_threat_events_7d}
                    </span>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <ShieldAlert className="w-4 h-4 text-warning shrink-0" />
                      <span className="text-[12px] font-semibold text-warning">
                        {currentReport.dossier.security_summary.skipped_reason ||
                          "Skipped (requires Admin)"}
                      </span>
                    </div>
                    <span className="text-[11px] text-text-secondary block mt-0.5">
                      Defender alerts:{" "}
                      {currentReport.dossier.security_summary.defender_threat_events_7d}
                    </span>
                  </>
                )}
              </div>
            </div>
          </section>

          {/* AI Heads-Up Finding Cards */}
          <section aria-label="Diagnostic Findings" className="flex flex-col gap-3">
            <div className="flex items-center justify-between px-1">
              <h3 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
                Heads-Up Findings ({currentReport.findings.length})
              </h3>
            </div>

            {currentReport.findings.length === 0 ? (
              <div className="glass-panel p-6 flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-success shrink-0" />
                <div>
                  <span className="text-[13.5px] font-semibold text-text-primary block">
                    No Actionable Issues Found
                  </span>
                  <span className="text-[12px] text-text-secondary">
                    All analyzed signals are healthy or filtered as benign Windows noise.
                  </span>
                </div>
              </div>
            ) : (
              currentReport.findings.map((finding) => {
                const isExpanded = Boolean(expandedEvidenceIds[finding.id]);
                const isHighlighted = highlightedFindingId === finding.id;
                const targetTitle = PAGE_TITLES[finding.target_page] || finding.target_page;

                return (
                  <article
                    key={finding.id}
                    data-highlighted={isHighlighted ? "true" : undefined}
                    className={`glass-panel p-4 flex flex-col gap-3 transition-all ${
                      isHighlighted ? "ring-2 ring-accent border-accent" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-col gap-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-[10.5px] px-2 py-0.5 rounded-full font-semibold uppercase border ${severityBadgeClass(
                              finding.severity
                            )}`}
                          >
                            {finding.severity}
                          </span>
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-surface border border-border text-text-secondary font-medium">
                            {finding.confidence} Confidence
                          </span>
                          <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-accent/10 text-accent border border-accent/20 font-mono uppercase">
                            {finding.source}
                          </span>
                        </div>
                        <h4 className="text-[14px] font-semibold text-text-primary mt-0.5">
                          {finding.title}
                        </h4>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => navigate(finding.target_page)}
                          className="flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium bg-accent/15 text-accent border border-accent/25 hover:bg-accent/25 transition-colors"
                        >
                          <span>Open {targetTitle}</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>

                        {finding.resolved_solution && (
                          <button
                            type="button"
                            onClick={() => handleRunSolution(finding.resolved_solution!)}
                            className="flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium bg-surface border border-border text-text-primary hover:bg-surface-hover transition-colors"
                          >
                            <Wrench className="w-3 h-3 text-accent" />
                            <span>{finding.resolved_solution.title}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handlePinFinding(finding)}
                          className="flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
                        >
                          <Pin className="w-3 h-3" />
                          <span>Pin to Playbook</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleMuteFinding(finding)}
                          className="flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium bg-surface border border-border text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-colors"
                        >
                          <EyeOff className="w-3 h-3" />
                          <span>Mute Pattern</span>
                        </button>
                      </div>
                    </div>

                    <p className="text-[12.5px] text-text-secondary leading-relaxed">
                      {finding.explanation}
                    </p>

                    {/* Cited Evidence Chips */}
                    {finding.evidence_ids.length > 0 && (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] text-text-tertiary mr-1">Cited Evidence:</span>
                          {finding.evidence_ids.map((eid) => (
                            <button
                              key={eid}
                              type="button"
                              onClick={() => toggleEvidenceExpand(finding.id)}
                              aria-expanded={isExpanded}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono bg-bg-card border border-border text-accent hover:border-accent/40 transition-colors"
                            >
                              <span>{eid}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3 h-3" />
                              ) : (
                                <ChevronDown className="w-3 h-3" />
                              )}
                            </button>
                          ))}
                        </div>

                        {isExpanded && finding.cited_evidence.length > 0 && (
                          <div className="rounded-lg bg-bg-base/60 border border-border p-3 flex flex-col gap-1.5">
                            {finding.cited_evidence.map((ev) => (
                              <div key={ev.id} className="text-[11.5px] text-text-secondary">
                                <span className="font-mono font-semibold text-accent mr-1.5">
                                  [{ev.id}]
                                </span>
                                <span className="font-medium text-text-primary mr-1.5">
                                  {ev.source} ({ev.category} x{ev.count}):
                                </span>
                                <span>{ev.summary}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </section>

          {/* Scoped Follow-Up Q&A */}
          <section
            aria-label="Scoped Follow-Up Q&A"
            className="glass-panel p-4 flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-accent" />
                <div>
                  <h3 className="text-[13px] font-semibold text-text-primary">
                    Scoped Follow-Up Q&amp;A
                  </h3>
                  <p className="text-[11px] text-text-tertiary">
                    Strictly grounded in this scan&apos;s scrubbed Evidence Dossier (read-only)
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-surface border border-border text-text-secondary">
                {turnCount} / {MAX_FOLLOWUP_TURNS} turns
              </span>
            </div>

            {lastGuardrailBlocked && (
              <div
                role="alert"
                className="flex items-center gap-2 px-3 py-2 rounded-lg bg-warning/10 border border-warning/25 text-[12px] text-warning"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Guardrail notice: Unsafe security-disabling advice was blocked from the assistant
                  reply.
                </span>
              </div>
            )}

            {(turnsForReport.length > 0 || (askingFollowup && pendingFollowupQuestion)) && (
              <div className="flex flex-col gap-2 max-h-[280px] overflow-y-auto">
                {turnsForReport.map((turn, idx) => (
                  <div
                    key={idx}
                    className={`p-3 rounded-lg text-[12.5px] ${
                      turn.role === "user"
                        ? "bg-accent/10 border border-accent/20 text-text-primary self-end max-w-[85%]"
                        : "bg-surface border border-border text-text-secondary"
                    }`}
                  >
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary block mb-0.5">
                      {turn.role === "user" ? "You" : "Local AI"}
                    </span>
                    <p className="whitespace-pre-wrap">{turn.content}</p>
                  </div>
                ))}
                {askingFollowup && pendingFollowupQuestion && (
                  <>
                    <div className="p-3 rounded-lg text-[12.5px] bg-accent/10 border border-accent/20 text-text-primary self-end max-w-[85%]">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary block mb-0.5">
                        You
                      </span>
                      <p className="whitespace-pre-wrap">{pendingFollowupQuestion}</p>
                    </div>
                    <div
                      role="status"
                      aria-live="polite"
                      className="p-3 rounded-lg text-[12.5px] bg-surface border border-accent/30 text-text-secondary flex items-center gap-2"
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                      <span>
                        Local AI is reading your scrubbed Evidence Dossier... ({followupElapsedSec}s)
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            {lastFollowupCited.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-text-tertiary">Cited in reply:</span>
                {lastFollowupCited.map((id) => (
                  <span
                    key={id}
                    className="px-1.5 py-0.5 rounded bg-bg-card border border-border font-mono text-accent"
                  >
                    {id}
                  </span>
                ))}
              </div>
            )}

            <form onSubmit={handleAskFollowup} className="flex items-center gap-2">
              <input
                type="text"
                value={followupInput}
                onChange={(e) => setFollowupInput(e.target.value)}
                disabled={!canFollowupWithAi || askingFollowup}
                placeholder={
                  !isOptedIn
                    ? "Enable Local AI Diagnostics in Setup to ask follow-up questions"
                    : turnsRemaining <= 0
                      ? "Max 6 follow-up turns reached for this scan"
                      : "Ask a read-only question about this scan's evidence..."
                }
                aria-label="Follow-up question"
                className="flex-1 h-9 px-3 rounded-lg bg-bg-base border border-border text-[12.5px] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!canFollowupWithAi || askingFollowup || !followupInput.trim()}
                className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 transition-colors"
              >
                {askingFollowup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>Send</span>
              </button>
            </form>
          </section>
        </div>
      )}

      {/* Inspect Evidence Dossier Drawer */}
      <AiDiagnosticsDossierDrawer
        open={dossierOpen}
        dossier={currentReport?.dossier ?? null}
        onClose={() => setDossierOpen(false)}
      />

      {/* Muted Patterns Modal */}
      {mutedOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMutedOpen(false);
          }}
        >
          <div
            ref={mutedDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={mutedTitleId}
            className="glass-panel-strong w-[480px] max-w-[92vw] p-5 flex flex-col gap-4 animate-slide-up"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-accent" />
                <h3 id={mutedTitleId} className="text-[14px] font-semibold text-text-primary">
                  Muted Finding Patterns
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close muted patterns"
                onClick={() => setMutedOpen(false)}
                className="flex items-center justify-center w-7 h-7 rounded-md text-text-tertiary hover:text-text-primary hover:bg-surface-hover"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {mutedPatterns.length === 0 ? (
              <p className="text-[12.5px] text-text-tertiary py-4 text-center">
                No muted patterns. You can mute noisy findings directly from any finding card.
              </p>
            ) : (
              <div className="flex flex-col gap-2 max-h-[300px] overflow-y-auto">
                {mutedPatterns.map((entry) => (
                  <div
                    key={entry.pattern_key}
                    className="flex items-center justify-between gap-3 p-3 rounded-lg bg-surface border border-border"
                  >
                    <div className="min-w-0">
                      <span className="text-[12.5px] font-medium text-text-primary block truncate">
                        {entry.title}
                      </span>
                      <span className="text-[11px] font-mono text-text-tertiary block truncate">
                        {entry.category} · {entry.pattern_key} · Muted {entry.muted_at}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void unmutePattern(entry.pattern_key)}
                      className="h-7 px-3 rounded-md text-[11.5px] font-medium bg-accent/15 text-accent border border-accent/25 hover:bg-accent/25 shrink-0 transition-colors"
                    >
                      Unmute
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
