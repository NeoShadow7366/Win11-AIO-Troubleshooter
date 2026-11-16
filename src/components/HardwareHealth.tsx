import { useEffect, useState, useRef, useCallback } from "react";
import { api } from "../api";
import type { HardwareHealth } from "../types";
import { useToast } from "./ToastProvider";
import { usePageVisible, useAdmin } from "./Layout";
import { useSettings } from "../hooks/useSettings";
import {
  Thermometer,
  Cpu,
  HardDrive,
  MemoryStick,
  MonitorCog,
  RefreshCw,
  AlertTriangle,
  Info,
  Fan,
  Play,
  Loader2,
  Battery,
  BatteryCharging,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  Zap,
} from "lucide-react";

// ─── Helpers ───

function batteryWearBadge(wear: number) {
  if (wear < 20) {
    return { label: "Healthy", color: "bg-success/15 text-success border border-success/30", bar: "bg-success" };
  }
  if (wear <= 35) {
    return { label: "Warning", color: "bg-warning/15 text-warning border border-warning/30", bar: "bg-warning" };
  }
  return { label: "Critical", color: "bg-danger/15 text-danger border border-danger/30", bar: "bg-danger" };
}

function formatCapacityMwh(mwh: number | null): string {
  if (mwh === null || mwh <= 0) return "N/A";
  return `${(mwh / 1000).toFixed(1)} Wh (${mwh.toLocaleString()} mWh)`;
}

function tempColor(temp: number): string {
  if (temp >= 80) return "#ff4757";
  if (temp >= 60) return "#ffa502";
  return "#2ed573";
}

function tempStatus(temp: number): string {
  if (temp >= 80) return "text-danger";
  if (temp >= 60) return "text-warning";
  return "text-success";
}

function healthBadge(status: string) {
  const s = status.toLowerCase();
  if (s === "healthy") return { color: "bg-success/15 text-success", label: "Healthy" };
  if (s === "warning") return { color: "bg-warning/15 text-warning", label: "Warning" };
  return { color: "bg-danger/15 text-danger", label: status };
}

function formatBytes(bytes: number): string {
  if (bytes >= 1099511627776) return `${(bytes / 1099511627776).toFixed(1)} TB`;
  if (bytes >= 1073741824) return `${(bytes / 1073741824).toFixed(1)} GB`;
  return `${(bytes / 1048576).toFixed(0)} MB`;
}

function formatHours(hours: number): string {
  if (hours >= 8760) return `${(hours / 8760).toFixed(1)} years`;
  if (hours >= 720) return `${(hours / 720).toFixed(0)} months`;
  if (hours >= 24) return `${(hours / 24).toFixed(0)} days`;
  return `${hours}h`;
}

// ─── Skeletons ───

function SkeletonCard() {
  return (
    <div className="glass-panel p-4 flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-lg shimmer" />
        <div className="flex flex-col gap-1.5 flex-1">
          <div className="h-3 w-20 shimmer" />
          <div className="h-4 w-32 shimmer" />
        </div>
      </div>
      <div className="h-2 w-full shimmer rounded-full" />
    </div>
  );
}

// ─── Component ───

export default function HardwareHealth() {
  const [data, setData] = useState<HardwareHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [isStartingLhm, setIsStartingLhm] = useState(false);
  const [wheaExpanded, setWheaExpanded] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const timeoutsRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const errorShownRef = useRef(false);
  const isVisible = usePageVisible('hardware');
  const { hardwareRefreshMs } = useSettings();
  const { isAdmin, promptAdmin } = useAdmin();

  const fetchData = useCallback(async () => {
    try {
      const result = await api.hardware.getHardwareHealth();
      setData(result);
      setLastRefresh(new Date());
    } catch (err) {
      if (!errorShownRef.current) {
        showToastRef.current("Failed to load hardware health data", "error");
        errorShownRef.current = true;
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      timeoutsRef.current.forEach(clearTimeout);
      timeoutsRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchData();
    const interval = setInterval(fetchData, hardwareRefreshMs);
    return () => clearInterval(interval);
  }, [fetchData, isVisible, hardwareRefreshMs]);

  const startLhm = async () => {
    if (!isAdmin) {
      promptAdmin();
      return;
    }
    setIsStartingLhm(true);
    try {
      await api.hardware.startLhm();
      showToast("Hardware Monitor started. Waiting for sensor data...", "success");
      // Force a few quick refreshes to catch the newly available data
      timeoutsRef.current.push(setTimeout(fetchData, 2000));
      timeoutsRef.current.push(setTimeout(fetchData, 5000));
      timeoutsRef.current.push(setTimeout(fetchData, 8000));
    } catch (err) {
      showToast(err instanceof Error ? err.message : typeof err === "string" ? err : "Failed to start hardware monitor", "error");
    } finally {
      setIsStartingLhm(false);
    }
  };

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      {/* Refresh indicator */}
      <div className="flex items-center justify-between">
        <div />
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-text-tertiary font-mono">
            Updated {lastRefresh.toLocaleTimeString()}
          </span>
          <button
            onClick={fetchData}
            className="flex items-center justify-center w-7 h-7 rounded-lg
                       text-text-tertiary hover:text-text-secondary hover:bg-surface-hover
                       transition-all duration-200"
            title="Refresh"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* ── CPU Temperature (admin only) ── */}
      {isAdmin && (
        <section>
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
            CPU Temperature
          </h2>
          {loading ? (
            <div className="grid grid-cols-3 gap-3">
              <SkeletonCard /><SkeletonCard /><SkeletonCard />
            </div>
          ) : data && data.cpu_temps.length > 0 ? (
            <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
              {data.cpu_temps.map((temp, i) => (
                <div key={i} className="glass-panel p-4 hover:bg-surface-hover transition-all duration-300 group">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex items-center justify-center w-9 h-9 rounded-lg"
                           style={{ backgroundColor: `${tempColor(temp.temperature_c)}15` }}>
                        <Thermometer className="w-4 h-4" style={{ color: tempColor(temp.temperature_c) }} />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[11px] text-text-tertiary font-medium uppercase tracking-wider">
                          {temp.zone.replace(/_/g, " ").replace(/ACPI\\/gi, "").substring(0, 20)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-baseline gap-1">
                    <span className={`text-2xl font-bold tabular-nums ${tempStatus(temp.temperature_c)}`}>
                      {temp.temperature_c.toFixed(0)}
                    </span>
                    <span className="text-[12px] text-text-tertiary">°C</span>
                  </div>
                  {/* Temperature bar */}
                  <div className="w-full h-1.5 rounded-full bg-surface-hover overflow-hidden mt-2">
                    <div
                      className="h-full rounded-full transition-all duration-700 ease-out"
                      style={{
                        width: `${Math.min((temp.temperature_c / 100) * 100, 100)}%`,
                        background: tempColor(temp.temperature_c),
                        boxShadow: `0 0 6px ${tempColor(temp.temperature_c)}40`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="glass-panel p-6 flex flex-col items-center gap-4">
              <Thermometer className="w-10 h-10 text-text-tertiary" />
              <div className="text-center space-y-2">
                <h4 className="text-[14px] font-semibold text-text-secondary">Temperature Data Unavailable</h4>
                <p className="text-[12px] text-text-tertiary leading-relaxed max-w-md">
                  CPU temperature monitoring requires hardware monitoring tool support on this system.
                </p>
                <div className="flex flex-col items-center pt-2">
                  <button
                    onClick={startLhm}
                    disabled={isStartingLhm}
                    className="flex items-center gap-2 h-9 px-4 rounded-lg text-[12px] font-semibold
                               bg-accent/90 text-on-accent hover:bg-accent disabled:opacity-50 transition-all"
                  >
                    {isStartingLhm ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                    {isStartingLhm ? "Starting Monitor..." : "Start Hardware Monitor"}
                  </button>
                  <p className="text-[10px] text-text-tertiary mt-2">Requires Administrator privileges</p>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* ── GPU ── */}
      <section>
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
          GPU
        </h2>
        {loading ? (
          <SkeletonCard />
        ) : data?.gpu_info ? (
          <div className="glass-panel p-4 hover:bg-surface-hover transition-all duration-300">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-accent/10">
                  <MonitorCog className="w-5 h-5 text-accent" />
                </div>
                <div>
                  <span className="text-[13px] font-semibold text-text-primary block">{data.gpu_info.name}</span>
                  <span className="text-[11px] text-text-tertiary">Graphics Processor</span>
                </div>
              </div>
              <div className={`text-xl font-bold tabular-nums ${data.gpu_info.temperature_c !== null ? tempStatus(data.gpu_info.temperature_c) : "text-text-tertiary"}`}>
                {data.gpu_info.temperature_c !== null ? `${data.gpu_info.temperature_c.toFixed(0)}°C` : "Sensor N/A"}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {/* Temperature */}
              <div className="bg-surface rounded-lg p-3 border border-border">
                <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Temperature</span>
                <span className={`text-[14px] font-bold ${data.gpu_info.temperature_c !== null ? tempStatus(data.gpu_info.temperature_c) : "text-text-tertiary"}`}>
                  {data.gpu_info.temperature_c !== null ? `${data.gpu_info.temperature_c}°C` : "Sensor N/A"}
                </span>
              </div>
              {/* Utilization */}
              <div className="bg-surface rounded-lg p-3 border border-border">
                <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Load</span>
                <span className="text-[14px] font-bold text-accent">
                  {data.gpu_info.utilization_pct !== null ? `${data.gpu_info.utilization_pct}%` : "N/A"}
                </span>
                <div className="w-full h-1 rounded-full bg-surface-hover overflow-hidden mt-1.5">
                  <div className="h-full rounded-full bg-accent transition-all duration-700"
                       style={{ width: `${data.gpu_info.utilization_pct ?? 0}%` }} />
                </div>
              </div>
              {/* Fan Speed */}
              <div className="bg-surface rounded-lg p-3 border border-border">
                <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Fan</span>
                <div className="flex items-center gap-1.5">
                  <Fan className="w-3.5 h-3.5 text-text-tertiary" />
                  <span className="text-[14px] font-bold text-text-secondary">
                    {data.gpu_info.fan_speed_pct !== null ? `${data.gpu_info.fan_speed_pct}%` : "N/A"}
                  </span>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="glass-panel p-4 flex items-center gap-3">
            <Info className="w-4 h-4 text-text-tertiary shrink-0" />
            <span className="text-[12px] text-text-tertiary">
              GPU monitoring available for NVIDIA GPUs with nvidia-smi installed
            </span>
          </div>
        )}
      </section>

      {/* ── RAM Information ── */}
      <section>
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
          Memory Modules
        </h2>
        {loading ? (
          <div className="grid grid-cols-2 gap-3">
            <SkeletonCard /><SkeletonCard />
          </div>
        ) : data ? (
          <>
            {/* Summary */}
            <div className="glass-panel p-4 mb-3 flex items-center gap-4">
              <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-accent/10">
                <MemoryStick className="w-5 h-5 text-accent" />
              </div>
              <div className="flex items-center gap-6">
                <div>
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold block">Total</span>
                  <span className="text-[15px] font-bold text-text-primary">
                    {formatBytes(data.ram_info.total_capacity_bytes)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold block">Speed</span>
                  <span className="text-[15px] font-bold text-text-primary">{data.ram_info.speed_mhz} MHz</span>
                </div>
                <div>
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold block">Modules</span>
                  <span className="text-[15px] font-bold text-text-primary">{data.ram_info.modules.length}</span>
                </div>
              </div>
            </div>

            {/* Per-module cards */}
            {data.ram_info.modules.length > 0 && (
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                {data.ram_info.modules.map((mod_, i) => (
                  <div key={i} className="glass-panel p-3.5 hover:bg-surface-hover transition-all duration-300">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="flex items-center justify-center w-7 h-7 rounded-md bg-accent/10">
                        <Cpu className="w-3.5 h-3.5 text-accent" />
                      </div>
                      <span className="text-[11px] text-text-tertiary font-medium">DIMM {i + 1}</span>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-[12px] font-semibold text-text-primary truncate">{mod_.manufacturer}</span>
                      <span className="text-[11px] text-text-tertiary font-mono">
                        {formatBytes(mod_.capacity_bytes)} • {mod_.speed_mhz} MHz
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : null}
      </section>

      {/* ── Disk Health ── */}
      <section>
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
          Disk Health
        </h2>
        {loading ? (
          <div className="grid grid-cols-2 gap-3">
            <SkeletonCard /><SkeletonCard />
          </div>
        ) : data && data.disk_health.length > 0 ? (
          <div className="grid grid-cols-2 gap-3">
            {data.disk_health.map((disk, i) => {
              const badge = healthBadge(disk.health_status);
              return (
                <div key={i} className="glass-panel p-4 hover:bg-surface-hover transition-all duration-300">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-accent/10">
                        <HardDrive className="w-4 h-4 text-accent" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[13px] font-semibold text-text-primary leading-tight">{disk.name}</span>
                        <div className="flex items-center gap-2 mt-0.5">
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-hover text-text-tertiary font-medium">
                            {disk.media_type}
                          </span>
                          <span className="text-[10px] text-text-tertiary font-mono">{formatBytes(disk.size_bytes)}</span>
                        </div>
                      </div>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${badge.color}`}>
                      {badge.label}
                    </span>
                  </div>

                  {/* Metrics grid */}
                  <div className="grid grid-cols-2 gap-2">
                    {disk.temperature_c !== null && (
                      <div className="bg-surface rounded-lg px-2.5 py-2 border border-border">
                        <span className="text-[9px] text-text-tertiary uppercase font-semibold block">Temp</span>
                        <span className={`text-[13px] font-bold tabular-nums ${tempStatus(disk.temperature_c)}`}>
                          {disk.temperature_c}°C
                        </span>
                      </div>
                    )}
                    {disk.power_on_hours !== null && (
                      <div className="bg-surface rounded-lg px-2.5 py-2 border border-border">
                        <span className="text-[9px] text-text-tertiary uppercase font-semibold block">Power-On</span>
                        <span className="text-[13px] font-bold text-text-secondary tabular-nums">
                          {formatHours(disk.power_on_hours)}
                        </span>
                      </div>
                    )}
                    {(disk.read_errors !== null && disk.read_errors > 0) && (
                      <div className="bg-surface rounded-lg px-2.5 py-2 border border-border">
                        <span className="text-[9px] text-text-tertiary uppercase font-semibold block">Read Errors</span>
                        <span className="text-[13px] font-bold text-danger tabular-nums">{disk.read_errors}</span>
                      </div>
                    )}
                    {(disk.write_errors !== null && disk.write_errors > 0) && (
                      <div className="bg-surface rounded-lg px-2.5 py-2 border border-border">
                        <span className="text-[9px] text-text-tertiary uppercase font-semibold block">Write Errors</span>
                        <span className="text-[13px] font-bold text-danger tabular-nums">{disk.write_errors}</span>
                      </div>
                    )}
                  </div>

                  {/* Wear bar for SSDs */}
                  {disk.wear_percentage !== null && (
                    <div className="mt-3">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-[10px] text-text-tertiary font-medium">SSD Wear Level</span>
                        <span className="text-[10px] text-text-tertiary font-mono tabular-nums">
                          {disk.wear_percentage.toFixed(0)}%
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-surface-hover overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-700 ease-out"
                          style={{
                            width: `${Math.min(disk.wear_percentage, 100)}%`,
                            background: disk.wear_percentage > 80 ? "#ff4757" : disk.wear_percentage > 50 ? "#ffa502" : "#2ed573",
                            boxShadow: `0 0 6px ${disk.wear_percentage > 80 ? "#ff475740" : "#2ed57340"}`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="glass-panel p-4 flex items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-warning/60 shrink-0" />
            <span className="text-[12px] text-text-tertiary">Unable to retrieve disk health data</span>
          </div>
        )}
      </section>

      {/* ── Battery Health & Wear (laptops / UPS) ── */}
      {!loading && data?.battery?.present && (() => {
        const bat = data.battery!;
        const isCharging =
          bat.status.toLowerCase().includes("charg") &&
          !bat.status.toLowerCase().includes("discharg");
        const wearBadge = bat.wear_percent !== null ? batteryWearBadge(bat.wear_percent) : null;

        return (
          <section>
            <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
              Battery Health & Wear
            </h2>
            <div className="glass-panel p-4">
              <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center w-10 h-10 rounded-lg bg-accent/10">
                    {isCharging ? (
                      <BatteryCharging className="w-5 h-5 text-success" />
                    ) : (
                      <Battery className="w-5 h-5 text-accent" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-[13.5px] font-semibold text-text-primary">
                        {Math.round(bat.charge_percent)}% Charged
                      </span>
                      <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-surface-hover text-text-secondary font-medium">
                        {bat.status}
                      </span>
                    </div>
                    <span className="text-[11px] text-text-tertiary">
                      Design {formatCapacityMwh(bat.design_capacity_mwh)} → Full Charge {formatCapacityMwh(bat.full_charge_capacity_mwh)}
                    </span>
                  </div>
                </div>
                {wearBadge && bat.wear_percent !== null && (
                  <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${wearBadge.color}`}>
                    {Number(bat.wear_percent.toFixed(1))}% Wear · {wearBadge.label}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                <div className="bg-surface rounded-lg p-3 border border-border">
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">
                    Battery Wear
                  </span>
                  <span className="text-[14px] font-bold text-text-primary tabular-nums">
                    {bat.wear_percent !== null ? `${Number(bat.wear_percent.toFixed(1))}%` : "N/A"}
                  </span>
                  {wearBadge && bat.wear_percent !== null && (
                    <div className="w-full h-1.5 rounded-full bg-surface-hover overflow-hidden mt-1.5">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${wearBadge.bar}`}
                        style={{ width: `${Math.min(Math.max(bat.wear_percent, 0), 100)}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="bg-surface rounded-lg p-3 border border-border">
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">
                    Capacity (Full / Design)
                  </span>
                  <span className="text-[12px] font-semibold text-text-secondary font-mono block">
                    {formatCapacityMwh(bat.full_charge_capacity_mwh)}
                  </span>
                  <span className="text-[10.5px] text-text-tertiary font-mono block">
                    of {formatCapacityMwh(bat.design_capacity_mwh)}
                  </span>
                </div>

                <div className="bg-surface rounded-lg p-3 border border-border">
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">
                    Cycle Count
                  </span>
                  <span className="text-[14px] font-bold text-text-primary tabular-nums">
                    {bat.cycle_count !== null ? bat.cycle_count : "N/A"}
                  </span>
                </div>

                <div className="bg-surface rounded-lg p-3 border border-border">
                  <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">
                    Power Rate
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-3.5 h-3.5 text-accent" />
                    <span className="text-[14px] font-bold text-text-primary tabular-nums">
                      {bat.power_rate_mw !== null
                        ? `${(Math.abs(bat.power_rate_mw) / 1000).toFixed(1)} W`
                        : "N/A"}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        );
      })()}

      {/* ── WHEA Hardware Error Monitor ── */}
      {!loading && data?.whea_errors != null && (() => {
        const whea = data.whea_errors!;
        const isHealthy = whea.total_count === 0;
        const hasFatal = whea.fatal_count > 0;

        return (
          <section>
            <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
              WHEA Hardware Error Monitor
            </h2>
            {isHealthy ? (
              <div className="glass-panel p-4 flex items-center justify-between gap-3 border-l-2 border-l-success">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-success/15">
                    <ShieldCheck className="w-5 h-5 text-success" />
                  </div>
                  <div>
                    <span className="text-[13px] font-semibold text-success block">
                      0 Hardware Bus/CPU Errors (Healthy)
                    </span>
                    <span className="text-[11.5px] text-text-tertiary">
                      No WHEA-Logger CPU, memory controller, or PCIe bus errors detected
                    </span>
                  </div>
                </div>
                <span className="text-[10.5px] px-2.5 py-0.5 rounded-full font-semibold bg-success/15 text-success border border-success/30">
                  Healthy
                </span>
              </div>
            ) : (
              <div className={`glass-panel p-4 border-l-2 ${hasFatal ? "border-l-danger" : "border-l-warning"}`}>
                <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
                  <div className="flex items-center gap-3">
                    <div className={`flex items-center justify-center w-9 h-9 rounded-lg ${hasFatal ? "bg-danger/15" : "bg-warning/15"}`}>
                      <AlertTriangle className={`w-5 h-5 ${hasFatal ? "text-danger" : "text-warning"}`} />
                    </div>
                    <div>
                      <span className={`text-[13px] font-semibold block ${hasFatal ? "text-danger" : "text-warning"}`}>
                        {whea.total_count} WHEA Hardware Error{whea.total_count !== 1 ? "s" : ""} Recorded
                      </span>
                      <span className="text-[11.5px] text-text-tertiary">
                        Windows Hardware Error Architecture (CPU / Cache / Memory / PCIe Bus)
                      </span>
                    </div>
                  </div>
                  <span
                    className={`text-[10.5px] px-2.5 py-0.5 rounded-full font-semibold border ${
                      hasFatal
                        ? "bg-danger/15 text-danger border-danger/30"
                        : "bg-warning/15 text-warning border-warning/30"
                    }`}
                  >
                    {hasFatal ? "Critical" : "Warning"}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">
                      Total WHEA Events
                    </span>
                    <span className="text-[15px] font-bold text-text-primary tabular-nums">
                      {whea.total_count}
                    </span>
                  </div>
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">
                      Fatal / Uncorrectable
                    </span>
                    <span className={`text-[15px] font-bold tabular-nums ${whea.fatal_count > 0 ? "text-danger" : "text-text-secondary"}`}>
                      {whea.fatal_count}
                    </span>
                  </div>
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">
                      Corrected (Bus / PCIe)
                    </span>
                    <span className={`text-[15px] font-bold tabular-nums ${whea.corrected_count > 0 ? "text-warning" : "text-text-secondary"}`}>
                      {whea.corrected_count}
                    </span>
                  </div>
                </div>

                {whea.recent_entries.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-border">
                    <button
                      type="button"
                      aria-expanded={wheaExpanded}
                      onClick={() => setWheaExpanded((prev) => !prev)}
                      className="flex items-center justify-between w-full text-left text-[12px] font-medium text-text-secondary hover:text-text-primary transition-colors cursor-pointer"
                    >
                      <span>Recent WHEA Error Entries ({whea.recent_entries.length})</span>
                      {wheaExpanded ? (
                        <ChevronUp className="w-4 h-4 text-text-tertiary" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-text-tertiary" />
                      )}
                    </button>
                    {wheaExpanded && (
                      <div className="mt-2.5 flex flex-col gap-2 max-h-[260px] overflow-y-auto">
                        {whea.recent_entries.map((entry, idx) => (
                          <div
                            key={`${entry.timestamp}-${entry.event_id}-${idx}`}
                            className="bg-surface rounded-lg p-2.5 border border-border text-[11.5px]"
                          >
                            <div className="flex items-center gap-2 flex-wrap mb-1">
                              <span className="font-mono text-text-tertiary text-[11px]">
                                {entry.timestamp}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-warning/15 text-warning font-mono font-semibold text-[10px]">
                                Event {entry.event_id}
                              </span>
                              {entry.component && (
                                <span className="px-1.5 py-0.5 rounded bg-surface-hover text-text-secondary font-medium text-[10px]">
                                  {entry.component}
                                </span>
                              )}
                              {entry.error_source && (
                                <span className="text-[10.5px] text-text-tertiary">
                                  {entry.error_source}
                                </span>
                              )}
                            </div>
                            <p className="text-text-secondary leading-relaxed break-words">
                              {entry.message}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })()}
    </div>
  );
}
