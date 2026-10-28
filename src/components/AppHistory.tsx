import { useState, useCallback, useEffect, useRef } from "react";
import { api } from "../api";
import {
  RefreshCw,
  Search,
  ArrowUpDown,
  Cpu,
  MemoryStick,
  HardDrive,
  Hash,
  TrendingUp,
  Timer,
} from "lucide-react";
import { useToast } from "./ToastProvider";
import { usePageVisible } from "./Layout";
import type { AppHistoryEntry } from "../types";

/* ─── Helpers ─── */
function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatCpuTime(secs: number): string {
  if (secs < 60) return `${secs.toFixed(1)}s`;
  const totalMins = Math.floor(secs / 60);
  const remSecs = Math.round(secs % 60);
  if (totalMins < 60) return `${totalMins}m ${remSecs}s`;
  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hours}h ${mins}m`;
}

type SortKey = "name" | "cpu_time_secs" | "memory_current_mb" | "memory_peak_mb" | "disk_read_bytes" | "disk_write_bytes" | "instance_count";
type SortDir = "asc" | "desc";

/* ─── Component ─── */
export default function AppHistory() {
  const [data, setData] = useState<AppHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("cpu_time_secs");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [autoRefresh, setAutoRefresh] = useState(() => {
    const saved = localStorage.getItem('apphistory-autorefresh');
    return saved !== null ? saved === 'true' : true;
  });
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const isVisible = usePageVisible("apphistory");

  const fetchData = useCallback(async () => {
    if (!hasLoadedRef.current) setLoading(true);
    setRefreshing(true);
    try {
      const result = await api.diagnostics.getAppHistory();
      setData(result);
      hasLoadedRef.current = true;
    } catch {
      showToastRef.current("Failed to load app history", "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchData();
  }, [isVisible, fetchData]);

  // Auto-refresh every 10s
  useEffect(() => {
    if (!autoRefresh || !isVisible) return;
    const interval = setInterval(fetchData, 10000);
    return () => clearInterval(interval);
  }, [autoRefresh, isVisible, fetchData]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir(sortDir === "asc" ? "desc" : "asc");
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const filtered = data
    .filter((e) => e.name.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => {
      const aVal = a[sortKey];
      const bVal = b[sortKey];
      const cmp = typeof aVal === "string"
        ? (aVal as string).localeCompare(bVal as string)
        : (aVal as number) - (bVal as number);
      return sortDir === "asc" ? cmp : -cmp;
    });

  // Summary stats
  const totalCpu = data.reduce((s, e) => s + e.cpu_time_secs, 0);
  const totalMem = data.reduce((s, e) => s + e.memory_current_mb, 0);
  const totalDiskR = data.reduce((s, e) => s + e.disk_read_bytes, 0);
  const totalDiskW = data.reduce((s, e) => s + e.disk_write_bytes, 0);
  const totalApps = new Set(data.map((e) => e.name)).size;

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return null;
    return <ArrowUpDown className={`w-3 h-3 ${sortDir === "asc" ? "rotate-180" : ""}`} />;
  };

  const columns: { key: SortKey; label: string; width: string; align?: string }[] = [
    { key: "name", label: "Application", width: "flex-1 min-w-[180px]" },
    { key: "instance_count", label: "Instances", width: "w-[80px]", align: "text-right" },
    { key: "cpu_time_secs", label: "CPU Time", width: "w-[90px]", align: "text-right" },
    { key: "memory_current_mb", label: "Memory", width: "w-[90px]", align: "text-right" },
    { key: "memory_peak_mb", label: "Peak Mem", width: "w-[90px]", align: "text-right" },
    { key: "disk_read_bytes", label: "Disk Read", width: "w-[90px]", align: "text-right" },
    { key: "disk_write_bytes", label: "Disk Write", width: "w-[90px]", align: "text-right" },
  ];

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Header Stats */}
      <div className="grid grid-cols-5 gap-3">
        {[
          { icon: <Hash className="w-4 h-4" />, label: "Apps", value: totalApps.toString(), color: "text-accent", tooltip: "Total number of unique applications currently tracked" },
          { icon: <Cpu className="w-4 h-4" />, label: "Total CPU Time", value: formatCpuTime(totalCpu), color: "text-info", tooltip: "Cumulative CPU time consumed by all tracked applications" },
          { icon: <MemoryStick className="w-4 h-4" />, label: "Total Memory", value: `${totalMem.toFixed(0)} MB`, color: "text-[#a78bfa]", tooltip: "Total RAM currently used by all tracked applications" },
          { icon: <HardDrive className="w-4 h-4" />, label: "Disk Read", value: formatBytes(totalDiskR), color: "text-success", tooltip: "Total bytes read from disk by all tracked applications" },
          { icon: <TrendingUp className="w-4 h-4" />, label: "Disk Write", value: formatBytes(totalDiskW), color: "text-warning", tooltip: "Total bytes written to disk by all tracked applications" },
        ].map((stat) => (
          <div key={stat.label} className="glass-panel px-4 py-3 flex items-center gap-3 hover:bg-surface-hover transition-colors duration-150 cursor-default" title={stat.tooltip}>
            <div className={`${stat.color} opacity-65`}>{stat.icon}</div>
            <div>
              <div className={`text-[15px] font-bold tabular-nums ${stat.color}`}>{stat.value}</div>
              <div className="text-[10px] text-text-tertiary uppercase tracking-wider">{stat.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-[300px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary pointer-events-none" />
          <input
            type="text"
            placeholder="Filter apps..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input w-full h-9 pl-9 pr-4 text-[13px]"
          />
        </div>

        <span className="text-[12px] text-text-tertiary font-mono tabular-nums ml-auto">
          {filtered.length} app{filtered.length !== 1 ? "s" : ""}
        </span>

        <button
          onClick={() => { setAutoRefresh(v => { localStorage.setItem('apphistory-autorefresh', String(!v)); return !v; }); }}
          className={`flex items-center gap-1.5 h-9 px-3 rounded-lg border transition-colors text-xs font-medium ${autoRefresh ? 'bg-accent/15 border-accent/30 text-accent' : 'bg-surface border-border text-text-tertiary hover:text-text-secondary'}`}
          title={autoRefresh ? 'Auto-refresh enabled (10s)' : 'Auto-refresh disabled'}
        >
          <Timer className="w-3.5 h-3.5" />
          <span>Auto</span>
        </button>

        <button
          onClick={fetchData}
          disabled={refreshing}
          className="flex items-center justify-center w-9 h-9 rounded-lg
                     bg-surface border border-border text-text-secondary
                     hover:bg-surface-hover hover:text-text-primary transition-all duration-200"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Table */}
      <div className="glass-panel flex flex-col flex-1 overflow-hidden">
        {/* Header */}
        <div className="flex items-center px-4 h-10 border-b border-border bg-surface shrink-0">
          {columns.map((col) => (
            <button
              key={col.key}
              onClick={() => handleSort(col.key)}
              className={`flex items-center gap-1.5 ${col.width} ${col.align || ""}
                         text-[11px] font-semibold text-text-tertiary uppercase tracking-wider
                         hover:text-text-primary transition-colors select-none`}
            >
              {col.label}
              <SortIcon col={col.key} />
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex flex-col gap-0">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="flex items-center px-4 h-[38px] gap-4">
                  <div className="flex-1 h-3 shimmer" />
                  <div className="w-[70px] h-3 shimmer" />
                  <div className="w-[80px] h-3 shimmer" />
                  <div className="w-[90px] h-3 shimmer" />
                </div>
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center h-32 text-text-tertiary text-[13px]">
              No apps found
            </div>
          ) : (
            filtered.map((entry, idx) => (
              <div
                key={entry.name}
                className={`flex items-center px-4 h-[38px] text-[13px] transition-colors duration-100
                           border-b border-border
                           ${idx % 2 === 0 ? "bg-surface" : "bg-transparent"}
                           hover:bg-surface-hover`}
              >
                {columns.map((col) => (
                  <span key={col.key} className={`${col.width} ${col.align || ""} truncate`}>
                    {col.key === "name" ? (
                      <span className="text-text-primary font-medium">{entry.name}</span>
                    ) : col.key === "instance_count" ? (
                      <span className="font-mono text-[12px] tabular-nums text-text-tertiary">
                        {entry.instance_count}
                      </span>
                    ) : col.key === "cpu_time_secs" ? (
                      <span className={`font-mono text-[12px] tabular-nums ${
                        entry.cpu_time_secs > 300 ? "text-danger" : entry.cpu_time_secs > 60 ? "text-warning" : "text-text-secondary"
                      }`}>
                        {formatCpuTime(entry.cpu_time_secs)}
                      </span>
                    ) : col.key === "memory_current_mb" ? (
                      <span className="font-mono text-[12px] tabular-nums text-text-secondary">
                        {entry.memory_current_mb.toFixed(0)} MB
                      </span>
                    ) : col.key === "memory_peak_mb" ? (
                      <span className="font-mono text-[12px] tabular-nums text-text-tertiary">
                        {entry.memory_peak_mb.toFixed(0)} MB
                      </span>
                    ) : col.key === "disk_read_bytes" ? (
                      <span className="font-mono text-[12px] tabular-nums text-success/60">
                        {formatBytes(entry.disk_read_bytes)}
                      </span>
                    ) : col.key === "disk_write_bytes" ? (
                      <span className="font-mono text-[12px] tabular-nums text-warning/60">
                        {formatBytes(entry.disk_write_bytes)}
                      </span>
                    ) : null}
                  </span>
                ))}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
