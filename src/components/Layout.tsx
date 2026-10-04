import React, { useEffect, useState, useCallback, useMemo, useRef, createContext, useContext, Suspense } from "react";
import { api } from "../api";
import { open } from "@tauri-apps/plugin-shell";
import { ShieldAlert, ShieldCheck, X, Info, ArrowUpCircle } from "lucide-react";
import { useToast } from "./ToastProvider";
import { checkForUpdates, type UpdateInfo } from "../utils/updateChecker";
import TitleBar from "./TitleBar";
import Sidebar from "./Sidebar";
import Dashboard from "./Dashboard";
import ExportButton from "./ExportButton";
import CommandPalette from "./CommandPalette";
import type { AlertRule, FiredAlert } from "../types";

/* ─── Lazy-loaded page components ─── */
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
const NavigateContext = createContext<(page: string) => void>(() => {});

export function useNavigate() {
  return useContext(NavigateContext);
}

/* ─── Page Visibility Context ─── */
const PageVisibilityContext = createContext<string>("dashboard");

export function usePageVisible(pageId: string): boolean {
  const activePage = useContext(PageVisibilityContext);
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

function AdminPrompt({ onClose }: { onClose: () => void }) {
  const [relaunching, setRelaunching] = useState(false);
  const [launched, setLaunched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleRelaunch = async () => {
    setRelaunching(true);
    setError(null);
    try {
      await api.system.relaunchAsAdmin();
      setLaunched(true);
    } catch (err: unknown) {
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

  if (launched) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in">
        <div className="glass-panel-strong w-[420px] p-6 flex flex-col gap-4 animate-slide-up">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-full bg-success/15">
              <ShieldCheck className="w-5 h-5 text-success" />
            </div>
            <div>
              <h3 className="text-[14px] font-semibold text-text-primary">Admin Instance Launched</h3>
              <p className="text-[12px] text-text-secondary">A new window with admin privileges is opening</p>
            </div>
          </div>
          <p className="text-[13px] text-text-secondary leading-relaxed">
            Switch to the new admin window for full access to all features.
            You can keep this window open or close it from the taskbar.
          </p>
          <div className="flex justify-end pt-1">
            <button onClick={onClose}
              className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 text-black hover:bg-accent transition-colors duration-200 flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              Got It
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="glass-panel-strong w-[420px] p-6 flex flex-col gap-4 animate-slide-up">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-10 h-10 rounded-full bg-warning/15">
            <ShieldAlert className="w-5 h-5 text-warning" />
          </div>
          <div>
            <h3 className="text-[14px] font-semibold text-text-primary">Administrator Required</h3>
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
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-danger/10 border border-danger/20">
            <span className="text-[12px] text-danger/80">{error}</span>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-surface-hover text-text-secondary hover:bg-surface transition-colors duration-200 border border-border">
            Not Now
          </button>
          <button onClick={handleRelaunch} disabled={relaunching}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 text-black hover:bg-accent disabled:opacity-50 transition-colors duration-200 flex items-center gap-2">
            <ShieldCheck className="w-3.5 h-3.5" />
            {relaunching ? "Launching..." : "Relaunch as Admin"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Page Router ─── */

interface LayoutProps {
  activePage: string;
  onNavigate: (page: string) => void;
}

const PAGE_TITLES: Record<string, string> = {
  dashboard:       "Dashboard",
  processes:       "Process Manager",
  services:        "Services",
  eventviewer:     "Event Viewer",
  appinsights:     "App Insights",
  serviceinsights: "Service Insights",
  quicktools:      "Quick Tools",
  bsod:            "BSOD Analyzer",
  hardware:        "Hardware Health",
  startup:         "Startup Manager",
  network:         "Network Diagnostics",
  settings:        "Settings",
  restorepoints:   "Restore Points",
  drivers:         "Driver Manager",
  taskscheduler:   "Task Scheduler",
  programs:        "Installed Programs",
  diskanalyzer:    "Disk Analyzer",
  firewall:        "Firewall Manager",
  windowsupdate:   "Windows Update",
  users:           "Users",
  apphistory:      "App History",
  envvars:         "Environment Variables",
  hostsfile:       "Hosts File Editor",
  powerplans:      "Power Plans",
  perfmon:         "Performance Monitor",
  registry:        "Registry Browser",
  reliability:     "Reliability History",
  ostools:         "OS Tools",
  snapshots:       "System Snapshots",
  security:        "Security Dashboard",
  smartalerts:     "Smart Alerts",
  crashtimeline:   "Crash Timeline",
};

const PAGE_DESCRIPTIONS: Record<string, string> = {
  dashboard:       "Overview of your system's health. Monitor real-time CPU, RAM, GPU, and disk usage with live sparkline graphs (click any to expand). GPU gauge and CPU clock speed display. Memory composition bar showing used, cached, paged pool, and available memory. Extended 120-point history. The health score aggregates key metrics into a 0–100 rating with per-category breakdowns.",
  processes:       "View all running processes with CPU, memory, and disk I/O. Click any process to open a detail panel with PID, path, threads, start time, CPU Affinity editor, loaded DLLs inspector, VirusTotal hash scanner, and network connections viewer. End process trees, suspend/resume processes, and set efficiency mode. Toggle tree view, group by app name, or customize visible columns. Export to CSV. Star processes as favorites.",
  services:        "Manage Windows services. Start, stop, or restart services. Change startup type between Automatic, Manual, and Disabled. Click a service row to see its details in a side panel. Some actions require administrator privileges.",
  eventviewer:     "Browse Windows event logs (System, Application, Security). Use preset date ranges (Today, 7 Days, 30 Days) or set a custom range. Filter by source name and severity level (Critical, Error, Warning). Click any row to expand its full message.",
  appinsights:     "Browse all running applications grouped by name. Click any app to open a detail panel showing its running processes, related event logs, executable path, and install directory. Use the search bar to filter. Star apps as favorites. Click 'View in Processes' to jump to the Process Manager.",
  serviceinsights: "Deep-dive into Windows services. Click any service to see its description, executable path, startup mode, dependencies, and related event logs in the side panel. Star services as favorites for quick access.",
  quicktools:      "Run system maintenance and diagnostic tools. Select a tool from the categorized list (Repair, Network, Performance, Security, Diagnostics), read its description, then click Run. Output streams in real-time to the terminal below. Use PC Health Check to run a full automated routine.",
  bsod:            "Analyze Blue Screen of Death (BSOD) crash dumps. Click a minidump file to see its analysis: bug check code, faulting module, and parameters. Click BSOD history entries to open a detail panel with error info and a 'Search Web for Fix' button for troubleshooting. Requires admin to access crash data.",
  hardware:        "Monitor hardware health: CPU temperatures, GPU stats (NVIDIA), memory modules, and disk S.M.A.R.T. data including wear level and power-on hours. Data auto-refreshes every 5 seconds. Some sensors require administrator privileges.",
  startup:         "Manage programs that start automatically with Windows. Toggle items on/off from Registry, Startup Folder, and Scheduled Tasks. View color-coded startup impact ratings (High, Medium, Low). Last BIOS time displayed in the header. Use 'What is this?' to look up unknown entries. HKLM and scheduled task changes require admin.",
  network:         "Network diagnostic tools: view active TCP connections with process names, run ping and traceroute tests, perform DNS lookups, and check WiFi signal info. Use the tabs to switch between tools.",
  settings:        "Configure application preferences including refresh intervals, theme, process auto-refresh, system tray behavior (minimize to tray on close), notification alert thresholds for CPU/RAM, and network defaults.",
  restorepoints:   "View and manage Windows System Restore points. See existing restore points with creation dates and types. Create new restore points or restore your system to a previous state. Requires administrator privileges.",
  drivers:         "View all installed device drivers. Filter by device class or status. See driver version, signing status, and identify problem devices. Click any driver for detailed information.",
  taskscheduler:   "Browse and manage all Windows scheduled tasks. Filter by state and trigger type. Enable/disable tasks, run them on demand, and view last run results. Requires administrator for modifications.",
  programs:        "View all installed programs with version, publisher, and size. Search and filter the list. Uninstall programs with confirmation. Toggle system component visibility.",
  diskanalyzer:    "Analyze and manage disk space, partitions, and volumes. Visual partition layout per physical disk like Disk Management. Drill into folders with treemap, find largest files, and view file type breakdown (full drive or Users only). Disk cleanup to reclaim temp files and Recycle Bin space. Optimize drives (defrag HDD / TRIM SSD) and run error checks. Mount and eject ISO/VHD images. View BitLocker encryption status, Storage Sense configuration, and disk quotas. Change drive letters and format volumes (admin required). Browse shadow copy snapshots.",
  firewall:        "Manage Windows Firewall rules. Create custom rules or use presets for gaming, development, and services. Toggle rules on/off, delete rules, and filter by direction, action, and state. Click a rule for full details. Add Rule opens a side panel with a form and categorized presets that pre-fill the form.",
  windowsupdate:   "View Windows Update history and check for pending updates. See installation status, KB articles, and support links. Filter by status.",
  users:           "View all logged-in user sessions with their CPU, memory, and process usage. See session status, logon times, and sign out users. Auto-refreshes every 5 seconds.",
  apphistory:      "View per-application resource usage aggregated from all running processes. Summary stat cards for total apps, CPU, memory, and disk I/O. Sortable table with search filter and auto-refresh every 10 seconds.",
  envvars:         "Manage user and system environment variables. Edit values inline, add new variables, delete existing ones. Special PATH editor with drag-to-reorder and arrow buttons. Export variables as JSON backup. System variable changes require administrator privileges.",
  hostsfile:       "Edit the Windows hosts file to map hostnames to IP addresses. Toggle entries on/off, add new entries, import popular ad-blocking and malware blocklists (StevenBlack, OISD). Preview imports before merging. Saving requires administrator privileges.",
  powerplans:      "View and switch between Windows power plans. See active plan details, power settings (display timeout, sleep), and delete custom plans. Quick-switch between Balanced, High Performance, and Power Saver profiles.",
  perfmon:         "Full-page performance monitoring with live-updating charts for CPU, Memory, GPU, Network (up/down), and Disk I/O (read/write). Configurable time windows (1m to 1h). Per-core CPU breakdown. Export performance data to CSV.",
  registry:        "Browse Windows Registry keys and values in a tree view. Navigate HKCU and HKLM hives. Search for keys and values. Read-only by default with opt-in edit mode for advanced users. Common registry tweaks available as presets. HKLM writes require administrator.",
  reliability:     "View Windows Reliability History with a daily stability index chart (1–10), event category icon rows (App Failures, Windows Failures, Misc Failures, Warnings, Info), and a filterable event timeline. Click any day on the chart to drill into that day's events. Toggle between daily and weekly aggregation views. Click any event row to open a structured detail panel with full message, source, and a 'Search Web for Fix' button. Export to CSV or JSON.",
  ostools:         "A searchable, categorized catalog of Windows 11's built-in diagnostic and reporting tools. Filter by category (System Info, Repair, Network, Security, Events, Administration) or search by name. Click any card to expand its detailed description. Click Launch to open the tool in its own native window — Windows handles UAC elevation automatically for tools that require it.",
  snapshots:       "Take point-in-time snapshots of your system's software configuration (installed programs, services, startup items, drivers, environment variables). Compare any two snapshots to see exactly what changed — installations, service modifications, driver updates, and more. Essential for tracking changes before and after updates or troubleshooting.",
  security:        "One-page security health check: Windows Defender status, firewall profiles, BitLocker encryption, UAC level, open/suspicious listening ports, and pending security updates. Computes an overall security score with a prioritized issue list.",
  smartalerts:     "Proactive background monitoring with configurable thresholds. Set alerts for high CPU/RAM, low disk space, critical event log errors, and BSOD minidumps. Polls automatically on a configurable interval and fires in-app notifications when conditions are met. Alert history is persisted locally.",
  crashtimeline:   "Unified crash investigation timeline correlating BSOD minidumps, Kernel-Power unexpected shutdowns (ID 41), Windows Error Reporting app crashes, Reliability Monitor failures, driver events, and critical system log errors into a single chronological view. Events occurring within 5 minutes of a crash are highlighted as correlated. Filter by event type, search by keyword, or toggle 'near crashes only' to focus on the most relevant pre-crash activity.",
};

const PAGE_COMPONENTS: Record<string, React.ComponentType> = {
  dashboard: Dashboard,
  processes: ProcessManager,
  services: ServicesManager,
  eventviewer: EventViewer,
  appinsights: AppInsights,
  serviceinsights: ServiceInsights,
  quicktools: QuickTools,
  bsod: BsodAnalyzer,
  hardware: HardwareHealth,
  startup: StartupManager,
  network: NetworkDiagnostics,
  settings: SettingsPage,
  restorepoints: RestorePoints,
  drivers: DriverManager,
  taskscheduler: TaskScheduler,
  programs: InstalledPrograms,
  diskanalyzer: DiskAnalyzer,
  firewall: FirewallViewer,
  windowsupdate: WindowsUpdate,
  users: UsersPage,
  apphistory: AppHistory,
  envvars: EnvironmentVars,
  hostsfile: HostsFileEditor,
  powerplans: PowerPlanManager,
  perfmon: PerformanceMonitor,
  registry: RegistryBrowser,
  reliability: ReliabilityHistory,
  ostools:    OsTools,
  snapshots:  SystemSnapshots,
  security:   SecurityDashboard,
  smartalerts: SmartAlerts,
  crashtimeline: CrashTimeline,
};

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
        const Component = PAGE_COMPONENTS[pageId] || Dashboard;
        const isActive = pageId === activePage;
        return (
          <div
            key={pageId}
            className={isActive ? "flex flex-col flex-1 min-h-0 animate-fade-in" : "hidden"}
          >
            <Suspense fallback={<PageFallback />}>
              <Component />
            </Suspense>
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

export default function Layout({ activePage, onNavigate }: LayoutProps) {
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
    const saved = localStorage.getItem('app-zoom-level');
    return saved ? parseFloat(saved) : 1.0;
  });
  const [showZoomIndicator, setShowZoomIndicator] = useState(false);
  const zoomTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
          const next = Math.round(Math.min(1.6, Math.max(0.6, prev + delta)) * 100) / 100;
          localStorage.setItem('app-zoom-level', String(next));
          return next;
        });
      }
    };
    const handleZoomKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoomLevel(prev => {
          const next = Math.round(Math.min(1.6, prev + 0.05) * 100) / 100;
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

  // Show transient zoom indicator when zoom changes
  useEffect(() => {
    setShowZoomIndicator(true);
    if (zoomTimerRef.current) clearTimeout(zoomTimerRef.current);
    zoomTimerRef.current = setTimeout(() => setShowZoomIndicator(false), 2000);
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
  useEffect(() => {
    let timer: ReturnType<typeof setInterval>;
    let isCancelled = false;

    const runAlertCheck = async () => {
      if (isAlertCheckingRef.current) return;
      isAlertCheckingRef.current = true;
      try {
        let rules: AlertRule[] = [];
        const stored = localStorage.getItem("smart_alert_rules");
        if (stored) {
          try {
            rules = JSON.parse(stored);
          } catch {}
        }
        if (!rules || rules.length === 0) {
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

    const initialTimeout = setTimeout(() => {
      runAlertCheck();
      timer = setInterval(runAlertCheck, 90_000);
    }, 8_000);

    return () => {
      isCancelled = true;
      clearTimeout(initialTimeout);
      if (timer) clearInterval(timer);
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

      // Ctrl+, → Settings
      if (e.ctrlKey && !e.shiftKey && !e.altKey && e.key === ",") {
        e.preventDefault();
        onNavigate("settings");
        return;
      }

      // Ctrl+1 through Ctrl+9 → navigate to pages
      if (e.ctrlKey && !e.shiftKey && !e.altKey) {
        const num = parseInt(e.key);
        if (num >= 1 && num <= 9 && SHORTCUT_PAGES[num - 1]) {
          e.preventDefault();
          onNavigate(SHORTCUT_PAGES[num - 1]);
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
  }, [onNavigate, showPageInfo, showAdminPrompt, commandPaletteOpen, toggleTheme]);

  const adminValue = useMemo(() => ({ isAdmin, promptAdmin }), [isAdmin, promptAdmin]);
  const themeValue = useMemo(() => ({ theme, toggleTheme }), [theme, toggleTheme]);

  return (
    <ThemeContext.Provider value={themeValue}>
    <PageVisibilityContext.Provider value={activePage}>
    <NavigateContext.Provider value={onNavigate}>
      <AdminContext.Provider value={adminValue}>
      <div className="flex flex-col h-screen w-screen bg-bg-base overflow-hidden" style={{ zoom: zoomLevel }}>
        {/* Title Bar */}
        <TitleBar />

        {/* Admin Banner */}
        {adminChecked && !isAdmin && !bannerDismissed && (
          <div className="flex items-center justify-between px-4 h-9 bg-warning/10 border-b border-warning/20 shrink-0 animate-fade-in">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-3.5 h-3.5 text-warning" />
              <span className="text-[12px] text-warning/90 font-medium">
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
              className="flex items-center justify-center w-6 h-6 rounded text-warning/50 hover:text-warning hover:bg-warning/10 transition-all"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Area */}
        <div className="flex flex-1 min-h-0">
          {/* Sidebar */}
          <Sidebar activePage={activePage} onNavigate={onNavigate} />

          {/* Content */}
          <main className="flex-1 flex flex-col min-w-0 min-h-0">
            {/* Page Header */}
            <header className="flex items-center justify-between px-6 h-12 shrink-0 border-b border-border">
              <div className="flex items-center gap-2">
                <h1 className="text-[16px] font-semibold text-text-primary tracking-[-0.01em]">
                  {PAGE_TITLES[activePage] || "Dashboard"}
                </h1>
                {PAGE_DESCRIPTIONS[activePage] && (
                  <div className="relative">
                    <button
                      id="page-info-btn"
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
              <div className="flex items-center gap-2">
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
                {activePage === "dashboard" && <ExportButton />}
                {adminChecked && (
                  <div className="flex items-center gap-1.5">
                    {isAdmin ? (
                      <>
                        <ShieldCheck className="w-3.5 h-3.5 text-success/60" />
                        <span className="text-[11px] text-success/50 font-medium">Admin</span>
                      </>
                    ) : (
                      <button
                        onClick={() => setShowAdminPrompt(true)}
                        className="flex items-center gap-1.5 text-warning/50 hover:text-warning transition-colors"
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
        </div>

        {/* Admin Prompt Modal */}
        {showAdminPrompt && (
          <AdminPrompt
            onClose={() => setShowAdminPrompt(false)}
          />
        )}

        {/* Command Palette */}
        <CommandPalette
          open={commandPaletteOpen}
          onClose={() => setCommandPaletteOpen(false)}
          onNavigate={onNavigate}
          activePage={activePage}
        />

        {/* Zoom level indicator */}
        {showZoomIndicator && (
          <div
            className="fixed bottom-4 right-4 z-50 px-3 py-1.5 rounded-lg bg-surface border border-border text-text-secondary text-xs font-mono animate-fade-in"
            style={{ transition: 'opacity 0.3s ease' }}
          >
            {Math.round(zoomLevel * 100)}%
          </div>
        )}
      </div>
      </AdminContext.Provider>
    </NavigateContext.Provider>
    </PageVisibilityContext.Provider>
    </ThemeContext.Provider>
  );
}
