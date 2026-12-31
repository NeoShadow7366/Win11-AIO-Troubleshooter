import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { Channel } from "@tauri-apps/api/core";
import { api } from "../api";
import { useAdmin } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import ConfirmDialog from "./ConfirmDialog";
import {
  ShieldCheck,
  Wrench,
  Wifi,
  RefreshCw,
  HardDrive,
  RefreshCcw,
  Trash2,
  Globe,
  Play,
  Square,
  Loader2,
  Copy,
  Check,
  X,
  Info,
  Zap,
  Search,
  Shield,
  Battery,
  Monitor,
  MemoryStick,
  FolderOpen,
  HeartPulse,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  SkipForward,
  CheckCircle2,
  Circle,
  Recycle,
  Terminal,
} from "lucide-react";
import type { CliOutput } from "../types";

type Category = "all" | "healthcare" | "repair" | "network" | "performance" | "security" | "diagnostics";

interface ToolDef {
  id: string;
  label: string;
  description: string;
  detailedInfo: string;
  commandPreview: string;
  durationLabel: string;
  icon: React.ReactNode;
  category: Exclude<Category, "all" | "healthcare">;
  needsAdmin: boolean;
  order: number; // Best-practice execution order within category
}

const CATEGORIES: { key: Category; label: string; icon: React.ReactNode }[] = [
  { key: "all", label: "All", icon: <Wrench className="w-3.5 h-3.5" /> },
  { key: "healthcare", label: "PC Healthcare", icon: <HeartPulse className="w-3.5 h-3.5" /> },
  { key: "repair", label: "System Repair", icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  { key: "network", label: "Network", icon: <Wifi className="w-3.5 h-3.5" /> },
  { key: "performance", label: "Performance", icon: <Zap className="w-3.5 h-3.5" /> },
  { key: "security", label: "Security & Policy", icon: <Shield className="w-3.5 h-3.5" /> },
  { key: "diagnostics", label: "Diagnostics", icon: <Search className="w-3.5 h-3.5" /> },
];

// Best-practice ordering:
// Repair: Restore Point → DISM → SFC → Check Disk → Component Cleanup
// Network: Flush DNS → Display DNS → Release/Renew → Reset IP → Reset Winsock → Restart Adapters
// Performance: Clear Temp → Disk Cleanup → Clear Update Cache → Defrag → Energy Report
// Security: Defender Scan → GP Update → View Credentials
// Diagnostics: System Info → DxDiag → Battery → WiFi → Memory Diag (restart!)

const TOOLS: ToolDef[] = [
  // ─── System Repair (ordered: safety → fix source → fix files → disk → cleanup) ───
  {
    id: "restore_point", label: "Create Restore Point", category: "repair", needsAdmin: true, order: 1,
    description: "Create a system restore point for safety",
    detailedInfo: "Always create a restore point before making major changes. Creates a snapshot you can revert to if something goes wrong. Run this FIRST before any repair operations. Requires System Protection to be enabled.",
    commandPreview: "Checkpoint-Computer -Description 'AIO Troubleshooter'",
    durationLabel: "~15s",
    icon: <RefreshCcw className="w-5 h-5" />,
  },
  {
    id: "dism", label: "DISM Repair", category: "repair", needsAdmin: true, order: 2,
    description: "Repair the Windows component store",
    detailedInfo: "DISM repairs the component store that SFC uses as its source for replacement files. Run this BEFORE SFC — if the source files are corrupt, SFC can't fix anything. Requires internet. Takes 15-30 minutes.",
    commandPreview: "DISM /Online /Cleanup-Image /RestoreHealth",
    durationLabel: "15–30m",
    icon: <Wrench className="w-5 h-5" />,
  },
  {
    id: "sfc", label: "SFC Scan", category: "repair", needsAdmin: true, order: 3,
    description: "Scan and repair protected system files",
    detailedInfo: "System File Checker scans and replaces corrupted system files. Run AFTER DISM Repair so SFC has clean source files to work with. Takes 10-15 minutes. Check results for 'found corrupt files' messages.",
    commandPreview: "sfc /scannow",
    durationLabel: "10–15m",
    icon: <ShieldCheck className="w-5 h-5" />,
  },
  {
    id: "chkdsk", label: "Check Disk", category: "repair", needsAdmin: true, order: 4,
    description: "Verify disk integrity and fix file system errors",
    detailedInfo: "Examines the file system for logical and physical errors. Run after SFC if you still have issues. For system drive (C:), schedules repair at next restart.",
    commandPreview: "chkdsk C: /f",
    durationLabel: "Schedules Reboot",
    icon: <HardDrive className="w-5 h-5" />,
  },
  {
    id: "component_cleanup", label: "Component Cleanup", category: "repair", needsAdmin: true, order: 5,
    description: "Clean up superseded Windows components",
    detailedInfo: "Removes previous versions of updated components to free space. Run LAST in repair sequence — after DISM and SFC have finished their work. Safe but cannot be undone.",
    commandPreview: "DISM /Online /Cleanup-Image /StartComponentCleanup",
    durationLabel: "5–15m",
    icon: <Trash2 className="w-5 h-5" />,
  },

  // ─── Network (ordered: least disruptive → most disruptive) ───
  {
    id: "flush_dns", label: "Flush DNS", category: "network", needsAdmin: true, order: 1,
    description: "Clear DNS resolver cache",
    detailedInfo: "Start here for DNS issues. Clears cached DNS entries, forcing fresh lookups. Instant and safe. Use when websites aren't loading or after changing DNS servers. May need browser restart.",
    commandPreview: "ipconfig /flushdns",
    durationLabel: "~2s",
    icon: <Wifi className="w-5 h-5" />,
  },
  {
    id: "display_dns", label: "Display DNS Cache", category: "network", needsAdmin: false, order: 2,
    description: "Show contents of the DNS resolver cache",
    detailedInfo: "Read-only diagnostic. Shows all cached DNS entries with hostnames, IPs, and TTL values. Use to verify DNS is resolving correctly or to check if a domain is cached. Safe to run anytime.",
    commandPreview: "ipconfig /displaydns",
    durationLabel: "~2s",
    icon: <Search className="w-5 h-5" />,
  },
  {
    id: "release_renew", label: "Release/Renew IP", category: "network", needsAdmin: false, order: 3,
    description: "Release and renew your IP address from DHCP",
    detailedInfo: "Try this if Flush DNS didn't help. Releases your DHCP lease and requests a new IP. Brief network interruption. Only works with DHCP (not static IPs). Useful for IP conflicts.",
    commandPreview: "ipconfig /release && ipconfig /renew",
    durationLabel: "~10s",
    icon: <RefreshCw className="w-5 h-5" />,
  },
  {
    id: "reset_ip", label: "Reset IP Stack", category: "network", needsAdmin: true, order: 4,
    description: "Reset TCP/IP stack to default",
    detailedInfo: "Escalate to this if Release/Renew didn't work. Resets TCP/IP by rewriting registry keys. Requires restart. You may need to reconfigure static IPs afterward.",
    commandPreview: "netsh int ip reset",
    durationLabel: "~5s · Reboot",
    icon: <Globe className="w-5 h-5" />,
  },
  {
    id: "reset_network", label: "Reset Winsock", category: "network", needsAdmin: true, order: 5,
    description: "Reset Winsock catalog to fix socket issues",
    detailedInfo: "Heavy-duty fix. Restores the Winsock catalog to default. Use as last resort for persistent network issues from corrupted configs or malware. Requires system restart.",
    commandPreview: "netsh winsock reset",
    durationLabel: "~5s · Reboot",
    icon: <RefreshCw className="w-5 h-5" />,
  },
  {
    id: "restart_adapters", label: "Restart Adapters", category: "network", needsAdmin: true, order: 6,
    description: "Restart all network adapters",
    detailedInfo: "Nuclear option — disables and re-enables all network adapters. Equivalent to unplugging everything. Try all other options first. Brief full network interruption.",
    commandPreview: "Get-NetAdapter | Restart-NetAdapter -Confirm:$false",
    durationLabel: "~15s · Drops link",
    icon: <RefreshCcw className="w-5 h-5" />,
  },

  // ─── Performance (ordered: quick wins → deeper cleanup → analysis) ───
  {
    id: "clear_temp", label: "Clear Temp Files", category: "performance", needsAdmin: false, order: 1,
    description: "Delete all files from the temp folder",
    detailedInfo: "Start here — fastest way to reclaim space. Removes all files from your TEMP folder. Shows how much space was freed. Files in use are skipped safely. Great for regular maintenance.",
    commandPreview: "Remove-Item $env:TEMP\\* -Recurse -Force",
    durationLabel: "~5s",
    icon: <FolderOpen className="w-5 h-5" />,
  },
  {
    id: "disk_cleanup", label: "Disk Cleanup", category: "performance", needsAdmin: false, order: 2,
    description: "Remove temporary files to free disk space",
    detailedInfo: "Broader than Clear Temp — also removes system cache, thumbnails, and other junk. The cleanup window may appear for selection review. Safe to run regularly.",
    commandPreview: "cleanmgr /sagerun:1",
    durationLabel: "1–3m",
    icon: <Trash2 className="w-5 h-5" />,
  },
  {
    id: "empty_recycle", label: "Empty Recycle Bin", category: "performance", needsAdmin: false, order: 2.5,
    description: "Permanently delete all items in the Recycle Bin",
    detailedInfo: "Empties the Recycle Bin for all drives. Shows how much space was freed. This cannot be undone — make sure you don't need anything in the bin before running.",
    commandPreview: "Clear-RecycleBin -Force",
    durationLabel: "~5s",
    icon: <Recycle className="w-5 h-5" />,
  },
  {
    id: "clear_wucache", label: "Clear Update Cache", category: "performance", needsAdmin: true, order: 3,
    description: "Clear Windows Update download cache",
    detailedInfo: "Stops Windows Update services, deletes downloaded update files, and restarts services. Fixes stuck updates and frees space. Updates re-download as needed.",
    commandPreview: "Stop-Service wuauserv; Remove-Item SoftwareDistribution\\Download\\*",
    durationLabel: "~20s",
    icon: <RefreshCw className="w-5 h-5" />,
  },
  {
    id: "defrag", label: "Defragment Drive", category: "performance", needsAdmin: true, order: 4,
    description: "Optimize and defragment the C: drive",
    detailedInfo: "Run after cleanup tools to optimize remaining data. For SSDs, performs TRIM instead of defrag. Duration varies by drive size and fragmentation level.",
    commandPreview: "defrag C: /U /V",
    durationLabel: "1–10m",
    icon: <HardDrive className="w-5 h-5" />,
  },
  {
    id: "power_report", label: "Energy Report", category: "performance", needsAdmin: true, order: 5,
    description: "Generate a detailed power efficiency report",
    detailedInfo: "Diagnostic tool — analyzes your system for 60 seconds and generates an HTML report identifying power issues. Great for laptops with battery drain. Report saved to Desktop.",
    commandPreview: "powercfg /energy /duration 60",
    durationLabel: "~60s",
    icon: <Zap className="w-5 h-5" />,
  },

  // ─── Security & Policy (ordered: scan → update → review) ───
  {
    id: "defender_scan", label: "Defender Quick Scan", category: "security", needsAdmin: false, order: 1,
    description: "Run a Windows Defender quick scan",
    detailedInfo: "Start with this. Quick malware scan of common threat locations. Takes a few minutes. Check Windows Security app for detailed results afterward.",
    commandPreview: "Start-MpScan -ScanType QuickScan",
    durationLabel: "1–3m",
    icon: <Shield className="w-5 h-5" />,
  },
  {
    id: "gpupdate", label: "GP Update", category: "security", needsAdmin: true, order: 2,
    description: "Force Group Policy refresh",
    detailedInfo: "Forces immediate refresh of Group Policy settings. Normally refreshes every 90 minutes. Run after GP changes or when troubleshooting policy issues. Completes in seconds.",
    commandPreview: "gpupdate /force",
    durationLabel: "~10s",
    icon: <RefreshCcw className="w-5 h-5" />,
  },
  {
    id: "clear_creds", label: "View Credentials", category: "security", needsAdmin: false, order: 3,
    description: "List cached Windows credentials",
    detailedInfo: "Review stored credentials in Windows Credential Manager. Shows saved passwords for network shares and services. Provides instructions for removing specific entries.",
    commandPreview: "cmdkey /list",
    durationLabel: "~2s",
    icon: <Search className="w-5 h-5" />,
  },

  // ─── Diagnostics (ordered: general → specific → destructive) ───
  {
    id: "systeminfo", label: "System Information", category: "diagnostics", needsAdmin: false, order: 1,
    description: "Display detailed system configuration",
    detailedInfo: "Comprehensive system overview including OS version, hardware, hotfixes, network config. Takes 10-30 seconds. Great starting point for any troubleshooting.",
    commandPreview: "systeminfo",
    durationLabel: "~15s",
    icon: <Monitor className="w-5 h-5" />,
  },
  {
    id: "dxdiag", label: "DirectX Diagnostics", category: "diagnostics", needsAdmin: false, order: 2,
    description: "Run DirectX diagnostic tool and save report",
    detailedInfo: "Generates a report of DirectX capabilities, display adapters, sound, and input devices. Useful for gaming and graphics issues. Report saved to Desktop.",
    commandPreview: "dxdiag /t Desktop\\DxDiag.txt",
    durationLabel: "~15s",
    icon: <Monitor className="w-5 h-5" />,
  },
  {
    id: "battery_report", label: "Battery Report", category: "diagnostics", needsAdmin: false, order: 3,
    description: "Generate a detailed battery health report",
    detailedInfo: "HTML report showing battery health, capacity history, and usage patterns. Essential for diagnosing battery drain on laptops. Only works on battery-powered devices.",
    commandPreview: "powercfg /batteryreport",
    durationLabel: "~5s",
    icon: <Battery className="w-5 h-5" />,
  },
  {
    id: "wifi_report", label: "WiFi Report", category: "diagnostics", needsAdmin: true, order: 4,
    description: "Generate a wireless network report",
    detailedInfo: "Detailed HTML report of WiFi history, disconnections, adapter info, and stats. Great for diagnosing intermittent WiFi issues. Report opens automatically.",
    commandPreview: "netsh wlan show wlanreport",
    durationLabel: "~10s",
    icon: <Wifi className="w-5 h-5" />,
  },
  {
    id: "mem_diag", label: "Memory Diagnostic", category: "diagnostics", needsAdmin: true, order: 5,
    description: "Schedule Windows Memory Diagnostic test",
    detailedInfo: "⚠️ Run LAST — your computer will RESTART. Comprehensive RAM test for hardware errors causing crashes/BSODs. Save all work before proceeding!",
    commandPreview: "mdsched.exe",
    durationLabel: "Reboot Req.",
    icon: <MemoryStick className="w-5 h-5" />,
  },
];

/* ─── PC Healthcare Routines (Quick Tune-Up vs Deep OS Repair) ─── */
interface HealthcareStep {
  toolId: string;
  reason: string;
}

type RoutineMode = "quick" | "deep";

const QUICK_TUNEUP_ROUTINE: HealthcareStep[] = [
  { toolId: "clear_temp", reason: "Reclaim disk space by removing temporary files" },
  { toolId: "flush_dns", reason: "Clear stale DNS resolver entries for clean connectivity" },
  { toolId: "defender_scan", reason: "Quick malware check across common startup & threat paths" },
  { toolId: "gpupdate", reason: "Refresh local & domain Group Policy rules" },
];

const DEEP_REPAIR_ROUTINE: HealthcareStep[] = [
  { toolId: "restore_point", reason: "Create a safety checkpoint before making OS changes" },
  { toolId: "defender_scan", reason: "Scan for malware that could be causing instability" },
  { toolId: "clear_temp", reason: "Free up disk space by removing temporary files" },
  { toolId: "disk_cleanup", reason: "Clean system caches and temporary update packages" },
  { toolId: "dism", reason: "Repair the Windows component store (15–30 min)" },
  { toolId: "sfc", reason: "Verify and repair protected OS files using repaired store (10–15 min)" },
  { toolId: "clear_wucache", reason: "Reset Windows Update download cache to clear stuck updates" },
  { toolId: "chkdsk", reason: "Verify disk integrity & schedule boot-time repair if C: is in use" },
];

interface OutputLine {
  id: number;
  type: "stdout" | "stderr" | "info";
  text: string;
}

export default function QuickTools() {
  const [runningTool, setRunningTool] = useState<string | null>(null);
  const runningToolRef = useRef<string | null>(null);
  const [output, setOutput] = useState<OutputLine[]>([]);
  const [copied, setCopied] = useState(false);
  const [expandedInfo, setExpandedInfo] = useState<string | null>(null);
  const [highlightedToolId, setHighlightedToolId] = useState<string | null>(null);
  const [activeCategory, setActiveCategory] = useState<Category>("all");
  const [search, setSearch] = useState("");
  const terminalRef = useRef<HTMLDivElement>(null);
  const nextLineIdRef = useRef(0);
  const activeRunIdRef = useRef(0);
  const cancelledRunIdRef = useRef(0);
  const pendingLinesRef = useRef<OutputLine[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const { isAdmin, promptAdmin } = useAdmin();
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;
  const promptAdminRef = useRef(promptAdmin);
  promptAdminRef.current = promptAdmin;
  const { intent, clearIntent } = useNavigationIntent();
  const lastIntentNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!intent || intent.nonce === lastIntentNonceRef.current) return;
    if (intent.targetPage && intent.targetPage !== "quicktools") return;
    if (intent.tab && intent.tab !== "quicktools") return;
    lastIntentNonceRef.current = intent.nonce;
    if (intent.query !== undefined) {
      setActiveCategory("all");
      setHealthcareActive(false);
      setSearch(intent.query);
    } else if (intent.toolId) {
      setActiveCategory("all");
      setHealthcareActive(false);
      setSearch("");
    }
    if (intent.toolId) {
      const targetId = intent.toolId;
      setExpandedInfo(targetId);
      setHighlightedToolId(targetId);
      if (typeof requestAnimationFrame !== "undefined") {
        requestAnimationFrame(() => {
          const el = document.getElementById(`tool-card-${targetId}`);
          el?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
        });
      }
    }
    clearIntent?.(intent.nonce);
  }, [intent, clearIntent]);

  const flushPendingLines = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (pendingLinesRef.current.length === 0) return;
    const batch = pendingLinesRef.current;
    pendingLinesRef.current = [];
    setOutput((prev) => {
      const next = [...prev, ...batch];
      return next.length > 1000 ? next.slice(-1000) : next;
    });
  }, []);

  const enqueueLine = useCallback((type: OutputLine["type"], text: string) => {
    pendingLinesRef.current.push({ id: ++nextLineIdRef.current, type, text });
    if (typeof requestAnimationFrame === "undefined") {
      flushPendingLines();
      return;
    }
    if (rafIdRef.current === null) {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        flushPendingLines();
      });
    }
  }, [flushPendingLines]);

  const appendImmediate = useCallback((...lines: Array<{ type: OutputLine["type"]; text: string }>) => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    const drained = pendingLinesRef.current;
    pendingLinesRef.current = [];
    const created = lines.map((l) => ({ id: ++nextLineIdRef.current, type: l.type, text: l.text }));
    setOutput((prev) => {
      const next = [...prev, ...drained, ...created];
      return next.length > 1000 ? next.slice(-1000) : next;
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  // Terminal resize & collapse state (lifted from TerminalPanel so the handle can sit between sections)
  const [terminalHeight, setTerminalHeight] = useState(200);
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      dragCleanupRef.current = null;
    };
  }, []);

  const handleResizeMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    dragCleanupRef.current?.();
    dragRef.current = { startY: e.clientY, startHeight: terminalHeight };

    const handleMouseMove = (e: MouseEvent) => {
      if (!dragRef.current) return;
      // Dragging DOWN (positive delta) = terminal shrinks; UP = terminal grows
      const delta = e.clientY - dragRef.current.startY;
      const newHeight = Math.max(120, Math.min(window.innerHeight * 0.38, dragRef.current.startHeight - delta));
      setTerminalHeight(newHeight);
    };

    const cleanup = () => {
      dragRef.current = null;
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("mouseup", cleanup);
      if (dragCleanupRef.current === cleanup) {
        dragCleanupRef.current = null;
      }
    };

    dragCleanupRef.current = cleanup;
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("mouseup", cleanup);
  }, [terminalHeight]);

  // Confirmation dialog state
  const [confirmTool, setConfirmTool] = useState<{ tool: ToolDef; onComplete?: () => void } | null>(null);

  const DESTRUCTIVE_TOOLS: Record<string, { title: string; message: string; variant: "danger" | "warning" }> = {
    empty_recycle: {
      title: "Empty Recycle Bin",
      message: "This will permanently delete all items in the Recycle Bin across all drives. This action cannot be undone.",
      variant: "danger",
    },
    clear_wucache: {
      title: "Clear Update Cache",
      message: "This will stop Windows Update services, delete all cached update files, and restart services. Updates will re-download when needed.",
      variant: "warning",
    },
    component_cleanup: {
      title: "Component Cleanup",
      message: "This removes superseded Windows components to free disk space. This operation cannot be undone.",
      variant: "warning",
    },
    chkdsk: {
      title: "Schedule Check Disk (chkdsk C: /f)",
      message: "Because C: is the active OS volume, `chkdsk C: /f` schedules an offline file system check and repair for the next Windows restart.",
      variant: "warning",
    },
    reset_ip: {
      title: "Reset TCP/IP Stack",
      message: "This rewrites TCP/IP registry settings (`netsh int ip reset`). Static IP configurations may need to be re-entered and a reboot is required to complete the reset.",
      variant: "warning",
    },
    reset_network: {
      title: "Reset Winsock Catalog",
      message: "This resets the Windows Sockets catalog (`netsh winsock reset`) to factory defaults. VPN/proxy LSP hooks may require reinstallation and a system restart is required.",
      variant: "warning",
    },
    restart_adapters: {
      title: "Restart All Network Adapters",
      message: "This will temporarily disable and re-enable every network adapter (`Restart-NetAdapter -Name *`), dropping active downloads, SSH sessions, and VPN connections.",
      variant: "danger",
    },
    mem_diag: {
      title: "Memory Diagnostic",
      message: "This will schedule a memory test and RESTART your computer immediately. Save all your work before proceeding!",
      variant: "danger",
    },
  };

  // Healthcare routine state
  const [routineMode, setRoutineMode] = useState<RoutineMode>("quick");
  const activeRoutine = routineMode === "quick" ? QUICK_TUNEUP_ROUTINE : DEEP_REPAIR_ROUTINE;
  const activeRoutineRef = useRef(activeRoutine);
  activeRoutineRef.current = activeRoutine;
  const [healthcareActive, setHealthcareActive] = useState(false);
  const [unattendedRunning, setUnattendedRunning] = useState(false);
  const unattendedActiveRef = useRef(false);
  const [healthcareStep, setHealthcareStep] = useState(0);
  const [completedSteps, setCompletedSteps] = useState<Set<number>>(new Set());
  const [skippedSteps, setSkippedSteps] = useState<Set<number>>(new Set());
  const skippedStepsRef = useRef<Set<number>>(new Set());
  skippedStepsRef.current = skippedSteps;

  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [output]);

  const runTool = useCallback(async (toolId: string, onComplete?: () => void, skipConfirm = false) => {
    if (runningToolRef.current) return;

    const tool = TOOLS.find((t) => t.id === toolId);
    if (tool?.needsAdmin && !isAdminRef.current) {
      promptAdminRef.current();
      return;
    }

    // Check if tool needs confirmation (skip when called from onConfirm handler or unattended routine)
    const destructiveConfig = DESTRUCTIVE_TOOLS[toolId];
    if (destructiveConfig && !skipConfirm) {
      setConfirmTool({ tool: tool!, onComplete });
      return;
    }

    const runId = ++activeRunIdRef.current;
    runningToolRef.current = toolId;
    setRunningTool(toolId);
    appendImmediate({ type: "info", text: `\n▸ Running ${tool?.label || toolId}...` });

    try {
      const onOutput = new Channel<CliOutput>();
      onOutput.onmessage = (msg: CliOutput) => {
        if (cancelledRunIdRef.current === runId || activeRunIdRef.current !== runId) {
          return;
        }
        switch (msg.type) {
          case "Stdout":
            enqueueLine("stdout", msg.line);
            break;
          case "Stderr":
            enqueueLine("stderr", msg.line);
            break;
          case "Complete":
            appendImmediate({ type: "info", text: `✓ Process exited with code ${msg.exit_code}` });
            runningToolRef.current = null;
            setRunningTool(null);
            onComplete?.();
            break;
          case "Error":
            appendImmediate({ type: "stderr", text: `Error: ${msg.message}` });
            runningToolRef.current = null;
            setRunningTool(null);
            onComplete?.();
            break;
        }
      };
      await api.maintenance.runCliTool(toolId, onOutput);
    } catch (err) {
      if (cancelledRunIdRef.current === runId || activeRunIdRef.current !== runId) {
        return;
      }
      appendImmediate({ type: "stderr", text: `Failed to start: ${err}` });
      runningToolRef.current = null;
      setRunningTool(null);
      onComplete?.();
    }
  }, [appendImmediate, enqueueLine]);

  const cancelRunningTool = useCallback(async () => {
    if (!runningToolRef.current) return;
    unattendedActiveRef.current = false;
    setUnattendedRunning(false);
    cancelledRunIdRef.current = activeRunIdRef.current;
    runningToolRef.current = null;
    setRunningTool(null);
    try {
      const msg = await api.maintenance.cancelCliTool();
      appendImmediate({ type: "info", text: `⏹ ${msg || "Tool execution cancelled by user"}` });
    } catch (err) {
      appendImmediate({ type: "stderr", text: `Cancel failed: ${err instanceof Error ? err.message : String(err)}` });
    }
  }, [appendImmediate]);

  const executeUnattendedStep = useCallback((startIdx: number) => {
    const routine = activeRoutineRef.current;
    let idx = startIdx;
    while (idx < routine.length && skippedStepsRef.current.has(idx)) {
      idx++;
    }
    if (!unattendedActiveRef.current) return;
    if (idx >= routine.length) {
      unattendedActiveRef.current = false;
      setUnattendedRunning(false);
      setHealthcareActive(false);
      appendImmediate(
        { type: "info", text: "\n━━━ PC Healthcare Routine Complete! ━━━" },
        { type: "info", text: "✓ All steps finished. Your system should be in better shape." },
      );
      return;
    }

    const step = routine[idx];
    const tool = TOOLS.find((t) => t.id === step.toolId);
    if (tool?.needsAdmin && !isAdminRef.current) {
      unattendedActiveRef.current = false;
      setUnattendedRunning(false);
      setHealthcareStep(idx);
      promptAdminRef.current();
      return;
    }

    setHealthcareStep(idx);
    runTool(
      step.toolId,
      () => {
        if (!unattendedActiveRef.current) return;
        setCompletedSteps((prev) => new Set(prev).add(idx));
        executeUnattendedStep(idx + 1);
      },
      true
    );
  }, [appendImmediate, runTool]);

  const startUnattendedHealthcare = () => {
    if (runningToolRef.current) return;
    const startingFresh = !healthcareActive;
    const startIdx = startingFresh ? 0 : healthcareStep;

    if (startingFresh) {
      setCompletedSteps(new Set());
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      pendingLinesRef.current = [];
      const modeLabel = routineMode === "quick" ? "Quick Tune-Up (~60s)" : "Deep OS Repair (25–45m)";
      setOutput([
        { id: ++nextLineIdRef.current, type: "info", text: `━━━ PC Healthcare (${modeLabel}) — Unattended Run Started ━━━` },
        { id: ++nextLineIdRef.current, type: "info", text: `Executing all non-skipped steps sequentially...\n` },
      ]);
    } else {
      appendImmediate({ type: "info", text: `\n▸ Continuing remaining steps unattended...` });
    }

    setActiveCategory("healthcare");
    setHealthcareActive(true);
    unattendedActiveRef.current = true;
    setUnattendedRunning(true);
    executeUnattendedStep(startIdx);
  };

  const stopHealthcareRoutine = async () => {
    unattendedActiveRef.current = false;
    setUnattendedRunning(false);
    setHealthcareActive(false);
    if (runningToolRef.current) {
      await cancelRunningTool();
    } else {
      appendImmediate({ type: "info", text: "⏹ Routine stopped by user" });
    }
  };

  const startHealthcare = () => {
    unattendedActiveRef.current = false;
    setUnattendedRunning(false);
    setHealthcareActive(true);
    setHealthcareStep(0);
    setCompletedSteps(new Set());
    setSkippedSteps(new Set());
    skippedStepsRef.current = new Set();
    setActiveCategory("healthcare");
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingLinesRef.current = [];
    const modeLabel = routineMode === "quick" ? "Quick Tune-Up (~60s)" : "Deep OS Repair (25–45m)";
    setOutput([
      { id: ++nextLineIdRef.current, type: "info", text: `━━━ PC Healthcare (${modeLabel}) Started ━━━` },
      { id: ++nextLineIdRef.current, type: "info", text: `${activeRoutine.length} steps to complete. Run each step in order for best results.\n` },
    ]);
  };

  const runHealthcareStep = () => {
    const step = activeRoutine[healthcareStep];
    if (!step) return;
    runTool(step.toolId, () => {
      setCompletedSteps((prev) => new Set(prev).add(healthcareStep));
      if (healthcareStep < activeRoutine.length - 1) {
        setHealthcareStep(healthcareStep + 1);
      } else {
        appendImmediate(
          { type: "info", text: "\n━━━ PC Healthcare Routine Complete! ━━━" },
          { type: "info", text: "✓ All steps finished. Your system should be in better shape." },
        );
        setHealthcareActive(false);
      }
    });
  };

  const skipHealthcareStep = () => {
    const step = activeRoutine[healthcareStep];
    const tool = TOOLS.find((t) => t.id === step.toolId);
    const nextSkipped = new Set(skippedStepsRef.current).add(healthcareStep);
    skippedStepsRef.current = nextSkipped;
    setSkippedSteps(nextSkipped);
    appendImmediate({ type: "info", text: `⏭ Skipped: ${tool?.label}` });
    if (healthcareStep < activeRoutine.length - 1) {
      setHealthcareStep(healthcareStep + 1);
    } else {
      appendImmediate({ type: "info", text: "\n━━━ PC Healthcare Routine Complete! ━━━" });
      setHealthcareActive(false);
    }
  };

  const clearTerminal = () => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    pendingLinesRef.current = [];
    setOutput([]);
  };

  const copyOutput = async () => {
    const text = output.map((l) => l.text).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard may fail */ }
  };

  const toggleInfo = (toolId: string) => {
    setExpandedInfo((prev) => (prev === toolId ? null : toolId));
  };

  const filteredTools = useMemo(() => {
    let list =
      activeCategory === "all" || activeCategory === "healthcare"
        ? TOOLS
        : TOOLS.filter((t) => t.category === activeCategory);

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (t) =>
          t.label.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.commandPreview.toLowerCase().includes(q) ||
          t.id.toLowerCase().includes(q)
      );
    }
    return list;
  }, [activeCategory, search]);

  return (
    <>
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Category Tabs & Search Bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {CATEGORIES.map(({ key, label, icon }) => (
            <button
              key={key}
              onClick={() => {
                setActiveCategory(key);
                if (key !== "healthcare") setHealthcareActive(false);
              }}
              className={`flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                         transition-all duration-200 border
                         ${key === "healthcare"
                           ? activeCategory === key
                             ? "border-success/40 bg-success/15 text-success"
                             : "border-success/20 bg-success/[0.05] text-success/60 hover:text-success hover:bg-success/10"
                           : activeCategory === key
                             ? "border-accent/30 bg-accent/15 text-accent"
                             : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                         }`}
            >
              {icon}
              {label}
              {key !== "all" && key !== "healthcare" && (
                <span className="text-[10px] opacity-50 ml-0.5">
                  {TOOLS.filter((t) => t.category === key).length}
                </span>
              )}
            </button>
          ))}
        </div>

        <div className="relative min-w-[200px] max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools..."
            className="glass-input w-full h-8 pl-8 pr-3 text-[12px]"
          />
        </div>
      </div>

      {/* Healthcare Routine Panel */}
      {activeCategory === "healthcare" && (
        <div className="glass-panel p-4 border-success/20 animate-fade-in">
          <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-success/15">
                <HeartPulse className="w-4 h-4 text-success" />
              </div>
              <div>
                <h3 className="text-[13px] font-semibold text-text-primary">PC Healthcare Routine</h3>
                <p className="text-[11px] text-text-tertiary">
                  {healthcareActive
                    ? `Step ${healthcareStep + 1} of ${activeRoutine.length}`
                    : routineMode === "quick"
                      ? "Fast, safe everyday maintenance (~60 seconds, no reboot)"
                      : "Full Windows image & file system repair sequence (25–45 minutes)"
                  }
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              {!healthcareActive && (
                <div className="flex items-center gap-1 bg-surface p-0.5 rounded-lg border border-border">
                  <button
                    type="button"
                    onClick={() => {
                      setRoutineMode("quick");
                      setCompletedSteps(new Set());
                      setSkippedSteps(new Set());
                      skippedStepsRef.current = new Set();
                    }}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-all ${
                      routineMode === "quick"
                        ? "bg-success/15 text-success border border-success/30"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    Quick Tune-Up (~60s)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRoutineMode("deep");
                      setCompletedSteps(new Set());
                      setSkippedSteps(new Set());
                      skippedStepsRef.current = new Set();
                    }}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium transition-all ${
                      routineMode === "deep"
                        ? "bg-warning/15 text-warning border border-warning/30"
                        : "text-text-secondary hover:text-text-primary"
                    }`}
                  >
                    Deep OS Repair (25–45m)
                  </button>
                </div>
              )}
              {!healthcareActive && (
                <button
                  type="button"
                  onClick={startHealthcare}
                  disabled={runningTool !== null}
                  className="flex items-center gap-2 h-8 px-4 rounded-lg text-[12px] font-semibold
                             bg-success text-on-accent hover:bg-success/90 disabled:opacity-40
                             transition-all duration-200"
                >
                  <HeartPulse className="w-3.5 h-3.5" />
                  Start Routine
                </button>
              )}
              {!unattendedRunning && (
                <button
                  type="button"
                  onClick={startUnattendedHealthcare}
                  disabled={runningTool !== null}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-semibold
                             bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-40
                             transition-all duration-200"
                >
                  <Play className="w-3.5 h-3.5" />
                  Run All Unattended
                </button>
              )}
              {(unattendedRunning || healthcareActive) && (
                <button
                  type="button"
                  onClick={stopHealthcareRoutine}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-semibold
                             bg-danger/15 text-danger border border-danger/30 hover:bg-danger/25
                             transition-all duration-200"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop Routine
                </button>
              )}
            </div>
          </div>

          {/* Step List */}
          <div className="flex flex-col gap-1">
            {activeRoutine.map((step, i) => {
              const tool = TOOLS.find((t) => t.id === step.toolId);
              const isComplete = completedSteps.has(i);
              const isSkipped = skippedSteps.has(i);
              const isCurrent = healthcareActive && i === healthcareStep;
              const isRunning = runningTool === step.toolId;
              const isPending = healthcareActive && i > healthcareStep;

              return (
                <div
                  key={i}
                  className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-200
                             ${isCurrent ? "bg-surface-hover border border-accent/20" : ""}
                             ${isComplete ? "opacity-60" : ""}
                             ${isSkipped ? "opacity-30" : ""}
                             ${isPending ? "opacity-40" : ""}`}
                >
                  {/* Step indicator */}
                  <div className="w-5 flex justify-center shrink-0">
                    {isComplete ? (
                      <CheckCircle2 className="w-4 h-4 text-success" />
                    ) : isSkipped ? (
                      <SkipForward className="w-4 h-4 text-text-tertiary" />
                    ) : isRunning ? (
                      <Loader2 className="w-4 h-4 text-accent animate-spin" />
                    ) : isCurrent ? (
                      <ChevronRight className="w-4 h-4 text-accent" />
                    ) : (
                      <Circle className="w-3.5 h-3.5 text-text-tertiary" />
                    )}
                  </div>

                  {/* Step info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className={`text-[12px] font-medium ${isCurrent ? "text-text-primary" : "text-text-secondary"}`}>
                        {i + 1}. {tool?.label}
                      </span>
                      {tool?.needsAdmin && (
                        <span className="text-[9px] text-warning/85 font-semibold uppercase">Admin</span>
                      )}
                    </div>
                    <span className="text-[11px] text-text-tertiary truncate block">{step.reason}</span>
                  </div>

                  {/* Action buttons for current step */}
                  {isCurrent && !isRunning && !unattendedRunning && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={skipHealthcareStep}
                        className="flex items-center gap-1 h-6 px-2.5 rounded text-[10px] font-medium
                                   text-text-tertiary hover:text-text-secondary border border-border
                                   hover:bg-surface-hover transition-all"
                      >
                        <SkipForward className="w-3 h-3" />
                        Skip
                      </button>
                      <button
                        onClick={runHealthcareStep}
                        className="flex items-center gap-1 h-6 px-3 rounded text-[10px] font-semibold
                                   bg-accent text-on-accent hover:bg-accent-hover transition-all"
                      >
                        <Play className="w-3 h-3" />
                        Run
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Tool Grid */}
      {activeCategory !== "healthcare" && (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3 overflow-y-auto flex-1 min-h-[140px]">
          {filteredTools.map((tool) => {
            const isRunning = runningTool === tool.id;
            const disabled = runningTool !== null && !isRunning;
            const isInfoExpanded = expandedInfo === tool.id;
            const isHighlighted = highlightedToolId === tool.id;
            return (
              <div
                key={tool.id}
                id={`tool-card-${tool.id}`}
                className={`glass-panel flex flex-col gap-2.5 p-3.5
                           transition-all duration-300 group
                           ${isRunning ? "border-accent/30 bg-accent/[0.04]" : ""}
                           ${isHighlighted ? "ring-1 ring-accent border-accent/40 bg-accent/[0.04]" : ""}
                           ${disabled ? "opacity-50" : "hover:bg-surface-hover"}`}
              >
                <div className="flex items-center justify-between">
                  <div className={`flex items-center justify-center w-8 h-8 rounded-lg
                                  transition-colors duration-300
                                  ${isRunning
                                    ? "bg-accent/20 text-accent"
                                    : "bg-surface-hover text-text-secondary group-hover:text-text-primary"
                                  }`}>
                    {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : tool.icon}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-[9.5px] font-mono text-text-tertiary px-1.5 py-0.5 rounded bg-surface border border-border">
                      {tool.durationLabel}
                    </span>
                    {tool.needsAdmin && (
                      <span className="text-[9px] text-warning/85 font-semibold uppercase" title="Requires admin">
                        Admin
                      </span>
                    )}
                    <button
                      onClick={() => toggleInfo(tool.id)}
                      aria-label={`Show details for ${tool.label}`}
                      aria-expanded={isInfoExpanded}
                      className={`flex items-center justify-center w-6 h-6 rounded-md
                                 transition-all duration-200
                                 ${isInfoExpanded
                                   ? "text-accent bg-accent/10"
                                   : "text-text-tertiary hover:text-text-secondary hover:bg-surface-hover"
                                 }`}
                      title="Show details"
                    >
                      <Info className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div>
                  <h3 className="text-[12.5px] font-semibold text-text-primary mb-0.5">{tool.label}</h3>
                  <p className="text-[11px] text-text-tertiary leading-relaxed line-clamp-2">{tool.description}</p>
                  <code
                    className="mt-1.5 text-[10px] font-mono text-accent/75 bg-surface px-1.5 py-0.5 rounded border border-border/70 truncate block"
                    title={tool.commandPreview}
                  >
                    {tool.commandPreview}
                  </code>
                </div>

                {isInfoExpanded && (
                  <div className="bg-surface rounded-lg px-3 py-2 border border-border animate-fade-in">
                    <p className="text-[11px] text-text-secondary leading-relaxed">{tool.detailedInfo}</p>
                  </div>
                )}

                <button
                  id={`run-${tool.id}`}
                  onClick={() => runTool(tool.id)}
                  disabled={disabled || isRunning}
                  className={`flex items-center justify-center gap-1.5 h-7 w-full rounded-lg
                             text-[11px] font-semibold transition-all duration-200
                             ${isRunning
                               ? "bg-accent/20 text-accent cursor-wait"
                               : "bg-surface-hover text-text-secondary hover:bg-accent/15 hover:text-accent border border-surface-hover hover:border-accent/30"
                             }
                             disabled:cursor-not-allowed`}
                >
                  {isRunning ? (
                    <><Loader2 className="w-3 h-3 animate-spin" /> Running...</>
                  ) : (
                    <><Play className="w-3 h-3" /> Run</>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Resize handle — sits between tools content and terminal as a divider */}
      {!terminalCollapsed && (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize terminal output"
          aria-valuenow={Math.round(terminalHeight)}
          aria-valuemin={120}
          aria-valuemax={Math.round((typeof window !== "undefined" ? window.innerHeight : 900) * 0.38)}
          tabIndex={0}
          className="terminal-resize-handle"
          onMouseDown={handleResizeMouseDown}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              setTerminalHeight((h) => Math.min(window.innerHeight * 0.38, h + 24));
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setTerminalHeight((h) => Math.max(120, h - 24));
            }
          }}
        />
      )}

      {/* Terminal Output */}
      <TerminalPanel
        output={output}
        terminalRef={terminalRef}
        copied={copied}
        runningTool={runningTool}
        height={terminalHeight}
        collapsed={terminalCollapsed}
        onToggleCollapse={() => setTerminalCollapsed((prev) => !prev)}
        onCopy={copyOutput}
        onClear={clearTerminal}
        onCancel={cancelRunningTool}
      />
    </div>

    {/* Destructive Action Confirmation */}
    {confirmTool && DESTRUCTIVE_TOOLS[confirmTool.tool.id] && (
      <ConfirmDialog
        open={true}
        title={DESTRUCTIVE_TOOLS[confirmTool.tool.id].title}
        message={DESTRUCTIVE_TOOLS[confirmTool.tool.id].message}
        confirmLabel="Proceed"
        variant={DESTRUCTIVE_TOOLS[confirmTool.tool.id].variant}
        onCancel={() => setConfirmTool(null)}
        onConfirm={() => {
          const { tool, onComplete } = confirmTool;
          setConfirmTool(null);
          runTool(tool.id, onComplete, true);
        }}
      />
    )}
    </>
  );
}

/* ─── Terminal Panel (display only — resize is handled by parent) ─── */
function TerminalPanel({
  output,
  terminalRef,
  copied,
  runningTool,
  height,
  collapsed,
  onToggleCollapse,
  onCopy,
  onClear,
  onCancel,
}: {
  output: OutputLine[];
  terminalRef: React.RefObject<HTMLDivElement | null>;
  copied: boolean;
  runningTool: string | null;
  height: number;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onCopy: () => void;
  onClear: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className={`flex flex-col glass-panel overflow-hidden shrink-0 ${collapsed ? "" : "max-h-[38vh]"}`}
      style={collapsed ? undefined : { height }}
    >

      {/* Terminal header */}
      <div className={`flex items-center justify-between px-4 h-9 ${collapsed ? "" : "border-b border-border"}
                       bg-surface shrink-0`}>
        <div className="flex items-center gap-2">
          <Terminal className="w-3.5 h-3.5 text-accent shrink-0" />
          <span className="text-[11px] text-text-tertiary font-mono">Terminal Output</span>
          {runningTool && (
            <span className="text-[10px] text-accent font-medium ml-2 flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              Running...
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {runningTool && (
            <button
              type="button"
              onClick={onCancel}
              className="flex items-center gap-1 h-6 px-2.5 rounded text-[10px] font-semibold
                         bg-danger/15 text-danger border border-danger/30 hover:bg-danger/25 transition-all duration-200 mr-1"
              title="Stop running command"
            >
              <Square className="w-2.5 h-2.5 fill-current" />
              Stop
            </button>
          )}
          <button
            type="button"
            onClick={onCopy}
            className="flex items-center gap-1 h-6 px-2 rounded text-[10px] font-medium
                       text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all duration-200">
            {copied ? <><Check className="w-3 h-3 text-success" /><span className="text-success">Copied</span></> : <><Copy className="w-3 h-3" />Copy</>}
          </button>
          <button
            type="button"
            onClick={onClear}
            className="flex items-center gap-1 h-6 px-2 rounded text-[10px] font-medium
                       text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all duration-200">
            <X className="w-3 h-3" />Clear
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Expand terminal output" : "Minimize terminal output"}
            title={collapsed ? "Expand terminal" : "Minimize terminal"}
            className="flex items-center gap-1 h-6 px-2 rounded text-[10px] font-medium
                       text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all duration-200"
          >
            {collapsed ? (
              <>
                <ChevronUp className="w-3 h-3" />
                Expand
              </>
            ) : (
              <>
                <ChevronDown className="w-3 h-3" />
                Minimize
              </>
            )}
          </button>
        </div>
      </div>

      <div
        ref={terminalRef as React.RefObject<HTMLDivElement>}
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Terminal output"
        className={collapsed ? "hidden" : "flex-1 overflow-y-auto p-4 bg-[var(--color-terminal-bg)]"}
      >
        {output.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <span className="text-[12px] text-text-tertiary font-mono">
              Select a tool and click Run to begin...
            </span>
          </div>
        ) : (
          <pre className="terminal-output whitespace-pre-wrap break-words">
            {output.map((line) => (
              <div key={line.id} className={line.type === "stderr" ? "stderr" : line.type === "info" ? "info" : "stdout"}>
                {line.text}
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}
