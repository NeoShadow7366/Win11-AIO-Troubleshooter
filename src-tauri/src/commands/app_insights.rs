use serde::Serialize;
use std::sync::{Arc, Mutex};
use sysinfo::System;
use tauri::State;

use crate::commands::event_logs::EventLogEntry;
use crate::commands::processes::ProcessInfo;
use crate::utils::powershell::{parse_powershell_json, run_powershell_env};

#[derive(Debug, Serialize, Clone)]
pub struct AppInsightResult {
    pub processes: Vec<ProcessInfo>,
    pub event_logs: Vec<EventLogEntry>,
    pub exe_path: Option<String>,
    pub install_directory: Option<String>,
    pub appdata_directory: Option<String>,
}

/// Provides combined insight into an application: matching running processes and
/// related event log entries. Also reports the executable path if found.
#[tauri::command]
pub async fn get_app_insights(
    name: String,
    sys_state: State<'_, Arc<Mutex<System>>>,
) -> Result<AppInsightResult, String> {
    let name_clone = name.clone();
    let sys_arc = Arc::clone(&sys_state);

    tokio::task::spawn_blocking(move || {
        // --- Find matching processes (lock, refresh, extract, drop lock) ---
        let (mut processes, exe_path) = {
            let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
            sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

            let search_lower = name_clone.to_lowercase();
            let mut exe_path: Option<String> = None;
            let mut processes: Vec<ProcessInfo> = Vec::new();

            for p in sys.processes().values() {
                let proc_name = p.name().to_string_lossy().to_string();
                if proc_name.to_lowercase().contains(&search_lower) && p.memory() > 0 {
                    // Capture the exe path from the first matching process
                    if exe_path.is_none() {
                        if let Some(path) = p.exe() {
                            exe_path = Some(path.to_string_lossy().to_string());
                        }
                    }

                    let status_str = match p.status() {
                        sysinfo::ProcessStatus::Run => "Running",
                        sysinfo::ProcessStatus::Sleep => "Sleeping",
                        sysinfo::ProcessStatus::Stop => "Stopped",
                        sysinfo::ProcessStatus::Zombie => "Zombie",
                        _ => "Unknown",
                    };

                    let disk = p.disk_usage();

                    processes.push(ProcessInfo {
                        pid: p.pid().as_u32(),
                        name: proc_name,
                        cpu_usage: p.cpu_usage(),
                        memory_mb: p.memory() as f64 / (1024.0 * 1024.0),
                        status: status_str.to_string(),
                        path: p.exe().map(|e| e.to_string_lossy().to_string()),
                        disk_read_bytes: disk.read_bytes,
                        disk_write_bytes: disk.written_bytes,
                        parent_pid: p.parent().map(|pp| pp.as_u32()),
                        net_bytes_sent: 0,
                        net_bytes_recv: 0,
                    });
                }
            }

            (processes, exe_path)
        };
        // Lock is dropped here

        processes.sort_by(|a, b| {
            b.memory_mb
                .partial_cmp(&a.memory_mb)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        // --- Find matching event log entries ---
        // Build fuzzy search terms (raw, never interpolated into PowerShell syntax):
        // the full name, individual words (3+ chars), and exe name / stem.
        let mut search_terms: Vec<String> = Vec::new();
        let trimmed_name = name_clone.trim().to_string();
        if !trimmed_name.is_empty() {
            search_terms.push(trimmed_name.clone());
        }
        for word in trimmed_name.split_whitespace() {
            let w = word.trim().to_string();
            if w.len() >= 3 && !search_terms.iter().any(|s| s.eq_ignore_ascii_case(&w)) {
                search_terms.push(w);
            }
        }

        let exe_name = exe_path
            .as_ref()
            .and_then(|p| {
                std::path::Path::new(p)
                    .file_name()
                    .map(|f| f.to_string_lossy().trim().to_string())
            })
            .unwrap_or_default();

        if !exe_name.is_empty() {
            if !search_terms.iter().any(|s| s.eq_ignore_ascii_case(&exe_name)) {
                search_terms.push(exe_name.clone());
            }
            if let Some(stem) = std::path::Path::new(&exe_name).file_stem() {
                let stem_str = stem.to_string_lossy().trim().to_string();
                if stem_str.len() >= 3
                    && !search_terms.iter().any(|s| s.eq_ignore_ascii_case(&stem_str))
                {
                    search_terms.push(stem_str);
                }
            }
        }

        let event_logs: Vec<EventLogEntry> = if search_terms.is_empty() {
            vec![]
        } else {
            let terms_json = serde_json::to_string(&search_terms).unwrap_or_else(|_| "[]".to_string());

            // Query both Application and System logs; first try Error+Warning, then fallback to Info
            let script = r#"
            $rawTerms = $env:AIO_SEARCH_TERMS | ConvertFrom-Json
            $terms = @($rawTerms | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) } | ForEach-Object { [string]$_ })
            if ($terms.Count -eq 0) {
                Write-Output '[]'
                return
            }

            function Test-EventMatchesTerms {
                param($Event, [string[]]$Terms)
                $prov = if ($Event.ProviderName) { [string]$Event.ProviderName } else { '' }
                $msg = if ($Event.Message) { [string]$Event.Message } else { '' }
                foreach ($t in $Terms) {
                    if ($prov.IndexOf($t, [System.StringComparison]::OrdinalIgnoreCase) -ge 0 -or
                        $msg.IndexOf($t, [System.StringComparison]::OrdinalIgnoreCase) -ge 0) {
                        return $true
                    }
                }
                return $false
            }

            function Search-EventLog {
                param([string[]]$LogNames, [int[]]$Levels, [int]$MaxScan, [int]$MaxResults, [string[]]$Terms)
                $results = @()
                foreach ($log in $LogNames) {
                    try {
                        $events = Get-WinEvent -FilterHashtable @{LogName=$log; Level=$Levels} -MaxEvents $MaxScan -ErrorAction Stop |
                            Where-Object { Test-EventMatchesTerms -Event $_ -Terms $Terms } |
                            Select-Object -First $MaxResults
                        $results += $events
                    } catch {
                        if ($_.Exception.Message -notlike '*No events were found*') {
                            # silently skip log access errors
                        }
                    }
                }
                return $results
            }

            $logs = @('Application','System')

            # First pass: Error (2) + Warning (3)
            $collected = @(Search-EventLog -LogNames $logs -Levels @(2,3) -MaxScan 500 -MaxResults 30 -Terms $terms)

            # Fallback: if fewer than 5 results, also pull Informational (4) to fill up to 30
            if ($collected.Count -lt 5) {
                $need = 30 - $collected.Count
                $infoEvents = @(Search-EventLog -LogNames $logs -Levels @(4) -MaxScan 500 -MaxResults $need -Terms $terms)
                $collected = $collected + $infoEvents
            }

            $collected = $collected | Select-Object -First 30

            if ($collected.Count -eq 0) {
                Write-Output '[]'
            } else {
                $collected | ForEach-Object {
                    [PSCustomObject]@{
                        TimeCreated = $_.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
                        Level = switch ($_.Level) {
                            2 { 'Error' }
                            3 { 'Warning' }
                            4 { 'Info' }
                            default { 'Info' }
                        }
                        Source = $_.ProviderName
                        Message = if ($_.Message -and $_.Message.Length -gt 500) { $_.Message.Substring(0, 500) + '...' } else { $_.Message }
                        EventId = $_.Id
                    }
                } | ConvertTo-Json -Depth 3
            }
            "#;

            match run_powershell_env(script, &[("AIO_SEARCH_TERMS", &terms_json)]) {
                Ok(raw) if !raw.is_empty() && raw != "[]" => {
                    parse_powershell_json::<Vec<EventLogEntry>>(&raw).unwrap_or_default()
                }
                _ => vec![],
            }
        };

        // --- Find installation and appdata directories ---
        let search_lower = name_clone.to_lowercase();
        let install_directory = find_app_directory(&search_lower, &[
            r"C:\Program Files",
            r"C:\Program Files (x86)",
        ]);

        let appdata_directory = {
            let appdata_base = std::env::var("APPDATA").unwrap_or_default();
            let local_appdata = std::env::var("LOCALAPPDATA").unwrap_or_default();
            find_app_directory(&search_lower, &[&appdata_base, &local_appdata])
        };

        Ok(AppInsightResult {
            processes,
            event_logs,
            exe_path,
            install_directory,
            appdata_directory,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Search directories for a subdirectory whose name contains the search term.
fn find_app_directory(search_lower: &str, base_dirs: &[&str]) -> Option<String> {
    for base in base_dirs {
        let base_path = std::path::Path::new(base);
        if !base_path.is_dir() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(base_path) {
            for entry in entries.flatten() {
                if entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false) {
                    let dir_name = entry.file_name().to_string_lossy().to_lowercase();
                    if dir_name.contains(search_lower) {
                        return Some(entry.path().to_string_lossy().to_string());
                    }
                }
            }
        }
    }
    None
}
