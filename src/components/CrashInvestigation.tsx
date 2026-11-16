import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import * as LayoutModule from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import { open } from "@tauri-apps/plugin-shell";
import {
  RefreshCw,
  AlertTriangle,
  AlertOctagon,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Search,
  Settings,
  Zap,
  FileWarning,
  CircuitBoard,
  Info,
  XCircle,
  Wrench,
  Loader2,
  Lock,
} from "lucide-react";
import type { CrashInvestigation, CrashHypothesis, CrashDumpConfig, UnexpectedShutdown, WerReport, DriverChange } from "../types";

function useSafeAdmin(): { isAdmin: boolean; promptAdmin: () => void } {
  let hook: (() => { isAdmin: boolean; promptAdmin: () => void }) | null = null;
  try {
    const candidate = (LayoutModule as unknown as Record<string, unknown>).useAdmin;
    if (typeof candidate === "function") {
      hook = candidate as () => { isAdmin: boolean; promptAdmin: () => void };
    }
  } catch {
    hook = null;
  }
  return hook ? hook() : { isAdmin: true, promptAdmin: () => {} };
}

/* ─── Main Component ─── */
export default function CrashInvestigationPanel() {
  const [data, setData] = useState<CrashInvestigation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const isVisible = LayoutModule.usePageVisible("bsod");
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Expanded sections
  const [expandedHypothesis, setExpandedHypothesis] = useState<number | null>(0);
  const [showConfig, setShowConfig] = useState(false);
  const [showShutdowns, setShowShutdowns] = useState(false);
  const [showWer, setShowWer] = useState(false);
  const [showDrivers, setShowDrivers] = useState(false);

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.diagnostics.runCrashInvestigation();
      setData(result);
      if (!result.dump_config.dump_enabled || result.dump_config.issues.length > 0) {
        setShowConfig(true);
      }
    } catch (err) {
      const msg = String(err);
      setError(msg);
      showToastRef.current("Failed to run crash investigation", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchData();
  }, [isVisible, fetchData]);

  if (loading) {
    return (
      <div className="flex flex-col gap-4 animate-fade-in">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="glass-panel p-4 animate-pulse">
            <div className="h-4 bg-surface-hover rounded w-1/3 mb-3" />
            <div className="h-3 bg-surface-hover rounded w-2/3 mb-2" />
            <div className="h-3 bg-surface-hover rounded w-1/2" />
          </div>
        ))}
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="glass-panel p-8 text-center">
        <AlertOctagon className="w-10 h-10 text-danger mx-auto mb-3" />
        <p className="text-sm text-text-secondary mb-3">Failed to run crash investigation</p>
        <p className="text-xs text-text-tertiary mb-4">{error}</p>
        <button onClick={fetchData} className="px-4 py-2 rounded-lg bg-accent/10 text-accent text-sm hover:bg-accent/20 transition-colors">
          Retry
        </button>
      </div>
    );
  }

  const hasIssues = data.hypotheses.length > 0;

  return (
    <div className="flex flex-col gap-4 animate-fade-in">
      {/* Summary Banner */}
      <div className={`glass-panel p-4 border-l-4 ${hasIssues ? "border-l-warning" : "border-l-success"}`}>
        <div className="flex items-start gap-3">
          <div className={`flex items-center justify-center w-10 h-10 rounded-lg shrink-0 ${hasIssues ? "bg-warning/10" : "bg-success/10"}`}>
            {hasIssues ? <AlertTriangle className="w-5 h-5 text-warning" /> : <CheckCircle2 className="w-5 h-5 text-success" />}
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-sm font-semibold text-text-primary mb-1">
              {hasIssues ? "Issues Detected" : "System Looks Stable"}
            </h3>
            <p className="text-xs text-text-secondary">{data.summary}</p>
          </div>
          <button
            onClick={fetchData}
            className="flex items-center justify-center w-8 h-8 rounded-lg
                       text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-all shrink-0"
            title="Re-run investigation"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Hypotheses */}
      {data.hypotheses.length > 0 && (
        <section>
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
            Analysis Results
          </h2>
          <div className="flex flex-col gap-2">
            {data.hypotheses.map((h, i) => (
              <HypothesisCard
                key={i}
                hypothesis={h}
                expanded={expandedHypothesis === i}
                onToggle={() => setExpandedHypothesis(expandedHypothesis === i ? null : i)}
              />
            ))}
          </div>
        </section>
      )}

      {/* Crash Dump Configuration */}
      <section>
        <button
          onClick={() => setShowConfig(!showConfig)}
          className="flex items-center gap-2 w-full text-left group mb-2 cursor-pointer hover:bg-surface-hover transition-colors duration-150 rounded-lg px-2 py-1.5 -mx-2"
        >
          <Settings className="w-4 h-4 text-text-tertiary" />
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] flex-1">
            Crash Dump Configuration
          </h2>
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
            data.dump_config.dump_enabled
              ? data.dump_config.issues.length > 0 ? "bg-warning/15 text-warning" : "bg-success/15 text-success"
              : "bg-danger/15 text-danger"
          }`}>
            {data.dump_config.dump_enabled
              ? data.dump_config.issues.length > 0 ? `${data.dump_config.issues.length} issue(s)` : "OK"
              : "Disabled"}
          </span>
          {showConfig ? <ChevronUp className="w-4 h-4 text-text-secondary" /> : <ChevronDown className="w-4 h-4 text-text-secondary" />}
        </button>
        <div className={`overflow-hidden transition-all duration-300 ${showConfig ? "max-h-[1000px] opacity-100" : "max-h-0 opacity-0"}`}>
          <DumpConfigPanel config={data.dump_config} onRepairComplete={fetchData} />
        </div>
      </section>

      {/* Unexpected Shutdowns */}
      <section>
        <button
          onClick={() => setShowShutdowns(!showShutdowns)}
          className="flex items-center gap-2 w-full text-left group mb-2 cursor-pointer hover:bg-surface-hover transition-colors duration-150 rounded-lg px-2 py-1.5 -mx-2"
        >
          <Zap className="w-4 h-4 text-text-tertiary" />
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] flex-1">
            Unexpected Shutdowns
          </h2>
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
            data.unexpected_shutdowns.length > 0 ? "bg-danger/15 text-danger" : "bg-success/15 text-success"
          }`}>
            {data.unexpected_shutdowns.length} event{data.unexpected_shutdowns.length !== 1 ? "s" : ""}
          </span>
          {showShutdowns ? <ChevronUp className="w-4 h-4 text-text-secondary" /> : <ChevronDown className="w-4 h-4 text-text-secondary" />}
        </button>
        <div className={`overflow-hidden transition-all duration-300 ${showShutdowns ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"}`}>
          <ShutdownsList shutdowns={data.unexpected_shutdowns} />
        </div>
      </section>

      {/* WER Reports */}
      <section>
        <button
          onClick={() => setShowWer(!showWer)}
          className="flex items-center gap-2 w-full text-left group mb-2 cursor-pointer hover:bg-surface-hover transition-colors duration-150 rounded-lg px-2 py-1.5 -mx-2"
        >
          <FileWarning className="w-4 h-4 text-text-tertiary" />
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] flex-1">
            Windows Error Reports
          </h2>
          <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-surface-hover text-text-secondary">
            {data.wer_reports.length} report{data.wer_reports.length !== 1 ? "s" : ""}
          </span>
          {showWer ? <ChevronUp className="w-4 h-4 text-text-secondary" /> : <ChevronDown className="w-4 h-4 text-text-secondary" />}
        </button>
        <div className={`overflow-hidden transition-all duration-300 ${showWer ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"}`}>
          <WerReportsList reports={data.wer_reports} />
        </div>
      </section>

      {/* Driver Changes */}
      <section>
        <button
          onClick={() => setShowDrivers(!showDrivers)}
          className="flex items-center gap-2 w-full text-left group mb-2 cursor-pointer hover:bg-surface-hover transition-colors duration-150 rounded-lg px-2 py-1.5 -mx-2"
        >
          <CircuitBoard className="w-4 h-4 text-text-tertiary" />
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] flex-1">
            Recent Driver Changes
          </h2>
          <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-surface-hover text-text-secondary">
            {(data.recent_driver_changes || []).length} change{(data.recent_driver_changes || []).length !== 1 ? "s" : ""}
          </span>
          {showDrivers ? <ChevronUp className="w-4 h-4 text-text-secondary" /> : <ChevronDown className="w-4 h-4 text-text-secondary" />}
        </button>
        <div className={`overflow-hidden transition-all duration-300 ${showDrivers ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0"}`}>
          <DriverChangesList changes={data.recent_driver_changes || []} />
        </div>
      </section>
    </div>
  );
}

/* ─── Hypothesis Card ─── */
function HypothesisCard({ hypothesis, expanded, onToggle }: {
  hypothesis: CrashHypothesis;
  expanded: boolean;
  onToggle: () => void;
}) {
  const confidenceColor = {
    High: "text-danger bg-danger/10 border-danger/20",
    Medium: "text-warning bg-warning/10 border-warning/20",
    Low: "text-accent bg-accent/10 border-accent/20",
  }[hypothesis.confidence] || "text-text-secondary bg-surface-hover border-border";

  const confidenceIcon = {
    High: <AlertOctagon className="w-4 h-4" />,
    Medium: <AlertTriangle className="w-4 h-4" />,
    Low: <Info className="w-4 h-4" />,
  }[hypothesis.confidence] || <Info className="w-4 h-4" />;

  return (
    <div className={`glass-panel overflow-hidden transition-all duration-300 ${expanded ? "ring-1 ring-accent/20" : ""}`}>
      <button
        onClick={onToggle}
        className="flex items-start gap-3 w-full text-left p-4 hover:bg-surface-hover transition-colors"
      >
        <div className={`flex items-center justify-center w-8 h-8 rounded-lg shrink-0 ${confidenceColor.split(" ").slice(1).join(" ")}`}>
          <span className={confidenceColor.split(" ")[0]}>{confidenceIcon}</span>
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-1">
            <span className={`text-[10px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider border ${confidenceColor}`}>
              {hypothesis.confidence}
            </span>
          </div>
          <h4 className="text-sm font-semibold text-text-primary">{hypothesis.title}</h4>
          <p className="text-xs text-text-secondary mt-1 line-clamp-2">{hypothesis.description}</p>
        </div>
        {expanded ? <ChevronUp className="w-4 h-4 text-text-tertiary shrink-0 mt-1" /> : <ChevronDown className="w-4 h-4 text-text-tertiary shrink-0 mt-1" />}
      </button>

      {expanded && (
        <div className="px-4 pb-4 border-t border-border">
          {/* Evidence */}
          {hypothesis.evidence.length > 0 && (
            <div className="mt-3">
              <h5 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-2">Evidence</h5>
              <ul className="space-y-1.5">
                {hypothesis.evidence.map((e, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                    <span className="text-accent mt-0.5 shrink-0">•</span>
                    <span className="break-all">{e}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Recommended Actions */}
          {hypothesis.recommended_actions.length > 0 && (
            <div className="mt-4">
              <h5 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider mb-2">Recommended Actions</h5>
              <ol className="space-y-1.5">
                {hypothesis.recommended_actions.map((a, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                    <span className="text-success font-bold shrink-0 w-4 text-right">{i + 1}.</span>
                    <span>{a}</span>
                  </li>
                ))}
              </ol>
            </div>
          )}

          {/* Search Web */}
          <button
            onClick={() => {
              const query = encodeURIComponent(`${hypothesis.title} Windows fix`);
              open(`https://www.google.com/search?q=${query}`);
            }}
            className="flex items-center gap-1.5 mt-4 px-3 py-1.5 rounded-lg text-xs
                       bg-accent/10 text-accent hover:bg-accent/20 transition-colors"
          >
            <Search className="w-3 h-3" />
            Search Web for Solutions
          </button>
        </div>
      )}
    </div>
  );
}

/* ─── Dump Config Panel ─── */
function DumpConfigPanel({
  config,
  onRepairComplete,
}: {
  config: CrashDumpConfig;
  onRepairComplete: () => void;
}) {
  const { isAdmin, promptAdmin } = useSafeAdmin();
  const { showToast } = useToast();
  const [repairing, setRepairing] = useState(false);

  const needsRepair = !config.dump_enabled || config.issues.length > 0;

  const handleRepair = async () => {
    if (!isAdmin) {
      promptAdmin();
      return;
    }
    setRepairing(true);
    try {
      const msg = await api.diagnostics.repairCrashDumpConfig();
      showToast(msg || "Crash dump & pagefile configuration repaired", "success");
      onRepairComplete();
    } catch (err) {
      showToast(
        `Failed to repair crash dump config: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    } finally {
      setRepairing(false);
    }
  };

  return (
    <div className="glass-panel p-4">
      <div className="grid grid-cols-2 gap-3 mb-4">
        <ConfigItem label="Dump Type" value={config.dump_type_label} status={config.dump_enabled ? "ok" : "error"} />
        <ConfigItem label="Auto Reboot" value={config.auto_reboot ? "Enabled" : "Disabled"} status="neutral" />
        <ConfigItem label="Dump File" value={config.dump_file_path} status="neutral" />
        <ConfigItem label="Minidump Dir" value={config.minidump_dir} status="neutral" />
        <ConfigItem
          label="Dump Drive Free Space"
          value={config.dump_drive_free_gb >= 0 ? `${config.dump_drive_free_gb.toFixed(1)} GB / ${config.dump_drive_total_gb.toFixed(0)} GB` : "Unknown"}
          status={config.dump_drive_free_gb >= 0 && config.dump_drive_free_gb < 2 ? "warning" : "ok"}
        />
        <ConfigItem
          label="Page File Size"
          value={config.pagefile_size_mb > 0 ? `${config.pagefile_size_mb.toFixed(0)} MB` : "Not detected"}
          status={config.pagefile_size_mb < 1 ? "warning" : "ok"}
        />
        <ConfigItem label="Overwrite Existing" value={config.overwrite_existing ? "Yes" : "No"} status="neutral" />
      </div>

      {config.issues.length > 0 && (
        <div className="mt-3 p-3 rounded-lg bg-warning/10 border border-warning/25">
          <h5 className="text-[10px] font-semibold text-warning uppercase tracking-wider mb-2">Issues</h5>
          <ul className="space-y-1">
            {config.issues.map((issue, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-warning">
                <XCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-warning" />
                {issue}
              </li>
            ))}
          </ul>
        </div>
      )}

      {config.recommendations.length > 0 && (
        <div className="mt-3 p-3 rounded-lg bg-accent/5 border border-accent/20">
          <h5 className="text-[10px] font-semibold text-accent uppercase tracking-wider mb-2">Recommendations</h5>
          <ul className="space-y-1">
            {config.recommendations.map((rec, i) => (
              <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5 text-accent" />
                {rec}
              </li>
            ))}
          </ul>
        </div>
      )}

      {needsRepair && (
        <div className="mt-4 pt-3 border-t border-border flex items-center justify-between gap-3 flex-wrap">
          <span className="text-xs text-text-secondary">
            Enable Small Memory Dumps (256 KB), `%SystemRoot%\Minidump`, and system-managed pagefile in 1 click.
          </span>
          <button
            type="button"
            onClick={handleRepair}
            disabled={repairing}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg text-xs font-semibold
                       bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50
                       transition-all shrink-0 cursor-pointer"
          >
            {repairing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wrench className="w-3.5 h-3.5" />
            )}
            <span>Fix Crash Dump & Pagefile Config</span>
            {!isAdmin && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] bg-on-accent/15 text-on-accent">
                <Lock className="w-2.5 h-2.5" />
                Admin
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
}

function ConfigItem({ label, value, status }: { label: string; value: string; status: "ok" | "warning" | "error" | "neutral" }) {
  const statusColor = {
    ok: "text-success",
    warning: "text-warning",
    error: "text-danger",
    neutral: "text-text-secondary",
  }[status];

  return (
    <div className="bg-surface rounded-lg p-2.5 border border-border">
      <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-0.5">{label}</span>
      <span className={`text-[12px] font-medium ${statusColor} break-all`}>{value}</span>
    </div>
  );
}

/* ─── Shutdowns List ─── */
function ShutdownsList({ shutdowns }: { shutdowns: UnexpectedShutdown[] }) {
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  if (shutdowns.length === 0) {
    return (
      <div className="glass-panel p-6 text-center">
        <CheckCircle2 className="w-8 h-8 text-success mx-auto mb-2" />
        <p className="text-sm text-text-secondary">No unexpected shutdowns detected</p>
        <p className="text-xs text-text-tertiary mt-1">Your system hasn't experienced any Kernel-Power 41 events</p>
      </div>
    );
  }

  return (
    <div className="glass-panel divide-y divide-border overflow-hidden">
      {shutdowns.map((s, i) => (
        <div key={i}>
          <button
            onClick={() => setExpandedIdx(expandedIdx === i ? null : i)}
            className="flex items-center gap-3 w-full text-left px-4 py-3 hover:bg-surface-hover transition-colors"
          >
            <div className={`w-2 h-2 rounded-full shrink-0 ${s.has_matching_dump ? "bg-warning" : "bg-danger"}`} />
            <span className="text-xs text-text-tertiary font-mono shrink-0 w-[140px]">{s.date}</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-hover text-text-secondary font-mono shrink-0">
              ID {s.event_id}
            </span>
            {s.bugcheck_code && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-danger/10 text-danger font-mono shrink-0">
                {s.bugcheck_code}
              </span>
            )}
            {!s.has_matching_dump && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-warning/10 text-warning shrink-0">
                No dump
              </span>
            )}
            <span className="flex-1" />
            {expandedIdx === i ? <ChevronUp className="w-3.5 h-3.5 text-text-tertiary" /> : <ChevronDown className="w-3.5 h-3.5 text-text-tertiary" />}
          </button>
          {expandedIdx === i && (
            <div className="px-4 pb-3 pt-1">
              <p className="text-xs text-text-secondary whitespace-pre-wrap bg-surface rounded-lg p-3 border border-border max-h-40 overflow-y-auto">
                {s.message || "No message available"}
              </p>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ─── WER Reports List ─── */
function WerReportsList({ reports }: { reports: WerReport[] }) {
  const { navigateWithIntent } = useNavigationIntent();
  if (reports.length === 0) {
    return (
      <div className="glass-panel p-6 text-center">
        <CheckCircle2 className="w-8 h-8 text-success mx-auto mb-2" />
        <p className="text-sm text-text-secondary">No Windows Error Reports found</p>
      </div>
    );
  }

  return (
    <div className="glass-panel overflow-hidden">
      <div className="max-h-[400px] overflow-y-auto divide-y divide-border">
        {reports.map((r, i) => (
          <div key={i} className="px-4 py-3 hover:bg-surface-hover transition-colors">
            <div className="flex items-center gap-2 mb-1 flex-wrap">
              <span className="text-xs text-text-tertiary font-mono">{r.date_created}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-hover text-text-secondary">
                {r.event_type}
              </span>
              {r.application && (
                <>
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent/10 text-accent font-mono">
                    {r.application}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateWithIntent("appinsights", { query: r.application })}
                    className="ml-auto text-[11px] font-medium text-accent hover:underline"
                  >
                    App Insights →
                  </button>
                </>
              )}
            </div>
            {r.description && (
              <p className="text-xs text-text-secondary mt-1 break-all">{r.description}</p>
            )}
            <p className="text-[10px] text-text-tertiary mt-1 font-mono truncate">{r.report_folder}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Driver Changes List ─── */
function DriverChangesList({ changes }: { changes: DriverChange[] }) {
  const { navigateWithIntent } = useNavigationIntent();
  if (changes.length === 0) {
    return (
      <div className="glass-panel p-6 text-center">
        <CheckCircle2 className="w-8 h-8 text-success mx-auto mb-2" />
        <p className="text-sm text-text-secondary">No recent driver changes detected</p>
      </div>
    );
  }

  return (
    <div className="glass-panel overflow-hidden">
      <div className="max-h-[400px] overflow-y-auto divide-y divide-border">
        {changes.map((d, i) => {
          const queryTarget = (d.driver_name || d.device_name || "").replace(/\.inf$/i, "");
          return (
            <div key={i} className="px-4 py-3 hover:bg-surface-hover transition-colors">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs text-text-tertiary font-mono">{d.date}</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-hover text-text-secondary">
                  {d.change_type}
                </span>
                {queryTarget && (
                  <button
                    type="button"
                    onClick={() => navigateWithIntent("drivers", { query: queryTarget })}
                    className="ml-auto text-[11px] font-medium text-accent hover:underline"
                  >
                    Inspect Driver →
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {d.driver_name && <span className="text-xs text-text-primary font-mono">{d.driver_name}</span>}
                {d.driver_version && <span className="text-[10px] text-text-tertiary">v{d.driver_version}</span>}
              </div>
              {d.device_name && <p className="text-[10px] text-text-tertiary mt-0.5">{d.device_name}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
