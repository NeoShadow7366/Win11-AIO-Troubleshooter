import { useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Wrench,
  ArrowRight,
  Loader2,
  Sparkles,
  Lock,
} from "lucide-react";
import { api } from "../api";
import { useAdmin, useNavigate } from "../contexts/AppContexts";
import { useToast } from "./ToastProvider";
import type { ErrorInsight, RecommendedSolution } from "../types";

const BALANCED_POWER_PLAN_GUID = "381b4222-f694-41f0-9685-ff5bb260df2e";

interface ErrorInsightCardProps {
  insight: ErrorInsight;
  compact?: boolean;
  onActionComplete?: () => void;
}

export default function ErrorInsightCard({
  insight,
  compact = false,
  onActionComplete,
}: ErrorInsightCardProps) {
  const navigate = useNavigate();
  const { isAdmin, promptAdmin } = useAdmin();
  const { showToast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [completedIds, setCompletedIds] = useState<Set<string>>(new Set());

  const handleRunSolution = async (sol: RecommendedSolution) => {
    if (sol.requires_admin && !isAdmin) {
      promptAdmin();
      return;
    }

    const act = sol.action;
    if (act.kind === "navigate") {
      navigate(act.page, {
        tab: act.tab,
        query: act.query,
        severity: act.severity,
      });
      return;
    }

    if (act.kind === "run_cli_tool") {
      // Deep-link straight into Repair & OS Tools focused on this exact CLI tool
      navigate("quicktools", {
        tab: "quicktools",
        toolId: act.tool_id,
        query: act.tool_id,
      });
      return;
    }

    setBusyId(sol.id);
    try {
      if (act.kind === "fix_dump_config") {
        const msg = await api.diagnostics.repairCrashDumpConfig();
        showToast(msg || "Crash dump configuration repaired", "success");
      } else if (act.kind === "start_service") {
        await api.services.startService(act.service_name);
        showToast(`Started service "${act.service_name}"`, "success");
      } else if (act.kind === "set_power_balanced") {
        await api.system.setActivePowerPlan(BALANCED_POWER_PLAN_GUID);
        showToast("Switched active power plan to Balanced", "success");
      }
      setCompletedIds((prev) => new Set(prev).add(sol.id));
      onActionComplete?.();
    } catch (err) {
      showToast(
        `Action failed: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    } finally {
      setBusyId(null);
    }
  };

  const badgeStyle = insight.is_safe_to_ignore
    ? "bg-success/15 text-success border-success/30"
    : insight.classification === "critical"
      ? "bg-danger/15 text-danger border-danger/30"
      : insight.classification === "error"
        ? "bg-danger/10 text-danger border-danger/25"
        : "bg-warning/15 text-warning border-warning/30";

  return (
    <div
      role="region"
      aria-label={`Diagnostic insight for ${insight.code}`}
      className={`rounded-xl border transition-all ${
        insight.is_safe_to_ignore
          ? "bg-success/5 border-success/25"
          : "bg-surface/80 border-accent/25"
      } ${compact ? "p-3" : "p-4"}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2 min-w-0">
          {insight.is_safe_to_ignore ? (
            <ShieldCheck className="w-4 h-4 text-success shrink-0" />
          ) : (
            <Sparkles className="w-4 h-4 text-accent shrink-0" />
          )}
          <span className="text-[11.5px] font-mono font-bold text-accent">
            {insight.code}
          </span>
          <span className="text-[12.5px] font-semibold text-text-primary truncate">
            {insight.name}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border ${badgeStyle}`}
          >
            {insight.is_safe_to_ignore ? (
              <>
                <CheckCircle2 className="w-3 h-3" />
                Safe to Ignore (Benign OS Noise)
              </>
            ) : (
              <>
                <AlertTriangle className="w-3 h-3" />
                {insight.category} · {insight.confidence} Confidence
              </>
            )}
          </span>
        </div>
      </div>

      {/* Plain-English Explanation */}
      <p className="text-[12px] text-text-secondary leading-relaxed">
        {insight.plain_explanation}
      </p>

      {/* Likely Causes */}
      {!compact && insight.likely_causes.length > 0 && !insight.is_safe_to_ignore && (
        <div className="mt-2.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-text-tertiary block mb-1">
            Most Likely Root Causes
          </span>
          <ul className="space-y-1">
            {insight.likely_causes.map((cause, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 text-[11.5px] text-text-secondary"
              >
                <span className="text-accent font-bold shrink-0">•</span>
                <span>{cause}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Actionable Solutions */}
      {insight.solutions.length > 0 && (
        <div className="mt-3 pt-2.5 border-t border-border/70">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-text-tertiary block mb-2">
            Recommended Solutions
          </span>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {insight.solutions.map((sol) => {
              const isBusy = busyId === sol.id;
              const isDone = completedIds.has(sol.id);
              const needsAdminBadge = sol.requires_admin && !isAdmin;
              const isDirectMutation =
                sol.action.kind !== "navigate" && sol.action.kind !== "run_cli_tool";

              return (
                <button
                  key={sol.id}
                  type="button"
                  disabled={isBusy}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRunSolution(sol);
                  }}
                  className="flex items-center justify-between gap-2.5 p-2.5 rounded-lg
                             bg-bg-base/70 border border-border hover:border-accent/40
                             hover:bg-surface-hover text-left group transition-all disabled:opacity-60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-accent shrink-0" />
                      <span className="text-[12px] font-semibold text-text-primary group-hover:text-accent transition-colors truncate">
                        {sol.title}
                      </span>
                      {needsAdminBadge && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-warning/15 text-warning shrink-0">
                          <Lock className="w-2.5 h-2.5" />
                          Admin
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-text-tertiary block truncate mt-0.5">
                      {sol.description} ({sol.estimated_time})
                    </span>
                  </div>
                  <div className="shrink-0 flex items-center">
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                    ) : isDone ? (
                      <CheckCircle2 className="w-4 h-4 text-success" />
                    ) : isDirectMutation ? (
                      <span className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent text-on-accent">
                        Fix
                      </span>
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 text-text-tertiary group-hover:text-accent group-hover:translate-x-0.5 transition-all" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
