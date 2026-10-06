# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.4.0] - 2026-10-06

### Added
- **100% Strongly-Typed IPC Architecture**: Created unified `src/api/*` client services (`api.system`, `api.disks`, `api.processes`, `api.network`, `api.security`, `api.events`, `api.hardware`, `api.config`, `api.maintenance`), eliminating all untyped `@tauri-apps/api/core` `invoke()` calls.
- **Enhanced Command Palette (`Ctrl+K` / `F1`)**: Upgraded to a Raycast-style palette indexing all 29 diagnostic views with fuzzy tag matching, tab filtering (**All**, **Pages**, **Quick Actions**), and instant executable actions (Flush DNS, Clean Temp Files, Toggle Theme, Create Restore Point, System Diagnostics).
- **Global Keyboard Shortcuts**:
  - `F1` / `Ctrl+K`: Toggle Command Palette anywhere.
  - `Ctrl+,`: Directly navigate to Settings.
  - `Ctrl+Shift+T` / `Ctrl+Shift+L`: Quick toggle between Dark and Light themes.
  - `Ctrl+1` through `Ctrl+9`: Instant navigation to core views.
- **Comprehensive Automated Test Suite**: Authoring 50 test files with 145 passing unit tests across all diagnostic views, modals, UI components, and API clients using Vitest and React Testing Library.
- **QuickTools Search**: Added instant real-time search toolbar filter across all Windows native tools and maintenance utilities.
- **Continuous Integration (`.github/workflows/ci.yml`)**: Automated pipeline verifying TypeScript types, the full Vitest suite, and `cargo check` / `clippy` on pull requests and pushes.
- **Automated Release Pipeline**:
  - `scripts/release.ps1`: Automated PowerShell script for local releases supporting SemVer bumping, pre-flight test gates, packaging (NSIS, MSI, Portable ZIP), and SHA-256 checksum generation.
  - `.github/workflows/release.yml`: GitHub Actions automated release pipeline publishing multi-asset Windows releases upon tag push.
  - `docs/RELEASE_PROCESS.md`: Exhaustive guide for release management and distribution.

### Fixed
- **SmartAlerts Render Loop**: Resolved `Maximum update depth exceeded` error by decoupling countdown ticker state from async check triggers and stabilizing reference hooks.
- **Background Polling Memory-Leak Prevention**: Integrated `usePageVisible` across `Dashboard`, `PerformanceMonitor`, `ProcessManager`, and `SmartAlerts` to automatically pause polling intervals when views are inactive or minimized.
- **Backend Command Registration**: Registered missing `open_log_directory` Tauri command in `src-tauri/src/lib.rs`.
- **TypeScript Strict Compliance**: Resolved 18+ strict compiler issues across interfaces (`PhysicalDiskLayout`, `PartitionInfo`, `CleanupTarget`, `OptimizeStatus`, `AppHistoryEntry`, `CrashDumpConfig`, `DriverInfo`).
- **Disk Management Matchers**: Hardened partition legend and segment queries to prevent multi-element DOM collisions.

### Changed
- **System Tray Telemetry**: Enhanced background tray worker to continuously update live tooltip metrics with real-time CPU% and RAM usage stats.
- **Modular Event Viewer Architecture**: Extracted all 11 modal and overlay views into `EventViewerModals.tsx` to streamline code organization and improve testability.
- **Build Performance**: Optimized Vite and TypeScript configurations to complete clean production bundling in ~7 seconds.

---

## [2.3.0] - 2026-07-06
### Added
- **Smart Alerts**: Configurable alert engine for high CPU, memory pressure, disk space, and driver issues.
- **Crash Timeline**: Unified timeline view correlating BSODs, application crashes, Event Log errors, and driver events.
- **Security Dashboard**: At-a-glance status for Windows Defender, Firewall, UAC, Secure Boot, and TPM.
- **System Snapshots**: Full system snapshots with side-by-side diff comparison and JSON export.
- **Hardware Health**: Real-time CPU, GPU, motherboard, and fan sensor telemetry via LibreHardwareMonitor.
- **Light Mode**: Comprehensive light theme support across all diagnostic views.

---

## [2.2.0] - 2026-07-15
### Added
- BSOD Crash Investigation and Minidump timeline visualization.
- Network Diagnostics tool with DNS lookups, adapter statistics, and WiFi metrics.
- Hardware Health monitoring integrating LibreHardwareMonitor.

---

## [2.1.0] - 2026-05-10
### Added
- Windows Update history and pending update manager.
- Disk Analyzer with Treemap view and largest files scanner.
- System Snapshots for diffing system state over time.

---

## [2.0.0] - 2026-03-01
### Added
- Initial Tauri v2 migration with modern dark glassmorphic UI.
- Process Manager with tree view, memory metrics, and priority controls.
- Services Manager with start, stop, restart, and insight diagnostics.
