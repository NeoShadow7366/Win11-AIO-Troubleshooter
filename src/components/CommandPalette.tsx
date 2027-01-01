import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  LayoutDashboard, Cpu, Settings, FileText, Search, Wrench, Skull, Zap,
  Thermometer, Power, Network, History, CircuitBoard, CalendarClock, Package,
  PieChart, ShieldCheck, CloudDownload, Users, BarChart3, Activity,
  Terminal, FileEdit, Battery, BookKey, Command, Sun, Trash2,
  FileDown, Bell, MonitorCheck, Camera, Layers, HeartPulse, SlidersHorizontal,
  Loader2, Sparkles, Check, AlertTriangle
} from "lucide-react";
import type { ReactNode } from "react";
import { api } from "../api";
import { Channel } from "@tauri-apps/api/core";
import { useToast } from "./ToastProvider";
import { useTheme, useAdmin } from "./Layout";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import { redactHtmlReportPii } from "./ExportButton";
import type { NavigationIntentInput } from "../hooks/useNavigationIntent";
import type { CliOutput } from "../types";

export type PaletteFilter = "all" | "pages" | "actions";

export interface PaletteItem {
  id: string;
  type: "page" | "action";
  label: string;
  section: string;
  icon: ReactNode;
  description?: string;
  shortcut?: string;
  keywords: string[];
  targetPage?: string;
  intent?: NavigationIntentInput;
}

const ALL_PAGES: PaletteItem[] = [
  // Overview
  {
    id: "dashboard",
    type: "page",
    label: "Dashboard",
    section: "Overview",
    icon: <LayoutDashboard className="w-4 h-4" />,
    shortcut: "Ctrl+1",
    keywords: ["home", "overview", "system stats", "cpu", "memory", "specs"],
  },
  {
    id: "smartalerts",
    type: "page",
    label: "Smart Alerts",
    section: "Overview",
    icon: <Bell className="w-4 h-4" />,
    keywords: ["notifications", "rules", "thresholds", "warnings", "health"],
  },

  // Performance & Apps
  {
    id: "processes",
    type: "page",
    label: "Processes",
    section: "Performance & Apps",
    icon: <Cpu className="w-4 h-4" />,
    shortcut: "Ctrl+2",
    keywords: ["processes & apps", "task manager", "kill", "cpu usage", "memory", "threads", "affinity"],
  },
  {
    id: "appinsights",
    type: "page",
    label: "App Insights",
    section: "Performance & Apps",
    icon: <Search className="w-4 h-4" />,
    shortcut: "Ctrl+9",
    keywords: ["investigate app", "crash history", "process drilldown", "exe", "insights"],
  },
  {
    id: "apphistory",
    type: "page",
    label: "App History",
    section: "Performance & Apps",
    icon: <BarChart3 className="w-4 h-4" />,
    keywords: ["resource history", "resource consumption", "cpu time", "data usage", "network usage"],
  },
  {
    id: "users",
    type: "page",
    label: "Users & Accounts",
    section: "Performance & Apps",
    icon: <Users className="w-4 h-4" />,
    keywords: ["user sessions", "accounts", "sessions", "local users", "administrators", "logon"],
  },
  {
    id: "perfmon",
    type: "page",
    label: "Performance",
    section: "Performance & Apps",
    icon: <Activity className="w-4 h-4" />,
    shortcut: "Ctrl+4",
    keywords: ["performance & hardware", "graphs", "live monitor", "charts", "network speed", "disk io", "metrics"],
  },
  {
    id: "hardware",
    type: "page",
    label: "Hardware Health",
    section: "Performance & Apps",
    icon: <Thermometer className="w-4 h-4" />,
    keywords: ["hardware & sensors", "temperatures", "cpu temp", "gpu", "disks", "ram modules", "sensors"],
  },
  {
    id: "powerplans",
    type: "page",
    label: "Power Plans",
    section: "Performance & Apps",
    icon: <Battery className="w-4 h-4" />,
    keywords: ["battery", "energy", "high performance", "balanced", "powercfg"],
  },
  {
    id: "startup",
    type: "page",
    label: "Startup Manager",
    section: "Performance & Apps",
    icon: <Power className="w-4 h-4" />,
    shortcut: "Ctrl+7",
    keywords: ["startup & tasks", "boot", "autorun", "startup apps", "registry run", "delay"],
  },
  {
    id: "taskscheduler",
    type: "page",
    label: "Task Scheduler",
    section: "Performance & Apps",
    icon: <CalendarClock className="w-4 h-4" />,
    keywords: ["scheduled tasks", "cron", "triggers", "automation", "schtasks"],
  },
  {
    id: "diskanalyzer",
    type: "page",
    label: "Disk Analyzer",
    section: "Performance & Apps",
    icon: <PieChart className="w-4 h-4" />,
    keywords: ["storage & disks", "storage", "disk space", "large files", "partitions", "bitlocker", "cleanup"],
  },

  // Diagnostics & Logs
  {
    id: "aidiagnostics",
    type: "page",
    label: "AI Diagnostics",
    section: "Diagnostics & Logs",
    icon: <Sparkles className="w-4 h-4" />,
    keywords: ["ai", "diagnostics", "ollama", "llm", "smart scan", "assistant"],
  },
  {
    id: "bsod",
    type: "page",
    label: "BSOD Analyzer",
    section: "Diagnostics & Logs",
    icon: <Skull className="w-4 h-4" />,
    keywords: ["stability & crash center", "blue screen", "minidump", "memory dump", "bug check", "crash", "driver"],
  },
  {
    id: "crashtimeline",
    type: "page",
    label: "Crash Timeline",
    section: "Diagnostics & Logs",
    icon: <Layers className="w-4 h-4" />,
    keywords: ["timeline", "correlations", "shutdowns", "failure log", "history"],
  },
  {
    id: "reliability",
    type: "page",
    label: "Reliability Monitor",
    section: "Diagnostics & Logs",
    icon: <HeartPulse className="w-4 h-4" />,
    keywords: ["reliability history", "stability index", "reliability records", "chart", "racpndis"],
  },
  {
    id: "eventviewer",
    type: "page",
    label: "Event Viewer",
    section: "Diagnostics & Logs",
    icon: <FileText className="w-4 h-4" />,
    shortcut: "Ctrl+8",
    keywords: ["logs", "system log", "application log", "errors", "warnings", "xpath"],
  },
  {
    id: "network",
    type: "page",
    label: "Network Diagnostics",
    section: "Diagnostics & Logs",
    icon: <Network className="w-4 h-4" />,
    shortcut: "Ctrl+5",
    keywords: ["network & hosts", "ping", "dns", "traceroute", "wifi", "adapter", "ip", "ethernet"],
  },
  {
    id: "hostsfile",
    type: "page",
    label: "Hosts File Editor",
    section: "Diagnostics & Logs",
    icon: <FileEdit className="w-4 h-4" />,
    keywords: ["dns blocklist", "adblock", "domains", "etc hosts", "redirect"],
  },
  {
    id: "security",
    type: "page",
    label: "Security Dashboard",
    section: "Diagnostics & Logs",
    icon: <ShieldCheck className="w-4 h-4" />,
    keywords: ["security & firewall", "defender", "antivirus", "uac", "open ports", "bitlocker", "protection"],
  },
  {
    id: "firewall",
    type: "page",
    label: "Firewall Manager",
    section: "Diagnostics & Logs",
    icon: <ShieldCheck className="w-4 h-4" />,
    keywords: ["firewall rules", "ports", "inbound", "outbound", "security"],
  },

  // Repair & Configuration
  {
    id: "quicktools",
    type: "page",
    label: "Quick Tools",
    section: "Repair & Configuration",
    icon: <Wrench className="w-4 h-4" />,
    shortcut: "Ctrl+6",
    keywords: ["repair & os tools", "repairs", "flush dns", "sfc", "dism", "chkdsk", "fixes", "maintenance"],
  },
  {
    id: "ostools",
    type: "page",
    label: "OS Tools",
    section: "Repair & Configuration",
    icon: <MonitorCheck className="w-4 h-4" />,
    keywords: ["windows snap-ins", "eventvwr", "devmgmt", "compmgmt", "resmon", "taskmgr", "sysinternals"],
  },
  {
    id: "services",
    type: "page",
    label: "Services",
    section: "Repair & Configuration",
    icon: <Settings className="w-4 h-4" />,
    shortcut: "Ctrl+3",
    keywords: ["services & drivers", "services.msc", "background", "daemon", "windows services", "start", "stop"],
  },
  {
    id: "serviceinsights",
    type: "page",
    label: "Service Insights",
    section: "Repair & Configuration",
    icon: <Zap className="w-4 h-4" />,
    keywords: ["service event logs", "service dependencies", "service logs", "svchost", "rpc"],
  },
  {
    id: "drivers",
    type: "page",
    label: "Driver Manager",
    section: "Repair & Configuration",
    icon: <CircuitBoard className="w-4 h-4" />,
    keywords: ["device drivers", "device manager", "inf", "hardware drivers", "signed", "devices"],
  },
  {
    id: "programs",
    type: "page",
    label: "Installed Programs",
    section: "Repair & Configuration",
    icon: <Package className="w-4 h-4" />,
    keywords: ["programs & updates", "uninstall", "software", "applications", "apps", "control panel"],
  },
  {
    id: "windowsupdate",
    type: "page",
    label: "Windows Update",
    section: "Repair & Configuration",
    icon: <CloudDownload className="w-4 h-4" />,
    keywords: ["patches", "kb", "update history", "check updates", "service"],
  },
  {
    id: "registry",
    type: "page",
    label: "Registry Browser",
    section: "Repair & Configuration",
    icon: <BookKey className="w-4 h-4" />,
    keywords: ["registry & environment", "regedit", "hkey", "hkcu", "hklm", "tweaks", "keys"],
  },
  {
    id: "envvars",
    type: "page",
    label: "Environment Variables",
    section: "Repair & Configuration",
    icon: <Terminal className="w-4 h-4" />,
    keywords: ["path", "system variables", "user variables", "env", "powershell"],
  },
  {
    id: "snapshots",
    type: "page",
    label: "System Snapshots",
    section: "Repair & Configuration",
    icon: <Camera className="w-4 h-4" />,
    keywords: ["recovery & snapshots", "compare", "diff", "before after", "changes", "delta"],
  },
  {
    id: "restorepoints",
    type: "page",
    label: "Restore Points",
    section: "Repair & Configuration",
    icon: <History className="w-4 h-4" />,
    keywords: ["backup", "checkpoint", "system protection", "revert"],
  },

  // Preferences
  {
    id: "settings",
    type: "page",
    label: "Settings",
    section: "Preferences",
    icon: <SlidersHorizontal className="w-4 h-4" />,
    shortcut: "Ctrl+,",
    keywords: ["config", "refresh intervals", "theme", "tray", "always launch as admin", "preferences"],
  },

  // Guided Symptom Workflows
  {
    id: "symptom-slow-pc",
    type: "page",
    targetPage: "processes",
    label: "Troubleshoot: PC is Slow or Hot",
    description: "Inspect high-CPU processes, thermal sensors & startup load",
    section: "Guided Troubleshooters",
    icon: <Thermometer className="w-4 h-4" />,
    keywords: ["slow", "lag", "hot", "overheating", "high cpu", "fan loud"],
  },
  {
    id: "symptom-crashed",
    type: "page",
    targetPage: "bsod",
    intent: { tab: "investigation" },
    label: "Troubleshoot: PC Crashed or Blue Screen",
    description: "Open Root-Cause Hypothesis Engine & correlated crash timeline",
    section: "Guided Troubleshooters",
    icon: <Skull className="w-4 h-4" />,
    keywords: ["crashed", "blue screen", "bsod", "reboot", "freeze", "kernel-power"],
  },
  {
    id: "symptom-network",
    type: "page",
    targetPage: "network",
    label: "Troubleshoot: Internet or Wi-Fi Disconnecting",
    description: "Run ping/DNS diagnostics and guided network stack fixes",
    section: "Guided Troubleshooters",
    icon: <Network className="w-4 h-4" />,
    keywords: ["no internet", "wifi", "disconnect", "offline", "dns error"],
  },
  {
    id: "symptom-disk-full",
    type: "page",
    targetPage: "diskanalyzer",
    intent: { tab: "largest" },
    label: "Troubleshoot: Disk Almost Full",
    description: "Jump straight to Largest Files & storage cleanup",
    section: "Guided Troubleshooters",
    icon: <PieChart className="w-4 h-4" />,
    keywords: ["disk full", "low space", "reclaim space", "large files"],
  },
];

const ALL_ACTIONS: PaletteItem[] = [
  {
    id: "action-toggle-theme",
    type: "action",
    label: "Toggle Theme (Dark / Light)",
    description: "Switch appearance mode instantly",
    section: "Quick Actions",
    icon: <Sun className="w-4 h-4" />,
    keywords: ["theme", "mode", "dark", "light", "appearance", "color"],
  },
  {
    id: "action-flush-dns",
    type: "action",
    label: "Flush DNS Resolver Cache",
    description: "Clear cached DNS entries to resolve connection errors",
    section: "Quick Actions",
    icon: <Network className="w-4 h-4" />,
    keywords: ["dns", "flush", "ipconfig", "clear dns", "network", "resolver"],
  },
  {
    id: "action-clean-temp",
    type: "action",
    label: "Clean Windows Temp Files",
    description: "Free up disk space by clearing temporary folders",
    section: "Quick Actions",
    icon: <Trash2 className="w-4 h-4" />,
    keywords: ["clean", "temp", "cache", "free disk", "delete", "storage"],
  },
  {
    id: "action-restore-point",
    type: "action",
    label: "Create System Restore Point",
    description: "Create a safe system snapshot point",
    section: "Quick Actions",
    icon: <History className="w-4 h-4" />,
    keywords: ["restore", "backup", "checkpoint", "snapshot", "save"],
  },
  {
    id: "action-generate-report",
    type: "action",
    label: "Export Diagnostic System Report",
    description: "Generate and save a complete diagnostic HTML report",
    section: "Quick Actions",
    icon: <FileDown className="w-4 h-4" />,
    keywords: ["report", "export", "html", "summary", "diagnostics", "save report"],
  },
  {
    id: "action-generate-report-redacted",
    type: "action",
    label: "Export PII-Redacted System Report",
    description: "Export HTML diagnostic report with Hostname, User paths & IPs masked",
    section: "Quick Actions",
    icon: <ShieldCheck className="w-4 h-4" />,
    keywords: ["privacy", "redact", "pii", "anonymous", "report", "export"],
  },
  {
    id: "action-scan-pc",
    type: "action",
    label: "Scan & Diagnose PC Issues",
    description: "Run automated multi-subsystem health & root-cause analysis on Dashboard",
    section: "Quick Actions",
    icon: <Sparkles className="w-4 h-4" />,
    keywords: ["scan", "diagnose", "analyze", "cockpit", "issues", "health check", "troubleshoot"],
  },
  {
    id: "action-ai-quick-scan",
    type: "action",
    label: "Run AI Quick Diagnostic Check",
    description: "Run local AI or deterministic quick check in AI Diagnostics Hub",
    section: "Quick Actions",
    icon: <Sparkles className="w-4 h-4" />,
    keywords: ["ai", "quick scan", "diagnostics", "ollama", "llm", "smart scan"],
  },
  {
    id: "action-decode-error",
    type: "action",
    label: "Decode Error Code",
    description: "Look up any BSOD stop code, HRESULT, Event ID, or Device Manager code",
    section: "Quick Actions",
    icon: <Search className="w-4 h-4" />,
    keywords: ["decode", "error code", "lookup", "hresult", "bsod", "0x", "event 10016", "code 43"],
  },
];

const ALL_PALETTE_ITEMS: PaletteItem[] = [...ALL_ACTIONS, ...ALL_PAGES];

function fuzzyMatch(query: string, target: string): { match: boolean; score: number } {
  const q = query.toLowerCase().trim();
  const t = target.toLowerCase();

  if (t === q) return { match: true, score: 200 };
  if (t.startsWith(q)) return { match: true, score: 150 };
  if (t.includes(q)) {
    const idx = t.indexOf(q);
    return { match: true, score: 100 - idx };
  }

  let qi = 0;
  let score = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      score += (ti === 0 || t[ti - 1] === " " || t[ti - 1] === "-") ? 10 : 1;
      qi++;
    }
  }

  return { match: qi === q.length, score };
}

const CONFIRMABLE_ACTIONS: Record<string, string> = {
  "action-clean-temp": "Delete temporary files from your Windows %TEMP% folder?",
  "action-flush-dns": "Flush the local Windows DNS resolver cache?",
  "action-restore-point": "Create a new Windows System Restore Point now?",
};

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (page: string, intent?: NavigationIntentInput) => void;
  activePage: string;
  activeSubTab?: string | null;
}

export default function CommandPalette({ open, onClose, onNavigate, activePage, activeSubTab }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [filterType, setFilterType] = useState<PaletteFilter>("all");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PaletteItem | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useDialogFocusTrap(dialogRef, open, {
    onClose,
    initialFocusRef: inputRef,
  });

  const { toggleTheme } = useTheme();
  const { isAdmin, promptAdmin } = useAdmin();
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Filter items by type and fuzzy search
  const filtered = useMemo(() => {
    let base = ALL_PALETTE_ITEMS;
    if (filterType === "pages") base = ALL_PAGES;
    if (filterType === "actions") base = ALL_ACTIONS;

    const trimmed = query.trim().replace(/^>/, "").trim();
    if (!trimmed) {
      if (query.startsWith(">")) return ALL_ACTIONS;
      return base;
    }

    return base
      .map(item => {
        const labelMatch = fuzzyMatch(trimmed, item.label);
        const sectionMatch = fuzzyMatch(trimmed, item.section);
        const idMatch = fuzzyMatch(trimmed, item.id);
        const descMatch = item.description ? fuzzyMatch(trimmed, item.description) : { match: false, score: 0 };
        
        let keywordScore = 0;
        let keywordMatch = false;
        for (const kw of item.keywords) {
          const m = fuzzyMatch(trimmed, kw);
          if (m.match) {
            keywordMatch = true;
            keywordScore = Math.max(keywordScore, m.score + 20);
          }
        }

        const bestScore = Math.max(
          labelMatch.score * 1.5,
          sectionMatch.score * 0.5,
          idMatch.score * 0.8,
          descMatch.score * 0.6,
          keywordScore
        );
        const isMatch = labelMatch.match || sectionMatch.match || idMatch.match || descMatch.match || keywordMatch;
        return { item, score: bestScore, isMatch };
      })
      .filter(r => r.isMatch)
      .sort((a, b) => b.score - a.score)
      .map(r => r.item);
  }, [query, filterType]);

  // Reset selection index and pending confirmation on search update
  useEffect(() => {
    setSelectedIndex(0);
    setPendingConfirm(null);
  }, [query, filterType]);

  // Reset palette state on open (initial focus is handled by useDialogFocusTrap)
  useEffect(() => {
    if (open) {
      setQuery("");
      setFilterType("all");
      setSelectedIndex(0);
      setRunningAction(null);
      setPendingConfirm(null);
    }
  }, [open]);

  // Ensure selected item is scrolled into view
  useEffect(() => {
    if (listRef.current) {
      const items = listRef.current.querySelectorAll("[data-palette-item]");
      items[selectedIndex]?.scrollIntoView?.({ block: "nearest" });
    }
  }, [selectedIndex]);

  // Execute selected item
  const handleExecute = useCallback(async (item: PaletteItem, confirmed = false) => {
    if (runningAction !== null) return;

    if (item.type === "page") {
      const dest = item.targetPage ?? item.id;
      if (item.intent) {
        onNavigate(dest, item.intent);
      } else {
        onNavigate(dest);
      }
      onClose();
      return;
    }

    if (item.id === "action-scan-pc") {
      onNavigate("dashboard", { toolId: "scan-pc" });
      onClose();
      return;
    }

    if (item.id === "action-ai-quick-scan") {
      onNavigate("aidiagnostics", { toolId: "run-quick" });
      onClose();
      return;
    }

    if (item.id === "action-decode-error") {
      onNavigate("dashboard", { toolId: "decode-error" });
      onClose();
      return;
    }

    // Gate privileged actions behind admin check before confirmation/execution
    if ((item.id === "action-flush-dns" || item.id === "action-restore-point") && !isAdmin) {
      onClose();
      promptAdmin();
      return;
    }

    if (item.id in CONFIRMABLE_ACTIONS && !confirmed && pendingConfirm?.id !== item.id) {
      setPendingConfirm(item);
      return;
    }
    setPendingConfirm(null);

    // Action handling
    setRunningAction(item.id);
    try {
      if (item.id === "action-toggle-theme") {
        toggleTheme();
        showToastRef.current("Theme switched successfully", "success");
      } else if (item.id === "action-flush-dns") {
        const ch = new Channel<CliOutput>();
        await api.maintenance.runCliTool("flush_dns", ch);
        showToastRef.current("DNS resolver cache flushed successfully", "success");
      } else if (item.id === "action-clean-temp") {
        const ch = new Channel<CliOutput>();
        await api.maintenance.runCliTool("clear_temp", ch);
        showToastRef.current("Windows temp files cleanup initiated", "success");
      } else if (item.id === "action-restore-point") {
        await api.system.createRestorePoint();
        showToastRef.current("System restore point created successfully", "success");
      } else if (item.id === "action-generate-report" || item.id === "action-generate-report-redacted") {
        const rawHtml = await api.system.generateSystemReport();
        const isRedacted = item.id === "action-generate-report-redacted";
        const html = isRedacted ? redactHtmlReportPii(rawHtml) : rawHtml;
        const blob = new Blob([html], { type: "text/html" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        const dateStr = new Date().toISOString().slice(0, 10);
        a.download = isRedacted
          ? `System-Report-Redacted-${dateStr}.html`
          : `System-Report-${dateStr}.html`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToastRef.current(
          isRedacted
            ? "PII-redacted diagnostic report generated and downloaded"
            : "Diagnostic report generated and downloaded",
          "success"
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToastRef.current(`Action failed: ${msg}`, "error");
    } finally {
      setRunningAction(null);
      onClose();
    }
  }, [runningAction, pendingConfirm, onNavigate, onClose, toggleTheme, isAdmin, promptAdmin]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex(i => (filtered.length === 0 ? 0 : Math.min(i + 1, filtered.length - 1)));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex(i => Math.max(i - 1, 0));
        break;
      case "Enter":
        if (pendingConfirm) {
          e.preventDefault();
          handleExecute(pendingConfirm, true);
          return;
        }
        if ((e.target as HTMLElement)?.tagName === "BUTTON" && (e.target as HTMLElement).getAttribute("role") !== "option") {
          return;
        }
        e.preventDefault();
        if (filtered[selectedIndex]) {
          handleExecute(filtered[selectedIndex]);
        }
        break;
      case "Tab":
        if (e.ctrlKey) {
          e.preventDefault();
          setFilterType(prev => (prev === "all" ? "pages" : prev === "pages" ? "actions" : "all"));
        }
        break;
      case "Escape":
        e.preventDefault();
        if (pendingConfirm) {
          setPendingConfirm(null);
        } else {
          onClose();
        }
        break;
    }
  }, [filtered, selectedIndex, pendingConfirm, handleExecute, onClose]);

  if (!open) return null;

  // Group items by section when no active search query
  const sections = !query.trim()
    ? Array.from(new Set(filtered.map(i => i.section))).map(sec => ({
        title: sec,
        items: filtered.filter(i => i.section === sec),
      }))
    : [{ title: "", items: filtered }];

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-[999] bg-black/60 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
        data-testid="command-palette-backdrop"
      />

      {/* Palette Container */}
      <div
        ref={dialogRef}
        className="fixed inset-0 z-[1000] flex items-start justify-center pt-[12vh] pointer-events-none"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
      >
        <div
          onKeyDown={handleKeyDown}
          className="w-full max-w-[560px] max-w-[94vw] pointer-events-auto rounded-2xl overflow-hidden
                     bg-bg-base/95 backdrop-blur-2xl border border-border-light ring-1 ring-border-light shadow-2xl
                     animate-slide-up flex flex-col"
        >
          {/* Search Header */}
          <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
            <Command className="w-4 h-4 text-accent shrink-0" />
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-expanded={true}
              aria-autocomplete="list"
              aria-controls="command-palette-listbox"
              aria-activedescendant={filtered[selectedIndex] ? `palette-opt-${filtered[selectedIndex].id}` : undefined}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search views, tools, or type > for actions..."
              className="flex-1 bg-transparent text-[14px] text-text-primary placeholder:text-text-tertiary outline-none"
              autoComplete="off"
              spellCheck={false}
              aria-label="Search command palette"
            />
            <div className="flex items-center gap-1.5 shrink-0">
              <span className="text-[10px] text-text-tertiary bg-surface px-1.5 py-0.5 rounded border border-border font-mono">
                Ctrl+Tab: {filterType}
              </span>
              <kbd className="text-[10px] text-text-tertiary bg-surface px-1.5 py-0.5 rounded border border-border font-mono">
                ESC
              </kbd>
            </div>
          </div>

          {/* Type Filter Tabs */}
          <div className="flex items-center gap-1 px-4 py-2 border-b border-border/60 bg-surface/30" role="group" aria-label="Filter results">
            {(["all", "pages", "actions"] as const).map(tab => (
              <button
                key={tab}
                type="button"
                aria-pressed={filterType === tab}
                onClick={() => setFilterType(tab)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all duration-150 ${
                  filterType === tab
                    ? "bg-accent/15 text-accent border border-accent/20"
                    : "text-text-tertiary hover:text-text-secondary hover:bg-surface-hover"
                }`}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>

          {/* Inline Confirmation Banner for Mutating Actions */}
          {pendingConfirm && (
            <div
              role="alert"
              className="flex items-center justify-between gap-3 px-4 py-2.5 bg-warning/10 border-b border-warning/25"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
                <span className="text-[12px] text-text-primary truncate">
                  {CONFIRMABLE_ACTIONS[pendingConfirm.id]}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="h-7 px-2.5 rounded-md text-[11.5px] font-medium bg-surface border border-border text-text-secondary hover:bg-surface-hover transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleExecute(pendingConfirm, true)}
                  className="h-7 px-3 rounded-md text-[11.5px] font-semibold bg-warning text-on-warning hover:opacity-90 transition-opacity"
                >
                  Confirm &amp; Run
                </button>
              </div>
            </div>
          )}

          {/* Results List */}
          <div id="command-palette-listbox" ref={listRef} className="max-h-[380px] overflow-y-auto py-2 divide-y divide-border/20" role="listbox">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center py-10 text-text-tertiary">
                <Search className="w-8 h-8 mb-2 opacity-30" />
                <span className="text-[13px]">No results found for "{query}"</span>
                <span className="text-[11px] text-text-tertiary mt-1">Try searching for "dns", "ram", "bsod", or "disk"</span>
              </div>
            ) : (
              sections.map((section, si) => (
                <div key={si} role="group" aria-label={section.title || "Results"} className="py-1">
                  {section.title && (
                    <div className="px-4 py-1.5 text-[10px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
                      {section.title}
                    </div>
                  )}
                  {section.items.map(item => {
                    const globalIdx = filtered.indexOf(item);
                    const isSelected = globalIdx === selectedIndex;
                    const currentActiveId = activeSubTab || activePage;
                    const isActive = item.type === "page" && item.id === currentActiveId;
                    const isExecuting = runningAction === item.id;

                    return (
                      <button
                        key={item.id}
                        id={`palette-opt-${item.id}`}
                        type="button"
                        tabIndex={-1}
                        data-palette-item
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleExecute(item)}
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors duration-100 ${
                          isSelected ? "bg-accent/10" : "hover:bg-surface-hover"
                        } ${isActive ? "text-accent" : "text-text-secondary"}`}
                      >
                        <span className={`shrink-0 ${isSelected ? "text-accent" : "text-text-tertiary"}`}>
                          {isExecuting ? <Loader2 className="w-4 h-4 animate-spin text-accent" /> : item.icon}
                        </span>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-medium text-text-primary truncate">
                              {item.label}
                            </span>
                            {item.type === "action" && (
                              <span className="text-[9px] px-1.5 py-0.5 rounded bg-accent/15 text-accent font-semibold uppercase tracking-wider">
                                Action
                              </span>
                            )}
                          </div>
                          {item.description && (
                            <p className="text-[11px] text-text-tertiary truncate mt-0.5">
                              {item.description}
                            </p>
                          )}
                        </div>

                        {isActive && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-accent/10 text-accent font-medium flex items-center gap-1">
                            <Check className="w-2.5 h-2.5" /> active
                          </span>
                        )}

                        {item.shortcut && (
                          <kbd className="text-[10px] text-text-tertiary font-mono bg-surface px-1.5 py-0.5 rounded border border-border">
                            {item.shortcut}
                          </kbd>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {/* Footer Guide */}
          <div className="flex items-center justify-between px-4 py-2.5 border-t border-border bg-surface/20 text-[10px] text-text-tertiary">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <kbd className="bg-surface px-1 py-0.5 rounded border border-border font-mono">↑↓</kbd>
                navigate
              </span>
              <span className="flex items-center gap-1">
                <kbd className="bg-surface px-1 py-0.5 rounded border border-border font-mono">↵</kbd>
                select / run
              </span>
              <span className="flex items-center gap-1">
                <kbd className="bg-surface px-1 py-0.5 rounded border border-border font-mono">ctrl+tab</kbd>
                filter
              </span>
            </div>
            <div className="flex items-center gap-1 text-accent/80 font-medium">
              <Sparkles className="w-3 h-3" />
              <span>Type &gt; for instant actions</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
