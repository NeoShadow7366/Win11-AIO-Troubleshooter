use serde::{Deserialize, Serialize};

use crate::utils::powershell::run_powershell;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HostsEntry {
    pub ip: String,
    pub hostname: String,
    pub comment: Option<String>,
    pub enabled: bool,
    pub line_number: usize,
}

#[derive(Debug, Serialize, Clone)]
pub struct HostsFileData {
    pub entries: Vec<HostsEntry>,
    pub raw_header: String,
}

/// Read and parse the Windows hosts file into structured entries.
#[tauri::command]
pub async fn get_hosts_entries() -> Result<HostsFileData, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
$hostsPath = "$env:SystemRoot\System32\drivers\etc\hosts"
$lines = Get-Content $hostsPath -ErrorAction Stop
$entries = @()
$lineNum = 0
foreach ($line in $lines) {
    $lineNum++
    $trimmed = $line.Trim()
    if ($trimmed -eq '' -or ($trimmed.StartsWith('# ') -and $trimmed -notmatch '^#\s*\d')) { continue }
    $enabled = $true
    $content = $trimmed
    if ($content.StartsWith('#')) {
        $enabled = $false
        $content = $content.TrimStart('#').Trim()
    }
    $parts = $content -split '\s+', 3
    if ($parts.Count -ge 2) {
        $comment = if ($parts.Count -ge 3) { $parts[2] -replace '^#\s*', '' } else { $null }
        $entries += [PSCustomObject]@{
            ip = $parts[0]
            hostname = $parts[1]
            comment = $comment
            enabled = $enabled
            line_number = $lineNum
        }
    }
}
[PSCustomObject]@{
    entries = @($entries)
    raw_header = ($lines | Select-Object -First 20) -join "`n"
} | ConvertTo-Json -Depth 5
"#;

        let output = run_powershell(script)
            .map_err(|e| format!("Failed to read hosts file: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "null" {
            return Ok(HostsFileData {
                entries: Vec::new(),
                raw_header: String::new(),
            });
        }

        let parsed: serde_json::Value =
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?;

        let raw_header = parsed["raw_header"]
            .as_str()
            .unwrap_or("")
            .to_string();

        let entries_val = &parsed["entries"];
        let entries_arr = if entries_val.is_array() {
            entries_val.as_array().unwrap().clone()
        } else if entries_val.is_object() {
            vec![entries_val.clone()]
        } else {
            Vec::new()
        };

        let mut entries = Vec::new();
        for item in &entries_arr {
            entries.push(HostsEntry {
                ip: item["ip"].as_str().unwrap_or("").to_string(),
                hostname: item["hostname"].as_str().unwrap_or("").to_string(),
                comment: item["comment"].as_str().map(String::from),
                enabled: item["enabled"].as_bool().unwrap_or(true),
                line_number: item["line_number"].as_u64().unwrap_or(0) as usize,
            });
        }

        Ok(HostsFileData {
            entries,
            raw_header,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Save the hosts file with the provided entries. Requires admin.
/// Preserves the standard Microsoft header comment block.
#[tauri::command]
pub async fn save_hosts_file(entries: Vec<HostsEntry>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        // Build the file content entirely in Rust — no PowerShell involved
        let mut lines = Vec::new();
        lines.push("# Copyright (c) 1993-2009 Microsoft Corp.".to_string());
        lines.push("#".to_string());
        lines.push("# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.".to_string());
        lines.push("#".to_string());
        lines.push("# This file contains the mappings of IP addresses to host names. Each".to_string());
        lines.push("# entry should be kept on an individual line. The IP address should".to_string());
        lines.push("# be placed in the first column followed by the corresponding host name.".to_string());
        lines.push("# The IP address and the host name should be separated by at least one".to_string());
        lines.push("# space.".to_string());
        lines.push("#".to_string());
        lines.push("# Additionally, comments (such as these) may be inserted on individual".to_string());
        lines.push("# lines or following the machine name denoted by a '#' symbol.".to_string());
        lines.push("#".to_string());
        lines.push("# For example:".to_string());
        lines.push("#".to_string());
        lines.push("#      102.54.94.97     rhino.acme.com          # source server".to_string());
        lines.push("#       38.25.63.10     x.acme.com              # x client host".to_string());
        lines.push(String::new());
        lines.push("# localhost name resolution is handled within DNS itself.".to_string());
        lines.push("#\t127.0.0.1       localhost".to_string());
        lines.push("#\t::1             localhost".to_string());
        lines.push(String::new());

        for entry in &entries {
            let comment_part = match &entry.comment {
                Some(c) if !c.is_empty() => format!(" # {}", c),
                _ => String::new(),
            };
            let line = if entry.enabled {
                format!("{}\t{}{}", entry.ip, entry.hostname, comment_part)
            } else {
                format!("# {}\t{}{}", entry.ip, entry.hostname, comment_part)
            };
            lines.push(line);
        }

        let content = lines.join("\n");
        let hosts_path = r"C:\Windows\System32\drivers\etc\hosts";
        std::fs::write(hosts_path, content.as_bytes())
            .map_err(|e| format!("Failed to save hosts file: {}", e))?;
        Ok("Hosts file saved successfully".to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Fetch a hosts-format blocklist from a URL and parse it into entries for preview.
#[tauri::command]
pub async fn import_hosts_blocklist(url: String) -> Result<Vec<HostsEntry>, String> {
    // C3: Validate URL before passing to PowerShell
    if !url.starts_with("https://") {
        return Err("Invalid URL: only HTTPS URLs are allowed.".to_string());
    }
    if url.contains('\'') || url.contains('`') || url.contains('$')
        || url.contains('\n') || url.contains('\r') || url.contains(';')
    {
        return Err("Invalid URL: contains disallowed characters.".to_string());
    }
    let sanitized_url = url.clone();
    tokio::task::spawn_blocking(move || {
        let script = format!(
            r#"
try {{
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $response = Invoke-WebRequest -Uri '{}' -UseBasicParsing -TimeoutSec 30 -ErrorAction Stop
    $lines = $response.Content -split "`n"
    $entries = @()
    $lineNum = 0
    foreach ($line in $lines) {{
        $lineNum++
        $trimmed = $line.Trim()
        if ($trimmed -eq '' -or $trimmed.StartsWith('#')) {{ continue }}
        $parts = $trimmed -split '\s+', 3
        if ($parts.Count -ge 2) {{
            $ip = $parts[0]
            $host = $parts[1]
            # Skip localhost entries and invalid lines
            if ($host -eq 'localhost' -or $host -eq 'localhost.localdomain' -or $host -eq 'local' -or $host -eq 'broadcasthost' -or $host -eq '' -or $ip -eq '#') {{ continue }}
            $comment = if ($parts.Count -ge 3) {{ $parts[2] -replace '^#\s*', '' }} else {{ $null }}
            $entries += [PSCustomObject]@{{
                ip = $ip
                hostname = $host
                comment = $comment
                enabled = $true
                line_number = $lineNum
            }}
        }}
    }}
    @($entries) | ConvertTo-Json -Depth 3 -Compress
}} catch {{
    throw "Failed to fetch blocklist: $_"
}}
"#,
            sanitized_url
        );

        let output = run_powershell(&script)
            .map_err(|e| format!("Failed to import blocklist: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "null" || trimmed == "[]" {
            return Ok(Vec::new());
        }

        let arr: Vec<serde_json::Value> = if trimmed.starts_with('{') {
            vec![serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?]
        } else {
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?
        };

        let mut entries = Vec::new();
        for (i, item) in arr.iter().enumerate() {
            entries.push(HostsEntry {
                ip: item["ip"].as_str().unwrap_or("0.0.0.0").to_string(),
                hostname: item["hostname"].as_str().unwrap_or("").to_string(),
                comment: item["comment"].as_str().map(String::from),
                enabled: true,
                line_number: i + 1,
            });
        }

        Ok(entries)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}
