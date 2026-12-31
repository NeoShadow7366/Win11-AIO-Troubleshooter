use serde::{Deserialize, Serialize};
use std::time::Duration;
use winreg::enums::{HKEY_LOCAL_MACHINE, KEY_READ};
use winreg::RegKey;
use crate::utils::powershell::{run_powershell, run_powershell_with_timeout};
use crate::utils::cache::TtlCache;
use std::sync::OnceLock;

// ─── Cache (5-minute TTL — security status doesn't change that fast) ───

static SECURITY_CACHE: OnceLock<TtlCache<SecurityDashboardData>> = OnceLock::new();

fn get_cache() -> &'static TtlCache<SecurityDashboardData> {
    SECURITY_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(300)))
}

// ─── Public Structs ───

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DefenderStatus {
    pub enabled: bool,
    pub real_time_protection: bool,
    pub last_scan_time: String,
    pub signature_age_days: i64,
    pub threats_found: u64,
    pub quick_scan_age_days: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FirewallProfile {
    pub name: String,
    pub enabled: bool,
    pub default_inbound_action: String,
    pub default_outbound_action: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BitLockerVolume {
    pub drive_letter: String,
    pub protection_status: String,
    pub encryption_percentage: f64,
    pub encryption_method: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct UacInfo {
    pub level: u32,
    pub description: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct OpenPort {
    pub port: u16,
    pub protocol: String,
    pub process_name: String,
    pub process_id: u32,
    pub state: String,
    pub suspicious: bool,
    pub reason: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SecurityUpdate {
    pub title: String,
    pub kb_article: String,
    pub severity: String,
    pub published: String,
}

#[derive(Debug, Serialize, Clone, Deserialize)]
pub struct SecurityDashboardData {
    pub defender: Option<DefenderStatus>,
    pub firewall_profiles: Vec<FirewallProfile>,
    pub bitlocker_volumes: Vec<BitLockerVolume>,
    pub uac: Option<UacInfo>,
    pub open_ports: Vec<OpenPort>,
    pub security_updates: Vec<SecurityUpdate>,
    pub overall_score: u32,
    pub overall_status: String,
    pub issues: Vec<String>,
    pub last_checked: String,
}

// ─── Known suspicious ports ───

fn is_suspicious_port(port: u16) -> Option<&'static str> {
    match port {
        4444 | 4445 => Some("Common reverse shell port (Metasploit)"),
        31337 | 31338 => Some("Classic backdoor port (Back Orifice)"),
        12345 | 12346 => Some("Classic trojan port (NetBus)"),
        1243 | 6711 | 6712 | 6776 => Some("Classic trojan port (SubSeven)"),
        2745 | 3127 | 6129 => Some("Classic malware port (Bagle/MyDoom)"),
        5900..=5910 if port != 5900 => Some("Non-standard VNC port"),
        3389 if port == 3389 => None, // RDP is fine, just note it
        22 => None, // SSH is fine
        _ => None,
    }
}

fn rdp_note(port: u16) -> Option<&'static str> {
    if port == 3389 {
        Some("RDP enabled — ensure firewall restricts access")
    } else {
        None
    }
}

// ─── Data Gathering ───

fn get_defender() -> Option<DefenderStatus> {
    let script = r#"
        try {
            $mpStatus = Get-MpComputerStatus -ErrorAction Stop
            $sigAge = if ($mpStatus.AntivirusSignatureLastUpdated) {
                [int]((Get-Date) - $mpStatus.AntivirusSignatureLastUpdated).TotalDays
            } else { -1 }
            $scanAge = if ($mpStatus.LastQuickScanEndTime) {
                [int]((Get-Date) - $mpStatus.LastQuickScanEndTime).TotalDays
            } else { -1 }
            [PSCustomObject]@{
                Enabled           = [bool]$mpStatus.AntivirusEnabled
                RealTimeProtection = [bool]$mpStatus.RealTimeProtectionEnabled
                LastScanTime      = if ($mpStatus.LastQuickScanEndTime) { $mpStatus.LastQuickScanEndTime.ToString('o') } else { '' }
                SignatureAgeDays   = $sigAge
                ThreatsFound       = [uint64]$mpStatus.ThreatCount
                QuickScanAgeDays   = $scanAge
            } | ConvertTo-Json -Compress
        } catch { '{}' }
    "#;

    let raw = run_powershell(script).ok()?;
    if raw.trim() == "{}" || raw.is_empty() {
        return None;
    }

    #[derive(Deserialize)]
    struct Raw {
        #[serde(alias = "Enabled", default)]
        enabled: bool,
        #[serde(alias = "RealTimeProtection", default)]
        real_time_protection: bool,
        #[serde(alias = "LastScanTime", default)]
        last_scan_time: String,
        #[serde(alias = "SignatureAgeDays", default)]
        signature_age_days: i64,
        #[serde(alias = "ThreatsFound", default)]
        threats_found: u64,
        #[serde(alias = "QuickScanAgeDays", default)]
        quick_scan_age_days: i64,
    }

    let r: Raw = serde_json::from_str(raw.trim()).ok()?;
    Some(DefenderStatus {
        enabled: r.enabled,
        real_time_protection: r.real_time_protection,
        last_scan_time: r.last_scan_time,
        signature_age_days: r.signature_age_days,
        threats_found: r.threats_found,
        quick_scan_age_days: r.quick_scan_age_days,
    })
}

fn get_firewall_profiles() -> Vec<FirewallProfile> {
    let script = r#"
        Get-NetFirewallProfile | ForEach-Object {
            [PSCustomObject]@{
                Name = $_.Name
                Enabled = [bool]$_.Enabled
                DefaultInboundAction = $_.DefaultInboundAction.ToString()
                DefaultOutboundAction = $_.DefaultOutboundAction.ToString()
            }
        } | ConvertTo-Json -Compress
    "#;

    let raw = run_powershell(script).unwrap_or_default();
    if raw.is_empty() { return vec![]; }

    #[derive(Deserialize)]
    struct Raw {
        #[serde(alias = "Name", default)]
        name: String,
        #[serde(alias = "Enabled", default)]
        enabled: bool,
        #[serde(alias = "DefaultInboundAction", default)]
        default_inbound_action: String,
        #[serde(alias = "DefaultOutboundAction", default)]
        default_outbound_action: String,
    }

    let items: Vec<Raw> = serde_json::from_str::<Vec<Raw>>(&raw)
        .or_else(|_| serde_json::from_str::<Raw>(&raw).map(|r| vec![r]))
        .unwrap_or_default();

    items.into_iter().map(|r| FirewallProfile {
        name: r.name,
        enabled: r.enabled,
        default_inbound_action: r.default_inbound_action,
        default_outbound_action: r.default_outbound_action,
    }).collect()
}

fn get_bitlocker() -> Vec<BitLockerVolume> {
    let script = r#"
        try {
            Get-BitLockerVolume -ErrorAction Stop | ForEach-Object {
                [PSCustomObject]@{
                    DriveLetter = $_.MountPoint
                    ProtectionStatus = $_.ProtectionStatus.ToString()
                    EncryptionPercentage = [double]$_.EncryptionPercentage
                    EncryptionMethod = if ($_.EncryptionMethod) { $_.EncryptionMethod.ToString() } else { "None" }
                }
            } | ConvertTo-Json -Compress
        } catch { '[]' }
    "#;

    let raw = run_powershell(script).unwrap_or_default();
    if raw.trim() == "[]" || raw.is_empty() { return vec![]; }

    #[derive(Deserialize)]
    struct Raw {
        #[serde(alias = "DriveLetter", default)]
        drive_letter: String,
        #[serde(alias = "ProtectionStatus", default)]
        protection_status: String,
        #[serde(alias = "EncryptionPercentage", default)]
        encryption_percentage: f64,
        #[serde(alias = "EncryptionMethod", default)]
        encryption_method: String,
    }

    let items: Vec<Raw> = serde_json::from_str::<Vec<Raw>>(&raw)
        .or_else(|_| serde_json::from_str::<Raw>(&raw).map(|r| vec![r]))
        .unwrap_or_default();

    items.into_iter().map(|r| BitLockerVolume {
        drive_letter: r.drive_letter,
        protection_status: r.protection_status,
        encryption_percentage: r.encryption_percentage,
        encryption_method: r.encryption_method,
    }).collect()
}

fn get_uac() -> Option<UacInfo> {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let key = hklm
        .open_subkey_with_flags(
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System",
            KEY_READ,
        )
        .ok()?;

    let enable_lua: u32 = key.get_value("EnableLUA").unwrap_or(1);
    let level: u32 = if enable_lua == 0 {
        0
    } else {
        key.get_value("ConsentPromptBehaviorAdmin").unwrap_or(2)
    };

    let description = match level {
        0 => "Disabled — never notify (dangerous)",
        1 => "Always notify (most secure)",
        2 => "Default — notify for app changes only",
        5 => "Notify for app changes (no dim)",
        _ => "Custom UAC configuration",
    }
    .to_string();

    Some(UacInfo { level, description })
}

fn get_open_ports() -> Vec<OpenPort> {
    let script = r#"
        $conns = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
            Where-Object { $_.LocalAddress -ne '::1' -and $_.LocalAddress -ne '127.0.0.1' } |
            Select-Object LocalPort, LocalAddress, State, OwningProcess

        $results = @()
        foreach ($c in $conns) {
            $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue
            $results += [PSCustomObject]@{
                Port = [int]$c.LocalPort
                Protocol = 'TCP'
                ProcessName = if ($proc) { $proc.ProcessName } else { 'Unknown' }
                ProcessId = [int]$c.OwningProcess
                State = $c.State.ToString()
            }
        }
        $results | Sort-Object Port | ConvertTo-Json -Compress
    "#;

    let raw = run_powershell(script).unwrap_or_default();
    if raw.is_empty() { return vec![]; }

    #[derive(Deserialize)]
    struct Raw {
        #[serde(alias = "Port", default)]
        port: u16,
        #[serde(alias = "Protocol", default)]
        protocol: String,
        #[serde(alias = "ProcessName", default)]
        process_name: String,
        #[serde(alias = "ProcessId", default)]
        process_id: u32,
        #[serde(alias = "State", default)]
        state: String,
    }

    let items: Vec<Raw> = serde_json::from_str::<Vec<Raw>>(&raw)
        .or_else(|_| serde_json::from_str::<Raw>(&raw).map(|r| vec![r]))
        .unwrap_or_default();

    items.into_iter().map(|r| {
        let suspicious_reason = is_suspicious_port(r.port)
            .or_else(|| rdp_note(r.port))
            .unwrap_or("");
        let suspicious = is_suspicious_port(r.port).is_some();
        OpenPort {
            port: r.port,
            protocol: r.protocol,
            process_name: r.process_name,
            process_id: r.process_id,
            state: r.state,
            suspicious,
            reason: suspicious_reason.to_string(),
        }
    }).collect()
}

fn get_security_updates() -> Vec<SecurityUpdate> {
    let script = r#"
        try {
            $session = New-Object -ComObject 'Microsoft.Update.Session' -EA Stop
            $searcher = $session.CreateUpdateSearcher()
            $results = $searcher.Search("IsInstalled=0 and Type='Software' and IsHidden=0")
            $updates = @()
            foreach ($u in $results.Updates) {
                $cats = $u.Categories | ForEach-Object { $_.Name }
                $isSecurity = $cats -contains 'Security Updates' -or $cats -contains 'Critical Updates'
                if ($isSecurity) {
                    $severity = 'Important'
                    if ($u.MsrcSeverity) { $severity = $u.MsrcSeverity }
                    $kb = ''
                    if ($u.KBArticleIDs.Count -gt 0) { $kb = 'KB' + $u.KBArticleIDs.Item(0) }
                    $updates += [PSCustomObject]@{
                        Title = $u.Title
                        KBArticle = $kb
                        Severity = $severity
                        Published = if ($u.LastDeploymentChangeTime) { $u.LastDeploymentChangeTime.ToString('yyyy-MM-dd') } else { '' }
                    }
                }
            }
            $updates | ConvertTo-Json -Depth 2 -Compress
        } catch { '[]' }
    "#;

    let raw = run_powershell_with_timeout(script, Duration::from_secs(45)).unwrap_or_default();
    if raw.trim() == "[]" || raw.is_empty() { return vec![]; }

    #[derive(Deserialize)]
    struct Raw {
        #[serde(alias = "Title", default)]
        title: String,
        #[serde(alias = "KBArticle", default)]
        kb_article: String,
        #[serde(alias = "Severity", default)]
        severity: String,
        #[serde(alias = "Published", default)]
        published: String,
    }

    let items: Vec<Raw> = serde_json::from_str::<Vec<Raw>>(&raw)
        .or_else(|_| serde_json::from_str::<Raw>(&raw).map(|r| vec![r]))
        .unwrap_or_default();

    items.into_iter().map(|r| SecurityUpdate {
        title: r.title,
        kb_article: r.kb_article,
        severity: r.severity,
        published: r.published,
    }).collect()
}

// ─── Score Engine ───

fn compute_score(
    defender: &Option<DefenderStatus>,
    firewall: &[FirewallProfile],
    uac: &Option<UacInfo>,
    updates: &[SecurityUpdate],
    ports: &[OpenPort],
) -> (u32, String, Vec<String>) {
    let mut score: i32 = 100;
    let mut issues = Vec::new();

    // Defender (up to -40 penalty)
    match defender {
        None => {
            score -= 20;
            issues.push("Windows Defender status could not be read".to_string());
        }
        Some(d) => {
            if !d.enabled {
                score -= 30;
                issues.push("Windows Defender is disabled".to_string());
            } else if !d.real_time_protection {
                score -= 20;
                issues.push("Real-time protection is disabled".to_string());
            }
            if d.signature_age_days > 7 {
                score -= 10;
                issues.push(format!("Defender signatures are {} days old", d.signature_age_days));
            } else if d.signature_age_days > 3 {
                score -= 5;
            }
            if d.threats_found > 0 {
                score -= 15;
                issues.push(format!("{} active threat(s) detected by Defender", d.threats_found));
            }
            if d.quick_scan_age_days > 30 {
                score -= 5;
                issues.push(format!("Last Defender scan was {} days ago", d.quick_scan_age_days));
            }
        }
    }

    // Firewall (up to -20 penalty)
    let disabled_fw: Vec<_> = firewall.iter().filter(|p| !p.enabled).collect();
    if !disabled_fw.is_empty() {
        let names: Vec<_> = disabled_fw.iter().map(|p| p.name.as_str()).collect();
        score -= (10 * disabled_fw.len()) as i32;
        issues.push(format!("Firewall disabled for profiles: {}", names.join(", ")));
    }

    // UAC (up to -15 penalty)
    match uac {
        None => {}
        Some(u) => {
            if u.level == 0 {
                score -= 15;
                issues.push("UAC is completely disabled — very dangerous".to_string());
            }
        }
    }

    // Security updates (up to -20)
    let critical_updates = updates.iter().filter(|u| u.severity == "Critical").count();
    let important_updates = updates.iter().filter(|u| u.severity == "Important").count();
    if critical_updates > 0 {
        score -= (critical_updates as i32).min(15);
        issues.push(format!("{} critical security update(s) pending", critical_updates));
    }
    if important_updates > 0 {
        score -= (important_updates as i32 / 2).min(5);
        if important_updates >= 3 {
            issues.push(format!("{} important security update(s) pending", important_updates));
        }
    }

    // Suspicious ports (up to -10)
    let suspicious = ports.iter().filter(|p| p.suspicious).count();
    if suspicious > 0 {
        score -= (suspicious as i32 * 5).min(10);
        issues.push(format!("{} suspicious listening port(s) detected", suspicious));
    }

    let score = score.max(0) as u32;
    let status = if score >= 80 { "secure" } else if score >= 50 { "warning" } else { "critical" };

    (score, status.to_string(), issues)
}

// ─── Command ───

#[tauri::command]
pub async fn get_security_dashboard() -> Result<SecurityDashboardData, String> {
    // Return cached result if still valid
    if let Some(cached) = get_cache().get() {
        return Ok(cached);
    }

    tokio::task::spawn_blocking(|| {
        // Run all 6 data-gathering calls in parallel — each launches a separate
        // PowerShell process so there is no contention and wall-clock time drops
        // from ~sum to ~max of the individual query times.
        let (defender, firewall_profiles, bitlocker_volumes, uac, open_ports, security_updates) =
            std::thread::scope(|s| {
                let t_defender   = s.spawn(get_defender);
                let t_firewall   = s.spawn(get_firewall_profiles);
                let t_bitlocker  = s.spawn(get_bitlocker);
                let t_uac        = s.spawn(get_uac);
                let t_ports      = s.spawn(get_open_ports);
                let t_updates    = s.spawn(get_security_updates);
                (
                    t_defender.join().unwrap_or(None),
                    t_firewall.join().unwrap_or_default(),
                    t_bitlocker.join().unwrap_or_default(),
                    t_uac.join().unwrap_or(None),
                    t_ports.join().unwrap_or_default(),
                    t_updates.join().unwrap_or_default(),
                )
            });

        let (overall_score, overall_status, issues) =
            compute_score(&defender, &firewall_profiles, &uac, &security_updates, &open_ports);

        let last_checked = chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string();

        let data = SecurityDashboardData {
            defender,
            firewall_profiles,
            bitlocker_volumes,
            uac,
            open_ports,
            security_updates,
            overall_score,
            overall_status,
            issues,
            last_checked,
        };

        // Cache the result
        get_cache().set(data.clone());

        Ok(data)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Force-invalidate the security cache and re-fetch
#[tauri::command]
pub async fn refresh_security_dashboard() -> Result<SecurityDashboardData, String> {
    get_cache().invalidate();
    get_security_dashboard().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_get_uac_native_winreg() {
        let uac = get_uac().expect("UAC Policies key should be readable on Windows");
        assert!(!uac.description.is_empty());
    }
}
