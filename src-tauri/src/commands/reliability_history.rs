use serde::{Deserialize, Serialize};
use crate::utils::powershell::run_powershell_json;

// ─── Data structures ──────────────────────────────────────────────────────────

#[derive(Debug, Serialize, Clone)]
pub struct ReliabilityRecord {
    pub time_generated: String,
    pub source_name: String,
    pub event_identifier: i64,
    pub message: String,
    pub record_type: String,
    pub product_name: String,
    pub log_file: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct StabilityIndexEntry {
    pub date: String,
    pub stability_index: f64,
}

// ─── Raw PowerShell deserialization types ─────────────────────────────────────

#[derive(Debug, Deserialize)]
struct RawRecord {
    #[serde(alias = "TimeGenerated")]
    time_generated: Option<String>,
    #[serde(alias = "SourceName")]
    source_name: Option<String>,
    #[serde(alias = "EventIdentifier")]
    event_identifier: Option<serde_json::Value>,
    #[serde(alias = "Message")]
    message: Option<String>,
    #[serde(alias = "RecordType")]
    record_type: Option<serde_json::Value>,
    #[serde(alias = "ProductName")]
    product_name: Option<String>,
    #[serde(alias = "LogFile")]
    log_file: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawStabilityMetric {
    #[serde(alias = "StartMeasurementDate")]
    start_measurement_date: Option<String>,
    #[serde(alias = "SystemStabilityIndex")]
    system_stability_index: Option<serde_json::Value>,
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/// Convert WMI integer RecordType to a human-readable category string.
/// Native values:
///   1 = ApplicationFailure
///   2 = WindowsFailure
///   3 = MiscellaneousFailure
///   4 = Warning
///   5 = Information
fn record_type_label(v: i64) -> &'static str {
    match v {
        1 => "ApplicationFailure",
        2 => "WindowsFailure",
        3 => "MiscellaneousFailure",
        4 => "Warning",
        5 => "Information",
        _ => "Information",
    }
}

/// Parse a WMI datetime string (YYYYMMDDHHMMSS.ffffff+TZO) into an ISO-8601 string.
/// Falls back to the raw string if parsing fails.
fn parse_wmi_date(raw: &str) -> String {
    // Format: 20240101120000.000000+000
    if raw.len() >= 14 {
        let year  = &raw[0..4];
        let month = &raw[4..6];
        let day   = &raw[6..8];
        let hour  = &raw[8..10];
        let min   = &raw[10..12];
        let sec   = &raw[12..14];
        format!("{}-{}-{}T{}:{}:{}Z", year, month, day, hour, min, sec)
    } else {
        raw.to_string()
    }
}

// ─── Commands ─────────────────────────────────────────────────────────────────

/// Returns reliability event records from Win32_ReliabilityRecords (WMI).
/// Capped at 500 most-recent records, sorted newest first.
#[tauri::command]
pub async fn get_reliability_records() -> Result<Vec<ReliabilityRecord>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
$records = Get-CimInstance -ClassName Win32_ReliabilityRecords -ErrorAction SilentlyContinue |
    Sort-Object TimeGenerated -Descending |
    Select-Object -First 500

if (-not $records) { Write-Output '[]'; exit }

$out = $records | ForEach-Object {
    [PSCustomObject]@{
        TimeGenerated   = if ($_.TimeGenerated) { $_.TimeGenerated.ToString('yyyyMMddHHmmss.000000+000') } else { '' }
        SourceName      = if ($_.SourceName)    { $_.SourceName }    else { '' }
        EventIdentifier = if ($null -ne $_.EventIdentifier) { $_.EventIdentifier } else { 0 }
        Message         = if ($_.Message)       { $_.Message }       else { '' }
        RecordType      = if ($null -ne $_.RecordType) { $_.RecordType } else { 5 }
        ProductName     = if ($_.ProductName)   { $_.ProductName }   else { '' }
        LogFile         = if ($_.LogFile)       { $_.LogFile }       else { '' }
    }
}

$out | ConvertTo-Json -Depth 3 -Compress
"#;

        let raw: Vec<RawRecord> = run_powershell_json(script).unwrap_or_default();

        let records: Vec<ReliabilityRecord> = raw
            .into_iter()
            .map(|r| {
                let time_raw = r.time_generated.unwrap_or_default();
                let event_id = match &r.event_identifier {
                    Some(serde_json::Value::Number(n)) => n.as_i64().unwrap_or(0),
                    _ => 0,
                };
                let rec_type_num = match &r.record_type {
                    Some(serde_json::Value::Number(n)) => n.as_i64().unwrap_or(5),
                    _ => 5,
                };

                ReliabilityRecord {
                    time_generated: parse_wmi_date(&time_raw),
                    source_name:    r.source_name.unwrap_or_default(),
                    event_identifier: event_id,
                    message:        r.message.unwrap_or_default(),
                    record_type:    record_type_label(rec_type_num).to_string(),
                    product_name:   r.product_name.unwrap_or_default(),
                    log_file:       r.log_file.unwrap_or_default(),
                }
            })
            .collect();

        Ok(records)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Returns daily stability index values from Win32_ReliabilityStabilityMetrics (WMI).
/// Sorted oldest → newest so the chart renders left-to-right chronologically.
#[tauri::command]
pub async fn get_stability_index() -> Result<Vec<StabilityIndexEntry>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
$metrics = Get-CimInstance -ClassName Win32_ReliabilityStabilityMetrics -ErrorAction SilentlyContinue |
    Sort-Object StartMeasurementDate

if (-not $metrics) { Write-Output '[]'; exit }

$out = $metrics | ForEach-Object {
    [PSCustomObject]@{
        StartMeasurementDate  = if ($_.StartMeasurementDate) { $_.StartMeasurementDate.ToString('yyyyMMddHHmmss.000000+000') } else { '' }
        SystemStabilityIndex  = if ($null -ne $_.SystemStabilityIndex) { [math]::Round($_.SystemStabilityIndex, 2) } else { $null }
    }
}

$out | ConvertTo-Json -Depth 2 -Compress
"#;

        let raw: Vec<RawStabilityMetric> = run_powershell_json(script).unwrap_or_default();

        let entries: Vec<StabilityIndexEntry> = raw
            .into_iter()
            .filter_map(|r| {
                let date_raw = r.start_measurement_date.unwrap_or_default();
                if date_raw.len() < 8 { return None; }

                let index = match r.system_stability_index {
                    Some(serde_json::Value::Number(n)) => n.as_f64().unwrap_or(0.0),
                    _ => return None,
                };

                // Extract just YYYY-MM-DD for the date label
                let date = format!("{}-{}-{}", &date_raw[0..4], &date_raw[4..6], &date_raw[6..8]);

                Some(StabilityIndexEntry {
                    date,
                    stability_index: index,
                })
            })
            .collect();

        Ok(entries)
    })
    .await
    .map_err(|e| e.to_string())?
}
