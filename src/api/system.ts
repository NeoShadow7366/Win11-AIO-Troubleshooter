import {
  invokeTyped,
  TIMEOUT_HEAVY_MS,
  TIMEOUT_UNBOUNDED_MS,
  type RequestOptions,
} from "./client";
import { Channel } from "@tauri-apps/api/core";
import type {
  SystemStats,
  SystemSpecs,
  SystemHealthScore,
  PowerPlan,
  PowerSetting,
  RestorePoint,
  UserSession,
  LocalUserAccount,
  FavoriteItem,
  CliOutput,
} from "../types";

export const systemApi = {
  getSystemStats: (opts?: RequestOptions) =>
    invokeTyped<SystemStats>("get_system_stats", undefined, opts),

  getSystemSpecs: (opts?: RequestOptions) =>
    invokeTyped<SystemSpecs>("get_system_specs", undefined, opts),

  getLastBiosTime: (opts?: RequestOptions) =>
    invokeTyped<number | null>("get_last_bios_time", undefined, opts),

  getHealthScore: (opts?: RequestOptions) =>
    invokeTyped<SystemHealthScore>("get_health_score", undefined, {
      timeoutMs: TIMEOUT_HEAVY_MS,
      ...opts,
    }),

  isAdmin: (opts?: RequestOptions) =>
    invokeTyped<boolean>("is_admin", undefined, opts),

  relaunchAsAdmin: (opts?: RequestOptions) =>
    invokeTyped<void>("relaunch_as_admin", undefined, opts),

  openPathInExplorer: (path: string, opts?: RequestOptions) =>
    invokeTyped<void>("open_path_in_explorer", { path }, opts),

  openLogDirectory: (opts?: RequestOptions) =>
    invokeTyped<void>("open_log_directory", undefined, opts),

  openServicesMsc: (opts?: RequestOptions) =>
    invokeTyped<void>("open_services_msc", undefined, opts),

  launchOsTool: (toolId: string, opts?: RequestOptions) =>
    invokeTyped<void>("launch_os_tool", { toolId }, opts),

  setCloseToTray: (enabled: boolean, opts?: RequestOptions) =>
    invokeTyped<void>("set_close_to_tray", { enabled }, opts),

  getCloseToTray: (opts?: RequestOptions) =>
    invokeTyped<boolean>("get_close_to_tray", undefined, opts),

  setExternalIpEnabled: (enabled: boolean, opts?: RequestOptions) =>
    invokeTyped<void>("set_external_ip_enabled", { enabled }, opts),

  // Power Plans
  getPowerPlans: (opts?: RequestOptions) =>
    invokeTyped<PowerPlan[]>("get_power_plans", undefined, opts),

  setActivePowerPlan: (guid: string, opts?: RequestOptions) =>
    invokeTyped<void>("set_active_power_plan", { guid }, opts),

  getPowerPlanSettings: (guid: string, opts?: RequestOptions) =>
    invokeTyped<PowerSetting[]>("get_power_plan_settings", { guid }, opts),

  deletePowerPlan: (guid: string, opts?: RequestOptions) =>
    invokeTyped<void>("delete_power_plan", { guid }, opts),

  // Restore Points
  getRestorePoints: (opts?: RequestOptions) =>
    invokeTyped<RestorePoint[]>("get_restore_points", undefined, opts),

  createRestorePoint: (opts?: RequestOptions) => {
    const ch = new Channel<CliOutput>();
    return invokeTyped<void>(
      "run_cli_tool",
      { toolId: "restore_point", onOutput: ch },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    );
  },

  restoreToPoint: (sequenceNumber: number, opts?: RequestOptions) =>
    invokeTyped<string>("restore_to_point", { sequenceNumber }, opts),

  // Users
  getLoggedInUsers: (opts?: RequestOptions) =>
    invokeTyped<UserSession[]>("get_logged_in_users", undefined, opts),

  signOutUser: (sessionId: number, opts?: RequestOptions) =>
    invokeTyped<string>("sign_out_user", { sessionId }, opts),

  getAllLocalUsers: (opts?: RequestOptions) =>
    invokeTyped<LocalUserAccount[]>("get_all_local_users", undefined, opts),

  // Favorites
  getFavorites: (opts?: RequestOptions) =>
    invokeTyped<FavoriteItem[]>("get_favorites", undefined, opts),

  addFavorite: (
    item: { itemType: string; name: string; displayName?: string | null; path?: string | null },
    opts?: RequestOptions
  ) =>
    invokeTyped<string>(
      "add_favorite",
      {
        itemType: item.itemType,
        name: item.name,
        displayName: item.displayName ?? null,
        path: item.path ?? null,
      },
      opts
    ),

  removeFavorite: (itemType: string, name: string, opts?: RequestOptions) =>
    invokeTyped<string>("remove_favorite", { itemType, name }, opts),

  generateSystemReport: (opts?: RequestOptions) =>
    invokeTyped<string>("generate_system_report", undefined, {
      timeoutMs: TIMEOUT_HEAVY_MS,
      ...opts,
    }),
};
