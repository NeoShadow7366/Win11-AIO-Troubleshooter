import { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from "react";
import { api } from "../api";
import { usePageVisible, useAdmin } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import {
  Folder,
  File,
  ChevronRight,
  HardDrive,
  ArrowLeft,
  FolderOpen,
  Film,
  Image,
  Music,
  FileText,
  Archive,
  Code,
  FileQuestion,
  Thermometer,
  Clock,
  AlertTriangle,
  CheckCircle,
  XCircle,
  ArrowUpDown,
  Activity,
  Layers,
  Shield,
  Database,
  Wrench,
  Settings2,
  ToggleLeft,
} from "lucide-react";
import type {
  DiskSpaceEntry,
  DiskInfo,
  LargeFileEntry,
  FileTypeCategoryBreakdown,
  DiskHealthInfo,
  StorageBreakdownCategory,
} from "../types";
import { useToast } from "./ToastProvider";
import { useVirtualList } from "../hooks/useVirtualList";
import { formatBytes } from "../utils/formatBytes";

/* ─── Lazy-loaded new tabs ─── */
const DiskPartitionsTab = lazy(() => import("./DiskPartitionsTab"));
const DiskMaintenanceTab = lazy(() => import("./DiskMaintenanceTab"));
const DiskVolumesTab = lazy(() => import("./DiskVolumesTab"));

/* ─── Format Helpers ─── */
function sizePercent(bytes: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min((bytes / total) * 100, 100);
}

/* ─── Bar Color ─── */
const BAR_COLORS = [
  "#60CDFF", "#2ed573", "#ffa502", "#ff4757", "#a29bfe",
  "#fd79a8", "#74b9ff", "#00cec9", "#e17055", "#636e72",
];

function getBarColor(index: number): string {
  return BAR_COLORS[index % BAR_COLORS.length];
}

/* ─── Category Config ─── */
const CATEGORY_CONFIG: Record<string, { icon: React.ElementType; color: string }> = {
  Video: { icon: Film, color: "#ff4757" },
  Images: { icon: Image, color: "#ffa502" },
  Audio: { icon: Music, color: "#2ed573" },
  Documents: { icon: FileText, color: "#60CDFF" },
  Archives: { icon: Archive, color: "#a29bfe" },
  Code: { icon: Code, color: "#fd79a8" },
  Other: { icon: FileQuestion, color: "#636e72" },
};

/* ─── Sub-tab Type ─── */
type SubTab = "overview" | "largest" | "filetypes" | "health" | "partitions" | "maintenance" | "volumes";

/* ─── Shimmer Rows ─── */
function ShimmerRows({ rows = 8 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-1 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 rounded-lg shimmer"
          style={{ animationDelay: `${i * 0.08}s` }}
        />
      ))}
    </div>
  );
}

/* ─── Main Component ─── */
export default function DiskAnalyzer() {
  const [disks, setDisks] = useState<DiskInfo[]>([]);
  const [selectedDrive, setSelectedDrive] = useState<string>("");
  const [entries, setEntries] = useState<DiskSpaceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [breadcrumbs, setBreadcrumbs] = useState<{ name: string; path: string }[]>([]);
  const [activeTab, setActiveTab] = useState<SubTab>("overview");
  const isVisible = usePageVisible("diskanalyzer");
  const { intent } = useNavigationIntent();
  const lastIntentNonceRef = useRef<number | null>(null);
  const pendingDriveRef = useRef<string | null>(null);
  const pendingTabRef = useRef<SubTab | null>(null);
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const { isAdmin, promptAdmin } = useAdmin();

  // Largest files state
  const [largestFiles, setLargestFiles] = useState<LargeFileEntry[]>([]);
  const [largestLoading, setLargestLoading] = useState(false);
  const [largestSortBy, setLargestSortBy] = useState<"size" | "modified">("size");

  // File type breakdown state
  const [fileTypes, setFileTypes] = useState<FileTypeCategoryBreakdown[]>([]);
  const [fileTypesLoading, setFileTypesLoading] = useState(false);

  // Health state
  const [health, setHealth] = useState<DiskHealthInfo | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [healthError, setHealthError] = useState<string | null>(null);

  const scanSeqRef = useRef(0);
  const largestSeqRef = useRef(0);
  const fileTypesSeqRef = useRef(0);
  const healthSeqRef = useRef(0);

  const loadOverview = async (drive: string) => {
    const seq = ++scanSeqRef.current;
    setScanning(true);
    setBreadcrumbs([{ name: drive, path: drive }]);
    try {
      const data = await api.disks.getDiskOverview(drive);
      if (seq !== scanSeqRef.current) return;
      setEntries(data);
    } catch (err) {
      if (seq !== scanSeqRef.current) return;
      showToastRef.current(`Scan failed: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      if (seq === scanSeqRef.current) {
        setScanning(false);
      }
    }
  };

  // Load disks on mount
  const fetchDisks = useCallback(async () => {
    setLoading(true);
    try {
      const stats = await api.system.getSystemStats();
      const loadedDisks = stats.disks || [];
      setDisks(loadedDisks);
      if (loadedDisks.length > 0) {
        const preferredDrive =
          pendingDriveRef.current && loadedDisks.some((d) => d.mount_point === pendingDriveRef.current)
            ? pendingDriveRef.current
            : loadedDisks[0].mount_point;
        pendingDriveRef.current = null;
        setSelectedDrive(preferredDrive);
        loadOverview(preferredDrive);
        if (pendingTabRef.current) {
          const nextTab = pendingTabRef.current;
          pendingTabRef.current = null;
          setActiveTab(nextTab);
          if (nextTab === "largest") loadLargestFiles(preferredDrive);
          else if (nextTab === "filetypes") loadFileTypes(preferredDrive);
          else if (nextTab === "health") loadDiskHealth(preferredDrive);
        }
      }
    } catch (err) {
      showToastRef.current(`Failed to load disk info: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, []);

  const hasLoadedDisksRef = useRef(false);
  useEffect(() => {
    if (!isVisible || hasLoadedDisksRef.current) return;
    hasLoadedDisksRef.current = true;
    fetchDisks();
  }, [isVisible, fetchDisks]);

  const drillDown = async (entry: DiskSpaceEntry) => {
    if (!entry.is_directory) return;
    const seq = ++scanSeqRef.current;
    setScanning(true);
    try {
      const data = await api.disks.scanDirectorySizes(entry.path, 0);
      if (seq !== scanSeqRef.current) return;
      setEntries(data);
      setBreadcrumbs((prev) => [...prev, { name: entry.name, path: entry.path }]);
    } catch (err) {
      if (seq !== scanSeqRef.current) return;
      showToastRef.current(`Cannot scan: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      if (seq === scanSeqRef.current) {
        setScanning(false);
      }
    }
  };

  const navigateTo = (index: number) => {
    const target = breadcrumbs[index];
    if (index === 0) {
      loadOverview(target.path);
    } else {
      const seq = ++scanSeqRef.current;
      setBreadcrumbs((prev) => prev.slice(0, index + 1));
      setScanning(true);
      api.disks.scanDirectorySizes(target.path, 0)
        .then((data) => {
          if (seq === scanSeqRef.current) setEntries(data);
        })
        .catch((err) => {
          if (seq === scanSeqRef.current) {
            showToastRef.current(`Scan failed: ${err instanceof Error ? err.message : String(err)}`, "error");
          }
        })
        .finally(() => {
          if (seq === scanSeqRef.current) setScanning(false);
        });
    }
  };

  // Load largest files
  const loadLargestFiles = async (drive: string) => {
    const seq = ++largestSeqRef.current;
    setLargestLoading(true);
    try {
      const data = await api.disks.getLargestFiles(drive, 50);
      if (seq !== largestSeqRef.current) return;
      setLargestFiles(data);
    } catch (err) {
      if (seq !== largestSeqRef.current) return;
      showToastRef.current(`Failed to scan largest files: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      if (seq === largestSeqRef.current) {
        setLargestLoading(false);
      }
    }
  };

  // Load file type breakdown
  const loadFileTypes = async (drive: string) => {
    const seq = ++fileTypesSeqRef.current;
    setFileTypesLoading(true);
    try {
      const data = await api.disks.getFileTypeBreakdown(drive);
      if (seq !== fileTypesSeqRef.current) return;
      setFileTypes(data);
    } catch (err) {
      if (seq !== fileTypesSeqRef.current) return;
      showToastRef.current(`Failed to scan file types: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      if (seq === fileTypesSeqRef.current) {
        setFileTypesLoading(false);
      }
    }
  };

  // Load disk health
  const loadDiskHealth = async (driveLetter: string) => {
    const seq = ++healthSeqRef.current;
    setHealthLoading(true);
    setHealthError(null);
    try {
      const data = await api.disks.getDiskHealth(driveLetter);
      if (seq !== healthSeqRef.current) return;
      setHealth(data);
    } catch (err) {
      if (seq !== healthSeqRef.current) return;
      setHealthError(err instanceof Error ? err.message : String(err));
      setHealth(null);
    } finally {
      if (seq === healthSeqRef.current) {
        setHealthLoading(false);
      }
    }
  };

  // Handle tab change — load data on-demand
  const handleTabChange = (tab: SubTab) => {
    setActiveTab(tab);
    if (tab === "largest" && largestFiles.length === 0 && !largestLoading) {
      loadLargestFiles(selectedDrive);
    } else if (tab === "filetypes" && fileTypes.length === 0 && !fileTypesLoading) {
      loadFileTypes(selectedDrive);
    } else if (tab === "health" && !health && !healthLoading) {
      loadDiskHealth(selectedDrive);
    }
  };

  // When drive changes, reset tab data
  const handleDriveChange = (drive: string) => {
    setSelectedDrive(drive);
    setLargestFiles([]);
    setFileTypes([]);
    setHealth(null);
    setHealthError(null);
    loadOverview(drive);
    setActiveTab("overview");
  };

  // Consume cross-page navigation intents (e.g. clicking a DiskCard on Dashboard or SymptomTroubleshooter)
  useEffect(() => {
    if (!intent || intent.nonce === lastIntentNonceRef.current) return;
    if (intent.targetPage && intent.targetPage !== "diskanalyzer") return;
    lastIntentNonceRef.current = intent.nonce;

    const validTabs: SubTab[] = ["overview", "largest", "filetypes", "health", "partitions", "maintenance", "volumes"];
    const nextTab = intent.tab && validTabs.includes(intent.tab as SubTab) ? (intent.tab as SubTab) : null;

    if (disks.length === 0) {
      if (intent.drive) pendingDriveRef.current = intent.drive;
      if (nextTab) pendingTabRef.current = nextTab;
      return;
    }

    const targetDrive =
      intent.drive && disks.some((d) => d.mount_point === intent.drive)
        ? intent.drive
        : selectedDrive;

    if (intent.drive && targetDrive !== selectedDrive) {
      setSelectedDrive(targetDrive);
      setLargestFiles([]);
      setFileTypes([]);
      setHealth(null);
      setHealthError(null);
      loadOverview(targetDrive);
      const tabToShow = nextTab || "overview";
      setActiveTab(tabToShow);
      if (tabToShow === "largest") loadLargestFiles(targetDrive);
      else if (tabToShow === "filetypes") loadFileTypes(targetDrive);
      else if (tabToShow === "health") loadDiskHealth(targetDrive);
    } else if (nextTab) {
      handleTabChange(nextTab);
    }
  }, [intent, disks, selectedDrive]);

  // Sorted largest files
  const sortedLargestFiles = useMemo(() => {
    const sorted = [...largestFiles];
    if (largestSortBy === "size") {
      sorted.sort((a, b) => b.size_bytes - a.size_bytes);
    } else {
      sorted.sort((a, b) => b.last_modified.localeCompare(a.last_modified));
    }
    return sorted;
  }, [largestFiles, largestSortBy]);

  // Total size for percentage calculation
  const totalBytes = useMemo(
    () => entries.reduce((s, e) => s + e.size_bytes, 0),
    [entries]
  );

  // Total file type size
  const totalFileTypeBytes = useMemo(
    () => fileTypes.reduce((s, e) => s + e.total_size_bytes, 0),
    [fileTypes]
  );

  // Find disk info for selected drive
  const currentDisk = disks.find((d) => d.mount_point === selectedDrive);

  const SUB_TABS: { id: SubTab; label: string; icon: React.ElementType }[] = [
    { id: "overview", label: "Overview", icon: Layers },
    { id: "largest", label: "Largest Files", icon: ArrowUpDown },
    { id: "filetypes", label: "File Types", icon: Archive },
    { id: "health", label: "Health", icon: Activity },
    { id: "partitions", label: "Partitions", icon: Database },
    { id: "maintenance", label: "Maintenance", icon: Wrench },
    { id: "volumes", label: "Volumes", icon: Settings2 },
  ];

  const openFolder = async (filePath: string) => {
    try {
      const folder = filePath.replace(/\\[^\\]+$/, "");
      await api.system.openPathInExplorer(folder);
    } catch (err) {
      showToastRef.current(`Failed to open folder: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  };

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Drive Selector + Sub-tabs */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-1.5">
          {disks.map((disk) => (
            <button
              key={disk.mount_point}
              onClick={() => handleDriveChange(disk.mount_point)}
              className={`flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12px] font-medium
                         border transition-all duration-200
                         ${selectedDrive === disk.mount_point
                           ? "bg-accent/10 text-accent border-accent/20"
                           : "bg-surface text-text-tertiary border-border hover:bg-surface-hover"
                         }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              {disk.mount_point.replace("\\", "")}
            </button>
          ))}
        </div>

        <div className="h-5 w-px bg-border" />

        {/* Sub-tab pills */}
        <div className="flex items-center gap-1">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => handleTabChange(tab.id)}
                className={`flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-medium
                           transition-all duration-200
                           ${activeTab === tab.id
                             ? "bg-accent/10 text-accent"
                             : "text-text-tertiary hover:text-text-secondary hover:bg-surface"
                           }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Disk info bar */}
      {currentDisk && (
        <div className="glass-panel p-3">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] text-text-secondary font-medium">{currentDisk.name}</span>
            <span className="text-[11px] text-text-tertiary">
              {formatBytes(currentDisk.used)} used of {formatBytes(currentDisk.total)}
              {" · "}
              {formatBytes(currentDisk.total - currentDisk.used)} free
              {" · "}
              {currentDisk.disk_type} ({currentDisk.file_system})
            </span>
          </div>
          <div className="h-2 bg-surface rounded-full overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${sizePercent(currentDisk.used, currentDisk.total)}%`,
                background: sizePercent(currentDisk.used, currentDisk.total) > 90
                  ? "#ff4757"
                  : sizePercent(currentDisk.used, currentDisk.total) > 70
                  ? "#ffa502"
                  : "#60CDFF",
              }}
            />
          </div>
        </div>
      )}

      {/* ═══ TAB CONTENT ═══ */}

      {activeTab === "overview" && (
        <OverviewTab
          entries={entries}
          totalBytes={totalBytes}
          loading={loading}
          scanning={scanning}
          breadcrumbs={breadcrumbs}
          navigateTo={navigateTo}
          drillDown={drillDown}
        />
      )}

      {activeTab === "largest" && (
        <LargestFilesTab
          files={sortedLargestFiles}
          loading={largestLoading}
          sortBy={largestSortBy}
          onSortChange={setLargestSortBy}
          onOpenFolder={openFolder}
        />
      )}

      {activeTab === "filetypes" && (
        <FileTypesTab
          fileTypes={fileTypes}
          totalBytes={totalFileTypeBytes}
          loading={fileTypesLoading}
          selectedDrive={selectedDrive}
        />
      )}

      {activeTab === "health" && (
        <HealthTab health={health} loading={healthLoading} error={healthError} />
      )}

      {activeTab === "partitions" && (
        <Suspense fallback={<ShimmerRows />}>
          <DiskPartitionsTab isAdmin={isAdmin} onAdminRequired={promptAdmin} />
        </Suspense>
      )}

      {activeTab === "maintenance" && (
        <Suspense fallback={<ShimmerRows />}>
          <DiskMaintenanceTab
            selectedDrive={selectedDrive}
            isAdmin={isAdmin}
            onAdminRequired={promptAdmin}
          />
        </Suspense>
      )}

      {activeTab === "volumes" && (
        <Suspense fallback={<ShimmerRows />}>
          <DiskVolumesTab
            selectedDrive={selectedDrive}
            isAdmin={isAdmin}
            onAdminRequired={promptAdmin}
          />
        </Suspense>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   OVERVIEW TAB — keeps all existing functionality
   ═══════════════════════════════════════════════════════ */
function OverviewTab({
  entries,
  totalBytes,
  loading,
  scanning,
  breadcrumbs,
  navigateTo,
  drillDown,
}: {
  entries: DiskSpaceEntry[];
  totalBytes: number;
  loading: boolean;
  scanning: boolean;
  breadcrumbs: { name: string; path: string }[];
  navigateTo: (i: number) => void;
  drillDown: (e: DiskSpaceEntry) => void;
}) {
  const { containerRef, virtualItems, paddingTop, paddingBottom } = useVirtualList({
    count: entries.length,
    estimateSize: 41,
    overscan: 10,
  });

  return (
    <>
      {/* Breadcrumbs */}
      <div className="flex items-center gap-2">
        <div className="flex items-center gap-1 text-[12px] overflow-hidden flex-1 min-w-0">
          {breadcrumbs.map((bc, i) => (
            <div key={i} className="flex items-center gap-1 shrink-0">
              {i > 0 && <ChevronRight className="w-3 h-3 text-text-tertiary/30" />}
              <button
                onClick={() => navigateTo(i)}
                className={`hover:text-accent transition-colors truncate max-w-[120px]
                  ${i === breadcrumbs.length - 1 ? "text-text-primary/80 font-medium" : "text-text-tertiary"}`}
              >
                {bc.name}
              </button>
            </div>
          ))}
        </div>
        {breadcrumbs.length > 1 && (
          <button
            onClick={() => navigateTo(breadcrumbs.length - 2)}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px]
                       bg-surface border border-border text-text-tertiary
                       hover:bg-surface-hover transition-all"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Back
          </button>
        )}
      </div>

      {/* Visual treemap bar */}
      {entries.length > 0 && totalBytes > 0 && !scanning && (
        <div className="glass-panel p-3">
          <div className="flex h-8 rounded-lg overflow-hidden gap-px">
            {entries.slice(0, 10).map((entry, i) => {
              const pct = sizePercent(entry.size_bytes, totalBytes);
              if (pct < 1) return null;
              return (
                <button
                  key={entry.path}
                  onClick={() => entry.is_directory && drillDown(entry)}
                  className="h-full transition-all duration-300 hover:opacity-80 relative group"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: getBarColor(i),
                    minWidth: pct > 2 ? undefined : "4px",
                  }}
                  title={`${entry.name}: ${formatBytes(entry.size_bytes)}`}
                >
                  {pct > 8 && (
                    <span className="absolute inset-0 flex items-center justify-center
                                     text-[10px] font-medium text-white/90 truncate px-1">
                      {entry.name}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* File/folder list */}
      <div className="glass-panel flex flex-col flex-1 overflow-hidden">
        <div className="grid grid-cols-[1fr_100px_80px] gap-2 px-4 py-2.5 text-[11px]
                        font-semibold text-text-tertiary uppercase tracking-wider border-b border-border">
          <span>Name</span>
          <span className="text-right">Size</span>
          <span className="text-right">% of Total</span>
        </div>

        {loading || scanning ? (
          <ShimmerRows />
        ) : entries.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[13px] text-text-tertiary">
            Empty directory
          </div>
        ) : (
          <div ref={containerRef} className="flex-1 overflow-y-auto">
            {paddingTop > 0 && <div style={{ height: paddingTop }} aria-hidden="true" />}
            {virtualItems.map(({ index: i }) => {
              const entry = entries[i];
              const pct = sizePercent(entry.size_bytes, totalBytes);
              return (
                <button
                  type="button"
                  key={entry.path}
                  onClick={() => entry.is_directory && drillDown(entry)}
                  className={`w-full grid grid-cols-[1fr_100px_80px] gap-2 px-4 py-2.5
                             text-left text-[12.5px] border-b border-border transition-all duration-150
                             ${entry.is_directory ? "hover:bg-surface-hover cursor-pointer" : "cursor-default"}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {entry.is_directory ? (
                      <Folder className="w-4 h-4 shrink-0" style={{ color: getBarColor(i) }} />
                    ) : (
                      <File className="w-4 h-4 text-text-tertiary shrink-0" />
                    )}
                    <span className="truncate text-text-primary/85 font-medium">{entry.name}</span>
                    {entry.is_directory && (
                      <ChevronRight className="w-3 h-3 text-text-tertiary/30 shrink-0" />
                    )}
                  </div>
                  <span className="text-text-secondary text-right font-mono text-[11px]">
                    {formatBytes(entry.size_bytes)}
                  </span>
                  <div className="flex items-center gap-2 justify-end">
                    <div className="w-12 h-1.5 bg-surface rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: getBarColor(i),
                        }}
                      />
                    </div>
                    <span className="text-[10px] text-text-tertiary tabular-nums w-8 text-right">
                      {pct.toFixed(0)}%
                    </span>
                  </div>
                </button>
              );
            })}
            {paddingBottom > 0 && <div style={{ height: paddingBottom }} aria-hidden="true" />}
          </div>
        )}
      </div>
    </>
  );
}

/* ═══════════════════════════════════════════════════════
   LARGEST FILES TAB
   ═══════════════════════════════════════════════════════ */
function LargestFilesTab({
  files,
  loading,
  sortBy,
  onSortChange,
  onOpenFolder,
}: {
  files: LargeFileEntry[];
  loading: boolean;
  sortBy: "size" | "modified";
  onSortChange: (s: "size" | "modified") => void;
  onOpenFolder: (path: string) => void;
}) {
  const { containerRef, virtualItems, paddingTop, paddingBottom } = useVirtualList({
    count: files.length,
    estimateSize: 45,
    overscan: 10,
  });

  return (
    <div className="glass-panel flex flex-col flex-1 overflow-hidden animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-border">
        <div className="grid grid-cols-[40px_1fr_1.5fr_90px_120px_40px] gap-2 flex-1 text-[11px]
                        font-semibold text-text-tertiary uppercase tracking-wider">
          <span>#</span>
          <span>Name</span>
          <span>Path</span>
          <span className="text-right">Size</span>
          <span className="text-right">Modified</span>
          <span></span>
        </div>
        {/* Sort toggle */}
        <div className="flex items-center gap-1 ml-3">
          <button
            onClick={() => onSortChange("size")}
            className={`h-7 px-2.5 rounded text-[10.5px] font-medium transition-all
                       ${sortBy === "size" ? "bg-accent/10 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
          >
            Size
          </button>
          <button
            onClick={() => onSortChange("modified")}
            className={`h-7 px-2.5 rounded text-[10.5px] font-medium transition-all
                       ${sortBy === "modified" ? "bg-accent/10 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
          >
            Date
          </button>
        </div>
      </div>

      {loading ? (
        <ShimmerRows rows={12} />
      ) : files.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-[13px] text-text-tertiary">
          No large files found
        </div>
      ) : (
        <div ref={containerRef} className="flex-1 overflow-y-auto">
          {paddingTop > 0 && <div style={{ height: paddingTop }} aria-hidden="true" />}
          {virtualItems.map(({ index: i }) => {
            const file = files[i];
            return (
              <div
                key={file.path}
                className="grid grid-cols-[40px_1fr_1.5fr_90px_120px_40px] gap-2 px-4 py-2
                           text-[12px] border-b border-border hover:bg-surface-hover transition-colors"
              >
                <span className="text-text-tertiary tabular-nums text-[11px] flex items-center">
                  {i + 1}
                </span>
                <div className="flex items-center gap-2 min-w-0">
                  <File className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                  <span className="truncate text-text-primary/85 font-medium" title={file.name}>
                    {file.name}
                  </span>
                </div>
                <span
                  className="text-text-tertiary text-[11px] truncate flex items-center"
                  title={file.path}
                >
                  {file.path}
                </span>
                <span className="text-text-secondary text-right font-mono text-[11px] flex items-center justify-end">
                  {formatBytes(file.size_bytes)}
                </span>
                <span className="text-text-tertiary text-right text-[11px] flex items-center justify-end">
                  {file.last_modified}
                </span>
                <button
                  type="button"
                  aria-label={`Open folder for ${file.name}`}
                  onClick={() => onOpenFolder(file.path)}
                  className="flex items-center justify-center w-7 h-7 rounded-md
                             hover:bg-accent/10 text-text-tertiary hover:text-accent transition-all"
                  title="Open folder"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
          {paddingBottom > 0 && <div style={{ height: paddingBottom }} aria-hidden="true" />}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   FILE TYPES TAB — with Full Drive toggle
   ═══════════════════════════════════════════════════════ */
const FULL_DRIVE_CATEGORY_CONFIG: Record<string, { icon: React.ElementType; color: string }> = {
  System: { icon: Shield, color: "#ff4757" },
  Apps: { icon: Archive, color: "#a29bfe" },
  Temporary: { icon: FileQuestion, color: "#ffa502" },
  Documents: { icon: FileText, color: "#60CDFF" },
  Media: { icon: Film, color: "#2ed573" },
  Other: { icon: Code, color: "#636e72" },
};

function FileTypesTab({
  fileTypes,
  totalBytes: _totalBytes,
  loading,
  selectedDrive,
}: {
  fileTypes: FileTypeCategoryBreakdown[];
  totalBytes: number;
  loading: boolean;
  selectedDrive: string;
}) {
  const [fullDriveMode, setFullDriveMode] = useState(false);
  const [fullBreakdown, setFullBreakdown] = useState<StorageBreakdownCategory[]>([]);
  const [fullLoading, setFullLoading] = useState(false);
  const prevDriveRef = useRef(selectedDrive);
  const fullBreakdownSeqRef = useRef(0);
  const { showToast } = useToast();

  const loadFullBreakdown = useCallback(async (driveToScan: string) => {
    const seq = ++fullBreakdownSeqRef.current;
    setFullLoading(true);
    try {
      const data = await api.disks.getFullStorageBreakdown(driveToScan);
      if (seq !== fullBreakdownSeqRef.current) return;
      setFullBreakdown(data);
    } catch (err) {
      if (seq !== fullBreakdownSeqRef.current) return;
      showToast(`Failed to scan full drive: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      if (seq === fullBreakdownSeqRef.current) {
        setFullLoading(false);
      }
    }
  }, [showToast]);

  useEffect(() => {
    if (prevDriveRef.current !== selectedDrive) {
      prevDriveRef.current = selectedDrive;
      fullBreakdownSeqRef.current++;
      setFullBreakdown([]);
      setFullLoading(false);
      if (fullDriveMode) {
        loadFullBreakdown(selectedDrive);
      }
    }
  }, [selectedDrive, fullDriveMode, loadFullBreakdown]);

  const handleSelectUserFiles = () => {
    if (fullDriveMode) {
      setFullDriveMode(false);
    }
  };

  const handleSelectFullDrive = () => {
    if (!fullDriveMode) {
      setFullDriveMode(true);
      if (fullBreakdown.length === 0 && !fullLoading) {
        loadFullBreakdown(selectedDrive);
      }
    }
  };

  const isLoading = fullDriveMode ? fullLoading : loading;
  const activeConfig = fullDriveMode ? FULL_DRIVE_CATEGORY_CONFIG : CATEGORY_CONFIG;
  const activeData = fullDriveMode
    ? fullBreakdown.map(fb => ({ category: fb.category, total_size_bytes: fb.size_bytes, file_count: fb.file_count }))
    : fileTypes;
  const activeTotalBytes = activeData.reduce((s, e) => s + e.total_size_bytes, 0);
  if (isLoading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={8} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 flex-1 overflow-y-auto animate-fade-in">
      {/* Mode toggle */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-pressed={!fullDriveMode}
          onClick={handleSelectUserFiles}
          className={`flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-medium
                     transition-all duration-200
                     ${!fullDriveMode ? "bg-accent/10 text-accent" : "text-text-tertiary hover:text-text-secondary hover:bg-surface"}`}
        >
          <ToggleLeft className="w-3.5 h-3.5" />
          User Files
        </button>
        <button
          type="button"
          aria-pressed={fullDriveMode}
          onClick={handleSelectFullDrive}
          className={`flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-medium
                     transition-all duration-200
                     ${fullDriveMode ? "bg-accent/10 text-accent" : "text-text-tertiary hover:text-text-secondary hover:bg-surface"}`}
        >
          <HardDrive className="w-3.5 h-3.5" />
          Full Drive
        </button>
        <span className="text-[10.5px] text-text-tertiary ml-2">
          {fullDriveMode ? "Scanning entire drive by category" : "Scanning Users folder by file type"}
        </span>
      </div>

      {activeData.length === 0 ? (
        <div className="glass-panel flex-1 flex items-center justify-center text-[13px] text-text-tertiary">
          No file type data available
        </div>
      ) : (
        <>
          {/* Stacked horizontal bar */}
          <div className="glass-panel p-4">
            <div className="flex h-10 rounded-lg overflow-hidden gap-px">
              {activeData.map((ft) => {
                const pct = sizePercent(ft.total_size_bytes, activeTotalBytes);
                if (pct < 0.5) return null;
                const config = activeConfig[ft.category] || activeConfig.Other || CATEGORY_CONFIG.Other;
                return (
                  <div
                    key={ft.category}
                    className="h-full relative group transition-all duration-300 hover:opacity-80"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: config.color,
                      minWidth: pct > 1 ? undefined : "4px",
                    }}
                    title={`${ft.category}: ${formatBytes(ft.total_size_bytes)} (${ft.file_count.toLocaleString()} files)`}
                  >
                    {pct > 6 && (
                      <span className="absolute inset-0 flex items-center justify-center
                                       text-[10px] font-semibold text-white/90 truncate px-1">
                        {ft.category}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Category cards */}
          <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {activeData.map((ft) => {
              const config = activeConfig[ft.category] || activeConfig.Other || CATEGORY_CONFIG.Other;
              const Icon = config.icon;
              const pct = sizePercent(ft.total_size_bytes, activeTotalBytes);
              return (
                <div
                  key={ft.category}
                  className="glass-panel p-4 flex flex-col gap-3 group hover:border-border transition-all"
                >
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-9 h-9 rounded-xl flex items-center justify-center"
                      style={{ backgroundColor: `${config.color}15` }}
                    >
                      <Icon className="w-[18px] h-[18px]" style={{ color: config.color }} />
                    </div>
                    <div>
                      <div className="text-[13px] font-semibold text-text-primary/90">{ft.category}</div>
                      <div className="text-[10.5px] text-text-tertiary">{pct.toFixed(1)}% of scanned</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[15px] font-bold text-text-primary/85 tabular-nums">
                        {formatBytes(ft.total_size_bytes)}
                      </div>
                      <div className="text-[10.5px] text-text-tertiary">
                        {ft.file_count.toLocaleString()} files
                      </div>
                    </div>
                    <div className="w-16 h-1.5 bg-surface rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{ width: `${pct}%`, backgroundColor: config.color }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   HEALTH TAB
   ═══════════════════════════════════════════════════════ */
function HealthTab({
  health,
  loading,
  error,
}: {
  health: DiskHealthInfo | null;
  loading: boolean;
  error: string | null;
}) {
  if (loading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={5} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-panel flex-1 flex flex-col items-center justify-center gap-3 animate-fade-in">
        <AlertTriangle className="w-8 h-8 text-yellow-400/70" />
        <span className="text-[13px] text-text-tertiary text-center max-w-md">
          SMART data unavailable. This may require administrator privileges or the disk may not
          support health reporting.
        </span>
      </div>
    );
  }

  if (!health) {
    return (
      <div className="glass-panel flex-1 flex items-center justify-center text-[13px] text-text-tertiary animate-fade-in">
        No health data loaded
      </div>
    );
  }

  const getTemperatureStatus = (temp: number | null) => {
    if (temp === null) return { color: "#636e72", label: "N/A", icon: AlertTriangle };
    if (temp <= 40) return { color: "#2ed573", label: "Good", icon: CheckCircle };
    if (temp <= 55) return { color: "#ffa502", label: "Warm", icon: AlertTriangle };
    return { color: "#ff4757", label: "Critical", icon: XCircle };
  };

  const getErrorStatus = (errors: number | null) => {
    if (errors === null) return { color: "#636e72", label: "N/A", icon: AlertTriangle };
    if (errors === 0) return { color: "#2ed573", label: "Good", icon: CheckCircle };
    if (errors < 10) return { color: "#ffa502", label: "Warning", icon: AlertTriangle };
    return { color: "#ff4757", label: "Critical", icon: XCircle };
  };

  const getWearStatus = (wear: number | null) => {
    if (wear === null) return { color: "#636e72", label: "N/A", icon: AlertTriangle };
    if (wear <= 10) return { color: "#2ed573", label: "Good", icon: CheckCircle };
    if (wear <= 50) return { color: "#ffa502", label: "Moderate", icon: AlertTriangle };
    return { color: "#ff4757", label: "Critical", icon: XCircle };
  };

  const healthCards = [
    {
      title: "Temperature",
      value: health.temperature !== null ? `${health.temperature}°C` : "N/A",
      status: getTemperatureStatus(health.temperature),
      icon: Thermometer,
    },
    {
      title: "Power On Hours",
      value: health.power_on_hours !== null ? `${health.power_on_hours.toLocaleString()} hrs` : "N/A",
      status: {
        color: "#60CDFF",
        label: health.power_on_hours !== null ? "Info" : "N/A",
        icon: Clock,
      },
      icon: Clock,
    },
    {
      title: "Read Errors",
      value: health.read_errors_total !== null ? health.read_errors_total.toLocaleString() : "N/A",
      status: getErrorStatus(health.read_errors_total),
      icon: AlertTriangle,
    },
    {
      title: "Write Errors",
      value: health.write_errors_total !== null ? health.write_errors_total.toLocaleString() : "N/A",
      status: getErrorStatus(health.write_errors_total),
      icon: AlertTriangle,
    },
    {
      title: "SSD Wear",
      value: health.wear !== null ? `${health.wear}%` : "N/A",
      status: getWearStatus(health.wear),
      icon: Shield,
    },
  ];

  return (
    <div className="flex flex-col gap-4 flex-1 overflow-y-auto animate-fade-in">
      {/* Disk model info */}
      <div className="glass-panel p-4 flex items-center gap-4">
        <div className="w-11 h-11 rounded-xl bg-accent/10 flex items-center justify-center">
          <HardDrive className="w-[22px] h-[22px] text-accent" />
        </div>
        <div>
          <div className="text-[14px] font-semibold text-text-primary/90">{health.model}</div>
          <div className="text-[11.5px] text-text-tertiary">
            {health.media_type} · Device {health.device_id} · Status:{" "}
            <span style={{ color: health.status === "Healthy" ? "#2ed573" : "#ff4757" }}>
              {health.status}
            </span>
          </div>
        </div>
      </div>

      {/* Health metric cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
        {healthCards.map((card) => {
          const StatusIcon = card.status.icon;
          const CardIcon = card.icon;
          return (
            <div
              key={card.title}
              className="glass-panel p-4 flex flex-col gap-3 group hover:border-border transition-all"
            >
              <div className="flex items-center justify-between">
                <div
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{ backgroundColor: `${card.status.color}15` }}
                >
                  <CardIcon className="w-[18px] h-[18px]" style={{ color: card.status.color }} />
                </div>
                <div className="flex items-center gap-1">
                  <StatusIcon className="w-3 h-3" style={{ color: card.status.color }} />
                  <span className="text-[10px] font-medium" style={{ color: card.status.color }}>
                    {card.status.label}
                  </span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-text-tertiary mb-0.5">{card.title}</div>
                <div className="text-[18px] font-bold text-text-primary/85 tabular-nums">
                  {card.value}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
