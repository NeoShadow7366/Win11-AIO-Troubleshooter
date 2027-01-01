<div align="center">

# 🛡️ AIO Troubleshooter

**All-In-One Windows 11 System Troubleshooting & Maintenance Tool**

[![Release](https://img.shields.io/github/v/release/NeoShadow7366/Win11-AIO-Troubleshooter?style=for-the-badge&color=60cdff)](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/releases)
[![License](https://img.shields.io/github/license/NeoShadow7366/Win11-AIO-Troubleshooter?style=for-the-badge&color=1a1a2e)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=for-the-badge&logo=windows)](https://www.microsoft.com/windows)
[![Built with Tauri](https://img.shields.io/badge/Built%20with-Tauri-FFC131?style=for-the-badge&logo=tauri&logoColor=white)](https://tauri.app)

A modern, accessible desktop application for diagnosing, repairing, and maintaining your Windows PC. Built with **Tauri v2** (Rust backend) and **React 18** (TypeScript frontend) around **16 Windows 11 Fluent Pivot Hubs**, an opt-in **Local AI Diagnostics Hub**, symptom-based guided workflows, high-density virtualization, and **WCAG 2.2 AA** accessibility.

[**Download Latest Release (v2.7.1) →**](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/releases/latest)

</div>

---

## ✨ Features at a Glance

Win11 AIO Troubleshooter organizes **33 specialized diagnostic and repair views** into **16 cohesive Windows 11 Fluent Pivot Hubs** with instant sidebar search, pinned favorites, and cross-view deep-linking:

| Hub / Capability | Description |
|------------------|-------------|
| 📊 **Dashboard & Symptom Workflows** | Live CPU/RAM/disk gauges, per-drive cards, IPs, specs, and *"What issue are you solving?"* guided workflows (Slow/Hot PC, BSOD/Crash, Internet/Wi-Fi, Disk Almost Full) |
| 🔔 **Smart Alerts** | Unified background alert engine monitoring CPU, memory pressure, disk space, and system thresholds (with AI inference suppression & opt-in AI Diagnostics mirroring) |
| ✨ **AI Diagnostics Hub** | Strictly opt-in, loopback-only Local AI Diagnostics (`Ollama` / OpenAI-compatible) with 3-step hardware-aware Setup Wizard, deterministic stats, PII-scrubbed `<evidence_dossier>` inspector, live 8-step progress, `validator.rs` safety guardrails, Playbook pinning, Mute Pattern, trend diffs, export, and scoped 6-turn Q&A |
| ⚙️ **Processes & Apps Hub** | Virtualized **Live Processes** (icons, disk I/O, priority, affinity, DLLs), **App Insights**, **Resource History**, and **User Sessions** |
| 📈 **Performance & Hardware Hub** | Multi-chart **Live Performance** telemetry, **Hardware & Sensors** (CPU/GPU thermals, DIMMs, S.M.A.R.T.), and **Power Plans** |
| 🚀 **Startup & Tasks Hub** | **Startup Apps** (Registry, Startup folders, impact ratings) and virtualized **Scheduled Tasks** |
| 💾 **Storage & Disks Hub** | Treemap space analyzer, virtualized largest files, partition layout, cleanup, optimize/TRIM, BitLocker, ISO/VHDX mount, and volume formatting |
| 💀 **Stability & Crash Center Hub** | Automated **Root-Cause Hypotheses**, ±5m **Crash Timeline**, **BSOD & Minidumps** analyzer, and daily **Reliability Monitor** |
| 📋 **Event Viewer** | Unified System, Application, and Security log browser with preset date ranges, debounced filtering, and pagination |
| 🌐 **Network & Hosts Hub** | **Network Diagnostics** (TCP connections, ping, traceroute, DNS, Wi-Fi) and virtualized **Hosts File Editor** (100k+ blocklists, Discard & Restore Default) |
| 🛡️ **Security & Firewall Hub** | **Security Posture** (Defender, BitLocker, UAC, listening ports) and virtualized **Firewall Rules** manager with presets |
| 🛠️ **Repair & OS Tools Hub** | **25 CLI tools** with command/duration previews & live **Stop** button, split **Quick Tune-Up (~60s)** & **Deep OS Repair (25–45m)** routines, plus **Windows Snap-ins** |
| 🔧 **Services & Drivers Hub** | Virtualized **Services Manager** (Start/Stop/Restart + `Automatic`/`Manual`/`Disabled` startup type with critical-service protection), **Service Event Logs**, and **Device Drivers** |
| 📦 **Programs & Updates Hub** | Virtualized **Installed Programs** manager/uninstaller and **Windows Update** KB history & pending scan |
| 🗝️ **Registry & Environment Hub** | **Registry Browser** (reversible tweaks, automatic edit **Backups** with 1-click **Restore**, full Regedit5 `.reg` export) and **Environment Variables** (`PATH` editor) |
| 📸 **Recovery & Snapshots Hub** | Point-in-time **System Snapshots** (side-by-side diffs with deep-links) and Windows **Restore Points** |
| 🔗 **Contextual Deep-Linking** | One-click jumps across hubs (BSOD faulting module → Driver Manager, PID/port → Process Manager, disk card → Storage & Disks, snapshot diff → target manager) |
| 🔍 **Command Palette** | Raycast-style spotlight (`Ctrl+K` / `F1`) indexing all 16 hubs, 33 sub-views, symptom workflows, and instant actions |
| 📄 **Export Reports (Redact PII)** | Global header HTML system report export with opt-in **Redact PII** mode scrubbing external IP, hostname, and Windows username |
| ♿ **WCAG 2.2 AA & Zoom** | `4.5:1+` contrast in Dark & Light modes, modal focus traps, WAI-ARIA `tablist`/`tree`/`switch`/`log` roles, `prefers-reduced-motion`, and WebView2 zoom up to `200%` |
| 🔐 **Smart Admin Mode** | Non-admin diagnostics work immediately; one-click UAC **Relaunch as Admin** automatically exits the unprivileged window and tray icon |
| ⌨️ **Keyboard Shortcuts** | `Ctrl+K`/`F1` palette, `Ctrl+,` settings, `Ctrl+Shift+T` theme, `Ctrl+1–8` hubs, `Ctrl+=`/`-`/`0` zoom, `Escape` modal close |

---

## 📊 Dashboard & Symptom-Based Guided Workflows

Your system's health and starting point for troubleshooting:

- **"What issue are you solving?" (`SymptomTroubleshooter`)** — Goal-oriented diagnostic cards on the Dashboard and Command Palette for **Slow or Hot PC**, **BSOD or Unexpected Crash**, **No Internet / Slow Wi-Fi**, and **Disk Almost Full**, launching curated multi-step checks with contextual deep-links
- **Live Resource Gauges** — Zero-CLS circular gauges for CPU, memory, and total storage utilization
- **Network Information** — Internal and external IP addresses with one-click copy to clipboard
- **Per-Disk Storage Cards** — Drive type (SSD/HDD/NVMe), filesystem, capacity bar, and one-click deep-linking straight to **Storage & Disks**
- **System Specs** — OS build, processor, GPU, hostname, and uptime

---

## ⚙️ Processes & Apps Hub

Consolidates **Live Processes**, **App Insights**, **Resource History**, and **User Sessions** under a single Fluent Pivot Hub:

- **Virtualized Process Table** — Smoothly scrolls thousands of processes with PID, CPU%, memory, disk read/write I/O, and batched executable icon extraction
- **Detail Panel & Priority** — Inspect command line, threads, company, loaded paths, and adjust process priority (`Idle` → `Realtime`) or terminate processes
- **Cross-Page Favorites** — Star `.exe` processes in **Live Processes** and inspect correlated Windows Event Logs and install/AppData paths in **App Insights**
- **Resource History & User Sessions** — Track cumulative CPU time, peak memory, and disk I/O per app, or manage active Console/RDP user sessions

---

## 🔧 Services & Drivers Hub

Unified control over **Services**, **Service Event Logs**, and **Device Drivers**:

- **Start / Stop / Restart & Startup Type** — Control service state and configure startup mode (`Automatic`, `Manual`, `Disabled`) via `set_service_start_type`, protected by `CRITICAL_SERVICES` guardrails and sanitized PowerShell execution
- **Contextual Deep-Links** — Jump directly from a running service's PID into **Process Manager**, or from a **BSOD Analyzer** faulting module directly into **Device Drivers**
- **Service Event Logs & WMI Insights** — Inspect binary paths, dependencies, WMI metadata, and correlated System event logs
- **Virtualized Driver Inventory** — Filter kernel and hardware drivers by device class, signing status, and problem codes

---

## 🛠️ Repair & OS Tools Hub

Combines **25 streaming CLI maintenance tools**, **two time-transparent guided repair routines**, and native **Windows Snap-ins** (`devmgmt.msc`, `resmon`, `msinfo32`, etc.):

### 25 System Tools Across 5 Categories

| Category | Tools | Description |
|----------|-------|-------------|
| **System Repair** | 5 tools | Restore Point → DISM → SFC → Check Disk → Component Cleanup |
| **Network** | 6 tools | Flush DNS → Display DNS → Release/Renew → Reset IP → Winsock → Restart Adapters |
| **Performance** | 6 tools | Clear Temp → Disk Cleanup → Empty Recycle Bin → Update Cache → Defrag → Energy Report |
| **Security & Policy** | 3 tools | Defender Scan → GP Update → View Credentials |
| **Diagnostics** | 5 tools | System Info → DxDiag → Battery → WiFi Report → Memory Diagnostic |

### Key Safety & Execution Features
- **Command & Duration Previews** — Every tool card displays the exact underlying CLI command and estimated runtime before execution
- **Live Terminal with Stop Button** — `requestAnimationFrame`-buffered real-time output (`role="log"`) with copy-to-clipboard and an interactive **Stop** button (`cancel_cli_tool` via `taskkill /T /F`) to safely abort long-running scans
- **Admin Badges & Real-Time Search** — Clear privilege indicators and instant keyword filtering across all 25 tools

### 💚 Guided Repair Routines: Quick Tune-Up vs. Deep OS Repair

Instead of mixing 10-second cache cleanups with 30-minute OS image repairs, v2.5.0 provides two dedicated sequential workflows with **Run**, **Skip**, and live **Stop** controls:

| Routine | Est. Duration | Focus & Included Steps |
|---------|---------------|------------------------|
| ⚡ **Quick Tune-Up** | **~60 seconds** | Fast, safe everyday maintenance — clears temporary files, empties Recycle Bin, flushes stale DNS cache, and runs a quick Defender check without lengthy disk/image scans |
| 🛡️ **Deep OS Repair** | **25–45 minutes** | Comprehensive system recovery in best-practice order — Create Restore Point → DISM Component Store Repair → SFC System File Scan → Check Disk |

---

## 💀 Stability & Crash Center Hub

End-to-end crash forensics across four Fluent Pivot tabs:

- **Root-Cause Hypotheses** — Automated crash pattern analysis correlating WER reports, bugcheck codes, and crash dump configuration
- **Crash Timeline** — ±5-minute correlated timeline linking BSODs, `Kernel-Power 41` events, application crashes, and driver warnings
- **BSOD & Minidumps** — Scans `C:\Windows\Minidump` for bugcheck codes, parameters, faulting driver modules (1-click deep-link to **Driver Manager**), and crash-time processes (1-click deep-link to **Process Manager**)
- **Reliability Monitor** — Daily `1–10` Windows stability index chart and categorized failure history

---

## 📋 Event Viewer

Unified Windows Event Log browser across **System**, **Application**, and **Security** channels:

- **Preset & Custom Date Ranges** — **Today**, **Last 7 Days**, **Last 30 Days**, or **Custom Range** with clean filter reset behavior
- **Debounced Filtering** — Filter by severity (**Critical**, **Error**, **Warning**) and provider/source without per-keystroke query storms, plus scoped `F3` search focus
- **Expandable Details & Server-Side Pagination** — Inspect full event payloads across thousands of log entries

---

## 💾 Storage & Disks Hub

Comprehensive disk analysis and volume management:

- **Space Analysis & Virtualized Largest Files** — Interactive folder treemap drill-down, file-type breakdown, and virtualized largest-file lists
- **Partitions & Volumes** — Visual physical disk partition bars, drive letter reassignment, ISO/VHD/VHDX mount & eject, BitLocker encryption status, disk quotas, Storage Sense toggle, VSS shadow copies, and double-confirmed non-system volume formatting
- **Disk Maintenance** — Targeted cache cleanup, SSD TRIM / HDD defragmentation, and file system error checking

---

## 🌐 Network & Hosts & 🛡️ Security & Firewall Hubs

- **Network Diagnostics** — Active TCP connections, configurable Ping & Traceroute, DNS lookups, and Wi-Fi signal/SSID telemetry
- **Hosts File Editor** — Virtualized editor capable of handling **100,000+ domain blocklists** smoothly, complete with **Discard** unsaved changes and **Restore Default** Windows loopback hosts safety controls
- **Security Posture & Firewall Rules** — At-a-glance status for Windows Defender, BitLocker, UAC, and listening ports (with PID deep-links to **Process Manager**), paired with a virtualized inbound/outbound **Firewall Rules** browser and presets

---

## 🗝️ Registry & Environment & 📸 Recovery & Snapshots Hubs

- **Registry Browser** — Inspect `HKCU`/`HKLM` keys, apply or **Revert** curated `COMMON_TWEAKS` in one click, restore previous edits from the automatic local **Backups** drawer, and export spec-compliant Regedit5 `.reg` files (`DWord`, `QWord`, `Binary`, `ExpandString`, `MultiString`, `String`, and deletions)
- **Environment Variables** — Browse User/System variables and edit `PATH` entries cleanly
- **System Snapshots & Restore Points** — Capture point-in-time software, driver, and service snapshots with side-by-side diff comparison (deep-linking straight to changed items) alongside Windows System Restore checkpoint creation and rollback

---

## ♿ Accessibility (WCAG 2.2 AA) & Theme Parity

- **Dark & Light Mode Parity** — Glassmorphic Dark Mode and crisp Light Mode engineered for `4.5:1+` text and badge contrast (`--color-on-accent`) with zero dark-surface leaks
- **Keyboard & Screen Reader Semantics** — Standardized WAI-ARIA `FluentPivotBar` (`role="tablist"` with Arrow/Home/End navigation), `<FluentSwitch />` (`role="switch"`), `role="tree"` registry navigation, `role="log"` live CLI output, and stacked modal focus trapping (`useDialogFocusTrap`)
- **Motion & Scaling** — Respects OS `prefers-reduced-motion` preferences and supports native WebView2 zoom up to `200%`

---

## 📄 Export Reports

Generate shareable diagnostic reports from anywhere in the app:

- **Global Header Action** — Click **Export Report** in the top application bar from any hub
- **Comprehensive HTML Output** — Self-contained, styled HTML report bundling OS/hardware specs, live CPU/RAM metrics, per-disk storage, and BSOD/stability history
- **Redact PII Mode** — Optional privacy toggle that automatically scrubs external IP addresses, hostnames, and Windows usernames so reports can be safely attached to public GitHub issues or support threads

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+K` / `F1` | Toggle Command Palette (search hubs, sub-tools, symptom workflows & quick actions) |
| `Ctrl+,` | Open Settings |
| `Ctrl+Shift+T` / `Ctrl+Shift+L` | Toggle between Dark and Light themes |
| `Ctrl+1` | Dashboard |
| `Ctrl+2` | Processes & Apps Hub |
| `Ctrl+3` | Services & Drivers Hub |
| `Ctrl+4` | Performance & Hardware Hub |
| `Ctrl+5` | Network & Hosts Hub |
| `Ctrl+6` | Repair & OS Tools Hub |
| `Ctrl+7` | Startup & Tasks Hub |
| `Ctrl+8` | Event Viewer |
| `Ctrl+=` / `Ctrl++` | Zoom In (up to `200%`) |
| `Ctrl+-` | Zoom Out |
| `Ctrl+0` | Reset Zoom (`100%`) |
| `Ctrl+/` | Toggle Feature Guide / page help |
| `F3` | Focus search filter (scoped within Event Viewer) |
| `Escape` | Close topmost modal, drawer, or Command Palette (restores focus) |

---

## 🔐 Admin Mode

Smart, non-intrusive privilege management:

- **Auto-Detection & Header Badge** — Displays clear **Admin** or **Not Admin** status on launch with a dismissible informational banner
- **Smart Action Gating** — Read-only diagnostics and user-level utilities work without elevation; administrator-only actions explain why elevation is needed before prompting
- **Clean One-Click UAC Elevation** — Clicking **Relaunch as Admin** triggers Windows UAC and **automatically exits the unprivileged window and system tray icon** once the elevated instance starts

---

## 🚀 Installation

Download the latest **v2.7.1** release assets from [**GitHub Releases**](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/releases/latest):

### Option 1: Enterprise MSI Installer (Recommended)
Download `AIO-Troubleshooter-v2.7.1-x64.msi` and run the Windows Installer package.

### Option 2: NSIS Setup Installer
Download `AIO-Troubleshooter-v2.7.1-Setup.exe` for a fast, compact setup wizard.

### Option 3: Portable ZIP Edition
Download `AIO-Troubleshooter-v2.7.1-Portable.zip`, extract anywhere, and run `aio-troubleshooter.exe` directly — no installation required.

> **Checksum Verification**: Verify downloaded artifacts against `SHA256SUMS.txt` attached to each release.

### Requirements
- **OS**: Windows 10 or Windows 11 (x64)
- **Runtime**: WebView2 (pre-installed on Windows 11; [download for Windows 10](https://developer.microsoft.com/en-us/microsoft-edge/webview2/))

---

## 🏗️ Building from Source

### Prerequisites
- [Rust](https://rustup.rs/) (latest stable)
- [Node.js](https://nodejs.org/) (v18+)
- [WebView2](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)

### Steps

```bash
# Clone the repository
git clone https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter.git
cd Win11-AIO-Troubleshooter

# Install frontend dependencies
npm install

# Run in development mode
npx tauri dev

# Build for production
npx tauri build
```

The release build outputs to:
- `src-tauri/target/release/aio-troubleshooter.exe`
- `src-tauri/target/release/bundle/msi/` (MSI installer)
- `src-tauri/target/release/bundle/nsis/` (NSIS setup)

---

## 🏛️ Architecture

```
Win11-AIO-Troubleshooter/
├── src/                                    # React 18 frontend (Strict TypeScript)
│   ├── api/                                # 100% strongly-typed Tauri IPC clients
│   ├── components/
│   │   ├── hubs/                           # 11 multi-tab Windows 11 Fluent Pivot Hubs
│   │   │   ├── ProcessesHub.tsx            # Live Processes, App Insights, History, Users
│   │   │   ├── PerfHardwareHub.tsx         # Live Performance, Hardware & Sensors, Power Plans
│   │   │   ├── StartupTasksHub.tsx         # Startup Apps & Scheduled Tasks
│   │   │   ├── StabilityCenterHub.tsx      # Hypotheses, Crash Timeline, BSOD, Reliability
│   │   │   ├── NetworkHub.tsx              # Network Diagnostics & Hosts File Editor
│   │   │   ├── SecurityHub.tsx             # Security Posture & Firewall Rules
│   │   │   ├── RepairUtilitiesHub.tsx      # Repair & Tune-Up + Windows Snap-ins
│   │   │   ├── ServicesDriversHub.tsx      # Services, Service Event Logs, Device Drivers
│   │   │   ├── ProgramsUpdatesHub.tsx      # Installed Programs & Windows Update
│   │   │   ├── RegistryEnvHub.tsx          # Registry Browser & Environment Variables
│   │   │   └── RecoverySnapshotsHub.tsx    # System Snapshots & Restore Points
│   │   ├── FluentPivotBar.tsx              # WAI-ARIA tablist pivot bar & FluentPivotHub shell
│   │   ├── FluentSwitch.tsx                # Accessible Windows 11 role="switch" control
│   │   ├── SymptomTroubleshooter.tsx       # "What issue are you solving?" guided workflows
│   │   ├── CommandPalette.tsx              # Raycast-style spotlight (Ctrl+K / F1)
│   │   ├── Dashboard.tsx                   # System gauges, disks, IPs, specs & workflows
│   │   ├── SmartAlerts.tsx                 # Threshold alert rules & live evaluation
│   │   ├── ProcessManager.tsx              # Virtualized process table, icons, priority
│   │   ├── AppInsights.tsx                 # Grouped app processes, events & paths
│   │   ├── AppHistory.tsx                  # Per-app cumulative CPU, RAM & disk I/O
│   │   ├── UsersPage.tsx                   # Active Windows user sessions & sign-out
│   │   ├── PerformanceMonitor.tsx          # Real-time CPU, RAM, GPU, disk & net charts
│   │   ├── HardwareHealth.tsx              # CPU/GPU thermals, DIMMs & S.M.A.R.T.
│   │   ├── PowerPlanManager.tsx            # Active power scheme & timeout controls
│   │   ├── StartupManager.tsx              # Registry/folder/task startup toggles
│   │   ├── TaskScheduler.tsx               # Virtualized Windows Task Scheduler manager
│   │   ├── DiskAnalyzer.tsx                # Space treemap, largest files, maintenance
│   │   ├── DiskMaintenanceTab.tsx          # Cleanup, optimize/TRIM, error check, mount
│   │   ├── DiskPartitionsTab.tsx           # Visual physical disk partition layout
│   │   ├── DiskVolumesTab.tsx              # BitLocker, drive letters, format, quotas
│   │   ├── CrashInvestigation.tsx          # Automated root-cause crash hypotheses
│   │   ├── CrashTimeline.tsx               # ±5m correlated BSOD & error event timeline
│   │   ├── BsodAnalyzer.tsx                # Minidump bugcheck & faulting module analyzer
│   │   ├── ReliabilityHistory.tsx          # Daily 1–10 stability index & failure breakdown
│   │   ├── EventViewer.tsx                 # Unified event log browser (+ EventViewerModals)
│   │   ├── NetworkDiagnostics.tsx          # Connections, ping, traceroute, DNS, Wi-Fi
│   │   ├── HostsFileEditor.tsx             # Virtualized 100k+ hosts & blocklist editor
│   │   ├── SecurityDashboard.tsx           # Defender, BitLocker, UAC & open ports
│   │   ├── FirewallViewer.tsx              # Virtualized Windows Firewall rule CRUD
│   │   ├── QuickTools.tsx                  # 25 CLI tools, Quick Tune-Up & Deep OS Repair
│   │   ├── OsTools.tsx                     # Native Windows 11 administrative snap-ins
│   │   ├── ServicesManager.tsx             # Virtualized services & startup type config
│   │   ├── ServiceInsights.tsx             # Service WMI details & correlated events
│   │   ├── DriverManager.tsx               # Virtualized kernel/device driver inventory
│   │   ├── InstalledPrograms.tsx           # Virtualized software list & uninstaller
│   │   ├── WindowsUpdate.tsx               # Installed KB history & pending update scan
│   │   ├── RegistryBrowser.tsx             # HKCU/HKLM tree, reversible tweaks, backups, .reg
│   │   ├── EnvironmentVars.tsx             # User/System variables & PATH editor
│   │   ├── SystemSnapshots.tsx             # State snapshots & side-by-side diffs
│   │   ├── RestorePoints.tsx               # System Restore checkpoints & rollback
│   │   ├── SettingsPage.tsx                # Refresh intervals, tray & alert preferences
│   │   ├── FeatureGuide.tsx                # Interactive built-in help drawer
│   │   ├── ExportButton.tsx                # Global HTML report export + Redact PII
│   │   ├── ConfirmDialog.tsx               # Focus-trapped confirmation modal
│   │   ├── ToastProvider.tsx               # Toast notification system
│   │   ├── Layout.tsx                      # Admin gating, shortcuts, zoom & routing
│   │   ├── Sidebar.tsx                     # 15-hub navigation, sub-tool filter & pins
│   │   └── TitleBar.tsx                    # Custom window chrome & global actions
│   ├── hooks/
│   │   ├── useNavigationIntent.tsx         # Hub route aliases & cross-view deep-linking
│   │   ├── useVirtualList.ts               # Zero-dependency 1.5k–150k+ row virtualizer
│   │   ├── useDialogFocusTrap.ts           # WCAG 2.2 AA stacked modal focus trap & Escape
│   │   └── useSettings.ts                  # Persistent localStorage settings hook
│   ├── utils/updateChecker.ts              # GitHub release update checker
│   ├── types/index.ts                      # Strict TypeScript domain & IPC definitions
│   └── main.tsx                            # Application entry point
├── src-tauri/                              # Rust native backend (Tauri v2)
│   └── src/
│       ├── commands/
│       │   ├── system_info.rs              # CPU, RAM, disk, IP queries
│       │   ├── processes.rs                # Process listing, details, batched icons, priority
│       │   ├── services.rs                 # Service control, startup type & WMI queries
│       │   ├── event_logs.rs               # Windows Event Log access
│       │   ├── crash_logs.rs               # Multi-source log querying
│       │   ├── app_insights.rs             # App search + event correlation
│       │   ├── bsod_analyzer.rs            # Minidump + WER analysis
│       │   ├── cli_tools.rs                # 25 CLI tool streaming executor + cancel_cli_tool
│       │   ├── favorites.rs                # Persistent favorites (JSON)
│       │   ├── hardware_health.rs          # Hardware sensor & S.M.A.R.T. monitoring
│       │   ├── health_score.rs             # System health scoring
│       │   ├── startup_manager.rs          # Startup item management
│       │   ├── network_diagnostics.rs      # Network tools & connections
│       │   ├── disk_analyzer.rs            # Disk space analysis
│       │   ├── disk_management.rs          # Partitions, volumes, cleanup
│       │   ├── firewall.rs                 # Firewall rule CRUD
│       │   ├── driver_manager.rs           # Device driver queries
│       │   ├── installed_programs.rs       # Registry program listing
│       │   ├── task_scheduler.rs           # Scheduled task management
│       │   ├── restore_points.rs           # System Restore operations
│       │   ├── windows_update.rs           # Windows Update queries
│       │   ├── users.rs                    # User session management
│       │   ├── app_history.rs              # Per-app resource aggregation
│       │   ├── export.rs                   # HTML report generation
│       │   └── admin.rs                    # Admin check & clean UAC relaunch
│       ├── utils/powershell.rs             # Sanitized PowerShell execution wrapper
│       └── lib.rs                          # Command registration & live tray telemetry
└── package.json                            # Frontend scripts & dependencies
```

### Tech Stack
| Layer | Technology |
|-------|-----------|
| **Frontend** | React 18, TypeScript (Strict), Tailwind CSS v4, Lucide Icons |
| **Backend** | Rust, Tauri v2, Tokio (async), Serde (serialization), Sysinfo |
| **IPC Layer** | 100% Strongly-Typed Services (`src/api/*`) |
| **Accessibility & UI** | Windows 11 Fluent Pivot Hubs, WAI-ARIA 1.2, WCAG 2.2 AA Contrast & Focus Traps |
| **System Queries** | Win32 APIs, WMI/CIM, Registry (`winreg`), Sanitized PowerShell |
| **Testing** | Vitest, React Testing Library, jsdom (**64 test files, 272 unit tests**) + Cargo (**98 Rust unit tests**) + Playwright Real Desktop WebView2 E2E |
| **Build & Release** | Vite (frontend), Cargo (native backend), NSIS, WiX (MSI) |

---

## 🧪 Testing & Quality Assurance

The codebase includes an extensive automated test suite covering all **16 Fluent Pivot Hubs**, **33 diagnostic and repair views**, virtualization and modal focus-trap hooks, dialogs, layouts, strongly-typed API clients (**64 test files / 272 unit tests**), **98 Rust backend unit tests** (including 6 golden synthetic AI evaluation fixtures), and **Playwright Real Desktop WebView2 E2E tests**:

```bash
# Run the complete frontend automated test suite (64 test files / 272 unit tests):
npm test

# Run frontend typechecking and production build:
npm run build

# Verify Rust backend compilation and unit tests (98 Rust unit tests):
cargo test --lib --manifest-path src-tauri/Cargo.toml

# Run Real Desktop WebView2 Playwright E2E tests (mock loopback Ollama):
npm run test:e2e

# Run Real Desktop WebView2 Playwright E2E tests including live local Ollama (gemma3:4b):
npm run test:e2e:live-ollama
```

---

## 🚀 Release Process & Distribution

Win11-AIO-Troubleshooter features an automated release pipeline for both local builds and GitHub Actions releases.

For the complete guide, see [**Release Process & Distribution Guide**](docs/RELEASE_PROCESS.md).

### Quick Local Release
Run the PowerShell release script to automatically verify gates, synchronize versions, compile native binaries, package installers, and generate SHA-256 checksums:

```powershell
# Preview release without changes (Dry Run):
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump patch -DryRun

# Build and package a patch release:
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump patch

# Create Git release tag and push to GitHub:
powershell -ExecutionPolicy Bypass -File scripts\release.ps1 -Bump minor -CreateTag -Push
```

Generated release artifacts in `dist-release/v2.7.1/`:
- `AIO-Troubleshooter-v2.7.1-Setup.exe` (NSIS Installer)
- `AIO-Troubleshooter-v2.7.1-x64.msi` (Enterprise MSI Installer)
- `AIO-Troubleshooter-v2.7.1-Portable.zip` (Portable Edition)
- `SHA256SUMS.txt` (Cryptographic verification manifest)

---

## 📄 License

This project is open source. See [LICENSE](LICENSE) for details.

---

<div align="center">

**Made with ❤️ for the Windows community**

[Report a Bug](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/issues) · [Request a Feature](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/issues)

</div>
