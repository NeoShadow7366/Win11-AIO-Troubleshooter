/**
 * Canonical Navigation & Contextual Help Metadata Registry (16-Hub Windows 11 Fluent IA).
 * Single source of truth for primary hubs, standalone routes, Pivot sub-tabs,
 * header titles, contextual `?` help descriptions, and global Ctrl+1..9 shortcuts.
 */

export const PRIMARY_HUB_IDS = [
  "dashboard",
  "aidiagnostics",
  "smartalerts",
  "processes",
  "perfmon",
  "startup",
  "diskanalyzer",
  "bsod",
  "eventviewer",
  "network",
  "security",
  "quicktools",
  "services",
  "programs",
  "registry",
  "snapshots",
] as const;

export type PrimaryHubId = (typeof PRIMARY_HUB_IDS)[number];

/**
 * Top-level pages that do not render a `FluentPivotHub` and therefore
 * always clear any previously reported `activeSubTab`.
 */
export const STANDALONE_PAGE_IDS = [
  "dashboard",
  "aidiagnostics",
  "smartalerts",
  "diskanalyzer",
  "eventviewer",
  "settings",
] as const;

const STANDALONE_SET: ReadonlySet<string> = new Set(STANDALONE_PAGE_IDS);

export function isStandalonePage(pageId: string): boolean {
  return STANDALONE_SET.has(pageId);
}

/**
 * Canonical mapping of each of the 11 Fluent Pivot Hubs to its ordered Pivot sub-tab IDs.
 */
export const PIVOT_HUB_TABS: Readonly<Record<string, readonly string[]>> = {
  processes: ["processes", "appinsights", "apphistory", "users"],
  perfmon: ["perfmon", "hardware", "powerplans"],
  startup: ["startup", "taskscheduler"],
  bsod: ["investigation", "crashtimeline", "bsod", "reliability"],
  network: ["network", "hostsfile"],
  security: ["security", "firewall"],
  quicktools: ["quicktools", "ostools"],
  services: ["services", "serviceinsights", "drivers"],
  programs: ["programs", "windowsupdate"],
  registry: ["registry", "envvars"],
  snapshots: ["snapshots", "restorepoints"],
};

/**
 * Global keyboard shortcuts `Ctrl+1` through `Ctrl+9`.
 * `Ctrl+1..8` match Sidebar shortcut badges directly (including `Ctrl+4` = `perfmon`);
 * `Ctrl+9` deep-links into `appinsights` inside `ProcessesHub`.
 */
export const SHORTCUT_PAGES: readonly string[] = [
  "dashboard",   // Ctrl+1
  "processes",   // Ctrl+2
  "services",    // Ctrl+3
  "perfmon",     // Ctrl+4
  "network",     // Ctrl+5
  "quicktools",  // Ctrl+6
  "startup",     // Ctrl+7
  "eventviewer", // Ctrl+8
  "appinsights", // Ctrl+9
];

export const PAGE_TITLES: Record<string, string> = {
  // Overview & Standalone Pages
  dashboard:       "Dashboard",
  aidiagnostics:   "AI Diagnostics",
  smartalerts:     "Smart Alerts",
  diskanalyzer:    "Storage & Disks",
  eventviewer:     "Event Viewer",
  settings:        "Settings",

  // Processes & Apps Hub + Sub-Tabs
  processes:       "Processes & Apps",
  appinsights:     "App Insights",
  apphistory:      "Resource History",
  users:           "User Sessions",

  // Performance & Hardware Hub + Sub-Tabs
  perfmon:         "Performance & Hardware",
  hardware:        "Hardware & Sensors",
  powerplans:      "Power Plans",

  // Startup & Tasks Hub + Sub-Tabs
  startup:         "Startup & Tasks",
  taskscheduler:   "Scheduled Tasks",

  // Stability & Crash Center Hub + Sub-Tabs
  bsod:            "Stability & Crash Center",
  investigation:   "Root-Cause Hypotheses",
  crashtimeline:   "Crash Timeline",
  reliability:     "Reliability Monitor",

  // Network & Hosts Hub + Sub-Tabs
  network:         "Network & Hosts",
  hostsfile:       "Hosts File Editor",

  // Security & Firewall Hub + Sub-Tabs
  security:        "Security & Firewall",
  firewall:        "Firewall Rules",

  // Repair & OS Tools Hub + Sub-Tabs
  quicktools:      "Repair & OS Tools",
  ostools:         "Windows Snap-ins",

  // Services & Drivers Hub + Sub-Tabs
  services:        "Services & Drivers",
  serviceinsights: "Service Event Logs",
  drivers:         "Device Drivers",

  // Programs & Updates Hub + Sub-Tabs
  programs:        "Programs & Updates",
  windowsupdate:   "Windows Update",

  // Registry & Environment Hub + Sub-Tabs
  registry:        "Registry & Environment",
  envvars:         "Environment Variables",

  // Recovery & Snapshots Hub + Sub-Tabs
  snapshots:       "Recovery & Snapshots",
  restorepoints:   "Restore Points",
};

export const PAGE_DESCRIPTIONS: Record<string, string> = {
  dashboard:
    "Overview of your system's health with guided symptom workflows ('What issue are you solving?') and live CPU, RAM, GPU, and disk telemetry. Click any sparkline to expand, click a Disk card to inspect storage on that drive, or inspect the 0–100 health score breakdown.",
  aidiagnostics:
    "Strictly opt-in Local AI Diagnostics Hub running read-only system telemetry, PII redaction, and deterministic statistics with local Ollama or OpenAI-compatible models (plus instant deterministic fallback), cited evidence chips, and scoped follow-up Q&A.",
  processes:
    "Unified Processes & Apps hub combining live process control, grouped App Insights, Resource History, and User Sessions. Inspect PIDs, CPU Affinity, loaded DLLs, VirusTotal SHA-256 hashes, and network sockets; terminate process trees, suspend/resume, or star cross-page favorites.",
  services:
    "Unified Services & Drivers hub combining Windows Service controls (Start, Stop, Restart, and Startup Type: Automatic, Manual, Disabled), WMI Service Event Logs, and Device Drivers with signing and INF inspection.",
  eventviewer:
    "Browse Windows event logs (System, Application, Security). Use preset date ranges (Today, 7 Days, 30 Days) or set a custom range. Filter by source name and severity level (Critical, Error, Warning). Click any row to expand its full message.",
  appinsights:
    "Browse all running applications grouped by name. Click any app to open a detail panel showing its running processes, related event logs, executable path, and install directory. Use the search bar to filter, star apps as favorites, or click 'View in Processes' to jump to Live Processes.",
  serviceinsights:
    "Deep-dive into Windows services and their System event logs. Click any service to inspect its WMI description, executable path, startup mode, dependencies, and correlated Windows event entries in the side panel. Star services as favorites for quick access.",
  quicktools:
    "Repair & OS Tools hub combining streaming CLI repairs (with exact command & duration previews, Stop/Cancel button, Quick Tune-Up ~60s, and Deep OS Repair 25–45m) alongside built-in Windows 11 management consoles (.msc/.exe).",
  bsod:
    "Stability & Crash Center unifying automated Root-Cause Hypotheses, ±5m correlated Crash Timeline, BSOD & Minidump analysis (with 1-click Driver/Process deep-links), and Windows Reliability Monitor.",
  investigation:
    "Automated Root-Cause Hypothesis Engine correlating minidumps, Kernel-Power 41 events, Windows Error Reporting (WER) crashes, thermal/driver signals, and system crash dump configuration into ranked remediation steps.",
  hardware:
    "Monitor hardware health and sensors: CPU thermal zones, GPU utilization and temperatures, physical memory DIMM modules, and disk S.M.A.R.T. metrics including wear level and power-on hours. Auto-refreshes on your configured interval.",
  startup:
    "Startup & Tasks hub managing auto-start Registry, Startup Folder, and Logon items (with Last BIOS Time and boot impact ratings) alongside the Windows Task Scheduler.",
  network:
    "Network & Hosts hub combining active TCP sockets, streaming Ping & Traceroute, DNS record lookups, Wi-Fi signal telemetry, and the Windows Hosts File Editor.",
  settings:
    "Configure application preferences including theme, telemetry refresh intervals, process auto-refresh, system tray behavior (minimize to tray on close), automatic UAC elevation ('Always Launch as Administrator'), Smart Alerts, and network defaults.",
  restorepoints:
    "View and manage Windows System Restore points. Inspect existing checkpoints with creation dates and types, create new restore points before major changes, or roll back your system state (administrator privileges required).",
  drivers:
    "Inspect all installed kernel and hardware device drivers. Filter by device class or status, check driver versions and digital signatures, and identify degraded or unsigned drivers.",
  taskscheduler:
    "Browse and manage Windows scheduled tasks. Filter by state and trigger type, enable or disable tasks, execute tasks on demand, and inspect last-run result codes (administrator required for modifications).",
  programs:
    "Programs & Updates hub combining Installed Programs (search, filter, sizes, uninstall) with Windows Update history and pending KB checks.",
  diskanalyzer:
    "Analyze and manage disk space, partitions, and volumes. Drill into folders with treemap, find largest files, view file type breakdowns, run Disk Cleanup, optimize drives (defrag/TRIM), check volume errors, mount ISO/VHD images, and inspect BitLocker, Storage Sense, quotas, and VSS shadow copies.",
  firewall:
    "Manage inbound and outbound Windows Firewall rules. Filter by direction, action, and state; toggle or delete rules; or open Add Rule to create custom rules and apply Gaming, Development, or Services presets.",
  windowsupdate:
    "View Windows Update installation history and scan for pending OS or driver updates. Inspect installation status, KB article numbers, and Microsoft support links.",
  users:
    "View all logged-in Windows user sessions (Console and RDP) with per-session CPU, memory, and process counts, logon times, and session sign-out controls.",
  apphistory:
    "View per-application resource history aggregated across running processes, with summary cards for total apps, cumulative CPU usage, peak memory, and disk read/write I/O.",
  envvars:
    "Manage User and System environment variables with inline editing, variable creation/deletion, a structured multi-entry PATH editor, and JSON backup export (administrator required for System scope).",
  hostsfile:
    "Edit the Windows hosts file to map hostnames to IP addresses. Toggle entries on/off, add custom mappings, discard unsaved edits, restore default Windows loopback hosts, or import curated DNS blocklists (StevenBlack, OISD).",
  powerplans:
    "View and switch Windows power profiles (Balanced, High Performance, Power Saver, Ultimate Performance, and custom plans) and inspect display, sleep, and processor power timeouts.",
  perfmon:
    "Performance & Hardware hub combining live time-series CPU, Memory, GPU, Network, and Disk I/O charts with CPU/GPU thermal sensors, RAM modules, S.M.A.R.T. health, and Windows Power Plans.",
  registry:
    "Registry & Environment hub combining a read-only-by-default Registry Browser (with reversible Common Tweaks, automatic pre-edit local Backups, 1-click Restore, and .reg export) alongside User/System Environment Variables.",
  reliability:
    "View Windows Reliability Monitor history with a daily 1–10 stability index chart, categorized failure breakdown (App, Windows, Misc, Warnings, Info), drill-down event details, and CSV/JSON export.",
  ostools:
    "Searchable, categorized launcher for built-in Windows 11 administrative and diagnostic snap-ins (.msc/.exe) across System Info, Repair, Network, Security, Events, and Administration.",
  snapshots:
    "Recovery & Snapshots hub combining point-in-time System Snapshots (diffing installed programs, services, startup items, drivers, and environment variables) with Windows System Restore Points.",
  security:
    "Security & Firewall hub combining Windows Defender status, Firewall profiles, BitLocker, UAC, and listening-port PID inspection alongside full Inbound/Outbound Firewall rule management.",
  smartalerts:
    "Proactive background monitoring with configurable thresholds for high CPU/RAM, low disk space, critical event log errors, and BSOD minidumps, with cooldown-aware notifications and local alert history.",
  crashtimeline:
    "Unified chronological crash timeline correlating BSOD minidumps, Kernel-Power 41 unexpected shutdowns, WER application crashes, Reliability Monitor failures, driver installs, and critical system errors within a ±5 minute window.",
};

/**
 * Formats the main `<header> <h1>` title for the active Hub and optional Pivot sub-tab.
 */
export function formatHeaderTitle(activePage: string, activeSubTab?: string | null): string {
  const hubTitle = PAGE_TITLES[activePage] || "Dashboard";
  if (activeSubTab && activeSubTab !== activePage && PAGE_TITLES[activeSubTab]) {
    return `${hubTitle} — ${PAGE_TITLES[activeSubTab]}`;
  }
  const effectiveKey = activeSubTab || activePage;
  return PAGE_TITLES[effectiveKey] || hubTitle;
}
