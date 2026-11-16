import { invokeTyped, type RequestOptions } from "./client";
import type {
  ProcessInfo,
  ProcessDetails,
  ProcessDll,
  ProcessConnection,
  AffinityInfo,
  AppHistoryEntry,
  AppInsightResult,
} from "../types";

export const processesApi = {
  getProcesses: (opts?: RequestOptions) =>
    invokeTyped<ProcessInfo[]>("get_processes", undefined, opts),

  getProcessDetails: (pid: number, opts?: RequestOptions) =>
    invokeTyped<ProcessDetails>("get_process_details", { pid }, opts),

  getProcessIcon: (exePath: string, opts?: RequestOptions) =>
    invokeTyped<string | null>("get_process_icon", { exePath }, opts),

  getProcessIcons: (exePaths: string[], opts?: RequestOptions) =>
    invokeTyped<Record<string, string>>("get_process_icons", { exePaths }, opts),

  killProcess: (pid: number, opts?: RequestOptions) =>
    invokeTyped<void>("kill_process", { pid }, opts),

  killProcessTree: (pid: number, opts?: RequestOptions) =>
    invokeTyped<string>("kill_process_tree", { pid }, opts),

  setProcessPriority: (pid: number, priority: string, opts?: RequestOptions) =>
    invokeTyped<string>("set_process_priority", { pid, priority }, opts),

  suspendProcess: (pid: number, opts?: RequestOptions) =>
    invokeTyped<string>("suspend_process", { pid }, opts),

  resumeProcess: (pid: number, opts?: RequestOptions) =>
    invokeTyped<string>("resume_process", { pid }, opts),

  getProcessAffinity: (pid: number, opts?: RequestOptions) =>
    invokeTyped<AffinityInfo>("get_process_affinity", { pid }, opts),

  setProcessAffinity: (pid: number, mask: number, opts?: RequestOptions) =>
    invokeTyped<string>("set_process_affinity", { pid, mask }, opts),

  setEfficiencyMode: (pid: number, enabled: boolean, opts?: RequestOptions) =>
    invokeTyped<string>("set_efficiency_mode", { pid, enabled }, opts),

  getProcessDlls: (pid: number, opts?: RequestOptions) =>
    invokeTyped<ProcessDll[]>("get_process_dlls", { pid }, opts),

  getFileHash: (path: string, opts?: RequestOptions) =>
    invokeTyped<string>("get_file_hash", { path }, opts),

  getProcessConnections: (pid: number, opts?: RequestOptions) =>
    invokeTyped<ProcessConnection[]>("get_process_connections", { pid }, opts),

  getAppHistory: (opts?: RequestOptions) =>
    invokeTyped<AppHistoryEntry[]>("get_app_history", undefined, opts),

  getAppInsights: (name: string, opts?: RequestOptions) =>
    invokeTyped<AppInsightResult>("get_app_insights", { name }, opts),
};
