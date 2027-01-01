# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [2.7.1] - 2027-01-01

### Added
- **AI Diagnostics Readiness & Setup Clarity (`AiDiagnostics.tsx`, `AiDiagnosticsSetupWizard.tsx`)**: Added auto-detection on Hub open, an always-visible toolbar readiness pill (`Checking Local AI...`, `Setup Needed · AI Off`, `Action Needed · Ollama Missing`, `Action Needed · Ollama Stopped` / `Ollama Sleeping · Auto-Start On`, `Action Needed · No Model`, or `AI Ready · <model>`), actionable **Setup Required** banners with inline 1-click **Install Ollama (winget)**, **Start Ollama Now**, **Download a Model**, or **Open Local AI Setup** actions, explicit `Action Needed` / `Ready` badges on all 4 wizard state panels, live re-check spinner, dedicated winget-install and Ollama-start callout cards, shimmer bar before first download bytes, and a footer reminder when advancing with the provider not ready.
- **Live 8-Step Progress, Q&A Thinking State & App-Wide Indicators (`AiDiagnosticsContext.tsx`, `Layout.tsx`, `Sidebar.tsx`)**: Pre-populated all 8 canonical scan steps from scan start (`PENDING` for upcoming steps) with a `role="progressbar"`, elapsed `MM:SS` timer, **"Happening Now"** live callout box, dimmed previous-report divider during re-scans, live Scoped Follow-Up Q&A thinking bubble with elapsed seconds, clickable **`AiActivityHeaderPill`** in the top header during active scans/installs/starts/pulls, and an `aria-hidden` activity spinner / setup-needed dot on the **AI Diagnostics** sidebar item.

### Fixed
- **Header & Sidebar Layout Polish**: Added `whitespace-nowrap shrink-0` to header pills (`Layout.tsx`, `ExportButton.tsx`) and adjusted Command Palette search bar sizing at `1280px` so pills no longer wrap; repositioned the Sidebar activity indicator so `"AI Diagnostics"` never truncates.
- **Duplicate Setup Wizard Detection**: Avoided a redundant Step 2 `detectLocalAi` IPC call when the Hub already fetched or is fetching status for the same provider (**Test / Refresh** always runs fresh).
- **Rust 1.101 Clippy Compatibility**: Replaced 4 `chunks_exact(2)` calls with `slice::as_chunks::<2>()` in `bsod_analyzer.rs`, `env_vars.rs`, and `registry.rs` so GitHub Actions CI/Release Clippy (`-D warnings`) passes cleanly.

## [2.7.0] - 2026-12-31

### Added
- **Local AI Diagnostics Hub (`aidiagnostics`)**: Added a strictly opt-in (disabled by default, explicit consent gate) dedicated hub registered across `navigation.ts`, `Sidebar.tsx`, `Layout.tsx`, `CommandPalette.tsx`, and `SettingsPage.tsx`.
- **3-Step Hardware-Aware Setup Wizard (`AiDiagnosticsSetupWizard.tsx`)**: Added 4-state `detect_local_ai` (`ollama_missing | ollama_stopped | no_models | ready`) using RAM, `nvidia-smi` GPU VRAM (bypassing WMI's 4 GB cap), and free disk space for hardware-tiered model recommendations, with 1-click `winget` install (`Ollama.Ollama`) + `ollama.com` fallback, detached Ollama start + opt-in auto-start on scan, streaming `POST /api/pull` progress bar & Cancel, loopback-only v1 `OllamaProvider` & `OpenAiCompatProvider` behind a BYOK-ready `AiProvider` trait, and a zero-dead-end **"Run Deterministic Scan Now"** fallback at every stage.
- **Deterministic Collector Sweep, PII Scrubbing & Hard Post-Validation (`ai_diagnostics/{collector,scrub,validator,provider,types,mod}.rs`)**: Added parallel read-only collection reusing `error_intelligence`, `health_score`, `reliability_history`, `bsod_analyzer`, `security_dashboard`, and deduplicated `System`/`Application` Event Log clusters (benign noise filtered via `is_benign_event_noise`); Admin-only PII-free numeric Security counters (`4625`, `4740`, `4720`/`4732`, `1102`) + Defender Operational threat events (`1116`/`1117`/`5001`); targeted `scrub.rs` free-text redaction with visible counts inside a `<= 3,800`-token `<evidence_dossier>`; single structured LLM pass (`temperature: 0.15`, `num_ctx: 8192`, `keep_alive: "60s"`) with low-RAM/timeout fallbacks; and strict `validator.rs` enforcement (valid `evidence_ids`, `navigation.ts` clamping, vetted read-only `SolutionAction` IDs, and Defender/Firewall/UAC/SmartScreen/BitLocker-disabling advice blocking).
- **Live 8-Step Progress, Smart Alerts Bridge & Post-Scan UX (`AiDiagnosticsContext.tsx`, `AiDiagnostics.tsx`, `AiDiagnosticsDossierDrawer.tsx`)**: Added Quick Check (24h) vs. Full Deep Scan (7d) profiles with Tauri `Channel<AiProgressEvent>` transparency feed & Cancel, UAC-safe opt-in startup auto-scan, `AI_INFERENCE_ACTIVE` CPU/RAM alert suppression in `smart_alerts.rs`, opt-in 30-minute deduplicated Smart Alerts mirroring (`Critical` and `High`-confidence `Warning` findings with `AI Diagnostics` badge & deep-link click), scan-to-scan trend diffs, expandable `E01..En` evidence chips, **Inspect Evidence Dossier** drawer, **Pin to Playbook**, **Mute Pattern** (`muted_patterns.json`), Markdown/HTML export, capped 15-scan local history with **Clear All AI History**, and scoped 6-turn read-only Follow-Up Q&A (`ask_ai_followup`).
- **Golden Eval Suite & Real Desktop WebView2 Playwright E2E (`eval.rs`, `e2e/`)**: Added 6 golden synthetic eval fixtures plus heavy-noise token-budget/PII stress tests, and a real desktop WebView2 Playwright E2E suite (`npm run test:e2e`, `npm run test:e2e:live-ollama`) driving `aio-troubleshooter.exe` over CDP against an ephemeral loopback mock Ollama server (plus optional live `gemma3:4b` run).

### Changed
- **HTTP Client & Isolation**: Added `reqwest` (`default-features = false`, `features = ["json", "rustls-tls"]`) in `src-tauri/Cargo.toml` for async cancellable loopback requests while keeping `src-tauri/tauri.conf.json` CSP strictly locked down.

### Fixed
- **CI/Release Vitest Failure**: Resolved `ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING` under `vitest@5.0.3` + `jsdom@29.1.1` / Node 20 `vmThreads` by switching `vitest.config.ts` to `pool: "threads"` and upgrading `.github/workflows/{ci,release}.yml` to `node-version: 22`.
- **Setup Wizard Step 1 Unmount Bug**: Fixed `AiDiagnostics.tsx` immediately unmounting the Setup Wizard when checking the Step 1 consent checkbox so users proceed cleanly through Steps 2 and 3 (with regression test in `AiDiagnostics.test.tsx`).
- **E2E Storage Isolation**: Added a debug-only (`#[cfg(debug_assertions)]`) `AIO_DIAGNOSTICS_DATA_DIR` override in `ai_diagnostics/mod.rs` so Playwright E2E tests never mutate the user's real `%APPDATA%` history or muted patterns.

## [2.6.0] - 2026-12-31

### Added
- **Error Intelligence Engine & Issue Analysis Cockpit**: Added the Error Intelligence knowledge base and diagnostic probe suite (`error_intelligence/{mod,kb,probes}.rs`), interactive issue analyzer, error code decoder, `ErrorInsightCard`, inline error insights across hubs, `PlaybookDrawer`, and navigation history.
- **Native Minidump (MDMP) Parser & Hardware Forensics**: Added native Rust binary minidump parsing, crash dump repair workflows, battery health reports, and WHEA hardware error cards alongside unattended maintenance routines.
- **Native Win32 Telemetry, Batched Icons & EcoQoS**: Added native Win32 telemetry, batched executable icon extraction, EcoQoS efficiency mode controls, `StartupApproved` parity with boot impact metadata, and slimmed `LibreHardwareMonitor` resource bundling.
- **Canonical Navigation Registry & Admin Settings**: Added canonical navigation registry (`src/config/navigation.ts`), dynamic sub-tab headers, tray polling pause when inactive, configurable **Always Launch as Admin** settings, and an **External IP Lookup** opt-out toggle (`set_external_ip_enabled`) to control `api.ipify.org` polling.
- **Phase 0 Frontend Alignment**: Aligned IPC contracts with tiered request timeouts (`TIMEOUT_HEAVY_MS`, `TIMEOUT_EXTENDED_MS`, `TIMEOUT_UNBOUNDED_MS`), `PageErrorBoundary`, and clean UAC relaunch hand-off.

### Changed
- **Native Windows API & `winreg` Migrations**: Migrated `is_admin`, UAC status, Storage Sense preferences, environment variables (`winreg` + `WM_SETTINGCHANGE`), process priority/affinity/suspend/resume (`kernel32`/`ntdll`), registry write/delete/recursive search (`winreg`), and installed programs enumeration from PowerShell to native Windows APIs and `winreg`.
- **Architecture & Performance**: Extracted frontend React contexts into `src/contexts/AppContexts.ts`, centralized fallback app version in `src/config/version.ts`, removed legacy `Layout.tsx` lazy stubs and unsafe module-reflection hooks, lazy-loaded `CrashInvestigation`, hoisted inline `SortIcon` components, memoized `SymptomTroubleshooter`, removed remaining `any` casts in `ProcessManager.tsx`, and unified duplicate `formatBytes` helpers.
- **Backend Modularization & Parallel Probes**: Narrowed `tokio` crate features in `src-tauri/Cargo.toml`, consolidated PowerShell JSON array/object deserialization in `parse_powershell_json`, parallelized `export`, `system_snapshot`, and `error_intelligence` diagnostic probes via `std::thread::scope`, and split `error_intelligence` into `mod.rs`, `kb.rs`, and `probes.rs` submodules.
- **CI, Release & Test Tooling**: Tightened CI and release pipelines with `cargo clippy --all-targets -- -D warnings`, Portable ZIP `.exe`/`.dll`/`.config` resource filtering, `action-gh-release` `tag_name` output wiring, `"typecheck"` npm script, relative release documentation links, and `vmThreads` Vitest isolation with expanded unit test coverage.

### Fixed
- **Security Hardening & Input Validation**: Hardened PowerShell command construction across service, firewall, scheduled task, startup, environment variable, and app-insights queries (`reject_ps_wildcards`, `reject_unc_path`, environment-passed search parameters, WQL escaping, admin safety guardrails, and normalized `\microsoft\windows\` task paths).
- **Shell, Process & Cleanup Safety**: Replaced PowerShell directory launches with direct `explorer.exe` invocation (`open_path_in_explorer` / `open_downloads_folder`), restricted external shell opens in Tauri capabilities (`shell:default`, `https://` regex), enforced `.dmp` extension validation and protected-process guards on priority/affinity/EcoQoS, and added `.kill_on_drop(true)` plus NTFS reparse-point skips in recursive cleanup.
- **Backend Reliability**: Fixed shared `sysinfo::System` probe stalls/delta resets (dedicated tray `System` instance), RFC 3339 UTC timestamp sorting in crash timelines, `Select-Object -First N` string truncations, and bounded keyed-cache eviction (`DEFAULT_MAX_KEYED_CACHE_ENTRIES`).
- **Frontend Lifecycle & State Correctness**: Fixed interval/timer leaks, KeepAlive hook initialization, tray-close synchronization, history navigation edge cases, visibility-gated CSV sampling, unhandled promise rejection handling on timed-out IPC calls, bounded update-check fetches with a 10s `AbortController`, preserved expanded rows during background auto-refresh (`EventViewer`, `ReliabilityHistory`), removed async/`setState` calls inside React state updaters (`RegistryBrowser`, `SymptomTroubleshooter`), added monotonic request sequence guards across slow views, and fixed `AppInsights` badge loading under StrictMode.
- **WCAG 2.2 AA Accessibility & UX**: Improved responsive sidebar/drawer behavior, WCAG AA contrast and `forced-colors` support, focus-trap visibility filtering, `CommandPalette` inline confirmations and keyboard semantics, service safety confirmations, boot/signature UI indicators, external links via `@tauri-apps/plugin-shell`, and modal focus traps with `role="dialog"` / `aria-modal` across `UsersPage`, `EnvironmentVars`, and `ReliabilityHistory`.

## [2.5.0] - 2026-10-28

### Added
- **Symptom-Based Guided Workflows (`SymptomTroubleshooter.tsx`)**: Added *"What issue are you solving?"* interactive troubleshooting workflows (**Slow or Hot PC**, **BSOD or Unexpected Crash**, **No Internet / Slow Wi-Fi**, **Disk Almost Full**) on the Dashboard and Command Palette.
- **Contextual Cross-View Deep-Linking (`NavigationIntentContext`)**: Added `src/hooks/useNavigationIntent.tsx` enabling one-click investigative jumps across tools (BSOD Faulting Module → **Driver Manager**, BSOD Process / Security Port / Service PID → **Process Manager**, Dashboard Disk Card → **Storage & Disks**, **System Snapshots** diff → target manager).
- **Service Startup Type Configuration (`set_service_start_type`)**: Added `Automatic`, `Manual`, and `Disabled` startup mode controls in `ServicesManager`, hardened with `CRITICAL_SERVICES` protection and PowerShell Unicode single-quote sanitization.
- **Live CLI Cancellation & Command Previews (`QuickTools`)**: Added `cancel_cli_tool` (`taskkill /T /F`) wired to a live **Stop** button in the terminal drawer, alongside exact CLI command and estimated duration previews across all 25 system tools.
- **Reversible Registry Tweaks, Backups & Full `.reg` Export (`RegistryBrowser`)**: Added 1-click **Apply** and **Revert** actions for `COMMON_TWEAKS`, an automatic local edit **Backups** drawer with 1-click **Restore**, and full Regedit5 `.reg` export (`DWord`, `QWord`, `Binary`, `ExpandString`, `MultiString`, `String`, and deletions).
- **Hosts File Safety Actions (`HostsFileEditor`)**: Added **Discard** unsaved changes and **Restore Default** Windows loopback hosts actions.
- **Global Export Report with PII Redaction**: Added global header **Export Report** access with an opt-in **Redact PII** mode that scrubs external IP addresses, hostnames, and Windows usernames from generated HTML reports.
- **Native WebView2 Zoom Controls**: Added `Ctrl+=` / `Ctrl++`, `Ctrl+-`, and `Ctrl+0` keyboard shortcuts scaling the interface cleanly up to `200%`.
- **High-Density Virtualization (`useVirtualList`)**: Added zero-dependency `src/hooks/useVirtualList.ts` across 8 high-row views (`ProcessManager`, `FirewallViewer`, `ServicesManager`, `DriverManager`, `InstalledPrograms`, `TaskScheduler`, `DiskAnalyzer`, and `HostsFileEditor` supporting 100k+ domain blocklists).
- **Accessible Primitives & Modal Focus Traps**: Standardized `<FluentSwitch />` (`src/components/FluentSwitch.tsx`), `FluentPivotBar` (`src/components/FluentPivotBar.tsx`), and `useDialogFocusTrap` (`src/hooks/useDialogFocusTrap.ts`) with stacked-modal `Tab` trapping, `Escape` dismissal, and focus restoration.
- **Expanded Automated Test Suite**: Expanded coverage to **55 Vitest test files (176 passing unit tests)** and **6 Rust backend unit tests**.

### Changed
- **15 Windows 11 Fluent Pivot Hubs**: Consolidated 32 flat sidebar views into 15 cohesive hubs (`Dashboard`, `Smart Alerts`, `Processes & Apps`, `Performance & Hardware`, `Startup & Tasks`, `Storage & Disks`, `Stability & Crash Center`, `Event Viewer`, `Network & Hosts`, `Security & Firewall`, `Repair & OS Tools`, `Services & Drivers`, `Programs & Updates`, `Registry & Environment`, `Recovery & Snapshots`) powered by WAI-ARIA `FluentPivotBar` and `src/components/hubs/*`, while preserving legacy route aliases (`HUB_ROUTE_ALIASES`).
- **Split Guided Maintenance Routines (`QuickTools`)**: Replaced the single 10-step healthcare checklist with two dedicated, time-transparent workflows: **Quick Tune-Up (~60s)** for everyday maintenance and **Deep OS Repair (25–45m)** for thorough DISM/SFC/CHKDSK system recovery.
- **Clean UAC Elevation Hand-Off**: Updated **Relaunch as Admin** to automatically exit the unprivileged window and system tray icon once the elevated instance launches.
- **WCAG 2.2 AA Accessibility & Light/Dark Parity**: Added `--color-on-accent`, raised text and badge contrast above `4.5:1` across both Dark and Light themes, applied WAI-ARIA `tablist`/`tree`/`switch`/`log` roles, and honored `prefers-reduced-motion`.
- **Zero-CLS & IPC Responsiveness**: Added batched process icon IPC resolution, `requestAnimationFrame` CLI terminal output buffering, stale-while-revalidate tab revisits, and fixed-size chart/gauge layout slots.

### Fixed
- **Pivot-Hosted View Lifecycle (`PageActiveContext`)**: Restored `RestorePoints`, `TaskScheduler`, and `PowerPlanManager` state initialization and refresh behavior inside multi-tab Pivot Hubs.
- **Unified Smart Alerts Polling**: Consolidated `SmartAlerts` background polling to eliminate duplicate timers and stale alert evaluations.
- **Command Palette Temp Cleanup & Admin Gating**: Fixed the `"clear_temp"` Command Palette action and enforced proper administrator privilege gating.
- **Event Viewer Query Storm & Focus Leaks**: Debounced `EventViewer` search/filter inputs to prevent per-keystroke query storms, fixed date-range reset state, and scoped `F3` shortcut handling to prevent global key leaks.
- **Light Mode Theme Leaks**: Fixed hardcoded dark surfaces and low-contrast text tokens leaking into Light Mode.
- **Process Favorites & App History CPU Formatting**: Fixed cross-page `.exe` Favorites matching between `ProcessManager` and `AppInsights`, and corrected cumulative CPU time formatting in `AppHistory`.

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
