import { useState, useCallback, useEffect, useId, useRef, useMemo } from "react";
import { api } from "../api";
import { open } from "@tauri-apps/plugin-shell";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import {
  RefreshCw,
  Search,
  X,
  Download,
  ChevronRight,
  AlertCircle,
  AlertTriangle,
  Info,
  CheckCircle2,
  Monitor,
  AppWindow,
  Cpu,
  Calendar,
  Timer,
} from "lucide-react";
import { useToast } from "./ToastProvider";
import { usePageVisible } from "./Layout";
import type { ReliabilityRecord, StabilityIndexEntry } from "../types";

// ─── Constants ────────────────────────────────────────────────────────────────

const RECORD_TYPES = [
  "ApplicationFailure",
  "WindowsFailure",
  "MiscellaneousFailure",
  "Warning",
  "Information",
] as const;

type RecordType = (typeof RECORD_TYPES)[number];

const TYPE_META: Record<
  RecordType,
  { label: string; color: string; bg: string; border: string; icon: () => JSX.Element }
> = {
  ApplicationFailure: {
    label: "App Failure",
    color: "text-danger",
    bg: "bg-danger/10",
    border: "border-danger/20",
    icon: () => <AppWindow className="w-3.5 h-3.5" />,
  },
  WindowsFailure: {
    label: "Windows Failure",
    color: "text-danger",
    bg: "bg-danger/10",
    border: "border-danger/20",
    icon: () => <Monitor className="w-3.5 h-3.5" />,
  },
  MiscellaneousFailure: {
    label: "Misc Failure",
    color: "text-[#fb923c]",
    bg: "bg-[#fb923c]/10",
    border: "border-[#fb923c]/20",
    icon: () => <Cpu className="w-3.5 h-3.5" />,
  },
  Warning: {
    label: "Warning",
    color: "text-warning",
    bg: "bg-warning/10",
    border: "border-warning/20",
    icon: () => <AlertTriangle className="w-3.5 h-3.5" />,
  },
  Information: {
    label: "Information",
    color: "text-[#38bdf8]",
    bg: "bg-[#38bdf8]/10",
    border: "border-[#38bdf8]/20",
    icon: () => <Info className="w-3.5 h-3.5" />,
  },
};

const TYPE_ICON_LARGE: Record<RecordType, () => JSX.Element> = {
  ApplicationFailure:   () => <AlertCircle   className="w-4 h-4 text-danger" />,
  WindowsFailure:       () => <AlertCircle   className="w-4 h-4 text-danger" />,
  MiscellaneousFailure: () => <AlertCircle   className="w-4 h-4 text-[#fb923c]" />,
  Warning:              () => <AlertTriangle className="w-4 h-4 text-warning" />,
  Information:          () => <Info          className="w-4 h-4 text-[#38bdf8]" />,
};

const TYPE_ROW_LABELS: { type: RecordType; label: string }[] = [
  { type: "ApplicationFailure",   label: "Application Failures" },
  { type: "WindowsFailure",       label: "Windows Failures" },
  { type: "MiscellaneousFailure", label: "Miscellaneous Failures" },
  { type: "Warning",              label: "Warnings" },
  { type: "Information",          label: "Information" },
];

const DATE_RANGES = [
  { label: "7 days",  value: 7  },
  { label: "14 days", value: 14 },
  { label: "30 days", value: 30 },
  { label: "90 days", value: 90 },
  { label: "All",     value: 0  },
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

function stabilityColor(score: number): string {
  if (score >= 7) return "#22c55e";
  if (score >= 4) return "#eab308";
  return "#ef4444";
}

function stabilityTextClass(score: number): string {
  if (score >= 7) return "text-success";
  if (score >= 4) return "text-warning";
  return "text-danger";
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      year: "numeric", month: "short", day: "numeric",
      hour: "2-digit", minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function formatDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return iso.slice(0, 10);
  }
}

function isoToYmd(iso: string): string {
  try { return new Date(iso).toISOString().slice(0, 10); }
  catch { return iso.slice(0, 10); }
}

function isoToYearWeek(iso: string): string {
  try {
    const d = new Date(iso);
    // ISO week number
    const day = d.getDay() || 7;
    d.setDate(d.getDate() + 4 - day);
    const yearStart = new Date(d.getFullYear(), 0, 1);
    const weekNo = Math.ceil(((+d - +yearStart) / 86400000 + 1) / 7);
    return `${d.getFullYear()}-W${String(weekNo).padStart(2, "0")}`;
  } catch { return iso.slice(0, 10); }
}

function exportToCSV(records: ReliabilityRecord[]): void {
  const header = "Date,Type,Source,Product,EventID,Message\n";
  const rows = records.map(r =>
    [r.time_generated, r.record_type, r.source_name, r.product_name,
     r.event_identifier, `"${r.message.replace(/"/g, '""')}"`].join(",")
  ).join("\n");
  const blob = new Blob([header + rows], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "reliability_history.csv"; a.click();
  URL.revokeObjectURL(url);
}

function exportToJSON(records: ReliabilityRecord[]): void {
  const blob = new Blob([JSON.stringify(records, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = "reliability_history.json"; a.click();
  URL.revokeObjectURL(url);
}

// ─── Stability Chart ──────────────────────────────────────────────────────────

interface StabilityChartProps {
  data: StabilityIndexEntry[];
  viewMode: "days" | "weeks";
  selectedPeriod: string | null;
  onSelectPeriod: (period: string | null) => void;
}

function StabilityChart({ data, viewMode, selectedPeriod, onSelectPeriod }: StabilityChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ idx: number; x: number; y: number } | null>(null);

  const WIDTH  = 1000;
  const HEIGHT = 120;
  const PAD_L  = 40;
  const PAD_R  = 16;
  const PAD_T  = 10;
  const PAD_B  = 24;
  const INNER_W = WIDTH - PAD_L - PAD_R;
  const INNER_H = HEIGHT - PAD_T - PAD_B;

  if (data.length === 0) {
    return (
      <div className="flex items-center justify-center h-[120px] text-text-tertiary text-[13px]">
        No stability data available
      </div>
    );
  }

  const n = data.length;
  const stepX = INNER_W / Math.max(n - 1, 1);

  const px = (i: number) => PAD_L + i * stepX;
  const py = (v: number) => PAD_T + INNER_H - ((v - 1) / 9) * INNER_H;

  // Build colored segments
  const segments: { x1: number; y1: number; x2: number; y2: number; color: string }[] = [];
  for (let i = 0; i < n - 1; i++) {
    segments.push({
      x1: px(i), y1: py(data[i].stability_index),
      x2: px(i + 1), y2: py(data[i + 1].stability_index),
      color: stabilityColor(data[i].stability_index),
    });
  }

  // Area fill gradient coords
  const areaPoints = [
    `${px(0)},${PAD_T + INNER_H}`,
    ...data.map((d, i) => `${px(i)},${py(d.stability_index)}`),
    `${px(n - 1)},${PAD_T + INNER_H}`,
  ].join(" ");

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * WIDTH;
    const relX = svgX - PAD_L;
    const idx = Math.max(0, Math.min(n - 1, Math.round(relX / stepX)));
    setHover({ idx, x: px(idx), y: py(data[idx].stability_index) });
  };

  return (
    <div className="relative w-full" style={{ height: HEIGHT }}>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full h-full cursor-crosshair"
        preserveAspectRatio="none"
        onMouseMove={handleMouseMove}
        onMouseLeave={() => setHover(null)}
        onClick={() => {
          if (hover !== null) {
            const period = viewMode === "weeks"
              ? isoToYearWeek(data[hover.idx].date)
              : data[hover.idx].date;
            onSelectPeriod(selectedPeriod === period ? null : period);
          }
        }}
      >
        <defs>
          <linearGradient id="stability-area-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6366f1" stopOpacity="0.18" />
            <stop offset="100%" stopColor="#6366f1" stopOpacity="0.02" />
          </linearGradient>
          <clipPath id="chart-clip">
            <rect x={PAD_L} y={PAD_T} width={INNER_W} height={INNER_H} />
          </clipPath>
        </defs>

        {/* Y-axis gridlines at 1, 4, 7, 10 */}
        {[1, 4, 7, 10].map(v => (
          <g key={v}>
            <line x1={PAD_L} y1={py(v)} x2={PAD_L + INNER_W} y2={py(v)}
              stroke="currentColor" strokeOpacity="0.07" strokeWidth="1" />
            <text x={PAD_L - 6} y={py(v) + 4} fontSize="10" fill="currentColor"
              fillOpacity="0.35" textAnchor="end" className="font-mono">{v}</text>
          </g>
        ))}

        {/* Selected period highlight column */}
        {selectedPeriod && data.map((d, i) => {
          const period = viewMode === "weeks" ? isoToYearWeek(d.date) : d.date;
          if (period !== selectedPeriod) return null;
          return (
            <rect key={i}
              x={px(i) - stepX / 2} y={PAD_T}
              width={stepX} height={INNER_H}
              fill="#6366f1" fillOpacity="0.1" />
          );
        })}

        {/* Area fill */}
        <polygon points={areaPoints} fill="url(#stability-area-grad)" clipPath="url(#chart-clip)" />

        {/* Colored line segments */}
        {segments.map((s, i) => (
          <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2}
            stroke={s.color} strokeWidth="2.5" strokeLinecap="round" />
        ))}

        {/* Hover point */}
        {hover && (
          <>
            <line x1={hover.x} y1={PAD_T} x2={hover.x} y2={PAD_T + INNER_H}
              stroke="#6366f1" strokeWidth="1" strokeDasharray="3,3" />
            <circle cx={hover.x} cy={hover.y} r="5"
              fill={stabilityColor(data[hover.idx].stability_index)}
              stroke="white" strokeWidth="2" />
          </>
        )}

        {/* X-axis date labels — show every Nth label to avoid clutter */}
        {(() => {
          const step = Math.max(1, Math.ceil(n / 8));
          return data.map((d, i) => {
            if (i % step !== 0 && i !== n - 1) return null;
            return (
              <text key={i} x={px(i)} y={HEIGHT - 4} fontSize="9" fill="currentColor"
                fillOpacity="0.4" textAnchor="middle" className="font-mono">
                {formatDateShort(d.date)}
              </text>
            );
          });
        })()}
      </svg>

      {/* Floating tooltip */}
      {hover && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 px-2.5 py-1.5 rounded-lg
                     glass-panel-strong text-[11px] font-medium shadow-xl border border-border"
          style={{
            top: 4,
            left: `${(hover.x / WIDTH) * 100}%`,
          }}
        >
          <span className={stabilityTextClass(data[hover.idx].stability_index)}>
            {data[hover.idx].stability_index.toFixed(2)}
          </span>
          <span className="text-text-tertiary ml-1.5">
            {formatDateShort(data[hover.idx].date)}
          </span>
        </div>
      )}
    </div>
  );
}

// ─── Event Category Icon Grid ─────────────────────────────────────────────────

interface CategoryGridProps {
  stabilityData: StabilityIndexEntry[];
  records: ReliabilityRecord[];
  viewMode: "days" | "weeks";
  selectedPeriod: string | null;
  onSelectCell: (period: string, type: RecordType) => void;
}

function CategoryGrid({ stabilityData, records, viewMode, selectedPeriod, onSelectCell }: CategoryGridProps) {
  if (stabilityData.length === 0) return null;

  // Build period → type → boolean lookup
  const lookup = useMemo(() => {
    const map: Record<string, Record<string, boolean>> = {};
    for (const r of records) {
      const period = viewMode === "weeks" ? isoToYearWeek(r.time_generated) : isoToYmd(r.time_generated);
      if (!map[period]) map[period] = {};
      map[period][r.record_type] = true;
    }
    return map;
  }, [records, viewMode]);

  const periods = useMemo(() => {
    const seen = new Set<string>();
    return stabilityData
      .map(d => viewMode === "weeks" ? isoToYearWeek(d.date) : d.date)
      .filter(p => { if (seen.has(p)) return false; seen.add(p); return true; });
  }, [stabilityData, viewMode]);

  const LABEL_W = 170; // px — must match chart's PAD_L in terms of ratio

  return (
    <div className="mt-1 border-t border-border pt-2">
      {TYPE_ROW_LABELS.map(({ type, label }) => (
        <div key={type} className="flex items-center h-7">
          {/* Label */}
          <span
            className="shrink-0 text-[10px] text-text-tertiary uppercase tracking-wider pr-2 text-right"
            style={{ width: LABEL_W }}
          >
            {label}
          </span>
          {/* Icon cells — one per period, distributing across remaining width */}
          <div className="flex flex-1">
            {periods.map((period, i) => {
              const hasEvent = lookup[period]?.[type];
              const isSelected = selectedPeriod === period;
              return (
                <div
                  key={i}
                  className={`flex items-center justify-center flex-1 h-7 cursor-pointer transition-all duration-100
                    ${isSelected ? "bg-accent/10" : "hover:bg-surface-hover"}`}
                  onClick={() => hasEvent && onSelectCell(period, type)}
                  title={hasEvent ? `${label} on ${period}` : undefined}
                >
                  {hasEvent && TYPE_ICON_LARGE[type]()}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Detail Panel ─────────────────────────────────────────────────────────────

function DetailPanel({ record, onClose }: { record: ReliabilityRecord; onClose: () => void }) {
  const meta = TYPE_META[record.record_type as RecordType] ?? TYPE_META["Information"];
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocusTrap(panelRef, true, { onClose });

  const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(
    [record.source_name, record.product_name, `Event ${record.event_identifier}`, "Windows error"].join(" ")
  )}`;

  return (
    <div className="fixed inset-0 z-40 flex items-stretch pointer-events-none">
      {/* Backdrop */}
      <div
        className="flex-1 bg-black/60 pointer-events-auto"
        onClick={onClose}
      />
      {/* Panel */}
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-[420px] max-w-[92vw] shrink-0 flex flex-col h-full bg-[#0e0e1a] border-l border-border
                      shadow-2xl shadow-black/50 pointer-events-auto animate-slide-in-right overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 h-12 border-b border-border shrink-0">
          <div className="flex items-center gap-2">
            <span className={`${meta.color}`}>{meta.icon()}</span>
            <span id={titleId} className="text-[13px] font-semibold text-text-primary">Event Details</span>
          </div>
          <button
            type="button"
            aria-label="Close event details"
            onClick={onClose}
            className="flex items-center justify-center w-7 h-7 rounded-md text-text-tertiary
                       hover:text-text-secondary hover:bg-surface-hover transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
          {/* Type badge */}
          <div className={`inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full text-[11px] font-semibold
                          ${meta.color} ${meta.bg} border ${meta.border}`}>
            {meta.icon()}
            {meta.label}
          </div>

          {/* Fields grid */}
          <div className="flex flex-col gap-2">
            {[
              { label: "Date",     value: formatDate(record.time_generated) },
              { label: "Source",   value: record.source_name || "—" },
              { label: "Product",  value: record.product_name || "—" },
              { label: "Event ID", value: record.event_identifier ? String(record.event_identifier) : "—" },
              { label: "Log File", value: record.log_file || "—" },
            ].map(({ label, value }) => (
              <div key={label} className="flex flex-col gap-0.5">
                <span className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">{label}</span>
                <span className="text-[12.5px] text-text-primary font-mono break-all">{value}</span>
              </div>
            ))}
          </div>

          {/* Full message */}
          {record.message && (
            <div className="flex flex-col gap-1.5">
              <span className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">Message</span>
              <div className="glass-panel p-3 rounded-lg">
                <p className="text-[12px] text-text-secondary leading-relaxed whitespace-pre-wrap break-words">
                  {record.message}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center gap-2 px-5 py-3 border-t border-border shrink-0">
          <button
            onClick={() => open(searchUrl).catch(() => {})}
            className="flex-1 flex items-center justify-center gap-2 h-8 rounded-lg text-[12px] font-medium
                       bg-accent/90 text-black hover:bg-accent transition-colors duration-200"
          >
            <Search className="w-3.5 h-3.5" />
            Search Web for Fix
          </button>
          <button
            onClick={onClose}
            className="flex items-center justify-center h-8 px-4 rounded-lg text-[12px] font-medium
                       bg-surface-hover border border-border text-text-secondary hover:text-text-primary
                       transition-colors duration-200"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function ReliabilityHistory() {
  const [records, setRecords]           = useState<ReliabilityRecord[]>([]);
  const [stability, setStability]       = useState<StabilityIndexEntry[]>([]);
  const [loading, setLoading]           = useState(true);
  const [viewMode, setViewMode]         = useState<"days" | "weeks">("days");
  const [dateRange, setDateRange]       = useState(30);
  const [search, setSearch]             = useState("");
  const [activeTypes, setActiveTypes]   = useState<Set<RecordType>>(new Set(RECORD_TYPES));
  const [selectedPeriod, setSelectedPeriod] = useState<string | null>(null);
  const [selectedRecord, setSelectedRecord] = useState<ReliabilityRecord | null>(null);
  const [exportOpen, setExportOpen]     = useState(false);
  const [autoRefresh, setAutoRefresh]   = useState(() => {
    const saved = localStorage.getItem('reliability-autorefresh');
    return saved !== null ? saved === 'true' : true;
  });
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const isVisible = usePageVisible("reliability");
  const isFetchingRef = useRef(false);
  const fetchSeqRef = useRef(0);

  const fetchData = useCallback(async (isBackgroundTick = false) => {
    if (isBackgroundTick && isFetchingRef.current) return;
    const seq = ++fetchSeqRef.current;
    isFetchingRef.current = true;
    if (!isBackgroundTick) {
      setLoading(true);
    }
    try {
      const [recs, stab] = await Promise.all([
        api.diagnostics.getReliabilityRecords(),
        api.diagnostics.getStabilityIndex(),
      ]);
      if (seq !== fetchSeqRef.current) return;
      setRecords(recs);
      setStability(stab);
    } catch (e) {
      if (seq === fetchSeqRef.current && !isBackgroundTick) {
        showToastRef.current(`Failed to load reliability history: ${e instanceof Error ? e.message : String(e)}`, "error");
      }
    } finally {
      if (seq === fetchSeqRef.current) {
        isFetchingRef.current = false;
        if (!isBackgroundTick) {
          setLoading(false);
        }
      }
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    void fetchData(false);
  }, [isVisible, fetchData]);

  // Auto-refresh every 60s when page is visible (reliability data updates daily,
  // but a periodic refresh ensures the page stays current in long sessions)
  useEffect(() => {
    if (!autoRefresh || !isVisible) return;
    const interval = setInterval(() => {
      void fetchData(true);
    }, 60_000);
    return () => clearInterval(interval);
  }, [autoRefresh, isVisible, fetchData]);

  // Derived: filter by date range
  const cutoff = useMemo(() => {
    if (dateRange === 0) return null;
    const d = new Date();
    d.setDate(d.getDate() - dateRange);
    return d.toISOString();
  }, [dateRange]);

  const filteredStability = useMemo(() => {
    if (!cutoff) return stability;
    return stability.filter(e => e.date >= cutoff!.slice(0, 10));
  }, [stability, cutoff]);

  // For weekly mode, deduplicate by week key and average index
  const chartData = useMemo((): StabilityIndexEntry[] => {
    if (viewMode === "days") return filteredStability;
    const map = new Map<string, { sum: number; count: number; date: string }>();
    for (const e of filteredStability) {
      const week = isoToYearWeek(e.date);
      if (!map.has(week)) map.set(week, { sum: 0, count: 0, date: e.date });
      const m = map.get(week)!;
      m.sum += e.stability_index;
      m.count++;
    }
    return Array.from(map.entries()).map(([, v]) => ({
      date: v.date,
      stability_index: Math.round((v.sum / v.count) * 100) / 100,
    }));
  }, [filteredStability, viewMode]);

  // Filter records by date range + type + search + selected period
  const filteredRecords = useMemo(() => {
    return records.filter(r => {
      if (cutoff && r.time_generated < cutoff) return false;
      if (!activeTypes.has(r.record_type as RecordType)) return false;
      if (selectedPeriod) {
        const period = viewMode === "weeks"
          ? isoToYearWeek(r.time_generated)
          : isoToYmd(r.time_generated);
        if (period !== selectedPeriod) return false;
      }
      if (search) {
        const q = search.toLowerCase();
        return (
          r.source_name.toLowerCase().includes(q) ||
          r.product_name.toLowerCase().includes(q) ||
          r.message.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [records, cutoff, activeTypes, selectedPeriod, search, viewMode]);

  // Summary counts
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of RECORD_TYPES) c[t] = 0;
    for (const r of filteredRecords) if (r.record_type in c) c[r.record_type]++;
    return c;
  }, [filteredRecords]);

  const currentIndex = (stability.length > 0 && typeof stability[stability.length - 1]?.stability_index === 'number')
    ? stability[stability.length - 1].stability_index
    : null;

  const toggleType = (t: RecordType) => {
    setActiveTypes(prev => {
      const next = new Set(prev);
      if (next.has(t)) { next.delete(t); } else { next.add(t); }
      if (next.size === 0) return prev; // prevent all deselected
      return next;
    });
  };

  const handleSelectCell = useCallback((period: string, type: RecordType) => {
    setSelectedPeriod(p => p === period ? null : period);
    setActiveTypes(prev => {
      // If clicking a specific type cell, focus that type
      const all = new Set(RECORD_TYPES);
      return prev.size === RECORD_TYPES.length ? new Set([type]) : all;
    });
  }, []);

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* ── Toolbar ── */}
      <div className="flex flex-wrap items-center gap-3">
        {/* View toggle */}
        <div className="flex items-center rounded-lg border border-border overflow-hidden text-[12px] shrink-0">
          {(["days", "weeks"] as const).map(m => (
            <button
              key={m}
              onClick={() => { setViewMode(m); setSelectedPeriod(null); }}
              className={`px-3 h-8 font-medium capitalize transition-colors duration-150
                ${viewMode === m ? "bg-accent/90 text-black" : "text-text-secondary hover:bg-surface-hover"}`}
            >
              {m}
            </button>
          ))}
        </div>

        {/* Date range */}
        <div className="flex items-center rounded-lg border border-border overflow-hidden text-[12px] shrink-0">
          {DATE_RANGES.map(dr => (
            <button
              key={dr.value}
              onClick={() => { setDateRange(dr.value); setSelectedPeriod(null); }}
              className={`px-3 h-8 font-medium transition-colors duration-150
                ${dateRange === dr.value ? "bg-surface-hover text-text-primary" : "text-text-secondary hover:bg-surface-hover"}`}
            >
              {dr.label}
            </button>
          ))}
        </div>

        <div className="flex-1" />

        {/* Export dropdown */}
        <div className="relative shrink-0">
          <button
            onClick={() => setExportOpen(o => !o)}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                       bg-surface border border-border text-text-secondary hover:text-text-primary
                       hover:bg-surface-hover transition-all"
          >
            <Download className="w-3.5 h-3.5" />
            Export
            <ChevronRight className={`w-3 h-3 transition-transform ${exportOpen ? "rotate-90" : ""}`} />
          </button>
          {exportOpen && (
            <div className="absolute right-0 top-full mt-1 w-36 glass-panel-strong rounded-lg
                            border border-border shadow-xl z-20 overflow-hidden">
              <button
                onClick={() => { exportToCSV(filteredRecords); setExportOpen(false); }}
                className="w-full text-left px-3 py-2 text-[12px] text-text-secondary hover:bg-surface-hover hover:text-text-primary transition-colors"
              >
                Export as CSV
              </button>
              <button
                onClick={() => { exportToJSON(filteredRecords); setExportOpen(false); }}
                className="w-full text-left px-3 py-2 text-[12px] text-text-secondary hover:bg-surface-hover hover:text-text-primary transition-colors"
              >
                Export as JSON
              </button>
            </div>
          )}
        </div>

        {/* Auto-refresh toggle */}
        <button
          onClick={() => { setAutoRefresh(v => { localStorage.setItem('reliability-autorefresh', String(!v)); return !v; }); }}
          className={`flex items-center gap-1.5 h-8 px-3 rounded-lg border transition-colors text-xs font-medium shrink-0 ${autoRefresh ? 'bg-accent/15 border-accent/30 text-accent' : 'bg-surface border-border text-text-tertiary hover:text-text-secondary'}`}
          title={autoRefresh ? 'Auto-refresh enabled (60s)' : 'Auto-refresh disabled'}
        >
          <Timer className="w-3.5 h-3.5" />
          <span>Auto</span>
        </button>

        {/* Refresh */}
        <button
          type="button"
          onClick={() => { void fetchData(false); }}
          disabled={loading}
          className="flex items-center justify-center w-8 h-8 rounded-lg bg-surface border border-border
                     text-text-secondary hover:bg-surface-hover hover:text-text-primary transition-all shrink-0"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* ── Stability Index Chart + Icon Grid ── */}
      <div className="glass-panel p-4 flex flex-col gap-1">
        <div className="flex items-center justify-between mb-2">
          <span className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider">
            System Stability Index
          </span>
          {currentIndex !== null && (
            <div className="flex items-center gap-2.5">
              {/* Circular gauge ring */}
              <svg width="36" height="36" viewBox="0 0 36 36" className="-rotate-90">
                <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeOpacity="0.08" strokeWidth="3" />
                <circle
                  cx="18" cy="18" r="15" fill="none"
                  stroke={stabilityColor(currentIndex)}
                  strokeWidth="3" strokeLinecap="round"
                  strokeDasharray={`${(currentIndex / 10) * 94.25} 94.25`}
                />
              </svg>
              <span className={`text-[26px] font-bold tabular-nums ${stabilityTextClass(currentIndex)}`}>
                {currentIndex.toFixed(2)}
                <span className="text-[12px] text-text-tertiary font-normal ml-1">/ 10</span>
              </span>
            </div>
          )}
        </div>

        {loading ? (
          <div className="h-[120px] shimmer rounded" />
        ) : (
          <StabilityChart
            data={chartData}
            viewMode={viewMode}
            selectedPeriod={selectedPeriod}
            onSelectPeriod={setSelectedPeriod}
          />
        )}

        {/* Event category icon grid */}
        {!loading && (
          <CategoryGrid
            stabilityData={chartData}
            records={records.filter(r => !cutoff || r.time_generated >= cutoff)}
            viewMode={viewMode}
            selectedPeriod={selectedPeriod}
            onSelectCell={handleSelectCell}
          />
        )}
      </div>

      {/* ── Summary Stat Cards ── */}
      <div className="grid grid-cols-6 gap-3">
        {[
          { type: "ApplicationFailure",   label: "App Failures",     color: "text-danger",      borderColor: "border-l-danger" },
          { type: "WindowsFailure",        label: "Windows Failures", color: "text-danger",      borderColor: "border-l-danger" },
          { type: "MiscellaneousFailure",  label: "Misc Failures",    color: "text-[#fb923c]",  borderColor: "border-l-[#fb923c]" },
          { type: "Warning",               label: "Warnings",         color: "text-warning",     borderColor: "border-l-warning" },
          { type: "Information",           label: "Info Events",      color: "text-[#38bdf8]",  borderColor: "border-l-[#38bdf8]" },
        ].map(s => (
          <div key={s.type} className={`glass-panel px-3 py-3 flex items-center gap-2 border-l-2 ${s.borderColor} hover:bg-surface-hover transition-colors cursor-default`}>
            <div>
              <div className={`text-[16px] font-bold tabular-nums ${s.color}`}>
                {counts[s.type] ?? 0}
              </div>
              <div className="text-[10px] text-text-tertiary uppercase tracking-wider leading-tight">{s.label}</div>
            </div>
          </div>
        ))}
        <div className="glass-panel px-3 py-3 flex items-center gap-2 border-l-2 border-l-accent hover:bg-surface-hover transition-colors cursor-default">
          <div>
            <div className={`text-[16px] font-bold tabular-nums ${currentIndex !== null ? stabilityTextClass(currentIndex) : "text-text-tertiary"}`}>
              {currentIndex !== null ? currentIndex.toFixed(1) : "—"}
            </div>
            <div className="text-[10px] text-text-tertiary uppercase tracking-wider leading-tight">Stability</div>
          </div>
        </div>
      </div>

      {/* ── Filter Bar ── */}
      <div className="flex flex-wrap items-center gap-2">
        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary pointer-events-none" />
          <input
            type="text"
            placeholder="Search events..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            className="glass-input h-8 pl-8 pr-3 text-[12px] w-[220px]"
          />
        </div>

        {/* Type filter pills */}
        {RECORD_TYPES.map(t => {
          const m = TYPE_META[t];
          const active = activeTypes.has(t);
          return (
            <button
              key={t}
              onClick={() => toggleType(t)}
              className={`flex items-center gap-1 px-2.5 h-8 rounded-full text-[11px] font-medium
                          border transition-all duration-150
                          ${active ? `${m.color} ${m.bg} ${m.border}` : "text-text-tertiary border-border hover:border-border hover:bg-surface-hover"}`}
            >
              {m.icon()}
              {m.label}
            </button>
          );
        })}

        {/* Selected period chip */}
        {selectedPeriod && (
          <div className="flex items-center gap-1 px-2.5 h-8 rounded-full text-[11px] font-medium
                          text-accent bg-accent/10 border border-accent/20">
            <Calendar className="w-3 h-3" />
            {selectedPeriod}
            <button
              onClick={() => setSelectedPeriod(null)}
              className="ml-1 hover:text-danger transition-colors"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        <span className="ml-auto text-[11px] text-text-tertiary font-mono tabular-nums">
          {filteredRecords.length} event{filteredRecords.length !== 1 ? "s" : ""}
        </span>
      </div>

      {/* ── Event Table ── */}
      <div className="glass-panel flex flex-col flex-1 overflow-hidden">
        {/* Table header */}
        <div className="flex items-center px-4 h-9 border-b border-border bg-surface shrink-0 text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">
          <span className="w-[140px] shrink-0">Date</span>
          <span className="w-[140px] shrink-0">Type</span>
          <span className="w-[150px] shrink-0">Source</span>
          <span className="w-[150px] shrink-0">Product</span>
          <span className="flex-1">Message</span>
          <span className="w-6 shrink-0" />
        </div>

        {/* Table body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            Array.from({ length: 12 }).map((_, i) => (
              <div key={i} className="flex items-center px-4 h-10 gap-4 border-b border-border">
                <div className="w-[130px] h-3 shimmer" />
                <div className="w-[100px] h-3 shimmer" />
                <div className="w-[130px] h-3 shimmer" />
                <div className="flex-1 h-3 shimmer" />
              </div>
            ))
          ) : filteredRecords.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-2 text-text-tertiary">
              <CheckCircle2 className="w-8 h-8 text-success/40" />
              <span className="text-[13px]">No events for the selected filters</span>
            </div>
          ) : (
            filteredRecords.map((r, idx) => {
              const meta = TYPE_META[r.record_type as RecordType] ?? TYPE_META["Information"];
              return (
                <button
                  key={`${r.time_generated}-${r.source_name}-${r.event_identifier}`}
                  onClick={() => setSelectedRecord(r)}
                  className={`w-full flex items-center px-4 h-10 text-[12px] text-left
                              border-b border-border transition-colors duration-100
                              ${idx % 2 === 0 ? "bg-surface" : "bg-transparent"}
                              hover:bg-surface-hover group`}
                >
                  <span className="w-[140px] shrink-0 font-mono text-[11px] text-text-tertiary tabular-nums">
                    {formatDate(r.time_generated).slice(0, 18)}
                  </span>
                  <span className="w-[140px] shrink-0">
                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold
                                     ${meta.color} ${meta.bg} border ${meta.border}`}>
                      {meta.icon()}
                      {meta.label}
                    </span>
                  </span>
                  <span className="w-[150px] shrink-0 text-text-secondary truncate pr-2">
                    {r.source_name || "—"}
                  </span>
                  <span className="w-[150px] shrink-0 text-text-secondary truncate pr-2">
                    {r.product_name || "—"}
                  </span>
                  <span className="flex-1 text-text-tertiary truncate">
                    {r.message.slice(0, 120)}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-text-tertiary opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* ── Detail Panel ── */}
      {selectedRecord && (
        <DetailPanel record={selectedRecord} onClose={() => setSelectedRecord(null)} />
      )}
    </div>
  );
}
