import { useState, useEffect, useMemo, useRef } from "react";
import {
  LayoutDashboard,
  Cpu,
  Settings,
  FileText,
  Search,
  Wrench,
  Skull,
  HelpCircle,
  Power,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  Package,
  PieChart,
  ShieldCheck,
  Activity,
  BookKey,
  Camera,
  Bell,
  Pin,
  PinOff,
  ChevronDown,
  ChevronRight,
  X,
  Sparkles,
  Loader2,
} from "lucide-react";
import type { ReactNode } from "react";
import FeatureGuide from "./FeatureGuide";
import { useTheme } from "./Layout";
import { useAiDiagnostics } from "../contexts/AiDiagnosticsContext";
import { HUB_ROUTE_ALIASES, type NavigationIntentInput } from "../hooks/useNavigationIntent";
import { APP_FALLBACK_VERSION } from "../config/version";

interface SidebarProps {
  activePage: string;
  onNavigate: (page: string, intent?: NavigationIntentInput) => void;
}

interface SubToolEntry {
  routeId: string;
  label: string;
  keywords: string[];
}

interface NavEntry {
  id: string;
  label: string;
  icon: ReactNode;
  keywords?: string[];
  subTools?: SubToolEntry[];
}

interface NavSection {
  title: string;
  items: NavEntry[];
}

/**
 * Consolidated 15-Hub Windows 11 Fluent Information Architecture.
 * Every secondary tool remains 1-click accessible via Pivot tabs AND searchable directly from the Sidebar filter.
 */
const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      {
        id: "dashboard",
        label: "Dashboard",
        icon: <LayoutDashboard className="w-[18px] h-[18px]" />,
        keywords: ["home", "health score", "troubleshoot", "cpu", "ram", "gpu"],
      },
      {
        id: "smartalerts",
        label: "Smart Alerts",
        icon: <Bell className="w-[18px] h-[18px]" />,
        keywords: ["notifications", "thresholds", "rules", "monitoring"],
      },
    ],
  },
  {
    title: "Performance & Apps",
    items: [
      {
        id: "processes",
        label: "Processes & Apps",
        icon: <Cpu className="w-[18px] h-[18px]" />,
        keywords: ["task manager", "kill", "affinity", "dlls"],
        subTools: [
          { routeId: "appinsights", label: "App Insights", keywords: ["app insights", "grouped apps", "exe"] },
          { routeId: "apphistory", label: "Resource History", keywords: ["app history", "resource history", "usage"] },
          { routeId: "users", label: "User Sessions", keywords: ["users", "accounts", "logged in", "sign out"] },
        ],
      },
      {
        id: "perfmon",
        label: "Performance & Hardware",
        icon: <Activity className="w-[18px] h-[18px]" />,
        keywords: ["charts", "graphs", "metrics", "live monitor"],
        subTools: [
          { routeId: "hardware", label: "Hardware & Sensors", keywords: ["hardware health", "temperatures", "smart", "gpu", "sensors"] },
          { routeId: "powerplans", label: "Power Plans", keywords: ["power plans", "battery", "balanced", "high performance", "energy"] },
        ],
      },
      {
        id: "startup",
        label: "Startup & Tasks",
        icon: <Power className="w-[18px] h-[18px]" />,
        keywords: ["startup manager", "boot", "autorun", "bios time"],
        subTools: [
          { routeId: "taskscheduler", label: "Scheduled Tasks", keywords: ["task scheduler", "cron", "triggers", "schtasks"] },
        ],
      },
      {
        id: "diskanalyzer",
        label: "Storage & Disks",
        icon: <PieChart className="w-[18px] h-[18px]" />,
        keywords: ["disk analyzer", "largest files", "partitions", "volumes", "bitlocker", "treemap"],
      },
    ],
  },
  {
    title: "Diagnostics & Logs",
    items: [
      {
        id: "aidiagnostics",
        label: "AI Diagnostics",
        icon: <Sparkles className="w-[18px] h-[18px]" />,
        keywords: ["ai", "diagnostics", "ollama", "llm", "smart scan", "assistant"],
      },
      {
        id: "bsod",
        label: "Stability & Crash Center",
        icon: <Skull className="w-[18px] h-[18px]" />,
        keywords: ["bsod analyzer", "blue screen", "minidump", "crash investigation", "root cause"],
        subTools: [
          { routeId: "crashtimeline", label: "Crash Timeline", keywords: ["crash timeline", "kernel-power 41", "correlated"] },
          { routeId: "reliability", label: "Reliability Monitor", keywords: ["reliability history", "stability index"] },
        ],
      },
      {
        id: "eventviewer",
        label: "Event Viewer",
        icon: <FileText className="w-[18px] h-[18px]" />,
        keywords: ["event logs", "xpath", "evtx", "errors", "warnings", "system log"],
      },
      {
        id: "network",
        label: "Network & Hosts",
        icon: <Network className="w-[18px] h-[18px]" />,
        keywords: ["network diagnostics", "ping", "traceroute", "dns", "wifi", "adapters"],
        subTools: [
          { routeId: "hostsfile", label: "Hosts File Editor", keywords: ["hosts file", "blocklist", "domains", "adblock"] },
        ],
      },
      {
        id: "security",
        label: "Security & Firewall",
        icon: <ShieldCheck className="w-[18px] h-[18px]" />,
        keywords: ["security dashboard", "defender", "uac", "open ports", "antivirus"],
        subTools: [
          { routeId: "firewall", label: "Firewall Rules", keywords: ["firewall manager", "inbound", "outbound", "ports"] },
        ],
      },
    ],
  },
  {
    title: "Repair & Configuration",
    items: [
      {
        id: "quicktools",
        label: "Repair & OS Tools",
        icon: <Wrench className="w-[18px] h-[18px]" />,
        keywords: ["quick tools", "tune-up", "healthcare", "sfc", "dism", "chkdsk", "flush dns"],
        subTools: [
          { routeId: "ostools", label: "Windows Snap-ins", keywords: ["os tools", "snap-ins", "devmgmt", "resmon", "msinfo32"] },
        ],
      },
      {
        id: "services",
        label: "Services & Drivers",
        icon: <Settings className="w-[18px] h-[18px]" />,
        keywords: ["services.msc", "start", "stop", "startup type", "daemon"],
        subTools: [
          { routeId: "serviceinsights", label: "Service Event Logs", keywords: ["service insights", "svchost", "dependencies"] },
          { routeId: "drivers", label: "Device Drivers", keywords: ["driver manager", "device manager", "inf", "unsigned"] },
        ],
      },
      {
        id: "programs",
        label: "Programs & Updates",
        icon: <Package className="w-[18px] h-[18px]" />,
        keywords: ["installed programs", "uninstall", "software", "apps"],
        subTools: [
          { routeId: "windowsupdate", label: "Windows Update", keywords: ["windows update", "patches", "kb", "hotfix"] },
        ],
      },
      {
        id: "registry",
        label: "Registry & Environment",
        icon: <BookKey className="w-[18px] h-[18px]" />,
        keywords: ["registry browser", "regedit", "hkcu", "hklm", "tweaks"],
        subTools: [
          { routeId: "envvars", label: "Environment Variables", keywords: ["environment variables", "envvars", "path"] },
        ],
      },
      {
        id: "snapshots",
        label: "Recovery & Snapshots",
        icon: <Camera className="w-[18px] h-[18px]" />,
        keywords: ["system snapshots", "compare", "diff", "changes"],
        subTools: [
          { routeId: "restorepoints", label: "Restore Points", keywords: ["restore points", "checkpoint", "backup", "rollback"] },
        ],
      },
    ],
  },
];

const DEFAULT_PINNED = ["dashboard", "processes", "quicktools", "eventviewer"];
const PINNED_STORAGE_KEY = "aio-pinned-nav";
const COLLAPSED_SECTIONS_KEY = "aio-collapsed-sections";

// Map of all items by ID for quick lookup
const ALL_ITEMS_MAP: Record<string, NavEntry> = {};
for (const section of NAV_SECTIONS) {
  for (const item of section.items) {
    ALL_ITEMS_MAP[item.id] = item;
  }
}

function normalizePinnedIds(rawIds: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of rawIds) {
    const resolved = HUB_ROUTE_ALIASES[id]?.hub || id;
    if (ALL_ITEMS_MAP[resolved] && !seen.has(resolved)) {
      seen.add(resolved);
      result.push(resolved);
    }
  }
  return result;
}

export default function Sidebar({ activePage, onNavigate }: SidebarProps) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const userToggledCollapseRef = useRef(false);
  const [filterQuery, setFilterQuery] = useState("");
  const { theme, toggleTheme } = useTheme();
  const {
    isScanning: aiScanning,
    installingOllama: aiInstalling,
    startingOllama: aiStarting,
    pullingModel: aiPulling,
    localAiStatus,
  } = useAiDiagnostics();
  const aiBusy = aiScanning || aiInstalling || aiStarting || Boolean(aiPulling);
  const aiNeedsSetup = Boolean(localAiStatus && localAiStatus.state !== "ready");
  const [appVersion, setAppVersion] = useState("...");

  // Pinned items (automatically normalized if legacy tool IDs were saved)
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(PINNED_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return normalizePinnedIds(parsed);
      }
      return DEFAULT_PINNED;
    } catch {
      return DEFAULT_PINNED;
    }
  });

  // Collapsed sections
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem(COLLAPSED_SECTIONS_KEY);
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion().then((v) => setAppVersion(v)))
      .catch(() => setAppVersion(APP_FALLBACK_VERSION));
  }, []);

  const togglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPinnedIds((prev) => {
      const next = prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id];
      try {
        localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const toggleSection = (title: string) => {
    setCollapsedSections((prev) => {
      const next = { ...prev, [title]: !prev[title] };
      try {
        localStorage.setItem(COLLAPSED_SECTIONS_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  // Keyboard shortcut labels (matching SHORTCUT_PAGES in Layout)
  const SHORTCUT_MAP: Record<string, string> = {
    dashboard: "Ctrl+1",
    processes: "Ctrl+2",
    services: "Ctrl+3",
    perfmon: "Ctrl+4",
    network: "Ctrl+5",
    quicktools: "Ctrl+6",
    startup: "Ctrl+7",
    eventviewer: "Ctrl+8",
  };

  // Auto-collapse on narrow windows without overriding manual user toggles
  useEffect(() => {
    const checkWidth = () => {
      if (window.innerWidth < 1000) {
        setCollapsed(true);
      } else if (window.innerWidth >= 1080 && !userToggledCollapseRef.current) {
        setCollapsed(false);
      }
    };
    checkWidth();
    window.addEventListener("resize", checkWidth);
    return () => window.removeEventListener("resize", checkWidth);
  }, []);

  const normalizedQuery = filterQuery.trim().toLowerCase();

  // Filter sections when searching — including sub-tab matching for direct deep-link navigation!
  const filteredSections = useMemo(() => {
    if (!normalizedQuery) {
      return NAV_SECTIONS.map((s) => ({
        title: s.title,
        items: s.items.map((item) => ({ item, matchedSubTool: null as SubToolEntry | null })),
      }));
    }

    return NAV_SECTIONS.map((section) => {
      const matchedItems: Array<{ item: NavEntry; matchedSubTool: SubToolEntry | null }> = [];

      for (const item of section.items) {
        const directMatch =
          item.label.toLowerCase().includes(normalizedQuery) ||
          item.id.toLowerCase().includes(normalizedQuery) ||
          (item.keywords?.some((kw) => kw.toLowerCase().includes(normalizedQuery)) ?? false);

        const matchedSubTool =
          item.subTools?.find(
            (st) =>
              st.label.toLowerCase().includes(normalizedQuery) ||
              st.routeId.toLowerCase().includes(normalizedQuery) ||
              st.keywords.some((kw) => kw.toLowerCase().includes(normalizedQuery))
          ) ?? null;

        if (directMatch || matchedSubTool) {
          matchedItems.push({ item, matchedSubTool });
        }
      }

      return { title: section.title, items: matchedItems };
    }).filter((section) => section.items.length > 0);
  }, [normalizedQuery]);

  // Pinned items entries
  const pinnedEntries = useMemo(() => {
    return pinnedIds
      .map((id) => ALL_ITEMS_MAP[id])
      .filter((item): item is NavEntry => Boolean(item));
  }, [pinnedIds]);

  const sidebarWidth = collapsed ? "w-[56px] min-w-[56px]" : "w-[224px] min-w-[224px]";

  const renderNavItem = (
    item: NavEntry,
    isPinnedItem = false,
    matchedSubTool: SubToolEntry | null = null
  ) => {
    const active =
      activePage === item.id ||
      (item.subTools?.some((st) => st.routeId === activePage) ?? false);
    const isPinned = pinnedIds.includes(item.id);
    const targetRoute = matchedSubTool ? matchedSubTool.routeId : item.id;

    return (
      <div
        key={`${isPinnedItem ? "pin-" : ""}${item.id}`}
        className="group relative flex flex-col"
      >
        <div className="relative flex items-center">
          <button
            id={isPinnedItem ? `pinned-nav-${item.id}` : `nav-${item.id}`}
            type="button"
            aria-current={active ? "page" : undefined}
            aria-label={collapsed ? item.label : undefined}
            onClick={() => onNavigate(targetRoute)}
            title={
              collapsed
                ? `${item.label}${SHORTCUT_MAP[item.id] ? ` (${SHORTCUT_MAP[item.id]})` : ""}`
                : SHORTCUT_MAP[item.id] || undefined
            }
            className={`
              relative flex items-center ${collapsed ? "justify-center" : "gap-2.5"} w-full h-[36px] ${collapsed ? "px-0" : "px-3"}
              rounded-lg text-[12.5px] font-medium transition-all duration-200
              ${active
                ? "bg-surface-hover text-accent font-semibold"
                : "text-text-secondary hover:bg-surface hover:text-text-primary"
              }
            `}
          >
            {/* Accent bar */}
            <div
              className={`
                absolute left-0 top-1/2 -translate-y-1/2 w-[3px] rounded-full
                transition-all duration-300 ease-out
                ${active ? "h-4 bg-accent" : "h-0 bg-transparent"}
              `}
            />

            {/* Icon */}
            <span className={`transition-colors duration-200 shrink-0 ${active ? "text-accent" : ""}`}>
              {item.icon}
            </span>

            {/* Label */}
            {!collapsed && (
              <span className={`truncate flex-1 text-left ${item.id === "aidiagnostics" && (aiBusy || aiNeedsSetup) ? "pr-9" : "pr-5"}`}>
                {item.label}
              </span>
            )}

            {/* Live activity or setup-needed indicator for AI Diagnostics (aria-hidden preserves nav label) */}
            {item.id === "aidiagnostics" && aiBusy && (
              <Loader2
                aria-hidden="true"
                className={`absolute ${
                  collapsed ? "top-1.5 right-1.5" : "right-8"
                } w-3 h-3 animate-spin text-accent shrink-0 pointer-events-none`}
              />
            )}
            {item.id === "aidiagnostics" && !aiBusy && aiNeedsSetup && (
              <span
                aria-hidden="true"
                className={`absolute ${
                  collapsed ? "top-2 right-2" : "right-8"
                } w-2 h-2 rounded-full bg-warning shrink-0 pointer-events-none`}
              />
            )}

            {/* Hover glow */}
            {active && (
              <div className="absolute inset-0 rounded-lg bg-accent/[0.04] pointer-events-none" />
            )}
          </button>

          {/* Pin toggle button (visible on hover or keyboard focus when expanded) */}
          {!collapsed && (
            <button
              type="button"
              aria-label={`${isPinned ? "Unpin" : "Pin"} ${item.label}`}
              onClick={(e) => togglePin(item.id, e)}
              className={`
                absolute right-2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 rounded hover:bg-surface-hover
                transition-all duration-150 text-text-tertiary hover:text-accent
                ${isPinned ? "opacity-40 text-accent" : ""}
              `}
              title={isPinned ? "Unpin tool" : "Pin tool to top"}
            >
              {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {/* Matched sub-tab pill during filter search */}
        {!collapsed && matchedSubTool && (
          <button
            type="button"
            onClick={() => onNavigate(matchedSubTool.routeId)}
            className="ml-8 mr-2 mb-1 px-2 py-0.5 rounded text-[11px] text-accent/90 bg-accent/10 hover:bg-accent/15 text-left truncate transition-colors"
          >
            ↳ {matchedSubTool.label}
          </button>
        )}
      </div>
    );
  };

  return (
    <>
      <aside
        id="sidebar"
        className={`sidebar-nav flex flex-col ${sidebarWidth} h-full
                   bg-surface backdrop-blur-xl border-r border-border
                   py-3 select-none transition-all duration-300 ease-out`}
      >
        {/* Collapse toggle & search */}
        <div className="flex flex-col px-2.5 mb-2 gap-2">
          <div className={`flex items-center ${collapsed ? "justify-center" : "justify-between"}`}>
            {!collapsed && (
              <span className="text-[11px] font-bold text-text-tertiary tracking-wider uppercase px-1">
                Navigation
              </span>
            )}
            <button
              type="button"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={() => {
                userToggledCollapseRef.current = true;
                setCollapsed(!collapsed);
              }}
              className="flex items-center justify-center w-7 h-7 rounded-md
                         text-text-tertiary hover:text-text-secondary hover:bg-surface-hover
                         transition-all duration-200"
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          </div>

          {/* Quick Filter Input when expanded */}
          {!collapsed && (
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 absolute left-2.5 text-text-tertiary pointer-events-none" />
              <input
                type="text"
                aria-label="Filter tools"
                placeholder="Filter tools..."
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                className="w-full h-7 pl-8 pr-7 text-[12px] bg-surface rounded-md border border-border
                           text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent
                           transition-colors duration-150"
              />
              {filterQuery && (
                <button
                  type="button"
                  aria-label="Clear filter"
                  onClick={() => setFilterQuery("")}
                  className="absolute right-2 text-text-tertiary hover:text-text-primary p-0.5 rounded"
                  title="Clear filter"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Navigation items container */}
        <nav aria-label="Primary navigation" className="flex-1 flex flex-col gap-0.5 px-2.5 overflow-y-auto overflow-x-hidden">
          {/* Pinned Section (only when not searching and when pinned items exist) */}
          {!normalizedQuery && pinnedEntries.length > 0 && (
            <div className="mb-2">
              <div className={`${collapsed ? "my-1 mx-1 border-t border-border" : "mt-1 mb-1 px-1 flex items-center justify-between"}`}>
                {!collapsed && (
                  <span className="text-[10.5px] font-bold text-accent uppercase tracking-[0.12em] flex items-center gap-1.5">
                    <Pin className="w-2.5 h-2.5" /> Pinned
                  </span>
                )}
              </div>
              <div className="flex flex-col gap-0.5">
                {pinnedEntries.map((item) => renderNavItem(item, true))}
              </div>
              <div className="my-2 border-t border-border" />
            </div>
          )}

          {/* Nav Sections */}
          {filteredSections.map((section) => {
            const isSectionCollapsed = Boolean(collapsedSections[section.title]) && !normalizedQuery;

            return (
              <div key={section.title} className="mb-1">
                {/* Section header */}
                {collapsed ? (
                  <div className="border-t border-border my-1 mx-1" aria-hidden="true" />
                ) : (
                  <button
                    type="button"
                    aria-expanded={!isSectionCollapsed}
                    onClick={() => toggleSection(section.title)}
                    className="w-full flex items-center justify-between px-1 py-1 rounded cursor-pointer group hover:bg-surface-hover text-left"
                    title={isSectionCollapsed ? "Expand section" : "Collapse section"}
                  >
                    <span className="text-[10.5px] font-bold text-text-tertiary uppercase tracking-[0.12em] flex items-center gap-1.5 group-hover:text-text-secondary">
                      {section.title}
                      <span className="text-[10px] opacity-70 font-mono">({section.items.length})</span>
                    </span>
                    <span className="text-text-tertiary group-hover:text-text-secondary">
                      {isSectionCollapsed ? (
                        <ChevronRight className="w-3 h-3" />
                      ) : (
                        <ChevronDown className="w-3 h-3" />
                      )}
                    </span>
                  </button>
                )}

                {/* Section Items */}
                {!isSectionCollapsed && (
                  <div className="flex flex-col gap-0.5 mt-0.5">
                    {section.items.map(({ item, matchedSubTool }) =>
                      renderNavItem(item, false, matchedSubTool)
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Footer */}
        <div className={`flex items-center ${collapsed ? "flex-col gap-2" : "justify-between"} px-3 pt-3 border-t border-border`}>
          {!collapsed && <span className="text-[11px] text-text-tertiary font-mono tracking-wider">v{appVersion}</span>}
          <div className={`flex items-center ${collapsed ? "flex-col" : ""} gap-1`}>
            <button
              id="settings-btn"
              type="button"
              aria-label="Settings"
              onClick={() => onNavigate("settings")}
              className={`flex items-center justify-center w-7 h-7 rounded-md
                         transition-all duration-200
                         ${activePage === "settings"
                           ? "text-accent bg-accent/10"
                           : "text-text-tertiary hover:text-accent hover:bg-accent/10"
                         }`}
              title="Settings"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              id="theme-toggle-btn"
              type="button"
              aria-label={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
              onClick={toggleTheme}
              className="flex items-center justify-center w-7 h-7 rounded-md
                         text-text-tertiary hover:text-accent hover:bg-accent/10
                         transition-all duration-200"
              title={theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
            >
              {theme === "dark" ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              id="feature-guide-btn"
              type="button"
              aria-label="Feature Guide"
              onClick={() => setGuideOpen(true)}
              className="flex items-center justify-center w-7 h-7 rounded-md
                         text-text-tertiary hover:text-accent hover:bg-accent/10
                         transition-all duration-200"
              title="Feature Guide"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Feature Guide Panel */}
      <FeatureGuide
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        onOpenFeature={(featureId) => {
          setGuideOpen(false);
          onNavigate(featureId);
        }}
      />
    </>
  );
}
