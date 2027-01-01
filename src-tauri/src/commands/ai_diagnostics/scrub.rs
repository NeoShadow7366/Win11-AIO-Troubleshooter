use std::sync::OnceLock;

use regex_lite::{Captures, Regex};

use super::types::RedactionReport;

static USER_PATH_RE: OnceLock<Regex> = OnceLock::new();
static DOMAIN_USER_RE: OnceLock<Regex> = OnceLock::new();
static SID_RE: OnceLock<Regex> = OnceLock::new();
static IPV4_RE: OnceLock<Regex> = OnceLock::new();
static IPV6_RE: OnceLock<Regex> = OnceLock::new();
static EMAIL_RE: OnceLock<Regex> = OnceLock::new();
static USER_CONTEXT_PREFIX_RE: OnceLock<Regex> = OnceLock::new();
static SID_CONTEXT_SUFFIX_RE: OnceLock<Regex> = OnceLock::new();
static VERSION_PREFIX_RE: OnceLock<Regex> = OnceLock::new();

fn user_path_re() -> &'static Regex {
    USER_PATH_RE.get_or_init(|| {
        Regex::new(r#"(?i)([A-Za-z]:\\Users\\)(Default User|All Users|[^\\/"'<>\s]+)"#)
            .expect("valid user path regex")
    })
}

fn domain_user_re() -> &'static Regex {
    DOMAIN_USER_RE.get_or_init(|| {
        Regex::new(r"(?i)\b([A-Za-z0-9_.-]{2,64})\\([A-Za-z0-9_.$-]{1,64})\b")
            .expect("valid domain\\user regex")
    })
}

fn sid_re() -> &'static Regex {
    SID_RE.get_or_init(|| {
        Regex::new(r"\bS-1-5-21-\d+(?:-\d+)+\b").expect("valid SID regex")
    })
}

fn ipv4_re() -> &'static Regex {
    IPV4_RE.get_or_init(|| {
        Regex::new(r"\b(?:\d{1,3}\.){3}\d{1,3}\b").expect("valid IPv4 regex")
    })
}

fn ipv6_re() -> &'static Regex {
    IPV6_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?:%[0-9a-zA-Z._-]+)?")
            .expect("valid IPv6 regex")
    })
}

fn email_re() -> &'static Regex {
    EMAIL_RE.get_or_init(|| {
        Regex::new(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
            .expect("valid email regex")
    })
}

fn user_context_prefix_re() -> &'static Regex {
    USER_CONTEXT_PREFIX_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:\b(?:user|account|logon|caller|identity|owner|principal)\s*[:=]?\s*)$")
            .expect("valid user context prefix regex")
    })
}

fn sid_context_suffix_re() -> &'static Regex {
    SID_CONTEXT_SUFFIX_RE.get_or_init(|| {
        Regex::new(r"(?i)^\s*(?:SID\b|\(S-1-|\(\[REDACTED-SID\])")
            .expect("valid sid context suffix regex")
    })
}

fn version_prefix_re() -> &'static Regex {
    VERSION_PREFIX_RE.get_or_init(|| {
        Regex::new(r"(?i)(?:\b(?:version|ver)\s*[:=]?\s*|\bv)$")
            .expect("valid version prefix regex")
    })
}

const PRESERVED_PROFILE_DIRS: &[&str] = &["public", "default", "default user", "all users"];

const BUILTIN_DOMAIN_PREFIXES: &[&str] = &[
    "nt authority",
    "builtin",
    "nt service",
    "iis apppool",
    "window manager",
    "font driver host",
];

const NON_USER_PATH_SEGMENTS: &[&str] = &[
    "windows",
    "system32",
    "syswow64",
    "program files",
    "program files (x86)",
    "programdata",
    "microsoft",
    "appdata",
    "local",
    "roaming",
    "drivers",
    "temp",
    "users",
];

/// Stateful PII scrubber bound to optional runtime host/domain/user context.
#[derive(Debug, Clone)]
pub struct Scrubber {
    runtime_hostname: Option<String>,
    runtime_domain: Option<String>,
    runtime_username: Option<String>,
}

impl Default for Scrubber {
    fn default() -> Self {
        Self::from_env()
    }
}

impl Scrubber {
    pub fn from_env() -> Self {
        let runtime_hostname = std::env::var("COMPUTERNAME")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let runtime_domain = std::env::var("USERDOMAIN")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        let runtime_username = std::env::var("USERNAME")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());
        Self {
            runtime_hostname,
            runtime_domain,
            runtime_username,
        }
    }

    pub fn with_runtime_hostname(runtime_hostname: Option<&str>) -> Self {
        Self {
            runtime_hostname: runtime_hostname
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty()),
            runtime_domain: None,
            runtime_username: None,
        }
    }

    pub fn scrub(&self, text: &str) -> (String, RedactionReport) {
        let mut report = RedactionReport::default();
        if text.is_empty() {
            return (String::new(), report);
        }

        // 1. User profile paths (C:\Users\<name>\...)
        let step1 = user_path_re().replace_all(text, |caps: &Captures| {
            let prefix = &caps[1];
            let user_seg = &caps[2];
            let lower = user_seg.to_ascii_lowercase();
            if PRESERVED_PROFILE_DIRS.contains(&lower.as_str())
                || user_seg.starts_with("[REDACTED")
            {
                caps[0].to_string()
            } else {
                report.user_paths_redacted += 1;
                format!("{}[REDACTED-USER]", prefix)
            }
        });

        // 2. Non-builtin DOMAIN\User pairs (must run before SID & bare hostname redaction)
        let step2 = self.scrub_domain_users(&step1, &mut report);

        // 3. Domain/User SIDs (S-1-5-21-...), preserving S-1-5-18/19/20
        let step3 = sid_re().replace_all(&step2, |_: &Captures| {
            report.sids_redacted += 1;
            "[REDACTED-SID]"
        });

        // 4. Emails / UPNs
        let step4 = email_re().replace_all(&step3, |_: &Captures| {
            report.emails_redacted += 1;
            "[REDACTED-EMAIL]"
        });

        // 5. IPv4 & IPv6 (preserving 127.0.0.1, 0.0.0.0, ::1, and Version x.x.x.x)
        let step5 = scrub_ipv4(&step4, &mut report);
        let step6 = scrub_ipv6(&step5, &mut report);

        // 6. Runtime COMPUTERNAME (only if len >= 3, word-bounded)
        let step7 = self.scrub_hostname(&step6, &mut report);

        report.recompute_total();
        (step7, report)
    }

    fn scrub_domain_users(&self, input: &str, report: &mut RedactionReport) -> String {
        let re = domain_user_re();
        let mut out = String::with_capacity(input.len());
        let mut last_end = 0usize;

        for m in re.find_iter(input) {
            let start = m.start();
            let end = m.end();
            let matched = m.as_str();

            let Some((domain, user)) = matched.split_once('\\') else {
                continue;
            };

            let before = &input[..start];
            let after = &input[end..];

            if self.should_redact_domain_user(before, after, domain, user) {
                out.push_str(&input[last_end..start]);
                out.push_str("[REDACTED-DOMAIN]\\[REDACTED-USER]");
                report.domain_users_redacted += 1;
                last_end = end;
            }
        }

        if last_end == 0 {
            return input.to_string();
        }
        out.push_str(&input[last_end..]);
        out
    }

    fn should_redact_domain_user(
        &self,
        before: &str,
        after: &str,
        domain: &str,
        user: &str,
    ) -> bool {
        // Never treat drive paths or already-redacted placeholders or UNC/subpaths as DOMAIN\User
        if before.ends_with('\\') || before.ends_with(":\\") || before.ends_with('/') {
            return false;
        }
        if domain.starts_with('[') || user.starts_with('[') {
            return false;
        }

        let dom_lower = domain.to_ascii_lowercase();
        let user_lower = user.to_ascii_lowercase();

        if BUILTIN_DOMAIN_PREFIXES.contains(&dom_lower.as_str()) {
            return false;
        }
        // Check multi-word built-in domain prefixes where the regex only captured the last word
        // (e.g. `NT AUTHORITY\SYSTEM` captures `AUTHORITY\SYSTEM`, `Font Driver Host\UMFD-0` captures `Host\UMFD-0`).
        let full_before_backslash = format!("{}{}", before.to_ascii_lowercase(), dom_lower);
        for builtin in BUILTIN_DOMAIN_PREFIXES {
            if full_before_backslash.ends_with(builtin) {
                let prefix_len = full_before_backslash.len() - builtin.len();
                if prefix_len == 0
                    || !full_before_backslash.as_bytes()[prefix_len - 1].is_ascii_alphanumeric()
                {
                    return false;
                }
            }
        }

        if NON_USER_PATH_SEGMENTS.contains(&dom_lower.as_str()) {
            return false;
        }

        // Exact runtime host/domain + username match
        if let Some(ref uname) = self.runtime_username {
            if user_lower == uname.to_ascii_lowercase() {
                if let Some(ref host) = self.runtime_hostname {
                    if dom_lower == host.to_ascii_lowercase() {
                        return true;
                    }
                }
                if let Some(ref rdom) = self.runtime_domain {
                    if dom_lower == rdom.to_ascii_lowercase() {
                        return true;
                    }
                }
            }
        }

        // Contextual anchor: `user DOMAIN\User` or `DOMAIN\User SID (...)`
        user_context_prefix_re().is_match(before) || sid_context_suffix_re().is_match(after)
    }

    fn scrub_hostname(&self, input: &str, report: &mut RedactionReport) -> String {
        let Some(ref host) = self.runtime_hostname else {
            return input.to_string();
        };
        let trimmed = host.trim();
        if trimmed.len() < 3 {
            return input.to_string();
        }
        let pattern = format!(r"(?i)\b{}\b", escape_regex_literal(trimmed));
        let Ok(re) = Regex::new(&pattern) else {
            return input.to_string();
        };
        let replaced = re.replace_all(input, |_: &Captures| {
            report.hostnames_redacted += 1;
            "[REDACTED-HOST]"
        });
        replaced.into_owned()
    }
}

fn escape_regex_literal(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for ch in s.chars() {
        match ch {
            '\\' | '.' | '+' | '*' | '?' | '(' | ')' | '|' | '[' | ']' | '{' | '}' | '^'
            | '$' => {
                out.push('\\');
                out.push(ch);
            }
            _ => out.push(ch),
        }
    }
    out
}

fn scrub_ipv4(input: &str, report: &mut RedactionReport) -> String {
    let re = ipv4_re();
    let mut out = String::with_capacity(input.len());
    let mut last_end = 0usize;

    for m in re.find_iter(input) {
        let start = m.start();
        let end = m.end();
        let candidate = m.as_str();

        if !is_valid_ipv4(candidate) || candidate == "127.0.0.1" || candidate == "0.0.0.0" {
            continue;
        }

        // Preserve 4-part software/OS versions preceded by `Version `, `version:`, `ver `, or `v`
        let mut slice_start = start.saturating_sub(16);
        while slice_start > 0 && !input.is_char_boundary(slice_start) {
            slice_start -= 1;
        }
        let prefix_slice = &input[slice_start..start];
        if version_prefix_re().is_match(prefix_slice) {
            continue;
        }

        out.push_str(&input[last_end..start]);
        out.push_str("[REDACTED-IP]");
        report.ips_redacted += 1;
        last_end = end;
    }

    if last_end == 0 {
        return input.to_string();
    }
    out.push_str(&input[last_end..]);
    out
}

fn is_valid_ipv4(s: &str) -> bool {
    let mut count = 0usize;
    for part in s.split('.') {
        count += 1;
        if part.is_empty() || (part.len() > 1 && part.starts_with('0')) {
            // Allow standard 0-255 octets (skip leading-zero artifacts like 01.02.03.04 if needed? Actually 00.00 could be version)
            // Keep leading zero check lenient? Wait: `0.0.0.0` is handled separately; version `10.0.26100.8568` fails u8 parse anyway.
        }
        if part.parse::<u8>().is_err() {
            return false;
        }
    }
    count == 4
}

fn scrub_ipv6(input: &str, report: &mut RedactionReport) -> String {
    let re = ipv6_re();
    let mut out = String::with_capacity(input.len());
    let mut last_end = 0usize;

    for m in re.find_iter(input) {
        let start = m.start();
        let end = m.end();
        let candidate = m.as_str();

        // Ensure match is bounded on both sides (not embedded in alphanumeric/hex or extra colons)
        if let Some(prev_ch) = input[..start].chars().next_back() {
            if prev_ch.is_ascii_alphanumeric() || prev_ch == ':' {
                continue;
            }
        }
        if let Some(next_ch) = input[end..].chars().next() {
            if next_ch.is_ascii_alphanumeric() || next_ch == ':' {
                continue;
            }
        }

        if !is_redactable_ipv6(candidate) {
            continue;
        }

        out.push_str(&input[last_end..start]);
        out.push_str("[REDACTED-IP]");
        report.ips_redacted += 1;
        last_end = end;
    }

    if last_end == 0 {
        return input.to_string();
    }
    out.push_str(&input[last_end..]);
    out
}

fn is_redactable_ipv6(candidate: &str) -> bool {
    let addr_part = candidate.split('%').next().unwrap_or(candidate);
    if addr_part == "::1"
        || addr_part == "::"
        || addr_part.eq_ignore_ascii_case("0:0:0:0:0:0:0:1")
        || addr_part.eq_ignore_ascii_case("0:0:0:0:0:0:0:0")
    {
        return false;
    }

    let has_double_colon = addr_part.contains("::");
    let colon_count = addr_part.chars().filter(|&c| c == ':').count();

    if has_double_colon {
        // Must contain at least one hex digit and only one `::`
        addr_part.matches("::").count() == 1
            && addr_part.chars().any(|c| c.is_ascii_hexdigit())
            && addr_part.len() >= 3
    } else {
        // Full 8-group uncompressed IPv6 has 7 colons (avoid matching timestamps like 12:34:56)
        colon_count == 7 && addr_part.split(':').all(|g| !g.is_empty() && g.len() <= 4)
    }
}

/// Scrubs PII from a free-text string using an explicit optional runtime hostname
/// (or `COMPUTERNAME` if `None` is passed? No — passes exact `runtime_hostname` so tests are deterministic).
pub fn scrub_text_with_counts(text: &str, runtime_hostname: Option<&str>) -> (String, RedactionReport) {
    Scrubber::with_runtime_hostname(runtime_hostname).scrub(text)
}

/// Convenience helper reading `COMPUTERNAME` / `USERDOMAIN` / `USERNAME` from the environment.
pub fn scrub_text(text: &str) -> (String, RedactionReport) {
    Scrubber::from_env().scrub(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_user_profile_paths_preserved_and_redacted() {
        let input = r"Loaded C:\Users\H6\.dotnet\tools and C:\Users\Alice\Desktop\log.txt; kept C:\Users\Public\Documents, C:\Users\Default\AppData, C:\Users\Default User\Local, C:\Users\All Users\Application Data";
        let (scrubbed, report) = scrub_text_with_counts(input, Some("NEOV2"));

        assert!(scrubbed.contains(r"C:\Users\[REDACTED-USER]\.dotnet\tools"));
        assert!(scrubbed.contains(r"C:\Users\[REDACTED-USER]\Desktop\log.txt"));
        assert!(!scrubbed.contains(r"C:\Users\H6"));
        assert!(!scrubbed.contains(r"C:\Users\Alice"));
        assert!(scrubbed.contains(r"C:\Users\Public\Documents"));
        assert!(scrubbed.contains(r"C:\Users\Default\AppData"));
        assert!(scrubbed.contains(r"C:\Users\Default User\Local"));
        assert!(scrubbed.contains(r"C:\Users\All Users\Application Data"));
        assert_eq!(report.user_paths_redacted, 2);
    }

    #[test]
    fn test_domain_user_and_sids_preserve_builtins() {
        let input = "DCOM permission for user NEOV2\\H6 SID (S-1-5-21-1348425763-3680267029-1843891762-1001) failed; NT AUTHORITY\\NETWORK SERVICE SID (S-1-5-20) and NT AUTHORITY\\SYSTEM SID (S-1-5-18) and BUILTIN\\Administrators SID (S-1-5-32-544) and Window Manager\\DWM-1 and Font Driver Host\\UMFD-0 succeeded.";
        let (scrubbed, report) = scrub_text_with_counts(input, Some("NEOV2"));

        assert!(scrubbed.contains(r"user [REDACTED-DOMAIN]\[REDACTED-USER] SID ([REDACTED-SID])"));
        assert!(!scrubbed.contains("NEOV2\\H6"));
        assert!(!scrubbed.contains("S-1-5-21-1348425763"));
        assert!(scrubbed.contains(r"NT AUTHORITY\NETWORK SERVICE SID (S-1-5-20)"));
        assert!(scrubbed.contains(r"NT AUTHORITY\SYSTEM SID (S-1-5-18)"));
        assert!(scrubbed.contains(r"BUILTIN\Administrators"));
        assert!(scrubbed.contains(r"Window Manager\DWM-1"));
        assert!(scrubbed.contains(r"Font Driver Host\UMFD-0"));
        assert_eq!(report.domain_users_redacted, 1);
        assert_eq!(report.sids_redacted, 1);
    }

    #[test]
    fn test_ipv4_ipv6_and_version_preservation() {
        let input = "Time-Service 0.0.0.0:123->40.119.6.228:123; MCP http://127.0.0.1:13508; IPv6 fe80::1ff:fe23:4567:890a and ::1; Defender Version 1.469.56.0 OS version: 10.0.190.45 Build 10.0.26100.8568";
        let (scrubbed, report) = scrub_text_with_counts(input, None);

        assert!(scrubbed.contains("0.0.0.0:123->[REDACTED-IP]:123"));
        assert!(scrubbed.contains("http://127.0.0.1:13508"));
        assert!(scrubbed.contains("IPv6 [REDACTED-IP] and ::1"));
        assert!(scrubbed.contains("Version 1.469.56.0"));
        assert!(scrubbed.contains("version: 10.0.190.45"));
        assert!(scrubbed.contains("10.0.26100.8568"));
        assert_eq!(report.ips_redacted, 2);
    }

    #[test]
    fn test_emails_hostname_short_username_and_diagnostic_codes() {
        let input = "Host NEOV2 reported CLSID {9EA82395-E31B-41CA-8DF7-EC1CEE7194DF} error 0x80070422 and 0xc0000005h6 at 12:34:56 for user admin@contoso.com; short H6 token 0x12h6 must not corrupt hex.";
        let (scrubbed, report) = scrub_text_with_counts(input, Some("NEOV2"));

        assert!(scrubbed.contains("Host [REDACTED-HOST] reported"));
        assert!(scrubbed.contains("{9EA82395-E31B-41CA-8DF7-EC1CEE7194DF}"));
        assert!(scrubbed.contains("0x80070422"));
        assert!(scrubbed.contains("0xc0000005h6"));
        assert!(scrubbed.contains("0x12h6"));
        assert!(scrubbed.contains("12:34:56"));
        assert!(scrubbed.contains("[REDACTED-EMAIL]"));
        assert_eq!(report.hostnames_redacted, 1);
        assert_eq!(report.emails_redacted, 1);

        // Short 2-char hostname must NOT be bare-replaced
        let (short_scrubbed, short_report) =
            scrub_text_with_counts("Host H6 hex 0x12h6", Some("H6"));
        assert_eq!(short_scrubbed, "Host H6 hex 0x12h6");
        assert_eq!(short_report.hostnames_redacted, 0);
    }

    #[test]
    fn test_scrub_ipv4_multibyte_utf8_prefix_no_panic() {
        for input in [
            "Alert — connect faile 192.168.1.50",
            "Sensor 45°C ® link 10.20.30.40 failed",
            "🔥 — error from 172.16.0.5",
        ] {
            let (scrubbed, report) = scrub_text_with_counts(input, None);
            assert!(scrubbed.contains("[REDACTED-IP]"), "Failed on: {}", input);
            assert_eq!(report.ips_redacted, 1);
        }
    }

    #[test]
    fn test_scrub_ipv6_adjacent_delimiters() {
        let input = "Addrs fe80::1,fe80::2;fe80::3 and ::1";
        let (scrubbed, report) = scrub_text_with_counts(input, None);
        assert_eq!(scrubbed, "Addrs [REDACTED-IP],[REDACTED-IP];[REDACTED-IP] and ::1");
        assert_eq!(report.ips_redacted, 3);
    }
}
