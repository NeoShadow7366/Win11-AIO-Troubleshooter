import { useEffect, useState, useCallback, useRef } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { open } from "@tauri-apps/plugin-shell";
import { useAdmin } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import FluentSwitch from "./FluentSwitch";
import {
  Search,
  RefreshCw,
  ExternalLink,
  Shield,
  ShieldAlert,
  FolderOpen,
  Calendar,
  Database,
  Loader2,
  CheckCircle2,
  XCircle,
  Gauge,
  Timer,
} from "lucide-react";
import type { StartupItem, BootPerformanceSummary } from "../types";

// ─── Types ───

type FilterSource = "all" | "Registry" | "StartupFolder" | "ScheduledTask";
type FilterEnabled = "all" | "enabled" | "disabled";

// ─── Impact Estimation ───

/** Estimate startup impact using measured Event 101 telemetry first, then heuristics */
function estimateImpact(item: StartupItem): "high" | "medium" | "low" | "unknown" {
  if (item.boot_impact_ms != null) {
    if (item.boot_impact_ms >= 1000) return "high";
    if (item.boot_impact_ms >= 300) return "medium";
    return "low";
  }

  const cmd = (item.command || "").toLowerCase();
  const name = item.name.toLowerCase();

  // Known high-impact patterns
  const highImpact = [
    "onedrive", "teams", "discord", "spotify", "steam", "epic",
    "adobe", "creative cloud", "java", "update", "updater",
    "itunes", "icloud", "googledrivesync", "dropbox",
    "skype", "cortana", "gamebar",
  ];
  if (highImpact.some((h) => name.includes(h) || cmd.includes(h))) return "high";

  // Known low-impact patterns
  const lowImpact = [
    "securityhealth", "windows defender", "windowssecurity",
    "ctfmon", "igfx", "realtek", "synaptics",
    "nvidia", "amd", "intel",
  ];
  if (lowImpact.some((l) => name.includes(l) || cmd.includes(l))) return "low";

  // Scheduled tasks tend to be medium impact
  if (item.source === "ScheduledTask") return "medium";

  // Registry run keys with known system publishers
  const publisher = (item.publisher || "").toLowerCase();
  if (publisher.includes("microsoft")) return "low";

  // Default for unknown items
  if (item.enabled) return "medium";
  return "unknown";
}

function ImpactBadge({ impact }: { impact: "high" | "medium" | "low" | "unknown" }) {
  const config = {
    high: { color: "bg-danger/15 text-danger border-danger/20", label: "High" },
    medium: { color: "bg-warning/15 text-warning border-warning/20", label: "Medium" },
    low: { color: "bg-success/15 text-success border-success/20", label: "Low" },
    unknown: { color: "bg-surface-hover text-text-tertiary border-border", label: "—" },
  };
  const c = config[impact];
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px]
                       font-bold border ${c.color}`}>
      <Gauge className="w-2.5 h-2.5" />
      {c.label}
    </span>
  );
}

// ─── Source Badge ───

function SourceBadge({ source }: { source: string }) {
  const config: Record<string, { color: string; icon: React.ReactNode; label: string }> = {
    Registry: {
      color: "border-accent/30 bg-accent/10 text-accent",
      icon: <Database className="w-3 h-3" />,
      label: "Registry",
    },
    StartupFolder: {
      color: "border-success/30 bg-success/10 text-success",
      icon: <FolderOpen className="w-3 h-3" />,
      label: "Folder",
    },
    ScheduledTask: {
      color: "border-warning/30 bg-warning/10 text-warning",
      icon: <Calendar className="w-3 h-3" />,
      label: "Task",
    },
  };

  const c = config[source] || config.Registry;

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px]
                       font-semibold border ${c.color}`}>
      {c.icon}
      {c.label}
    </span>
  );
}

// ─── Skeleton ───

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="w-9 h-5 shimmer rounded-full" />
      <div className="h-3.5 w-28 shimmer" />
      <div className="h-3 w-16 shimmer ml-auto" />
      <div className="h-3 w-40 shimmer" />
    </div>
  );
}

// ─── Component ───

export default function StartupManager() {
  const [items, setItems] = useState<StartupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);
  const [filterSource, setFilterSource] = useState<FilterSource>("all");
  const [filterEnabled, setFilterEnabled] = useState<FilterEnabled>("all");
  const [search, setSearch] = useState("");
  const { isAdmin, promptAdmin } = useAdmin();
  const { intent } = useNavigationIntent();
  const lastIntentNonceRef = useRef<number | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (!intent || intent.nonce === lastIntentNonceRef.current) return;
    if (intent.targetPage && intent.targetPage !== "startup") return;
    if (intent.tab && intent.tab !== "startup") return;
    lastIntentNonceRef.current = intent.nonce;
    if (intent.query !== undefined) {
      setFilterSource("all");
      setFilterEnabled("all");
      setSearch(intent.query);
    }
  }, [intent]);
  const [biosTime, setBiosTime] = useState<number | null>(null);
  const [bootPerf, setBootPerf] = useState<BootPerformanceSummary | null>(null);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    Promise.resolve(api.startup.getBootPerformance?.())
      .then((perf) => {
        if (perf) setBootPerf(perf);
      })
      .catch(() => null);
    try {
      const result = await api.startup.getStartupItems();
      setItems(result);
    } catch (err) {
      showToast("Failed to load startup items", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItems();
    // Fetch Last BIOS Time
    api.system.getLastBiosTime().then((t) => {
      if (t && t > 0 && t < 600) setBiosTime(t);
    }).catch(() => {});
  }, [fetchItems]);

  const handleToggle = async (item: StartupItem) => {
    // HKLM and scheduled tasks require admin
    if (
      !isAdmin &&
      (item.location.startsWith("HKLM") || item.source === "ScheduledTask")
    ) {
      promptAdmin();
      return;
    }

    const key = `${item.source}:${item.name}`;
    setToggling(key);

    // Optimistic update
    setItems((prev) =>
      prev.map((i) =>
        i.name === item.name && i.source === item.source
          ? { ...i, enabled: !i.enabled }
          : i
      )
    );

    try {
      await api.startup.toggleStartupItem({
        name: item.name,
        source: item.source,
        location: item.location,
        enabled: !item.enabled,
      });
      showToast(`${item.name} ${!item.enabled ? "enabled" : "disabled"} successfully`, "success");
    } catch (err) {
      showToast(`Failed to toggle ${item.name}`, "error");
      // Revert on failure
      setItems((prev) =>
        prev.map((i) =>
          i.name === item.name && i.source === item.source
            ? { ...i, enabled: item.enabled }
            : i
        )
      );
    } finally {
      setToggling(null);
    }
  };

  const handleWhatIsThis = async (name: string) => {
    const query = encodeURIComponent(`what is ${name} windows startup`);
    try {
      await open(`https://www.google.com/search?q=${query}`);
    } catch (err) {
      showToast("Failed to open browser", "error");
    }
  };

  /** Extract the directory portion from a startup command string */
  const getDirectoryFromCommand = (command: string): string | null => {
    let exePath = command.trim();
    if (exePath.startsWith('"')) {
      // Quoted path: extract content between first pair of quotes
      const closingQuote = exePath.indexOf('"', 1);
      if (closingQuote !== -1) {
        exePath = exePath.substring(1, closingQuote);
      } else {
        exePath = exePath.substring(1);
      }
    } else {
      // Unquoted: take everything up to the first space (or the whole string)
      const spaceIdx = exePath.indexOf(' ');
      if (spaceIdx !== -1) {
        exePath = exePath.substring(0, spaceIdx);
      }
    }
    // Get directory (everything up to the last backslash)
    const lastSlash = Math.max(exePath.lastIndexOf('\\'), exePath.lastIndexOf('/'));
    if (lastSlash <= 0) return null;
    return exePath.substring(0, lastSlash);
  };

  const handleOpenFileLocation = async (command: string) => {
    const folderPath = getDirectoryFromCommand(command);
    if (!folderPath) {
      showToast("Could not determine file location", "error");
      return;
    }
    try {
      await api.system.openPathInExplorer(folderPath);
    } catch (err) {
      showToast("Failed to open file location", "error");
    }
  };

  const searchTerm = search.toLowerCase();
  const filtered = items.filter((item) => {
    if (filterSource !== "all" && item.source !== filterSource) return false;
    if (filterEnabled === "enabled" && !item.enabled) return false;
    if (filterEnabled === "disabled" && item.enabled) return false;
    if (searchTerm && !item.name.toLowerCase().includes(searchTerm)
        && !(item.publisher?.toLowerCase().includes(searchTerm))
        && !(item.command?.toLowerCase().includes(searchTerm))) return false;
    return true;
  });

  const enabledCount = items.filter((i) => i.enabled).length;
  const disabledCount = items.filter((i) => !i.enabled).length;
  const sourceCount = (s: string) => items.filter((i) => i.source === s).length;

  const SOURCES: { key: FilterSource; label: string; count?: number }[] = [
    { key: "all", label: "All" },
    { key: "Registry", label: "Registry", count: sourceCount("Registry") },
    { key: "StartupFolder", label: "Folders", count: sourceCount("StartupFolder") },
    { key: "ScheduledTask", label: "Tasks", count: sourceCount("ScheduledTask") },
  ];

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Header stats */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-success/60" />
          <span className="text-[12px] text-text-secondary font-medium">{enabledCount} enabled</span>
        </div>
        <div className="flex items-center gap-2">
          <XCircle className="w-3.5 h-3.5 text-text-tertiary" />
          <span className="text-[12px] text-text-secondary font-medium">{disabledCount} disabled</span>
        </div>
        <span className="text-[12px] text-text-tertiary">•</span>
        <span className="text-[12px] text-text-tertiary">{items.length} total</span>

        {/* Last BIOS Time */}
        {biosTime !== null && (
          <>
            <span className="text-[12px] text-text-tertiary">•</span>
            <div className="flex items-center gap-1.5">
              <Timer className="w-3.5 h-3.5 text-accent" />
              <span className="text-[12px] text-text-secondary font-medium">
                Last BIOS time: <span className="text-accent font-bold tabular-nums">{biosTime.toFixed(1)}s</span>
              </span>
            </div>
          </>
        )}

        <div className="flex-1" />

        {/* Admin note */}
        {!isAdmin && (
          <div className="flex items-center gap-1.5">
            <Shield className="w-3 h-3 text-warning" />
            <span className="text-[11px] text-warning">Some items need admin to toggle</span>
          </div>
        )}
      </div>

      {/* Last Boot Telemetry Banner */}
      {bootPerf?.last_boot_duration_ms != null && (
        <div
          role="region"
          aria-label="Last Boot Telemetry"
          className="glass-panel px-3.5 py-2 flex items-center gap-4 flex-wrap text-[11.5px]"
        >
          <div className="flex items-center gap-1.5 font-semibold text-text-primary">
            <Gauge className="w-3.5 h-3.5 text-accent shrink-0" />
            <span>Last Boot Telemetry</span>
          </div>
          <div className="flex items-center gap-1.5 text-text-secondary">
            <span>Total Boot Time:</span>
            <span className="font-mono font-bold text-accent tabular-nums">
              {(bootPerf.last_boot_duration_ms / 1000).toFixed(1)}s
            </span>
          </div>
          {bootPerf.main_path_boot_ms != null && (
            <div className="flex items-center gap-1.5 text-text-secondary">
              <span className="text-text-tertiary">•</span>
              <span>Main Path:</span>
              <span className="font-mono font-semibold text-text-primary tabular-nums">
                {bootPerf.main_path_boot_ms} ms
              </span>
            </div>
          )}
          {bootPerf.boot_post_boot_ms != null && (
            <div className="flex items-center gap-1.5 text-text-secondary">
              <span className="text-text-tertiary">•</span>
              <span>Post-Boot:</span>
              <span className="font-mono font-semibold text-text-primary tabular-nums">
                {bootPerf.boot_post_boot_ms} ms
              </span>
            </div>
          )}
        </div>
      )}

      {/* Source filters */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {SOURCES.map(({ key, label, count }) => (
          <button
            key={key}
            onClick={() => setFilterSource(key)}
            className={`flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                        transition-all duration-200 border
                        ${filterSource === key
                          ? "border-accent/30 bg-accent/15 text-accent"
                          : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                        }`}
          >
            {label}
            {count !== undefined && (
              <span className="text-[10px] opacity-50">{count}</span>
            )}
          </button>
        ))}

        <div className="w-px h-6 bg-surface-hover mx-1" />

        {/* Enabled filter */}
        {(["all", "enabled", "disabled"] as FilterEnabled[]).map((key) => (
          <button
            key={key}
            onClick={() => setFilterEnabled(key)}
            className={`h-8 px-3 rounded-lg text-[12px] font-medium
                        transition-all duration-200 border
                        ${filterEnabled === key
                          ? "border-accent/30 bg-accent/15 text-accent"
                          : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                        }`}
          >
            {key.charAt(0).toUpperCase() + key.slice(1)}
          </button>
        ))}

        <div className="flex-1" />

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search startup items..."
            className="glass-input h-8 pl-8 pr-3 text-[12px] w-52"
          />
        </div>

        {/* Refresh */}
        <button
          onClick={fetchItems}
          disabled={loading}
          className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                     border border-border bg-surface text-text-secondary
                     hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Item list */}
      <div className="glass-panel flex-1 overflow-hidden flex flex-col min-h-0">
        {/* Table header */}
        <div className="flex items-center gap-3 px-4 h-9 border-b border-border
                         bg-surface text-[10px] font-semibold text-text-tertiary uppercase tracking-wider shrink-0">
          <div className="w-10">On</div>
          <div className="flex-1 min-w-0">Name</div>
          <div className="w-16">Source</div>
          <div className="w-28 text-center">Impact</div>
          <div className="w-36">Publisher</div>
          <div className="flex-1 min-w-0">Command</div>
          <div className="w-[4.5rem]" />
        </div>

        {/* Rows */}
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            Array.from({ length: 8 }).map((_, i) => <SkeletonRow key={i} />)
          ) : filtered.length === 0 ? (
            <div className="flex items-center justify-center h-32">
              <span className="text-[13px] text-text-tertiary">
                {items.length === 0 ? "No startup items found" : "No items match your filters"}
              </span>
            </div>
          ) : (
            filtered.map((item) => {
              const key = `${item.source}:${item.name}`;
              const isToggling = toggling === key;
              const needsAdmin = !isAdmin && (item.location.startsWith("HKLM") || item.source === "ScheduledTask");
              const impact = estimateImpact(item);

              return (
                <div
                  key={key}
                  className={`flex items-center gap-3 px-4 py-2.5 border-b border-border
                              hover:bg-surface transition-all duration-150
                              ${!item.enabled ? "opacity-50" : ""}`}
                >
                  {/* Toggle */}
                  <div className="w-10 shrink-0">
                    {isToggling ? (
                      <Loader2 className="w-4 h-4 text-accent animate-spin" />
                    ) : (
                      <FluentSwitch
                        size="sm"
                        checked={item.enabled}
                        onChange={() => handleToggle(item)}
                        disabled={needsAdmin}
                        ariaLabel={`${item.enabled ? "Disable" : "Enable"} ${item.name}`}
                      />
                    )}
                  </div>

                  {/* Name & Signature Status */}
                  <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    <span className="text-[12.5px] font-medium text-text-primary truncate">
                      {item.name}
                    </span>
                    {(item.signature_status === "Unsigned" || item.signature_status === "Invalid") && (
                      <span
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-warning/15 text-warning border border-warning/25 shrink-0"
                        title={
                          item.signature_status === "Invalid"
                            ? "Digital signature is invalid"
                            : "Binary is not digitally signed"
                        }
                      >
                        <ShieldAlert className="w-2.5 h-2.5" aria-hidden="true" />
                        Unsigned
                      </span>
                    )}
                  </div>

                  {/* Source */}
                  <div className="w-16 shrink-0">
                    <SourceBadge source={item.source} />
                  </div>

                  {/* Impact */}
                  <div className="w-28 shrink-0 flex items-center justify-center gap-1">
                    <ImpactBadge impact={impact} />
                    {item.boot_impact_ms != null && (
                      <span
                        className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-mono font-semibold bg-surface-hover text-text-secondary border border-border tabular-nums shrink-0"
                        title={`Measured boot impact: +${item.boot_impact_ms} ms`}
                      >
                        +{item.boot_impact_ms} ms
                      </span>
                    )}
                  </div>

                  {/* Publisher */}
                  <div className="w-36 shrink-0">
                    <span className="text-[11px] text-text-tertiary truncate block">
                      {item.publisher || "—"}
                    </span>
                  </div>

                  {/* Command */}
                  <div className="flex-1 min-w-0">
                    <span className="text-[10.5px] text-text-tertiary font-mono truncate block" title={item.command || ""}>
                      {item.command || "—"}
                    </span>
                  </div>

                  {/* Actions */}
                  <div className="w-[4.5rem] shrink-0 flex justify-end gap-1">
                    {item.command && (
                      <button
                        type="button"
                        aria-label={`Open file location for ${item.name}`}
                        onClick={() => handleOpenFileLocation(item.command!)}
                        className="flex items-center justify-center w-7 h-7 rounded-md
                                   text-text-tertiary hover:text-accent hover:bg-accent/10
                                   transition-all duration-200"
                        title="Open file location"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`What is ${item.name}?`}
                      onClick={() => handleWhatIsThis(item.name)}
                      className="flex items-center justify-center w-7 h-7 rounded-md
                                 text-text-tertiary hover:text-accent hover:bg-accent/10
                                 transition-all duration-200"
                      title="What is this?"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
