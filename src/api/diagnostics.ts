import { invokeTyped, TIMEOUT_HEAVY_MS, type RequestOptions } from "./client";
import type {
  AppHistoryEntry,
  CrashInvestigation,
  CrashTimelineResult,
  ReliabilityRecord,
  StabilityIndexEntry,
  SecurityDashboardData,
} from "../types";

export const diagnosticsApi = {
  getAppHistory: (opts?: RequestOptions) =>
    invokeTyped<AppHistoryEntry[]>("get_app_history", undefined, opts),

  runCrashInvestigation: (opts?: RequestOptions) =>
    invokeTyped<CrashInvestigation>("run_crash_investigation", undefined, {
      timeoutMs: TIMEOUT_HEAVY_MS,
      ...opts,
    }),

  getCrashTimeline: (days = 30, opts?: RequestOptions) =>
    invokeTyped<CrashTimelineResult>("get_crash_timeline", { days }, opts),

  getReliabilityRecords: (opts?: RequestOptions) =>
    invokeTyped<ReliabilityRecord[]>("get_reliability_records", undefined, opts),

  getStabilityIndex: (opts?: RequestOptions) =>
    invokeTyped<StabilityIndexEntry[]>("get_stability_index", undefined, opts),

  getSecurityDashboard: (refresh = false, opts?: RequestOptions) =>
    invokeTyped<SecurityDashboardData>(
      refresh ? "refresh_security_dashboard" : "get_security_dashboard",
      undefined,
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),
};
