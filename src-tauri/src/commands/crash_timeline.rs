/// crash_timeline.rs
///
/// Unified Crash Timeline: fetches all crash-relevant data sources in parallel
/// and normalizes them into a single chronologically sorted list of events.
///
/// Sources correlated:
///   • Minidump files             — C:\Windows\Minidump\*.dmp (filesystem)
///   • BSOD event records         — Event Log: System, Event ID 1001 (BugCheck)
///   • Unexpected shutdowns       — Event Log: System, Kernel-Power ID 41
///   • WER application crashes    — Event Log: Application, Windows Error Reporting
///   • Reliability history events — WMI Win32_ReliabilityRecords (failures only)
///   • Critical System log events — Event Log: System, Level 1/2
///   • Critical Application events— Event Log: Application, Level 1/2
///   • Recent driver changes      — SetupAPI / Event Log

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::time::SystemTime;

use crate::utils::powershell::run_powershell;

// ─── Public types ───

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum EventKind {
    Minidump,
    BsodRecord,
    UnexpectedShutdown,
    WerCrash,
    ReliabilityFailure,
    CriticalEvent,
    DriverChange,
}

#[derive(Debug, Serialize, Clone)]
pub struct TimelineEvent {
    /// ISO-8601 timestamp string (sortable)
    pub timestamp: String,
    pub kind: EventKind,
    /// "critical" | "warning" | "info"
    pub severity: String,
    pub title: String,
    pub summary: String,
    /// Extended detail lines (key: value)
    pub details: Vec<(String, String)>,
    /// Whether this event is within 5 minutes of a BSOD/shutdown
    pub correlated: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct CrashTimelineResult {
    pub events: Vec<TimelineEvent>,
    pub crash_timestamps: Vec<String>,
    pub total_crashes: usize,
    pub total_app_crashes: usize,
    pub date_range_days: u32,
}

// ─── Helpers ───

fn iso_from_system_time(t: SystemTime) -> String {
    let secs = t
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    // Minimal ISO-8601 from epoch seconds (UTC)
    let epoch = chrono_from_secs(secs);
    epoch
}

/// Simple epoch → ISO-8601 UTC string without chrono dependency.
/// Uses the same approach as the rest of the codebase (PowerShell for heavy
/// parsing; this is just file metadata).
fn chrono_from_secs(secs: u64) -> String {
    // Days since 1970-01-01
    let days = secs / 86400;
    let rem = secs % 86400;
    let h = rem / 3600;
    let m = (rem % 3600) / 60;
    let s = rem % 60;

    // Gregorian calendar calculation
    let mut y = 1970u64;
    let mut d = days;
    loop {
        let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
        let dy = if leap { 366 } else { 365 };
        if d < dy { break; }
        d -= dy;
        y += 1;
    }
    let leap = (y % 4 == 0 && y % 100 != 0) || y % 400 == 0;
    let month_days = [31u64, if leap { 29 } else { 28 }, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    let mut mo = 1u64;
    for &md in &month_days {
        if d < md { break; }
        d -= md;
        mo += 1;
    }
    format!("{y:04}-{mo:02}-{d:02}T{h:02}:{m:02}:{s:02}Z", d = d + 1)
}

/// True if `ts` is within `window_secs` seconds of any timestamp in `anchors`.
fn is_correlated(ts: &str, anchors: &[String], window_secs: i64) -> bool {
    let t = parse_iso(ts);
    anchors.iter().any(|a| {
        let diff = (parse_iso(a) - t).abs();
        diff <= window_secs
    })
}

/// Very simple ISO-8601 → epoch seconds (handles YYYY-MM-DDTHH:MM:SS).
fn parse_iso(s: &str) -> i64 {
    // Try parsing "YYYY-MM-DDTHH:MM:SS"
    let s = s.trim_end_matches('Z');
    let parts: Vec<&str> = s.splitn(2, 'T').collect();
    if parts.len() != 2 { return 0; }
    let date: Vec<i64> = parts[0].split('-').filter_map(|p| p.parse().ok()).collect();
    let time: Vec<i64> = parts[1].split(':').filter_map(|p| p.parse::<f64>().map(|v| v as i64).ok()).collect();
    if date.len() < 3 || time.len() < 2 { return 0; }
    // Days since epoch (rough)
    let y = date[0]; let mo = date[1]; let d = date[2];
    let days_approx = (y - 1970) * 365 + (y - 1969) / 4 - (y - 1901) / 100 + (y - 1601) / 400
        + [0i64, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334]
            .get((mo - 1) as usize).copied().unwrap_or(0)
        + d - 1;
    days_approx * 86400 + time[0] * 3600 + time[1] * 60 + time.get(2).copied().unwrap_or(0)
}

// ─── Individual source fetchers (all blocking, called via spawn_blocking) ───

fn fetch_minidumps(days: u32) -> Vec<TimelineEvent> {
    let dir = Path::new(r"C:\Windows\Minidump");
    if !dir.exists() { return vec![]; }

    let cutoff_secs = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
        .saturating_sub(days as u64 * 86400);

    fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().extension().and_then(|x| x.to_str()) == Some("dmp"))
        .filter_map(|e| {
            let meta = e.metadata().ok()?;
            let created = meta.created().ok()?;
            let secs = created.duration_since(SystemTime::UNIX_EPOCH).ok()?.as_secs();
            if secs < cutoff_secs { return None; }
            let ts = iso_from_system_time(created);
            let name = e.file_name().to_string_lossy().to_string();
            let size_kb = meta.len() / 1024;
            Some(TimelineEvent {
                timestamp: ts,
                kind: EventKind::Minidump,
                severity: "critical".into(),
                title: format!("Minidump Created: {name}"),
                summary: format!("BSOD crash dump written ({size_kb} KB). Indicates a kernel panic occurred."),
                details: vec![
                    ("File".into(), name),
                    ("Size".into(), format!("{size_kb} KB")),
                    ("Path".into(), e.path().to_string_lossy().to_string()),
                ],
                correlated: false,
            })
        })
        .collect()
}

fn fetch_bsod_events(days: u32) -> Vec<TimelineEvent> {
    let ps = format!(r#"
$since = (Get-Date).AddDays(-{days})
Get-WinEvent -FilterHashtable @{{LogName='System'; Id=1001; StartTime=$since}} -MaxEvents 200 -ErrorAction SilentlyContinue |
ForEach-Object {{
    $msg = $_.Message -replace "`r`n"," "
    # Extract bugcheck code from message
    $code = if ($msg -match 'BugcheckCode.*?(0x[0-9A-Fa-f]+)') {{ $Matches[1] }} else {{ "Unknown" }}
    [PSCustomObject]@{{
        Time    = $_.TimeCreated.ToString("o")
        Code    = $code
        Message = ($msg | Select-Object -First 300)
        Source  = $_.ProviderName
    }}
}} | ConvertTo-Json -Compress
"#);
    let raw = run_powershell(&ps).unwrap_or_default();
    let raw = raw.trim();
    if raw.is_empty() || raw == "null" { return vec![]; }

    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or_default()
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else { return vec![]; };

    arr.as_array().unwrap_or(&vec![]).iter().filter_map(|v| {
        let ts = v["Time"].as_str()?.to_string();
        let code = v["Code"].as_str().unwrap_or("Unknown").to_string();
        let msg = v["Message"].as_str().unwrap_or("").to_string();
        Some(TimelineEvent {
            timestamp: ts.clone(),
            kind: EventKind::BsodRecord,
            severity: "critical".into(),
            title: format!("BSOD — Bug Check {code}"),
            summary: format!("Kernel panic recorded in System event log (Event ID 1001)."),
            details: vec![
                ("Bug Check Code".into(), code),
                ("Message".into(), msg.chars().take(300).collect()),
            ],
            correlated: false,
        })
    }).collect()
}

fn fetch_unexpected_shutdowns(days: u32) -> Vec<TimelineEvent> {
    let ps = format!(r#"
$since = (Get-Date).AddDays(-{days})
Get-WinEvent -FilterHashtable @{{LogName='System'; Id=41; ProviderName='Microsoft-Windows-Kernel-Power'; StartTime=$since}} -MaxEvents 100 -ErrorAction SilentlyContinue |
ForEach-Object {{
    $msg = $_.Message -replace "`r`n"," "
    [PSCustomObject]@{{
        Time    = $_.TimeCreated.ToString("o")
        Message = ($msg | Select-Object -First 300)
    }}
}} | ConvertTo-Json -Compress
"#);
    let raw = run_powershell(&ps).unwrap_or_default();
    let raw = raw.trim();
    if raw.is_empty() || raw == "null" { return vec![]; }

    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or_default()
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else { return vec![]; };

    arr.as_array().unwrap_or(&vec![]).iter().filter_map(|v| {
        let ts = v["Time"].as_str()?.to_string();
        let msg = v["Message"].as_str().unwrap_or("").to_string();
        Some(TimelineEvent {
            timestamp: ts,
            kind: EventKind::UnexpectedShutdown,
            severity: "critical".into(),
            title: "Unexpected Shutdown (Kernel-Power ID 41)".into(),
            summary: "System restarted without a clean shutdown — indicates a crash, power failure, or hard reset.".into(),
            details: vec![("Message".into(), msg.chars().take(300).collect())],
            correlated: false,
        })
    }).collect()
}

fn fetch_wer_crashes(days: u32) -> Vec<TimelineEvent> {
    let ps = format!(r#"
$since = (Get-Date).AddDays(-{days})
Get-WinEvent -FilterHashtable @{{LogName='Application'; ProviderName='Windows Error Reporting'; Level=2; StartTime=$since}} -MaxEvents 100 -ErrorAction SilentlyContinue |
ForEach-Object {{
    $msg = $_.Message -replace "`r`n"," "
    # Try to extract app name from message
    $app = if ($msg -match 'Fault Module Name:\s+(\S+)') {{ $Matches[1] }}
            elseif ($msg -match 'Application Name:\s+(\S+)') {{ $Matches[1] }}
            else {{ "Unknown App" }}
    [PSCustomObject]@{{
        Time    = $_.TimeCreated.ToString("o")
        App     = $app
        Message = ($msg | Select-Object -First 400)
    }}
}} | ConvertTo-Json -Compress
"#);
    let raw = run_powershell(&ps).unwrap_or_default();
    let raw = raw.trim();
    if raw.is_empty() || raw == "null" { return vec![]; }

    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or_default()
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else { return vec![]; };

    arr.as_array().unwrap_or(&vec![]).iter().filter_map(|v| {
        let ts = v["Time"].as_str()?.to_string();
        let app = v["App"].as_str().unwrap_or("Unknown").to_string();
        let msg = v["Message"].as_str().unwrap_or("").to_string();
        Some(TimelineEvent {
            timestamp: ts,
            kind: EventKind::WerCrash,
            severity: "warning".into(),
            title: format!("App Crash — {app}"),
            summary: format!("Windows Error Reporting recorded an application crash for '{app}'."),
            details: vec![("Application".into(), app), ("Report".into(), msg.chars().take(400).collect())],
            correlated: false,
        })
    }).collect()
}

fn fetch_reliability_failures(days: u32) -> Vec<TimelineEvent> {
    let ps = format!(r#"
$since = (Get-Date).AddDays(-{days})
Get-WmiObject -Class Win32_ReliabilityRecords -ErrorAction SilentlyContinue |
Where-Object {{ $_.RecordType -in 1,2,3 -and $_.TimeGenerated -ne $null }} |
ForEach-Object {{
    $ts = $null
    try {{
        $dt = [System.Management.ManagementDateTimeConverter]::ToDateTime($_.TimeGenerated)
        if ($dt -gt $since) {{ $ts = $dt.ToString("o") }}
    }} catch {{}}
    if ($ts) {{
        [PSCustomObject]@{{
            Time        = $ts
            Source      = $_.SourceName
            RecordType  = [int]$_.RecordType
            Product     = $_.ProductName
            Message     = ($_.Message -replace "`r`n"," " | Select-Object -First 300)
        }}
    }}
}} | Where-Object {{ $_ -ne $null }} | ConvertTo-Json -Compress
"#);
    let raw = run_powershell(&ps).unwrap_or_default();
    let raw = raw.trim();
    if raw.is_empty() || raw == "null" { return vec![]; }

    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or_default()
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else { return vec![]; };

    arr.as_array().unwrap_or(&vec![]).iter().filter_map(|v| {
        let ts = v["Time"].as_str()?.to_string();
        let src = v["Source"].as_str().unwrap_or("Unknown").to_string();
        let rt = v["RecordType"].as_i64().unwrap_or(3);
        let product = v["Product"].as_str().unwrap_or("").to_string();
        let msg = v["Message"].as_str().unwrap_or("").to_string();

        let (kind_label, sev) = match rt {
            1 => ("Application Failure", "warning"),
            2 => ("Windows Failure", "critical"),
            _ => ("System Failure", "warning"),
        };

        let title = if product.is_empty() {
            format!("{kind_label} — {src}")
        } else {
            format!("{kind_label} — {product}")
        };

        Some(TimelineEvent {
            timestamp: ts,
            kind: EventKind::ReliabilityFailure,
            severity: sev.into(),
            title,
            summary: format!("Reliability Monitor recorded a {kind_label} event."),
            details: vec![
                ("Source".into(), src),
                ("Product".into(), product),
                ("Message".into(), msg.chars().take(300).collect()),
            ],
            correlated: false,
        })
    }).collect()
}

fn fetch_critical_system_events(days: u32) -> Vec<TimelineEvent> {
    let ps = format!(r#"
$since = (Get-Date).AddDays(-{days})
Get-WinEvent -FilterHashtable @{{LogName='System'; Level=1,2; StartTime=$since}} -MaxEvents 200 -ErrorAction SilentlyContinue |
Where-Object {{ $_.Id -notin @(41, 1001) }} |
Select-Object -First 100 |
ForEach-Object {{
    [PSCustomObject]@{{
        Time     = $_.TimeCreated.ToString("o")
        Source   = $_.ProviderName
        EventId  = $_.Id
        Level    = $_.LevelDisplayName
        Message  = ($_.Message -replace "`r`n"," " | Select-Object -First 200)
    }}
}} | ConvertTo-Json -Compress
"#);
    let raw = run_powershell(&ps).unwrap_or_default();
    let raw = raw.trim();
    if raw.is_empty() || raw == "null" { return vec![]; }

    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or_default()
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else { return vec![]; };

    arr.as_array().unwrap_or(&vec![]).iter().filter_map(|v| {
        let ts = v["Time"].as_str()?.to_string();
        let src = v["Source"].as_str().unwrap_or("Unknown").to_string();
        let id = v["EventId"].as_i64().unwrap_or(0);
        let level = v["Level"].as_str().unwrap_or("Error").to_string();
        let msg = v["Message"].as_str().unwrap_or("").to_string();
        let sev = if level == "Critical" { "critical" } else { "warning" };
        Some(TimelineEvent {
            timestamp: ts,
            kind: EventKind::CriticalEvent,
            severity: sev.into(),
            title: format!("{level} — {src} (ID {id})"),
            summary: msg.chars().take(150).collect::<String>(),
            details: vec![
                ("Source".into(), src),
                ("Event ID".into(), id.to_string()),
                ("Level".into(), level),
                ("Message".into(), msg.chars().take(400).collect()),
            ],
            correlated: false,
        })
    }).collect()
}

fn fetch_driver_changes(days: u32) -> Vec<TimelineEvent> {
    let ps = format!(r#"
$since = (Get-Date).AddDays(-{days})
Get-WinEvent -FilterHashtable @{{LogName='System'; ProviderName='Microsoft-Windows-DriverFrameworks-UserMode','Microsoft-Windows-Kernel-PnP'; Level=1,2,3; StartTime=$since}} -MaxEvents 100 -ErrorAction SilentlyContinue |
ForEach-Object {{
    [PSCustomObject]@{{
        Time    = $_.TimeCreated.ToString("o")
        Source  = $_.ProviderName
        EventId = $_.Id
        Message = ($_.Message -replace "`r`n"," " | Select-Object -First 250)
    }}
}} | ConvertTo-Json -Compress
"#);
    let raw = run_powershell(&ps).unwrap_or_default();
    let raw = raw.trim();
    if raw.is_empty() || raw == "null" { return vec![]; }

    let arr: serde_json::Value = if raw.starts_with('[') {
        serde_json::from_str(raw).unwrap_or_default()
    } else if raw.starts_with('{') {
        serde_json::Value::Array(vec![serde_json::from_str(raw).unwrap_or_default()])
    } else { return vec![]; };

    arr.as_array().unwrap_or(&vec![]).iter().filter_map(|v| {
        let ts = v["Time"].as_str()?.to_string();
        let src = v["Source"].as_str().unwrap_or("Driver").to_string();
        let id = v["EventId"].as_i64().unwrap_or(0);
        let msg = v["Message"].as_str().unwrap_or("").to_string();
        Some(TimelineEvent {
            timestamp: ts,
            kind: EventKind::DriverChange,
            severity: "warning".into(),
            title: format!("Driver Event — {src} (ID {id})"),
            summary: msg.chars().take(150).collect::<String>(),
            details: vec![
                ("Source".into(), src),
                ("Event ID".into(), id.to_string()),
                ("Message".into(), msg.chars().take(400).collect()),
            ],
            correlated: false,
        })
    }).collect()
}

// ─── Main command ───

#[tauri::command]
pub async fn get_crash_timeline(days: u32) -> Result<CrashTimelineResult, String> {
    let d = days.min(90).max(1);

    // Run all fetchers in parallel via tokio::join!
    let (dumps, bsods, shutdowns, wer, reliability, system_events, drivers) = tokio::join!(
        tokio::task::spawn_blocking(move || fetch_minidumps(d)),
        tokio::task::spawn_blocking(move || fetch_bsod_events(d)),
        tokio::task::spawn_blocking(move || fetch_unexpected_shutdowns(d)),
        tokio::task::spawn_blocking(move || fetch_wer_crashes(d)),
        tokio::task::spawn_blocking(move || fetch_reliability_failures(d)),
        tokio::task::spawn_blocking(move || fetch_critical_system_events(d)),
        tokio::task::spawn_blocking(move || fetch_driver_changes(d)),
    );

    let dumps = dumps.unwrap_or_default();
    let bsods = bsods.unwrap_or_default();
    let shutdowns = shutdowns.unwrap_or_default();
    let wer = wer.unwrap_or_default();
    let reliability = reliability.unwrap_or_default();
    let system_events = system_events.unwrap_or_default();
    let drivers = drivers.unwrap_or_default();

    // Collect crash anchor timestamps (BSOD + unexpected shutdown + minidump)
    let crash_timestamps: Vec<String> = dumps.iter()
        .chain(bsods.iter())
        .chain(shutdowns.iter())
        .map(|e| e.timestamp.clone())
        .collect();

    let total_crashes = bsods.len() + shutdowns.len() + dumps.len();
    let total_app_crashes = wer.len();

    // Merge all events
    let mut all: Vec<TimelineEvent> = dumps
        .into_iter()
        .chain(bsods)
        .chain(shutdowns)
        .chain(wer)
        .chain(reliability)
        .chain(system_events)
        .chain(drivers)
        .collect();

    // Mark correlated events (within 5 minutes of a crash)
    for ev in &mut all {
        ev.correlated = is_correlated(&ev.timestamp, &crash_timestamps, 300);
    }

    // Sort newest first
    all.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));

    // Cap at 500 to keep response manageable
    all.truncate(500);

    Ok(CrashTimelineResult {
        events: all,
        crash_timestamps,
        total_crashes,
        total_app_crashes,
        date_range_days: d,
    })
}
