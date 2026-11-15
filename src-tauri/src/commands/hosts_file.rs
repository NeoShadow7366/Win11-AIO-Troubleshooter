use std::net::IpAddr;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::utils::powershell::{run_powershell_env_with_timeout, system32_exe};

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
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

/// Validate a single `HostsEntry` before writing to the system hosts file:
/// - `ip` must parse as a valid IPv4 or IPv6 `std::net::IpAddr`
/// - `hostname` must be non-empty (<= 253 chars) and contain no whitespace, control chars, `\r`, `\n`, or `#`
/// - `comment` has `\r` and `\n` stripped so comments can never inject additional hosts lines
fn sanitize_and_validate_entry(entry: &HostsEntry) -> Result<(IpAddr, String, Option<String>), String> {
    let ip_addr = entry
        .ip
        .trim()
        .parse::<IpAddr>()
        .map_err(|_| format!("Invalid IP address '{}'", entry.ip))?;

    let hostname = entry.hostname.trim();
    if hostname.is_empty()
        || hostname.len() > 253
        || hostname
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '#')
    {
        return Err(format!("Invalid hostname '{}'", entry.hostname));
    }

    let clean_comment = entry.comment.as_ref().and_then(|c| {
        let stripped: String = c.chars().filter(|&ch| ch != '\r' && ch != '\n').collect();
        let trimmed = stripped.trim();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed.to_string())
        }
    });

    Ok((ip_addr, hostname.to_string(), clean_comment))
}

/// Parse hosts file text natively in Rust into structured `HostsFileData`.
fn parse_hosts_content(content: &str) -> HostsFileData {
    let raw_header = content.lines().take(20).collect::<Vec<_>>().join("\n");
    let mut entries = Vec::new();

    for (idx, line) in content.lines().enumerate() {
        let line_number = idx + 1;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }

        // Preserve behavior of skipping prose comment lines (`# Copyright ...`) while
        // recognizing disabled IP mappings (`# 0.0.0.0 example.com` or `#\t127.0.0.1 localhost`).
        let (enabled, body) = if trimmed.starts_with('#') {
            (false, trimmed.trim_start_matches('#').trim())
        } else {
            (true, trimmed)
        };

        if body.is_empty() {
            continue;
        }

        let (mapping_part, inline_comment) = match body.split_once('#') {
            Some((before, after)) => {
                let c = after.trim();
                (
                    before.trim(),
                    if c.is_empty() {
                        None
                    } else {
                        Some(c.to_string())
                    },
                )
            }
            None => (body, None),
        };

        let mut tokens = mapping_part.split_whitespace();
        let Some(ip_token) = tokens.next() else {
            continue;
        };
        let Some(host_token) = tokens.next() else {
            continue;
        };

        if ip_token.parse::<IpAddr>().is_err() {
            continue;
        }

        if host_token.is_empty() || host_token.contains('#') {
            continue;
        }

        entries.push(HostsEntry {
            ip: ip_token.to_string(),
            hostname: host_token.to_string(),
            comment: inline_comment,
            enabled,
            line_number,
        });
    }

    HostsFileData {
        entries,
        raw_header,
    }
}

/// Format validated `HostsEntry` records into a complete hosts file string.
fn render_hosts_file(entries: &[HostsEntry]) -> Result<String, String> {
    let mut lines = vec![
        "# Copyright (c) 1993-2009 Microsoft Corp.".to_string(),
        "#".to_string(),
        "# This is a sample HOSTS file used by Microsoft TCP/IP for Windows.".to_string(),
        "#".to_string(),
        "# This file contains the mappings of IP addresses to host names. Each".to_string(),
        "# entry should be kept on an individual line. The IP address should".to_string(),
        "# be placed in the first column followed by the corresponding host name.".to_string(),
        "# The IP address and the host name should be separated by at least one".to_string(),
        "# space.".to_string(),
        "#".to_string(),
        "# Additionally, comments (such as these) may be inserted on individual".to_string(),
        "# lines or following the machine name denoted by a '#' symbol.".to_string(),
        "#".to_string(),
        "# localhost name resolution is handled within DNS itself.".to_string(),
        String::new(),
    ];

    for entry in entries {
        let (ip_addr, hostname, clean_comment) = sanitize_and_validate_entry(entry)?;
        let comment_part = match clean_comment {
            Some(c) => format!(" # {}", c),
            None => String::new(),
        };
        let line = if entry.enabled {
            format!("{}\t{}{}", ip_addr, hostname, comment_part)
        } else {
            format!("# {}\t{}{}", ip_addr, hostname, comment_part)
        };
        lines.push(line);
    }

    Ok(lines.join("\n"))
}

/// Read and parse the Windows hosts file natively in Rust into structured entries.
#[tauri::command]
pub async fn get_hosts_entries() -> Result<HostsFileData, String> {
    tokio::task::spawn_blocking(|| {
        let hosts_path = system32_exe(r"drivers\etc\hosts");
        let content = std::fs::read_to_string(&hosts_path)
            .map_err(|e| format!("Failed to read hosts file: {}", e))?;
        Ok(parse_hosts_content(&content))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Save the hosts file with the provided entries. Requires admin.
/// Preserves the standard Microsoft header comment block.
#[tauri::command]
pub async fn save_hosts_file(entries: Vec<HostsEntry>) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let content = render_hosts_file(&entries)?;
        let hosts_path = system32_exe(r"drivers\etc\hosts");
        std::fs::write(&hosts_path, content.as_bytes())
            .map_err(|e| format!("Failed to save hosts file: {}", e))?;
        Ok("Hosts file saved successfully".to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Fetch a hosts-format blocklist from a URL and parse it into entries for preview.
#[tauri::command]
pub async fn import_hosts_blocklist(url: String) -> Result<Vec<HostsEntry>, String> {
    if !url.starts_with("https://") {
        return Err("Invalid URL: only HTTPS URLs are allowed.".to_string());
    }
    if url
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || matches!(c, '\'' | '"' | '`' | '$' | ';'))
    {
        return Err("Invalid URL: contains disallowed characters.".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let script = r#"
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $response = Invoke-WebRequest -Uri $env:AIO_BLOCKLIST_URL -UseBasicParsing -TimeoutSec 30 -ErrorAction Stop
    $lines = $response.Content -split "`n"
    $entries = [System.Collections.Generic.List[object]]::new()
    $lineNum = 0
    foreach ($line in $lines) {
        $lineNum++
        $trimmed = $line.Trim()
        if ($trimmed -eq '' -or $trimmed.StartsWith('#')) { continue }
        $parts = $trimmed -split '\s+', 3
        if ($parts.Count -ge 2) {
            $ip = $parts[0]
            $hostName = $parts[1]
            # Skip localhost entries and invalid lines
            if ($hostName -eq 'localhost' -or $hostName -eq 'localhost.localdomain' -or $hostName -eq 'local' -or $hostName -eq 'broadcasthost' -or $hostName -eq '' -or $ip -eq '#') { continue }
            $comment = if ($parts.Count -ge 3) { $parts[2] -replace '^#\s*', '' } else { $null }
            $entries.Add([PSCustomObject]@{
                ip = $ip
                hostname = $hostName
                comment = $comment
                enabled = $true
                line_number = $lineNum
            })
        }
    }
    ConvertTo-Json -InputObject @($entries) -Depth 3 -Compress
} catch {
    throw "Failed to fetch blocklist: $_"
}
"#;

        let output = run_powershell_env_with_timeout(
            script,
            &[("AIO_BLOCKLIST_URL", &url)],
            Duration::from_secs(60),
        )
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
        for item in &arr {
            let candidate = HostsEntry {
                ip: item["ip"].as_str().unwrap_or("0.0.0.0").to_string(),
                hostname: item["hostname"].as_str().unwrap_or("").to_string(),
                comment: item["comment"].as_str().map(String::from),
                enabled: true,
                line_number: entries.len() + 1,
            };
            if let Ok((ip_addr, hostname, clean_comment)) = sanitize_and_validate_entry(&candidate)
            {
                entries.push(HostsEntry {
                    ip: ip_addr.to_string(),
                    hostname,
                    comment: clean_comment,
                    enabled: true,
                    line_number: entries.len() + 1,
                });
            }
        }

        Ok(entries)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_hosts_content_native() {
        let sample = "\
# Copyright (c) 1993-2009 Microsoft Corp.
# Sample comment line

127.0.0.1\tdev.local # local dev server
# 0.0.0.0 ads.example.com # disabled block
::1 ipv6.local
";
        let parsed = parse_hosts_content(sample);
        assert_eq!(parsed.entries.len(), 3);
        assert_eq!(
            parsed.entries[0],
            HostsEntry {
                ip: "127.0.0.1".to_string(),
                hostname: "dev.local".to_string(),
                comment: Some("local dev server".to_string()),
                enabled: true,
                line_number: 4,
            }
        );
        assert_eq!(
            parsed.entries[1],
            HostsEntry {
                ip: "0.0.0.0".to_string(),
                hostname: "ads.example.com".to_string(),
                comment: Some("disabled block".to_string()),
                enabled: false,
                line_number: 5,
            }
        );
        assert_eq!(parsed.entries[2].ip, "::1");
        assert_eq!(parsed.entries[2].hostname, "ipv6.local");
        assert!(parsed.entries[2].enabled);
    }

    #[test]
    fn test_hosts_entry_validation_and_newline_stripping() {
        let bad_ip = HostsEntry {
            ip: "not-an-ip".to_string(),
            hostname: "example.com".to_string(),
            comment: None,
            enabled: true,
            line_number: 1,
        };
        assert!(render_hosts_file(&[bad_ip]).is_err());

        let bad_host_space = HostsEntry {
            ip: "127.0.0.1".to_string(),
            hostname: "evil.com\n1.2.3.4 bank.com".to_string(),
            comment: None,
            enabled: true,
            line_number: 1,
        };
        assert!(render_hosts_file(&[bad_host_space]).is_err());

        let bad_host_hash = HostsEntry {
            ip: "127.0.0.1".to_string(),
            hostname: "evil#comment".to_string(),
            comment: None,
            enabled: true,
            line_number: 1,
        };
        assert!(render_hosts_file(&[bad_host_hash]).is_err());

        let comment_injection = HostsEntry {
            ip: "0.0.0.0".to_string(),
            hostname: "tracker.example.com".to_string(),
            comment: Some("safe comment\r\n1.2.3.4 injected.example.com".to_string()),
            enabled: true,
            line_number: 1,
        };
        let rendered = render_hosts_file(&[comment_injection]).expect("should strip CRLF from comment");
        assert!(!rendered.contains("\n1.2.3.4 injected.example.com"));
        assert!(rendered.contains("0.0.0.0\ttracker.example.com # safe comment1.2.3.4 injected.example.com"));
    }
}
