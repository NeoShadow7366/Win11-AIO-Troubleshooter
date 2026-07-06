use serde::{Deserialize, Serialize};

use crate::utils::powershell::{run_powershell, run_powershell_json};

// ─── Types ───

/// Represents the system's crash dump configuration from the registry.
#[derive(Debug, Serialize, Deserialize, Default, Clone)]
pub struct CrashDumpConfig {
    /// 0=None, 1=Complete, 2=Kernel, 3=Small (Minidump), 7=Automatic
    pub dump_type: i32,
    pub dump_type_label: String,
    /// Path where dump files are written
    pub dump_file_path: String,
    /// Path where minidumps are written
    pub minidump_dir: String,
    /// Whether dump writing is enabled (CrashDumpEnabled registry value)
    pub dump_enabled: bool,
    /// Whether auto-reboot on BSOD is enabled
    pub auto_reboot: bool,
    /// Whether Windows overwrites existing dump files
    pub overwrite_existing: bool,
    /// Free space on the dump target drive (in GB)
    pub dump_drive_free_gb: f64,
    /// Total space on the dump target drive (in GB)
    pub dump_drive_total_gb: f64,
    /// Page file size on the system drive (in MB) - needed for kernel/complete dumps
    pub pagefile_size_mb: f64,
    /// Issues detected with the crash dump configuration
    pub issues: Vec<String>,
    /// Recommendations for fixing dump creation
    pub recommendations: Vec<String>,
}

/// An unexpected shutdown event (Kernel-Power Event 41 or similar).
#[derive(Debug, Serialize, Deserialize, Default, Clone)]
pub struct UnexpectedShutdown {
    pub date: String,
    pub event_id: u32,
    pub source: String,
    pub message: String,
    /// Whether a matching BSOD/dump was found for this shutdown
    pub has_matching_dump: bool,
    /// Bug check code if found in correlated events
    pub bugcheck_code: Option<String>,
}

/// A Windows Error Reporting (WER) crash report from the archive.
#[derive(Debug, Serialize, Deserialize, Default, Clone)]
pub struct WerReport {
    pub report_folder: String,
    pub event_type: String,
    pub date_created: String,
    pub application: String,
    pub description: String,
    /// Key-value pairs from the Report.wer file
    pub details: Vec<(String, String)>,
}

/// A recent driver change event.
#[derive(Debug, Serialize, Deserialize, Default, Clone)]
pub struct DriverChange {
    pub date: String,
    pub driver_name: String,
    pub driver_version: String,
    pub driver_provider: String,
    pub change_type: String, // "Install", "Update", "Rollback"
    pub device_name: String,
}

/// The full crash investigation result aggregating all data sources.
#[derive(Debug, Serialize, Default, Clone)]
pub struct CrashInvestigation {
    pub dump_config: CrashDumpConfig,
    pub unexpected_shutdowns: Vec<UnexpectedShutdown>,
    pub wer_reports: Vec<WerReport>,
    pub recent_driver_changes: Vec<DriverChange>,
    /// Automated hypotheses about likely crash causes
    pub hypotheses: Vec<CrashHypothesis>,
    /// Overall summary for the user
    pub summary: String,
}

#[derive(Debug, Serialize, Default, Clone)]
pub struct CrashHypothesis {
    pub confidence: String, // "High", "Medium", "Low"
    pub title: String,
    pub description: String,
    pub evidence: Vec<String>,
    pub recommended_actions: Vec<String>,
}

// ─── Raw deserialization helpers ───

#[derive(Debug, Deserialize, Default)]
struct RawDumpConfig {
    #[serde(alias = "CrashDumpEnabled", default)]
    crash_dump_enabled: Option<i32>,
    #[serde(alias = "DumpFile", default)]
    dump_file: Option<String>,
    #[serde(alias = "MinidumpDir", default)]
    minidump_dir: Option<String>,
    #[serde(alias = "AutoReboot", default)]
    auto_reboot: Option<i32>,
    #[serde(alias = "Overwrite", default)]
    overwrite: Option<i32>,
    #[serde(alias = "DriveFreeGB", default)]
    drive_free_gb: Option<f64>,
    #[serde(alias = "DriveTotalGB", default)]
    drive_total_gb: Option<f64>,
    #[serde(alias = "PagefileSizeMB", default)]
    pagefile_size_mb: Option<f64>,
}

#[derive(Debug, Deserialize, Default)]
struct RawUnexpectedShutdown {
    #[serde(alias = "Date", default)]
    date: Option<String>,
    #[serde(alias = "EventId", default)]
    event_id: Option<u32>,
    #[serde(alias = "Source", default)]
    source: Option<String>,
    #[serde(alias = "Message", default)]
    message: Option<String>,
    #[serde(alias = "BugcheckCode", default)]
    bugcheck_code: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawWerReport {
    #[serde(alias = "Folder", default)]
    folder: Option<String>,
    #[serde(alias = "EventType", default)]
    event_type: Option<String>,
    #[serde(alias = "DateCreated", default)]
    date_created: Option<String>,
    #[serde(alias = "Application", default)]
    application: Option<String>,
    #[serde(alias = "Description", default)]
    description: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct RawDriverChange {
    #[serde(alias = "Date", default)]
    date: Option<String>,
    #[serde(alias = "DriverName", default)]
    driver_name: Option<String>,
    #[serde(alias = "DriverVersion", default)]
    driver_version: Option<String>,
    #[serde(alias = "DriverProvider", default)]
    driver_provider: Option<String>,
    #[serde(alias = "ChangeType", default)]
    change_type: Option<String>,
    #[serde(alias = "DeviceName", default)]
    device_name: Option<String>,
}

// ─── Commands ───

/// Check the system's crash dump configuration and identify issues.
#[tauri::command]
pub async fn get_crash_dump_config() -> Result<CrashDumpConfig, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            try {
                $cc = Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\CrashControl' -ErrorAction Stop

                $dumpFile = $cc.DumpFile
                if (-not $dumpFile) { $dumpFile = '%SystemRoot%\MEMORY.DMP' }
                $dumpFile = [Environment]::ExpandEnvironmentVariables($dumpFile)

                $minidumpDir = $cc.MinidumpDir
                if (-not $minidumpDir) { $minidumpDir = '%SystemRoot%\Minidump' }
                $minidumpDir = [Environment]::ExpandEnvironmentVariables($minidumpDir)

                # Get free space on dump target drive
                $dumpDrive = (Split-Path $dumpFile -Qualifier) + '\'
                $driveInfo = Get-PSDrive ($dumpDrive.TrimEnd('\:')) -ErrorAction SilentlyContinue
                $driveFreeGB = -1
                $driveTotalGB = -1
                try {
                    $vol = Get-Volume -DriveLetter $dumpDrive[0] -ErrorAction Stop
                    $driveFreeGB = [math]::Round($vol.SizeRemaining / 1GB, 2)
                    $driveTotalGB = [math]::Round($vol.Size / 1GB, 2)
                } catch {}

                # Check pagefile
                $pagefileSizeMB = 0
                try {
                    $pf = Get-CimInstance Win32_PageFileUsage -ErrorAction Stop | Select-Object -First 1
                    $pagefileSizeMB = $pf.AllocatedBaseSize
                } catch {}

                [PSCustomObject]@{
                    CrashDumpEnabled = [int]$cc.CrashDumpEnabled
                    DumpFile = $dumpFile
                    MinidumpDir = $minidumpDir
                    AutoReboot = [int]$cc.AutoReboot
                    Overwrite = [int]$cc.Overwrite
                    DriveFreeGB = $driveFreeGB
                    DriveTotalGB = $driveTotalGB
                    PagefileSizeMB = $pagefileSizeMB
                } | ConvertTo-Json
            } catch {
                '{"CrashDumpEnabled":-1}'
            }
        "#;

        let raw: RawDumpConfig = run_powershell_json(script).unwrap_or_default();

        let dump_type = raw.crash_dump_enabled.unwrap_or(-1);
        let dump_type_label = match dump_type {
            0 => "None (dumps disabled)".to_string(),
            1 => "Complete Memory Dump".to_string(),
            2 => "Kernel Memory Dump".to_string(),
            3 => "Small Memory Dump (Minidump)".to_string(),
            7 => "Automatic Memory Dump".to_string(),
            _ => format!("Unknown ({})", dump_type),
        };

        let dump_file_path = raw.dump_file.unwrap_or_else(|| r"C:\Windows\MEMORY.DMP".to_string());
        let minidump_dir = raw.minidump_dir.unwrap_or_else(|| r"C:\Windows\Minidump".to_string());
        let dump_enabled = dump_type > 0;
        let auto_reboot = raw.auto_reboot.unwrap_or(1) == 1;
        let overwrite_existing = raw.overwrite.unwrap_or(1) == 1;
        let dump_drive_free_gb = raw.drive_free_gb.unwrap_or(-1.0);
        let dump_drive_total_gb = raw.drive_total_gb.unwrap_or(-1.0);
        let pagefile_size_mb = raw.pagefile_size_mb.unwrap_or(0.0);

        // Analyze issues
        let mut issues = Vec::new();
        let mut recommendations = Vec::new();

        if dump_type == 0 {
            issues.push("Crash dump creation is DISABLED. No dumps will be generated on BSOD.".to_string());
            recommendations.push("Enable crash dumps: Run as Admin → Settings → System → About → Advanced System Settings → Startup and Recovery → Write debugging information → select 'Automatic Memory Dump'".to_string());
        }

        if dump_type == 3 {
            issues.push("Only small minidumps are configured. These contain limited crash data.".to_string());
            recommendations.push("Consider switching to 'Automatic Memory Dump' for more detailed crash information.".to_string());
        }

        if dump_drive_free_gb >= 0.0 && dump_drive_free_gb < 2.0 {
            issues.push(format!(
                "Low disk space on dump drive ({:.1} GB free). Dumps may fail to write.",
                dump_drive_free_gb
            ));
            recommendations.push("Free up disk space on the system drive to ensure crash dumps can be written.".to_string());
        }

        if pagefile_size_mb < 1.0 && dump_type >= 2 {
            issues.push("Page file appears too small or missing. Kernel and complete dumps require a page file.".to_string());
            recommendations.push("Ensure the page file is set to 'System managed size' on the system drive.".to_string());
        }

        if !std::path::Path::new(&minidump_dir).exists() {
            issues.push(format!("Minidump directory does not exist: {}", minidump_dir));
            recommendations.push("The minidump directory will be created automatically on the next BSOD. If crashes are occurring without dumps, this may indicate a configuration issue.".to_string());
        }

        Ok(CrashDumpConfig {
            dump_type,
            dump_type_label,
            dump_file_path,
            minidump_dir,
            dump_enabled,
            auto_reboot,
            overwrite_existing,
            dump_drive_free_gb,
            dump_drive_total_gb,
            pagefile_size_mb,
            issues,
            recommendations,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Detect unexpected shutdowns (Kernel-Power 41, EventLog 6008) that may or may not have BSOD dumps.
#[tauri::command]
pub async fn get_unexpected_shutdowns() -> Result<Vec<UnexpectedShutdown>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            $results = @()

            # Kernel-Power Event 41 = Unexpected shutdown / kernel power failure
            try {
                $kpEvents = Get-WinEvent -FilterHashtable @{
                    LogName='System'
                    ProviderName='Microsoft-Windows-Kernel-Power'
                    Id=41
                } -MaxEvents 50 -ErrorAction Stop

                foreach ($evt in $kpEvents) {
                    $bugcheck = ''
                    # Check for a correlated WER-SystemErrorReporting event within ±5 minutes
                    try {
                        $startT = $evt.TimeCreated.AddMinutes(-5)
                        $endT = $evt.TimeCreated.AddMinutes(5)
                        $werEvts = Get-WinEvent -FilterHashtable @{
                            LogName='System'
                            ProviderName='Microsoft-Windows-WER-SystemErrorReporting'
                            StartTime=$startT
                            EndTime=$endT
                        } -MaxEvents 1 -ErrorAction Stop
                        if ($werEvts) {
                            $hexMatches = [regex]::Matches($werEvts[0].Message, '0x[0-9A-Fa-f]+')
                            if ($hexMatches.Count -gt 0) {
                                $bugcheck = $hexMatches[0].Value
                            }
                        }
                    } catch {}

                    $msg = $evt.Message
                    if ($msg.Length -gt 400) { $msg = $msg.Substring(0, 400) + '...' }

                    $results += [PSCustomObject]@{
                        Date = $evt.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
                        EventId = $evt.Id
                        Source = $evt.ProviderName
                        Message = $msg
                        BugcheckCode = $bugcheck
                    }
                }
            } catch {
                if ($_.Exception.Message -notlike '*No events were found*') { throw $_ }
            }

            # EventLog 6008 = Unexpected shutdown (legacy marker)
            try {
                $legacyEvents = Get-WinEvent -FilterHashtable @{
                    LogName='System'
                    ProviderName='EventLog'
                    Id=6008
                } -MaxEvents 20 -ErrorAction Stop

                foreach ($evt in $legacyEvents) {
                    $msg = $evt.Message
                    if ($msg.Length -gt 400) { $msg = $msg.Substring(0, 400) + '...' }

                    $results += [PSCustomObject]@{
                        Date = $evt.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
                        EventId = $evt.Id
                        Source = $evt.ProviderName
                        Message = $msg
                        BugcheckCode = ''
                    }
                }
            } catch {
                if ($_.Exception.Message -notlike '*No events were found*') { throw $_ }
            }

            if ($results.Count -eq 0) {
                '[]'
            } else {
                $results | Sort-Object Date -Descending | Select-Object -First 50 | ConvertTo-Json -Depth 3
            }
        "#;

        let raw = run_powershell(script)?;

        if raw.is_empty() || raw.trim() == "[]" {
            return Ok(vec![]);
        }

        let raw_items: Vec<RawUnexpectedShutdown> = serde_json::from_str(&raw)
            .or_else(|_| serde_json::from_str::<RawUnexpectedShutdown>(&raw).map(|s| vec![s]))
            .unwrap_or_default();

        let shutdowns: Vec<UnexpectedShutdown> = raw_items
            .into_iter()
            .map(|r| UnexpectedShutdown {
                date: r.date.unwrap_or_else(|| "Unknown".to_string()),
                event_id: r.event_id.unwrap_or(0),
                source: r.source.unwrap_or_default(),
                message: r.message.unwrap_or_default(),
                has_matching_dump: r.bugcheck_code.as_ref().map(|s| !s.is_empty()).unwrap_or(false),
                bugcheck_code: r.bugcheck_code.filter(|s| !s.is_empty()),
            })
            .collect();

        Ok(shutdowns)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Scan WER report archives for crash reports (works even when no dump was created).
#[tauri::command]
pub async fn get_wer_reports() -> Result<Vec<WerReport>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            $results = @()
            $werPaths = @(
                "$env:ProgramData\Microsoft\Windows\WER\ReportArchive",
                "$env:ProgramData\Microsoft\Windows\WER\ReportQueue"
            )

            foreach ($werPath in $werPaths) {
                if (-not (Test-Path $werPath)) { continue }

                $folders = Get-ChildItem $werPath -Directory -ErrorAction SilentlyContinue | 
                    Sort-Object CreationTime -Descending | Select-Object -First 50

                foreach ($folder in $folders) {
                    $reportFile = Join-Path $folder.FullName 'Report.wer'
                    $eventType = ''
                    $application = ''
                    $description = ''

                    if (Test-Path $reportFile) {
                        try {
                            $content = Get-Content $reportFile -Raw -ErrorAction Stop
                            if ($content -match 'EventType=(.+)') { $eventType = $Matches[1].Trim() }
                            if ($content -match 'AppPath=(.+)') { 
                                $application = Split-Path $Matches[1].Trim() -Leaf
                            }
                            if ($content -match 'Sig\[0\]\.Value=(.+)') {
                                $description = "Faulting application: $($Matches[1].Trim())"
                            }
                            if ($content -match 'Sig\[3\]\.Value=(.+)') {
                                $description += " | Faulting module: $($Matches[1].Trim())"
                            }
                        } catch {}
                    }

                    if (-not $eventType) {
                        $eventType = if ($folder.Name -match 'Kernel') { 'Kernel' }
                                     elseif ($folder.Name -match 'Critical') { 'Critical' }
                                     else { $folder.Name.Split('_')[0] -replace 'AppCrash','Application Crash' }
                    }

                    $results += [PSCustomObject]@{
                        Folder = $folder.Name
                        EventType = $eventType
                        DateCreated = $folder.CreationTime.ToString('yyyy-MM-dd HH:mm:ss')
                        Application = $application
                        Description = $description
                    }
                }
            }

            if ($results.Count -eq 0) {
                '[]'
            } else {
                $results | ConvertTo-Json -Depth 3
            }
        "#;

        let raw = run_powershell(script)?;

        if raw.is_empty() || raw.trim() == "[]" {
            return Ok(vec![]);
        }

        let raw_items: Vec<RawWerReport> = serde_json::from_str(&raw)
            .or_else(|_| serde_json::from_str::<RawWerReport>(&raw).map(|s| vec![s]))
            .unwrap_or_default();

        let reports: Vec<WerReport> = raw_items
            .into_iter()
            .map(|r| WerReport {
                report_folder: r.folder.unwrap_or_default(),
                event_type: r.event_type.unwrap_or_else(|| "Unknown".to_string()),
                date_created: r.date_created.unwrap_or_else(|| "Unknown".to_string()),
                application: r.application.unwrap_or_default(),
                description: r.description.unwrap_or_default(),
                details: vec![],
            })
            .collect();

        Ok(reports)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get recent driver installations/updates to correlate with crashes.
#[tauri::command]
pub async fn get_recent_driver_changes() -> Result<Vec<DriverChange>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            $results = @()

            # Device install events from Setup log
            try {
                $setupEvents = Get-WinEvent -FilterHashtable @{
                    LogName='Microsoft-Windows-DeviceSetupManager/Admin'
                } -MaxEvents 100 -ErrorAction Stop

                foreach ($evt in $setupEvents) {
                    $msg = $evt.Message
                    $driverName = ''
                    $driverVersion = ''
                    $deviceName = ''
                    $changeType = 'Install'

                    if ($msg -match '(?:driver|Driver)\s+(\S+\.(?:sys|inf))') {
                        $driverName = $Matches[1]
                    }
                    if ($msg -match '(?:version|Version)\s+([\d.]+)') {
                        $driverVersion = $Matches[1]
                    }
                    if ($msg -match '(?:device|Device)\s+"?([^"]+?)"?\s') {
                        $deviceName = $Matches[1]
                    }

                    if ($driverName -or $deviceName) {
                        $results += [PSCustomObject]@{
                            Date = $evt.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
                            DriverName = $driverName
                            DriverVersion = $driverVersion
                            DriverProvider = ''
                            ChangeType = $changeType
                            DeviceName = $deviceName
                        }
                    }
                }
            } catch {
                if ($_.Exception.Message -notlike '*No events were found*' -and
                    $_.Exception.Message -notlike '*not found*') { }
            }

            # Also check for DriverFrameworks events
            try {
                $dfEvents = Get-WinEvent -FilterHashtable @{
                    LogName='System'
                    ProviderName='Microsoft-Windows-Kernel-PnP'
                } -MaxEvents 50 -ErrorAction Stop

                foreach ($evt in $dfEvents) {
                    $msg = $evt.Message
                    $driverName = ''
                    $deviceName = ''

                    if ($msg -match '(\S+\.sys)') { $driverName = $Matches[1] }
                    if ($msg -match 'device\s+(.+?)\s+(?:was|has)') { $deviceName = $Matches[1] }

                    if ($driverName -or $deviceName) {
                        $results += [PSCustomObject]@{
                            Date = $evt.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
                            DriverName = $driverName
                            DriverVersion = ''
                            DriverProvider = ''
                            ChangeType = 'PnP Event'
                            DeviceName = $deviceName
                        }
                    }
                }
            } catch {}

            if ($results.Count -eq 0) {
                '[]'
            } else {
                $results | Sort-Object Date -Descending | Select-Object -First 50 | ConvertTo-Json -Depth 3
            }
        "#;

        let raw = run_powershell(script)?;

        if raw.is_empty() || raw.trim() == "[]" {
            return Ok(vec![]);
        }

        let raw_items: Vec<RawDriverChange> = serde_json::from_str(&raw)
            .or_else(|_| serde_json::from_str::<RawDriverChange>(&raw).map(|s| vec![s]))
            .unwrap_or_default();

        let changes: Vec<DriverChange> = raw_items
            .into_iter()
            .map(|r| DriverChange {
                date: r.date.unwrap_or_else(|| "Unknown".to_string()),
                driver_name: r.driver_name.unwrap_or_default(),
                driver_version: r.driver_version.unwrap_or_default(),
                driver_provider: r.driver_provider.unwrap_or_default(),
                change_type: r.change_type.unwrap_or_else(|| "Unknown".to_string()),
                device_name: r.device_name.unwrap_or_default(),
            })
            .collect();

        Ok(changes)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Run a comprehensive crash investigation — aggregates all data sources and generates hypotheses.
#[tauri::command]
pub async fn run_crash_investigation() -> Result<CrashInvestigation, String> {
    // Gather all data concurrently
    let (dump_config, shutdowns, wer_reports, driver_changes) = tokio::join!(
        get_crash_dump_config(),
        get_unexpected_shutdowns(),
        get_wer_reports(),
        get_recent_driver_changes(),
    );

    let dump_config = dump_config.unwrap_or_default();
    let shutdowns = shutdowns.unwrap_or_default();
    let wer_reports = wer_reports.unwrap_or_default();
    let driver_changes = driver_changes.unwrap_or_default();

    // Generate hypotheses
    let mut hypotheses = Vec::new();

    // Hypothesis: Dump creation is disabled or misconfigured
    if !dump_config.dump_enabled {
        hypotheses.push(CrashHypothesis {
            confidence: "High".to_string(),
            title: "Crash Dumps Are Disabled".to_string(),
            description: "Your system is configured to NOT create crash dump files. This means no minidump will be generated on BSOD.".to_string(),
            evidence: vec![
                format!("Dump type is set to: {}", dump_config.dump_type_label),
            ],
            recommended_actions: vec![
                "Open System Properties → Advanced → Startup and Recovery".to_string(),
                "Set 'Write debugging information' to 'Automatic Memory Dump'".to_string(),
                "Ensure the dump file path has sufficient free space".to_string(),
            ],
        });
    }

    if !dump_config.issues.is_empty() && dump_config.dump_enabled {
        hypotheses.push(CrashHypothesis {
            confidence: "Medium".to_string(),
            title: "Crash Dump Configuration Has Issues".to_string(),
            description: "Crash dumps are enabled but there are configuration problems that may prevent dump creation.".to_string(),
            evidence: dump_config.issues.clone(),
            recommended_actions: dump_config.recommendations.clone(),
        });
    }

    // Hypothesis: Unexpected shutdowns without matching dumps
    let unmatched_shutdowns: Vec<&UnexpectedShutdown> = shutdowns
        .iter()
        .filter(|s| !s.has_matching_dump && s.event_id == 41)
        .collect();

    if !unmatched_shutdowns.is_empty() {
        let count = unmatched_shutdowns.len();
        hypotheses.push(CrashHypothesis {
            confidence: "High".to_string(),
            title: format!("{} Crash(es) Without Dump Files", count),
            description: format!(
                "Found {} unexpected shutdown event(s) (Kernel-Power 41) with no corresponding BSOD dump file. This confirms crashes are happening but dumps aren't being generated.",
                count
            ),
            evidence: unmatched_shutdowns
                .iter()
                .take(5)
                .map(|s| format!("{}: Event {} — {}", s.date, s.event_id, s.message.chars().take(100).collect::<String>()))
                .collect(),
            recommended_actions: vec![
                "Check crash dump configuration (see above)".to_string(),
                "Ensure page file is enabled and large enough".to_string(),
                "Check system drive free space".to_string(),
                "Run 'sfc /scannow' to repair system files".to_string(),
            ],
        });
    }

    // Hypothesis: Driver correlation
    if !shutdowns.is_empty() && !driver_changes.is_empty() {
        // Check if any driver changes happened within 7 days before a crash
        let mut correlated_drivers: Vec<String> = Vec::new();
        for shutdown in &shutdowns {
            for driver in &driver_changes {
                // Simple string-based date comparison (both are yyyy-MM-dd HH:mm:ss format)
                if driver.date <= shutdown.date && !driver.driver_name.is_empty() {
                    // Check if within ~7 days (rough comparison)
                    let driver_prefix = driver.date.get(..10).unwrap_or(driver.date.as_str());
                    let shutdown_prefix = shutdown.date.get(..10).unwrap_or(shutdown.date.as_str());
                    if driver_prefix >= shutdown_prefix.get(..8).unwrap_or(shutdown_prefix) {
                        let entry = format!("{} ({}) installed {}", driver.driver_name, driver.change_type, driver.date);
                        if !correlated_drivers.contains(&entry) {
                            correlated_drivers.push(entry);
                        }
                    }
                }
            }
        }

        if !correlated_drivers.is_empty() {
            hypotheses.push(CrashHypothesis {
                confidence: "Medium".to_string(),
                title: "Driver Changes Near Crash Events".to_string(),
                description: "Driver installations or updates occurred close to crash events. A faulty driver is one of the most common causes of BSODs.".to_string(),
                evidence: correlated_drivers.into_iter().take(10).collect(),
                recommended_actions: vec![
                    "Consider rolling back recently updated drivers".to_string(),
                    "Check Device Manager for any devices with warning icons".to_string(),
                    "Update GPU, chipset, and network drivers from the manufacturer's website".to_string(),
                ],
            });
        }
    }

    // Hypothesis: WER kernel crash reports
    let kernel_wer: Vec<&WerReport> = wer_reports
        .iter()
        .filter(|r| r.event_type.to_lowercase().contains("kernel") || r.event_type.to_lowercase().contains("bluescreen"))
        .collect();

    if !kernel_wer.is_empty() {
        hypotheses.push(CrashHypothesis {
            confidence: "Medium".to_string(),
            title: format!("{} Kernel/BSOD WER Report(s) Found", kernel_wer.len()),
            description: "Windows Error Reporting captured crash reports for kernel-level events. These contain crash information even when no dump file was created.".to_string(),
            evidence: kernel_wer
                .iter()
                .take(5)
                .map(|r| format!("{}: {} — {}", r.date_created, r.event_type, r.description.chars().take(100).collect::<String>()))
                .collect(),
            recommended_actions: vec![
                "Review the WER reports below for faulting module information".to_string(),
                "Search for the faulting module name online for known issues".to_string(),
            ],
        });
    }

    // Hypothesis: Frequent crashes
    if shutdowns.len() >= 5 {
        hypotheses.push(CrashHypothesis {
            confidence: "High".to_string(),
            title: "Frequent System Crashes Detected".to_string(),
            description: format!(
                "Your system has experienced {} unexpected shutdowns. This frequency suggests a persistent hardware or driver issue.",
                shutdowns.len()
            ),
            evidence: vec![
                format!("Total unexpected shutdowns found: {}", shutdowns.len()),
                format!("Most recent: {}", shutdowns.first().map(|s| s.date.as_str()).unwrap_or("Unknown")),
                format!("Oldest in log: {}", shutdowns.last().map(|s| s.date.as_str()).unwrap_or("Unknown")),
            ],
            recommended_actions: vec![
                "Check CPU and GPU temperatures for overheating".to_string(),
                "Run Windows Memory Diagnostic (mdsched.exe)".to_string(),
                "Check disk health with S.M.A.R.T. data (Hardware Health page)".to_string(),
                "Check power supply — PSU issues can cause crashes without dump files".to_string(),
                "If overclocked, revert to stock settings to test stability".to_string(),
            ],
        });
    }

    // Generate summary
    let summary = if hypotheses.is_empty() {
        "No crash events or issues detected. Your system appears to be running stable.".to_string()
    } else {
        let high_count = hypotheses.iter().filter(|h| h.confidence == "High").count();
        let total = hypotheses.len();
        format!(
            "Found {} issue(s) ({} high-confidence). Review the analysis below for details and recommendations.",
            total, high_count
        )
    };

    Ok(CrashInvestigation {
        dump_config,
        unexpected_shutdowns: shutdowns,
        wer_reports,
        recent_driver_changes: driver_changes,
        hypotheses,
        summary,
    })
}
