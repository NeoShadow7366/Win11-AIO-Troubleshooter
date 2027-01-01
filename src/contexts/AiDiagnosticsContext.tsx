import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api } from "../api";
import { loadSettings, useSettings } from "../hooks/useSettings";
import type {
  AiDiagnosticReport,
  AiFinding,
  AiFollowupResponse,
  AiFollowupTurn,
  AiProgressEvent,
  AiProviderKind,
  AiScanConfig,
  AiScanHistorySummary,
  AiScanMode,
  FiredAlert,
  LocalAiStatus,
  MutedPatternEntry,
  PullProgressEvent,
} from "../types";

export const SMART_ALERT_HISTORY_KEY = "smart_alert_history";
export const AI_ALERT_DEDUP_WINDOW_MS = 30 * 60 * 1000;
const MAX_SMART_ALERT_HISTORY = 50;
const MAX_FOLLOWUP_MESSAGES = 12; // 6 user/assistant turns

function toEpochMs(ts: number): number {
  return ts > 1e12 ? ts : ts * 1000;
}

function readSmartAlertHistory(): FiredAlert[] {
  try {
    const raw = localStorage.getItem(SMART_ALERT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FiredAlert[]) : [];
  } catch {
    return [];
  }
}

export function isMirrorEligibleFinding(finding: AiFinding): boolean {
  return (
    finding.severity === "critical" ||
    (finding.severity === "warning" && finding.confidence === "High")
  );
}

/**
 * Mirrors qualifying AI Diagnostics findings (`critical` or `High`-confidence `warning`)
 * into `localStorage["smart_alert_history"]` when opted in, deduplicating over a 30-minute
 * window by `rule_id === "ai:" + finding.pattern_key`.
 */
export function mirrorFindingsToSmartAlerts(
  report: AiDiagnosticReport,
  mirrorEnabled: boolean,
  nowMs: number = Date.now()
): FiredAlert[] {
  if (!mirrorEnabled) return [];

  const existing = readSmartAlertHistory();
  const nowSec = Math.floor(nowMs / 1000);
  const newlyMirrored: FiredAlert[] = [];

  for (const finding of report.findings) {
    if (!isMirrorEligibleFinding(finding)) continue;

    const ruleId = `ai:${finding.pattern_key}`;
    const isDuplicateInExisting = existing.some(
      (alert) =>
        alert.rule_id === ruleId &&
        nowMs - toEpochMs(alert.timestamp) < AI_ALERT_DEDUP_WINDOW_MS
    );
    const isDuplicateInBatch = newlyMirrored.some(
      (alert) => alert.rule_id === ruleId
    );
    if (isDuplicateInExisting || isDuplicateInBatch) continue;

    newlyMirrored.push({
      rule_id: ruleId,
      category: "ai_diagnostics",
      severity: finding.severity === "critical" ? "critical" : "warning",
      title: finding.title,
      message: finding.explanation,
      timestamp: nowSec,
      value: report.deterministic_stats.health_score,
      threshold: 0,
      source: "ai_diagnostics",
      confidence: finding.confidence,
      finding_id: finding.id,
      scan_id: report.scan_id,
    });
  }

  if (newlyMirrored.length > 0) {
    try {
      const updated = [...newlyMirrored, ...existing].slice(
        0,
        MAX_SMART_ALERT_HISTORY
      );
      localStorage.setItem(SMART_ALERT_HISTORY_KEY, JSON.stringify(updated));
      window.dispatchEvent(new Event("smart-alerts-history-changed"));
    } catch {
      /* ignore storage quota / test sandbox errors */
    }
  }

  return newlyMirrored;
}

export const CANONICAL_AI_SCAN_STEPS: ReadonlyArray<{
  step_index: number;
  step_id: string;
  title: string;
}> = [
  { step_index: 1, step_id: "hardware_resources", title: "Hardware, RAM, GPU & Disk Health" },
  { step_index: 2, step_id: "health_score", title: "System Health Score & Power State" },
  { step_index: 3, step_id: "crash_reliability", title: "BSOD Minidumps & Reliability History" },
  { step_index: 4, step_id: "event_logs", title: "Deduplicated Event Logs (Noise Filtered)" },
  { step_index: 5, step_id: "security_posture", title: "Defender, Firewall, Ports & Security Audit" },
  { step_index: 6, step_id: "scrubber", title: "PII Redaction & Token-Budgeted Dossier" },
  { step_index: 7, step_id: "llm_inference", title: "Local AI Reasoning" },
  { step_index: 8, step_id: "validation", title: "Evidence Citation & Safety Guardrail Validation" },
];

export interface RunScanOptions {
  mode?: AiScanMode;
  deterministicOnly?: boolean;
  providerKind?: AiProviderKind;
  endpoint?: string;
  model?: string;
  autoStartOllama?: boolean;
}

export interface AiDiagnosticsContextValue {
  localAiStatus: LocalAiStatus | null;
  detectingLocalAi: boolean;
  installingOllama: boolean;
  startingOllama: boolean;
  pullingModel: string | null;
  pullProgress: PullProgressEvent | null;
  isScanning: boolean;
  scanStartedAt: number | null;
  scanMode: AiScanMode;
  setScanMode: (mode: AiScanMode) => void;
  scanProgress: AiProgressEvent[];
  currentStep: AiProgressEvent | null;
  currentReport: AiDiagnosticReport | null;
  setCurrentReport: (report: AiDiagnosticReport | null) => void;
  history: AiScanHistorySummary[];
  mutedPatterns: MutedPatternEntry[];
  followupHistory: Record<string, AiFollowupTurn[]>;
  askingFollowup: boolean;
  pendingFollowupQuestion: string | null;
  error: string | null;
  clearError: () => void;
  refreshLocalAi: (
    providerKind?: AiProviderKind,
    endpoint?: string
  ) => Promise<LocalAiStatus | null>;
  installOllama: () => Promise<LocalAiStatus | null>;
  startOllamaService: (endpoint?: string) => Promise<LocalAiStatus | null>;
  pullModel: (model: string, endpoint?: string) => Promise<boolean>;
  cancelPull: () => Promise<void>;
  runScan: (options?: RunScanOptions) => Promise<AiDiagnosticReport | null>;
  cancelScan: () => Promise<void>;
  loadHistory: () => Promise<AiScanHistorySummary[]>;
  loadReport: (scanId: string) => Promise<AiDiagnosticReport | null>;
  clearHistory: () => Promise<void>;
  loadMutedPatterns: () => Promise<MutedPatternEntry[]>;
  mutePattern: (patternKey: string, title: string) => Promise<void>;
  unmutePattern: (patternKey: string) => Promise<void>;
  askFollowup: (
    scanId: string,
    question: string
  ) => Promise<AiFollowupResponse | null>;
}

const NOOP_ASYNC_NULL = async () => null;
const NOOP_ASYNC_VOID = async () => {};
const NOOP_ASYNC_ARR = async () => [];

export const AiDiagnosticsContext = createContext<AiDiagnosticsContextValue>({
  localAiStatus: null,
  detectingLocalAi: false,
  installingOllama: false,
  startingOllama: false,
  pullingModel: null,
  pullProgress: null,
  isScanning: false,
  scanStartedAt: null,
  scanMode: "quick",
  setScanMode: () => {},
  scanProgress: [],
  currentStep: null,
  currentReport: null,
  setCurrentReport: () => {},
  history: [],
  mutedPatterns: [],
  followupHistory: {},
  askingFollowup: false,
  pendingFollowupQuestion: null,
  error: null,
  clearError: () => {},
  refreshLocalAi: NOOP_ASYNC_NULL,
  installOllama: NOOP_ASYNC_NULL,
  startOllamaService: NOOP_ASYNC_NULL,
  pullModel: async () => false,
  cancelPull: NOOP_ASYNC_VOID,
  runScan: NOOP_ASYNC_NULL,
  cancelScan: NOOP_ASYNC_VOID,
  loadHistory: NOOP_ASYNC_ARR,
  loadReport: NOOP_ASYNC_NULL,
  clearHistory: NOOP_ASYNC_VOID,
  loadMutedPatterns: NOOP_ASYNC_ARR,
  mutePattern: NOOP_ASYNC_VOID,
  unmutePattern: NOOP_ASYNC_VOID,
  askFollowup: NOOP_ASYNC_NULL,
});

export function useAiDiagnostics(): AiDiagnosticsContextValue {
  return useContext(AiDiagnosticsContext);
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string") return err;
  return "An unexpected error occurred.";
}

export function AiDiagnosticsProvider({ children }: { children: ReactNode }) {
  const settings = useSettings();
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const [localAiStatus, setLocalAiStatus] = useState<LocalAiStatus | null>(null);
  const [detectingLocalAi, setDetectingLocalAi] = useState(false);
  const [installingOllama, setInstallingOllama] = useState(false);
  const [startingOllama, setStartingOllama] = useState(false);
  const [pullingModel, setPullingModel] = useState<string | null>(null);
  const [pullProgress, setPullProgress] = useState<PullProgressEvent | null>(
    null
  );
  const [isScanning, setIsScanning] = useState(false);
  const [scanStartedAt, setScanStartedAt] = useState<number | null>(null);
  const [scanMode, setScanMode] = useState<AiScanMode>("quick");
  const [scanProgress, setScanProgress] = useState<AiProgressEvent[]>([]);
  const [currentStep, setCurrentStep] = useState<AiProgressEvent | null>(null);
  const [currentReport, setCurrentReport] = useState<AiDiagnosticReport | null>(
    null
  );
  const [history, setHistory] = useState<AiScanHistorySummary[]>([]);
  const [mutedPatterns, setMutedPatterns] = useState<MutedPatternEntry[]>([]);
  const [followupHistory, setFollowupHistory] = useState<
    Record<string, AiFollowupTurn[]>
  >({});
  const [askingFollowup, setAskingFollowup] = useState(false);
  const [pendingFollowupQuestion, setPendingFollowupQuestion] = useState<
    string | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  const clearError = useCallback(() => setError(null), []);

  const loadHistory = useCallback(async (): Promise<AiScanHistorySummary[]> => {
    const fn = api?.aiDiagnostics?.getAiScanHistory;
    if (typeof fn !== "function") return [];
    try {
      const items = await fn();
      if (mountedRef.current) setHistory(items);
      return items;
    } catch {
      return [];
    }
  }, []);

  const loadMutedPatterns = useCallback(async (): Promise<
    MutedPatternEntry[]
  > => {
    const fn = api?.aiDiagnostics?.getMutedPatterns;
    if (typeof fn !== "function") return [];
    try {
      const patterns = await fn();
      if (mountedRef.current) setMutedPatterns(patterns);
      return patterns;
    } catch {
      return [];
    }
  }, []);

  // Only hydrate history & muted patterns when opted-in and API is available.
  useEffect(() => {
    if (!settings.aiDiagnosticsEnabled || !settings.aiConsentAccepted) return;
    if (!api?.aiDiagnostics) return;

    void loadHistory();
    void loadMutedPatterns();
  }, [
    settings.aiDiagnosticsEnabled,
    settings.aiConsentAccepted,
    loadHistory,
    loadMutedPatterns,
  ]);

  const refreshLocalAi = useCallback(
    async (
      providerKind?: AiProviderKind,
      endpoint?: string
    ): Promise<LocalAiStatus | null> => {
      const fn = api?.aiDiagnostics?.detectLocalAi;
      if (typeof fn !== "function") return null;

      const latest = loadSettings();
      const targetProvider = providerKind ?? latest.aiProviderKind;
      const targetEndpoint = endpoint ?? latest.aiEndpoint;

      setDetectingLocalAi(true);
      setError(null);
      try {
        const status = await fn(targetProvider, targetEndpoint);
        if (mountedRef.current) setLocalAiStatus(status);
        return status;
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
        return null;
      } finally {
        if (mountedRef.current) setDetectingLocalAi(false);
      }
    },
    []
  );

  const installOllama = useCallback(async (): Promise<LocalAiStatus | null> => {
    const fn = api?.aiDiagnostics?.installOllama;
    if (typeof fn !== "function") return null;

    setInstallingOllama(true);
    setError(null);
    try {
      const status = await fn();
      if (mountedRef.current) setLocalAiStatus(status);
      return status;
    } catch (err) {
      if (mountedRef.current) setError(getErrorMessage(err));
      return null;
    } finally {
      if (mountedRef.current) setInstallingOllama(false);
    }
  }, []);

  const startOllamaService = useCallback(
    async (endpoint?: string): Promise<LocalAiStatus | null> => {
      const fn = api?.aiDiagnostics?.startOllamaService;
      if (typeof fn !== "function") return null;

      const latest = loadSettings();
      setStartingOllama(true);
      setError(null);
      try {
        const status = await fn(endpoint ?? latest.aiEndpoint);
        if (mountedRef.current) setLocalAiStatus(status);
        return status;
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
        return null;
      } finally {
        if (mountedRef.current) setStartingOllama(false);
      }
    },
    []
  );

  const pullModel = useCallback(
    async (model: string, endpoint?: string): Promise<boolean> => {
      const fn = api?.aiDiagnostics?.pullOllamaModel;
      if (typeof fn !== "function") return false;

      const latest = loadSettings();
      const targetEndpoint = endpoint ?? latest.aiEndpoint;

      setPullingModel(model);
      setPullProgress({
        model,
        status: "Starting download...",
        completed: null,
        total: null,
        percent: 0,
        done: false,
        error: null,
      });
      setError(null);

      try {
        await fn(targetEndpoint, model, (evt) => {
          if (mountedRef.current) setPullProgress(evt);
        });
        await refreshLocalAi(latest.aiProviderKind, targetEndpoint);
        return true;
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
        return false;
      } finally {
        if (mountedRef.current) setPullingModel(null);
      }
    },
    [refreshLocalAi]
  );

  const cancelPull = useCallback(async (): Promise<void> => {
    const fn = api?.aiDiagnostics?.cancelOllamaPull;
    if (typeof fn !== "function") return;
    try {
      await fn();
    } catch {
      /* ignore cancel race */
    } finally {
      if (mountedRef.current) setPullingModel(null);
    }
  }, []);

  const runScan = useCallback(
    async (options: RunScanOptions = {}): Promise<AiDiagnosticReport | null> => {
      const fn = api?.aiDiagnostics?.runAiDiagnosticScan;
      if (typeof fn !== "function") return null;

      const latest = loadSettings();
      const mode = options.mode ?? scanMode;
      const config: AiScanConfig = {
        mode,
        provider_kind: options.providerKind ?? latest.aiProviderKind,
        endpoint: options.endpoint ?? latest.aiEndpoint,
        model: options.model ?? latest.aiSelectedModel,
        auto_start_ollama: options.autoStartOllama ?? latest.aiAutoStartOllama,
        deterministic_only: options.deterministicOnly ?? false,
      };

      setScanMode(mode);
      setIsScanning(true);
      setScanStartedAt(Date.now());
      setScanProgress([]);
      setCurrentStep(null);
      setError(null);

      try {
        const report = await fn(config, (evt) => {
          if (!mountedRef.current) return;
          setCurrentStep(evt);
          setScanProgress((prev) => {
            const idx = prev.findIndex((p) => p.step_index === evt.step_index);
            if (idx === -1) {
              return [...prev, evt].sort((a, b) => a.step_index - b.step_index);
            }
            const next = [...prev];
            next[idx] = evt;
            return next;
          });
        });

        if (!mountedRef.current) return report;
        setCurrentReport(report);

        const freshSettings = loadSettings();
        mirrorFindingsToSmartAlerts(report, freshSettings.aiMirrorToSmartAlerts);
        void loadHistory();

        return report;
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
        return null;
      } finally {
        if (mountedRef.current) {
          setIsScanning(false);
          setScanStartedAt(null);
        }
      }
    },
    [scanMode, loadHistory]
  );

  const cancelScan = useCallback(async (): Promise<void> => {
    const fn = api?.aiDiagnostics?.cancelAiDiagnosticScan;
    if (typeof fn !== "function") return;
    try {
      await fn();
    } catch {
      /* ignore cancel race */
    }
  }, []);

  const loadReport = useCallback(
    async (scanId: string): Promise<AiDiagnosticReport | null> => {
      const fn = api?.aiDiagnostics?.getAiScanReport;
      if (typeof fn !== "function") return null;
      setError(null);
      try {
        const report = await fn(scanId);
        if (mountedRef.current) setCurrentReport(report);
        return report;
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
        return null;
      }
    },
    []
  );

  const clearHistory = useCallback(async (): Promise<void> => {
    const fn = api?.aiDiagnostics?.clearAiHistory;
    if (typeof fn !== "function") return;
    setError(null);
    try {
      await fn();
      if (mountedRef.current) {
        setHistory([]);
        setCurrentReport(null);
        setFollowupHistory({});
      }
    } catch (err) {
      if (mountedRef.current) setError(getErrorMessage(err));
    }
  }, []);

  const mutePattern = useCallback(
    async (patternKey: string, title: string): Promise<void> => {
      const fn = api?.aiDiagnostics?.muteAiPattern;
      if (typeof fn !== "function") return;
      try {
        const updated = await fn(patternKey, title);
        if (!mountedRef.current) return;
        setMutedPatterns(updated);
        setCurrentReport((prev) => {
          if (!prev) return prev;
          const remaining = prev.findings.filter(
            (f) => f.pattern_key !== patternKey
          );
          const removedCount = prev.findings.length - remaining.length;
          return {
            ...prev,
            findings: remaining,
            muted_count: prev.muted_count + removedCount,
          };
        });
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
      }
    },
    []
  );

  const unmutePattern = useCallback(
    async (patternKey: string): Promise<void> => {
      const fn = api?.aiDiagnostics?.unmuteAiPattern;
      if (typeof fn !== "function") return;
      try {
        const updated = await fn(patternKey);
        if (mountedRef.current) setMutedPatterns(updated);
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
      }
    },
    []
  );

  const askFollowup = useCallback(
    async (
      scanId: string,
      question: string
    ): Promise<AiFollowupResponse | null> => {
      const fn = api?.aiDiagnostics?.askAiFollowup;
      if (typeof fn !== "function") return null;

      const trimmed = question.trim();
      if (!trimmed) return null;

      const latest = loadSettings();
      const priorTurns = followupHistory[scanId] ?? [];
      if (priorTurns.length >= MAX_FOLLOWUP_MESSAGES) {
        setError("Follow-up limit reached (max 6 turns per scan).");
        return null;
      }

      setAskingFollowup(true);
      setPendingFollowupQuestion(trimmed);
      setError(null);
      try {
        const response = await fn(
          scanId,
          latest.aiProviderKind,
          latest.aiEndpoint,
          latest.aiSelectedModel,
          trimmed,
          priorTurns
        );
        if (mountedRef.current) {
          setFollowupHistory((prev) => {
            const existing = prev[scanId] ?? [];
            const combined: AiFollowupTurn[] = [
              ...existing,
              { role: "user", content: trimmed },
              { role: "assistant", content: response.answer },
            ];
            const nextTurns = combined.slice(-MAX_FOLLOWUP_MESSAGES);
            return { ...prev, [scanId]: nextTurns };
          });
        }
        return response;
      } catch (err) {
        if (mountedRef.current) setError(getErrorMessage(err));
        return null;
      } finally {
        if (mountedRef.current) {
          setAskingFollowup(false);
          setPendingFollowupQuestion(null);
        }
      }
    },
    [followupHistory]
  );

  const value = useMemo<AiDiagnosticsContextValue>(
    () => ({
      localAiStatus,
      detectingLocalAi,
      installingOllama,
      startingOllama,
      pullingModel,
      pullProgress,
      isScanning,
      scanStartedAt,
      scanMode,
      setScanMode,
      scanProgress,
      currentStep,
      currentReport,
      setCurrentReport,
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
      pullModel,
      cancelPull,
      runScan,
      cancelScan,
      loadHistory,
      loadReport,
      clearHistory,
      loadMutedPatterns,
      mutePattern,
      unmutePattern,
      askFollowup,
    }),
    [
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
      currentStep,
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
      pullModel,
      cancelPull,
      runScan,
      cancelScan,
      loadHistory,
      loadReport,
      clearHistory,
      loadMutedPatterns,
      mutePattern,
      unmutePattern,
      askFollowup,
    ]
  );

  return (
    <AiDiagnosticsContext.Provider value={value}>
      {children}
    </AiDiagnosticsContext.Provider>
  );
}
