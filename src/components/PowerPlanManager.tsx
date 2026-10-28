import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../api";
import {
  Zap,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Trash2,
  Battery,
  BatteryCharging,
  BatteryFull,
  Gauge,
  Loader2,
  AlertTriangle,
  Plug,
  BatteryMedium,
} from "lucide-react";
import type { PowerPlan, PowerSetting } from "../types";
import { useAdmin, usePageVisible } from "./Layout";
import { useToast } from "./ToastProvider";
import ConfirmDialog from "./ConfirmDialog";

/* ─── Well-known plan GUIDs ─── */
const BUILTIN_GUIDS = new Set([
  "381b4222-f694-41f0-9685-ff5bb260df2e", // Balanced
  "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c", // High performance
  "a1841308-3541-4fab-bc81-f71556f20b4a", // Power saver
  "e9a42b02-d5df-448d-aa00-03f14749eb61", // Ultimate Performance
]);

/* ─── Plan icon/color mapping ─── */
function getPlanStyle(name: string): { icon: React.ReactNode; color: string; bgColor: string } {
  const lower = name.toLowerCase();
  if (lower.includes("ultimate")) return {
    icon: <Zap className="w-5 h-5" />,
    color: "text-danger",
    bgColor: "bg-danger/15",
  };
  if (lower.includes("high")) return {
    icon: <BatteryCharging className="w-5 h-5" />,
    color: "text-warning",
    bgColor: "bg-warning/15",
  };
  if (lower.includes("power saver") || lower.includes("saver")) return {
    icon: <Battery className="w-5 h-5" />,
    color: "text-success",
    bgColor: "bg-success/15",
  };
  if (lower.includes("balanced")) return {
    icon: <BatteryFull className="w-5 h-5" />,
    color: "text-accent",
    bgColor: "bg-accent/15",
  };
  return {
    icon: <Gauge className="w-5 h-5" />,
    color: "text-text-secondary",
    bgColor: "bg-surface-hover",
  };
}

/* ─── Format power setting hex values ─── */
function formatSettingValue(raw: string): string {
  if (!raw) return "—";
  // powercfg outputs hex like 0x00000000
  const match = raw.match(/0x([0-9a-fA-F]+)/);
  if (match) {
    const val = parseInt(match[1], 16);
    // Common: 0 often means "Never" for timeouts
    if (val === 0) return "Never";
    // If value < 10000, likely seconds → convert to minutes
    if (val > 0 && val <= 86400) {
      const minutes = Math.round(val / 60);
      if (minutes === 0) return `${val}s`;
      if (minutes < 60) return `${minutes} min`;
      const hours = Math.floor(minutes / 60);
      const rem = minutes % 60;
      return rem > 0 ? `${hours}h ${rem}m` : `${hours}h`;
    }
    return val.toString();
  }
  return raw;
}

/* ─── Skeleton ─── */
function SkeletonCard() {
  return (
    <div className="glass-panel p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-full shimmer" />
        <div className="flex-1">
          <div className="h-4 w-32 shimmer mb-2" />
          <div className="h-3 w-48 shimmer" />
        </div>
      </div>
    </div>
  );
}

/* ─── Component ─── */
export default function PowerPlanManager() {
  const [plans, setPlans] = useState<PowerPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedPlan, setExpandedPlan] = useState<string | null>(null);
  const [planSettings, setPlanSettings] = useState<Record<string, PowerSetting[]>>({});
  const [loadingSettings, setLoadingSettings] = useState<string | null>(null);
  const [switching, setSwitching] = useState<string | null>(null);
  const { isAdmin, promptAdmin } = useAdmin();
  const isVisible = usePageVisible("powerplans");
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Confirm dialogs
  const [confirmSwitch, setConfirmSwitch] = useState<PowerPlan | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<PowerPlan | null>(null);

  const fetchPlans = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.system.getPowerPlans();
      setPlans(result);
    } catch (err) {
      showToastRef.current(`Failed to load power plans: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchPlans();
  }, [isVisible, fetchPlans]);

  const handleExpand = async (guid: string) => {
    if (expandedPlan === guid) {
      setExpandedPlan(null);
      return;
    }
    setExpandedPlan(guid);

    if (!planSettings[guid]) {
      setLoadingSettings(guid);
      try {
        const settings = await api.system.getPowerPlanSettings(guid);
        setPlanSettings((prev) => ({ ...prev, [guid]: settings }));
      } catch (err) {
        showToastRef.current(`Failed to load settings: ${err instanceof Error ? err.message : String(err)}`, "error");
      } finally {
        setLoadingSettings(null);
      }
    }
  };

  const handleSwitch = async (plan: PowerPlan) => {
    if (!isAdmin) {
      promptAdmin();
      return;
    }
    setSwitching(plan.guid);
    try {
      await api.system.setActivePowerPlan(plan.guid);
      showToastRef.current(`Switched to "${plan.name}"`, "success");
      // Optimistic update
      setPlans((prev) =>
        prev.map((p) => ({
          ...p,
          is_active: p.guid === plan.guid,
        }))
      );
    } catch (err) {
      showToastRef.current(`Failed to switch plan: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setSwitching(null);
      setConfirmSwitch(null);
    }
  };

  const handleDelete = async (plan: PowerPlan) => {
    if (!isAdmin) {
      promptAdmin();
      return;
    }
    try {
      await api.system.deletePowerPlan(plan.guid);
      showToastRef.current(`Deleted "${plan.name}"`, "success");
      setPlans((prev) => prev.filter((p) => p.guid !== plan.guid));
      if (expandedPlan === plan.guid) setExpandedPlan(null);
    } catch (err) {
      showToastRef.current(`Failed to delete: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setConfirmDelete(null);
    }
  };

  // Group settings by subgroup for display
  const getGroupedSettings = (guid: string) => {
    const settings = planSettings[guid] || [];
    const groups: Record<string, PowerSetting[]> = {};
    for (const s of settings) {
      const key = s.subgroup || "General";
      if (!groups[key]) groups[key] = [];
      groups[key].push(s);
    }
    return groups;
  };

  const activePlan = plans.find((p) => p.is_active);

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Header / Active plan indicator */}
      <div className="flex items-center gap-4">
        {activePlan && (
          <div className="flex items-center gap-2">
            <div className="w-2 h-2 rounded-full bg-success animate-pulse" />
            <span className="text-[12px] text-text-secondary font-medium">
              Active: <span className="text-success">{activePlan.name}</span>
            </span>
          </div>
        )}
        <span className="text-[12px] text-text-tertiary">•</span>
        <span className="text-[12px] text-text-tertiary">{plans.length} plan{plans.length !== 1 ? "s" : ""}</span>

        <div className="flex-1" />

        <button
          onClick={fetchPlans}
          disabled={loading}
          className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                     border border-border bg-surface text-text-secondary
                     hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Plans grid */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        ) : plans.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-40 gap-3">
            <AlertTriangle className="w-8 h-8 text-text-tertiary/30" />
            <p className="text-[13px] text-text-tertiary">No power plans found</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {plans.map((plan) => {
              const style = getPlanStyle(plan.name);
              const isExpanded = expandedPlan === plan.guid;
              const isBuiltIn = BUILTIN_GUIDS.has(plan.guid.toLowerCase());
              const isSwitching = switching === plan.guid;

              return (
                <div
                  key={plan.guid}
                  className={`glass-panel overflow-hidden transition-all duration-300 ${
                    plan.is_active
                      ? "ring-1 ring-accent/30 shadow-[0_0_15px_-5px] shadow-accent/20"
                      : ""
                  }`}
                >
                  {/* Card header */}
                  <div className="flex items-center gap-3 p-4">
                    {/* Icon */}
                    <div className={`flex items-center justify-center w-10 h-10 rounded-full ${style.bgColor} ${style.color} shrink-0`}>
                      {style.icon}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold text-text-primary/90 truncate">
                          {plan.name}
                        </span>
                        {plan.is_active && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full
                                           text-[9px] font-bold bg-success/15 text-success border border-success/20">
                            <div className="w-1.5 h-1.5 rounded-full bg-success" />
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-text-tertiary font-mono mt-0.5 block truncate">
                        {plan.guid}
                      </span>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {!plan.is_active && (
                        <button
                          onClick={() => setConfirmSwitch(plan)}
                          disabled={isSwitching}
                          className="flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11px] font-medium
                                     bg-accent/10 text-accent border border-accent/20
                                     hover:bg-accent/20 disabled:opacity-40 transition-all duration-200"
                        >
                          {isSwitching ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Zap className="w-3 h-3" />
                          )}
                          Activate
                        </button>
                      )}

                      {!isBuiltIn && !plan.is_active && (
                        <button
                          onClick={() => setConfirmDelete(plan)}
                          className="flex items-center justify-center w-7 h-7 rounded-lg
                                     text-text-tertiary/40 hover:text-danger hover:bg-danger/10
                                     transition-all duration-200"
                          title="Delete plan"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}

                      {/* Expand */}
                      <button
                        onClick={() => handleExpand(plan.guid)}
                        aria-label={`Expand ${plan.name} settings`}
                        className="flex items-center justify-center w-7 h-7 rounded-lg
                                   text-text-tertiary hover:text-text-secondary hover:bg-surface-hover
                                   transition-all duration-200"
                      >
                        {isExpanded ? (
                          <ChevronDown className="w-4 h-4" />
                        ) : (
                          <ChevronRight className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Expanded settings */}
                  {isExpanded && (
                    <div className="border-t border-border animate-fade-in">
                      {loadingSettings === plan.guid ? (
                        <div className="flex items-center justify-center py-8">
                          <Loader2 className="w-5 h-5 text-text-tertiary animate-spin" />
                        </div>
                      ) : (
                        <div className="max-h-[300px] overflow-y-auto">
                          {Object.entries(getGroupedSettings(plan.guid)).map(([group, settings]) => (
                            <div key={group}>
                              <div className="px-4 py-2 bg-surface sticky top-0 z-10">
                                <span className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">
                                  {group}
                                </span>
                              </div>
                              {settings.map((setting, i) => (
                                <div
                                  key={`${setting.name}-${i}`}
                                  className="flex items-center gap-3 px-4 py-2 border-b border-border/50
                                             hover:bg-surface-hover/30 transition-colors"
                                >
                                  <span className="text-[11.5px] text-text-secondary flex-1 min-w-0 truncate">
                                    {setting.name}
                                  </span>
                                  <div className="flex items-center gap-4 shrink-0">
                                    <div className="flex items-center gap-1.5">
                                      <Plug className="w-3 h-3 text-text-tertiary/50" />
                                      <span className="text-[11px] font-mono text-text-primary/70 w-16 text-right">
                                        {formatSettingValue(setting.ac_value)}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-1.5">
                                      <BatteryMedium className="w-3 h-3 text-text-tertiary/50" />
                                      <span className="text-[11px] font-mono text-text-primary/70 w-16 text-right">
                                        {formatSettingValue(setting.dc_value)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ))}
                          {(planSettings[plan.guid]?.length ?? 0) === 0 && (
                            <div className="flex items-center justify-center py-8">
                              <span className="text-[12px] text-text-tertiary">No settings available</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Switch confirmation */}
      {confirmSwitch && (
        <ConfirmDialog
          open={true}
          title="Switch Power Plan?"
          message={`Switch the active power plan to "${confirmSwitch.name}"? This will take effect immediately and may change system performance and power consumption behavior.`}
          confirmLabel="Switch"
          variant="default"
          onCancel={() => setConfirmSwitch(null)}
          onConfirm={() => handleSwitch(confirmSwitch)}
        />
      )}

      {/* Delete confirmation */}
      {confirmDelete && (
        <ConfirmDialog
          open={true}
          title="Delete Power Plan?"
          message={`Permanently delete the custom power plan "${confirmDelete.name}"? This action cannot be undone.`}
          confirmLabel="Delete"
          variant="danger"
          onCancel={() => setConfirmDelete(null)}
          onConfirm={() => handleDelete(confirmDelete)}
        />
      )}
    </div>
  );
}
