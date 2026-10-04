<div align="center">

# 🛡️ AIO Troubleshooter

**All-In-One Windows 11 System Troubleshooting & Maintenance Tool**

[![Release](https://img.shields.io/github/v/release/NeoShadow7366/Win11-AIO-Troubleshooter?style=for-the-badge&color=60cdff)](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/releases)
[![License](https://img.shields.io/github/license/NeoShadow7366/Win11-AIO-Troubleshooter?style=for-the-badge&color=1a1a2e)](LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?style=for-the-badge&logo=windows)](https://www.microsoft.com/windows)
[![Built with Tauri](https://img.shields.io/badge/Built%20with-Tauri-FFC131?style=for-the-badge&logo=tauri&logoColor=white)](https://tauri.app)

A modern, beautiful desktop application for diagnosing, repairing, and maintaining your Windows PC. Built with **Tauri** (Rust backend) and **React** (TypeScript frontend) for blazing-fast performance in a lightweight package.

[**Download Latest Release →**](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/releases/latest)

</div>

---

## ✨ Features at a Glance

| Feature | Description |
|---------|-------------|
| 📊 **Dashboard** | Real-time system gauges, per-disk storage, network IPs, hardware specs |
| ⚙️ **Process Manager** | Inspect, kill, and favorite processes with icons, disk I/O, priority controls |
| 🔧 **Services Manager** | Start/stop/restart services with WMI insights and Google search |
| 📋 **Event Viewer** | Unified log browser with preset date ranges and advanced filtering |
| 🔍 **App Insights** | Search apps, view related processes/events, open file paths in Explorer |
| ⚡ **Service Insights** | Favorite services grid with detailed WMI data and event correlation |
| 🛠️ **Quick Tools** | 25 system tools across 5 categories in best-practice order |
| 💚 **PC Healthcare** | Guided 10-step system health routine with Run/Skip controls |
| 💀 **BSOD Analyzer** | Minidump crash analysis with structured data and web search |
| 🌡️ **Hardware Health** | CPU temps, GPU stats, memory modules, disk S.M.A.R.T. data |
| 🚀 **Startup Manager** | Toggle startup items with color-coded impact ratings |
| 🌐 **Network Diagnostics** | Active connections, ping, traceroute, DNS lookup, WiFi info |
| 💾 **Disk Analyzer** | Treemap space analysis, partition layout, cleanup, optimize, BitLocker, format |
| 🛡️ **Firewall Manager** | Browse, create, toggle, and delete Windows Firewall rules with presets |
| 🔌 **Driver Manager** | View installed device drivers with version, signing, and status info |
| 📦 **Installed Programs** | View, search, and uninstall programs with system component toggle |
| ⏰ **Task Scheduler** | Browse, enable/disable, and run scheduled tasks on demand |
| 🔄 **Restore Points** | View, create, and restore System Restore points |
| ☁️ **Windows Update** | View update history and check for pending Windows Updates |
| 👥 **Users** | View logged-in user sessions with resource usage and sign-out |
| 📊 **App History** | Per-application resource usage with sortable table and stat cards |
| ⚙️ **Settings** | Configure refresh intervals, system tray, notification alerts, network defaults |
| 📖 **Feature Guide** | Interactive help panel with step-by-step instructions for every feature |
| 🔐 **Admin Detection** | Auto-detects privileges, one-click UAC elevation when needed |
| 🌓 **Theme Toggle** | Dark/light mode with smooth transitions |
| 🔍 **Command Palette** | Raycast-style spotlight (`Ctrl+K` / `F1`) indexing all 29 views + instant actions |
| 📄 **Export Reports** | Generate comprehensive HTML system reports |
| ⌨️ **Keyboard Shortcuts** | `Ctrl+K`/`F1` palette, `Ctrl+,` settings, `Ctrl+Shift+T` theme, `Ctrl+1-9` pages |

---

## 📊 Dashboard

Your system's health at a glance:

- **Live Resource Gauges** — CPU, memory, and total disk usage with smooth animated circular gauges
- **Network Information** — Internal and external IP addresses with one-click copy to clipboard
- **Per-Disk Storage** — Individual cards for every attached drive showing name, type (SSD/HDD), filesystem, and usage bar
- **System Specs** — OS version, processor, GPU, hostname, and uptime

---

## ⚙️ Process Manager

Full visibility into running processes:

- **Process List** — Sortable table with PID, name, CPU%, memory, and status
- **Process Icons** — Automatically extracted application icons displayed inline
- **Detail Panel** — Click any process to see command line, threads, company, file path, and more
- **"What is this?"** — One-click Google search to learn about unknown processes
- **Favorites** — Star processes to track them across App Insights
- **Kill Process** — Terminate any process directly (requires admin for protected processes)
- **Disk I/O** — Per-process disk read/write activity displayed inline
- **Priority Controls** — Change process priority (Idle → Realtime) from the detail panel
- **System Process Toggle** — Show/hide system-level processes for a cleaner view

---

## 🔧 Services Manager

Complete control over Windows services:

- **Service Grid** — All services with status badges, start type, and display name
- **Quick Filters** — Toggle between All, Running, and Stopped services
- **Start / Stop / Restart** — One-click service control (requires admin)
- **Insight Panel** — WMI-sourced details including description, executable path, PID, and start mode
- **"What is this?"** — Google search for any service
- **Favorites** — Star services for quick access in Service Insights

---

## 📋 Event Viewer

Unified Windows Event Log browser (combines the functionality of Event Logs + Crash Logs):

- **Preset Date Ranges** — One-click buttons for **Today**, **Last 7 Days**, **Last 30 Days**, or **Custom Range**
- **Log Source Toggles** — System, Application, and Security logs
- **Level Filtering** — All, Critical, Error, or Warning
- **Source Filter** — Text search to narrow by event source/provider
- **Expandable Rows** — Click any event to read the full message
- **Server-Side Pagination** — Navigate through thousands of events with page controls

---

## 🔍 App Insights

Deep dive into any application:

- **Search by Name** — Type any app name to find matching processes and events
- **Favorited Apps** — Starred processes appear at the top for instant access
- **Live Process Data** — PID, CPU, memory, and status for all matching processes
- **Related Event Logs** — Correlated system events filtered by the app's source name
- **Clickable Paths** — Exe path, install directory, and AppData folder open directly in File Explorer

---

## ⚡ Service Insights

Dedicated service analysis page:

- **Favorites Grid** — Your starred services displayed as quick-access cards
- **Searchable Service List** — Find any service by name or display name
- **Detail Panel** — WMI data (description, executable, start mode, state, PID) + related System event logs
- **"What is this?"** — Google search for unfamiliar services

---

## 🛠️ Quick Tools

**25 system tools** organized into **5 categories**, ordered by best practice:

### Categories

| Category | Tools | Description |
|----------|-------|-------------|
| **System Repair** | 5 tools | Restore Point → DISM → SFC → Check Disk → Component Cleanup |
| **Network** | 6 tools | Flush DNS → Display DNS → Release/Renew → Reset IP → Winsock → Restart Adapters |
| **Performance** | 6 tools | Clear Temp → Disk Cleanup → Empty Recycle Bin → Update Cache → Defrag → Energy Report |
| **Security & Policy** | 3 tools | Defender Scan → GP Update → View Credentials |
| **Diagnostics** | 5 tools | System Info → DxDiag → Battery → WiFi Report → Memory Diagnostic |

### Key Features
- **Best-Practice Ordering** — Tools within each category are ordered from safest/first to most impactful/last
- **Admin Badges** — Each tool clearly indicates whether admin privileges are required
- **Detailed Info** — ℹ️ button on every tool card explains what it does and when to use it
- **Live Terminal Output** — Real-time streaming output with copy-to-clipboard support

---

## 💚 PC Healthcare Routine

A guided **10-step system health checkup** that walks you through the most important maintenance tools in the correct order:

| Step | Tool | Why |
|------|------|-----|
| 1 | Create Restore Point | Safety checkpoint before making changes |
| 2 | Defender Quick Scan | Check for malware that could cause issues |
| 3 | Clear Temp Files | Free up disk space quickly |
| 4 | Disk Cleanup | Deep clean system caches |
| 5 | Empty Recycle Bin | Free up space by emptying the Recycle Bin |
| 6 | DISM Repair | Repair the Windows component store |
| 7 | SFC Scan | Fix system files using the repaired store |
| 8 | Flush DNS | Clear stale DNS entries |
| 9 | Clear Update Cache | Fix stuck Windows Updates |
| 10 | Check Disk | Verify disk integrity |

- **Run / Skip** controls on each step
- **Progress tracking** with ✓ completed, ⏭ skipped, and ▸ current indicators
- **Sequential execution** — auto-advances to the next step on completion

---

## 💀 BSOD Analyzer

Investigate blue screen crashes:

- **Minidump Scanner** — Automatically finds dump files in `C:\Windows\Minidump`
- **Structured Analysis** — Bug check code, faulting module, crash-time process, OS version, parameters
- **BSOD History** — Past blue screen events with descriptions
- **Action Buttons** — Search Web (Google the bug check), Open File, Open Folder

---

## 💾 Disk Analyzer

Comprehensive disk management suite:

- **Space Analysis** — Treemap visualization of folder sizes with drill-down navigation
- **Largest Files** — Find and locate the biggest files on any drive
- **File Types** — Categorize disk usage by file type, with full-drive vs user-files toggle
- **Partition Layout** — Visual partition bars per physical disk (like Disk Management)
- **Disk Cleanup** — Clean temp files, Recycle Bin, thumbnails, and Windows Update cache
- **Optimize Drives** — Defrag HDD or TRIM SSD per drive
- **Error Check** — Quick scan or scan-and-fix for file system errors
- **Mount/Eject** — Mount ISO, VHD, and VHDX images
- **BitLocker** — View encryption status, method, progress, and key protectors
- **Drive Letters** — Reassign drive letters (admin required)
- **Format Volumes** — Format non-system volumes with double confirmation safety
- **Storage Sense** — Toggle automatic cleanup on/off
- **Disk Quotas** — View per-user quota usage and limits
- **Shadow Copies** — Browse VSS snapshots

---

## 🛡️ Firewall Manager

Manage Windows Firewall rules:

- **Rule Browser** — All inbound/outbound rules with direction, action, and state filters
- **Create Rules** — Custom rules with port, protocol, and profile targeting
- **Presets** — Categorized presets for Gaming, Development, and Services
- **Toggle/Delete** — Enable/disable or remove rules with confirmation
- **Detail Panel** — Full rule details including port ranges, protocols, and profiles

---

## 🔌 Driver Manager

View all installed device drivers:

- **Driver List** — Version, provider, signing status, and current state
- **Class Filter** — Filter by device category (Display, Network, etc.)
- **Status Filter** — Filter by OK, Error, or Degraded status
- **Detail Panel** — Full driver info including INF name and driver date

---

## 📦 Installed Programs

Manage installed software:

- **Program List** — All installed programs with version, publisher, install date, and size
- **Search & Filter** — Filter by name or publisher
- **Uninstall** — Remove programs with confirmation dialog
- **System Components** — Toggle visibility of minor components

---

## ⏰ Task Scheduler

Browse and manage scheduled tasks:

- **Task List** — All tasks with state, trigger type, last run result, and next run time
- **Enable/Disable** — Toggle tasks on or off
- **Run on Demand** — Execute tasks immediately
- **Filters** — Filter by state (Ready, Running, Disabled) and trigger type

---

## 🔄 Restore Points

Manage Windows System Restore:

- **Restore Point List** — Existing points with creation dates and types
- **Create** — Make new restore points before system changes
- **Restore** — Roll back to a previous state
- **Admin Required** — All operations need administrator privileges

---

## ☁️ Windows Update

Monitor Windows Updates:

- **Update History** — Recent installations with status and KB articles
- **Check for Updates** — Scan for pending updates
- **Status Filter** — Filter by Installed, Failed, or Pending
- **KB Links** — Click to open Microsoft support articles

---

## 👥 Users

View logged-in user sessions:

- **Session Cards** — User name, session ID, type (Console/RDP), and logon time
- **Resource Usage** — Per-user CPU, memory, and process count
- **Sign Out** — Disconnect user sessions (requires admin)
- **Auto-Refresh** — Data updates every 5 seconds

---

## 📊 App History

Per-application resource usage:

- **Summary Cards** — Total apps, CPU usage, memory, and disk I/O
- **Sortable Table** — Instance count, CPU%, current and peak memory, disk R/W
- **Search Filter** — Filter by application name
- **Auto-Refresh** — Updates every 10 seconds

---

## ⚙️ Settings

Configure application preferences:

- **Appearance** — Dark/light theme toggle
- **Performance** — Dashboard and hardware refresh intervals, process auto-refresh
- **System Tray** — Minimize to tray on close, live CPU/RAM tooltip
- **Notification Alerts** — Desktop notifications with configurable CPU/RAM thresholds
- **Network Defaults** — Default ping count and traceroute max hops
- **Reset Defaults** — Restore all settings to original values

---

## 📖 Feature Guide

Built-in interactive documentation:

- **Access** — Click the `?` icon in the sidebar footer
- **Categorized Features** — Monitoring, Analysis, and Tools categories
- **Detail Cards** — Description, numbered how-to steps, and pro tips for every feature
- **Searchable** — Filter by category to find what you need

---

## 🌡️ Hardware Health

Monitor your system's hardware:

- **CPU Temperatures** — Real-time temperature readings per core
- **GPU Stats** — NVIDIA GPU monitoring (temperature, load, memory)
- **Memory Modules** — Installed RAM module details (type, speed, capacity)
- **Disk S.M.A.R.T.** — Health status, wear level, power-on hours, temperature
- **Auto-Refresh** — Data updates every 5 seconds

---

## 🚀 Startup Manager

Control what runs at boot:

- **Registry Entries** — HKCU and HKLM Run/RunOnce keys
- **Startup Folder** — User and common startup folder items
- **Scheduled Tasks** — Logon-triggered scheduled tasks
- **Toggle On/Off** — Enable or disable items with one click
- **Impact Rating** — Color-coded startup impact (High, Medium, Low)
- **"What is this?"** — Google lookup for unknown startup entries

---

## 🌐 Network Diagnostics

Network troubleshooting tools:

- **Active Connections** — TCP connections with process names and remote addresses
- **Ping Test** — Latency testing to any host
- **Traceroute** — Hop-by-hop route tracing
- **DNS Lookup** — Resolve domain names to IP addresses
- **WiFi Info** — Signal strength, SSID, authentication type

---

## 🌓 Theme Toggle

- **Dark Mode** — Deep dark theme with glassmorphism (default)
- **Light Mode** — Clean white/slate palette with subtle transparency
- **Persistent** — Theme choice saved to localStorage
- **Smooth Transitions** — Animated color transitions when switching

---

## 📄 Export Reports

- **System Report** — Generates a comprehensive HTML report
- **Includes** — System info, CPU/RAM usage, disk storage, BSOD history
- **Styled** — Dark-themed HTML that matches the app's design
- **One-Click** — Export button on the Dashboard header

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Ctrl+1` | Dashboard |
| `Ctrl+2` | Processes |
| `Ctrl+3` | Services |
| `Ctrl+4` | Hardware Health |
| `Ctrl+5` | Network Diagnostics |
| `Ctrl+6` | Quick Tools |
| `Ctrl+7` | Startup Manager |
| `Ctrl+8` | Event Viewer |
| `Ctrl+9` | App Insights |
| `Ctrl+/` | Toggle page info |
| `Escape` | Close modal/panel |

---

## 🔐 Admin Mode

Smart privilege management:

- **Auto-Detection** — Checks admin status on launch
- **Warning Banner** — Dismissible amber banner when running without admin
- **Header Badge** — Green "Admin" or amber "Not Admin" indicator
- **Smart Gating** — Only admin-required actions prompt for elevation (non-admin tools work normally)
- **One-Click Elevation** — "Relaunch as Admin" triggers UAC for seamless elevation
- **Modal Explanation** — Lists exactly which features need admin before you decide

---

## 🚀 Installation

### Option 1: MSI Installer (Recommended)
Download `AIO Troubleshooter_2.3.0_x64_en-US.msi` from the [latest release](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/releases/latest) and run the installer.

### Option 2: NSIS Setup
Download `AIO Troubleshooter_2.3.0_x64-setup.exe` for a compact installer.

### Option 3: Portable
Download `aio-troubleshooter.exe` and run it directly — no installation required.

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
├── src/                            # React frontend (TypeScript)
│   ├── components/
│   │   ├── Dashboard.tsx           # System gauges, disks, IPs, specs
│   │   ├── ProcessManager.tsx      # Process list, icons, info panel, priority
│   │   ├── ServicesManager.tsx     # Service control, insights
│   │   ├── EventViewer.tsx         # Unified event log browser
│   │   ├── AppInsights.tsx         # App search, processes, events
│   │   ├── ServiceInsights.tsx     # Favorite services deep-dive
│   │   ├── QuickTools.tsx          # 25 tools + PC Healthcare Routine
│   │   ├── BsodAnalyzer.tsx        # Minidump crash analysis
│   │   ├── HardwareHealth.tsx      # CPU/GPU temps, SMART data
│   │   ├── StartupManager.tsx      # Boot item management
│   │   ├── NetworkDiagnostics.tsx   # Ping, traceroute, DNS, WiFi
│   │   ├── DiskAnalyzer.tsx        # Space analysis, partitions, cleanup
│   │   ├── DiskMaintenanceTab.tsx  # Cleanup, optimize, error check, mount
│   │   ├── DiskPartitionsTab.tsx   # Visual partition layout
│   │   ├── DiskVolumesTab.tsx      # BitLocker, drive letters, format, quotas
│   │   ├── FirewallViewer.tsx      # Firewall rule management
│   │   ├── DriverManager.tsx       # Device driver listing
│   │   ├── InstalledPrograms.tsx   # Program list + uninstall
│   │   ├── TaskScheduler.tsx       # Scheduled task management
│   │   ├── RestorePoints.tsx       # System Restore management
│   │   ├── WindowsUpdate.tsx       # Update history + pending
│   │   ├── UsersPage.tsx           # User sessions + sign-out
│   │   ├── AppHistory.tsx          # Per-app resource usage
│   │   ├── SettingsPage.tsx        # App configuration
│   │   ├── FeatureGuide.tsx        # Interactive help panel
│   │   ├── ExportButton.tsx        # System report export
│   │   ├── ConfirmDialog.tsx       # Reusable confirmation modal
│   │   ├── ToastProvider.tsx       # Toast notification system
│   │   ├── Layout.tsx              # Admin detection, routing, themes
│   │   ├── Sidebar.tsx             # Navigation + theme toggle
│   │   └── TitleBar.tsx            # Custom window controls
│   ├── utils/updateChecker.ts      # GitHub release update checker
│   ├── types/index.ts              # TypeScript type definitions
│   └── main.tsx                    # App entry point
├── src-tauri/                      # Rust backend (Tauri)
│   └── src/
│       ├── commands/
│       │   ├── system_info.rs      # CPU, RAM, disk, IP queries
│       │   ├── processes.rs        # Process listing, details, icons, priority
│       │   ├── services.rs         # Service control, WMI queries
│       │   ├── event_logs.rs       # Windows Event Log access
│       │   ├── crash_logs.rs       # Multi-source log querying
│       │   ├── app_insights.rs     # App search + event correlation
│       │   ├── bsod_analyzer.rs    # Minidump + WER analysis
│       │   ├── cli_tools.rs        # 25 CLI tool streaming executor
│       │   ├── favorites.rs        # Persistent favorites (JSON)
│       │   ├── hardware_health.rs  # Hardware monitoring
│       │   ├── health_score.rs     # System health scoring
│       │   ├── startup_manager.rs  # Startup item management
│       │   ├── network_diagnostics.rs # Network tools
│       │   ├── disk_analyzer.rs    # Disk space analysis
│       │   ├── disk_management.rs  # Partitions, volumes, cleanup
│       │   ├── firewall.rs         # Firewall rule CRUD
│       │   ├── driver_manager.rs   # Device driver queries
│       │   ├── installed_programs.rs # Registry program listing
│       │   ├── task_scheduler.rs   # Scheduled task management
│       │   ├── restore_points.rs   # System Restore operations
│       │   ├── windows_update.rs   # Windows Update queries
│       │   ├── users.rs            # User session management
│       │   ├── app_history.rs      # Per-app resource aggregation
│       │   ├── export.rs           # HTML report generation
│       │   └── admin.rs            # Admin check, UAC relaunch
│       ├── utils/powershell.rs     # PowerShell execution wrapper
│       └── lib.rs                  # Command registration & tray telemetry
└── package.json                    # Frontend dependencies
```

### Tech Stack
| Layer | Technology |
|-------|-----------|
| **Frontend** | React 18, TypeScript (Strict), Tailwind CSS v4, Lucide Icons |
| **Backend** | Rust, Tauri v2, Tokio (async), Serde (serialization), Sysinfo |
| **IPC Layer** | 100% Strongly-Typed Services (`src/api/*`) |
| **System Queries** | Win32 APIs, WMI/CIM, Registry (`winreg`), PowerShell |
| **Testing** | Vitest, React Testing Library, jsdom (50 test suites, 143 unit tests) |
| **Build & Release** | Vite (frontend), Cargo (native backend), NSIS, WiX (MSI) |

---

## 🧪 Testing & Quality Assurance

The codebase includes an extensive automated test suite covering all 29 diagnostic pages, dialogs, titlebars, layouts, and API service wrappers:

```bash
# Run the complete automated test suite (50 files / 143 tests):
npm test

# Run frontend typechecking and production build:
npm run build

# Verify Rust backend compilation:
cargo check --manifest-path src-tauri/Cargo.toml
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

Generated release artifacts in `dist-release/vX.Y.Z/`:
- `AIO-Troubleshooter-vX.Y.Z-Setup.exe` (NSIS Installer)
- `AIO-Troubleshooter-vX.Y.Z-x64.msi` (Enterprise MSI Installer)
- `AIO-Troubleshooter-vX.Y.Z-Portable.zip` (Portable Edition)
- `SHA256SUMS.txt` (Cryptographic verification manifest)

---

## 📄 License

This project is open source. See [LICENSE](LICENSE) for details.

---

<div align="center">

**Made with ❤️ for the Windows community**

[Report a Bug](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/issues) · [Request a Feature](https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/issues)

</div>
