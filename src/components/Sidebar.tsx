import { useState, useEffect, useMemo } from "react";
import {
  LayoutDashboard,
  Cpu,
  Settings,
  FileText,
  Search,
  Wrench,
  Skull,
  Zap,
  HelpCircle,
  Thermometer,
  Power,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  Moon,
  History,
  CircuitBoard,
  CalendarClock,
  Package,
  PieChart,
  ShieldCheck,
  CloudDownload,
  Users,
  BarChart3,
  Activity,
  Terminal,
  FileEdit,
  Battery,
  BookKey,
  HeartPulse,
  MonitorCheck,
  Camera,
  Bell,
  Layers,
  Pin,
  PinOff,
  ChevronDown,
  ChevronRight,
  X,
} from "lucide-react";
import type { ReactNode } from "react";
import FeatureGuide from "./FeatureGuide";
import { useTheme } from "./Layout";

interface SidebarProps {
  activePage: string;
  onNavigate: (page: string) => void;
}

interface NavEntry {
  id: string;
  label: string;
  icon: ReactNode;
}

interface NavSection {
  title: string;
  items: NavEntry[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: "Overview",
    items: [
      { id: "dashboard",   label: "Dashboard",       icon: <LayoutDashboard className="w-[18px] h-[18px]" /> },
      { id: "smartalerts",  label: "Smart Alerts",    icon: <Bell className="w-[18px] h-[18px]" /> },
    ],
  },
  {
    title: "Monitor",
    items: [
      { id: "hardware",    label: "Hardware Health",   icon: <Thermometer className="w-[18px] h-[18px]" /> },
      { id: "processes",   label: "Processes",        icon: <Cpu className="w-[18px] h-[18px]" /> },
      { id: "services",    label: "Services",         icon: <Settings className="w-[18px] h-[18px]" /> },
      { id: "perfmon",     label: "Performance",       icon: <Activity className="w-[18px] h-[18px]" /> },
      { id: "network",     label: "Network Diag.",     icon: <Network className="w-[18px] h-[18px]" /> },
      { id: "drivers",     label: "Driver Manager",    icon: <CircuitBoard className="w-[18px] h-[18px]" /> },
      { id: "diskanalyzer", label: "Disk Analyzer",     icon: <PieChart className="w-[18px] h-[18px]" /> },
      { id: "firewall",     label: "Firewall Manager",  icon: <ShieldCheck className="w-[18px] h-[18px]" /> },
      { id: "users",        label: "Users",             icon: <Users className="w-[18px] h-[18px]" /> },
    ],
  },
  {
    title: "Tools",
    items: [
      { id: "quicktools",     label: "Quick Tools",      icon: <Wrench className="w-[18px] h-[18px]" /> },
      { id: "startup",        label: "Startup Manager",  icon: <Power className="w-[18px] h-[18px]" /> },
      { id: "restorepoints",  label: "Restore Points",   icon: <History className="w-[18px] h-[18px]" /> },
      { id: "taskscheduler",   label: "Task Scheduler",   icon: <CalendarClock className="w-[18px] h-[18px]" /> },
      { id: "programs",         label: "Programs",         icon: <Package className="w-[18px] h-[18px]" /> },
      { id: "envvars",          label: "Environment",      icon: <Terminal className="w-[18px] h-[18px]" /> },
      { id: "hostsfile",        label: "Hosts File",       icon: <FileEdit className="w-[18px] h-[18px]" /> },
      { id: "powerplans",       label: "Power Plans",      icon: <Battery className="w-[18px] h-[18px]" /> },
      { id: "registry",         label: "Registry",         icon: <BookKey className="w-[18px] h-[18px]" /> },
      { id: "windowsupdate",     label: "Windows Update",   icon: <CloudDownload className="w-[18px] h-[18px]" /> },
      { id: "ostools",            label: "OS Tools",          icon: <MonitorCheck className="w-[18px] h-[18px]" /> },
      { id: "snapshots",           label: "Snapshots",         icon: <Camera className="w-[18px] h-[18px]" /> },
    ],
  },
  {
    title: "Insights",
    items: [
      { id: "eventviewer",      label: "Event Viewer",     icon: <FileText className="w-[18px] h-[18px]" /> },
      { id: "appinsights",      label: "App Insights",     icon: <Search className="w-[18px] h-[18px]" /> },
      { id: "serviceinsights",  label: "Service Insights", icon: <Zap className="w-[18px] h-[18px]" /> },
      { id: "bsod",             label: "BSOD Analyzer",    icon: <Skull className="w-[18px] h-[18px]" /> },
      { id: "crashtimeline",     label: "Crash Timeline",    icon: <Layers className="w-[18px] h-[18px]" /> },
      { id: "apphistory",        label: "App History",       icon: <BarChart3 className="w-[18px] h-[18px]" /> },
      { id: "reliability",       label: "Reliability",       icon: <HeartPulse className="w-[18px] h-[18px]" /> },
      { id: "security",           label: "Security",           icon: <ShieldCheck className="w-[18px] h-[18px]" /> },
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

export default function Sidebar({ activePage, onNavigate }: SidebarProps) {
  const [guideOpen, setGuideOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [filterQuery, setFilterQuery] = useState("");
  const { theme, toggleTheme } = useTheme();
  const [appVersion, setAppVersion] = useState("...");

  // Pinned items
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(PINNED_STORAGE_KEY);
      return saved ? JSON.parse(saved) : DEFAULT_PINNED;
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
      .catch(() => setAppVersion("2.3.0"));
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
    dashboard: "Ctrl+1", processes: "Ctrl+2", services: "Ctrl+3",
    hardware: "Ctrl+4", network: "Ctrl+5", quicktools: "Ctrl+6",
    startup: "Ctrl+7", eventviewer: "Ctrl+8", appinsights: "Ctrl+9",
  };

  // Auto-collapse on narrow windows
  useEffect(() => {
    const checkWidth = () => {
      if (window.innerWidth < 900) {
        setCollapsed(true);
      } else if (window.innerWidth >= 1000) {
        setCollapsed(false);
      }
    };
    checkWidth();
    window.addEventListener("resize", checkWidth);
    return () => window.removeEventListener("resize", checkWidth);
  }, []);

  const normalizedQuery = filterQuery.trim().toLowerCase();

  // Filter sections when searching
  const filteredSections = useMemo(() => {
    if (!normalizedQuery) return NAV_SECTIONS;
    return NAV_SECTIONS.map((section) => ({
      ...section,
      items: section.items.filter((item) =>
        item.label.toLowerCase().includes(normalizedQuery) ||
        item.id.toLowerCase().includes(normalizedQuery)
      ),
    })).filter((section) => section.items.length > 0);
  }, [normalizedQuery]);

  // Pinned items entries
  const pinnedEntries = useMemo(() => {
    return pinnedIds
      .map((id) => ALL_ITEMS_MAP[id])
      .filter((item): item is NavEntry => Boolean(item));
  }, [pinnedIds]);

  const sidebarWidth = collapsed ? "w-[56px] min-w-[56px]" : "w-[220px] min-w-[220px]";

  const renderNavItem = (item: NavEntry, isPinnedItem = false) => {
    const active = activePage === item.id;
    const isPinned = pinnedIds.includes(item.id);

    return (
      <div key={`${isPinnedItem ? "pin-" : ""}${item.id}`} className="group relative flex items-center">
        <button
          id={`nav-${item.id}`}
          onClick={() => onNavigate(item.id)}
          title={
            collapsed
              ? `${item.label}${SHORTCUT_MAP[item.id] ? ` (${SHORTCUT_MAP[item.id]})` : ""}`
              : SHORTCUT_MAP[item.id] || undefined
          }
          className={`
            relative flex items-center ${collapsed ? "justify-center" : "gap-3"} w-full h-[36px] ${collapsed ? "px-0" : "px-3"}
            rounded-lg text-[13px] font-medium transition-all duration-200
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
          {!collapsed && <span className="truncate flex-1 text-left">{item.label}</span>}

          {/* Hover glow */}
          {active && (
            <div className="absolute inset-0 rounded-lg bg-accent/[0.04] pointer-events-none" />
          )}
        </button>

        {/* Pin toggle button (visible on hover when expanded) */}
        {!collapsed && (
          <button
            type="button"
            onClick={(e) => togglePin(item.id, e)}
            className={`
              absolute right-2 opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-surface-hover
              transition-all duration-150 text-text-tertiary hover:text-accent
              ${isPinned ? "opacity-40 text-accent" : ""}
            `}
            title={isPinned ? "Unpin tool" : "Pin tool to top"}
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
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
              onClick={() => setCollapsed(!collapsed)}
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
                placeholder="Filter tools..."
                value={filterQuery}
                onChange={(e) => setFilterQuery(e.target.value)}
                className="w-full h-7 pl-8 pr-7 text-[12px] bg-surface rounded-md border border-border
                           text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-accent
                           transition-colors duration-150"
              />
              {filterQuery && (
                <button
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
        <nav className="flex-1 flex flex-col gap-0.5 px-2.5 overflow-y-auto overflow-x-hidden">
          {/* Pinned Section (only when not searching and when pinned items exist) */}
          {!normalizedQuery && pinnedEntries.length > 0 && (
            <div className="mb-2">
              <div className={`${collapsed ? "my-1 mx-1 border-t border-border" : "mt-1 mb-1 px-1 flex items-center justify-between"}`}>
                {!collapsed && (
                  <span className="text-[9px] font-bold text-accent uppercase tracking-[0.14em] flex items-center gap-1.5">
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
                <div
                  onClick={() => !collapsed && toggleSection(section.title)}
                  className={`
                    flex items-center justify-between px-1 py-1 rounded cursor-pointer group
                    ${collapsed ? "justify-center border-t border-border my-1" : "hover:bg-surface-hover"}
                  `}
                  title={!collapsed ? (isSectionCollapsed ? "Expand section" : "Collapse section") : undefined}
                >
                  {!collapsed && (
                    <>
                      <span className="text-[9px] font-bold text-text-tertiary uppercase tracking-[0.14em] flex items-center gap-1.5 group-hover:text-text-secondary">
                        {section.title}
                        <span className="text-[8.5px] opacity-60 font-mono">({section.items.length})</span>
                      </span>
                      <span className="text-text-tertiary group-hover:text-text-secondary">
                        {isSectionCollapsed ? (
                          <ChevronRight className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </span>
                    </>
                  )}
                </div>

                {/* Section Items */}
                {!isSectionCollapsed && (
                  <div className="flex flex-col gap-0.5 mt-0.5">
                    {section.items.map((item) => renderNavItem(item))}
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
      <FeatureGuide open={guideOpen} onClose={() => setGuideOpen(false)} />
    </>
  );
}
