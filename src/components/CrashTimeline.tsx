import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../api";
import { usePageVisible } from "./Layout";
import {
  FileWarning,
  Bomb,
  Zap,
  AlertCircle,
  Info,
  RefreshCw,
  Filter,
  ChevronDown,
  ChevronUp,
  Clock,
  Search,
  Layers,
  Shield,
  Cpu,
  Link2,
  Calendar,
} from "lucide-react";
import { useToast } from "./ToastProvider";

// ─── Types matching Rust structs ───

type EventKind =
  | "minidump"
  | "bsod_record"
  | "unexpected_shutdown"
  | "wer_crash"
  | "reliability_failure"
  | "critical_event"
  | "driver_change";

interface TimelineEvent {
  timestamp: string;
  kind: EventKind;
  severity: "critical" | "warning" | "info";
  title: string;
  summary: string;
  details: [string, string][];
  correlated: boolean;
}

interface CrashTimelineResult {
  events: TimelineEvent[];
  crash_timestamps: string[];
  total_crashes: number;
  total_app_crashes: number;
  date_range_days: number;
}

// ─── Helpers ───

const KIND_META: Record<EventKind, { label: string; color: string; bg: string; border: string; icon: React.ReactNode }> = {
  minidump:             { label: "Minidump",          color: "text-red-400",    bg: "bg-red-500/10",    border: "border-red-500/30",    icon: <Bomb className="w-3.5 h-3.5" /> },
  bsod_record:          { label: "BSOD",              color: "text-red-400",    bg: "bg-red-500/10",    border: "border-red-500/30",    icon: <Bomb className="w-3.5 h-3.5" /> },
  unexpected_shutdown:  { label: "Unclean Shutdown",  color: "text-orange-400", bg: "bg-orange-500/10", border: "border-orange-500/30", icon: <Zap className="w-3.5 h-3.5" /> },
  wer_crash:            { label: "App Crash",         color: "text-yellow-400", bg: "bg-yellow-500/10", border: "border-yellow-500/30", icon: <FileWarning className="w-3.5 h-3.5" /> },
  reliability_failure:  { label: "Reliability",       color: "text-amber-400",  bg: "bg-amber-500/10",  border: "border-amber-500/30",  icon: <Shield className="w-3.5 h-3.5" /> },
  critical_event:       { label: "System Event",      color: "text-blue-400",   bg: "bg-blue-500/10",   border: "border-blue-500/30",   icon: <AlertCircle className="w-3.5 h-3.5" /> },
  driver_change:        { label: "Driver Event",      color: "text-violet-400", bg: "bg-violet-500/10", border: "border-violet-500/30", icon: <Cpu className="w-3.5 h-3.5" /> },
};

const ALL_KINDS: EventKind[] = [
  "minidump", "bsod_record", "unexpected_shutdown", "wer_crash",
  "reliability_failure", "critical_event", "driver_change",
];

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: "short", day: "numeric", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  } catch { return iso; }
}

function dateLabel(iso: string) {
  try {
    const d = new Date(iso);
    const today = new Date();
    const diff = Math.floor((today.getTime() - d.getTime()) / 86400000);
    if (diff === 0) return "Today";
    if (diff === 1) return "Yesterday";
    return d.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  } catch { return iso.slice(0, 10); }
}

function dayKey(iso: string) {
  return iso.slice(0, 10);
}

// ─── Event row component ───

function EventRow({ event }: { event: TimelineEvent }) {
  const [expanded, setExpanded] = useState(false);
  const meta = KIND_META[event.kind] ?? KIND_META.critical_event;
  const isCrash = event.kind === "minidump" || event.kind === "bsod_record" || event.kind === "unexpected_shutdown";

  return (
    <div
      className={`relative rounded-xl border transition-all duration-200 overflow-hidden
        ${meta.bg} ${meta.border}
        ${event.correlated && !isCrash ? "ring-1 ring-red-500/20" : ""}
        ${expanded ? "shadow-lg" : "hover:border-opacity-60"}
      `}
    >
      {/* Correlated indicator strip */}
      {event.correlated && !isCrash && (
        <div className="absolute left-0 top-0 bottom-0 w-0.5 bg-red-500/60" />
      )}

      <button
        className="w-full flex items-start gap-3 px-4 py-3 text-left"
        onClick={() => setExpanded(e => !e)}
      >
        {/* Icon */}
        <div className={`mt-0.5 shrink-0 ${meta.color}`}>{meta.icon}</div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold uppercase border ${meta.bg} ${meta.color} ${meta.border}`}>
              {meta.label}
            </span>
            {event.correlated && !isCrash && (
              <span className="flex items-center gap-0.5 text-[9px] text-red-400/80 font-medium">
                <Link2 className="w-2.5 h-2.5" /> near crash
              </span>
            )}
            {event.severity === "critical" && !isCrash && (
              <span className="text-[9px] px-1 py-0.5 rounded bg-danger/20 text-danger border border-danger/20 font-semibold uppercase">critical</span>
            )}
          </div>
          <p className="text-sm font-semibold text-text-primary mt-0.5 truncate">{event.title}</p>
          {!expanded && (
            <p className="text-xs text-text-tertiary mt-0.5 truncate">{event.summary}</p>
          )}
        </div>

        {/* Timestamp + chevron */}
        <div className="shrink-0 flex flex-col items-end gap-1">
          <span className="text-[10px] text-text-tertiary font-mono whitespace-nowrap">
            {new Date(event.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </span>
          {expanded
            ? <ChevronUp className="w-3 h-3 text-text-tertiary" />
            : <ChevronDown className="w-3 h-3 text-text-tertiary" />}
        </div>
      </button>

      {/* Expanded detail panel */}
      {expanded && (
        <div className="px-4 pb-4 space-y-3 border-t border-white/5">
          <p className="text-xs text-text-secondary mt-3 leading-relaxed">{event.summary}</p>
          {event.details.length > 0 && (
            <div className="rounded-lg bg-black/20 border border-white/5 divide-y divide-white/5 overflow-hidden">
              {event.details.map(([k, v]) => (
                <div key={k} className="flex gap-3 px-3 py-2">
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold w-24 shrink-0 pt-px">{k}</span>
                  <span className="text-[11px] text-text-secondary font-mono break-all flex-1">{v || "—"}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-[10px] text-text-tertiary">
            <Clock className="w-3 h-3 inline mr-1" />
            {formatDate(event.timestamp)}
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Day group component ───

function DayGroup({ day, events }: { day: string; events: TimelineEvent[] }) {
  const hasCrash = events.some(e =>
    e.kind === "minidump" || e.kind === "bsod_record" || e.kind === "unexpected_shutdown"
  );
  return (
    <div>
      {/* Day header */}
      <div className={`flex items-center gap-3 mb-3 mt-2`}>
        <div className={`flex items-center gap-2 px-3 py-1 rounded-full text-[11px] font-semibold border ${
          hasCrash
            ? "bg-red-500/10 text-red-400 border-red-500/20"
            : "bg-surface text-text-tertiary border-border"
        }`}>
          <Calendar className="w-3 h-3" />
          {dateLabel(day)}
          <span className="opacity-60">·</span>
          {events.length} event{events.length !== 1 ? "s" : ""}
          {hasCrash && <Bomb className="w-3 h-3 ml-0.5" />}
        </div>
        <div className="flex-1 h-px bg-border" />
      </div>
      <div className="flex flex-col gap-2">
        {events.map((ev, i) => <EventRow key={`${ev.timestamp}-${i}`} event={ev} />)}
      </div>
    </div>
  );
}

// ─── Main Component ───

export default function CrashTimeline() {
  const [data, setData] = useState<CrashTimelineResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<Set<EventKind>>(new Set(ALL_KINDS));
  const [showOnlyCorrelated, setShowOnlyCorrelated] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const isVisible = usePageVisible("crashtimeline");
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.diagnostics.getCrashTimeline(days);
      setData(result);
    } catch (e) {
      showToastRef.current(`Failed to load timeline: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setLoading(false);
    }
  }, [days]);

  useEffect(() => {
    if (!isVisible) return;
    load();
  }, [isVisible, load]);

  const toggleKind = (k: EventKind) => {
    setKindFilter(prev => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  };

  // Filter events
  const filtered = (data?.events ?? []).filter(ev => {
    if (!kindFilter.has(ev.kind)) return false;
    if (showOnlyCorrelated && !ev.correlated) return false;
    if (search) {
      const q = search.toLowerCase();
      return ev.title.toLowerCase().includes(q) || ev.summary.toLowerCase().includes(q);
    }
    return true;
  });

  // Group by day
  const grouped = filtered.reduce<Record<string, TimelineEvent[]>>((acc, ev) => {
    const key = dayKey(ev.timestamp);
    if (!acc[key]) acc[key] = [];
    acc[key].push(ev);
    return acc;
  }, {});
  const days_sorted = Object.keys(grouped).sort().reverse();

  const crashCount = data?.total_crashes ?? 0;
  const appCrashCount = data?.total_app_crashes ?? 0;

  return (
    <div className="flex flex-col gap-5 animate-fade-in h-full">
      {/* Header */}
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-lg font-bold text-text-primary flex items-center gap-2">
            <Layers className="w-5 h-5 text-accent" />
            Unified Crash Timeline
          </h1>
          <p className="text-xs text-text-tertiary mt-0.5">
            Correlates BSOD dumps, unexpected shutdowns, app crashes, driver events, and system errors into one view.
            <span className="text-accent/70 ml-1">Events within 5 min of a crash are highlighted.</span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={e => setDays(Number(e.target.value))}
            className="glass-input h-8 px-2 text-xs"
          >
            <option value={7} className="bg-[#1a1a2e] text-gray-200">Last 7 days</option>
            <option value={14} className="bg-[#1a1a2e] text-gray-200">Last 14 days</option>
            <option value={30} className="bg-[#1a1a2e] text-gray-200">Last 30 days</option>
            <option value={60} className="bg-[#1a1a2e] text-gray-200">Last 60 days</option>
            <option value={90} className="bg-[#1a1a2e] text-gray-200">Last 90 days</option>
          </select>
          <button
            onClick={load}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-border
                       text-text-secondary hover:bg-surface-hover text-xs font-medium transition-all disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stats */}
      {data && (
        <div className="grid grid-cols-4 gap-3">
          {[
            { label: "BSOD / Shutdowns", value: crashCount, color: "text-danger", bg: "bg-danger/10 border-danger/20", icon: <Bomb className="w-4 h-4" /> },
            { label: "App Crashes", value: appCrashCount, color: "text-yellow-400", bg: "bg-yellow-500/10 border-yellow-500/20", icon: <FileWarning className="w-4 h-4" /> },
            { label: "Total Events", value: data.events.length, color: "text-text-primary", bg: "bg-surface border-border", icon: <Layers className="w-4 h-4" /> },
            { label: "Correlated", value: data.events.filter(e => e.correlated).length, color: "text-accent", bg: "bg-accent/10 border-accent/20", icon: <Link2 className="w-4 h-4" /> },
          ].map(({ label, value, color, bg, icon }) => (
            <div key={label} className={`flex flex-col gap-1 px-4 py-3 rounded-xl border ${bg}`}>
              <div className={`${color}`}>{icon}</div>
              <span className={`text-xl font-bold ${color}`}>{value}</span>
              <span className="text-[10px] text-text-tertiary">{label}</span>
            </div>
          ))}
        </div>
      )}

      {/* Search & Filter bar */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary pointer-events-none" />
            <input
              type="text"
              placeholder="Search events..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="glass-input w-full h-8 pl-8 pr-3 text-xs"
            />
          </div>
          <button
            onClick={() => setShowOnlyCorrelated(s => !s)}
            className={`flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-medium border transition-all ${
              showOnlyCorrelated
                ? "bg-red-500/15 text-red-400 border-red-500/30"
                : "bg-surface text-text-tertiary border-border hover:text-text-secondary"
            }`}
          >
            <Link2 className="w-3 h-3" />
            Near crashes only
          </button>
          <button
            onClick={() => setShowFilters(s => !s)}
            className={`flex items-center gap-1.5 px-3 h-8 rounded-lg text-xs font-medium border transition-all ${
              showFilters
                ? "bg-accent/15 text-accent border-accent/30"
                : "bg-surface text-text-tertiary border-border hover:text-text-secondary"
            }`}
          >
            <Filter className="w-3 h-3" />
            Filter types
            {kindFilter.size < ALL_KINDS.length && (
              <span className="w-4 h-4 rounded-full bg-accent text-white text-[8px] flex items-center justify-center font-bold">
                {ALL_KINDS.length - kindFilter.size}
              </span>
            )}
          </button>
        </div>

        {/* Kind filter chips */}
        {showFilters && (
          <div className="flex flex-wrap gap-2 p-3 rounded-xl bg-surface border border-border animate-fade-in">
            {ALL_KINDS.map(k => {
              const meta = KIND_META[k];
              const active = kindFilter.has(k);
              return (
                <button
                  key={k}
                  onClick={() => toggleKind(k)}
                  className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all ${
                    active ? `${meta.bg} ${meta.color} ${meta.border}` : "bg-surface-hover text-text-tertiary border-border opacity-50"
                  }`}
                >
                  {meta.icon}
                  {meta.label}
                </button>
              );
            })}
            <button
              onClick={() => setKindFilter(new Set(ALL_KINDS))}
              className="text-[10px] text-accent/70 hover:text-accent ml-auto"
            >
              Reset
            </button>
          </div>
        )}
      </div>

      {/* Timeline */}
      <div className="flex-1 overflow-y-auto min-h-0 space-y-5">
        {loading ? (
          <div className="flex flex-col gap-3">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="flex flex-col gap-2">
                {i === 0 && <div className="h-6 w-36 shimmer rounded-full" />}
                <div className={`h-16 shimmer rounded-xl`} style={{ animationDelay: `${i * 80}ms` }} />
              </div>
            ))}
          </div>
        ) : days_sorted.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-text-tertiary gap-3">
            <Info className="w-10 h-10 opacity-30" />
            <div className="text-center">
              <p className="text-sm font-medium text-text-secondary">No events found</p>
              <p className="text-xs mt-1">
                {search || showOnlyCorrelated || kindFilter.size < ALL_KINDS.length
                  ? "Try clearing your filters"
                  : `No crash-related events in the last ${days} days`}
              </p>
            </div>
          </div>
        ) : (
          days_sorted.map(day => (
            <DayGroup key={day} day={day} events={grouped[day]} />
          ))
        )}
        {!loading && data && filtered.length > 0 && (
          <p className="text-center text-[10px] text-text-tertiary py-4">
            Showing {filtered.length} of {data.events.length} events · {data.date_range_days}-day window
          </p>
        )}
      </div>
    </div>
  );
}
