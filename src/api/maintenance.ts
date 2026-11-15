import {
  invokeTyped,
  TIMEOUT_EXTENDED_MS,
  TIMEOUT_UNBOUNDED_MS,
  type RequestOptions,
} from "./client";
import type { Channel } from "@tauri-apps/api/core";
import type {
  PhysicalDiskLayout,
  CleanupTarget,
  OptimizeStatus,
  ErrorCheckResult,
  BitLockerStatus,
  FirewallRule,
  DriverInfo,
  ScheduledTaskInfo,
  InstalledProgram,
  NetworkInterface,
  CliOutput,
  AlertRule,
  AlertCheckResult,
} from "../types";

export const maintenanceApi = {
  // Disks
  getPhysicalDisks: (opts?: RequestOptions) =>
    invokeTyped<PhysicalDiskLayout[]>("get_physical_disks", undefined, opts),

  getCleanupTargets: (drive: string, opts?: RequestOptions) =>
    invokeTyped<CleanupTarget[]>("get_cleanup_targets", { drive }, opts),

  runCleanup: (drive: string, targets: string[], opts?: RequestOptions) =>
    invokeTyped<string>(
      "run_cleanup",
      { drive, targets },
      { timeoutMs: TIMEOUT_EXTENDED_MS, ...opts }
    ),

  getOptimizeStatus: (drive: string, opts?: RequestOptions) =>
    invokeTyped<OptimizeStatus[]>("get_optimize_status", { drive }, opts),

  runOptimize: (drive: string, opts?: RequestOptions) =>
    invokeTyped<string>(
      "run_optimize",
      { drive },
      { timeoutMs: TIMEOUT_EXTENDED_MS, ...opts }
    ),

  runErrorCheck: (drive: string, fix = false, opts?: RequestOptions) =>
    invokeTyped<ErrorCheckResult>(
      "run_error_check",
      { drive, fix },
      { timeoutMs: TIMEOUT_EXTENDED_MS, ...opts }
    ),

  getBitLockerStatus: (drive = "C", opts?: RequestOptions) =>
    invokeTyped<BitLockerStatus[]>("get_bitlocker_status", { drive }, opts),

  // Drivers
  getDrivers: (opts?: RequestOptions) =>
    invokeTyped<DriverInfo[]>("get_drivers", undefined, opts),

  // Scheduled Tasks
  getAllScheduledTasks: (opts?: RequestOptions) =>
    invokeTyped<ScheduledTaskInfo[]>("get_all_scheduled_tasks", undefined, opts),

  toggleScheduledTaskState: (taskPath: string, taskName: string, enable: boolean, opts?: RequestOptions) =>
    invokeTyped<void>("toggle_scheduled_task_state", { taskPath, taskName, enable }, opts),

  runScheduledTask: (taskPath: string, taskName: string, opts?: RequestOptions) =>
    invokeTyped<void>("run_scheduled_task", { taskPath, taskName }, opts),

  // Installed Programs
  getInstalledPrograms: (opts?: RequestOptions) =>
    invokeTyped<InstalledProgram[]>("get_installed_programs", undefined, opts),

  uninstallProgram: (uninstallString: string, opts?: RequestOptions) =>
    invokeTyped<void>(
      "uninstall_program",
      { uninstallString },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    ),

  // Firewall
  getFirewallRules: (opts?: RequestOptions) =>
    invokeTyped<FirewallRule[]>("get_firewall_rules", undefined, opts),

  toggleFirewallRule: (name: string, enabled: boolean, opts?: RequestOptions) =>
    invokeTyped<string>("toggle_firewall_rule", { name, enabled }, opts),

  removeFirewallRule: (name: string, opts?: RequestOptions) =>
    invokeTyped<string>("remove_firewall_rule", { name }, opts),

  createFirewallRule: (
    rule: {
      displayName: string;
      direction: string;
      action: string;
      protocol?: string;
      localPort?: string;
      program?: string;
      profile?: string;
    },
    opts?: RequestOptions
  ) => invokeTyped<string>("create_firewall_rule", rule, opts),

  // Network
  getNetworkInterfaces: (opts?: RequestOptions) =>
    invokeTyped<NetworkInterface[]>("get_network_interfaces", undefined, opts),

  restartAdapter: (interfaceIndex: number, opts?: RequestOptions) =>
    invokeTyped<string>("restart_adapter", { interfaceIndex }, opts),

  renewAdapterDhcp: (adapterName: string, opts?: RequestOptions) =>
    invokeTyped<string>("renew_adapter_dhcp", { adapterName }, opts),

  runCliTool: (toolId: string, onOutput: Channel<CliOutput>, opts?: RequestOptions) =>
    invokeTyped<void>(
      "run_cli_tool",
      { toolId, onOutput },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    ),

  cancelCliTool: (opts?: RequestOptions) =>
    invokeTyped<string>("cancel_cli_tool", undefined, opts),

  // Smart Alerts
  getDefaultAlertRules: (opts?: RequestOptions) =>
    invokeTyped<AlertRule[]>("get_default_alert_rules", undefined, opts),

  checkAlerts: (rules: AlertRule[], opts?: RequestOptions) =>
    invokeTyped<AlertCheckResult>("check_alerts", { rules }, opts),
};
