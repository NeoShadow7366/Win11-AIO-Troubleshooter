use std::os::windows::process::CommandExt;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

use super::cli_tools::CliOutput;
use crate::utils::powershell::{run_powershell, run_powershell_json, system32_exe};

// ─── Public Structs ───

#[derive(Debug, Serialize, Clone, Deserialize)]
pub struct NetworkConnection {
    #[serde(alias = "LocalAddress", default)]
    pub local_address: String,
    #[serde(alias = "LocalPort", default)]
    pub local_port: u16,
    #[serde(alias = "RemoteAddress", default)]
    pub remote_address: String,
    #[serde(alias = "RemotePort", default)]
    pub remote_port: u16,
    #[serde(alias = "State", default)]
    pub state: String,
    #[serde(alias = "OwningProcess", default)]
    pub process_id: u32,
    #[serde(alias = "ProcessName", default)]
    pub process_name: Option<String>,
}

#[derive(Debug, Serialize, Clone, Deserialize)]
pub struct DnsRecord {
    #[serde(alias = "Name", default)]
    pub name: String,
    #[serde(alias = "Type", default)]
    pub record_type: Option<u32>,
    #[serde(alias = "Data", default)]
    pub data: Option<String>,
    #[serde(alias = "TTL", default)]
    pub ttl: Option<u32>,
}

#[derive(Debug, Serialize, Clone)]
pub struct DnsLookupResult {
    pub records: Vec<DnsRecord>,
    pub query: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct WifiInfo {
    pub connected: bool,
    pub ssid: Option<String>,
    pub signal_strength: Option<u32>,
    pub channel: Option<u32>,
    pub band: Option<String>,
    pub auth_type: Option<String>,
    pub bssid: Option<String>,
    pub radio_type: Option<String>,
    pub receive_rate_mbps: Option<f64>,
    pub transmit_rate_mbps: Option<f64>,
    pub raw_interface: String,
}

#[derive(Debug, Serialize, Clone, Deserialize)]
pub struct NetworkInterface {
    #[serde(alias = "Name", default)]
    pub name: String,
    #[serde(alias = "Description", default)]
    pub description: String,
    #[serde(alias = "Status", default)]
    pub status: String,
    #[serde(alias = "MacAddress", default)]
    pub mac_address: Option<String>,
    #[serde(alias = "LinkSpeed", default)]
    pub link_speed: Option<String>,
    #[serde(alias = "InterfaceType", default)]
    pub interface_type: Option<String>,
    #[serde(alias = "IPv4Address", default)]
    pub ipv4_address: Option<String>,
    #[serde(alias = "SubnetPrefix", default)]
    pub subnet_prefix: Option<u32>,
    #[serde(alias = "IPv6Address", default)]
    pub ipv6_address: Option<String>,
    #[serde(alias = "Gateway", default)]
    pub gateway: Option<String>,
    #[serde(alias = "DnsServers", default)]
    pub dns_servers: Option<String>,
    #[serde(alias = "DhcpEnabled", default)]
    pub dhcp_enabled: Option<bool>,
    #[serde(alias = "InterfaceIndex", default)]
    pub interface_index: Option<u32>,
}

/// Validate a target hostname or IP for `ping.exe` / `tracert.exe`.
/// Rejects empty strings, CLI switch injection (`-` or `/` prefix), whitespace, control characters,
/// and shell metacharacters.
fn validate_cli_host(host: &str) -> Result<(), String> {
    if host.is_empty() || host.len() > 255 {
        return Err("Invalid host: must be 1–255 characters.".to_string());
    }
    if host.starts_with('-') || host.starts_with('/') {
        return Err("Invalid host: must not start with '-' or '/'.".to_string());
    }
    if host.chars().any(|c| {
        c.is_whitespace()
            || c.is_control()
            || matches!(c, '&' | '|' | ';' | '`' | '"' | '\'' | '$' | '<' | '>')
    }) {
        return Err("Invalid host: contains disallowed characters.".to_string());
    }
    Ok(())
}

// ─── Commands ───

/// Get all network interfaces/adapters with full configuration.
#[tauri::command]
pub async fn get_network_interfaces() -> Result<Vec<NetworkInterface>, String> {
    tokio::task::spawn_blocking(|| {
        let interfaces: Vec<NetworkInterface> = run_powershell_json(
            r#"@(Get-NetAdapter -ErrorAction SilentlyContinue | ForEach-Object {
                $a = $_
                $ip4 = Get-NetIPAddress -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
                        Where-Object { $_.IPAddress -ne '127.0.0.1' } | Select-Object -First 1
                $ip6 = Get-NetIPAddress -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv6 -ErrorAction SilentlyContinue |
                        Where-Object { $_.PrefixOrigin -ne 'WellKnown' -and $_.SuffixOrigin -ne 'WellKnown' } | Select-Object -First 1
                $gw  = Get-NetRoute -InterfaceIndex $a.InterfaceIndex -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Select-Object -First 1
                $dns = Get-DnsClientServerAddress -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
                $iface = Get-NetIPInterface -InterfaceIndex $a.InterfaceIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue
                [PSCustomObject]@{
                    Name          = $a.Name
                    Description   = $a.InterfaceDescription
                    Status        = [string]$a.Status
                    MacAddress    = $a.MacAddress
                    LinkSpeed     = $a.LinkSpeed
                    InterfaceType = $a.MediaType
                    IPv4Address   = $ip4.IPAddress
                    SubnetPrefix  = $ip4.PrefixLength
                    IPv6Address   = $ip6.IPAddress
                    Gateway       = $gw.NextHop
                    DnsServers    = ($dns.ServerAddresses -join ', ')
                    DhcpEnabled   = if($iface) { $iface.Dhcp -eq 'Enabled' } else { $null }
                    InterfaceIndex = $a.InterfaceIndex
                }
            } | Sort-Object @{E={if($_.Status -eq 'Up'){0}else{1}}}, Name) | ConvertTo-Json -Depth 3"#,
        )
        .unwrap_or_default();

        Ok(interfaces)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Enable a network adapter by interface index.
#[tauri::command]
pub async fn enable_adapter(interface_index: u32) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let script = format!(
            "Enable-NetAdapter -InterfaceIndex {} -Confirm:$false -ErrorAction Stop; 'OK'",
            interface_index
        );
        run_powershell(&script).map_err(|e| format!("Failed to enable adapter: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Disable a network adapter by interface index.
#[tauri::command]
pub async fn disable_adapter(interface_index: u32) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let script = format!(
            "Disable-NetAdapter -InterfaceIndex {} -Confirm:$false -ErrorAction Stop; 'OK'",
            interface_index
        );
        run_powershell(&script).map_err(|e| format!("Failed to disable adapter: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Restart a specific network adapter by interface index.
#[tauri::command]
pub async fn restart_adapter(interface_index: u32) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let script = format!(
            "Restart-NetAdapter -InterfaceIndex {} -Confirm:$false -ErrorAction Stop; 'OK'",
            interface_index
        );
        run_powershell(&script).map_err(|e| format!("Failed to restart adapter: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Renew DHCP lease for a specific adapter by name using `System32\ipconfig.exe` directly.
#[tauri::command]
pub async fn renew_adapter_dhcp(adapter_name: String) -> Result<String, String> {
    let trimmed = adapter_name.trim().to_string();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.starts_with('-')
        || trimmed.chars().any(|c| c.is_control())
    {
        return Err("Invalid network adapter name.".to_string());
    }

    tokio::task::spawn_blocking(move || {
        let ipconfig = system32_exe("ipconfig.exe");

        // Release current DHCP lease (may return non-zero if adapter has no active lease yet)
        let _ = std::process::Command::new(&ipconfig)
            .args(["/release", &trimmed])
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .output()
            .map_err(|e| format!("Failed to execute ipconfig /release: {}", e))?;

        let renew_out = std::process::Command::new(&ipconfig)
            .args(["/renew", &trimmed])
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .output()
            .map_err(|e| format!("Failed to execute ipconfig /renew: {}", e))?;

        if !renew_out.status.success() {
            let stderr = String::from_utf8_lossy(&renew_out.stderr);
            let stdout = String::from_utf8_lossy(&renew_out.stdout);
            let detail = if !stderr.trim().is_empty() {
                stderr.trim()
            } else {
                stdout.trim()
            };
            return Err(format!("Failed to renew DHCP: {}", detail));
        }

        Ok("OK".to_string())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get traffic statistics for a specific adapter.
#[derive(Debug, Serialize, Clone, Deserialize)]
pub struct AdapterStatistics {
    #[serde(alias = "BytesSent", default)]
    pub bytes_sent: u64,
    #[serde(alias = "BytesReceived", default)]
    pub bytes_received: u64,
    #[serde(alias = "UnicastPacketsSent", default)]
    pub unicast_packets_sent: u64,
    #[serde(alias = "UnicastPacketsReceived", default)]
    pub unicast_packets_received: u64,
    #[serde(alias = "OutboundDiscardedPackets", default)]
    pub outbound_discarded: u64,
    #[serde(alias = "InboundDiscardedPackets", default)]
    pub inbound_discarded: u64,
    #[serde(alias = "OutboundPacketErrors", default)]
    pub outbound_errors: u64,
    #[serde(alias = "InboundPacketErrors", default)]
    pub inbound_errors: u64,
}

#[tauri::command]
pub async fn get_adapter_statistics(interface_index: u32) -> Result<AdapterStatistics, String> {
    tokio::task::spawn_blocking(move || {
        let script = format!(
            r#"Get-NetAdapterStatistics -InterfaceIndex {} -ErrorAction Stop |
               Select-Object SentBytes, ReceivedBytes,
                   SentUnicastPackets, ReceivedUnicastPackets,
                   OutboundDiscardedPackets, InboundDiscardedPackets,
                   OutboundPacketErrors, InboundPacketErrors |
               ForEach-Object {{
                   [PSCustomObject]@{{
                       BytesSent = $_.SentBytes
                       BytesReceived = $_.ReceivedBytes
                       UnicastPacketsSent = $_.SentUnicastPackets
                       UnicastPacketsReceived = $_.ReceivedUnicastPackets
                       OutboundDiscardedPackets = $_.OutboundDiscardedPackets
                       InboundDiscardedPackets = $_.InboundDiscardedPackets
                       OutboundPacketErrors = $_.OutboundPacketErrors
                       InboundPacketErrors = $_.InboundPacketErrors
                   }}
               }} | ConvertTo-Json -Depth 2"#,
            interface_index
        );
        let stats: AdapterStatistics = run_powershell_json(&script).unwrap_or(AdapterStatistics {
            bytes_sent: 0,
            bytes_received: 0,
            unicast_packets_sent: 0,
            unicast_packets_received: 0,
            outbound_discarded: 0,
            inbound_discarded: 0,
            outbound_errors: 0,
            inbound_errors: 0,
        });
        Ok(stats)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get active TCP connections with process names.
#[tauri::command]
pub async fn get_active_connections() -> Result<Vec<NetworkConnection>, String> {
    tokio::task::spawn_blocking(|| {
        let connections: Vec<NetworkConnection> = run_powershell_json(
            r#"
            $procMap = @{}
            Get-Process -ErrorAction SilentlyContinue | ForEach-Object { $procMap[[int]$_.Id] = $_.ProcessName }
            @(Get-NetTCPConnection -ErrorAction SilentlyContinue |
                Where-Object { $_.State -ne 'Bound' } |
                Select-Object LocalAddress, LocalPort, RemoteAddress, RemotePort, State, OwningProcess,
                    @{N='ProcessName';E={ $procMap[[int]$_.OwningProcess] }} |
                Sort-Object State, ProcessName) | ConvertTo-Json -Depth 3
            "#,
        )
        .unwrap_or_default();

        Ok(connections)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Ping a host with streaming output.
#[tauri::command]
pub async fn ping_host(
    host: String,
    count: u32,
    on_output: tauri::ipc::Channel<CliOutput>,
) -> Result<(), String> {
    validate_cli_host(&host)?;

    let count = count.clamp(1, 100);

    let mut child = Command::new(system32_exe("ping.exe"))
        .args(["-n", &count.to_string(), &host])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|e| format!("Failed to start ping: {}", e))?;

    let stdout = child.stdout.take().ok_or("Failed to capture stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to capture stderr")?;

    let on_out = on_output.clone();
    let on_err = on_output.clone();

    let stdout_handle = tokio::spawn(async move {
        let reader = BufReader::new(stdout);
        let mut lines = reader.lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = on_out.send(CliOutput::Stdout { line });
        }
    });

    let stderr_handle = tokio::spawn(async move {
        let reader = BufReader::new(stderr);
        let mut lines = reader.lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = on_err.send(CliOutput::Stderr { line });
        }
    });

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Wait error: {}", e))?;
    let _ = stdout_handle.await;
    let _ = stderr_handle.await;

    on_output
        .send(CliOutput::Complete {
            exit_code: status.code().unwrap_or(-1),
        })
        .map_err(|e| format!("Channel error: {}", e))?;

    Ok(())
}

/// Traceroute a host with streaming output.
#[tauri::command]
pub async fn traceroute_host(
    host: String,
    max_hops: Option<u32>,
    on_output: tauri::ipc::Channel<CliOutput>,
) -> Result<(), String> {
    validate_cli_host(&host)?;
    let hops = max_hops.unwrap_or(30).clamp(1, 64);

    let mut child = Command::new(system32_exe("tracert.exe"))
        .args(["-d", "-h", &hops.to_string(), "-w", "3000", &host])
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(0x08000000)
        .spawn()
        .map_err(|e| format!("Failed to start tracert: {}", e))?;

    let stdout = child.stdout.take().ok_or("Failed to capture stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to capture stderr")?;

    let on_out = on_output.clone();
    let on_err = on_output.clone();

    let stdout_handle = tokio::spawn(async move {
        let reader = BufReader::new(stdout);
        let mut lines = reader.lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = on_out.send(CliOutput::Stdout { line });
        }
    });

    let stderr_handle = tokio::spawn(async move {
        let reader = BufReader::new(stderr);
        let mut lines = reader.lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = on_err.send(CliOutput::Stderr { line });
        }
    });

    let status = child
        .wait()
        .await
        .map_err(|e| format!("Wait error: {}", e))?;
    let _ = stdout_handle.await;
    let _ = stderr_handle.await;

    on_output
        .send(CliOutput::Complete {
            exit_code: status.code().unwrap_or(-1),
        })
        .map_err(|e| format!("Channel error: {}", e))?;

    Ok(())
}

/// DNS lookup for a domain.
#[tauri::command]
pub async fn dns_lookup(domain: String) -> Result<DnsLookupResult, String> {
    // Allowlist validation — only alphanumeric, dots, hyphens, and underscores
    if domain.is_empty()
        || !domain
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_')
    {
        return Err(
            "Invalid domain name: only alphanumeric, dots, hyphens, and underscores are allowed."
                .to_string(),
        );
    }

    let query = domain.clone();

    tokio::task::spawn_blocking(move || {
        let script = format!(
            r#"@(Resolve-DnsName -Name '{}' -ErrorAction Stop |
                Select-Object Name,
                    @{{N='Type';E={{$_.QueryType}}}},
                    @{{N='Data';E={{if($_.IPAddress){{$_.IPAddress}}elseif($_.NameHost){{$_.NameHost}}else{{$_.Strings -join ', '}}}}}},
                    TTL) | ConvertTo-Json -Depth 3"#,
            domain
        );

        let records: Vec<DnsRecord> = run_powershell_json(&script).unwrap_or_default();

        Ok(DnsLookupResult { records, query })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get WiFi interface information.
#[tauri::command]
pub async fn get_wifi_info() -> Result<WifiInfo, String> {
    tokio::task::spawn_blocking(|| {
        let raw = run_powershell(r#"netsh wlan show interfaces 2>$null"#).unwrap_or_default();

        if raw.is_empty() || raw.contains("is not running") {
            return Ok(WifiInfo {
                connected: false,
                ssid: None,
                signal_strength: None,
                channel: None,
                band: None,
                auth_type: None,
                bssid: None,
                radio_type: None,
                receive_rate_mbps: None,
                transmit_rate_mbps: None,
                raw_interface: raw,
            });
        }

        let connected =
            raw.contains("State") && raw.contains("connected") && !raw.contains("disconnected");

        let ssid = extract_field(&raw, "SSID");
        let signal = extract_field(&raw, "Signal")
            .and_then(|s| s.trim_end_matches('%').parse::<u32>().ok());
        let channel = extract_field(&raw, "Channel").and_then(|s| s.parse::<u32>().ok());
        let band = extract_field(&raw, "Band");
        let auth = extract_field(&raw, "Authentication");
        let bssid = extract_field(&raw, "BSSID");
        let radio = extract_field(&raw, "Radio type");
        let rx = extract_field(&raw, "Receive rate").and_then(|s| s.parse::<f64>().ok());
        let tx = extract_field(&raw, "Transmit rate").and_then(|s| s.parse::<f64>().ok());

        Ok(WifiInfo {
            connected,
            ssid,
            signal_strength: signal,
            channel,
            band,
            auth_type: auth,
            bssid,
            radio_type: radio,
            receive_rate_mbps: rx,
            transmit_rate_mbps: tx,
            raw_interface: raw,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

// ─── Helpers ───

/// Extract a key-value field from netsh output (format: "    Key : Value")
fn extract_field(output: &str, key: &str) -> Option<String> {
    for line in output.lines() {
        let trimmed = line.trim();
        // Match "Key : Value" or "Key                 : Value"
        if let Some(rest) = trimmed.strip_prefix(key) {
            let rest = rest.trim();
            if let Some(value) = rest.strip_prefix(':') {
                let val = value.trim().to_string();
                if !val.is_empty() {
                    return Some(val);
                }
            }
        }
    }
    None
}

// ─── Bandwidth Monitor ───

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ProcessBandwidth {
    pub pid: u32,
    pub name: String,
    pub bytes_sent: u64,
    pub bytes_received: u64,
    pub connections: u32,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct AdapterThroughput {
    pub adapter_name: String,
    pub received_bytes: u64,
    pub sent_bytes: u64,
}

/// Get per-process network connection counts (per-socket byte counters require ETW; never report RAM WorkingSet64 as bytes_sent).
#[tauri::command]
pub async fn get_process_bandwidth() -> Result<Vec<ProcessBandwidth>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
$conns = Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue |
    Group-Object OwningProcess |
    Sort-Object Count -Descending |
    Select-Object -First 25

$results = @()
foreach ($grp in $conns) {
    $proc = Get-Process -Id $grp.Name -ErrorAction SilentlyContinue
    if ($proc) {
        $results += [PSCustomObject]@{
            pid = [int]$grp.Name
            name = $proc.ProcessName
            bytes_sent = 0
            bytes_received = 0
            connections = $grp.Count
        }
    }
}
if ($results.Count -gt 0) { $results | ConvertTo-Json -Depth 3 } else { '[]' }
"#;
        let raw = run_powershell(script)?;
        let trimmed = raw.trim();
        if trimmed == "[]" || trimmed.is_empty() {
            return Ok(vec![]);
        }
        serde_json::from_str::<Vec<ProcessBandwidth>>(trimmed)
            .or_else(|_| serde_json::from_str::<ProcessBandwidth>(trimmed).map(|v| vec![v]))
            .map_err(|e| format!("Failed to parse process bandwidth: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get adapter-level byte counters (use delta between polls for rate).
#[tauri::command]
pub async fn get_adapter_throughput() -> Result<Vec<AdapterThroughput>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
$stats = Get-NetAdapterStatistics -ErrorAction SilentlyContinue |
    Where-Object { $_.ReceivedBytes -gt 0 -or $_.SentBytes -gt 0 } |
    ForEach-Object {
        [PSCustomObject]@{
            adapter_name = $_.Name
            received_bytes = $_.ReceivedBytes
            sent_bytes = $_.SentBytes
        }
    }
if ($stats) { $stats | ConvertTo-Json -Depth 3 } else { '[]' }
"#;
        let raw = run_powershell(script)?;
        let trimmed = raw.trim();
        if trimmed == "[]" || trimmed.is_empty() {
            return Ok(vec![]);
        }
        serde_json::from_str::<Vec<AdapterThroughput>>(trimmed)
            .or_else(|_| serde_json::from_str::<AdapterThroughput>(trimmed).map(|v| vec![v]))
            .map_err(|e| format!("Failed to parse adapter throughput: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_cli_host_blocks_switches_and_whitespace() {
        assert!(validate_cli_host("8.8.8.8").is_ok());
        assert!(validate_cli_host("2001:4860:4860::8888").is_ok());
        assert!(validate_cli_host("cloudflare.com").is_ok());

        assert!(validate_cli_host("").is_err());
        assert!(validate_cli_host("-t").is_err());
        assert!(validate_cli_host("/t").is_err());
        assert!(validate_cli_host("8.8.8.8 -t").is_err());
        assert!(validate_cli_host("8.8.8.8\nwhoami").is_err());
        assert!(validate_cli_host("8.8.8.8;whoami").is_err());
    }
}
