use serde::Serialize;

use crate::utils::powershell::{reject_ps_wildcards, run_powershell, run_powershell_env};

#[derive(Debug, Serialize, Clone)]
pub struct FirewallRule {
    pub name: String,
    pub display_name: String,
    pub direction: String,
    pub action: String,
    pub enabled: bool,
    pub profile: String,
    pub protocol: String,
    pub local_port: String,
    pub remote_port: String,
    pub remote_address: String,
    pub program: String,
}

fn parse_firewall_direction(direction: &str) -> Result<&'static str, String> {
    match direction.trim().to_ascii_lowercase().as_str() {
        "inbound" => Ok("Inbound"),
        "outbound" => Ok("Outbound"),
        _ => Err(format!(
            "Invalid firewall direction '{}': expected 'Inbound' or 'Outbound'.",
            direction
        )),
    }
}

fn parse_firewall_action(action: &str) -> Result<&'static str, String> {
    match action.trim().to_ascii_lowercase().as_str() {
        "allow" => Ok("Allow"),
        "block" => Ok("Block"),
        _ => Err(format!(
            "Invalid firewall action '{}': expected 'Allow' or 'Block'.",
            action
        )),
    }
}

fn parse_firewall_protocol(protocol: &str) -> Result<&'static str, String> {
    match protocol.trim().to_ascii_lowercase().as_str() {
        "tcp" => Ok("TCP"),
        "udp" => Ok("UDP"),
        "icmpv4" => Ok("ICMPv4"),
        "icmpv6" => Ok("ICMPv6"),
        "any" => Ok("Any"),
        _ => Err(format!(
            "Invalid firewall protocol '{}': expected TCP, UDP, ICMPv4, ICMPv6, or Any.",
            protocol
        )),
    }
}

fn parse_firewall_profiles(profile: &str) -> Result<Vec<&'static str>, String> {
    let mut result = Vec::new();
    for raw_part in profile.split(',') {
        let token = raw_part.trim();
        let canonical = match token.to_ascii_lowercase().as_str() {
            "domain" => "Domain",
            "private" => "Private",
            "public" => "Public",
            "any" => "Any",
            _ => {
                return Err(format!(
                    "Invalid firewall profile '{}': expected Domain, Private, Public, or Any.",
                    profile
                ));
            }
        };
        if !result.contains(&canonical) {
            result.push(canonical);
        }
    }
    if result.is_empty() {
        return Err("Firewall profile cannot be empty.".to_string());
    }
    Ok(result)
}

fn validate_firewall_port(port: &str) -> Result<String, String> {
    let trimmed = port.trim();
    if trimmed.is_empty()
        || !trimmed
            .chars()
            .all(|c| c.is_ascii_digit() || c == ',' || c == '-')
    {
        return Err(format!(
            "Invalid local_port '{}': only digits, commas, and hyphens are allowed.",
            port
        ));
    }

    for seg in trimmed.split(',') {
        if seg.is_empty() {
            return Err(format!("Invalid local_port '{}': empty port segment.", port));
        }
        if let Some((start_s, end_s)) = seg.split_once('-') {
            let start = start_s
                .parse::<u16>()
                .map_err(|_| format!("Invalid port range start '{}' in '{}'.", start_s, port))?;
            let end = end_s
                .parse::<u16>()
                .map_err(|_| format!("Invalid port range end '{}' in '{}'.", end_s, port))?;
            if start > end {
                return Err(format!(
                    "Invalid port range '{}-{}': start exceeds end.",
                    start, end
                ));
            }
        } else {
            seg.parse::<u16>()
                .map_err(|_| format!("Invalid port number '{}' in '{}'.", seg, port))?;
        }
    }

    Ok(trimmed.to_string())
}

/// List Windows Firewall rules with port filter info.
/// Uses bulk queries + hashtable lookups instead of per-rule filter calls.
#[tauri::command]
pub async fn get_firewall_rules() -> Result<Vec<FirewallRule>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            try {
                $rules = Get-NetFirewallRule -PolicyStore ActiveStore -ErrorAction SilentlyContinue |
                    Where-Object { $_.DisplayName -and $_.DisplayName.Trim() -ne '' }

                # Bulk-fetch all filters
                $ports = @{}
                Get-NetFirewallPortFilter -All -ErrorAction SilentlyContinue | ForEach-Object {
                    $ports[$_.InstanceID] = $_
                }

                $addrs = @{}
                Get-NetFirewallAddressFilter -All -ErrorAction SilentlyContinue | ForEach-Object {
                    $addrs[$_.InstanceID] = $_
                }

                $apps = @{}
                Get-NetFirewallApplicationFilter -All -ErrorAction SilentlyContinue | ForEach-Object {
                    $apps[$_.InstanceID] = $_
                }

                # Join the data
                $output = $rules | ForEach-Object {
                    $id = $_.InstanceID
                    $port = $ports[$id]
                    $addr = $addrs[$id]
                    $app  = $apps[$id]

                    [PSCustomObject]@{
                        Name          = $_.Name
                        DisplayName   = $_.DisplayName
                        Direction     = [string]$_.Direction
                        Action        = [string]$_.Action
                        Enabled       = [string]$_.Enabled -eq 'True'
                        Profile       = [string]$_.Profile
                        Protocol      = if ($port.Protocol) { [string]$port.Protocol } else { "Any" }
                        LocalPort     = if ($port.LocalPort) { ($port.LocalPort -join ',') } else { "" }
                        RemotePort    = if ($port.RemotePort) { ($port.RemotePort -join ',') } else { "" }
                        RemoteAddress = if ($addr.RemoteAddress) { ($addr.RemoteAddress -join ',') } else { "" }
                        Program       = if ($app.Program -and $app.Program -ne 'Any') { $app.Program } else { "" }
                    }
                }
                $output | ConvertTo-Json -Depth 3 -Compress
            } catch {
                "[]"
            }
        "#;

        let output =
            run_powershell(script).map_err(|e| format!("Failed to get firewall rules: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "[]" || trimmed == "null" {
            return Ok(Vec::new());
        }

        let arr: Vec<serde_json::Value> = if trimmed.starts_with('{') {
            vec![serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?]
        } else {
            serde_json::from_str(trimmed).map_err(|e| format!("JSON parse error: {}", e))?
        };

        let mut rules = Vec::new();
        for item in &arr {
            rules.push(FirewallRule {
                name: item["Name"].as_str().unwrap_or("").to_string(),
                display_name: item["DisplayName"].as_str().unwrap_or("").to_string(),
                direction: item["Direction"].as_str().unwrap_or("").to_string(),
                action: item["Action"].as_str().unwrap_or("").to_string(),
                enabled: item["Enabled"].as_bool().unwrap_or(false),
                profile: item["Profile"].as_str().unwrap_or("").to_string(),
                protocol: item["Protocol"].as_str().unwrap_or("Any").to_string(),
                local_port: item["LocalPort"].as_str().unwrap_or("").to_string(),
                remote_port: item["RemotePort"].as_str().unwrap_or("").to_string(),
                remote_address: item["RemoteAddress"].as_str().unwrap_or("").to_string(),
                program: item["Program"].as_str().unwrap_or("").to_string(),
            });
        }

        // Sort: enabled first, then by direction, then by name
        rules.sort_by(|a, b| {
            b.enabled
                .cmp(&a.enabled)
                .then_with(|| a.direction.cmp(&b.direction))
                .then_with(|| {
                    a.display_name
                        .to_lowercase()
                        .cmp(&b.display_name.to_lowercase())
                })
        });

        Ok(rules)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Create a new Windows Firewall rule.
#[tauri::command]
pub async fn create_firewall_rule(
    display_name: String,
    direction: String,
    action: String,
    protocol: Option<String>,
    local_port: Option<String>,
    program: Option<String>,
    profile: Option<String>,
) -> Result<String, String> {
    if display_name.trim().is_empty() {
        return Err("Display name cannot be empty.".to_string());
    }

    let canonical_dir = parse_firewall_direction(&direction)?;
    let canonical_act = parse_firewall_action(&action)?;

    let canonical_proto = match protocol.as_deref() {
        Some(p) if !p.trim().is_empty() => Some(parse_firewall_protocol(p)?),
        _ => None,
    };

    let validated_port = match local_port.as_deref() {
        Some(p) if !p.trim().is_empty() => Some(validate_firewall_port(p)?),
        _ => None,
    };

    let canonical_profiles = match profile.as_deref() {
        Some(p) if !p.trim().is_empty() => Some(parse_firewall_profiles(p)?),
        _ => None,
    };

    let clean_program = program.filter(|p| !p.trim().is_empty());

    tokio::task::spawn_blocking(move || {
        let mut script_lines = vec![
            "$ErrorActionPreference = 'Stop'".to_string(),
            format!(
                "$params = @{{ DisplayName = $env:AIO_FW_DISPLAY; Direction = '{}'; Action = '{}'; ErrorAction = 'Stop' }}",
                canonical_dir, canonical_act
            ),
        ];

        if let Some(proto) = canonical_proto {
            if proto != "Any" {
                script_lines.push(format!("$params['Protocol'] = '{}'", proto));
            }
        }

        if validated_port.is_some() {
            script_lines.push("$params['LocalPort'] = @($env:AIO_FW_PORT -split ',')".to_string());
        }

        if clean_program.is_some() {
            script_lines.push("$params['Program'] = $env:AIO_FW_PROGRAM".to_string());
        }

        if let Some(profs) = canonical_profiles {
            if !profs.contains(&"Any") {
                let quoted: Vec<String> = profs.iter().map(|p| format!("'{}'", p)).collect();
                script_lines.push(format!("$params['Profile'] = @({})", quoted.join(",")));
            }
        }

        script_lines.push("New-NetFirewallRule @params | Select-Object -ExpandProperty Name".to_string());
        let script = script_lines.join("\n");

        let port_str = validated_port.unwrap_or_default();
        let prog_str = clean_program.unwrap_or_default();

        run_powershell_env(
            &script,
            &[
                ("AIO_FW_DISPLAY", &display_name),
                ("AIO_FW_PORT", &port_str),
                ("AIO_FW_PROGRAM", &prog_str),
            ],
        )
        .map_err(|e| format!("Failed to create firewall rule: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Remove a Windows Firewall rule by its internal name.
#[tauri::command]
pub async fn remove_firewall_rule(name: String) -> Result<String, String> {
    reject_ps_wildcards(&name, "Firewall rule name")?;
    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            "Remove-NetFirewallRule -Name $env:AIO_FW_NAME -ErrorAction Stop; 'OK'",
            &[("AIO_FW_NAME", &name)],
        )
        .map_err(|e| format!("Failed to remove firewall rule: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Enable or disable a Windows Firewall rule by its internal name.
#[tauri::command]
pub async fn toggle_firewall_rule(name: String, enabled: bool) -> Result<String, String> {
    reject_ps_wildcards(&name, "Firewall rule name")?;
    tokio::task::spawn_blocking(move || {
        let script = if enabled {
            "Set-NetFirewallRule -Name $env:AIO_FW_NAME -Enabled True -ErrorAction Stop; 'OK'"
        } else {
            "Set-NetFirewallRule -Name $env:AIO_FW_NAME -Enabled False -ErrorAction Stop; 'OK'"
        };
        run_powershell_env(script, &[("AIO_FW_NAME", &name)])
            .map_err(|e| format!("Failed to toggle firewall rule: {}", e))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_firewall_parameter_allowlists() {
        assert_eq!(parse_firewall_direction("Inbound").unwrap(), "Inbound");
        assert_eq!(parse_firewall_direction("outbound").unwrap(), "Outbound");
        assert!(parse_firewall_direction("Inbound; whoami").is_err());

        assert_eq!(parse_firewall_action("Allow").unwrap(), "Allow");
        assert_eq!(parse_firewall_action("Block").unwrap(), "Block");
        assert!(parse_firewall_action("Bypass").is_err());

        assert_eq!(parse_firewall_protocol("TCP").unwrap(), "TCP");
        assert_eq!(parse_firewall_protocol("icmpv6").unwrap(), "ICMPv6");
        assert!(parse_firewall_protocol("GRE").is_err());

        assert_eq!(
            parse_firewall_profiles("Domain, Private").unwrap(),
            vec!["Domain", "Private"]
        );
        assert!(parse_firewall_profiles("Domain,BadProfile").is_err());

        assert_eq!(validate_firewall_port("80,443,8000-8080").unwrap(), "80,443,8000-8080");
        assert!(validate_firewall_port("80; Start-Process calc").is_err());
        assert!(validate_firewall_port("9000-8000").is_err());
        assert!(validate_firewall_port("70000").is_err());
    }

    #[tokio::test]
    async fn test_rejects_wildcard_firewall_rule_names() {
        for bad in ["*", "Rule*", "Rule?", "Rule[1]", ""] {
            assert!(remove_firewall_rule(bad.to_string()).await.is_err());
            assert!(toggle_firewall_rule(bad.to_string(), false).await.is_err());
        }
    }
}
