import { useId, useRef, useState } from "react";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import {
  X,
  ArrowRight,
  LayoutDashboard,
  Cpu,
  Settings,
  FileText,
  Search,
  Zap,
  Wrench,
  Skull,
  ShieldCheck,
  ChevronRight,
  Thermometer,
  Power,
  Network,
  Users,
  History,
  CircuitBoard,
  CalendarClock,
  Package,
  PieChart,
  CloudDownload,
  BarChart3,
  Bell,
  Layers,
  HeartPulse,
  Activity,
  Terminal,
  FileEdit,
  Battery,
  BookKey,
  MonitorCheck,
  Camera,
} from "lucide-react";

interface FeatureDef {
  id: string;
  label: string;
  category: string;
  icon: React.ReactNode;
  summary: string;
  description: string;
  howToUse: string[];
  tips?: string[];
}

const FEATURES: FeatureDef[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    category: "Monitoring",
    icon: <LayoutDashboard className="w-5 h-5" />,
    summary: "Real-time system health, symptom-based guided workflows, sparklines, and health score.",
    description:
      "The Dashboard provides an at-a-glance command center for your system's health. Start with the Symptom Troubleshooter ('What issue are you solving?') to launch step-by-step workflows for Slow/Hot PC, BSOD/Crash, Internet/Wi-Fi, or Disk Almost Full. Monitor live CPU, memory, GPU, and disk I/O with expandable 120-point sparklines, memory composition breakdown, 0–100 health score, clickable per-drive storage cards, and global PII-redacted HTML report export in the top header.",
    howToUse: [
      "Open the app — the Dashboard is the default landing page.",
      "Pick a symptom card under 'What issue are you solving?' to follow a guided multi-step diagnostic workflow.",
      "CPU, Memory, GPU, and Disk sparklines update automatically — click any sparkline to expand it.",
      "Click any Disk drive card to jump straight to Storage & Disks pre-selected to that volume.",
      "Use the Export Report button in the top header (with optional PII Redaction for IP, hostname, and username) to save a diagnostic snapshot.",
      "Press Ctrl+K anywhere to search tools, jump to hub tabs, or run quick actions.",
    ],
    tips: [
      "Extended history keeps 120 data points — hover or expand any sparkline to inspect trends.",
      "Enable 'Redact PII' in the Export menu before sharing diagnostic reports on public forums.",
      "GPU monitoring requires an NVIDIA GPU with nvidia-smi installed.",
    ],
  },
  {
    id: "processes",
    label: "Process Manager",
    category: "Monitoring",
    icon: <Cpu className="w-5 h-5" />,
    summary: "Full-featured process manager with tree view, affinity, DLLs, VirusTotal, and more.",
    description:
      "The Process Manager lists all running processes with CPU, memory, and disk I/O usage. Features include: end process trees, suspend/resume processes, CPU affinity editor, efficiency mode, process tree view, group by app name, customizable columns, CSV export, loaded DLL inspector, VirusTotal hash scanner, per-process network connections viewer, and favorites. Click any process to open a rich detail panel with PID, path, command line, threads, company info, and five collapsible inspector sections.",
    howToUse: [
      "Click any process row to open its detail panel on the right side.",
      "Use the search bar to filter processes by name.",
      "Click column headers to sort. Use the eye icon to show/hide columns.",
      "Toggle tree view with the tree icon, or group by app name with the group icon.",
      "Right-click context menu: End Process Tree, Suspend/Resume, Set Priority, Efficiency Mode.",
      "In the detail panel, expand 'CPU Affinity' to assign specific cores.",
      "Expand 'Loaded DLLs' to inspect modules with a search filter.",
      "Expand 'VirusTotal' to compute SHA256 hash and check the file on VirusTotal.",
      "Expand 'Network' to see active TCP/UDP connections for that process.",
      "Click the CSV icon in the toolbar to export the process list.",
      "Click the ⭐ star to favorite a process, 🗑️ trash to terminate it.",
    ],
    tips: [
      "Suspend pauses a process without killing it — Resume brings it back.",
      "Efficiency Mode (EcoQoS) reduces a process's power consumption on supported CPUs.",
      "The VirusTotal section opens VT's web analysis — no API key needed.",
      "Column visibility persists across sessions via localStorage.",
    ],
  },
  {
    id: "services",
    label: "Services Manager",
    category: "Monitoring",
    icon: <Settings className="w-5 h-5" />,
    summary: "Browse, control, and inspect Windows services with start/stop/restart actions.",
    description:
      "The Services Manager displays all Windows services with their current status and start type. You can start, stop, and restart services directly. Change startup type between Automatic, Manual, and Disabled. The insight panel provides detailed WMI data including description, executable path, start mode, and process ID.",
    howToUse: [
      "Click any service row to view its insight panel.",
      "Use the Start/Stop/Restart buttons to control services (requires admin).",
      "Filter services by status using the All/Running/Stopped tabs.",
      "Search by service name or display name using the search bar.",
      "Change startup type using the dropdown in the detail panel.",
      "Click 'What is this?' to search Google for information about a service.",
      "Favorite services with the ⭐ button — they appear in Service Insights.",
    ],
    tips: [
      "Starting/stopping services requires admin privileges. You'll be prompted to relaunch if needed.",
      "Be cautious when stopping services — some are critical to system operation.",
    ],
  },
  {
    id: "hardware",
    label: "Hardware Health",
    category: "Monitoring",
    icon: <Thermometer className="w-5 h-5" />,
    summary: "Monitor CPU temperatures, GPU stats, disk S.M.A.R.T. data, and RAM modules.",
    description:
      "Hardware Health provides real-time monitoring of your system's physical components. View CPU thermal zone temperatures with color-coded warnings, NVIDIA GPU temperature and utilization, physical disk S.M.A.R.T. data including health status, wear level, power-on hours, and read/write errors, plus detailed RAM module information.",
    howToUse: [
      "Data loads automatically and refreshes every 5 seconds.",
      "CPU temperatures are color-coded: green (<60°C), amber (60–80°C), red (>80°C).",
      "GPU monitoring is available for NVIDIA GPUs with nvidia-smi installed.",
      "Disk health cards show status badges (Healthy/Warning/Unhealthy) and S.M.A.R.T. metrics.",
      "SSD wear level is displayed as a progress bar (red when approaching 100%).",
      "RAM section shows per-module details: manufacturer, speed, and capacity.",
    ],
    tips: [
      "CPU temperature data may require administrator privileges or may be unavailable on some hardware.",
      "Power-on hours gives you an idea of drive age — typical SSDs last 30,000–50,000+ hours.",
    ],
  },
  {
    id: "network",
    label: "Network Diagnostics",
    category: "Monitoring",
    icon: <Network className="w-5 h-5" />,
    summary: "TCP connections, ping, traceroute, DNS lookup, and WiFi diagnostics.",
    description:
      "Network Diagnostics provides five diagnostic tools in a tabbed interface. View all active TCP connections with process names, run ping tests to any host, trace network routes with traceroute, perform DNS record lookups, and check WiFi signal strength and connection details.",
    howToUse: [
      "Use the tabs at the top to switch between tools: Connections, Ping, Traceroute, DNS, WiFi.",
      "Connections: View all active TCP connections with local/remote addresses, state, and owning process.",
      "Ping: Enter a hostname or IP, set the count, and click Run to stream ping results.",
      "Traceroute: Enter a destination to trace the network path with hop-by-hop results.",
      "DNS: Enter a domain name to view all DNS records (A, AAAA, MX, CNAME, etc.).",
      "WiFi: View current connection details including SSID, signal strength, channel, and speeds.",
    ],
    tips: [
      "Ping and traceroute stream results in real-time — you'll see each line as it arrives.",
      "Use DNS lookup to diagnose domain resolution issues or check MX records for email.",
    ],
  },
  {
    id: "drivers",
    label: "Driver Manager",
    category: "Monitoring",
    icon: <CircuitBoard className="w-5 h-5" />,
    summary: "View all installed device drivers with version, signing, and status info.",
    description:
      "The Driver Manager lists all installed device drivers. Filter by device class or status. Each driver entry shows version, provider, signing status (signed/unsigned), and current state. Click any driver for detailed information including INF name and driver date.",
    howToUse: [
      "The driver list loads automatically on page visit.",
      "Use the class filter dropdown to narrow by device category (Display, Network, etc.).",
      "Filter by status (OK, Error, Degraded) using the status tabs.",
      "Search by driver name using the search bar.",
      "Click any driver row to see full details in the panel.",
    ],
    tips: [
      "Unsigned drivers can sometimes cause stability issues or BSODs.",
      "If a driver shows 'Error' status, consider updating or reinstalling it.",
    ],
  },
  {
    id: "diskanalyzer",
    label: "Disk Analyzer",
    category: "Monitoring",
    icon: <PieChart className="w-5 h-5" />,
    summary: "Full disk management suite: space analysis, partition layout, cleanup, optimize, BitLocker, and more.",
    description:
      "The Disk Analyzer is a comprehensive disk management suite with seven tabs. Overview shows a treemap visualization of folder sizes with drill-down navigation. Largest Files lists the biggest files on the drive with sort options and quick-open. File Types categorizes disk usage by file type (Documents, Media, Code, etc.) with a toggle to switch between user-files and full-drive breakdown (System, Apps, Temporary, Documents, Media, Other). Health shows S.M.A.R.T. status and disk vitals. Partitions displays a visual partition layout per physical disk — similar to Windows Disk Management — with colored bars for each partition type, unallocated space, and expandable detail cards. Maintenance provides disk cleanup, drive optimization (defrag HDD / TRIM SSD), error checking (scan and repair), and ISO/VHD/VHDX mount and eject. Volumes offers BitLocker encryption status, drive letter reassignment, volume formatting with double confirmation, Storage Sense configuration, disk quota viewing, and shadow copy browsing.",
    howToUse: [
      "Select a drive from the dropdown at the top to begin scanning.",
      "Overview: Click any folder in the treemap or list to drill down. Use breadcrumbs to navigate back.",
      "Largest Files: Sort by size or date. Click the folder icon to open the file's location in Explorer.",
      "File Types: Toggle between 'User Files' (by file type) and 'Full Drive' (by Windows-style category).",
      "Health: View S.M.A.R.T. data, disk temperature, power-on hours, and wear level (SSD).",
      "Partitions: View colored partition bars for each physical disk. Click a segment for detailed info (type, flags, GPT type, access paths). Use Rescan to refresh (admin).",
      "Maintenance > Cleanup: Check the categories you want to clean (temp files, Recycle Bin, thumbnails, Windows Update cache) and click Clean Up.",
      "Maintenance > Optimize: Click Retrim (SSD) or Defragment (HDD) per drive. Requires admin.",
      "Maintenance > Error Check: Use Quick Scan for read-only check, or Scan & Fix to repair errors (admin).",
      "Maintenance > Mount Image: Enter the path to an ISO, VHD, or VHDX file and click Mount. Use Eject to dismount.",
      "Volumes > BitLocker: View encryption status, method, progress, and key protectors per volume.",
      "Volumes > Drive Letter: Select an available letter from the dropdown and click Change (admin).",
      "Volumes > Format: Select a non-system volume, choose file system (NTFS/exFAT/FAT32/ReFS), set label, then type the drive letter to confirm. The system drive (C:) is never shown.",
      "Volumes > Storage Sense: Toggle automatic cleanup on/off. View current configuration.",
      "Volumes > Quotas: View per-user disk quota usage and limits (read-only).",
      "Volumes > Shadow Copies: Browse VSS snapshots with creation time, size, and provider info.",
    ],
    tips: [
      "Scanning large drives may take a moment. Some system folders require admin access.",
      "The Full Drive toggle in File Types gives a Windows Storage Settings-style breakdown of your entire drive.",
      "Partition colors: Blue = Basic/data, Green = System, Orange = Recovery, Purple = EFI/Reserved, Gray = Hidden/Unknown.",
      "Disk Cleanup safely removes temporary files — Windows Update cleanup stops and restarts the Windows Update service.",
      "Format Volume uses double confirmation (type the drive letter) to prevent accidental data loss.",
      "BitLocker status gracefully handles Windows Home edition — it shows a message instead of an error.",
      "Admin-gated features show a shield badge. Click it to relaunch with elevation.",
    ],
  },
  {
    id: "firewall",
    label: "Firewall Rules",
    category: "Monitoring",
    icon: <ShieldCheck className="w-5 h-5" />,
    summary: "Manage Windows Firewall rules with creation, presets, toggle, and deletion.",
    description:
      "The Firewall Manager lets you browse, create, toggle, and delete Windows Firewall rules for both inbound and outbound traffic. Filter by direction, action (Allow/Block), and enabled state. Click any rule for full details including port ranges, protocols, and profiles. The Add Rule side panel provides a form for custom rules and categorized presets (Gaming, Development, Services) that pre-fill the form for common scenarios.",
    howToUse: [
      "Rules load automatically. Use the direction tabs to switch between Inbound/Outbound.",
      "Filter by action (Allow/Block) and enabled/disabled state.",
      "Search by rule name or program path using the search bar.",
      "Click any rule to see its full details including port ranges, protocols, and profiles.",
      "Toggle a rule on/off using the switch in the rule row or detail panel.",
      "Delete a rule using the trash icon — a confirmation dialog appears first.",
      "Click 'Add Rule' to open the side panel. Fill in the form or select a preset to auto-fill.",
      "Presets are organized by category (Gaming, Development, Services) for quick setup.",
    ],
    tips: [
      "Blocked outbound rules may prevent apps from connecting to the internet.",
      "Creating, toggling, and deleting firewall rules requires administrator privileges.",
      "Use presets to quickly allow common ports — e.g., Minecraft, Steam, or SSH.",
      "Custom rules support TCP/UDP, specific ports or port ranges, and profile targeting (Domain/Private/Public).",
    ],
  },
  {
    id: "smartalerts",
    label: "Smart Alerts",
    category: "Monitoring",
    icon: <Bell className="w-5 h-5" />,
    summary: "Proactive background monitoring with configurable thresholds for CPU, RAM, disk, and system events.",
    description:
      "Smart Alerts provides continuous background monitoring of critical system metrics with fully configurable alert thresholds. Monitor CPU usage, RAM consumption, disk space levels, Windows Event Log errors, and BSOD minidump files automatically. Each alert category can be individually enabled or disabled with custom threshold percentages. The auto-polling engine runs on configurable intervals, delivering desktop notifications the moment a metric crosses its threshold so you can catch problems before they escalate.",
    howToUse: [
      "Navigate to Overview > Smart Alerts in the sidebar to view the monitoring dashboard.",
      "Each metric card (CPU, RAM, Disk, Event Errors, Minidumps) shows current status and threshold.",
      "Click the toggle on any card to enable or disable monitoring for that metric.",
      "Adjust threshold sliders to set when alerts should fire (e.g., CPU > 90%).",
      "Configure the polling interval to control how frequently metrics are checked.",
      "Desktop notifications appear automatically when a threshold is breached.",
      "A cooldown period prevents repeated alerts for the same sustained condition.",
    ],
    tips: [
      "Set disk space alerts to 10–15% free to catch low-disk situations before they cause installs or updates to fail.",
      "Event log error monitoring catches new critical/error events — useful for diagnosing intermittent failures.",
      "Minidump detection alerts you to new crash dumps even if you didn't notice a BSOD.",
    ],
  },
  {
    id: "perfmon",
    label: "Performance Monitor",
    category: "Monitoring",
    icon: <Activity className="w-5 h-5" />,
    summary: "Real-time performance graphs for CPU, memory, disk I/O, and network throughput.",
    description:
      "The Performance Monitor provides live-updating graphs for core system metrics including CPU utilization, memory usage, disk read/write I/O, and network send/receive throughput. Each metric is rendered as a scrolling time-series chart with color-coded lines and fill areas. Hover over any point on the graph to see exact values and timestamps. The monitor runs at a configurable refresh rate and retains a rolling history window for trend analysis.",
    howToUse: [
      "Open Performance & Hardware > Live Performance from the sidebar — graphs begin updating immediately.",
      "CPU and Memory charts show percentage utilization over time.",
      "Disk I/O charts display read (blue) and write (orange) throughput in MB/s.",
      "Network charts show send and receive throughput in real-time.",
      "Hover over any data point to see the exact value and timestamp in a tooltip.",
      "Use the pause button to freeze the graphs for closer inspection.",
    ],
    tips: [
      "Sustained high CPU combined with high disk I/O often indicates heavy paging — check if RAM is near capacity.",
      "Network throughput spikes can reveal background downloads, updates, or cloud sync activity.",
      "Pause the monitor before taking a screenshot for cleaner captures.",
    ],
  },
  {
    id: "security",
    label: "Security Dashboard",
    category: "Monitoring",
    icon: <ShieldCheck className="w-5 h-5" />,
    summary: "Overview of system security status including Defender, firewall, and vulnerability assessment.",
    description:
      "The Security Dashboard provides a centralized overview of your system's security posture. View Windows Defender real-time protection status, antivirus definition update dates, Windows Firewall state across all profiles (Domain, Private, Public), and a vulnerability assessment summary. Security health indicators use color-coded badges to quickly highlight areas needing attention.",
    howToUse: [
      "Open Security & Firewall > Security Posture from the sidebar — status loads automatically.",
      "The Defender section shows real-time protection status, definition version, and last scan time.",
      "Firewall status shows whether each profile (Domain, Private, Public) is enabled.",
      "Security health cards use green (good), amber (warning), and red (critical) indicators.",
      "Click 'Run Quick Scan' to trigger a Windows Defender scan from the dashboard.",
      "Review the vulnerability assessment section for actionable recommendations.",
    ],
    tips: [
      "An amber Defender status usually means definitions are outdated — run Windows Update to refresh.",
      "All three firewall profiles should be enabled for maximum protection.",
      "Admin privileges may be required to trigger scans or change security settings.",
    ],
  },
  {
    id: "users",
    label: "Users",
    category: "Monitoring",
    icon: <Users className="w-5 h-5" />,
    summary: "View logged-in user sessions with resource usage and sign-out control.",
    description:
      "The Users page displays all currently logged-in user sessions including their session type (Console, RDP), logon time, and individual resource usage (CPU, memory, process count). You can sign out other users directly from this page.",
    howToUse: [
      "Open Processes & Apps > User Sessions from the sidebar — active sessions load automatically and refresh every 5 seconds.",
      "Each session card shows user name, session ID, type, and logon time.",
      "CPU and memory usage are shown per-user session.",
      "Click 'Sign Out' to disconnect a user session (requires admin).",
    ],
    tips: [
      "Signing out a user will close all their running applications.",
      "RDP sessions may show as 'Disconnected' if the user disconnected without signing out.",
    ],
  },
  {
    id: "eventviewer",
    label: "Event Viewer",
    category: "Analysis",
    icon: <FileText className="w-5 h-5" />,
    summary: "Browse and search Windows event logs with preset date ranges and advanced filters.",
    description:
      "The Event Viewer provides a unified interface for browsing Windows Event Logs across System, Application, and Security sources. Use preset date ranges (Today, 7 Days, 30 Days) for quick searches or define custom time windows. Filter by severity level and source name, with full pagination support.",
    howToUse: [
      "Click a preset button (Today, Last 7 Days, Last 30 Days) to set the date range.",
      "Or select 'Custom' to specify your own date range with the datetime pickers.",
      "Toggle log sources (System, Application, Security) to include/exclude specific logs.",
      "Use the level dropdown to filter by Critical, Error, Warning, or All.",
      "Type in the source filter to narrow results by provider name.",
      "Click the Search button to execute the query.",
      "Click any row to expand and read the full event message.",
    ],
    tips: [
      "Security logs may require admin privileges to read.",
      "'Last 7 Days' with 'Error' level is great for diagnosing recent issues.",
    ],
  },
  {
    id: "appinsights",
    label: "App Insights",
    category: "Analysis",
    icon: <Search className="w-5 h-5" />,
    summary: "Browse all running apps with process details, event logs, and file paths.",
    description:
      "App Insights shows all running applications grouped by name. Click any app to open a detail panel showing all matching processes with PID, CPU, and memory stats, related event log entries, and file paths (exe path, install directory, AppData folder). Favorited processes appear at the top for quick access.",
    howToUse: [
      "All running applications load automatically, grouped by name with process counts.",
      "Use the search bar at the top to filter the app list by name.",
      "Click any app card to open its detail panel on the right.",
      "Click file paths (Exe Path, Install Dir, AppData) to open them in File Explorer.",
      "Click 'What is this?' to search Google for information about the app.",
      "Click 'View in Processes' to navigate to the Process Manager for detailed inspection.",
      "Star apps as favorites — they appear in a pinned section at the top.",
    ],
    tips: [
      "Apps are grouped by base name — multiple instances show as one card with total resource usage.",
      "Favorites persist across sessions.",
    ],
  },
  {
    id: "serviceinsights",
    label: "Service Insights",
    category: "Analysis",
    icon: <Zap className="w-5 h-5" />,
    summary: "Detailed service analysis with favorites, WMI data, and related event logs.",
    description:
      "Service Insights provides a dedicated view for analyzing Windows services. Favorited services appear prominently at the top. Selecting any service shows its WMI-sourced details (description, executable path, start mode, state, dependencies, PID) alongside related System event log entries filtered by that service's source name.",
    howToUse: [
      "Favorited services from the Services Manager appear at the top of the page.",
      "Use the search bar to find any service by name or display name.",
      "Click a service card to open its detail panel on the right.",
      "The detail panel shows WMI data and related event log entries.",
      "Use 'What is this?' to search Google for information about the service.",
    ],
  },
  {
    id: "bsod",
    label: "BSOD Analyzer",
    category: "Analysis",
    icon: <Skull className="w-5 h-5" />,
    summary: "Analyze crash dumps, automated root-cause hypotheses, and BSOD history with driver deep-links.",
    description:
      "Part of the Stability & Crash Center hub alongside Crash Investigation, Crash Timeline, and Reliability History. BSOD Analyzer scans C:\\Windows\\Minidump and Windows Event Logs to decode bug check codes, faulting kernel modules, crash-time processes, and parameters — with one-click deep-links ('Inspect in Drivers →' and 'Inspect Process →') to pivot directly to the suspect driver or process.",
    howToUse: [
      "Open Stability & Crash Center from the sidebar — automated Crash Investigation hypotheses appear on the hero tab, with BSOD & Dumps on its dedicated pivot.",
      "Click any minidump file in the left panel to decode its bug check code, faulting module, and parameters.",
      "Click 'Inspect in Drivers →' next to a faulting module (.sys) to jump directly to Driver Manager filtered to that driver.",
      "Click 'Search Web' to look up fixes for the specific bug check code and module.",
      "Click 'Open File' or 'Open Folder' to inspect the raw .dmp file in Explorer or WinDbg.",
    ],
    tips: [
      "Reading minidump files requires administrator privileges — click Relaunch as Admin if prompted.",
      "Switch to the Crash Timeline pivot in the same hub to see driver changes and system errors within ±5 minutes of the crash.",
    ],
  },
  {
    id: "crashtimeline",
    label: "Crash Timeline",
    category: "Analysis",
    icon: <Layers className="w-5 h-5" />,
    summary: "Unified timeline of all crash events including minidumps, BSODs, WER crashes, and driver changes.",
    description:
      "The Crash Timeline presents a unified, chronological view of all crash-related events on your system. It aggregates minidump files, BSOD event log entries, unexpected shutdowns, Windows Error Reporting (WER) application crashes, reliability monitor failures, critical system events, and driver installation changes into a single filterable timeline. Each event includes detailed metadata, timestamps, and severity classification. The correlation engine highlights clusters of related events that may share a common root cause.",
    howToUse: [
      "Open Stability & Crash Center > Crash Timeline from the sidebar — events load and sort chronologically.",
      "Use the event type filter checkboxes to show/hide specific event categories.",
      "Click any event in the timeline to expand its detail panel with full metadata.",
      "Correlated events are highlighted with a linking indicator — click to see related events.",
      "Use the date range picker to focus on a specific time window.",
      "Minidump entries show the bug check code and faulting module when available.",
      "WER entries include the faulting application name, version, and exception code.",
      "Driver change events show the driver name, version, and whether it was installed or removed.",
    ],
    tips: [
      "Clusters of crashes around the same time often indicate a driver update or Windows Update as the root cause.",
      "Filter to 'Driver Changes' alongside 'BSODs' to see if a driver install preceded a crash.",
      "Admin privileges are required to read minidump files and some event log sources.",
    ],
  },
  {
    id: "reliability",
    label: "Reliability History",
    category: "Analysis",
    icon: <HeartPulse className="w-5 h-5" />,
    summary: "System stability index with chart visualization, event timeline, and detailed event records.",
    description:
      "Reliability History tracks your system's stability over time using Windows' built-in Reliability Monitor data. The stability index chart (1–10 scale) shows daily ratings with a trend line. Below the chart, an event timeline lists all recorded events categorized as application failures, Windows failures, miscellaneous failures, warnings, and informational events. Click any event for detailed records including faulting module, exception code, and failure description. Configurable time ranges let you focus on recent or historical periods.",
    howToUse: [
      "Open Stability & Crash Center > Reliability Monitor from the sidebar — the stability chart loads automatically.",
      "The chart displays a daily stability index from 1 (unstable) to 10 (stable).",
      "Click any day on the chart to filter the event list to that specific date.",
      "Use the time range selector (7 days, 30 days, 90 days, All) to adjust the view window.",
      "Event icons indicate type: red X for failures, yellow triangle for warnings, blue i for information.",
      "Click any event row to expand full details including source, description, and failure data.",
    ],
    tips: [
      "A dropping stability index often correlates with recent software installs or updates — check the timeline.",
      "Application failures are the most common events — recurring ones for the same app suggest a persistent bug.",
      "Reliability data is recorded by Windows automatically — no setup required.",
    ],
  },
  {
    id: "apphistory",
    label: "App History",
    category: "Analysis",
    icon: <BarChart3 className="w-5 h-5" />,
    summary: "Per-application resource usage with sortable table and stat cards.",
    description:
      "App History aggregates resource usage across all running processes, grouped by application name. Summary stat cards show total apps, CPU usage, memory, and disk I/O. The sortable table displays each app's instance count, CPU percentage, current and peak memory, and disk read/write bytes. Auto-refreshes every 10 seconds.",
    howToUse: [
      "Navigate to Processes & Apps > Resource History in the sidebar.",
      "Summary cards at the top show aggregate stats for all running apps.",
      "Click any column header to sort (Name, Instances, CPU%, Memory, Disk R/W).",
      "Use the search bar to filter by application name.",
      "Click refresh to manually reload data, or let auto-refresh update every 10s.",
    ],
    tips: [
      "CPU values over 50% are highlighted in red, over 10% in yellow.",
      "Peak Memory shows the highest memory usage of any single instance in the group.",
    ],
  },
  {
    id: "quicktools",
    label: "Quick Tools",
    category: "Tools",
    icon: <Wrench className="w-5 h-5" />,
    summary: "Streaming CLI repairs with exact command previews, abort control, Quick Tune-Up, and Deep OS Repair.",
    description:
      "Quick Tools provides 25 curated Windows repair, network, storage, security, and diagnostic commands inside the Repair & OS Tools hub. Every card displays the exact underlying CLI command (such as sfc /scannow or netsh winsock reset) and estimated duration before execution. Destructive or network-dropping resets require confirmation, and long-running commands can be aborted at any time via the Stop button in the live terminal. Automated routines are split into Quick Tune-Up (~60s) and Deep OS Repair (25–45m).",
    howToUse: [
      "Browse tools by category (Repair, Network, Performance, Security, Diagnostics) and inspect each card's exact command and duration badge.",
      "Click 'Run' to stream live stdout/stderr output in the bottom terminal panel.",
      "Click 'Stop' in the terminal header at any time to terminate a long-running DISM, SFC, or scan process.",
      "Use 'Quick Tune-Up (~60s)' for fast everyday maintenance (Temp cleanup, Flush DNS, Defender Quick Scan).",
      "Use 'Deep OS Repair (25–45m)' to create a Restore Point and run DISM RestoreHealth + SFC.",
    ],
    tips: [
      "Run SFC Scan after DISM Repair for best results — DISM repairs the component store that SFC verifies.",
      "Always restart your computer after running Reset Winsock or Reset TCP/IP.",
    ],
  },
  {
    id: "startup",
    label: "Startup Manager",
    category: "Tools",
    icon: <Power className="w-5 h-5" />,
    summary: "Control auto-starting programs with impact ratings, Last BIOS Time, and toggle switches.",
    description:
      "The Startup Manager lists all programs that run automatically when Windows starts. Items are collected from the Registry (HKLM and HKCU Run keys), Startup Folders, and Scheduled Tasks with logon triggers. Each item shows a color-coded startup impact rating (High, Medium, Low). The header displays your Last BIOS Time — how long your firmware takes to initialize before Windows starts loading.",
    howToUse: [
      "Toggle the switch next to any item to enable or disable it at startup.",
      "Check the Last BIOS Time in the header to see your firmware initialization speed.",
      "Use the source filter tabs (Registry, Folders, Tasks) to filter by startup source.",
      "Filter by Enabled/Disabled status using the toggle buttons.",
      "Search by name, publisher, or command using the search bar.",
      "Impact badges show estimated boot impact: High (red), Medium (amber), Low (green).",
      "Click the 🔗 link icon on any item to search Google for 'What is this?'.",
    ],
    tips: [
      "HKLM registry and scheduled task changes require admin privileges.",
      "Disabling high-impact startup items can significantly improve boot time.",
      "A Last BIOS Time over 10 seconds may indicate BIOS settings that can be optimized.",
    ],
  },
  {
    id: "restorepoints",
    label: "Restore Points",
    category: "Tools",
    icon: <History className="w-5 h-5" />,
    summary: "View and manage Windows System Restore points.",
    description:
      "View existing System Restore points with creation dates and types. Create new restore points or restore your system to a previous state. Useful for rolling back after driver installs, Windows Updates, or software changes that cause issues.",
    howToUse: [
      "Existing restore points load automatically with date, description, and type.",
      "Click 'Create Restore Point' to make a new snapshot of your current system state.",
      "Select a restore point and click 'Restore' to roll back to that state.",
      "Requires administrator privileges for all operations.",
    ],
    tips: [
      "Always create a restore point before making major system changes.",
      "System Protection must be enabled on the drive for restore points to work.",
    ],
  },
  {
    id: "taskscheduler",
    label: "Task Scheduler",
    category: "Tools",
    icon: <CalendarClock className="w-5 h-5" />,
    summary: "Browse, enable/disable, and run scheduled tasks on demand.",
    description:
      "Browse all Windows scheduled tasks with their state, trigger type, last run result, and next run time. Enable or disable tasks, and run them on demand. Filter by state and trigger type to find specific tasks.",
    howToUse: [
      "Tasks load automatically from the Windows Task Scheduler.",
      "Use the state tabs to filter by Ready, Running, or Disabled tasks.",
      "Search by task name or path using the search bar.",
      "Click the toggle to enable/disable a task.",
      "Click 'Run Now' to execute a task immediately.",
      "Last run result codes help diagnose task failures (0 = success).",
    ],
    tips: [
      "Modifying scheduled tasks requires administrator privileges.",
      "Disabling system tasks may affect Windows Update, maintenance, and security scans.",
    ],
  },
  {
    id: "programs",
    label: "Installed Programs",
    category: "Tools",
    icon: <Package className="w-5 h-5" />,
    summary: "View all installed programs with version, publisher, and uninstall option.",
    description:
      "Lists all installed programs from the Windows registry with version, publisher, install date, and estimated size. Search and filter the list. Uninstall programs directly with a confirmation dialog. Toggle visibility of system components.",
    howToUse: [
      "Programs load automatically from the registry.",
      "Use the search bar to filter by name or publisher.",
      "Click 'Uninstall' on any program to remove it (launches the program's uninstaller).",
      "Toggle 'Show System Components' to include/exclude minor components.",
    ],
    tips: [
      "Some programs require admin privileges to uninstall.",
      "System components are hidden by default — toggle them if looking for a specific update or component.",
    ],
  },
  {
    id: "windowsupdate",
    label: "Windows Update",
    category: "Tools",
    icon: <CloudDownload className="w-5 h-5" />,
    summary: "View update history and check for pending Windows Updates.",
    description:
      "View your Windows Update installation history with status, KB article numbers, and support links. Check for pending updates that haven't been installed yet. Filter by installation status to find failed or successful updates.",
    howToUse: [
      "Update history loads automatically showing recent installations.",
      "Click 'Check for Updates' to scan for pending updates.",
      "Filter by status (Installed, Failed, Pending) using the tabs.",
      "Click any KB link to open the Microsoft support article.",
    ],
    tips: [
      "Failed updates may resolve by running 'DISM Repair' and 'SFC Scan' from Quick Tools first.",
      "Pending updates may require a system restart to complete installation.",
    ],
  },
  {
    id: "settings",
    label: "Settings",
    category: "Tools",
    icon: <Bell className="w-5 h-5" />,
    summary: "Configure app behavior, system tray, automatic admin elevation, Smart Alerts, and network defaults.",
    description:
      "Settings lets you customize the application. Configure dashboard and hardware refresh intervals, toggle process auto-refresh, switch between dark and light themes, set up system tray behavior (minimize to tray on close instead of quitting), enable 'Always Launch as Administrator' for automatic UAC elevation, open Overview > Smart Alerts for notification rules, and set network defaults for ping count and traceroute hops.",
    howToUse: [
      "Appearance: Switch between Dark and Light themes.",
      "Performance: Adjust dashboard and hardware refresh intervals, toggle process auto-refresh.",
      "System Tray: Enable 'Minimize to Tray on Close' to keep the app running in the background.",
      "Privileges & Administration: Enable 'Always Launch as Administrator' to automatically prompt for UAC elevation on startup.",
      "Notification Alerts: Click 'Configure Smart Alerts' (or navigate to Overview > Smart Alerts) to customize CPU, RAM, disk, event log, and BSOD alert thresholds.",
      "Network Defaults: Set default ping count and traceroute max hops.",
      "Click 'Reset Defaults' to restore all settings to their original values.",
    ],
    tips: [
      "Minimizing or closing to the system tray automatically pauses live view polling to conserve CPU.",
      "The system tray icon always shows live CPU and RAM stats in its tooltip.",
      "All settings are saved automatically and persist across sessions.",
    ],
  },
  {
    id: "admin",
    label: "Admin Mode",
    category: "Tools",
    icon: <ShieldCheck className="w-5 h-5" />,
    summary: "Understand admin privileges and how to relaunch with elevation.",
    description:
      "Many troubleshooting features require administrator privileges to function properly. The app detects whether it's running as admin and displays a banner when it's not. You can relaunch the app with admin elevation at any time via UAC, or opt into automatic UAC elevation on launch in Settings. Admin-gated features show a shield badge (🛡) on their buttons — clicking them when not elevated triggers a prompt to relaunch.",
    howToUse: [
      "Check the badge in the page header — it shows 'Admin' (green) or 'Not Admin' (amber).",
      "If you see the amber warning banner at the top, click 'Relaunch as Admin' to elevate.",
      "Enable 'Always Launch as Administrator' under Settings > Privileges & Administration to elevate automatically at launch.",
      "When attempting an admin-only action, you'll be prompted automatically.",
      "The app relaunches through UAC — you'll see a Windows permission dialog.",
    ],
    tips: [
      "Features that need admin: Quick Tools, service start/stop, BSOD Analyzer, Security event logs, HKLM startup items, CPU temperature sensors.",
      "Disk Analyzer admin features: drive optimization (defrag/retrim), error check with repair, mount/eject images, drive letter change, format volumes, disk rescan.",
      "Firewall Manager admin features: create, toggle, and delete firewall rules.",
      "You can dismiss the warning banner if you don't need admin features right now.",
    ],
  },
  {
    id: "envvars",
    label: "Environment Variables",
    category: "Tools",
    icon: <Terminal className="w-5 h-5" />,
    summary: "View and manage system and user environment variables with add, edit, and remove.",
    description:
      "The Environment Variables manager provides a comprehensive interface for viewing and editing both system-level and user-level environment variables. Variables are displayed in a searchable, sortable table with separate tabs for User and System scope. Edit existing values inline, add new variables with validation, or remove variables you no longer need. Path-type variables (like PATH) are displayed with each entry on its own line for easy reading and editing.",
    howToUse: [
      "Open Registry & Environment > Environment Variables from the sidebar — variables load automatically.",
      "Use the User/System tabs to switch between user-scoped and system-scoped variables.",
      "Search by variable name or value using the search bar.",
      "Click any variable row to select it and view its full value in the detail panel.",
      "Click 'Edit' to modify a variable's value — changes are applied immediately.",
      "Click 'Add Variable' to create a new environment variable with a name and value.",
      "Click 'Delete' to remove a variable — a confirmation dialog appears first.",
      "Path-type variables display each path entry separately for easier management.",
    ],
    tips: [
      "Editing system variables requires administrator privileges.",
      "Changes to environment variables may require restarting applications or the system to take effect.",
      "Be careful when editing PATH — removing critical entries can break command-line tools.",
    ],
  },
  {
    id: "hostsfile",
    label: "Hosts File Editor",
    category: "Tools",
    icon: <FileEdit className="w-5 h-5" />,
    summary: "Edit the Windows hosts file with syntax highlighting and entry management.",
    description:
      "The Hosts File Editor provides a user-friendly interface for managing the Windows hosts file (C:\\Windows\\System32\\drivers\\etc\\hosts). View all current entries in a structured table with IP address, hostname, and comment columns. Add new DNS override entries, remove existing ones, or toggle entries on and off by commenting/uncommenting them. Includes syntax validation to prevent malformed entries and a raw editor view for direct text editing.",
    howToUse: [
      "Open Network & Hosts from the sidebar and select the Hosts File pivot.",
      "Each row shows the active toggle, IP address, hostname, and inline comment.",
      "Add a new mapping with IP and hostname, or import curated blocklists (StevenBlack, OISD) with a virtualized preview.",
      "Toggle the switch on any entry to comment/uncomment it without deleting it.",
      "Use 'Discard' to revert unsaved edits, or 'Restore Default' to reset to clean Windows localhost loopback entries.",
      "Click 'Save' to write changes to disk (requires admin privileges).",
    ],
    tips: [
      "Editing the hosts file always requires administrator privileges.",
      "Use 127.0.0.1 mappings to block unwanted domains (ad servers, trackers, etc.).",
      "Changes take effect immediately for new connections — existing connections may use cached DNS.",
      "Toggle entries off instead of deleting them if you might need them again later.",
    ],
  },
  {
    id: "powerplans",
    label: "Power Plans",
    category: "Tools",
    icon: <Battery className="w-5 h-5" />,
    summary: "Manage Windows power plan settings for battery or performance optimization.",
    description:
      "The Power Plans manager lets you view, switch, and configure Windows power plans. See all available plans with their current active state and type (Balanced, High Performance, Power Saver, Ultimate Performance, or custom). Switch between plans instantly. View detailed plan settings including display timeout, sleep timeout, and processor power management parameters. Create custom plans or restore default power schemes.",
    howToUse: [
      "Open Performance & Hardware > Power Plans from the sidebar — all available plans load automatically.",
      "The currently active plan is highlighted with a green indicator.",
      "Click 'Activate' on any plan to switch to it immediately.",
      "Expand a plan card to view its detailed settings (display, sleep, processor states).",
      "Use 'Create Plan' to make a new custom power plan based on an existing template.",
      "Click 'Delete' to remove custom plans (built-in plans cannot be deleted).",
      "Click 'Restore Defaults' to reset power plans to Windows factory settings.",
    ],
    tips: [
      "High Performance and Ultimate Performance plans prevent CPU throttling but increase power usage.",
      "On laptops, switching to Power Saver can significantly extend battery life.",
      "Some plans may not appear on all hardware — Ultimate Performance requires manual activation on some systems.",
    ],
  },
  {
    id: "registry",
    label: "Registry Browser",
    category: "Tools",
    icon: <BookKey className="w-5 h-5" />,
    summary: "Read-only-by-default registry explorer with reversible tweaks, local backups, and .reg export.",
    description:
      "The Registry Browser provides a safe, read-only-by-default interface for navigating HKCU and HKLM inside the Registry & Environment hub. Opt into Edit Mode to modify values or apply curated Common Tweaks — every applied tweak can be reverted to its Windows default in one click, and every value edit, deletion, or tweak automatically records a prior-value snapshot in the Backups drawer with 1-click Restore and Regedit5 .reg file export.",
    howToUse: [
      "Open Registry & Environment from the sidebar — HKCU and HKLM load in read-only mode.",
      "Expand keys in the left tree or use the search bar to locate keys and values.",
      "Click 'Enable Edit Mode' when you intentionally want to modify values or apply Common Tweaks.",
      "In Common Tweaks, click 'Apply' to enable a preset or 'Revert' on any applied tweak to restore the Windows default.",
      "Open 'Backups' in the toolbar to restore any prior value in one click or export a standard .reg backup file.",
    ],
    tips: [
      "The Registry Browser always starts in read-only mode so browsing can never accidentally mutate a key.",
      "Both local snapshots (in the Backups drawer) and full key exports (%APPDATA%) are saved automatically before every write.",
      "HKLM modifications require administrator privileges.",
    ],
  },
  {
    id: "ostools",
    label: "OS Tools",
    category: "Tools",
    icon: <MonitorCheck className="w-5 h-5" />,
    summary: "Searchable catalog and launcher for built-in Windows 11 diagnostic and management consoles.",
    description:
      "OS Tools provides a searchable, categorized directory of Windows 11's native administrative and diagnostic consoles (such as Computer Management, Resource Monitor, Performance Monitor, Local Group Policy, Disk Management, and System Configuration). Filter by category or search by name, inspect the command and admin requirements for each console, and launch any utility directly in its native Windows window.",
    howToUse: [
      "Open Repair & OS Tools > Windows Snap-ins from the sidebar to browse the catalog of built-in Windows consoles.",
      "Filter by category (System Info, Repair, Network, Security, Events, Administration) or search by keyword.",
      "Click any tool card to expand its full description and exact executable/MSC command.",
      "Click 'Launch' on a card to open the native Windows utility in its own window.",
      "Tools marked with an Admin badge automatically prompt for Windows UAC elevation if needed.",
    ],
    tips: [
      "For in-app streaming CLI repair commands (SFC, DISM, Flush DNS, CHKDSK), use Quick Tools instead.",
      "Resource Monitor (resmon) and Performance Monitor (perfmon) complement the live charts in Performance Monitor.",
      "Click the expand arrow on any card to verify the underlying .msc or .exe command before launching.",
    ],
  },
  {
    id: "snapshots",
    label: "Snapshots",
    category: "Tools",
    icon: <Camera className="w-5 h-5" />,
    summary: "Create and compare system snapshots to track changes in services, drivers, and programs.",
    description:
      "Snapshots lets you capture point-in-time snapshots of your system's configuration and compare them to detect changes. Each snapshot records the state of installed services, startup items, device drivers, and installed programs. Compare any two snapshots side-by-side to see what was added, removed, or modified between them. Useful for tracking changes after software installs, Windows Updates, or troubleshooting sessions.",
    howToUse: [
      "Open Recovery & Snapshots > System Snapshots from the sidebar to view existing snapshots.",
      "Click 'Take Snapshot' to capture the current system state — it records services, startup items, drivers, and programs.",
      "Give each snapshot a descriptive name (e.g., 'Before driver update').",
      "Select two snapshots and click 'Compare' to see a side-by-side diff.",
      "The comparison view highlights added items (green), removed items (red), and modified items (amber).",
      "Click any changed item to see the specific field differences (version, status, etc.).",
      "Delete old snapshots you no longer need to free storage.",
    ],
    tips: [
      "Take a snapshot before and after installing software or running Windows Update to see exactly what changed.",
      "Snapshots are stored locally and persist across app sessions.",
      "Comparing snapshots after a BSOD can help identify a recently installed driver or service as the culprit.",
    ],
  },
];

const CATEGORIES = ["All", "Monitoring", "Analysis", "Tools"];

interface FeatureGuideProps {
  open: boolean;
  onClose: () => void;
  onOpenFeature?: (featureId: string) => void;
}

export default function FeatureGuide({ open, onClose, onOpenFeature }: FeatureGuideProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("All");
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const { navigateWithIntent } = useNavigationIntent();

  useDialogFocusTrap(dialogRef, open, { onClose });

  if (!open) return null;

  const selected = FEATURES.find((f) => f.id === selectedId);
  const filtered =
    categoryFilter === "All"
      ? FEATURES
      : FEATURES.filter((f) => f.category === categoryFilter);

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />

      {/* Panel */}
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="fixed top-0 right-0 z-50 h-full w-[66vw] max-w-[1200px]
                      glass-panel-strong border-l border-border
                      flex flex-col animate-slide-in shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 h-12 border-b border-border shrink-0">
          <h2 id={titleId} className="text-[14px] font-semibold text-text-primary">Feature Guide</h2>
          <button
            type="button"
            aria-label="Close feature guide"
            onClick={onClose}
            className="flex items-center justify-center w-7 h-7 rounded-md
                       text-text-tertiary hover:text-text-primary hover:bg-surface-hover
                       transition-all duration-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-border shrink-0">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => { setCategoryFilter(cat); setSelectedId(null); }}
              className={`h-7 px-3 rounded-md text-[11px] font-medium transition-all duration-200
                         ${categoryFilter === cat
                           ? "bg-accent/15 text-accent border border-accent/25"
                           : "text-text-tertiary hover:text-text-primary hover:bg-surface-hover border border-transparent"
                         }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Content */}
        <div className="flex-1 flex min-h-0">
          {/* Feature List */}
          <div className={`flex flex-col overflow-y-auto border-r border-border transition-all duration-300
                          ${selected ? "w-[280px] min-w-[280px]" : "w-full"}`}>
            {filtered.map((feature) => (
              <button
                key={feature.id}
                onClick={() => setSelectedId(feature.id)}
                className={`flex items-center gap-3 px-4 py-3 text-left transition-all duration-200
                           border-b border-border
                           ${selectedId === feature.id
                             ? "bg-accent/[0.06] border-l-2 border-l-accent"
                             : "hover:bg-surface-hover border-l-2 border-l-transparent"
                           }`}
              >
                <span className={`shrink-0 ${selectedId === feature.id ? "text-accent" : "text-text-tertiary"}`}>
                  {feature.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <span className={`text-[13px] font-medium block truncate
                    ${selectedId === feature.id ? "text-text-primary" : "text-text-secondary"}`}>
                    {feature.label}
                  </span>
                  {!selected && (
                    <span className="text-[11px] text-text-tertiary block truncate mt-0.5">
                      {feature.summary}
                    </span>
                  )}
                </div>
                <ChevronRight className={`w-3.5 h-3.5 shrink-0 transition-colors
                  ${selectedId === feature.id ? "text-accent/50" : "text-text-tertiary"}`} />
              </button>
            ))}
          </div>

          {/* Detail Card */}
          {selected && (
            <div className="flex-1 overflow-y-auto p-5 animate-fade-in">
              {/* Title */}
              <div className="flex items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-accent/15 text-accent">
                    {selected.icon}
                  </div>
                  <div>
                    <h3 className="text-[15px] font-semibold text-text-primary">{selected.label}</h3>
                    <span className="text-[11px] text-accent/60 font-medium uppercase tracking-wider">
                      {selected.category}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const targetRoute = selected.id === "admin" ? "settings" : selected.id;
                    if (onOpenFeature) {
                      onOpenFeature(targetRoute);
                    } else {
                      navigateWithIntent(targetRoute);
                      onClose();
                    }
                  }}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                             bg-accent/15 text-accent border border-accent/25 hover:bg-accent/25 transition-all shrink-0"
                >
                  <span>{selected.id === "admin" ? "Open Admin Settings" : "Open Tool"}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Description */}
              <p className="text-[13px] text-text-secondary leading-relaxed mb-5">
                {selected.description}
              </p>

              {/* How to Use */}
              <div className="mb-5">
                <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2.5">
                  How to Use
                </h4>
                <ol className="flex flex-col gap-2">
                  {selected.howToUse.map((step, i) => (
                    <li key={i} className="flex gap-2.5 text-[12.5px] text-text-secondary leading-relaxed">
                      <span className="flex items-center justify-center w-5 h-5 rounded-full
                                       bg-accent/10 text-accent text-[10px] font-bold shrink-0 mt-0.5">
                        {i + 1}
                      </span>
                      {step}
                    </li>
                  ))}
                </ol>
              </div>

              {/* Tips */}
              {selected.tips && selected.tips.length > 0 && (
                <div>
                  <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2.5">
                    Tips
                  </h4>
                  <div className="flex flex-col gap-2">
                    {selected.tips.map((tip, i) => (
                      <div
                        key={i}
                        className="flex gap-2 text-[12px] text-text-secondary leading-relaxed
                                   bg-surface rounded-lg px-3 py-2 border border-border"
                      >
                        <span className="text-warning shrink-0">💡</span>
                        {tip}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
