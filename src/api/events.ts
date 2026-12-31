import {
  invokeTyped,
  TIMEOUT_HEAVY_MS,
  TIMEOUT_UNBOUNDED_MS,
  type RequestOptions,
} from "./client";
import type {
  EventLogEntry,
  CrashLogResult,
  MinidumpInfo,
  BsodRecord,
  DumpAnalysis,
  ReliabilityRecord,
  StabilityIndexEntry,
  CrashTimelineResult,
  LogChannelInfo,
  LogProperties,
  EventDetailResult,
} from "../types";

export interface EventLogFilter {
  log_name?: string;
  level?: string;
  source?: string;
  search_text?: string;
  start_date?: string;
  end_date?: string;
  page?: number;
  page_size?: number;
}

export const eventsApi = {
  getEventLogs: (
    logName: string = "System",
    level: string = "All",
    limit: number = 100,
    opts?: RequestOptions
  ) =>
    invokeTyped<EventLogEntry[]>(
      "get_event_logs",
      { logName, level, limit },
      opts
    ),

  getCrashLogs: (
    params: {
      startDate?: string | null;
      endDate?: string | null;
      sourceFilter?: string | null;
      level?: string | null;
      logSources: string[];
      page: number;
      pageSize: number;
      eventIdFilter?: string | null;
      messageSearch?: string | null;
      useRegex?: boolean | null;
    },
    opts?: RequestOptions
  ) => invokeTyped<CrashLogResult>("get_crash_logs", params, { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }),

  exportAllCrashLogs: (
    params: {
      startDate?: string | null;
      endDate?: string | null;
      sourceFilter?: string | null;
      level?: string | null;
      logSources: string[];
      eventIdFilter?: string | null;
      messageSearch?: string | null;
      useRegex?: boolean | null;
    },
    opts?: RequestOptions
  ) => invokeTyped<CrashLogResult>("export_all_crash_logs", params, { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }),

  getEventFullMessage: (
    logSource: string,
    timeCreated: string,
    eventId: number,
    opts?: RequestOptions
  ) =>
    invokeTyped<string>(
      "get_event_full_message",
      { logSource, timeCreated, eventId },
      opts
    ),

  getEventDetail: (
    params: { logSource: string; timeCreated: string; eventId: number },
    opts?: RequestOptions
  ) => invokeTyped<EventDetailResult>("get_event_detail", params, opts),

  openEvtxDialog: (opts?: RequestOptions) =>
    invokeTyped<string>("open_evtx_dialog", undefined, { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }),

  getEvtxFileLogs: (
    params: {
      filePath: string;
      page: number;
      pageSize: number;
    },
    opts?: RequestOptions
  ) => invokeTyped<CrashLogResult>("get_evtx_file_logs", params, opts),

  listLogChannels: (opts?: RequestOptions) =>
    invokeTyped<LogChannelInfo[]>("list_log_channels", undefined, opts),

  queryXpath: (
    params: {
      logName: string;
      xpath: string;
      maxEvents?: number;
    },
    opts?: RequestOptions
  ) => invokeTyped<CrashLogResult>("query_xpath", params, { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }),

  getLogProperties: (logName: string, opts?: RequestOptions) =>
    invokeTyped<LogProperties>("get_log_properties", { logName }, opts),

  clearEventLog: (logName: string, opts?: RequestOptions) =>
    invokeTyped<string>("clear_event_log", { logName }, opts),

  queryRemoteEvents: (
    params: {
      computerName: string;
      logName: string;
      level?: string | null;
      maxEvents?: number;
    },
    opts?: RequestOptions
  ) => invokeTyped<CrashLogResult>("query_remote_events", params, { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }),

  attachTaskToEvent: (
    params: {
      taskName: string;
      logName: string;
      source: string;
      eventId: number;
      actionType: string;
      actionValue: string;
    },
    opts?: RequestOptions
  ) => invokeTyped<string>("attach_task_to_event", params, opts),

  // Reliability
  getReliabilityRecords: (_days?: number, opts?: RequestOptions) =>
    invokeTyped<ReliabilityRecord[]>(
      "get_reliability_records",
      undefined,
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  getStabilityIndex: (opts?: RequestOptions) =>
    invokeTyped<StabilityIndexEntry[]>("get_stability_index", undefined, opts),

  // BSOD & Minidumps
  getMinidumps: (opts?: RequestOptions) =>
    invokeTyped<MinidumpInfo[]>("get_minidumps", undefined, opts),

  getBsodHistory: (opts?: RequestOptions) =>
    invokeTyped<BsodRecord[]>("get_bsod_history", undefined, opts),

  analyzeDump: (dumpFile: string, opts?: RequestOptions) =>
    invokeTyped<DumpAnalysis>(
      "analyze_dump",
      { dumpFile },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  openDumpFile: (path: string, opts?: RequestOptions) =>
    invokeTyped<void>("open_dump_file", { path }, opts),

  openDumpFolder: (path: string, opts?: RequestOptions) =>
    invokeTyped<void>("open_dump_folder", { path }, opts),

  // Crash Timeline
  getCrashTimeline: (days = 30, opts?: RequestOptions) =>
    invokeTyped<CrashTimelineResult>(
      "get_crash_timeline",
      { days },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),
};
