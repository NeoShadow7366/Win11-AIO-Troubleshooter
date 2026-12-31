use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;
use std::time::{Duration, Instant};

use crate::utils::process_limit::acquire_ps_permit;

/// Default timeout for PowerShell commands (30 seconds).
/// Individual callers can use `run_powershell_with_timeout` for custom values.
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);

/// Resolve an executable inside `%SystemRoot%\System32\<bin>` (falling back to `C:\Windows\System32\<bin>`).
/// Prevents CWD / PATH binary hijacking when running with Administrator privileges.
pub fn system32_exe(bin: &str) -> PathBuf {
    let sys_root = std::env::var("SystemRoot")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| r"C:\Windows".to_string());
    PathBuf::from(sys_root).join("System32").join(bin)
}

/// Resolve the full path to Windows PowerShell 5.1 (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`),
/// falling back to `"powershell.exe"` only if the canonical path does not exist.
pub fn powershell_exe() -> PathBuf {
    let candidate = system32_exe(r"WindowsPowerShell\v1.0\powershell.exe");
    if candidate.exists() {
        candidate
    } else {
        PathBuf::from("powershell.exe")
    }
}

/// Rejects PowerShell wildcard metacharacters (`*`, `?`, `[`, `]`) and control characters
/// so exact-match safety guardrails cannot be bypassed when passed to cmdlets like
/// Stop-Service, Remove-ItemProperty, Remove-NetFirewallRule, or Disable-ScheduledTask.
pub fn reject_ps_wildcards(value: &str, label: &str) -> Result<(), String> {
    if value.trim().is_empty() {
        return Err(format!("{} cannot be empty.", label));
    }
    if value
        .chars()
        .any(|c| matches!(c, '*' | '?' | '[' | ']') || c.is_control())
    {
        return Err(format!(
            "{} contains disallowed wildcard or control characters.",
            label
        ));
    }
    Ok(())
}

/// Rejects UNC network paths (`\\server\share` or `//server/share`) and control characters
/// to prevent unintended SMB connections / NTLM credential leaks on local file operations.
pub fn reject_unc_path(path: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("File path cannot be empty.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control()) {
        return Err("File path contains disallowed control characters.".to_string());
    }
    if trimmed.starts_with(r"\\") || trimmed.starts_with("//") {
        return Err("Network UNC paths are not supported for this operation.".to_string());
    }
    Ok(())
}

/// Escape a string for safe inclusion inside a PowerShell single-quoted literal (`'...'`).
/// Escapes ASCII `'` as well as Unicode smart/variant single-quote characters recognized by
/// Windows PowerShell 5.1 (`\u{2018}`, `\u{2019}`, `\u{201A}`, `\u{201B}`, `\u{2032}`, `\u{FF07}`)
/// by replacing each with `''`.
pub fn escape_ps_single_quoted(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for ch in s.chars() {
        match ch {
            '\'' | '\u{2018}' | '\u{2019}' | '\u{201A}' | '\u{201B}' | '\u{2032}' | '\u{FF07}' => {
                out.push_str("''");
            }
            _ => out.push(ch),
        }
    }
    out
}

/// Execute a PowerShell script and return stdout as a String.
/// Uses -NoProfile -NonInteractive for clean, non-interactive execution.
/// CREATE_NO_WINDOW prevents console windows from flashing on screen.
/// Times out after 30 seconds by default — use `run_powershell_with_timeout` for custom timeouts.
/// Blocks if the global PowerShell process limit (6) is already reached.
pub fn run_powershell(script: &str) -> Result<String, String> {
    run_powershell_with_timeout(script, DEFAULT_TIMEOUT)
}

/// Execute a PowerShell script with untrusted dynamic values passed exclusively via
/// child environment variables (`.envs(...)`, read in PS via `$env:AIO_*`) with zero script interpolation.
pub fn run_powershell_env(script: &str, envs: &[(&str, &str)]) -> Result<String, String> {
    run_powershell_env_with_timeout(script, envs, DEFAULT_TIMEOUT)
}

/// Execute a PowerShell script with a custom timeout.
/// Acquires a global concurrency permit before spawning — at most 6 PowerShell
/// processes run simultaneously, preventing resource exhaustion.
/// Returns an error if the script exceeds the timeout, killing the process.
pub fn run_powershell_with_timeout(script: &str, timeout: Duration) -> Result<String, String> {
    run_powershell_env_with_timeout(script, &[], timeout)
}

/// Execute a PowerShell script with custom environment variables and a custom timeout.
/// Untrusted dynamic inputs passed via `envs` are never interpolated into PowerShell syntax.
pub fn run_powershell_env_with_timeout(
    script: &str,
    envs: &[(&str, &str)],
    timeout: Duration,
) -> Result<String, String> {
    // Acquire a concurrency slot — blocks (sync) if 6 PS processes are already running.
    // The permit is automatically released when it drops at the end of this function.
    let _permit = acquire_ps_permit();

    let mut cmd = Command::new(powershell_exe());
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());

    if !envs.is_empty() {
        cmd.envs(envs.iter().copied());
    }

    let child = cmd
        .spawn()
        .map_err(|e| format!("Failed to launch PowerShell: {}", e))?;

    let child_id = child.id();
    let start = Instant::now();

    // Spawn a thread to wait for the child to exit
    let handle = std::thread::spawn(move || child.wait_with_output());

    // Poll until the thread finishes or timeout expires
    loop {
        if handle.is_finished() {
            // Thread completed — get the result
            return match handle.join() {
                Ok(Ok(output)) => process_output(output),
                Ok(Err(e)) => Err(format!("PowerShell I/O error: {}", e)),
                Err(_) => Err("PowerShell thread panicked".to_string()),
            };
        }

        if start.elapsed() >= timeout {
            // Timeout — kill the process tree and report error
            kill_process_tree(child_id);

            // Give the thread a moment to clean up after the kill
            std::thread::sleep(Duration::from_millis(200));

            // Try to get any partial output
            if handle.is_finished() {
                if let Ok(Ok(output)) = handle.join() {
                    let partial = String::from_utf8_lossy(&output.stdout).trim().to_string();
                    if !partial.is_empty() && output.status.success() {
                        // Process actually finished right at the deadline
                        return Ok(partial);
                    }
                }
            }

            return Err(format!(
                "PowerShell timed out after {:.0}s and was terminated",
                timeout.as_secs_f64()
            ));
        }

        // Sleep briefly to avoid busy-waiting
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Process the output of a completed PowerShell command.
fn process_output(output: std::process::Output) -> Result<String, String> {
    if output.status.success() {
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(stdout)
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if stderr.is_empty() {
            // Some commands write errors to stdout
            let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
            Err(format!(
                "PowerShell exited with code {}: {}",
                output.status.code().unwrap_or(-1),
                stdout
            ))
        } else {
            Err(format!("PowerShell error: {}", stderr))
        }
    }
}

/// Kill a process and its child processes by PID.
fn kill_process_tree(pid: u32) {
    // Use System32\taskkill.exe /T /F to kill the process tree on Windows
    let _ = Command::new(system32_exe("taskkill.exe"))
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .output();
}

/// Execute a PowerShell script that produces JSON output and deserialize it into T.
pub fn run_powershell_json<T: serde::de::DeserializeOwned>(script: &str) -> Result<T, String> {
    run_powershell_json_with_timeout(script, DEFAULT_TIMEOUT)
}

/// Deserialize JSON output from PowerShell, automatically wrapping a single JSON object `{...}`
/// into `[{...}]` when `T` expects a sequence (`Vec<Item>`), and safely truncating multi-byte
/// UTF-8 previews by character count on error.
pub fn parse_powershell_json<T: serde::de::DeserializeOwned>(raw: &str) -> Result<T, String> {
    if raw.is_empty() {
        return Err("PowerShell returned empty output".to_string());
    }

    // PowerShell ConvertTo-Json unwraps single-element pipelines into a JSON object `{...}`.
    // If deserializing directly into `T` fails and output starts with `{`, retry wrapped in `[...]`.
    match serde_json::from_str::<T>(raw) {
        Ok(val) => Ok(val),
        Err(first_err) => {
            if raw.trim_start().starts_with('{') {
                if let Ok(wrapped) = serde_json::from_str::<T>(&format!("[{}]", raw)) {
                    return Ok(wrapped);
                }
            }
            let preview = raw.chars().take(500).collect::<String>();
            Err(format!(
                "Failed to parse PowerShell JSON output: {}. Raw output (first 500 chars): {}",
                first_err, preview
            ))
        }
    }
}

/// Execute a PowerShell script that produces JSON output with a custom timeout.
pub fn run_powershell_json_with_timeout<T: serde::de::DeserializeOwned>(
    script: &str,
    timeout: Duration,
) -> Result<T, String> {
    let raw = run_powershell_with_timeout(script, timeout)?;
    parse_powershell_json(&raw)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

    #[derive(Debug, Deserialize, PartialEq)]
    struct SampleRow {
        name: String,
        count: u32,
    }

    #[test]
    fn test_escape_ps_single_quoted_ascii_and_unicode_quotes() {
        let input = "a'b\u{2018}c\u{2019}d\u{201A}e\u{201B}f\u{2032}g\u{FF07}h";
        assert_eq!(escape_ps_single_quoted(input), "a''b''c''d''e''f''g''h");
        assert_eq!(escape_ps_single_quoted("normal-text_123"), "normal-text_123");
    }

    #[test]
    fn test_parse_powershell_json_single_object_to_vec_fallback() {
        let single_obj = r#"  {"name": "alpha", "count": 42}"#;
        let parsed: Vec<SampleRow> =
            parse_powershell_json(single_obj).expect("single object should wrap into Vec");
        assert_eq!(
            parsed,
            vec![SampleRow {
                name: "alpha".to_string(),
                count: 42
            }]
        );

        let arr = r#"[{"name": "alpha", "count": 1}, {"name": "beta", "count": 2}]"#;
        let parsed_arr: Vec<SampleRow> =
            parse_powershell_json(arr).expect("array should deserialize directly");
        assert_eq!(parsed_arr.len(), 2);
    }

    #[test]
    fn test_parse_powershell_json_utf8_multibyte_truncation_no_panic() {
        // Construct invalid JSON where byte offset 500 lands inside a 4-byte emoji ('🦀')
        let prefix = "x"; // 1 byte so 4-byte emojis straddle byte index 500 (500 - 1 = 499, not divisible by 4)
        let emojis = "🦀".repeat(300); // 1200 bytes, 300 chars
        let invalid_json = format!("{}{}", prefix, emojis);
        assert!(!invalid_json.is_char_boundary(500));

        let err = parse_powershell_json::<SampleRow>(&invalid_json)
            .expect_err("invalid JSON should fail cleanly without panicking");
        assert!(err.contains("Failed to parse PowerShell JSON output"));
    }

    #[test]
    fn test_system32_and_powershell_exe_paths() {
        let taskkill = system32_exe("taskkill.exe");
        let tk_str = taskkill.to_string_lossy().to_lowercase();
        assert!(tk_str.ends_with(r"system32\taskkill.exe"));

        let ps = powershell_exe();
        assert!(!ps.as_os_str().is_empty());
    }

    #[test]
    fn test_reject_ps_wildcards_and_unc_paths() {
        assert!(reject_ps_wildcards("Spooler", "Service name").is_ok());
        assert!(reject_ps_wildcards("", "Service name").is_err());
        assert!(reject_ps_wildcards("*", "Service name").is_err());
        assert!(reject_ps_wildcards("wuauserv?", "Service name").is_err());
        assert!(reject_ps_wildcards("svc[1]", "Service name").is_err());
        assert!(reject_ps_wildcards("svc\nname", "Service name").is_err());

        assert!(reject_unc_path(r"C:\Windows\Minidump\test.dmp").is_ok());
        assert!(reject_unc_path(r"\\evil-server\share\test.dmp").is_err());
        assert!(reject_unc_path("//evil-server/share/test.dmp").is_err());
        assert!(reject_unc_path("").is_err());
    }
}
