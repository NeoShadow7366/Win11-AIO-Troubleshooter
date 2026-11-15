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
/// Falls back to the raw string if parsing fails or indices are not valid ASCII digits.
fn parse_wmi_date(raw: &str) -> String {
    // Format: 20240101120000.000000+000
    let (Some(year), Some(month), Some(day), Some(hour), Some(min), Some(sec)) = (
        raw.get(0..4),
        raw.get(4..6),
        raw.get(6..8),
        raw.get(8..10),
        raw.get(10..12),
        raw.get(12..14),
    ) else {
        return raw.to_string();
    };
    if ![year, month, day, hour, min, sec]
        .iter()
        .all(|part| part.bytes().all(|b| b.is_ascii_digit()))
    {
        return raw.to_string();
    }
    format!("{}-{}-{}T{}:{}:{}Z", year, month, day, hour, min, sec)
}

/// Extract YYYY-MM-DD safely from a WMI datetime prefix without panicking on non-ASCII bytes.
fn parse_wmi_ymd(date_raw: &str) -> Option<String> {
    let (Some(year), Some(month), Some(day)) = (
        date_raw.get(0..4),
        date_raw.get(4..6),
        date_raw.get(6..8),
    ) else {
        return None;
    };
    if ![year, month, day]
        .iter()
        .all(|part| part.bytes().all(|b| b.is_ascii_digit()))
    {
        return None;
    }
    Some(format!("{}-{}-{}", year, month, day))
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
                let date = parse_wmi_ymd(&date_raw)?;

                let index = match r.system_stability_index {
                    Some(serde_json::Value::Number(n)) => n.as_f64().unwrap_or(0.0),
                    _ => return None,
                };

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

#[cfg(test)]
mod tests {
    use super::{parse_wmi_date, parse_wmi_ymd};

    #[test]
    fn parses_valid_wmi_dates() {
        assert_eq!(
            parse_wmi_date("20240115093045.000000+000"),
            "2024-01-15T09:30:45Z"
        );
        assert_eq!(
            parse_wmi_ymd("20240115093045.000000+000"),
            Some("2024-01-15".to_string())
        );
    }

    #[test]
    fn handles_short_and_multibyte_utf8_safely() {
        assert_eq!(parse_wmi_date("short"), "short");
        assert_eq!(parse_wmi_ymd("short"), None);

        // Multi-byte UTF-8 where byte index 4 is mid-codepoint ('🔥' spans bytes 1..5)
        let mid_char = "a🔥20240115093045";
        assert_eq!(parse_wmi_date(mid_char), mid_char);
        assert_eq!(parse_wmi_ymd(mid_char), None);

        // Multi-byte UTF-8 non-digits aligned on even byte boundaries
        let non_ascii = "äöüß🔥20240115093045";
        assert_eq!(parse_wmi_date(non_ascii), non_ascii);
        assert_eq!(parse_wmi_ymd(non_ascii), None);
    }
}
