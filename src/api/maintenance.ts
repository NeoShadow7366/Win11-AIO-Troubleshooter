import { invokeTyped, type RequestOptions } from "./client";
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

  getCleanupTargets: (opts?: RequestOptions) =>
    invokeTyped<CleanupTarget[]>("get_cleanup_targets", undefined, opts),

  runCleanup: (targetIds: string[], opts?: RequestOptions) =>
    invokeTyped<{ freed_bytes: number }>("run_cleanup", { target_ids: targetIds }, opts),

  getOptimizeStatus: (opts?: RequestOptions) =>
    invokeTyped<OptimizeStatus[]>("get_optimize_status", undefined, opts),

  runOptimize: (driveLetter: string, opts?: RequestOptions) =>
    invokeTyped<void>("run_optimize", { drive_letter: driveLetter }, opts),

  runErrorCheck: (driveLetter: string, fixErrors: boolean, opts?: RequestOptions) =>
    invokeTyped<ErrorCheckResult>("run_error_check", { drive_letter: driveLetter, fix_errors: fixErrors }, opts),

  getBitLockerStatus: (opts?: RequestOptions) =>
    invokeTyped<BitLockerStatus[]>("get_bitlocker_status", undefined, opts),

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
    invokeTyped<void>("uninstall_program", { uninstallString }, opts),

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

  restartAdapter: (adapterName: string, opts?: RequestOptions) =>
    invokeTyped<void>("restart_adapter", { adapter_name: adapterName }, opts),

  renewAdapterDhcp: (adapterName: string, opts?: RequestOptions) =>
    invokeTyped<void>("renew_adapter_dhcp", { adapter_name: adapterName }, opts),

  runCliTool: (toolId: string, onOutput: Channel<CliOutput>, opts?: RequestOptions) =>
    invokeTyped<void>("run_cli_tool", { toolId, onOutput }, opts),

  cancelCliTool: (opts?: RequestOptions) =>
    invokeTyped<string>("cancel_cli_tool", undefined, opts),

  // Smart Alerts
  getDefaultAlertRules: (opts?: RequestOptions) =>
    invokeTyped<AlertRule[]>("get_default_alert_rules", undefined, opts),

  checkAlerts: (rules: AlertRule[], opts?: RequestOptions) =>
    invokeTyped<AlertCheckResult>("check_alerts", { rules }, opts),
};
