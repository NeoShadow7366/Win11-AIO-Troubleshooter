import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  AppWindow,
  ArrowRight,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  Compass,
  FileText,
  HardDrive,
  Loader2,
  Play,
  Search,
  ShieldCheck,
  Skull,
  Sparkles,
  Thermometer,
  Wifi,
  X,
} from "lucide-react";
import { api } from "../api";
import { useNavigate } from "./Layout";
import { usePlaybook } from "./PlaybookDrawer";
import ErrorInsightCard from "./ErrorInsightCard";
import { matchErrorQueryOffline } from "../utils/errorSignatures";
import {
  useNavigationIntent,
  type NavigationIntentInput,
} from "../hooks/useNavigationIntent";
import type {
  DiagnosedIssue,
  DiagnosticProbeSummary,
  ErrorInsight,
  IssueAnalysisReport,
} from "../types";

interface GuidedStep {
  label: string;
  detail: string;
  page: string;
  intent?: NavigationIntentInput;
}

export interface SymptomWorkflow {
  id: string;
  title: string;
  subtitle: string;
  accentClass: string;
  iconBgClass: string;
  icon: React.ReactNode;
  steps: GuidedStep[];
}

export const SYMPTOM_WORKFLOWS: SymptomWorkflow[] = [
  {
    id: "slow-pc",
    title: "PC is Slow or Hot",
    subtitle: "High CPU/RAM load, thermal throttling, or heavy boot apps",
    accentClass: "text-warning",
    iconBgClass: "bg-warning/15 text-warning",
    icon: <Thermometer className="w-4 h-4" />,
    steps: [
      {
        label: "Inspect High-CPU / Memory Processes",
        detail: "Identify runaway background tasks or memory leaks",
        page: "processes",
      },
      {
        label: "Check CPU/GPU Thermals & S.M.A.R.T.",
        detail: "Verify temperatures and SSD/HDD wear indicators",
        page: "hardware",
      },
      {
        label: "Audit High-Impact Startup Apps",
        detail: "Disable non-essential autorun apps slowing boot",
        page: "startup",
      },
      {
        label: "Review Active Power Plan",
        detail: "Switch from Power Saver to Balanced or High Performance",
        page: "powerplans",
      },
    ],
  },
  {
    id: "crashed-bsod",
    title: "PC Crashed or Blue Screen",
    subtitle: "BSOD stop codes, Kernel-Power 41 reboots, or driver faults",
    accentClass: "text-danger",
    iconBgClass: "bg-danger/15 text-danger",
    icon: <Skull className="w-4 h-4" />,
    steps: [
      {
        label: "Run Root-Cause Hypothesis Engine",
        detail: "Analyze WER reports, dump config, and recent driver changes",
        page: "bsod",
        intent: { tab: "investigation" },
      },
      {
        label: "Open ±5m Correlated Crash Timeline",
        detail: "See critical events right before unexpected reboots",
        page: "crashtimeline",
      },
      {
        label: "Audit Problem or Unsigned Drivers",
        detail: "Filter kernel/device drivers by error status",
        page: "drivers",
      },
      {
        label: "Run DISM & SFC System File Repair",
        detail: "Verify and repair corrupted Windows system binaries",
        page: "quicktools",
        intent: { query: "SFC" },
      },
    ],
  },
  {
    id: "network-issues",
    title: "Internet or Wi-Fi Issues",
    subtitle: "DNS lookup failures, high latency, or dropped connections",
    accentClass: "text-accent",
    iconBgClass: "bg-accent/15 text-accent",
    icon: <Wifi className="w-4 h-4" />,
    steps: [
      {
        label: "Test Ping, Traceroute & Wi-Fi Signal",
        detail: "Isolate router vs. ISP vs. DNS latency",
        page: "network",
      },
      {
        label: "Flush Stale DNS Resolver Cache",
        detail: "Safe 2-second fix when sites fail to resolve",
        page: "quicktools",
        intent: { query: "Flush DNS", toolId: "flush_dns" },
      },
      {
        label: "Inspect Hosts File Overrides",
        detail: "Check for stale domain redirects or blocklists",
        page: "hostsfile",
      },
      {
        label: "Escalate to TCP/IP or Winsock Reset",
        detail: "Reset corrupted network stack (requires reboot)",
        page: "quicktools",
        intent: { query: "Reset" },
      },
    ],
  },
  {
    id: "disk-full",
    title: "Disk Almost Full",
    subtitle: "Low C: free space, bloated temp folders, or large files",
    accentClass: "text-success",
    iconBgClass: "bg-success/15 text-success",
    icon: <HardDrive className="w-4 h-4" />,
    steps: [
      {
        label: "Find Largest Files on Disk",
        detail: "Locate multi-gigabyte installers, ISOs, or logs",
        page: "diskanalyzer",
        intent: { tab: "largest" },
      },
      {
        label: "Run Quick Temp & Cache Tune-Up",
        detail: "Safely clear %TEMP% and Windows caches in ~60s",
        page: "quicktools",
        intent: { tab: "quicktools", query: "Clear Temp" },
      },
      {
        label: "Uninstall Unused Large Applications",
        detail: "Review large installed programs and remove unused apps",
        page: "programs",
      },
    ],
  },
  {
    id: "app-crashes",
    title: "App or Game Crashing",
    subtitle: "Desktop crashes, 0xc0000005 access violations, or GPU TDR resets",
    accentClass: "text-danger",
    iconBgClass: "bg-danger/15 text-danger",
    icon: <AppWindow className="w-4 h-4" />,
    steps: [
      {
        label: "Inspect Crashing App & Faulting DLLs",
        detail: "Correlate app crash events, faulting modules, and paths",
        page: "appinsights",
      },
      {
        label: "Check GPU Display Driver & TDR Resets",
        detail: "Inspect graphics driver status, version, and signing",
        page: "drivers",
        intent: { query: "Display" },
      },
      {
        label: "Review Application Error Events",
        detail: "Examine Event 1000 / WER crash details in Event Viewer",
        page: "eventviewer",
        intent: { severity: "Error" },
      },
      {
        label: "Verify System Runtime Libraries (SFC)",
        detail: "Repair corrupted Visual C++ or OS system DLLs",
        page: "quicktools",
        intent: { tab: "quicktools", toolId: "sfc", query: "SFC" },
      },
    ],
  },
  {
    id: "windows-update",
    title: "Windows Update / System File Errors",
    subtitle: "Stuck updates, 0x80070005 / 0x800f081f codes, or corrupted WinSxS",
    accentClass: "text-accent",
    iconBgClass: "bg-accent/15 text-accent",
    icon: <CloudDownload className="w-4 h-4" />,
    steps: [
      {
        label: "Check Windows Update History & Pending KBs",
        detail: "Inspect failed KB installations and pending updates",
        page: "windowsupdate",
      },
      {
        label: "Reset Windows Update Download Cache",
        detail: "Clear locked SoftwareDistribution files and restart BITS",
        page: "quicktools",
        intent: { tab: "quicktools", toolId: "clear_wucache", query: "clear_wucache" },
      },
      {
        label: "Repair WinSxS Component Store (DISM)",
        detail: "Restore corrupted servicing payloads from Windows Update",
        page: "quicktools",
        intent: { tab: "quicktools", toolId: "dism", query: "DISM" },
      },
      {
        label: "Run SFC System File Integrity Scan",
        detail: "Verify and repair protected Windows binaries",
        page: "quicktools",
        intent: { tab: "quicktools", toolId: "sfc", query: "SFC" },
      },
    ],
  },
];

const SAMPLE_ERROR_CHIPS = ["0x116", "0x80070005", "Event 41", "Event 10016"] as const;
const COLLAPSED_STORAGE_KEY = "aio-symptom-strip-collapsed";

function issueToErrorInsight(issue: DiagnosedIssue): ErrorInsight {
  const offline = issue.matched_error_code
    ? matchErrorQueryOffline(issue.matched_error_code)
    : null;
  return {
    code: issue.matched_error_code || issue.category,
    name: offline?.name || "Automated Remediation Plan",
    category: issue.category,
    classification:
      issue.severity === "critical"
        ? "critical"
        : issue.severity === "warning"
          ? "warning"
          : "info",
    confidence: issue.confidence,
    plain_explanation: issue.plain_explanation,
    likely_causes: offline?.likely_causes ?? [],
    is_safe_to_ignore: false,
    solutions: issue.solutions,
  };
}

function getProbePillStyle(status: DiagnosticProbeSummary["status"]): string {
  switch (status) {
    case "critical":
      return "bg-danger/15 text-danger border-danger/30";
    case "warning":
      return "bg-warning/15 text-warning border-warning/30";
    case "pass":
      return "bg-success/15 text-success border-success/30";
    default:
      return "bg-surface text-text-tertiary border-border";
  }
}

function formatProbeStatusLabel(status: DiagnosticProbeSummary["status"]): string {
  switch (status) {
    case "critical":
      return "Critical";
    case "warning":
      return "Warning";
    case "pass":
      return "Pass";
    default:
      return "Skipped";
  }
}

function SymptomTroubleshooter() {
  const navigate = useNavigate();
  const { playbook, pinIssue, pinWorkflow } = usePlaybook();
  const { intent, clearIntent } = useNavigationIntent();

  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSED_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [selectedSymptomId, setSelectedSymptomId] = useState<string | null>(null);

  // Live Issue Analysis state
  const [scanningScope, setScanningScope] = useState<string | null>(null);
  const [analysisReport, setAnalysisReport] = useState<IssueAnalysisReport | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<Set<string>>(new Set());

  // Instant Error Code Lookup state
  const [errorQuery, setErrorQuery] = useState("");
  const [submittedErrorQuery, setSubmittedErrorQuery] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [decodedInsight, setDecodedInsight] = useState<ErrorInsight | null>(null);
  const [lookupAttempted, setLookupAttempted] = useState(false);

  const errorInputRef = useRef<HTMLInputElement>(null);
  const scanSeqRef = useRef(0);
  const lookupSeqRef = useRef(0);

  const expandStrip = useCallback(() => {
    setCollapsed((prev) => {
      if (!prev) return prev;
      try {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, "false");
      } catch {}
      return false;
    });
  }, []);

  const toggleCollapsed = () => {
    const next = !collapsed;
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_STORAGE_KEY, String(next));
    } catch {}
    if (next) setSelectedSymptomId(null);
  };

  const handleRunAnalysis = useCallback(
    async (scope = "full") => {
      const seq = ++scanSeqRef.current;
      expandStrip();
      setScanningScope(scope);
      setScanError(null);
      try {
        const report = await api.diagnostics.runIssueAnalysis(scope);
        if (seq !== scanSeqRef.current) return;
        setAnalysisReport(report);
      } catch (err) {
        if (seq !== scanSeqRef.current) return;
        setScanError(
          err instanceof Error ? err.message : String(err || "Failed to scan PC")
        );
      } finally {
        if (seq === scanSeqRef.current) {
          setScanningScope(null);
        }
      }
    },
    [expandStrip]
  );

  const handleLookupError = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) return;
      const seq = ++lookupSeqRef.current;
      expandStrip();
      setErrorQuery(rawQuery);
      setSubmittedErrorQuery(trimmed);
      setLookupLoading(true);
      setLookupAttempted(true);
      try {
        const remote = await api.diagnostics.lookupErrorCode(trimmed);
        if (seq !== lookupSeqRef.current) return;
        if (remote) {
          setDecodedInsight(remote);
        } else {
          setDecodedInsight(matchErrorQueryOffline(trimmed));
        }
      } catch {
        if (seq !== lookupSeqRef.current) return;
        setDecodedInsight(matchErrorQueryOffline(trimmed));
      } finally {
        if (seq === lookupSeqRef.current) {
          setLookupLoading(false);
        }
      }
    },
    [expandStrip]
  );

  // Respond to Command Palette intents ("scan-pc" / "decode-error")
  useEffect(() => {
    if (!intent || intent.targetPage !== "dashboard") return;
    if (intent.toolId === "scan-pc") {
      clearIntent(intent.nonce);
      void handleRunAnalysis("full");
    } else if (intent.toolId === "decode-error") {
      const initialQuery = intent.query;
      clearIntent(intent.nonce);
      expandStrip();
      if (initialQuery) {
        void handleLookupError(initialQuery);
      }
      window.setTimeout(() => {
        errorInputRef.current?.focus();
      }, 0);
    }
  }, [intent, clearIntent, expandStrip, handleLookupError, handleRunAnalysis]);

  const activeWorkflow = SYMPTOM_WORKFLOWS.find((w) => w.id === selectedSymptomId) ?? null;

  const handleStepClick = (step: GuidedStep) => {
    if (step.intent) {
      navigate(step.page, step.intent);
    } else {
      navigate(step.page);
    }
  };

  const toggleEvidenceExpanded = (issueId: string) => {
    setExpandedEvidenceIds((prev) => {
      const next = new Set(prev);
      if (next.has(issueId)) {
        next.delete(issueId);
      } else {
        next.add(issueId);
      }
      return next;
    });
  };

  const verdictStyle =
    analysisReport?.health_verdict === "critical_issues"
      ? "bg-danger/10 border-danger/30 text-danger"
      : analysisReport?.health_verdict === "attention_needed"
        ? "bg-warning/10 border-warning/30 text-warning"
        : "bg-success/10 border-success/30 text-success";

  const verdictLabel =
    analysisReport?.health_verdict === "critical_issues"
      ? "Critical Issues Detected"
      : analysisReport?.health_verdict === "attention_needed"
        ? "Attention Needed"
        : "System Healthy";

  return (
    <section aria-label="Guided troubleshooting workflows" className="glass-panel p-4">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-accent/15 text-accent shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[13px] font-semibold text-text-primary">
              What issue are you solving?
            </h2>
            <p className="text-[11px] text-text-tertiary">
              Run a live automated PC diagnosis, decode any Windows error code, or follow a guided workflow
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={scanningScope !== null}
            onClick={() => void handleRunAnalysis("full")}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold
                       bg-accent text-on-accent hover:bg-accent/90 disabled:opacity-60
                       shadow-sm transition-all"
          >
            {scanningScope !== null ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Scanning PC...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>Scan My PC</span>
              </>
            )}
          </button>

          <button
            type="button"
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand guided troubleshooter" : "Collapse guided troubleshooter"}
            onClick={toggleCollapsed}
            className="flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-medium
                       text-text-tertiary hover:text-text-primary hover:bg-surface-hover
                       border border-transparent hover:border-border transition-all"
          >
            <span>{collapsed ? "Show Workflows" : "Hide"}</span>
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="mt-3.5 flex flex-col gap-3.5 animate-fade-in">
          {/* Live Scanning Progress Banner */}
          {scanningScope !== null && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-3 p-3.5 rounded-xl bg-accent/10 border border-accent/25 animate-fade-in"
            >
              <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-[12.5px] font-semibold text-text-primary">
                  Running live PC diagnostic probes ({scanningScope === "full" ? "Full System Scan" : scanningScope})...
                </p>
                <p className="text-[11px] text-text-tertiary">
                  Correlating CPU/RAM telemetry, S.M.A.R.T. health, device drivers, crash dumps, and filtered Windows Event Logs
                </p>
              </div>
            </div>
          )}

          {/* Scan Error Banner */}
          {scanError && scanningScope === null && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 p-3 rounded-xl bg-danger/10 border border-danger/25 text-[12px] text-danger"
            >
              <span>Diagnostic scan failed: {scanError}</span>
              <button
                type="button"
                onClick={() => setScanError(null)}
                aria-label="Dismiss scan error"
                className="p-1 rounded hover:bg-danger/15"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Live Issue Analysis Report */}
          {analysisReport && scanningScope === null && (
            <div
              role="region"
              aria-label="Issue Analysis Report"
              className="rounded-xl bg-surface/90 border border-border p-4 flex flex-col gap-3.5 animate-fade-in"
            >
              {/* Verdict Banner */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl border ${verdictStyle}`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {analysisReport.health_verdict === "healthy" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider">
                        {verdictLabel}
                      </span>
                      {analysisReport.benign_noise_filtered > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-medium bg-success/15 text-success border border-success/30">
                          <ShieldCheck className="w-3 h-3" />
                          Filtered {analysisReport.benign_noise_filtered} harmless OS background{" "}
                          {analysisReport.benign_noise_filtered === 1 ? "warning" : "warnings"}
                        </span>
                      )}
                    </div>
                    <p className="text-[12.5px] font-semibold text-text-primary mt-0.5">
                      {analysisReport.headline}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setAnalysisReport(null)}
                  aria-label="Close analysis report"
                  className="flex items-center justify-center w-6 h-6 rounded-md text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-colors shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Probe Status Pills */}
              {analysisReport.probes.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5" aria-label="Subsystem probe results">
                  {analysisReport.probes.map((probe) => (
                    <span
                      key={probe.probe_id}
                      title={probe.summary}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${getProbePillStyle(probe.status)}`}
                    >
                      <span>{probe.label}:</span>
                      <span className="font-semibold">{formatProbeStatusLabel(probe.status)}</span>
                    </span>
                  ))}
                </div>
              )}

              {/* Detected Issues */}
              {analysisReport.issues.length === 0 ? (
                <div className="flex items-center gap-2.5 p-3 rounded-lg bg-success/5 border border-success/20 text-[12px] text-text-secondary">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                  <span>
                    All automated checks passed cleanly — no actionable errors, failing drivers, or critical bottlenecks found.
                  </span>
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  {analysisReport.issues.map((issue) => {
                    const isPinned = playbook?.id === issue.id;
                    const isEvidenceExpanded = expandedEvidenceIds.has(issue.id);
                    const visibleEvidence = isEvidenceExpanded
                      ? issue.evidence
                      : issue.evidence.slice(0, 3);
                    const severityBadge =
                      issue.severity === "critical"
                        ? "bg-danger/15 text-danger border-danger/30"
                        : issue.severity === "warning"
                          ? "bg-warning/15 text-warning border-warning/30"
                          : "bg-accent/15 text-accent border-accent/30";

                    return (
                      <div
                        key={issue.id}
                        className="rounded-xl bg-bg-base/60 border border-border p-3.5 flex flex-col gap-2.5"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${severityBadge}`}
                              >
                                {issue.severity}
                              </span>
                              <span className="text-[11px] font-medium text-text-tertiary">
                                {issue.category} · {issue.confidence} Confidence
                              </span>
                            </div>
                            <h3 className="text-[13px] font-semibold text-text-primary mt-1">
                              {issue.title}
                            </h3>
                          </div>

                          <button
                            type="button"
                            onClick={() => pinIssue(issue)}
                            className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-semibold border transition-all shrink-0 ${
                              isPinned
                                ? "bg-accent/15 text-accent border-accent/35"
                                : "bg-surface border-border text-text-secondary hover:text-accent hover:border-accent/35"
                            }`}
                          >
                            {isPinned ? (
                              <>
                                <BookmarkCheck className="w-3.5 h-3.5" />
                                <span>Pinned to Playbook</span>
                              </>
                            ) : (
                              <>
                                <BookmarkPlus className="w-3.5 h-3.5" />
                                <span>Pin to Playbook</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Evidence on this PC */}
                        {issue.evidence.length > 0 && (
                          <div className="rounded-lg bg-surface/70 border border-border/80 px-3 py-2">
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary">
                                Evidence From This PC
                              </span>
                              {issue.evidence.length > 3 && (
                                <button
                                  type="button"
                                  onClick={() => toggleEvidenceExpanded(issue.id)}
                                  className="text-[10.5px] font-medium text-accent hover:underline"
                                >
                                  {isEvidenceExpanded
                                    ? "Show fewer"
                                    : `Show all ${issue.evidence.length} items`}
                                </button>
                              )}
                            </div>
                            <ul className="space-y-0.5">
                              {visibleEvidence.map((item, i) => (
                                <li
                                  key={i}
                                  className="text-[11px] font-mono text-text-secondary flex items-start gap-1.5"
                                >
                                  <span className="text-accent shrink-0">›</span>
                                  <span className="break-words">{item}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {/* Embedded ErrorInsightCard with plain explanation & 1-click solutions */}
                        <ErrorInsightCard insight={issueToErrorInsight(issue)} compact />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Instant Error Code / Event Decoder Bar */}
          <div className="rounded-xl bg-surface/65 border border-border p-3 flex flex-col gap-2.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleLookupError(errorQuery);
              }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <div className="relative flex-1 flex items-center">
                <Search className="w-3.5 h-3.5 text-text-tertiary absolute left-3 pointer-events-none" />
                <input
                  ref={errorInputRef}
                  type="text"
                  value={errorQuery}
                  onChange={(e) => setErrorQuery(e.target.value)}
                  aria-label="Error code or event lookup"
                  placeholder="Paste error code or event (e.g. 0x116, 0x80070005, Event 10016, Code 43)..."
                  className="w-full h-8 pl-8 pr-8 rounded-lg bg-bg-base border border-border text-[12px] text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent/50 transition-colors"
                />
                {(errorQuery || lookupAttempted) && (
                  <button
                    type="button"
                    aria-label="Clear error lookup"
                    onClick={() => {
                      setErrorQuery("");
                      setSubmittedErrorQuery("");
                      setDecodedInsight(null);
                      setLookupAttempted(false);
                    }}
                    className="absolute right-2 flex items-center justify-center w-5 h-5 rounded text-text-tertiary hover:text-text-primary"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={lookupLoading || !errorQuery.trim()}
                className="inline-flex items-center justify-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-semibold
                           bg-accent/15 text-accent border border-accent/30 hover:bg-accent hover:text-on-accent
                           disabled:opacity-50 transition-all shrink-0"
              >
                {lookupLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Analyze Error</span>
              </button>
            </form>

            {/* Quick Sample Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-medium text-text-tertiary mr-0.5">
                Understand any error:
              </span>
              {SAMPLE_ERROR_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => void handleLookupError(chip)}
                  className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-bg-base/80 border border-border text-text-secondary hover:text-accent hover:border-accent/40 transition-colors"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Decoded Error Result or Empty Fallback */}
            {lookupAttempted && !lookupLoading && (
              <div className="pt-1 animate-fade-in">
                {decodedInsight ? (
                  <ErrorInsightCard insight={decodedInsight} />
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-bg-base/70 border border-border">
                    <div className="flex items-center gap-2 text-[12px] text-text-secondary">
                      <FileText className="w-4 h-4 text-accent shrink-0" />
                      <span>
                        No exact signature match for{" "}
                        <span className="font-mono font-semibold text-text-primary">
                          "{submittedErrorQuery}"
                        </span>{" "}
                        — try searching Event Viewer for matching log entries.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        navigate("eventviewer", { query: submittedErrorQuery })
                      }
                      className="inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-semibold bg-accent/15 text-accent border border-accent/30 hover:bg-accent hover:text-on-accent transition-all shrink-0"
                    >
                      <span>Search Event Viewer</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 6 Guided Symptom Workflow Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {SYMPTOM_WORKFLOWS.map((workflow) => {
              const isSelected = selectedSymptomId === workflow.id;
              return (
                <button
                  key={workflow.id}
                  type="button"
                  aria-expanded={isSelected}
                  onClick={() =>
                    setSelectedSymptomId((prev) => (prev === workflow.id ? null : workflow.id))
                  }
                  className={`flex items-start gap-3 p-3 rounded-xl text-left border transition-all duration-150
                    ${
                      isSelected
                        ? "bg-surface-hover border-accent/40 ring-1 ring-accent/20"
                        : "bg-surface/60 border-border hover:bg-surface-hover hover:border-border-hover"
                    }`}
                >
                  <div
                    className={`flex items-center justify-center w-8 h-8 rounded-lg shrink-0 mt-0.5 ${workflow.iconBgClass}`}
                  >
                    {workflow.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12.5px] font-semibold text-text-primary truncate">
                        {workflow.title}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-text-tertiary shrink-0 transition-transform duration-150 ${
                          isSelected ? "rotate-180 text-accent" : ""
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-text-tertiary leading-snug mt-0.5 line-clamp-2">
                      {workflow.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Expanded Symptom Workflow Sequence */}
          {activeWorkflow && (
            <div className="rounded-xl bg-surface border border-border p-3.5 animate-fade-in">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary block">
                    Recommended Diagnostic Sequence — {activeWorkflow.title}
                  </span>
                  <span className="text-[10.5px] text-text-tertiary">
                    Ordered least disruptive → deepest fix
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={scanningScope !== null}
                    onClick={() => void handleRunAnalysis(activeWorkflow.id)}
                    className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold
                               bg-accent/15 text-accent border border-accent/30 hover:bg-accent hover:text-on-accent
                               disabled:opacity-60 transition-all"
                  >
                    {scanningScope === activeWorkflow.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Play className="w-3 h-3" />
                    )}
                    <span>Run Live Automated Check</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => pinWorkflow(activeWorkflow)}
                    className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-medium border transition-all ${
                      playbook?.id === activeWorkflow.id
                        ? "bg-accent/15 text-accent border-accent/35"
                        : "bg-bg-base/70 border-border text-text-secondary hover:text-accent hover:border-accent/35"
                    }`}
                  >
                    {playbook?.id === activeWorkflow.id ? (
                      <>
                        <BookmarkCheck className="w-3 h-3" />
                        <span>Pinned to Playbook</span>
                      </>
                    ) : (
                      <>
                        <BookmarkPlus className="w-3 h-3" />
                        <span>Pin to Playbook</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {activeWorkflow.steps.map((step, idx) => (
                  <button
                    key={step.label}
                    type="button"
                    onClick={() => handleStepClick(step)}
                    className="flex items-center gap-3 p-2.5 rounded-lg bg-bg-base/60 border border-border
                               hover:border-accent/30 hover:bg-surface-hover text-left group transition-all"
                  >
                    <span className="flex items-center justify-center w-5 h-5 rounded-full bg-accent/15 text-accent text-[10.5px] font-bold shrink-0">
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <span className="text-[12px] font-medium text-text-primary group-hover:text-accent transition-colors block truncate">
                        {step.label}
                      </span>
                      <span className="text-[10.5px] text-text-tertiary block truncate">
                        {step.detail}
                      </span>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-text-tertiary group-hover:text-accent group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export default React.memo(SymptomTroubleshooter);
