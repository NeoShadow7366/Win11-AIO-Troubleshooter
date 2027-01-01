import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../api";
import {
  Bell,
  BellOff,
  RefreshCw,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Cpu,
  MemoryStick,
  HardDrive,
  FileWarning,
  Bomb,
  Settings2,
  ChevronDown,
  ChevronUp,
  Clock,
  Gauge,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import { useToast } from "./ToastProvider";
import { usePageVisible } from "./Layout";
import { useNavigate } from "../contexts/AppContexts";
import FluentSwitch from "./FluentSwitch";
import type { AlertRule, FiredAlert, AlertCheckResult } from "../types";

// ─── Helpers ───

const STORAGE_KEY = "smart_alert_rules";
const HISTORY_KEY = "smart_alert_history";
const INTERVAL_KEY = "smart_alert_interval_sec";
const MAX_HISTORY = 50;

function loadRules(defaults: AlertRule[]): AlertRule[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return defaults;
    const saved: AlertRule[] = JSON.parse(stored);
    // Merge: keep new defaults for unknown rules, apply stored for known ones
    return defaults.map(def => saved.find(s => s.id === def.id) ?? def);
  } catch { return defaults; }
}

function saveRules(rules: AlertRule[]) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(rules));
  window.dispatchEvent(new Event("smart-alerts-config-changed"));
}

function loadHistory(): FiredAlert[] {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch { return []; }
}

function appendHistory(alerts: FiredAlert[]) {
  const prev = loadHistory();
  const next = [...alerts, ...prev].slice(0, MAX_HISTORY);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
}

function categoryIcon(cat: string, className = "w-4 h-4") {
  switch (cat) {
    case "cpu":            return <Cpu className={className} />;
    case "ram":            return <MemoryStick className={className} />;
    case "disk":           return <HardDrive className={className} />;
    case "events":         return <FileWarning className={className} />;
    case "minidump":       return <Bomb className={className} />;
    case "ai_diagnostics": return <Sparkles className={className} />;
    default:               return <AlertTriangle className={className} />;
  }
}

function severityColor(sev: string) {
  return sev === "critical" ? "text-danger" : "text-warning";
}
function severityBg(sev: string) {
  return sev === "critical"
    ? "bg-danger/10 border-danger/20"
    : "bg-warning/10 border-warning/20";
}

function formatTs(ts: number) {
  return new Date(ts * 1000).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

// ─── Rule Editor Card ───

function RuleCard({ rule, onChange }: { rule: AlertRule; onChange: (r: AlertRule) => void }) {
  const [expanded, setExpanded] = useState(false);
  const hasThreshold = rule.category !== "minidump";

  const thresholdLabel = () => {
    switch (rule.category) {
      case "cpu":
      case "ram":    return `${rule.threshold.toFixed(0)}%`;
      case "disk":   return `< ${rule.threshold.toFixed(0)}% free`;
      case "events": return `≥ ${rule.threshold.toFixed(0)} events/5min`;
      default:       return "";
    }
  };

  return (
    <div className={`glass-panel p-4 transition-all duration-200 ${rule.enabled ? "border-border" : "opacity-60"}`}>
      <div className="flex items-center gap-3">
        <span className={`${rule.enabled ? "text-accent" : "text-text-tertiary"}`}>
          {categoryIcon(rule.category)}
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-text-primary">{rule.label}</span>
            {hasThreshold && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-surface border border-border text-text-tertiary font-mono">
                {thresholdLabel()}
              </span>
            )}
          </div>
          <p className="text-xs text-text-tertiary mt-0.5 truncate">{rule.description}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {hasThreshold && (
            <button
              type="button"
              aria-label={`Configure ${rule.label} threshold`}
              aria-expanded={expanded}
              onClick={() => setExpanded(e => !e)}
              className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all"
            >
              <Settings2 className="w-3 h-3" />
              {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
          {/* Toggle */}
          <FluentSwitch
            checked={rule.enabled}
            onChange={(enabled) => onChange({ ...rule, enabled })}
            ariaLabel={`Enable ${rule.label}`}
          />
        </div>
      </div>

      {/* Threshold slider */}
      {expanded && hasThreshold && (
        <div className="mt-4 pt-3 border-t border-border space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-tertiary">Threshold</span>
            <span className="text-text-primary font-mono font-semibold">{thresholdLabel()}</span>
          </div>
          <input
            type="range"
            aria-label={`${rule.label} threshold`}
            min={rule.category === "disk" ? 2 : rule.category === "events" ? 1 : 50}
            max={rule.category === "disk" ? 40 : rule.category === "events" ? 50 : 99}
            step={rule.category === "events" ? 1 : 1}
            value={rule.threshold}
            onChange={e => onChange({ ...rule, threshold: Number(e.target.value) })}
            className="w-full accent-accent"
          />
          <div className="flex justify-between text-[10px] text-text-tertiary">
            <span>{rule.category === "disk" ? "2% free (very low)" : rule.category === "events" ? "1 event" : "50%"}</span>
            <span>{rule.category === "disk" ? "40% free (conservative)" : rule.category === "events" ? "50 events" : "99%"}</span>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Alert History Item ───

function AlertItem({
  alert,
  onInspectAi,
}: {
  alert: FiredAlert;
  onInspectAi?: (alert: FiredAlert) => void;
}) {
  const isAi = alert.source === "ai_diagnostics";
  const handleInspect = () => {
    if (isAi && onInspectAi) onInspectAi(alert);
  };

  return (
    <div
      role={isAi ? "button" : undefined}
      tabIndex={isAi ? 0 : undefined}
      onClick={isAi ? handleInspect : undefined}
      onKeyDown={
        isAi
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleInspect();
              }
            }
          : undefined
      }
      className={`flex items-start gap-3 px-4 py-3 rounded-xl border ${severityBg(alert.severity)} animate-fade-in ${
        isAi ? "cursor-pointer hover:border-accent/50 transition-colors" : ""
      }`}
    >
      <span className={`mt-0.5 shrink-0 ${severityColor(alert.severity)}`}>
        {alert.severity === "critical"
          ? <AlertCircle className="w-4 h-4" />
          : <AlertTriangle className="w-4 h-4" />
        }
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-semibold text-text-primary">{alert.title}</span>
          <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase border ${
            alert.severity === "critical" ? "bg-danger/20 text-danger border-danger/30" : "bg-warning/20 text-warning border-warning/30"
          }`}>
            {alert.severity}
          </span>
          {isAi && (
            <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-semibold bg-accent/15 text-accent border border-accent/30">
              <Sparkles className="w-2.5 h-2.5" />
              AI Diagnostics
            </span>
          )}
          {isAi && alert.confidence && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-surface border border-border text-text-secondary font-medium">
              {alert.confidence} Confidence
            </span>
          )}
        </div>
        <p className="text-xs text-text-secondary mt-0.5">{alert.message}</p>
        <div className="flex items-center gap-3 mt-1.5 text-[10px] text-text-tertiary">
          <span className="flex items-center gap-1.5">
            <Clock className="w-3 h-3" />
            {formatTs(alert.timestamp)}
          </span>
          {isAi && (
            <span className="inline-flex items-center gap-1 text-accent font-medium">
              <span>Inspect in AI Diagnostics</span>
              <ArrowRight className="w-3 h-3" />
            </span>
          )}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="flex items-center gap-0.5 text-xs text-text-tertiary font-mono">
          {categoryIcon(alert.category, "w-3 h-3")}
        </div>
      </div>
    </div>
  );
}

// ─── Live Metric Bar ───

function MetricBar({ label, value, warn = 80, critical = 95 }: { label: string; value: number; warn?: number; critical?: number }) {
  const color = value >= critical ? "bg-danger" : value >= warn ? "bg-warning" : "bg-success";
  const textColor = value >= critical ? "text-danger" : value >= warn ? "text-warning" : "text-success";
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs text-text-tertiary w-10 shrink-0">{label}</span>
      <div className="flex-1 h-2 rounded-full bg-surface overflow-hidden">
        <div className={`h-full rounded-full transition-all duration-500 ${color}`} style={{ width: `${Math.min(value, 100)}%` }} />
      </div>
      <span className={`text-xs font-mono font-semibold w-10 text-right ${textColor}`}>{value.toFixed(0)}%</span>
    </div>
  );
}

// ─── Main Component ───

export default function SmartAlerts() {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [loadingRules, setLoadingRules] = useState(true);
  const [checking, setChecking] = useState(false);
  const [lastResult, setLastResult] = useState<AlertCheckResult | null>(null);
  const [activeAlerts, setActiveAlerts] = useState<FiredAlert[]>([]);
  const [history, setHistory] = useState<FiredAlert[]>(loadHistory);
  const [tab, setTab] = useState<"alerts" | "rules" | "history">("alerts");
  const [pollingInterval, setPollingInterval] = useState(() => {
    const saved = Number(localStorage.getItem(INTERVAL_KEY) || "60");
    return [30, 60, 120, 300].includes(saved) ? saved : 60;
  }); // seconds
  const [countdown, setCountdown] = useState(0);

  const isVisible = usePageVisible("smartalerts");
  const navigate = useNavigate();
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const handleInspectAiAlert = useCallback(
    (alert: FiredAlert) => {
      navigate("aidiagnostics", {
        query: alert.scan_id,
        toolId: alert.finding_id,
      });
    },
    [navigate]
  );

  useEffect(() => {
    const onHistoryChanged = () => setHistory(loadHistory());
    window.addEventListener("smart-alerts-history-changed", onHistoryChanged);
    return () => window.removeEventListener("smart-alerts-history-changed", onHistoryChanged);
  }, []);

  const rulesRef = useRef(rules);
  rulesRef.current = rules;
  const isCheckingRef = useRef(false);

  const runCheck = useCallback(async (silent = false) => {
    const currentRules = rulesRef.current;
    if (currentRules.length === 0 || isCheckingRef.current) return;
    isCheckingRef.current = true;
    setChecking(true);
    try {
      const result = await api.maintenance.checkAlerts(currentRules);
      setLastResult(result);
      setActiveAlerts(result.fired);
      if (result.fired.length > 0) {
        appendHistory(result.fired);
        setHistory(loadHistory());
        if (!silent) {
          const critical = result.fired.filter(a => a.severity === "critical").length;
          const warning = result.fired.filter(a => a.severity === "warning").length;
          const msg = critical > 0
            ? `${critical} critical alert${critical > 1 ? "s" : ""} detected`
            : `${warning} warning${warning > 1 ? "s" : ""} detected`;
          showToastRef.current(msg, critical > 0 ? "error" : "warning");
        }
      } else if (!silent) {
        showToastRef.current("All checks passed — no alerts", "success");
      }
    } catch (e) {
      if (!silent) showToastRef.current(`Alert check failed: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      isCheckingRef.current = false;
      setChecking(false);
      setCountdown(pollingInterval);
    }
  }, [pollingInterval]);

  // Load default rules from backend, then merge with localStorage
  useEffect(() => {
    let mounted = true;
    api.maintenance.getDefaultAlertRules()
      .then(defaults => {
        if (!mounted) return;
        const loaded = loadRules(defaults);
        setRules(loaded);
        rulesRef.current = loaded;
      })
      .catch(() => {
        if (!mounted) return;
        setRules(loadRules([]));
      })
      .finally(() => {
        if (mounted) setLoadingRules(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  // Countdown timer for automatic re-check
  const isCountingDown = countdown > 0;
  useEffect(() => {
    if (!isVisible || !isCountingDown) return;
    const timer = setInterval(() => {
      setCountdown(prev => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isVisible, isCountingDown]);

  // Trigger check when countdown reaches 0
  useEffect(() => {
    if (countdown === 0 && !loadingRules && isVisible) {
      runCheck(true);
    }
  }, [countdown, loadingRules, isVisible, runCheck]);

  const updateRule = (updated: AlertRule) => {
    const next = rules.map(r => r.id === updated.id ? updated : r);
    setRules(next);
    saveRules(next);
  };

  const clearHistory = () => {
    localStorage.removeItem(HISTORY_KEY);
    setHistory([]);
  };

  const criticalCount = activeAlerts.filter(a => a.severity === "critical").length;
  const warningCount = activeAlerts.filter(a => a.severity === "warning").length;

  return (
    <div className="flex flex-col gap-5 animate-fade-in h-full">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className={`flex items-center justify-center w-10 h-10 rounded-xl ${
            criticalCount > 0 ? "bg-danger/15 text-danger" :
            warningCount > 0 ? "bg-warning/15 text-warning" :
            "bg-success/15 text-success"
          }`}>
            {criticalCount > 0 ? <Bell className="w-5 h-5" /> :
             warningCount > 0 ? <Bell className="w-5 h-5" /> :
             <BellOff className="w-5 h-5" />}
          </div>
          <div>
            <h2 className="sr-only">Smart Alerts</h2>
            <p className="text-xs font-medium text-text-secondary">
              {lastResult
                ? `Last checked ${formatTs(lastResult.checked_at)} · next in ${countdown}s`
                : "Ready to monitor"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Poll interval */}
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border">
            <Gauge className="w-3.5 h-3.5 text-text-tertiary" />
            <select
              value={pollingInterval}
              onChange={e => {
                const next = Number(e.target.value);
                setPollingInterval(next);
                setCountdown(next);
                localStorage.setItem(INTERVAL_KEY, String(next));
                window.dispatchEvent(new Event("smart-alerts-config-changed"));
              }}
              aria-label="Alert polling interval"
              className="bg-transparent text-xs text-text-secondary border-none outline-none"
            >
              <option value={30}>30s</option>
              <option value={60}>1 min</option>
              <option value={120}>2 min</option>
              <option value={300}>5 min</option>
            </select>
          </div>
          <button
            onClick={() => runCheck(false)}
            disabled={checking || loadingRules}
            className="flex items-center gap-2 px-4 py-2 rounded-lg bg-surface border border-border
                       text-text-secondary hover:bg-surface-hover hover:text-text-primary
                       text-xs font-medium transition-all duration-200 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checking ? "animate-spin" : ""}`} />
            Check Now
          </button>
        </div>
      </div>

      {/* Live metrics bar */}
      {lastResult && (
        <div className="glass-panel px-5 py-4 flex flex-col gap-2.5">
          <span className="text-[11px] text-text-tertiary uppercase tracking-wider font-semibold mb-0.5">Live System Metrics</span>
          <MetricBar label="CPU" value={lastResult.cpu_pct} />
          <MetricBar label="RAM" value={lastResult.ram_pct} />
        </div>
      )}

      {/* Status summary */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: "Critical", count: criticalCount, color: "text-danger", bg: "bg-danger/10 border-danger/20" },
          { label: "Warning", count: warningCount, color: "text-warning", bg: "bg-warning/10 border-warning/20" },
          { label: "History", count: history.length, color: "text-text-secondary", bg: "bg-surface border-border" },
        ].map(({ label, count, color, bg }) => (
          <div key={label} className={`flex flex-col items-center py-3 rounded-xl border ${bg}`}>
            <span className={`text-2xl font-bold ${color}`}>{count}</span>
            <span className="text-xs text-text-tertiary mt-1">{label}</span>
          </div>
        ))}
      </div>

      {/* Tabs */}
      <div className="flex gap-1 p-1 bg-surface rounded-xl border border-border">
        {([["alerts", "Active Alerts"], ["rules", "Alert Rules"], ["history", "History"]] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex-1 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 ${
              tab === key ? "bg-accent text-on-accent shadow-sm" : "text-text-secondary hover:text-text-primary"
            }`}
          >
            {label}
            {key === "alerts" && activeAlerts.length > 0 && (
              <span className={`ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                tab === key ? "bg-black/15" : "bg-accent/15 text-accent"
              }`}>{activeAlerts.length}</span>
            )}
          </button>
        ))}
      </div>

      {/* Tab content */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {tab === "alerts" && (
          <div className="flex flex-col gap-3">
            {checking && (
              <div className="flex items-center gap-2 text-xs text-text-tertiary px-1">
                <RefreshCw className="w-3 h-3 animate-spin" />
                Checking system conditions...
              </div>
            )}
            {activeAlerts.length === 0 && !checking ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3 text-text-tertiary">
                <CheckCircle2 className="w-10 h-10 text-success/60" />
                <div className="text-center">
                  <p className="text-sm font-medium text-text-secondary">All Clear</p>
                  <p className="text-xs mt-1">No alerts are currently fired. System looks healthy.</p>
                </div>
              </div>
            ) : (
              activeAlerts.map((alert, i) => (
                <AlertItem key={`${alert.rule_id}-${i}`} alert={alert} onInspectAi={handleInspectAiAlert} />
              ))
            )}
          </div>
        )}

        {tab === "rules" && (
          <div className="flex flex-col gap-3">
            {loadingRules ? (
              [...Array(5)].map((_, i) => (
                <div key={i} className="h-16 shimmer rounded-xl" style={{ animationDelay: `${i * 80}ms` }} />
              ))
            ) : (
              rules.map(rule => <RuleCard key={rule.id} rule={rule} onChange={updateRule} />)
            )}
            <p className="text-[11px] text-text-tertiary text-center mt-2">
              Rules are saved locally. Changes take effect on the next check.
            </p>
          </div>
        )}

        {tab === "history" && (
          <div className="flex flex-col gap-3">
            {history.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 gap-3 text-text-tertiary">
                <Clock className="w-10 h-10 opacity-30" />
                <p className="text-sm">No alert history yet</p>
              </div>
            ) : (
              <>
                <div className="flex justify-between items-center">
                  <span className="text-xs text-text-tertiary">{history.length} past alert{history.length !== 1 ? "s" : ""}</span>
                  <button onClick={clearHistory} className="text-xs text-danger/70 hover:text-danger transition-colors">
                    Clear History
                  </button>
                </div>
                {history.map((alert, i) => (
                  <AlertItem key={i} alert={alert} onInspectAi={handleInspectAiAlert} />
                ))}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
