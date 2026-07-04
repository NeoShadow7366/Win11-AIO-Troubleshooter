use std::os::windows::process::CommandExt;
use std::process::Command;
use std::time::{Duration, Instant};

use crate::utils::process_limit::acquire_ps_permit;

/// Default timeout for PowerShell commands (30 seconds).
/// Individual callers can use `run_powershell_with_timeout` for custom values.
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);

/// Execute a PowerShell script and return stdout as a String.
/// Uses -NoProfile -NonInteractive for clean, non-interactive execution.
/// CREATE_NO_WINDOW prevents console windows from flashing on screen.
/// Times out after 30 seconds by default — use `run_powershell_with_timeout` for custom timeouts.
/// Blocks if the global PowerShell process limit (6) is already reached.
pub fn run_powershell(script: &str) -> Result<String, String> {
    run_powershell_with_timeout(script, DEFAULT_TIMEOUT)
}

/// Execute a PowerShell script with a custom timeout.
/// Acquires a global concurrency permit before spawning — at most 6 PowerShell
/// processes run simultaneously, preventing resource exhaustion.
/// Returns an error if the script exceeds the timeout, killing the process.
pub fn run_powershell_with_timeout(script: &str, timeout: Duration) -> Result<String, String> {
    // Acquire a concurrency slot — blocks (sync) if 6 PS processes are already running.
    // The permit is automatically released when it drops at the end of this function.
    let _permit = acquire_ps_permit();

    let child = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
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
    // Use taskkill /T /F to kill the process tree on Windows
    let _ = Command::new("taskkill.exe")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .output();
}

/// Execute a PowerShell script that produces JSON output and deserialize it into T.
pub fn run_powershell_json<T: serde::de::DeserializeOwned>(script: &str) -> Result<T, String> {
    run_powershell_json_with_timeout(script, DEFAULT_TIMEOUT)
}

/// Execute a PowerShell script that produces JSON output with a custom timeout.
pub fn run_powershell_json_with_timeout<T: serde::de::DeserializeOwned>(
    script: &str,
    timeout: Duration,
) -> Result<T, String> {
    let raw = run_powershell_with_timeout(script, timeout)?;

    if raw.is_empty() {
        return Err("PowerShell returned empty output".to_string());
    }

    // PowerShell ConvertTo-Json can return a single object or an array.
    // If it returns a single object but we expect Vec<T>, wrap it in an array.
    serde_json::from_str::<T>(&raw).map_err(|e| {
        format!(
            "Failed to parse PowerShell JSON output: {}. Raw output (first 500 chars): {}",
            e,
            &raw[..raw.len().min(500)]
        )
    })
}
