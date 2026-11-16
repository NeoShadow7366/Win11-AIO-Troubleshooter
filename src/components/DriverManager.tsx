import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { api } from "../api";
import {
  Search,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  ShieldAlert,
  HardDrive,
  Cpu,
  Monitor,
  Wifi,
  Usb,
  X,
  ChevronDown,
  ArrowUp,
  ArrowDown,
} from "lucide-react";
import type { DriverInfo } from "../types";
import { useToast } from "./ToastProvider";
import * as LayoutModule from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import { useVirtualList } from "../hooks/useVirtualList";
import { matchDriverProblemInsight } from "../utils/errorSignatures";
import ErrorInsightCard from "./ErrorInsightCard";

function canRenderInteractiveInsightCard(): boolean {
  try {
    const mod = LayoutModule as unknown as Record<string, unknown>;
    return typeof mod.useNavigate === "function" && typeof mod.useAdmin === "function";
  } catch {
    return false;
  }
}

/* ─── Device Class Icons ─── */
const CLASS_ICONS: Record<string, React.ReactNode> = {
  Display:    <Monitor className="w-4 h-4" />,
  Net:        <Wifi className="w-4 h-4" />,
  USB:        <Usb className="w-4 h-4" />,
  Processor:  <Cpu className="w-4 h-4" />,
  DiskDrive:  <HardDrive className="w-4 h-4" />,
};

function getClassIcon(cls: string): React.ReactNode {
  return CLASS_ICONS[cls] || <HardDrive className="w-4 h-4" />;
}

/* ─── Status Badge ─── */
function StatusBadge({ status, hasProblem }: { status: string; hasProblem: boolean }) {
  if (hasProblem) {
    return (
      <span className="flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-md
                       bg-danger/10 text-danger border border-danger/20">
        <AlertTriangle className="w-3 h-3" /> Error
      </span>
    );
  }
  if (status === "OK") {
    return (
      <span className="flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-md
                       bg-success/10 text-success border border-success/20">
        <CheckCircle2 className="w-3 h-3" /> OK
      </span>
    );
  }
  return (
    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-md
                     bg-surface text-text-tertiary border border-border">
      {status}
    </span>
  );
}

/* ─── Custom Dropdown ─── */
function FilterDropdown({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { key: string; label: string; count: number }[];
  onChange: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const selected = options.find((o) => o.key === value);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className={`flex items-center gap-2 h-9 px-3 rounded-lg text-[12px] font-medium
                    border transition-all duration-200 min-w-[120px]
                    ${open
                      ? "border-accent/30 bg-accent/[0.06] text-accent"
                      : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                    }`}
      >
        <span className="truncate">{selected?.label || label}</span>
        <ChevronDown className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {open && (
        <div className="absolute top-full left-0 mt-1 z-50 w-64 max-h-[320px] overflow-y-auto
                        rounded-xl border border-border shadow-xl shadow-black/30
                        bg-[var(--color-surface)] backdrop-blur-xl animate-fade-in">
          {options.map((opt) => (
            <button
              key={opt.key}
              onClick={() => { onChange(opt.key); setOpen(false); }}
              className={`w-full flex items-center justify-between px-3 py-2 text-[12px] text-left
                          transition-colors duration-100
                          ${value === opt.key
                            ? "bg-accent/10 text-accent font-medium"
                            : "text-text-secondary hover:bg-surface-hover hover:text-text-primary"
                          }`}
            >
              <span className="truncate">{opt.label}</span>
              <span className={`text-[10px] tabular-nums shrink-0 ml-2 px-1.5 py-0.5 rounded-full
                               ${value === opt.key ? "bg-accent/15 text-accent" : "bg-surface-hover text-text-tertiary"}`}>
                {opt.count}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Sort Types ─── */
type SortKey = "name" | "manufacturer" | "driver_version" | "device_class" | "status";
type SortDir = "asc" | "desc";

/* ─── Component ─── */
export default function DriverManager() {
  const [drivers, setDrivers] = useState<DriverInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [search, setSearch] = useState("");
  const [filterClass, setFilterClass] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterSigned, setFilterSigned] = useState<string>("all");
  const [filterManufacturer, setFilterManufacturer] = useState<string>("all");
  const [selectedDriver, setSelectedDriver] = useState<DriverInfo | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const isVisible = LayoutModule.usePageVisible("drivers");
  const { intent, clearIntent } = useNavigationIntent();
  const lastIntentNonceRef = useRef<number | null>(null);
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  useEffect(() => {
    if (!intent || intent.nonce === lastIntentNonceRef.current) return;
    if (intent.tab && intent.tab !== "drivers") return;
    if (intent.targetPage && intent.targetPage !== "services" && intent.targetPage !== "drivers") return;
    lastIntentNonceRef.current = intent.nonce;
    if (intent.query !== undefined) {
      if (intent.query.trim().toLowerCase() === "problem") {
        setSearch("");
        setFilterClass("all");
        setFilterManufacturer("all");
        setFilterStatus("problem");
        setFilterSigned("all");
      } else {
        setSearch(intent.query);
        setFilterClass("all");
        setFilterManufacturer("all");
        setFilterStatus("all");
        setFilterSigned("all");
      }
    }
    clearIntent?.(intent.nonce);
  }, [intent, clearIntent]);

  const fetchDrivers = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    try {
      const data = await api.maintenance.getDrivers();
      setDrivers(data);
      hasLoadedRef.current = true;
    } catch (err) {
      showToastRef.current(`Failed to load drivers: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchDrivers();
  }, [isVisible, fetchDrivers]);

  // Get unique device classes for filter
  const deviceClasses = useMemo(() => {
    const classes = new Set(drivers.map((d) => d.device_class).filter(Boolean));
    return Array.from(classes).sort();
  }, [drivers]);

  // Get unique manufacturers for filter
  const manufacturers = useMemo(() => {
    const mfrs = new Set(drivers.map((d) => d.manufacturer).filter(Boolean));
    return Array.from(mfrs).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  }, [drivers]);

  // Filter drivers
  const filtered = useMemo(() => {
    let result = drivers.filter((d) => {
      if (search) {
        const q = search.toLowerCase();
        if (
          !d.name.toLowerCase().includes(q) &&
          !(d.device_name || "").toLowerCase().includes(q) &&
          !(d.inf_name || "").toLowerCase().includes(q) &&
          !d.manufacturer.toLowerCase().includes(q) &&
          !d.device_class.toLowerCase().includes(q) &&
          !d.driver_version.toLowerCase().includes(q)
        )
          return false;
      }
      if (filterClass !== "all" && d.device_class !== filterClass) return false;
      if (filterManufacturer !== "all" && d.manufacturer !== filterManufacturer) return false;
      if (filterStatus === "problem" && !d.has_problem) return false;
      if (filterStatus === "ok" && d.has_problem) return false;
      if (filterSigned === "signed" && !d.is_signed) return false;
      if (filterSigned === "unsigned" && d.is_signed) return false;
      return true;
    });

    // Sort
    result.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = (a.name || a.device_name).toLowerCase().localeCompare((b.name || b.device_name).toLowerCase());
          break;
        case "manufacturer":
          cmp = a.manufacturer.toLowerCase().localeCompare(b.manufacturer.toLowerCase());
          break;
        case "driver_version":
          cmp = a.driver_version.localeCompare(b.driver_version);
          break;
        case "device_class":
          cmp = a.device_class.toLowerCase().localeCompare(b.device_class.toLowerCase());
          break;
        case "status":
          cmp = (a.has_problem ? 0 : 1) - (b.has_problem ? 0 : 1);
          break;
      }
      return sortDir === "asc" ? cmp : -cmp;
    });

    return result;
  }, [drivers, search, filterClass, filterManufacturer, filterStatus, filterSigned, sortKey, sortDir]);

  // Stats
  const problemCount = drivers.filter((d) => d.has_problem).length;
  const unsignedCount = drivers.filter((d) => !d.is_signed).length;

  const getDriverRowSize = useCallback(
    (index: number) => {
      const d = filtered[index];
      if (!d) return 41;
      const sel =
        selectedDriver?.name === d.name &&
        selectedDriver?.device_class === d.device_class &&
        selectedDriver?.manufacturer === d.manufacturer;
      if (d.has_problem && !sel && matchDriverProblemInsight(d)) {
        return 190;
      }
      return 41;
    },
    [filtered, selectedDriver]
  );

  const { containerRef, virtualItems, paddingTop, paddingBottom } = useVirtualList({
    count: filtered.length,
    estimateSize: 41,
    getItemSize: getDriverRowSize,
    overscan: 10,
  });

  // Sort handler
  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  };

  // Column definitions
  const columns: { key: SortKey; label: string; width: string }[] = [
    { key: "name", label: "Device", width: "flex-1 min-w-0" },
    { key: "manufacturer", label: "Manufacturer", width: "w-[150px] shrink-0" },
    { key: "driver_version", label: "Version", width: "w-[120px] shrink-0" },
    { key: "device_class", label: "Class", width: "w-[100px] shrink-0" },
    { key: "status", label: "Status", width: "w-[80px] shrink-0" },
  ];

  // Class dropdown options
  const classOptions = useMemo(() => [
    { key: "all", label: "All Classes", count: drivers.length },
    ...deviceClasses.map((cls) => ({
      key: cls,
      label: cls,
      count: drivers.filter((d) => d.device_class === cls).length,
    })),
  ], [drivers, deviceClasses]);

  // Manufacturer dropdown options
  const mfrOptions = useMemo(() => [
    { key: "all", label: "All Manufacturers", count: drivers.length },
    ...manufacturers.map((mfr) => ({
      key: mfr,
      label: mfr,
      count: drivers.filter((d) => d.manufacturer === mfr).length,
    })),
  ], [drivers, manufacturers]);

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Toolbar */}
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 max-w-sm min-w-[180px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
          <input
            type="text"
            placeholder="Search drivers..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input w-full h-9 pl-9 pr-3 text-[13px]"
          />
        </div>

        {/* Class filter dropdown */}
        <FilterDropdown
          label="All Classes"
          value={filterClass}
          options={classOptions}
          onChange={setFilterClass}
        />

        {/* Manufacturer filter dropdown */}
        <FilterDropdown
          label="All Manufacturers"
          value={filterManufacturer}
          options={mfrOptions}
          onChange={setFilterManufacturer}
        />

        {/* Status filter */}
        <div className="flex items-center gap-0.5 bg-surface rounded-lg p-0.5 border border-border">
          {([
            { key: "all", label: "All" },
            { key: "problem", label: `Problems${problemCount > 0 ? ` (${problemCount})` : ""}` },
            { key: "ok", label: "OK" },
          ] as const).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilterStatus(tab.key)}
              className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-all duration-200
                ${filterStatus === tab.key
                  ? "bg-accent/15 text-accent"
                  : "text-text-tertiary hover:text-text-secondary"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Signed filter */}
        <div className="flex items-center gap-0.5 bg-surface rounded-lg p-0.5 border border-border">
          {([
            { key: "all", label: "All" },
            { key: "signed", label: "Signed" },
            { key: "unsigned", label: `Unsigned${unsignedCount > 0 ? ` (${unsignedCount})` : ""}` },
          ] as const).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilterSigned(tab.key)}
              className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-all duration-200
                ${filterSigned === tab.key
                  ? tab.key === "unsigned" && filterSigned === "unsigned"
                    ? "bg-warning/15 text-warning"
                    : "bg-accent/15 text-accent"
                  : "text-text-tertiary hover:text-text-secondary"
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          aria-label="Refresh drivers"
          title="Refresh drivers"
          onClick={fetchDrivers}
          disabled={loading || refreshing}
          className="flex items-center justify-center w-9 h-9 rounded-lg
                     border border-border bg-surface text-text-tertiary
                     hover:bg-surface-hover disabled:opacity-50 transition-all"
        >
          <RefreshCw className={`w-4 h-4 ${loading || refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Summary badges */}
      {!loading && drivers.length > 0 && (
        <div className="flex items-center gap-3">
          <span className="text-[12px] text-text-tertiary">
            {filtered.length} of {drivers.length} drivers
          </span>
          {problemCount > 0 && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-danger">
              <AlertTriangle className="w-3 h-3" />
              {problemCount} with problems
            </span>
          )}
          {unsignedCount > 0 && (
            <span className="flex items-center gap-1 text-[11px] font-medium text-warning">
              <ShieldAlert className="w-3 h-3" />
              {unsignedCount} unsigned
            </span>
          )}
        </div>
      )}

      {/* Main content */}
      <div className="flex flex-1 gap-4 min-h-0">
        {/* Table */}
        <div className={`glass-panel flex flex-col overflow-hidden transition-all duration-300 ${
          selectedDriver ? "flex-1 min-w-0" : "w-full"
        }`}>
          {/* Header */}
          <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border">
            {columns.map((col) => (
              <button
                key={col.key}
                onClick={() => handleSort(col.key)}
                className={`flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider
                            transition-colors duration-150 group
                            ${col.width}
                            ${sortKey === col.key ? "text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
              >
                {col.label}
                {sortKey === col.key ? (
                  sortDir === "asc"
                    ? <ArrowUp className="w-3 h-3" />
                    : <ArrowDown className="w-3 h-3" />
                ) : (
                  <ArrowUp className="w-3 h-3 opacity-0 group-hover:opacity-30 transition-opacity" />
                )}
              </button>
            ))}
          </div>

          {/* Rows */}
          {loading ? (
            <div className="flex-1 flex items-center justify-center">
              <RefreshCw className="w-5 h-5 text-text-tertiary animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[13px] text-text-tertiary">
              {search ? "No drivers match your search" : "No drivers found"}
            </div>
          ) : (
            <div ref={containerRef} className="flex-1 overflow-y-auto">
              {paddingTop > 0 && <div style={{ height: paddingTop }} aria-hidden="true" />}
              {virtualItems.map(({ index: i }) => {
                const driver = filtered[i];
                const isSelected = selectedDriver?.name === driver.name &&
                  selectedDriver?.device_class === driver.device_class &&
                  selectedDriver?.manufacturer === driver.manufacturer;
                const inlineInsight = driver.has_problem && !isSelected ? matchDriverProblemInsight(driver) : null;
                return (
                  <div key={`${driver.device_class}-${driver.name}-${i}`} className="border-b border-border">
                    <button
                      type="button"
                      onClick={() => setSelectedDriver(isSelected ? null : driver)}
                      className={`w-full flex items-center gap-2 px-4 py-2.5
                                 text-left text-[12.5px]
                                 transition-all duration-150
                                 ${isSelected
                                   ? "bg-accent/[0.06]"
                                   : "hover:bg-surface-hover"
                                 }`}
                    >
                      <span className="flex-1 min-w-0 truncate text-text-primary/85 font-medium flex items-center gap-2">
                        <span className="text-text-tertiary shrink-0">{getClassIcon(driver.device_class)}</span>
                        {driver.name || driver.device_name}
                      </span>
                      <span className="w-[150px] shrink-0 truncate text-text-secondary">{driver.manufacturer}</span>
                      <span className="w-[120px] shrink-0 truncate text-text-tertiary font-mono text-[11px]">
                        {driver.driver_version || "—"}
                      </span>
                      <span className="w-[100px] shrink-0 truncate text-text-tertiary">{driver.device_class}</span>
                      <span className="w-[80px] shrink-0"><StatusBadge status={driver.status} hasProblem={driver.has_problem} /></span>
                    </button>
                    {inlineInsight && (
                      <div className="px-4 pb-3 pt-1">
                        {canRenderInteractiveInsightCard() ? (
                          <ErrorInsightCard insight={inlineInsight} compact />
                        ) : (
                          <div
                            role="region"
                            aria-label={`Diagnostic insight for ${inlineInsight.code}`}
                            className="rounded-xl border border-accent/25 bg-surface/80 p-3"
                          >
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-[11.5px] font-mono font-bold text-accent">
                                {inlineInsight.code}
                              </span>
                              <span className="text-[12.5px] font-semibold text-text-primary">
                                {inlineInsight.name}
                              </span>
                            </div>
                            <p className="text-[12px] text-text-secondary leading-relaxed">
                              {inlineInsight.plain_explanation}
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
              {paddingBottom > 0 && <div style={{ height: paddingBottom }} aria-hidden="true" />}
            </div>
          )}
        </div>

        {/* Detail Panel */}
        {selectedDriver && (() => {
          const selectedInsight = matchDriverProblemInsight(selectedDriver);
          return (
          <div className="w-[380px] shrink-0 glass-panel flex flex-col overflow-hidden animate-fade-in">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-text-tertiary shrink-0">
                  {getClassIcon(selectedDriver.device_class)}
                </span>
                <h3 className="text-[14px] font-semibold text-text-primary/90 truncate">
                  {selectedDriver.name}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close driver details"
                onClick={() => setSelectedDriver(null)}
                className="flex items-center justify-center w-6 h-6 rounded
                           text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="p-4 flex flex-col gap-3 overflow-y-auto flex-1">
              <DetailRow label="Device Name" value={selectedDriver.device_name} />
              <DetailRow label="Manufacturer" value={selectedDriver.manufacturer} />
              <DetailRow label="Class" value={selectedDriver.device_class} />
              <DetailRow label="Driver Version" value={selectedDriver.driver_version || "N/A"} />
              <DetailRow label="Driver Date" value={selectedDriver.driver_date || "N/A"} />
              <DetailRow label="INF File" value={selectedDriver.inf_name || "N/A"} mono />
              <DetailRow label="Status" value={selectedDriver.status} />

              {/* Signing status */}
              <div className="flex items-center justify-between pt-2 border-t border-border">
                <span className="text-[11.5px] text-text-tertiary">Digital Signature</span>
                {selectedDriver.is_signed ? (
                  <span className="flex items-center gap-1 text-[12px] font-medium text-success">
                    <ShieldCheck className="w-3.5 h-3.5" /> Signed
                  </span>
                ) : (
                  <span className="flex items-center gap-1 text-[12px] font-medium text-warning">
                    <ShieldAlert className="w-3.5 h-3.5" /> Unsigned
                  </span>
                )}
              </div>

              {/* Problem indicator with actual description */}
              {selectedDriver.has_problem && (
                <div className="flex flex-col gap-1.5 px-3 py-2.5 rounded-lg
                               bg-danger/10 border border-danger/20 mt-1">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
                    <span className="text-[12px] font-semibold text-danger">
                      Device Problem{selectedDriver.problem_code != null ? ` (Code ${selectedDriver.problem_code})` : ""}
                    </span>
                  </div>
                  <span className="text-[11.5px] text-danger/85 leading-relaxed">
                    {selectedDriver.problem_description || "This device has reported a problem. It may not be functioning correctly."}
                  </span>
                </div>
              )}

              {selectedInsight && (
                canRenderInteractiveInsightCard() ? (
                  <ErrorInsightCard insight={selectedInsight} compact />
                ) : (
                  <div
                    role="region"
                    aria-label={`Diagnostic insight for ${selectedInsight.code}`}
                    className="rounded-xl border border-accent/25 bg-surface/80 p-3"
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[11.5px] font-mono font-bold text-accent">
                        {selectedInsight.code}
                      </span>
                      <span className="text-[12.5px] font-semibold text-text-primary">
                        {selectedInsight.name}
                      </span>
                    </div>
                    <p className="text-[12px] text-text-secondary leading-relaxed">
                      {selectedInsight.plain_explanation}
                    </p>
                  </div>
                )
              )}
            </div>
          </div>
          );
        })()}
      </div>
    </div>
  );
}

/* ─── Detail Row ─── */
function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-[11.5px] text-text-tertiary shrink-0">{label}</span>
      <span className={`text-[12px] text-text-primary/80 font-medium text-right break-all
                        ${mono ? "font-mono text-[11px]" : ""}`}>
        {value}
      </span>
    </div>
  );
}
