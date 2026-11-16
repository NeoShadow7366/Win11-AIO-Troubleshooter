import React, { useEffect, useState, useCallback, useMemo, useRef, useId, createContext, useContext, Suspense } from "react";
import { api } from "../api";
import { open } from "@tauri-apps/plugin-shell";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ShieldAlert, ShieldCheck, X, Info, ArrowUpCircle, Search, ArrowRight, ClipboardList } from "lucide-react";
import { useToast } from "./ToastProvider";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import { checkForUpdates, type UpdateInfo } from "../utils/updateChecker";
import TitleBar from "./TitleBar";
import Sidebar from "./Sidebar";
import Dashboard from "./Dashboard";
import ExportButton from "./ExportButton";
import CommandPalette from "./CommandPalette";
import PageErrorBoundary from "./PageErrorBoundary";
import { PlaybookProvider, PlaybookDrawer, usePlaybook } from "./PlaybookDrawer";
import {
  NavigationIntentContext,
  useNavigationIntentController,
  type NavigationIntentInput,
} from "../hooks/useNavigationIntent";
import type { AlertRule, FiredAlert } from "../types";

/* ─── Lazy-loaded Fluent Pivot Hub components (15-Hub IA) ─── */
const ProcessesHub = React.lazy(() => import("./hubs/ProcessesHub"));
const PerfHardwareHub = React.lazy(() => import("./hubs/PerfHardwareHub"));
const StartupTasksHub = React.lazy(() => import("./hubs/StartupTasksHub"));
const StabilityCenterHub = React.lazy(() => import("./hubs/StabilityCenterHub"));
const NetworkHub = React.lazy(() => import("./hubs/NetworkHub"));
const SecurityHub = React.lazy(() => import("./hubs/SecurityHub"));
const RepairUtilitiesHub = React.lazy(() => import("./hubs/RepairUtilitiesHub"));
const ServicesDriversHub = React.lazy(() => import("./hubs/ServicesDriversHub"));
const ProgramsUpdatesHub = React.lazy(() => import("./hubs/ProgramsUpdatesHub"));
const RegistryEnvHub = React.lazy(() => import("./hubs/RegistryEnvHub"));
const RecoverySnapshotsHub = React.lazy(() => import("./hubs/RecoverySnapshotsHub"));

/* ─── Lazy-loaded standalone & legacy direct-route page components ─── */
const ProcessManager = React.lazy(() => import("./ProcessManager"));
const ServicesManager = React.lazy(() => import("./ServicesManager"));
const EventViewer = React.lazy(() => import("./EventViewer"));
const AppInsights = React.lazy(() => import("./AppInsights"));
const ServiceInsights = React.lazy(() => import("./ServiceInsights"));
const QuickTools = React.lazy(() => import("./QuickTools"));
const BsodAnalyzer = React.lazy(() => import("./BsodAnalyzer"));
const HardwareHealth = React.lazy(() => import("./HardwareHealth"));
const StartupManager = React.lazy(() => import("./StartupManager"));
const NetworkDiagnostics = React.lazy(() => import("./NetworkDiagnostics"));
const SettingsPage = React.lazy(() => import("./SettingsPage"));
const RestorePoints = React.lazy(() => import("./RestorePoints"));
const DriverManager = React.lazy(() => import("./DriverManager"));
const TaskScheduler = React.lazy(() => import("./TaskScheduler"));
const InstalledPrograms = React.lazy(() => import("./InstalledPrograms"));
const DiskAnalyzer = React.lazy(() => import("./DiskAnalyzer"));
const FirewallViewer = React.lazy(() => import("./FirewallViewer"));
const WindowsUpdate = React.lazy(() => import("./WindowsUpdate"));
const UsersPage = React.lazy(() => import("./UsersPage"));
const AppHistory = React.lazy(() => import("./AppHistory"));
const EnvironmentVars = React.lazy(() => import("./EnvironmentVars"));
const HostsFileEditor = React.lazy(() => import("./HostsFileEditor"));
const PowerPlanManager = React.lazy(() => import("./PowerPlanManager"));
const PerformanceMonitor = React.lazy(() => import("./PerformanceMonitor"));
const RegistryBrowser = React.lazy(() => import("./RegistryBrowser"));
const ReliabilityHistory = React.lazy(() => import("./ReliabilityHistory"));
const OsTools = React.lazy(() => import("./OsTools"));
const SystemSnapshots = React.lazy(() => import("./SystemSnapshots"));
const SecurityDashboard = React.lazy(() => import("./SecurityDashboard"));
const SmartAlerts = React.lazy(() => import("./SmartAlerts"));
const CrashTimeline = React.lazy(() => import("./CrashTimeline"));

/* ─── Admin Context ─── */
interface AdminContextType {
  isAdmin: boolean;
  promptAdmin: () => void;
}

const AdminContext = createContext<AdminContextType>({
  isAdmin: false,
  promptAdmin: () => {},
});

export function useAdmin() {
  return useContext(AdminContext);
}

/* ─── Navigation Context ─── */
export type NavigateFn = (page: string, intent?: NavigationIntentInput) => void;
const NavigateContext = createContext<NavigateFn>(() => {});

export function useNavigate() {
  return useContext(NavigateContext);
}

/* ─── Page Visibility Context ─── */
const PageVisibilityContext = createContext<string>("dashboard");
export const PageActiveContext = createContext<boolean | null>(null);

export function useIsPageActive(): boolean {
  const slotActive = useContext(PageActiveContext);
  return slotActive ?? true;
}

export function usePageVisible(pageId: PageId): boolean {
  const slotActive = useContext(PageActiveContext);
  const activePage = useContext(PageVisibilityContext);
  if (slotActive !== null) return slotActive;
  return activePage === pageId;
}

/* ─── Theme Context ─── */
export type Theme = "dark" | "light";

interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

const THEME_STORAGE_KEY = "aio-theme";

const ThemeContext = createContext<ThemeContextType>({
  theme: "dark",
  toggleTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

function getInitialTheme(): Theme {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch {}
  return "dark";
}

const UAC_HANDOFF_KEY = "aio-uac-handoff";

function AdminPrompt({ activePage, onClose }: { activePage: string; onClose: () => void }) {
  const [relaunching, setRelaunching] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const gotItBtnRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useDialogFocusTrap(dialogRef, true, { onClose });

  useEffect(() => {
    if (!launched) return;
    gotItBtnRef.current?.focus();
    const timer = window.setTimeout(() => {
      try {
        getCurrentWindow().destroy().catch(() => {});
      } catch {
        // Ignore in non-Tauri browser/test environments
      }
      onClose();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [launched, onClose]);

  const handleRelaunch = async () => {
    setRelaunching(true);
    setError(null);
    try {
      try {
        localStorage.setItem(
          UAC_HANDOFF_KEY,
          JSON.stringify({ activePage, timestamp: Date.now() })
        );
      } catch {
        // Ignore localStorage errors
      }
      await api.system.relaunchAsAdmin();
      setLaunched(true);
    } catch (err: unknown) {
      try {
        localStorage.removeItem(UAC_HANDOFF_KEY);
      } catch {
        // Ignore localStorage errors
      }
      console.error("Relaunch error:", err);
      const msg = typeof err === "string" ? err : (err instanceof Error ? err.message : String(err)) || "Failed to relaunch";
      if (msg.includes("canceled") || msg.includes("cancelled")) {
        setError("UAC prompt was cancelled. You can try again.");
      } else {
        setError(msg);
      }
      setRelaunching(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="glass-panel-strong w-[420px] p-6 flex flex-col gap-4 animate-slide-up"
      >
        {launched ? (
          <>
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-success/15">
                <ShieldCheck className="w-5 h-5 text-success" />
              </div>
              <div>
                <h3 id={titleId} className="text-[14px] font-semibold text-text-primary">Admin Instance Launched</h3>
                <p className="text-[12px] text-text-secondary">Switching to the elevated window automatically</p>
              </div>
            </div>
            <p className="text-[13px] text-text-secondary leading-relaxed">
              The elevated Administrator instance is opening now, and this non-admin window will close automatically.
            </p>
            <div className="flex justify-end pt-1">
              <button
                ref={gotItBtnRef}
                type="button"
                onClick={onClose}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 text-on-accent hover:bg-accent transition-colors duration-200 flex items-center gap-2"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Close Now
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-warning/15">
                <ShieldAlert className="w-5 h-5 text-warning" />
              </div>
              <div>
                <h3 id={titleId} className="text-[14px] font-semibold text-text-primary">Administrator Required</h3>
                <p className="text-[12px] text-text-secondary">This action needs elevated privileges</p>
              </div>
            </div>
            <p className="text-[13px] text-text-secondary leading-relaxed">
              Some features require administrator privileges to function properly, including:
            </p>
            <ul className="text-[12.5px] text-text-secondary list-disc list-inside space-y-1 ml-1">
              <li>Quick Tools (SFC, DISM, Check Disk, etc.)</li>
              <li>Starting/stopping/restarting services</li>
              <li>Killing protected processes</li>
              <li>Accessing Security event logs</li>
            </ul>
            <p className="text-[13px] text-text-secondary leading-relaxed">
              Would you like to relaunch the application as Administrator?
            </p>
            {error && (
              <div role="alert" className="flex items-center gap-2 px-3 py-2 rounded-lg bg-danger/10 border border-danger/20">
                <span className="text-[12px] text-danger/80">{error}</span>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={onClose}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-surface-hover text-text-secondary hover:bg-surface transition-colors duration-200 border border-border">
                Not Now
              </button>
              <button type="button" onClick={handleRelaunch} disabled={relaunching}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 text-on-accent hover:bg-accent disabled:opacity-50 transition-colors duration-200 flex items-center gap-2">
                <ShieldCheck className="w-3.5 h-3.5" />
                {relaunching ? "Launching..." : "Relaunch as Admin"}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ─── Page Router ─── */

interface LayoutProps {
  activePage: string;
  onNavigate: (page: string) => void;
  canGoBack?: boolean;
  canGoForward?: boolean;
  previousPage?: string | null;
  onGoBack?: () => void;
  onGoForward?: () => void;
}

const PAGE_TITLES: Record<string, string> = {
  dashboard:       "Dashboard",
  processes:       "Processes & Apps",
  services:        "Services & Drivers",
  eventviewer:     "Event Viewer",
  appinsights:     "App Insights",
  serviceinsights: "Service Insights",
  quicktools:      "Repair & OS Tools",
  bsod:            "Stability & Crash Center",
  hardware:        "Hardware Health",
  startup:         "Startup & Tasks",
  network:         "Network & Hosts",
  settings:        "Settings",
  restorepoints:   "Restore Points",
  drivers:         "Driver Manager",
  taskscheduler:   "Task Scheduler",
  programs:        "Programs & Updates",
  diskanalyzer:    "Storage & Disks",
  firewall:        "Firewall Manager",
  windowsupdate:   "Windows Update",
  users:           "Users",
  apphistory:      "App History",
  envvars:         "Environment Variables",
  hostsfile:       "Hosts File Editor",
  powerplans:      "Power Plans",
  perfmon:         "Performance & Hardware",
  registry:        "Registry & Environment",
  reliability:     "Reliability History",
  ostools:         "OS Tools",
  snapshots:       "Recovery & Snapshots",
  security:        "Security & Firewall",
  smartalerts:     "Smart Alerts",
  crashtimeline:   "Crash Timeline",
};

const PAGE_DESCRIPTIONS: Record<string, string> = {
  dashboard:       "Overview of your system's health with guided symptom workflows ('What issue are you solving?') and live CPU, RAM, GPU, and disk telemetry. Click any sparkline to expand, click a Disk card to inspect storage on that drive, or inspect the 0–100 health score breakdown.",
  processes:       "Unified Processes & Apps hub combining live process control, grouped App Insights, and cumulative App History. Inspect PIDs, CPU Affinity, loaded DLLs, VirusTotal SHA-256 hashes, and network sockets; terminate process trees, suspend/resume, or star cross-page favorites.",
  services:        "Unified Services & Drivers hub combining Windows Service controls (Start, Stop, Restart, and Startup Type: Automatic, Manual, Disabled), WMI Service Insights with System event logs, and Driver Manager with signing and INF inspection.",
  eventviewer:     "Browse Windows event logs (System, Application, Security). Use preset date ranges (Today, 7 Days, 30 Days) or set a custom range. Filter by source name and severity level (Critical, Error, Warning). Click any row to expand its full message.",
  appinsights:     "Browse all running applications grouped by name. Click any app to open a detail panel showing its running processes, related event logs, executable path, and install directory. Use the search bar to filter. Star apps as favorites. Click 'View in Processes' to jump to the Process Manager.",
  serviceinsights: "Deep-dive into Windows services. Click any service to see its description, executable path, startup mode, dependencies, and related event logs in the side panel. Star services as favorites for quick access.",
  quicktools:      "Repair & OS Tools hub combining streaming CLI repairs (with exact command & duration previews, Stop/Cancel button, Quick Tune-Up ~60s, and Deep OS Repair 25–45m) alongside built-in Windows 11 management consoles (.msc/.exe).",
  bsod:            "Stability & Crash Center unifying automated root-cause Crash Investigation hypotheses, ±5m correlated Crash Timeline, Minidump & BSOD Analyzer (with 1-click Driver/Process deep-links), and Windows Reliability History.",
  hardware:        "Monitor hardware health: CPU temperatures, GPU stats (NVIDIA), memory modules, and disk S.M.A.R.T. data including wear level and power-on hours. Data auto-refreshes every 5 seconds. Some sensors require administrator privileges.",
  startup:         "Startup & Tasks hub managing auto-start Registry/Folder/Logon items (with Last BIOS Time and boot impact ratings) alongside the full Windows Task Scheduler.",
  network:         "Network & Hosts hub combining active TCP sockets, streaming Ping & Traceroute, DNS lookups, Wi-Fi signal telemetry, and the Windows Hosts File Editor.",
  settings:        "Configure application preferences including refresh intervals, theme, process auto-refresh, system tray behavior (minimize to tray on close), notification alert thresholds for CPU/RAM, and network defaults.",
  restorepoints:   "View and manage Windows System Restore points. See existing restore points with creation dates and types. Create new restore points or restore your system to a previous state. Requires administrator privileges.",
  drivers:         "View all installed device drivers. Filter by device class or status. See driver version, signing status, and identify problem devices. Click any driver for detailed information.",
  taskscheduler:   "Browse and manage all Windows scheduled tasks. Filter by state and trigger type. Enable/disable tasks, run them on demand, and view last run results. Requires administrator for modifications.",
  programs:        "Programs & Updates hub combining Installed Programs (search, filter, uninstall) with Windows Update history and pending KB checks.",
  diskanalyzer:    "Analyze and manage disk space, partitions, and volumes. Visual partition layout per physical disk like Disk Management. Drill into folders with treemap, find largest files, and view file type breakdown (full drive or Users only). Disk cleanup to reclaim temp files and Recycle Bin space. Optimize drives (defrag HDD / TRIM SSD) and run error checks. Mount and eject ISO/VHD images. View BitLocker encryption status, Storage Sense configuration, and disk quotas. Change drive letters and format volumes (admin required). Browse shadow copy snapshots.",
  firewall:        "Manage Windows Firewall rules. Create custom rules or use presets for gaming, development, and services. Toggle rules on/off, delete rules, and filter by direction, action, and state. Click a rule for full details. Add Rule opens a side panel with a form and categorized presets that pre-fill the form.",
  windowsupdate:   "View Windows Update history and check for pending updates. See installation status, KB articles, and support links. Filter by status.",
  users:           "View all logged-in user sessions with their CPU, memory, and process usage. See session status, logon times, and sign out users. Auto-refreshes every 5 seconds.",
  apphistory:      "View per-application resource usage aggregated from all running processes. Summary stat cards for total apps, cumulative CPU time, memory, and disk I/O. Sortable table with search filter and auto-refresh every 10 seconds.",
  envvars:         "Manage user and system environment variables. Edit values inline, add new variables, delete existing ones. Special PATH editor with drag-to-reorder and arrow buttons. Export variables as JSON backup. System variable changes require administrator privileges.",
  hostsfile:       "Edit the Windows hosts file to map hostnames to IP addresses. Toggle entries on/off, add new entries, Discard unsaved edits, Restore Default Windows loopback hosts, or import curated blocklists (StevenBlack, OISD). Saving requires administrator privileges.",
  powerplans:      "View and switch between Windows power plans. See active plan details, power settings (display timeout, sleep), and delete custom plans. Quick-switch between Balanced, High Performance, and Power Saver profiles.",
  perfmon:         "Performance & Hardware hub combining live time-series CPU, Memory, GPU, Network, and Disk I/O charts with CPU/GPU thermal sensors, RAM modules, S.M.A.R.T. health, and Windows Power Plans.",
  registry:        "Registry & Environment hub combining a read-only-by-default Registry Browser (with reversible Common Tweaks, automatic pre-edit local Backups, 1-click Restore, and .reg export) alongside User/System Environment Variables.",
  reliability:     "View Windows Reliability History with a daily stability index chart (1–10), event category icon rows (App Failures, Windows Failures, Misc Failures, Warnings, Info), and a filterable event timeline. Click any day on the chart to drill into that day's events. Toggle between daily and weekly aggregation views. Click any event row to open a structured detail panel with full message, source, and a 'Search Web for Fix' button. Export to CSV or JSON.",
  ostools:         "A searchable, categorized catalog of Windows 11's built-in diagnostic and reporting tools. Filter by category (System Info, Repair, Network, Security, Events, Administration) or search by name. Click any card to expand its detailed description. Click Launch to open the tool in its own native window — Windows handles UAC elevation automatically for tools that require it.",
  snapshots:       "Recovery & Snapshots hub combining Windows System Restore Points with point-in-time configuration Snapshots (diffing installed programs, services, startup items, drivers, and environment variables with 1-click deep-links).",
  security:        "Security & Firewall hub combining Defender status, Firewall profiles, BitLocker, UAC, and suspicious listening-port PID links alongside full Inbound/Outbound Windows Firewall rule management.",
  smartalerts:     "Proactive background monitoring with configurable thresholds. Set alerts for high CPU/RAM, low disk space, critical event log errors, and BSOD minidumps. Polls automatically on a configurable interval and fires in-app notifications when conditions are met. Alert history is persisted locally.",
  crashtimeline:   "Unified crash investigation timeline correlating BSOD minidumps, Kernel-Power unexpected shutdowns (ID 41), Windows Error Reporting app crashes, Reliability Monitor failures, driver events, and critical system log errors into a single chronological view. Events occurring within 5 minutes of a crash are highlighted as correlated. Filter by event type, search by keyword, or toggle 'near crashes only' to focus on the most relevant pre-crash activity.",
};

const PAGE_COMPONENTS = {
  dashboard: Dashboard,
  processes: ProcessesHub,
  services: ServicesDriversHub,
  eventviewer: EventViewer,
  appinsights: AppInsights,
  serviceinsights: ServiceInsights,
  quicktools: RepairUtilitiesHub,
  bsod: StabilityCenterHub,
  hardware: HardwareHealth,
  startup: StartupTasksHub,
  network: NetworkHub,
  settings: SettingsPage,
  restorepoints: RestorePoints,
  drivers: DriverManager,
  taskscheduler: TaskScheduler,
  programs: ProgramsUpdatesHub,
  diskanalyzer: DiskAnalyzer,
  firewall: FirewallViewer,
  windowsupdate: WindowsUpdate,
  users: UsersPage,
  apphistory: AppHistory,
  envvars: EnvironmentVars,
  hostsfile: HostsFileEditor,
  powerplans: PowerPlanManager,
  perfmon: PerfHardwareHub,
  registry: RegistryEnvHub,
  reliability: ReliabilityHistory,
  ostools:    OsTools,
  snapshots:  RecoverySnapshotsHub,
  security:   SecurityHub,
  smartalerts: SmartAlerts,
  crashtimeline: CrashTimeline,
  // Preserve reference to ProcessManager/ServicesManager/QuickTools/BsodAnalyzer/StartupManager/NetworkDiagnostics/InstalledPrograms/PerformanceMonitor/RegistryBrowser/SystemSnapshots/SecurityDashboard for legacy type safety
  _legacy_processes: ProcessManager,
  _legacy_services: ServicesManager,
  _legacy_quicktools: QuickTools,
  _legacy_bsod: BsodAnalyzer,
  _legacy_startup: StartupManager,
  _legacy_network: NetworkDiagnostics,
  _legacy_programs: InstalledPrograms,
  _legacy_perfmon: PerformanceMonitor,
  _legacy_registry: RegistryBrowser,
  _legacy_snapshots: SystemSnapshots,
  _legacy_security: SecurityDashboard,
} as const satisfies Record<string, React.ComponentType>;

export type PageId = keyof typeof PAGE_COMPONENTS;

/* ─── Page Loading Fallback ─── */
function PageFallback() {
  return (
    <div className="flex flex-col gap-4 p-2 animate-fade-in">
      <div className="h-8 w-48 shimmer" />
      <div className="grid grid-cols-3 gap-4">
        <div className="h-32 shimmer" />
        <div className="h-32 shimmer" />
        <div className="h-32 shimmer" />
      </div>
      <div className="h-64 shimmer" />
    </div>
  );
}

/**
 * Keep-alive page container with LRU eviction.
 * Keeps the N most recently visited pages mounted (hidden via display:none)
 * to preserve scroll position and running state. Evicts oldest pages beyond
 * the limit to prevent memory accumulation from 29+ mounted components.
 */
const MAX_ALIVE_PAGES = 6;

function KeepAlivePages({ activePage }: { activePage: string }) {
  // Ordered list of visited pages — most recent last
  const [pageOrder, setPageOrder] = useState<string[]>(["dashboard"]);

  useEffect(() => {
    setPageOrder((prev) => {
      // Move page to end (most recently visited)
      const without = prev.filter((p) => p !== activePage);
      const next = [...without, activePage];
      // Evict oldest pages beyond the limit
      return next.length > MAX_ALIVE_PAGES ? next.slice(next.length - MAX_ALIVE_PAGES) : next;
    });
  }, [activePage]);

  return (
    <>
      {pageOrder.map((pageId) => {
        const Component = PAGE_COMPONENTS[pageId as PageId] || Dashboard;
        const isActive = pageId === activePage;
        return (
          <div
            key={pageId}
            className={isActive ? "flex flex-col flex-1 min-h-0 animate-fade-in" : "hidden"}
          >
            <PageActiveContext.Provider value={isActive}>
              <PageErrorBoundary resetKey={`${pageId}:${activePage}`}>
                <Suspense fallback={<PageFallback />}>
                  <Component />
                </Suspense>
              </PageErrorBoundary>
            </PageActiveContext.Provider>
          </div>
        );
      })}
    </>
  );
}

/* ─── Keyboard shortcut page map ─── */
const SHORTCUT_PAGES = [
  "dashboard", "processes", "services", "hardware", "network",
  "quicktools", "startup", "eventviewer", "appinsights",
];

function PlaybookHeaderPill() {
  const { playbook, isOpen, toggleDrawer } = usePlaybook();
  if (!playbook) return null;
  const completedCount = playbook.steps.filter((s) => s.completed).length;
  const totalCount = playbook.steps.length;

  return (
    <button
      type="button"
      aria-pressed={isOpen}
      onClick={toggleDrawer}
      title={`Toggle Investigation Playbook: ${playbook.title}`}
      aria-label="Toggle Investigation Playbook"
      className={`flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[11.5px] font-medium border transition-all duration-150 shrink-0 ${
        isOpen
          ? "bg-accent text-on-accent border-accent"
          : "bg-accent/10 text-accent border-accent/25 hover:bg-accent/15"
      }`}
    >
      <ClipboardList className="w-3.5 h-3.5 shrink-0" />
      <span>Playbook</span>
      {totalCount > 0 && (
        <span
          className={`text-[10.5px] font-mono px-1 rounded-full ${
            isOpen ? "bg-black/20 text-on-accent" : "bg-accent/15 text-accent"
          }`}
        >
          {completedCount}/{totalCount}
        </span>
      )}
    </button>
  );
}

export default function Layout({
  activePage,
  onNavigate,
  canGoBack = false,
  canGoForward = false,
  previousPage,
  onGoBack,
  onGoForward,
}: LayoutProps) {
  const [isAdmin, setIsAdmin] = useState(false); // Default to non-admin until confirmed
  const [adminChecked, setAdminChecked] = useState(false);
  const [showAdminPrompt, setShowAdminPrompt] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [showPageInfo, setShowPageInfo] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const { showToast } = useToast();

  // Zoom state — persisted in localStorage
  const [zoomLevel, setZoomLevel] = useState(() => {
    try {
      const saved = localStorage.getItem('app-zoom-level');
      const parsed = saved ? parseFloat(saved) : 1.0;
      return Number.isFinite(parsed) ? Math.min(2.0, Math.max(0.6, parsed)) : 1.0;
    } catch {
      return 1.0;
    }
  });
  const [showZoomIndicator, setShowZoomIndicator] = useState(false);
  const zoomTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasMountedZoomRef = useRef(false);

  // Theme state
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch {}
      return next;
    });
  }, []);

  // Zoom wheel + keyboard listeners
  useEffect(() => {
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        setZoomLevel(prev => {
          const delta = e.deltaY > 0 ? -0.05 : 0.05;
          const next = Math.round(Math.min(2.0, Math.max(0.6, prev + delta)) * 100) / 100;
          localStorage.setItem('app-zoom-level', String(next));
          return next;
        });
      }
    };
    const handleZoomKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoomLevel(prev => {
          const next = Math.round(Math.min(2.0, prev + 0.05) * 100) / 100;
          localStorage.setItem('app-zoom-level', String(next));
          return next;
        });
      } else if (e.ctrlKey && e.key === '-') {
        e.preventDefault();
        setZoomLevel(prev => {
          const next = Math.round(Math.max(0.6, prev - 0.05) * 100) / 100;
          localStorage.setItem('app-zoom-level', String(next));
          return next;
        });
      } else if (e.ctrlKey && e.key === '0') {
        e.preventDefault();
        setZoomLevel(1.0);
        localStorage.setItem('app-zoom-level', '1');
      }
    };
    window.addEventListener('wheel', handleWheel, { passive: false });
    window.addEventListener('keydown', handleZoomKeyDown);
    return () => {
      window.removeEventListener('wheel', handleWheel);
      window.removeEventListener('keydown', handleZoomKeyDown);
    };
  }, []);

  // Apply native WebView2 zoom & show transient zoom indicator on user-initiated zoom changes
  useEffect(() => {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      import("@tauri-apps/api/webview")
        .then(({ getCurrentWebview }) => getCurrentWebview().setZoom(zoomLevel))
        .catch(() => {});
    }
    if (!hasMountedZoomRef.current) {
      hasMountedZoomRef.current = true;
      return;
    }
    setShowZoomIndicator(true);
    if (zoomTimerRef.current) clearTimeout(zoomTimerRef.current);
    zoomTimerRef.current = setTimeout(() => setShowZoomIndicator(false), 2000);
    return () => {
      if (zoomTimerRef.current) clearTimeout(zoomTimerRef.current);
    };
  }, [zoomLevel]);

  // Apply theme to document
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    api.system.isAdmin()
      .then((result) => {
        setIsAdmin(result);
        setAdminChecked(true);
      })
      .catch(() => {
        setIsAdmin(false);
        setAdminChecked(true);
      });
  }, []);

  // Auto-update check (runs once on mount; deps are stable module/context refs)
  useEffect(() => {
    checkForUpdates().then((info) => {
      if (info?.isNewer) {
        setUpdateInfo(info);
        showToast(`Update available: v${info.latestVersion}`, "info");
      }
    });
  }, [showToast]);

  // Background Smart Alerts monitoring
  const lastAlertNotificationRef = useRef<Map<string, number>>(new Map());
  const isAlertCheckingRef = useRef(false);
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;
  useEffect(() => {
    let timer: ReturnType<typeof setInterval>;
    let isCancelled = false;

    const runAlertCheck = async () => {
      // Skip background poll while SmartAlerts view is foreground-active
      if (isAlertCheckingRef.current || activePageRef.current === "smartalerts") return;
      isAlertCheckingRef.current = true;
      try {
        let rules: AlertRule[] = [];
        const stored = localStorage.getItem("smart_alert_rules");
        if (stored) {
          try {
            const parsed = JSON.parse(stored);
            if (Array.isArray(parsed)) rules = parsed;
          } catch {}
        }
        if (rules.length === 0) {
          rules = await api.maintenance.getDefaultAlertRules();
        }

        const result = await api.maintenance.checkAlerts(rules);
        if (isCancelled || !result?.fired?.length) return;

        const now = Date.now();
        const COOLDOWN_MS = 5 * 60 * 1000; // 5 minute notification cooldown per rule

        // Find fired alerts that haven't notified recently
        const newAlerts = result.fired.filter((a) => {
          const lastTime = lastAlertNotificationRef.current.get(a.rule_id) ?? 0;
          return now - lastTime > COOLDOWN_MS;
        });

        if (newAlerts.length > 0) {
          for (const a of newAlerts) {
            lastAlertNotificationRef.current.set(a.rule_id, now);
          }

          try {
            const prevHistory: FiredAlert[] = JSON.parse(localStorage.getItem("smart_alert_history") || "[]");
            const nextHistory = [...newAlerts, ...prevHistory].slice(0, 50);
            localStorage.setItem("smart_alert_history", JSON.stringify(nextHistory));
          } catch {}

          const critical = newAlerts.filter((a) => a.severity === "critical");
          const target = critical.length > 0 ? critical[0] : newAlerts[0];
          showToast(`[${target.category.toUpperCase()}] ${target.title}: ${target.message}`, target.severity === "critical" ? "error" : "warning");
        }
      } catch (err) {
        console.debug("Background alert check:", err);
      } finally {
        isAlertCheckingRef.current = false;
      }
    };

    const getIntervalMs = () => {
      const savedSec = Number(localStorage.getItem("smart_alert_interval_sec") || "60");
      return Math.max(15, Number.isFinite(savedSec) ? savedSec : 60) * 1000;
    };

    const scheduleTimer = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(runAlertCheck, getIntervalMs());
    };

    const initialTimeout = setTimeout(() => {
      runAlertCheck();
      scheduleTimer();
    }, 8_000);

    const handleConfigChanged = () => {
      scheduleTimer();
    };
    window.addEventListener("smart-alerts-config-changed", handleConfigChanged);

    return () => {
      isCancelled = true;
      clearTimeout(initialTimeout);
      if (timer) clearInterval(timer);
      window.removeEventListener("smart-alerts-config-changed", handleConfigChanged);
    };
  }, [showToast]);

  const promptAdmin = useCallback(() => {
    if (!isAdmin) {
      setShowAdminPrompt(true);
    }
  }, [isAdmin]);

  // Close info popover when navigating
  useEffect(() => {
    setShowPageInfo(false);
  }, [activePage]);

  const navIntentController = useNavigationIntentController(onNavigate);
  const handleNavigate = navIntentController.navigateWithIntent;

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ctrl+K or F1 → open command palette (works even in inputs)
      if ((e.ctrlKey && !e.shiftKey && !e.altKey && (e.key === "k" || e.key === "K")) || e.key === "F1") {
        e.preventDefault();
        setCommandPaletteOpen(prev => !prev);
        return;
      }

      // Ctrl+Shift+T or Ctrl+Shift+L → toggle theme (works everywhere)
      if (e.ctrlKey && e.shiftKey && !e.altKey && (e.key.toLowerCase() === "t" || e.key.toLowerCase() === "l")) {
        e.preventDefault();
        toggleTheme();
        return;
      }

      // Ignore other shortcuts if user is typing in an input
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      const isModalTrapActive =
        commandPaletteOpen ||
        showAdminPrompt ||
        Boolean(document.querySelector('[role="dialog"][aria-modal="true"]'));

      // Alt+ArrowLeft / Alt+ArrowRight → navigation history Back / Forward
      if (!isModalTrapActive && e.altKey && !e.ctrlKey && !e.shiftKey) {
        if (e.key === "ArrowLeft" && canGoBack && onGoBack) {
          e.preventDefault();
          onGoBack();
          return;
        }
        if (e.key === "ArrowRight" && canGoForward && onGoForward) {
          e.preventDefault();
          onGoForward();
          return;
        }
      }

      // Ctrl+, → Settings
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key === ",") {
        e.preventDefault();
        handleNavigate("settings");
        return;
      }

      // Ctrl+1 through Ctrl+9 → navigate to pages
      if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        const num = parseInt(e.key);
        if (num >= 1 && num <= 9 && SHORTCUT_PAGES[num - 1]) {
          e.preventDefault();
          handleNavigate(SHORTCUT_PAGES[num - 1]);
          return;
        }
        // Ctrl+/ → toggle page info
        if (e.key === "/") {
          e.preventDefault();
          setShowPageInfo((prev) => !prev);
          return;
        }
      }

      // Escape → close modals/panels/popovers
      if (e.key === "Escape") {
        if (commandPaletteOpen) { setCommandPaletteOpen(false); return; }
        if (showPageInfo) { setShowPageInfo(false); return; }
        if (showAdminPrompt) { setShowAdminPrompt(false); return; }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleNavigate,
    showPageInfo,
    showAdminPrompt,
    commandPaletteOpen,
    toggleTheme,
    canGoBack,
    canGoForward,
    onGoBack,
    onGoForward,
  ]);

  // Mouse Back (button 3) & Forward (button 4) navigation
  useEffect(() => {
    const handleMouseUp = (e: MouseEvent) => {
      if (e.button !== 3 && e.button !== 4) return;
      if (
        commandPaletteOpen ||
        showAdminPrompt ||
        document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        return;
      }
      if (e.button === 3 && canGoBack && onGoBack) {
        e.preventDefault();
        onGoBack();
      } else if (e.button === 4 && canGoForward && onGoForward) {
        e.preventDefault();
        onGoForward();
      }
    };
    window.addEventListener("mouseup", handleMouseUp);
    return () => window.removeEventListener("mouseup", handleMouseUp);
  }, [canGoBack, canGoForward, onGoBack, onGoForward, commandPaletteOpen, showAdminPrompt]);

  const adminValue = useMemo(() => ({ isAdmin, promptAdmin }), [isAdmin, promptAdmin]);
  const themeValue = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);

  return (
    <ThemeContext.Provider value={themeValue}>
    <PageVisibilityContext.Provider value={activePage}>
    <NavigationIntentContext.Provider value={navIntentController}>
    <NavigateContext.Provider value={handleNavigate}>
      <AdminContext.Provider value={adminValue}>
      <PlaybookProvider onNavigate={handleNavigate} isAdmin={isAdmin} promptAdmin={promptAdmin}>
      <div className="flex flex-col h-screen w-screen bg-bg-base overflow-hidden">
        {/* Title Bar */}
        <TitleBar />

        {/* Admin Banner */}
        {adminChecked && !isAdmin && !bannerDismissed && (
          <div className="flex items-center justify-between px-4 h-9 bg-warning/10 border-b border-warning/20 shrink-0 animate-fade-in">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-warning" />
              <span className="text-[12px] text-warning font-medium">
                Running without administrator privileges — some features may be limited.
              </span>
              <button
                onClick={() => setShowAdminPrompt(true)}
                className="text-[12px] text-accent font-semibold hover:underline ml-1"
              >
                Relaunch as Admin
              </button>
            </div>
            <button
              onClick={() => setBannerDismissed(true)}
              aria-label="Dismiss banner"
              className="flex items-center justify-center w-6 h-6 rounded text-warning hover:bg-warning/15 transition-all"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Area */}
        <div className="flex flex-1 min-h-0">
          {/* Sidebar */}
          <Sidebar activePage={activePage} onNavigate={handleNavigate} />

          {/* Content */}
          <main className="flex-1 flex flex-col min-w-0 min-h-0">
            {/* Page Header */}
            <header className="flex items-center justify-between px-6 h-12 shrink-0 border-b border-border">
              <div className="flex items-center gap-2 min-w-0">
                {canGoBack && previousPage && (
                  <div className="flex items-center gap-1 mr-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onGoBack?.()}
                      title={`Back to ${PAGE_TITLES[previousPage] || previousPage} (Alt+Left)`}
                      className="flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-medium
                                 bg-surface border border-border text-text-secondary
                                 hover:bg-surface-hover hover:text-text-primary hover:border-accent/35
                                 transition-all duration-150"
                    >
                      <span className="truncate max-w-[180px]">
                        ← Back to {PAGE_TITLES[previousPage] || previousPage}
                      </span>
                    </button>
                    {canGoForward && onGoForward && (
                      <button
                        type="button"
                        onClick={onGoForward}
                        title="Forward (Alt+Right)"
                        aria-label="Go forward"
                        className="flex items-center justify-center w-7 h-7 rounded-lg
                                   bg-surface border border-border text-text-secondary
                                   hover:bg-surface-hover hover:text-text-primary hover:border-accent/35
                                   transition-all duration-150"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}
                <h1 className="text-[16px] font-semibold text-text-primary tracking-[-0.01em] truncate">
                  {PAGE_TITLES[activePage] || "Dashboard"}
                </h1>
                {PAGE_DESCRIPTIONS[activePage] && (
                  <div className="relative">
                    <button
                      id="page-info-btn"
                      type="button"
                      aria-label="How to use this page"
                      aria-expanded={showPageInfo}
                      onClick={() => setShowPageInfo(!showPageInfo)}
                      className={`flex items-center justify-center w-6 h-6 rounded-full transition-all duration-200
                        ${showPageInfo
                          ? "bg-accent/15 text-accent"
                          : "text-text-tertiary hover:text-accent/70 hover:bg-surface-hover"}`}
                      title="How to use this page"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                    {showPageInfo && (
                      <div className="absolute left-0 top-full mt-2 w-[380px] z-50 animate-fade-in">
                        <div className="info-panel-opaque p-4 rounded-xl shadow-2xl">
                          <div className="flex items-start gap-3">
                            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-accent/10 shrink-0 mt-0.5">
                              <Info className="w-4 h-4 text-accent" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <h4 className="text-[12px] font-semibold text-text-primary mb-1.5">
                                How to use {PAGE_TITLES[activePage]}
                              </h4>
                              <p className="text-[12px] text-text-secondary leading-relaxed">
                                {PAGE_DESCRIPTIONS[activePage]}
                              </p>
                            </div>
                            <button
                              type="button"
                              aria-label="Close page help"
                              onClick={() => setShowPageInfo(false)}
                              className="flex items-center justify-center w-5 h-5 rounded text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                {/* Active Playbook Toggle Pill */}
                <PlaybookHeaderPill />

                {/* Windows 11 Command Palette Search Pill */}
                <button
                  type="button"
                  onClick={() => setCommandPaletteOpen(true)}
                  className="flex items-center justify-between gap-3 h-8 px-3 sm:min-w-[260px] rounded-full text-[12px]
                             bg-surface border border-border text-text-secondary shadow-inner
                             hover:bg-surface-hover hover:border-accent/35 hover:text-text-primary
                             transition-all duration-150"
                  title="Search tools, processes, or type > for actions (Ctrl+K)"
                  aria-label="Open command palette (Ctrl+K)"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Search className="w-3.5 h-3.5 text-accent/80 shrink-0" />
                    <span className="hidden sm:inline truncate">Search tools, processes, or &gt; actions...</span>
                  </span>
                  <kbd className="text-[10.5px] font-mono text-text-tertiary bg-bg-card px-1.5 py-0.5 rounded border border-border shrink-0">
                    Ctrl+K
                  </kbd>
                </button>

                {/* Update badge */}
                {updateInfo && (
                  <button
                    onClick={() => open(updateInfo.downloadUrl).catch(() => {})}
                    className="flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11px] font-medium
                               bg-accent/10 text-accent border border-accent/20
                               hover:bg-accent/15 transition-all duration-200 animate-fade-in"
                    title={`Update to v${updateInfo.latestVersion}`}
                  >
                    <ArrowUpCircle className="w-3.5 h-3.5" />
                    v{updateInfo.latestVersion} Available
                  </button>
                )}
                <ExportButton />
                {adminChecked && (
                  <div className="flex items-center gap-1.5">
                    {isAdmin ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-success" />
                        <span className="text-[11px] text-success font-medium">Admin</span>
                      </>
                    ) : (
                      <button
                        onClick={() => setShowAdminPrompt(true)}
                        className="flex items-center gap-1.5 text-warning hover:underline transition-colors"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span className="text-[11px] font-medium">Not Admin</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </header>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-6">
              <KeepAlivePages activePage={activePage} />
            </div>
          </main>

          {/* Investigation Playbook Right-Side Drawer */}
          <PlaybookDrawer />
        </div>

        {/* Admin Prompt Modal */}
        {showAdminPrompt && (
          <AdminPrompt
            activePage={activePage}
            onClose={() => setShowAdminPrompt(false)}
          />
        )}

        {/* Command Palette */}
        <CommandPalette
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          onNavigate={handleNavigate}
          activePage={activePage}
        />

        {/* Zoom level indicator */}
        {showZoomIndicator && (
          <div
            role="status"
            aria-live="polite"
            aria-label={`Zoom ${Math.round(zoomLevel * 100)}%`}
            className="fixed bottom-4 right-4 z-50 px-3 py-1.5 rounded-lg bg-surface border border-border text-text-secondary text-xs font-mono animate-fade-in"
            style={{ transition: 'opacity 0.3s ease' }}
          >
            {Math.round(zoomLevel * 100)}%
          </div>
        )}
      </div>
      </PlaybookProvider>
      </AdminContext.Provider>
    </NavigateContext.Provider>
    </NavigationIntentContext.Provider>
    </PageVisibilityContext.Provider>
    </ThemeContext.Provider>
  );
}
