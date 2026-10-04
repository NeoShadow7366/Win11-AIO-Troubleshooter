import { useState, useMemo } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import {
  Search,
  ShieldAlert,
  ExternalLink,
  Loader2,
  Monitor,
  Wrench,
  Network,
  Lock,
  ScrollText,
  Settings2,
  Cpu,
  HardDrive,
  Wifi,
  Key,
  BarChart2,
  Activity,
  CircuitBoard,
  RefreshCw,
  Database,
  MemoryStick,
  Globe,
  FileSearch,
  AlertTriangle,
  CalendarClock,
  Users,
  Server,
  Bug,
  ScanEye,
  Layers,
  Gauge,
  HardDriveDownload,
  ShieldCheck,
  FileText,
} from "lucide-react";
import type { ReactNode } from "react";

type Category =
  | "all"
  | "sysinfo"
  | "repair"
  | "network"
  | "security"
  | "events"
  | "admin";

interface OsTool {
  id: string;
  label: string;
  description: string;
  longDesc: string;
  icon: ReactNode;
  category: Exclude<Category, "all">;
  needsAdmin: boolean;
  requiresRestart?: boolean;
}

const CATEGORIES: { key: Category; label: string; icon: ReactNode }[] = [
  { key: "all",      label: "All Tools",            icon: <Layers className="w-3.5 h-3.5" /> },
  { key: "sysinfo",  label: "System Info",          icon: <Monitor className="w-3.5 h-3.5" /> },
  { key: "repair",   label: "Repair & Maintenance", icon: <Wrench className="w-3.5 h-3.5" /> },
  { key: "network",  label: "Network",              icon: <Network className="w-3.5 h-3.5" /> },
  { key: "security", label: "Security & Policy",    icon: <Lock className="w-3.5 h-3.5" /> },
  { key: "events",   label: "Events & Diagnostics", icon: <ScrollText className="w-3.5 h-3.5" /> },
  { key: "admin",    label: "Administration",       icon: <Settings2 className="w-3.5 h-3.5" /> },
];

const TOOLS: OsTool[] = [
  // System Information
  {
    id: "msinfo32", label: "System Information", category: "sysinfo", needsAdmin: false,
    icon: <Monitor className="w-5 h-5" />,
    description: "Full hardware & software inventory",
    longDesc: "Displays a comprehensive report covering OS version, BIOS, CPU, RAM, drives, and installed components. Great starting point for any support ticket.",
  },
  {
    id: "dxdiag", label: "DirectX Diagnostic", category: "sysinfo", needsAdmin: false,
    icon: <Gauge className="w-5 h-5" />,
    description: "Graphics, audio & input diagnostics",
    longDesc: "Tests DirectX components and reports display adapter details, audio devices, and input device information. Useful for gaming and multimedia troubleshooting.",
  },
  {
    id: "msconfig", label: "System Configuration", category: "sysinfo", needsAdmin: false,
    icon: <Settings2 className="w-5 h-5" />,
    description: "Boot options, startup, and services",
    longDesc: "Configure Windows startup mode (Normal/Diagnostic/Selective), manage boot entries, and quickly toggle startup programs and services.",
  },
  {
    id: "resmon", label: "Resource Monitor", category: "sysinfo", needsAdmin: false,
    icon: <Activity className="w-5 h-5" />,
    description: "Real-time per-process resource usage",
    longDesc: "Shows live CPU, memory, disk, and network usage broken down by process. Far more detailed than Task Manager — ideal for pinpointing resource hogs.",
  },
  {
    id: "perfmon", label: "Performance Monitor", category: "sysinfo", needsAdmin: false,
    icon: <BarChart2 className="w-5 h-5" />,
    description: "Performance counters & data collector sets",
    longDesc: "Advanced monitoring with hundreds of performance counters. Create data collector sets to log metrics over time and generate built-in system diagnostics reports.",
  },
  {
    id: "taskmgr", label: "Task Manager", category: "sysinfo", needsAdmin: false,
    icon: <Cpu className="w-5 h-5" />,
    description: "Processes, performance & startup apps",
    longDesc: "The classic Windows task manager. View running processes, CPU/RAM/GPU graphs, manage startup apps, and get app history. Quick and familiar.",
  },
  {
    id: "devmgmt", label: "Device Manager", category: "sysinfo", needsAdmin: true,
    icon: <CircuitBoard className="w-5 h-5" />,
    description: "Hardware devices & driver status",
    longDesc: "View all detected hardware, check for driver errors (yellow !, red X), update or rollback drivers, and enable/disable devices. Essential for hardware troubleshooting.",
  },
  // Repair & Maintenance
  {
    id: "cleanmgr", label: "Disk Cleanup", category: "repair", needsAdmin: false,
    icon: <HardDriveDownload className="w-5 h-5" />,
    description: "Free up disk space from temp files",
    longDesc: "Scans for and removes temporary files, log files, thumbnails, and Windows Update cleanup files. Run with 'Clean up system files' for the deepest clean.",
  },
  {
    id: "dfrgui", label: "Defragment & Optimize Drives", category: "repair", needsAdmin: true,
    icon: <HardDrive className="w-5 h-5" />,
    description: "Defrag HDDs / TRIM SSDs",
    longDesc: "Analyzes drive fragmentation and optimizes drives. Automatically uses defrag for HDDs and TRIM/retrim for SSDs. Can configure automatic optimization schedules.",
  },
  {
    id: "mdsched", label: "Windows Memory Diagnostic", category: "repair", needsAdmin: false, requiresRestart: true,
    icon: <MemoryStick className="w-5 h-5" />,
    description: "Test RAM on next restart",
    longDesc: "Schedules a memory test to run on the next reboot. Tests RAM for errors using standard and extended test modes. Results are shown after Windows restarts.",
  },
  {
    id: "perfmon_rel", label: "Reliability Monitor", category: "repair", needsAdmin: false,
    icon: <RefreshCw className="w-5 h-5" />,
    description: "Stability index & failure timeline",
    longDesc: "Shows a rolling 30-day stability index chart with icons for application crashes, Windows failures, and warnings. Click any day to see detailed failure reports.",
  },
  {
    id: "rstrui", label: "System Restore", category: "repair", needsAdmin: true,
    icon: <Database className="w-5 h-5" />,
    description: "Restore system to a previous state",
    longDesc: "Roll back system files, registry, and installed programs to an earlier restore point. Does not affect personal files. Useful after a bad driver or update install.",
  },
  {
    id: "winupdate", label: "Windows Update", category: "repair", needsAdmin: false,
    icon: <RefreshCw className="w-5 h-5" />,
    description: "Check & install Windows updates",
    longDesc: "Opens the Windows Update settings page. Check for available updates, install patches, and configure update behavior (active hours, pause periods).",
  },
  // Network
  {
    id: "ncpa", label: "Network Connections", category: "network", needsAdmin: false,
    icon: <Network className="w-5 h-5" />,
    description: "View & manage network adapters",
    longDesc: "Classic Control Panel view of all network adapters. Right-click an adapter to configure IP, DNS, and adapter properties. Enable, disable, or bridge connections.",
  },
  {
    id: "wf_msc", label: "Windows Firewall (Advanced)", category: "network", needsAdmin: true,
    icon: <ShieldCheck className="w-5 h-5" />,
    description: "Inbound & outbound firewall rules",
    longDesc: "Full Windows Defender Firewall management console. Create, modify, and delete inbound/outbound rules, configure connection security rules, and monitor active filters.",
  },
  {
    id: "inetcpl", label: "Internet Options", category: "network", needsAdmin: false,
    icon: <Globe className="w-5 h-5" />,
    description: "Proxy, security zones & TLS settings",
    longDesc: "Legacy Internet Options dialog. Configure proxy settings, trusted sites, TLS/SSL versions, certificate management, and LAN settings used by many applications.",
  },
  {
    id: "net_diag", label: "Network Diagnostics", category: "network", needsAdmin: false,
    icon: <Wifi className="w-5 h-5" />,
    description: "Automated adapter troubleshooter",
    longDesc: "Runs Windows built-in network adapter troubleshooter. Automatically detects common issues like missing drivers, DHCP failures, and DNS problems, and suggests fixes.",
  },
  // Security & Policy
  {
    id: "secpol", label: "Local Security Policy", category: "security", needsAdmin: true,
    icon: <Lock className="w-5 h-5" />,
    description: "Password, audit & user rights policies",
    longDesc: "Configure local security policies: password complexity rules, account lockout policies, audit settings, user rights assignment, and security options. Admin required.",
  },
  {
    id: "gpedit", label: "Group Policy Editor", category: "security", needsAdmin: true,
    icon: <FileText className="w-5 h-5" />,
    description: "System-wide group policy configuration",
    longDesc: "Edit local group policies for both computer and user configurations. Controls hundreds of Windows behaviors including security, scripts, software restrictions, and more.",
  },
  {
    id: "certmgr", label: "Certificate Manager", category: "security", needsAdmin: false,
    icon: <Key className="w-5 h-5" />,
    description: "View & manage SSL/TLS certificates",
    longDesc: "Manage personal and system certificates. Inspect certificate details, import/export certificates, and manage trusted root certificate authorities (CAs).",
  },
  {
    id: "windefender", label: "Windows Security", category: "security", needsAdmin: false,
    icon: <ShieldCheck className="w-5 h-5" />,
    description: "Antivirus, firewall & device security",
    longDesc: "Central hub for Windows security features: Virus & threat protection, Firewall, App & browser control, Device security, and Account protection settings.",
  },
  {
    id: "uac_settings", label: "User Account Control", category: "security", needsAdmin: true,
    icon: <ShieldAlert className="w-5 h-5" />,
    description: "Adjust UAC elevation sensitivity",
    longDesc: "Slider control for how aggressively Windows prompts for admin elevation. Ranges from 'Always notify' (most secure) to 'Never notify' (not recommended).",
  },
  {
    id: "credmgr", label: "Credential Manager", category: "security", needsAdmin: false,
    icon: <Key className="w-5 h-5" />,
    description: "View & manage saved passwords",
    longDesc: "Manage Windows Credential vault: stored website passwords, network passwords, and Windows credentials. Add, edit, or remove saved credentials used by apps and websites.",
  },
  {
    id: "bitlocker", label: "BitLocker Drive Encryption", category: "security", needsAdmin: true,
    icon: <Lock className="w-5 h-5" />,
    description: "Full-disk encryption management",
    longDesc: "Enable, disable, or manage BitLocker encryption on drives. Backup recovery keys, suspend BitLocker for updates, and check encryption status per volume.",
  },
  // Events & Diagnostics
  {
    id: "eventvwr", label: "Event Viewer", category: "events", needsAdmin: false,
    icon: <ScrollText className="w-5 h-5" />,
    description: "System, application & security logs",
    longDesc: "Browse all Windows event logs. Filter by level (Critical, Error, Warning), date range, and event source. Essential for diagnosing crashes, service failures, and security events.",
  },
  {
    id: "psr", label: "Problem Steps Recorder", category: "events", needsAdmin: false,
    icon: <ScanEye className="w-5 h-5" />,
    description: "Record steps to reproduce an issue",
    longDesc: "Captures annotated screenshots of every action you take, then packages them into a ZIP report. Perfect for documenting bugs and sharing reproduction steps with support.",
  },
  {
    id: "wercon", label: "Windows Error Reporting", category: "events", needsAdmin: false,
    icon: <Bug className="w-5 h-5" />,
    description: "Application crash history & reports",
    longDesc: "View the history of application and system crashes reported to Microsoft. See crash details, check for available solutions, and review pending reports.",
  },
  // Administration
  {
    id: "compmgmt", label: "Computer Management", category: "admin", needsAdmin: true,
    icon: <Server className="w-5 h-5" />,
    description: "All-in-one administration console",
    longDesc: "A single MMC snap-in containing Task Scheduler, Event Viewer, Shared Folders, Local Users & Groups, Performance, Device Manager, Disk Management, Services, and more.",
  },
  {
    id: "services_msc", label: "Services", category: "admin", needsAdmin: true,
    icon: <Settings2 className="w-5 h-5" />,
    description: "Start, stop & configure services",
    longDesc: "Manage all Windows services: start/stop/pause, change startup type (Automatic, Manual, Disabled), and view service dependencies. Admin required to modify services.",
  },
  {
    id: "taskschd", label: "Task Scheduler", category: "admin", needsAdmin: true,
    icon: <CalendarClock className="w-5 h-5" />,
    description: "Manage automated scheduled tasks",
    longDesc: "Browse, create, modify, and delete scheduled tasks. View last run status, configure triggers (time, event, logon, idle), and manage task conditions and settings.",
  },
  {
    id: "regedit", label: "Registry Editor", category: "admin", needsAdmin: true,
    icon: <FileSearch className="w-5 h-5" />,
    description: "Browse & edit the Windows registry",
    longDesc: "Direct access to the Windows registry hive tree. Navigate HKLM, HKCU, HKCR, and other hives. Add, modify, or delete keys and values. Use with extreme caution.",
  },
  {
    id: "diskmgmt", label: "Disk Management", category: "admin", needsAdmin: true,
    icon: <HardDrive className="w-5 h-5" />,
    description: "Partition & volume manager",
    longDesc: "Graphical disk partitioning tool. Create, delete, format, extend, and shrink volumes. Assign drive letters, convert disk types (MBR/GPT), and initialize new disks.",
  },
  {
    id: "dcomcnfg", label: "Component Services", category: "admin", needsAdmin: true,
    icon: <Layers className="w-5 h-5" />,
    description: "COM+ and DCOM configuration",
    longDesc: "Administer COM+ applications and DCOM component settings. Configure security, identity, and activation settings for distributed COM objects. Advanced use only.",
  },
  {
    id: "lusrmgr", label: "Local Users & Groups", category: "admin", needsAdmin: true,
    icon: <Users className="w-5 h-5" />,
    description: "User accounts & group membership",
    longDesc: "Create and manage local user accounts and groups. Reset passwords, disable accounts, and assign group memberships. Note: not available on Windows 11 Home.",
  },
];

export default function OsTools() {
  const { showToast } = useToast();
  const [activeCategory, setActiveCategory] = useState<Category>("all");
  const [search, setSearch] = useState("");
  const [launching, setLaunching] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return TOOLS.filter((t) => {
      const matchCat = activeCategory === "all" || t.category === activeCategory;
      const matchSearch =
        !q ||
        t.label.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.longDesc.toLowerCase().includes(q);
      return matchCat && matchSearch;
    });
  }, [activeCategory, search]);

  const categoryCounts = useMemo(() => {
    const counts: Partial<Record<Category, number>> = { all: TOOLS.length };
    for (const tool of TOOLS) {
      counts[tool.category] = (counts[tool.category] ?? 0) + 1;
    }
    return counts;
  }, []);

  async function handleLaunch(tool: OsTool) {
    if (launching) return;
    setLaunching(tool.id);
    try {
      await api.system.launchOsTool(tool.id);
      showToast(`Launched ${tool.label}`, "success");
    } catch (e) {
      showToast(`Failed to launch ${tool.label}: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setLaunching(null);
    }
  }

  return (
    <div className="flex flex-col gap-5 min-h-0">
      {/* Header strip */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-[340px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary pointer-events-none" />
          <input
            id="ostools-search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tools..."
            className="w-full h-9 pl-8 pr-3 rounded-lg text-[13px] bg-surface border border-border
                       text-text-primary placeholder-text-tertiary
                       focus:outline-none focus:border-accent/60 focus:ring-1 focus:ring-accent/20
                       transition-all duration-200"
          />
        </div>
        <span className="text-[12px] text-text-tertiary font-medium shrink-0">
          {filtered.length} of {TOOLS.length} tools
        </span>
      </div>

      {/* Category tabs */}
      <div className="flex flex-wrap gap-1.5">
        {CATEGORIES.map(({ key, label, icon }) => {
          const count = categoryCounts[key] ?? 0;
          const active = activeCategory === key;
          return (
            <button
              key={key}
              id={`ostools-cat-${key}`}
              onClick={() => setActiveCategory(key)}
              className={`flex items-center gap-1.5 h-7 px-3 rounded-lg text-[12px] font-medium
                          transition-all duration-200 border
                          ${active
                            ? "bg-accent/10 text-accent border-accent/30"
                            : "bg-surface text-text-secondary border-border hover:bg-surface-hover hover:text-text-primary"
                          }`}
            >
              <span className={active ? "text-accent" : "text-text-tertiary"}>{icon}</span>
              {label}
              <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full
                               ${active ? "bg-accent/15 text-accent" : "bg-surface-hover text-text-tertiary"}`}>
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Tool grid */}
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <AlertTriangle className="w-8 h-8 text-text-tertiary" />
          <p className="text-[13px] text-text-tertiary">No tools match your search</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {filtered.map((tool) => {
            const isLaunching = launching === tool.id;
            const isExpanded = expandedId === tool.id;
            return (
              <div
                key={tool.id}
                id={`ostool-card-${tool.id}`}
                className={`group relative flex flex-col rounded-xl border transition-all duration-200
                            bg-surface hover:bg-surface-hover
                            ${isExpanded
                              ? "border-accent/40 shadow-lg shadow-accent/5"
                              : "border-border hover:border-border-hover"
                            }`}
              >
                {/* Card header — click to expand */}
                <button
                  className="flex items-start gap-3 p-4 text-left w-full"
                  onClick={() => setExpandedId(isExpanded ? null : tool.id)}
                >
                  {/* Icon */}
                  <div className={`shrink-0 flex items-center justify-center w-9 h-9 rounded-lg
                                   transition-all duration-200
                                   ${isExpanded
                                     ? "bg-accent/15 text-accent"
                                     : "bg-surface-hover text-text-secondary group-hover:text-accent group-hover:bg-accent/10"
                                   }`}>
                    {tool.icon}
                  </div>
                  {/* Text */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[13px] font-semibold text-text-primary leading-tight">
                        {tool.label}
                      </span>
                      {tool.needsAdmin && (
                        <span className="flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wide
                                         text-warning/80 bg-warning/10 border border-warning/20 px-1.5 py-0.5 rounded-full">
                          <ShieldAlert className="w-2.5 h-2.5" />
                          Admin
                        </span>
                      )}
                      {tool.requiresRestart && (
                        <span className="flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wide
                                         text-info/80 bg-info/10 border border-info/20 px-1.5 py-0.5 rounded-full">
                          Restart
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-text-tertiary mt-0.5 leading-snug line-clamp-2">
                      {tool.description}
                    </p>
                  </div>
                </button>

                {/* Expanded long description */}
                {isExpanded && (
                  <div className="px-4 pb-3 animate-fade-in">
                    <div className="pt-2 border-t border-border">
                      <p className="text-[12px] text-text-secondary leading-relaxed">
                        {tool.longDesc}
                      </p>
                    </div>
                  </div>
                )}

                {/* Launch footer */}
                <div className="flex items-center justify-between px-4 pb-4 mt-auto">
                  <span className="text-[10px] font-mono text-text-tertiary/60">
                    {tool.id}
                  </span>
                  <button
                    id={`ostools-launch-${tool.id}`}
                    onClick={() => handleLaunch(tool)}
                    disabled={!!launching}
                    className={`flex items-center gap-1.5 h-7 px-3 rounded-lg text-[12px] font-semibold
                                transition-all duration-200 border
                                ${isLaunching
                                  ? "opacity-60 cursor-wait bg-surface border-border text-text-tertiary"
                                  : "bg-accent/10 text-accent border-accent/25 hover:bg-accent/20 hover:border-accent/40 active:scale-95"
                                }`}
                  >
                    {isLaunching ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ExternalLink className="w-3.5 h-3.5" />
                    )}
                    {isLaunching ? "Launching..." : "Launch"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
