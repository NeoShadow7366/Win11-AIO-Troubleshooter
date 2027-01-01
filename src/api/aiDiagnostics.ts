import { Channel } from "@tauri-apps/api/core";
import {
  invokeTyped,
  TIMEOUT_DEFAULT_MS,
  TIMEOUT_HEAVY_MS,
  TIMEOUT_UNBOUNDED_MS,
  type RequestOptions,
} from "./client";
import type {
  AiDiagnosticReport,
  AiFollowupResponse,
  AiFollowupTurn,
  AiProgressEvent,
  AiProviderKind,
  AiScanConfig,
  AiScanHistorySummary,
  LocalAiStatus,
  MutedPatternEntry,
  PullProgressEvent,
} from "../types";

export const aiDiagnosticsApi = {
  detectLocalAi: (
    providerKind: AiProviderKind,
    endpoint: string,
    opts?: RequestOptions
  ) =>
    invokeTyped<LocalAiStatus>(
      "detect_local_ai",
      { providerKind, endpoint },
      { timeoutMs: TIMEOUT_DEFAULT_MS, ...opts }
    ),

  installOllama: (opts?: RequestOptions) =>
    invokeTyped<LocalAiStatus>(
      "install_ollama",
      undefined,
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    ),

  startOllamaService: (endpoint: string, opts?: RequestOptions) =>
    invokeTyped<LocalAiStatus>(
      "start_ollama_service",
      { endpoint },
      { timeoutMs: TIMEOUT_DEFAULT_MS, ...opts }
    ),

  pullOllamaModel: (
    endpoint: string,
    model: string,
    onProgress: (evt: PullProgressEvent) => void,
    opts?: RequestOptions
  ) => {
    const channel = new Channel<PullProgressEvent>();
    channel.onmessage = onProgress;
    return invokeTyped<void>(
      "pull_ollama_model",
      { endpoint, model, onProgress: channel },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    );
  },

  cancelOllamaPull: (opts?: RequestOptions) =>
    invokeTyped<void>("cancel_ollama_pull", undefined, opts),

  runAiDiagnosticScan: (
    config: AiScanConfig,
    onProgress: (evt: AiProgressEvent) => void,
    opts?: RequestOptions
  ) => {
    const channel = new Channel<AiProgressEvent>();
    channel.onmessage = onProgress;
    return invokeTyped<AiDiagnosticReport>(
      "run_ai_diagnostic_scan",
      { config, onProgress: channel },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    );
  },

  cancelAiDiagnosticScan: (opts?: RequestOptions) =>
    invokeTyped<void>("cancel_ai_diagnostic_scan", undefined, opts),

  askAiFollowup: (
    scanId: string,
    providerKind: AiProviderKind,
    endpoint: string,
    model: string,
    question: string,
    history: AiFollowupTurn[],
    opts?: RequestOptions
  ) =>
    invokeTyped<AiFollowupResponse>(
      "ask_ai_followup",
      { scanId, providerKind, endpoint, model, question, history },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  getAiScanHistory: (opts?: RequestOptions) =>
    invokeTyped<AiScanHistorySummary[]>("get_ai_scan_history", undefined, opts),

  getAiScanReport: (scanId: string, opts?: RequestOptions) =>
    invokeTyped<AiDiagnosticReport>("get_ai_scan_report", { scanId }, opts),

  clearAiHistory: (opts?: RequestOptions) =>
    invokeTyped<void>("clear_ai_history", undefined, opts),

  getMutedPatterns: (opts?: RequestOptions) =>
    invokeTyped<MutedPatternEntry[]>("get_muted_patterns", undefined, opts),

  muteAiPattern: (patternKey: string, title: string, opts?: RequestOptions) =>
    invokeTyped<MutedPatternEntry[]>(
      "mute_ai_pattern",
      { patternKey, title },
      opts
    ),

  unmuteAiPattern: (patternKey: string, opts?: RequestOptions) =>
    invokeTyped<MutedPatternEntry[]>(
      "unmute_ai_pattern",
      { patternKey },
      opts
    ),
};
