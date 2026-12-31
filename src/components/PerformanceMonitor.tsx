import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { usePageVisible } from "./Layout";
import { useSettings } from "../hooks/useSettings";
import {
  Activity, Download, Upload, HardDrive, Cpu, Monitor,
  ChevronDown, ChevronUp, Circle,
} from "lucide-react";

/* ─── Constants ─── */
const TIME_WINDOWS = [
  { label: "1m",  maxPoints: 30,   seconds: 60 },
  { label: "5m",  maxPoints: 150,  seconds: 300 },
  { label: "30m", maxPoints: 900,  seconds: 1800 },
  { label: "1h",  maxPoints: 1800, seconds: 3600 },
] as const;

/* ─── Helpers ─── */
function formatNetSpeed(kbps: number): string {
  if (kbps >= 1024) return `${(kbps / 1024).toFixed(1)} MB/s`;
  return `${kbps.toFixed(0)} KB/s`;
}

function formatDiskSpeed(bytesPerSec: number): string {
  if (bytesPerSec >= 1024 * 1024 * 1024) return `${(bytesPerSec / (1024 * 1024 * 1024)).toFixed(1)} GB/s`;
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  return `${bytesPerSec.toFixed(0)} B/s`;
}

function pad(n: number): string {
  return n.toString().padStart(2, "0");
}

/* ─── SVG Path Helpers ─── */
function buildBezierPath(points: { x: number; y: number }[]): string {
  if (points.length < 2) return "";
  let d = `M ${points[0].x},${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cpx = (prev.x + curr.x) / 2;
    d += ` C ${cpx},${prev.y} ${cpx},${curr.y} ${curr.x},${curr.y}`;
  }
  return d;
}

function buildAreaPath(points: { x: number; y: number }[], height: number): string {
  if (points.length < 2) return "";
  const linePath = buildBezierPath(points);
  return `${linePath} L ${points[points.length - 1].x},${height} L ${points[0].x},${height} Z`;
}

/* ─── Performance Chart Component ─── */
interface ChartProps {
  data: number[];
  color: string;
  label: string;
  formatValue?: (v: number) => string;
  unit?: string;
  maxValue?: number;
  height?: number;
  totalSeconds: number;
  icon?: React.ReactNode;
}

function PerformanceChart({
  data, color, label, formatValue, unit = "%",
  maxValue, height = 140, totalSeconds, icon,
}: ChartProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<{ x: number; idx: number } | null>(null);
  const [dims, setDims] = useState({ w: 400, h: height });

  // Responsive width
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width } = entry.contentRect;
        if (width > 0) setDims({ w: width, h: height });
      }
    });
    observer.observe(svg);
    return () => observer.disconnect();
  }, [height]);

  const effectiveMax = useMemo(() => {
    if (maxValue !== undefined) return maxValue;
    if (data.length === 0) return 100;
    const m = data.reduce((a, b) => Math.max(a, b), 0);
    return m > 0 ? m * 1.15 : 100;
  }, [data, maxValue]);

  const latest = data.length > 0 ? data[data.length - 1] : 0;
  const avg = data.length > 0 ? data.reduce((a, b) => a + b, 0) / data.length : 0;
  const displayLatest = formatValue ? formatValue(latest) : `${latest.toFixed(1)}${unit}`;
  const displayAvg = formatValue ? formatValue(avg) : `${avg.toFixed(1)}${unit}`;

  const padLeft = 0;
  const padRight = 0;
  const padTop = 4;
  const padBottom = 20;
  const chartW = dims.w - padLeft - padRight;
  const chartH = dims.h - padTop - padBottom;

  const points = useMemo(() => {
    return data.map((v, i) => ({
      x: padLeft + (data.length > 1 ? (i / (data.length - 1)) * chartW : chartW / 2),
      y: padTop + chartH - (Math.min(v / (effectiveMax || 100), 1) * chartH),
    }));
  }, [data, chartW, chartH, effectiveMax, padLeft, padTop]);

  const areaPath = useMemo(
    () => buildAreaPath(points, padTop + chartH),
    [points, padTop, chartH],
  );
  const bezierPath = useMemo(() => buildBezierPath(points), [points]);

  // Time axis labels
  const timeLabels = useMemo(() => {
    const labels: { x: number; text: string }[] = [];
    const numLabels = Math.min(6, Math.max(2, Math.floor(chartW / 80)));
    for (let i = 0; i < numLabels; i++) {
      const frac = i / (numLabels - 1);
      const secsAgo = totalSeconds * (1 - frac);
      const x = padLeft + frac * chartW;
      if (secsAgo >= 3600) {
        labels.push({ x, text: `-${(secsAgo / 3600).toFixed(0)}h` });
      } else if (secsAgo >= 60) {
        labels.push({ x, text: `-${Math.round(secsAgo / 60)}m` });
      } else if (secsAgo > 0) {
        labels.push({ x, text: `-${Math.round(secsAgo)}s` });
      } else {
        labels.push({ x, text: "now" });
      }
    }
    return labels;
  }, [chartW, totalSeconds, padLeft]);

  // Hover handling
  const handleMouseMove = useCallback((e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg || data.length === 0) return;
    const rect = svg.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const frac = Math.max(0, Math.min(1, (mouseX - padLeft) / chartW));
    const idx = Math.round(frac * (data.length - 1));
    setHover({ x: padLeft + (idx / Math.max(data.length - 1, 1)) * chartW, idx });
  }, [data, chartW, padLeft]);

  const handleMouseLeave = useCallback(() => setHover(null), []);

  const hoverValue = hover !== null && hover.idx >= 0 && hover.idx < data.length
    ? data[hover.idx] : null;
  const hoverDisplay = hoverValue !== null
    ? (formatValue ? formatValue(hoverValue) : `${hoverValue.toFixed(1)}${unit}`)
    : null;

  const gradientId = `grad-${label.replace(/[^a-zA-Z0-9]/g, "")}`;

  return (
    <div className="glass-panel p-4 hover:bg-surface-hover transition-all duration-300 group">
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          {icon && <span className="text-text-tertiary">{icon}</span>}
          <span className="text-[12px] font-semibold text-text-secondary">{label}</span>
          <span className="text-[10px] text-text-tertiary font-mono">
            avg {displayAvg}
          </span>
        </div>
        <span className="text-[15px] font-bold tabular-nums font-mono" style={{ color }}>
          {displayLatest}
        </span>
      </div>

      {/* SVG Chart */}
      <svg
        ref={svgRef}
        width="100%"
        height={dims.h}
        className="overflow-visible cursor-crosshair"
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.25" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines */}
        {[0.25, 0.5, 0.75].map((pct) => {
          const y = padTop + chartH * (1 - pct);
          const gridVal = effectiveMax * pct;
          const gridLabel = formatValue ? formatValue(gridVal) : `${gridVal.toFixed(0)}${unit}`;
          return (
            <g key={pct}>
              <line
                x1={padLeft} y1={y} x2={padLeft + chartW} y2={y}
                stroke="var(--color-track)" strokeDasharray="4 4"
              />
              <text
                x={padLeft + chartW - 4} y={y - 4}
                textAnchor="end"
                fill="var(--color-text-tertiary)"
                fontSize="9"
                fontFamily="monospace"
              >
                {gridLabel}
              </text>
            </g>
          );
        })}

        {/* Area fill */}
        {areaPath && (
          <path
            d={areaPath}
            fill={`url(#${gradientId})`}
          />
        )}

        {/* Line */}
        {bezierPath && (
          <path
            d={bezierPath}
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ filter: `drop-shadow(0 0 6px ${color}50)` }}
          />
        )}

        {/* Time axis labels */}
        {timeLabels.map((tl, i) => (
          <text
            key={i}
            x={tl.x}
            y={padTop + chartH + 14}
            textAnchor={i === 0 ? "start" : i === timeLabels.length - 1 ? "end" : "middle"}
            fill="var(--color-text-tertiary)"
            fontSize="9"
            fontFamily="monospace"
          >
            {tl.text}
          </text>
        ))}

        {/* Hover crosshair */}
        {hover !== null && hoverValue !== null && (
          <g>
            <line
              x1={hover.x} y1={padTop} x2={hover.x} y2={padTop + chartH}
              stroke="var(--color-border-hover)" strokeWidth="1" strokeDasharray="3 3"
            />
            <circle
              cx={hover.x}
              cy={points[hover.idx]?.y ?? 0}
              r="4"
              fill={color}
              stroke="var(--color-bg-base)"
              strokeWidth="1.5"
              style={{ filter: `drop-shadow(0 0 4px ${color}80)` }}
            />
            {/* Tooltip */}
            <rect
              x={Math.min(hover.x + 8, padLeft + chartW - 60)}
              y={Math.max(padTop, (points[hover.idx]?.y ?? 0) - 24)}
              width="58" height="20" rx="4"
              fill="var(--color-bg-base)"
              stroke="var(--color-border-light)"
              strokeWidth="0.75"
            />
            <text
              x={Math.min(hover.x + 12, padLeft + chartW - 56)}
              y={Math.max(padTop + 4, (points[hover.idx]?.y ?? 0) - 24) + 14}
              fill={color}
              fontSize="10"
              fontFamily="monospace"
              fontWeight="bold"
            >
              {hoverDisplay}
            </text>
          </g>
        )}
      </svg>
    </div>
  );
}

/* ─── Shimmer Loading Chart ─── */
function ShimmerChart({ height = 140 }: { height?: number }) {
  return (
    <div className="glass-panel p-4">
      <div className="flex items-center justify-between mb-2">
        <div className="h-4 w-24 shimmer" />
        <div className="h-5 w-16 shimmer" />
      </div>
      <div className="shimmer" style={{ height }} />
    </div>
  );
}

/* ─── CSV Row Type ─── */
interface CsvRow {
  timestamp: string;
  cpu: number;
  ram_pct: number;
  gpu: number | null;
  net_down_kbps: number;
  net_up_kbps: number;
  disk_read: number;
  disk_write: number;
}

/* ─── Performance Monitor Page ─── */
export default function PerformanceMonitor() {
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const isVisible = usePageVisible("perfmon");
  const { dashboardRefreshMs } = useSettings();
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const errorShownRef = useRef(false);
  const prevNetRef = useRef<{ rx: number; tx: number; time: number } | null>(null);

  // Time window
  const [windowIdx, setWindowIdx] = useState(1); // default 5m
  const tw = TIME_WINDOWS[windowIdx];

  // History arrays — consolidated into one object to avoid 7 separate re-renders
  interface HistoryState {
    cpu: number[];
    ram: number[];
    gpu: number[];
    netDown: number[];
    netUp: number[];
    diskRead: number[];
    diskWrite: number[];
  }
  const [history, setHistory] = useState<HistoryState>({
    cpu: [], ram: [], gpu: [], netDown: [], netUp: [], diskRead: [], diskWrite: [],
  });
  const [perCoreUsage, setPerCoreUsage] = useState<number[]>([]);
  const [showPerCore, setShowPerCore] = useState(false);
  const [loading, setLoading] = useState(true);

  // CSV logging
  const [logging, setLogging] = useState(false);
  const csvDataRef = useRef<CsvRow[]>([]);

  // Stable max points ref to avoid closure stale reads
  const maxPointsRef = useRef(tw.maxPoints);
  useEffect(() => { maxPointsRef.current = tw.maxPoints; }, [tw.maxPoints]);

  // Latest net speeds for CSV
  const latestNetRef = useRef({ down: 0, up: 0 });
  const inFlightRef = useRef(false);

  const fetchStats = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const s = await api.system.getSystemStats();
      const mp = maxPointsRef.current;

      const ramPct = s.ram_total > 0 ? (s.ram_used / s.ram_total) * 100 : 0;

      // Network speed delta
      const now = Date.now();
      let downSpeed = 0, upSpeed = 0;
      if (prevNetRef.current) {
        const dtSec = (now - prevNetRef.current.time) / 1000;
        if (dtSec > 0) {
          downSpeed = Math.max(0, (s.net_rx_bytes - prevNetRef.current.rx) / dtSec / 1024);
          upSpeed = Math.max(0, (s.net_tx_bytes - prevNetRef.current.tx) / dtSec / 1024);
        }
      }
      prevNetRef.current = { rx: s.net_rx_bytes, tx: s.net_tx_bytes, time: now };
      latestNetRef.current = { down: downSpeed, up: upSpeed };

      // Single batched history update
      setHistory(prev => {
        const slice = (arr: number[], val: number) => [...arr.slice(-(mp - 1)), val];
        return {
          cpu: slice(prev.cpu, s.cpu_usage),
          ram: slice(prev.ram, ramPct),
          gpu: s.gpu_usage != null ? slice(prev.gpu, s.gpu_usage) : prev.gpu,
          netDown: prevNetRef.current ? slice(prev.netDown, downSpeed) : prev.netDown,
          netUp: prevNetRef.current ? slice(prev.netUp, upSpeed) : prev.netUp,
          diskRead: slice(prev.diskRead, s.disk_read_bytes || 0),
          diskWrite: slice(prev.diskWrite, s.disk_write_bytes || 0),
        };
      });

      // Per-core
      if (s.per_core_usage) setPerCoreUsage(s.per_core_usage);

      setLoading(false);
    } catch {
      if (!errorShownRef.current) {
        showToastRef.current("Failed to fetch system stats", "error");
        errorShownRef.current = true;
      }
      setLoading(false);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  // Append CSV row on each poll when logging is active
  const loggingRef = useRef(logging);
  useEffect(() => { loggingRef.current = logging; }, [logging]);

  // We track the latest stats for CSV via a separate effect
  const latestStatsRef = useRef<{ cpu: number; ramPct: number; gpu: number | null; diskRead: number; diskWrite: number }>({
    cpu: 0, ramPct: 0, gpu: null, diskRead: 0, diskWrite: 0,
  });

  // Keep latestStatsRef in sync
  useEffect(() => {
    if (history.cpu.length > 0) latestStatsRef.current.cpu = history.cpu[history.cpu.length - 1];
    if (history.ram.length > 0) latestStatsRef.current.ramPct = history.ram[history.ram.length - 1];
    latestStatsRef.current.gpu = history.gpu.length > 0 ? history.gpu[history.gpu.length - 1] : null;
    if (history.diskRead.length > 0) latestStatsRef.current.diskRead = history.diskRead[history.diskRead.length - 1];
    if (history.diskWrite.length > 0) latestStatsRef.current.diskWrite = history.diskWrite[history.diskWrite.length - 1];
  }, [history]);

  // Use a logging interval that appends rows (pauses when hidden/minimized and caps memory)
  useEffect(() => {
    if (!logging || !isVisible) return;
    const MAX_CSV_ROWS = 10_000;
    const logInterval = setInterval(() => {
      const now = new Date();
      const ts = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      const s = latestStatsRef.current;
      const net = latestNetRef.current;
      if (csvDataRef.current.length >= MAX_CSV_ROWS) {
        csvDataRef.current.shift();
      }
      csvDataRef.current.push({
        timestamp: ts,
        cpu: s.cpu,
        ram_pct: s.ramPct,
        gpu: s.gpu,
        net_down_kbps: net.down,
        net_up_kbps: net.up,
        disk_read: s.diskRead,
        disk_write: s.diskWrite,
      });
    }, dashboardRefreshMs);
    return () => clearInterval(logInterval);
  }, [logging, isVisible, dashboardRefreshMs]);

  // Polling
  useEffect(() => {
    if (!isVisible) return;
    fetchStats();
    intervalRef.current = setInterval(fetchStats, dashboardRefreshMs);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchStats, isVisible, dashboardRefreshMs]);

  // Toggle logging
  const toggleLogging = useCallback(() => {
    if (logging) {
      // Stop & download
      const rows = csvDataRef.current;
      if (rows.length === 0) {
        showToast("No data recorded", "warning");
        setLogging(false);
        return;
      }
      const header = "timestamp,cpu,ram_pct,gpu,net_down_kbps,net_up_kbps,disk_read,disk_write\n";
      const csv = header + rows.map(r =>
        `${r.timestamp},${r.cpu.toFixed(1)},${r.ram_pct.toFixed(1)},${r.gpu != null ? r.gpu.toFixed(1) : "N/A"},${r.net_down_kbps.toFixed(1)},${r.net_up_kbps.toFixed(1)},${r.disk_read.toFixed(0)},${r.disk_write.toFixed(0)}`
      ).join("\n");

      const now = new Date();
      const blob = new Blob([csv], { type: "text/csv" });
      const url = URL.createObjectURL(blob);
      const a = Object.assign(document.createElement("a"), {
        href: url,
        download: `perf_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.csv`,
      });
      a.click();
      URL.revokeObjectURL(url);
      showToast(`Saved ${rows.length} data points to CSV`, "success");
      csvDataRef.current = [];
      setLogging(false);
    } else {
      csvDataRef.current = [];
      setLogging(true);
      showToast("CSV logging started", "info");
    }
  }, [logging, showToast]);

  // Has GPU
  const hasGpu = history.gpu.length > 2;

  return (
    <div className="flex flex-col gap-5 animate-fade-in">
      {/* Header bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Activity className="w-5 h-5 text-accent" />
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
            Performance Monitor
          </h2>
        </div>

        <div className="flex items-center gap-2">
          {/* Time window pills */}
          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-surface border border-border">
            {TIME_WINDOWS.map((w, i) => (
              <button
                key={w.label}
                onClick={() => setWindowIdx(i)}
                className={`px-3 py-1 rounded-md text-[11px] font-semibold transition-all duration-200 ${
                  i === windowIdx
                    ? "bg-accent/15 text-accent shadow-sm"
                    : "text-text-tertiary hover:text-text-secondary hover:bg-surface-hover"
                }`}
              >
                {w.label}
              </button>
            ))}
          </div>

          {/* CSV Log toggle */}
          <button
            onClick={toggleLogging}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold transition-all duration-200 border ${
              logging
                ? "bg-success/10 text-success border-success/20 hover:bg-success/15"
                : "bg-surface text-text-tertiary border-border hover:text-text-secondary hover:bg-surface-hover"
            }`}
            title={logging ? "Stop recording & download CSV" : "Start recording performance data"}
          >
            {logging && (
              <Circle className="w-2 h-2 fill-success text-success animate-pulse" />
            )}
            📥 {logging ? "Stop & Save" : "Log"}
          </button>
        </div>
      </div>

      {/* Loading state */}
      {loading ? (
        <>
          <ShimmerChart height={200} />
          <div className="grid grid-cols-2 gap-4">
            <ShimmerChart />
            <ShimmerChart />
            <ShimmerChart />
            <ShimmerChart />
          </div>
        </>
      ) : (
        <>
          {/* CPU - Full width, large */}
          <PerformanceChart
            data={history.cpu}
            color="#60CDFF"
            label="CPU Usage"
            unit="%"
            maxValue={100}
            height={200}
            totalSeconds={tw.seconds}
            icon={<Cpu className="w-4 h-4" />}
          />

          {/* Memory + GPU row */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <PerformanceChart
              data={history.ram}
              color="#2ed573"
              label="Memory Usage"
              unit="%"
              maxValue={100}
              height={140}
              totalSeconds={tw.seconds}
              icon={<Monitor className="w-4 h-4" />}
            />
            <PerformanceChart
              data={hasGpu ? history.gpu : []}
              color="#a855f7"
              label={hasGpu ? "GPU Usage" : "GPU Usage (N/A)"}
              unit="%"
              maxValue={100}
              height={140}
              totalSeconds={tw.seconds}
              icon={<Monitor className="w-4 h-4" />}
            />
          </div>

          {/* Network row */}
          <div className="grid grid-cols-2 gap-4">
            <PerformanceChart
              data={history.netDown}
              color="#2ed573"
              label="↓ Download"
              formatValue={formatNetSpeed}
              maxValue={Math.max(history.netDown.reduce((a, b) => Math.max(a, b), 0), 100)}
              height={140}
              totalSeconds={tw.seconds}
              icon={<Download className="w-4 h-4" />}
            />
            <PerformanceChart
              data={history.netUp}
              color="#ffa502"
              label="↑ Upload"
              formatValue={formatNetSpeed}
              maxValue={Math.max(history.netUp.reduce((a, b) => Math.max(a, b), 0), 100)}
              height={140}
              totalSeconds={tw.seconds}
              icon={<Upload className="w-4 h-4" />}
            />
          </div>

          {/* Disk I/O row */}
          <div className="grid grid-cols-2 gap-4">
            <PerformanceChart
              data={history.diskRead}
              color="#38bdf8"
              label="Disk Read"
              formatValue={formatDiskSpeed}
              maxValue={Math.max(history.diskRead.reduce((a, b) => Math.max(a, b), 0), 1024)}
              height={140}
              totalSeconds={tw.seconds}
              icon={<HardDrive className="w-4 h-4" />}
            />
            <PerformanceChart
              data={history.diskWrite}
              color="#fb923c"
              label="Disk Write"
              formatValue={formatDiskSpeed}
              maxValue={Math.max(history.diskWrite.reduce((a, b) => Math.max(a, b), 0), 1024)}
              height={140}
              totalSeconds={tw.seconds}
              icon={<HardDrive className="w-4 h-4" />}
            />
          </div>

          {/* Per-Core CPU */}
          {perCoreUsage.length > 0 && (
            <section>
              <button
                onClick={() => setShowPerCore(!showPerCore)}
                className="flex items-center gap-2 mb-3 px-1 group cursor-pointer"
              >
                <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]
                               group-hover:text-text-secondary transition-colors">
                  Per-Core CPU ({perCoreUsage.length} cores)
                </h2>
                {showPerCore
                  ? <ChevronUp className="w-3 h-3 text-text-tertiary" />
                  : <ChevronDown className="w-3 h-3 text-text-tertiary" />
                }
              </button>
              {showPerCore && (
                <div className="glass-panel p-4 animate-fade-in">
                  <div className={`grid gap-1.5 ${
                    perCoreUsage.length <= 8 ? "grid-cols-1" :
                    perCoreUsage.length <= 16 ? "grid-cols-2" : "grid-cols-3"
                  }`}>
                    {perCoreUsage.map((usage, i) => {
                      const barColor =
                        usage > 80 ? "bg-danger" : usage > 50 ? "bg-warning" : "bg-success";
                      const glowColor =
                        usage > 80 ? "shadow-danger/20" : usage > 50 ? "shadow-warning/20" : "shadow-success/20";
                      return (
                        <div key={i} className="flex items-center gap-2">
                          <span className="text-[10px] font-mono text-text-tertiary w-6 text-right shrink-0">
                            {i}
                          </span>
                          <div className="flex-1 h-3 bg-surface rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 shadow-sm ${barColor} ${glowColor}`}
                              style={{ width: `${Math.min(usage, 100)}%` }}
                            />
                          </div>
                          <span className={`text-[10px] font-mono tabular-nums w-10 text-right ${
                            usage > 80 ? "text-danger" : usage > 50 ? "text-warning" : "text-text-tertiary"
                          }`}>
                            {usage.toFixed(0)}%
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
