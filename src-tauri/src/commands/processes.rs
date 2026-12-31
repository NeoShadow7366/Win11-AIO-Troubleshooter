use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;
use sysinfo::{Pid, System};
use tauri::State;

use crate::utils::cache::KeyedTtlCache;
use crate::utils::powershell::{reject_unc_path, run_powershell, run_powershell_env};

// ─── Win32 FFI for EcoQoS, Priority, Affinity, Suspend/Resume ───

const PROCESS_SET_INFORMATION: u32 = 0x0200;
const PROCESS_QUERY_INFORMATION: u32 = 0x0400;
const PROCESS_SUSPEND_RESUME: u32 = 0x0800;
const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
const PROCESS_POWER_THROTTLING: i32 = 4;
const IDLE_PRIORITY_CLASS: u32 = 0x0000_0040;
const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
const NORMAL_PRIORITY_CLASS: u32 = 0x0000_0020;
const ABOVE_NORMAL_PRIORITY_CLASS: u32 = 0x0000_8000;
const HIGH_PRIORITY_CLASS: u32 = 0x0000_0080;
const REALTIME_PRIORITY_CLASS: u32 = 0x0000_0100;
const ERROR_INVALID_PARAMETER: u32 = 87;

#[repr(C)]
struct ProcessPowerThrottlingState {
    version: u32,
    control_mask: u32,
    state_mask: u32,
}

#[link(name = "kernel32")]
extern "system" {
    fn OpenProcess(dwDesiredAccess: u32, bInheritHandle: i32, dwProcessId: u32) -> isize;
    fn SetProcessInformation(
        hProcess: isize,
        ProcessInformationClass: i32,
        ProcessInformation: *const core::ffi::c_void,
        ProcessInformationSize: u32,
    ) -> i32;
    fn SetPriorityClass(hProcess: isize, dwPriorityClass: u32) -> i32;
    fn GetProcessAffinityMask(
        hProcess: isize,
        lpProcessAffinityMask: *mut usize,
        lpSystemAffinityMask: *mut usize,
    ) -> i32;
    fn SetProcessAffinityMask(hProcess: isize, dwProcessAffinityMask: usize) -> i32;
    fn CloseHandle(hObject: isize) -> i32;
    fn GetLastError() -> u32;
}

#[link(name = "ntdll")]
extern "system" {
    fn NtSuspendProcess(ProcessHandle: isize) -> i32;
    fn NtResumeProcess(ProcessHandle: isize) -> i32;
}

struct ScopedHandle(isize);

impl Drop for ScopedHandle {
    fn drop(&mut self) {
        if self.0 != 0 {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
}

// ─── Process Icon Cache (1-hour TTL, caches both hits and misses) ───

static ICON_CACHE: OnceLock<KeyedTtlCache<Option<String>>> = OnceLock::new();

fn get_icon_cache() -> &'static KeyedTtlCache<Option<String>> {
    ICON_CACHE.get_or_init(|| KeyedTtlCache::new(Duration::from_secs(3600)))
}

/// Critical Windows processes whose termination or suspension can trigger a BSOD (`CRITICAL_PROCESS_DIED`),
/// session hang, or security subsystem crash.
const CRITICAL_PROCESS_NAMES: &[&str] = &[
    "csrss.exe",
    "smss.exe",
    "wininit.exe",
    "winlogon.exe",
    "services.exe",
    "lsass.exe",
    "fontdrvhost.exe",
    "dwm.exe",
];

fn is_critical_process_name(name: &str) -> bool {
    let trimmed = name.trim();
    CRITICAL_PROCESS_NAMES.iter().any(|&crit| {
        crit.eq_ignore_ascii_case(trimmed)
            || crit
                .strip_suffix(".exe")
                .map(|stem| stem.eq_ignore_ascii_case(trimmed))
                .unwrap_or(false)
    })
}

/// Validate that a PID and optional process name do not refer to PID 0, PID 4,
/// the running AIO Troubleshooter process itself, or a critical OS process.
fn validate_protected_process(pid: u32, name: Option<&str>) -> Result<(), String> {
    if pid == 0 || pid == 4 {
        return Err(format!(
            "Refusing operation on protected Windows kernel/system PID {}.",
            pid
        ));
    }
    if pid == std::process::id() {
        return Err("Refusing operation on AIO Troubleshooter itself.".to_string());
    }
    if let Some(proc_name) = name {
        if is_critical_process_name(proc_name) {
            return Err(format!(
                "Refusing operation on critical Windows process '{}' (PID: {}).",
                proc_name, pid
            ));
        }
    }
    Ok(())
}

/// Validates PID and also checks the live process image name against `CRITICAL_PROCESS_NAMES`.
fn validate_protected_process_by_pid(pid: u32) -> Result<(), String> {
    validate_protected_process(pid, None)?;
    let mut sys = System::new();
    let target_pid = Pid::from_u32(pid);
    sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[target_pid]), false);
    if let Some(proc_ref) = sys.process(target_pid) {
        let name = proc_ref.name().to_string_lossy();
        validate_protected_process(pid, Some(&name))?;
    }
    Ok(())
}

#[derive(Debug, Serialize, Clone)]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    pub cpu_usage: f32,
    pub memory_mb: f64,
    pub status: String,
    pub path: Option<String>,
    pub disk_read_bytes: u64,
    pub disk_write_bytes: u64,
    pub parent_pid: Option<u32>,
    pub net_bytes_sent: u64,
    pub net_bytes_recv: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct ProcessDetails {
    pub pid: u32,
    pub name: String,
    pub cpu_usage: f32,
    pub memory_mb: f64,
    pub status: String,
    pub path: Option<String>,
    pub command_line: Option<String>,
    pub user: Option<String>,
    pub parent_pid: Option<u32>,
    pub thread_count: Option<u32>,
    pub start_time: Option<String>,
    pub description: Option<String>,
    pub company: Option<String>,
    pub priority: Option<String>,
}

/// Returns a list of all running processes with memory > 0.
/// Uses shared System state — the natural 2-second polling interval from the
/// frontend provides the CPU usage delta, so no sleep is needed.
#[tauri::command]
pub async fn get_processes(
    sys_state: State<'_, Arc<Mutex<System>>>,
) -> Result<Vec<ProcessInfo>, String> {
    let sys_arc = Arc::clone(&sys_state);

    tokio::task::spawn_blocking(move || {
        let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

        let mut processes: Vec<ProcessInfo> = sys
            .processes()
            .values()
            .filter(|p| p.memory() > 0)
            .map(|p| {
                let status_str = match p.status() {
                    sysinfo::ProcessStatus::Run => "Running",
                    sysinfo::ProcessStatus::Sleep => "Sleeping",
                    sysinfo::ProcessStatus::Stop => "Stopped",
                    sysinfo::ProcessStatus::Zombie => "Zombie",
                    _ => "Unknown",
                };

                let path = p.exe().map(|e| e.to_string_lossy().to_string());

                let disk = p.disk_usage();

                ProcessInfo {
                    pid: p.pid().as_u32(),
                    name: p.name().to_string_lossy().to_string(),
                    cpu_usage: p.cpu_usage(),
                    memory_mb: p.memory() as f64 / (1024.0 * 1024.0),
                    status: status_str.to_string(),
                    path,
                    disk_read_bytes: disk.read_bytes,
                    disk_write_bytes: disk.written_bytes,
                    parent_pid: p.parent().map(|pp| pp.as_u32()),
                    net_bytes_sent: 0,
                    net_bytes_recv: 0,
                }
            })
            .collect();

        // Sort by memory descending for the frontend
        processes.sort_by(|a, b| {
            b.memory_mb
                .partial_cmp(&a.memory_mb)
                .unwrap_or(std::cmp::Ordering::Equal)
        });

        Ok(processes)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get detailed information about a specific process by PID.
#[tauri::command]
pub async fn get_process_details(
    pid: u32,
    sys_state: State<'_, Arc<Mutex<System>>>,
) -> Result<ProcessDetails, String> {
    let sys_arc = Arc::clone(&sys_state);

    tokio::task::spawn_blocking(move || {
        // Lock, refresh ONLY the target PID so global CPU% deltas aren't wiped, then drop lock
        let (
            name,
            cpu_usage,
            memory_mb,
            status_str,
            path,
            command_line,
            parent_pid,
            thread_count,
            start_time,
        ) = {
            let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
            let target_pid = Pid::from_u32(pid);
            sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[target_pid]), true);

            let process = sys
                .process(target_pid)
                .ok_or_else(|| format!("Process with PID {} not found", pid))?;

            let name = process.name().to_string_lossy().to_string();
            let path = process.exe().map(|e| e.to_string_lossy().to_string());
            let parent_pid = process.parent().map(|p| p.as_u32());

            let status_str = match process.status() {
                sysinfo::ProcessStatus::Run => "Running",
                sysinfo::ProcessStatus::Sleep => "Sleeping",
                sysinfo::ProcessStatus::Stop => "Stopped",
                sysinfo::ProcessStatus::Zombie => "Zombie",
                _ => "Unknown",
            };

            let cmd_line = process
                .cmd()
                .iter()
                .map(|s| s.to_string_lossy().to_string())
                .collect::<Vec<String>>()
                .join(" ");
            let command_line = if cmd_line.is_empty() {
                None
            } else {
                Some(cmd_line)
            };

            let thread_count = Some(process.tasks().map(|t| t.len() as u32).unwrap_or(0));

            let start_time = {
                let ts = process.start_time();
                if ts > 0 {
                    let dt = chrono::DateTime::from_timestamp(ts as i64, 0);
                    dt.map(|d| {
                        let local: chrono::DateTime<chrono::Local> = d.into();
                        local.format("%Y-%m-%d %H:%M:%S").to_string()
                    })
                } else {
                    None
                }
            };

            Ok::<_, String>((
                name,
                process.cpu_usage(),
                process.memory() as f64 / (1024.0 * 1024.0),
                status_str.to_string(),
                path,
                command_line,
                parent_pid,
                thread_count,
                start_time,
            ))
        }?;

        // Get description, company, and priority via PowerShell (lock is dropped)
        let (description, company, priority) = if let Some(ref exe_path) = path {
            let script = format!(
                r#"$info = Get-ItemProperty -LiteralPath $env:AIO_EXE_PATH -ErrorAction SilentlyContinue
$ver = $info.VersionInfo
$proc = Get-Process -Id {} -ErrorAction SilentlyContinue
$pri = if ($proc) {{ $proc.PriorityClass }} else {{ '' }}
[PSCustomObject]@{{ Description=$ver.FileDescription; Company=$ver.CompanyName; Priority=[string]$pri }} | ConvertTo-Json"#,
                pid
            );
            match run_powershell_env(&script, &[("AIO_EXE_PATH", exe_path)]) {
                Ok(raw) if !raw.is_empty() => {
                    let parsed: serde_json::Value = serde_json::from_str(&raw).unwrap_or_default();
                    let desc = parsed
                        .get("Description")
                        .and_then(|v| v.as_str())
                        .map(String::from);
                    let comp = parsed
                        .get("Company")
                        .and_then(|v| v.as_str())
                        .map(String::from);
                    let pri = parsed
                        .get("Priority")
                        .and_then(|v| v.as_str())
                        .filter(|s| !s.is_empty())
                        .map(String::from);
                    (desc, comp, pri)
                }
                _ => (None, None, None),
            }
        } else {
            (None, None, None)
        };

        Ok(ProcessDetails {
            pid,
            name,
            cpu_usage,
            memory_mb,
            status: status_str,
            path,
            command_line,
            user: None,
            parent_pid,
            thread_count,
            start_time,
            description,
            company,
            priority,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

fn extract_process_icons_batch(exe_paths: Vec<String>) -> HashMap<String, String> {
    let cache = get_icon_cache();
    let mut out = HashMap::new();
    let mut uncached: Vec<String> = Vec::new();
    let mut seen_uncached: HashSet<String> = HashSet::new();

    for path in exe_paths {
        if path.trim().is_empty() {
            continue;
        }
        match cache.get(&path) {
            Some(Some(b64)) => {
                out.insert(path, b64);
            }
            Some(None) => {
                // Negative cache hit — already confirmed unavailable within the last hour
            }
            None => {
                if seen_uncached.insert(path.clone()) {
                    uncached.push(path);
                }
            }
        }
    }

    if uncached.is_empty() {
        return out;
    }

    let script = r#"
Add-Type -AssemblyName System.Drawing
$result = @{}
$paths = $env:AIO_ICON_PATHS | ConvertFrom-Json
foreach ($p in @($paths)) {
    if ([string]::IsNullOrWhiteSpace($p)) { continue }
    try {
        if (Test-Path -LiteralPath $p -PathType Leaf -ErrorAction SilentlyContinue) {
            $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($p)
            if ($null -ne $icon) {
                $bmp = $icon.ToBitmap()
                $ms = New-Object System.IO.MemoryStream
                $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
                $b64 = [Convert]::ToBase64String($ms.ToArray())
                $ms.Dispose()
                $bmp.Dispose()
                $icon.Dispose()
                if ($b64) { $result[$p] = $b64 }
            }
        }
    } catch {}
}
$result | ConvertTo-Json -Compress
"#;

    // Chunk by 100 unique paths so $env:AIO_ICON_PATHS stays well under Win32's 32 KB env block limit
    for chunk in uncached.chunks(100) {
        let Ok(json_paths) = serde_json::to_string(chunk) else {
            continue;
        };

        if let Ok(raw) = run_powershell_env(script, &[("AIO_ICON_PATHS", &json_paths)]) {
            let trimmed = raw.trim();
            let extracted: HashMap<String, String> = if trimmed.is_empty() || trimmed == "null" {
                HashMap::new()
            } else {
                serde_json::from_str(trimmed).unwrap_or_default()
            };

            for path in chunk {
                if let Some(b64) = extracted.get(path).filter(|s| !s.is_empty()) {
                    cache.set(path.clone(), Some(b64.clone()));
                    out.insert(path.clone(), b64.clone());
                } else {
                    cache.set(path.clone(), None);
                }
            }
        }
    }

    out
}

/// Extract the icon from an executable as a base64-encoded PNG string.
#[tauri::command]
pub async fn get_process_icon(exe_path: String) -> Result<Option<String>, String> {
    if exe_path.trim().is_empty() {
        return Ok(None);
    }
    if let Some(cached) = get_icon_cache().get(&exe_path) {
        return Ok(cached);
    }
    tokio::task::spawn_blocking(move || {
        let mut map = extract_process_icons_batch(vec![exe_path.clone()]);
        Ok(map.remove(&exe_path))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Batch-extract process icons as base64-encoded PNG strings, backed by a 1-hour TTL cache.
#[tauri::command]
pub async fn get_process_icons(
    exe_paths: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    tokio::task::spawn_blocking(move || Ok(extract_process_icons_batch(exe_paths)))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Kills a process by PID. Returns success message or error.
#[tauri::command]
pub async fn kill_process(
    pid: u32,
    sys_state: State<'_, Arc<Mutex<System>>>,
) -> Result<String, String> {
    validate_protected_process(pid, None)?;
    let sys_arc = Arc::clone(&sys_state);

    tokio::task::spawn_blocking(move || {
        let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
        let target_pid = Pid::from_u32(pid);
        sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[target_pid]), true);

        let process = sys
            .process(target_pid)
            .ok_or_else(|| format!("Process with PID {} not found", pid))?;

        let name = process.name().to_string_lossy().to_string();
        validate_protected_process(pid, Some(&name))?;

        if process.kill() {
            Ok(format!(
                "Successfully killed process '{}' (PID: {})",
                name, pid
            ))
        } else {
            Err(format!(
                "Failed to kill process '{}' (PID: {}). It may require higher privileges or is a protected system process.",
                name, pid
            ))
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Set process priority class natively via Win32 SetPriorityClass.
/// Valid levels: "Idle", "BelowNormal", "Normal", "AboveNormal", "High", "Realtime"
#[tauri::command]
pub async fn set_process_priority(pid: u32, priority: String) -> Result<String, String> {
    validate_protected_process(pid, None)?;
    let priority_class = match priority.as_str() {
        "Idle" => IDLE_PRIORITY_CLASS,
        "BelowNormal" => BELOW_NORMAL_PRIORITY_CLASS,
        "Normal" => NORMAL_PRIORITY_CLASS,
        "AboveNormal" => ABOVE_NORMAL_PRIORITY_CLASS,
        "High" => HIGH_PRIORITY_CLASS,
        "Realtime" => REALTIME_PRIORITY_CLASS,
        _ => return Err(format!("Invalid priority: {}", priority)),
    };

    tokio::task::spawn_blocking(move || {
        validate_protected_process_by_pid(pid)?;
        let raw_handle = unsafe { OpenProcess(PROCESS_SET_INFORMATION, 0, pid) };
        if raw_handle == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to open process PID {} (Win32 error {})",
                pid, err
            ));
        }
        let handle = ScopedHandle(raw_handle);

        let ok = unsafe { SetPriorityClass(handle.0, priority_class) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to set priority for PID {} (Win32 error {})",
                pid, err
            ));
        }
        Ok(format!("Set PID {} priority to {}", pid, priority))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Kill a process and all of its descendant (child) processes.
/// Enumerates children recursively, kills bottom-up (leaves first).
#[tauri::command]
pub async fn kill_process_tree(
    pid: u32,
    sys_state: State<'_, Arc<Mutex<System>>>,
) -> Result<String, String> {
    validate_protected_process(pid, None)?;
    let sys_arc = Arc::clone(&sys_state);

    tokio::task::spawn_blocking(move || {
        let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

        let root_pid = Pid::from_u32(pid);

        let root_proc = sys
            .process(root_pid)
            .ok_or_else(|| format!("Process with PID {} not found", pid))?;
        let root_name = root_proc.name().to_string_lossy().to_string();
        validate_protected_process(pid, Some(&root_name))?;

        // Collect all descendant PIDs recursively
        fn collect_descendants(sys: &System, parent: Pid, result: &mut Vec<Pid>) {
            for (child_pid, process) in sys.processes() {
                if process.parent() == Some(parent) && *child_pid != parent {
                    collect_descendants(sys, *child_pid, result);
                    result.push(*child_pid);
                }
            }
        }

        let mut to_kill: Vec<Pid> = Vec::new();
        collect_descendants(&sys, root_pid, &mut to_kill);
        // Add the root process last (kill children first)
        to_kill.push(root_pid);

        let total = to_kill.len();
        let mut killed = 0;
        let mut failed = 0;

        for target_pid in &to_kill {
            if let Some(process) = sys.process(*target_pid) {
                let child_name = process.name().to_string_lossy();
                if validate_protected_process(target_pid.as_u32(), Some(&child_name)).is_err() {
                    failed += 1;
                    continue;
                }
                if process.kill() {
                    killed += 1;
                } else {
                    failed += 1;
                }
            }
        }

        if failed == 0 {
            Ok(format!(
                "Killed process tree '{}' ({} process{})",
                root_name,
                killed,
                if killed != 1 { "es" } else { "" }
            ))
        } else {
            Ok(format!(
                "Killed {}/{} processes in tree '{}'. {} failed (protected or requires higher privileges).",
                killed, total, root_name, failed
            ))
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Suspend (freeze) a process by PID natively via `ntdll!NtSuspendProcess`.
#[tauri::command]
pub async fn suspend_process(pid: u32) -> Result<String, String> {
    validate_protected_process(pid, None)?;

    tokio::task::spawn_blocking(move || {
        validate_protected_process_by_pid(pid)?;
        let raw_handle = unsafe { OpenProcess(PROCESS_SUSPEND_RESUME, 0, pid) };
        if raw_handle == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to open process PID {} for suspend (Win32 error {})",
                pid, err
            ));
        }
        let handle = ScopedHandle(raw_handle);

        let status = unsafe { NtSuspendProcess(handle.0) };
        if status == 0 {
            Ok(format!("Suspended process PID {}", pid))
        } else {
            Err(format!(
                "Failed to suspend process PID {} (NTSTATUS 0x{:08X})",
                pid, status as u32
            ))
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Resume (unfreeze) a suspended process by PID natively via `ntdll!NtResumeProcess`.
#[tauri::command]
pub async fn resume_process(pid: u32) -> Result<String, String> {
    validate_protected_process(pid, None)?;

    tokio::task::spawn_blocking(move || {
        validate_protected_process_by_pid(pid)?;
        let raw_handle = unsafe { OpenProcess(PROCESS_SUSPEND_RESUME, 0, pid) };
        if raw_handle == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to open process PID {} for resume (Win32 error {})",
                pid, err
            ));
        }
        let handle = ScopedHandle(raw_handle);

        let status = unsafe { NtResumeProcess(handle.0) };
        if status == 0 {
            Ok(format!("Resumed process PID {}", pid))
        } else {
            Err(format!(
                "Failed to resume process PID {} (NTSTATUS 0x{:08X})",
                pid, status as u32
            ))
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Get the CPU affinity mask for a process.
/// Returns the number of logical CPUs and which cores are assigned.
#[derive(Debug, Serialize, Clone)]
pub struct AffinityInfo {
    pub process_mask: u64,
    pub system_mask: u64,
    pub core_count: u32,
}

#[tauri::command]
pub async fn get_process_affinity(pid: u32) -> Result<AffinityInfo, String> {
    tokio::task::spawn_blocking(move || {
        let mut raw_handle = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) };
        if raw_handle == 0 {
            raw_handle = unsafe { OpenProcess(PROCESS_QUERY_INFORMATION, 0, pid) };
        }
        if raw_handle == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to open process PID {} for affinity query (Win32 error {})",
                pid, err
            ));
        }
        let handle = ScopedHandle(raw_handle);

        let mut proc_mask: usize = 0;
        let mut sys_mask: usize = 0;
        let ok = unsafe { GetProcessAffinityMask(handle.0, &mut proc_mask, &mut sys_mask) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to query affinity for PID {} (Win32 error {})",
                pid, err
            ));
        }

        let core_count = std::thread::available_parallelism()
            .map(|n| n.get() as u32)
            .unwrap_or(1);

        Ok(AffinityInfo {
            process_mask: proc_mask as u64,
            system_mask: sys_mask as u64,
            core_count,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Set the CPU affinity mask for a process natively via Win32 SetProcessAffinityMask.
/// The mask is a bitmask where bit N = core N (e.g., 0b1111 = cores 0-3).
#[tauri::command]
pub async fn set_process_affinity(pid: u32, mask: u64) -> Result<String, String> {
    validate_protected_process(pid, None)?;
    if mask == 0 {
        return Err(
            "Affinity mask cannot be zero — at least one core must be selected".to_string(),
        );
    }

    tokio::task::spawn_blocking(move || {
        validate_protected_process_by_pid(pid)?;
        let raw_handle = unsafe { OpenProcess(PROCESS_SET_INFORMATION, 0, pid) };
        if raw_handle == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to open process PID {} for affinity update (Win32 error {})",
                pid, err
            ));
        }
        let handle = ScopedHandle(raw_handle);

        let ok = unsafe { SetProcessAffinityMask(handle.0, mask as usize) };
        if ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to set affinity for PID {} (Win32 error {})",
                pid, err
            ));
        }

        let core_count = mask.count_ones();
        Ok(format!(
            "Set PID {} affinity to {} core{}",
            pid,
            core_count,
            if core_count != 1 { "s" } else { "" }
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Enable or disable Windows Efficiency Mode (EcoQoS) for a process.
/// Uses Win32 OpenProcess + SetProcessInformation (ProcessPowerThrottling) + SetPriorityClass.
#[tauri::command]
pub async fn set_efficiency_mode(pid: u32, enabled: bool) -> Result<String, String> {
    validate_protected_process(pid, None)?;

    tokio::task::spawn_blocking(move || {
        validate_protected_process_by_pid(pid)?;
        let raw_handle = unsafe { OpenProcess(PROCESS_SET_INFORMATION, 0, pid) };
        if raw_handle == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to open process PID {} for Efficiency Mode (Win32 error {})",
                pid, err
            ));
        }
        let handle = ScopedHandle(raw_handle);

        let throttling = ProcessPowerThrottlingState {
            version: 1,
            control_mask: 1,
            state_mask: if enabled { 1 } else { 0 },
        };

        let throttle_ok = unsafe {
            SetProcessInformation(
                handle.0,
                PROCESS_POWER_THROTTLING,
                &throttling as *const ProcessPowerThrottlingState as *const core::ffi::c_void,
                std::mem::size_of::<ProcessPowerThrottlingState>() as u32,
            )
        };
        if throttle_ok == 0 {
            let err = unsafe { GetLastError() };
            if err != ERROR_INVALID_PARAMETER {
                return Err(format!(
                    "Failed to apply EcoQoS power throttling to PID {} (Win32 error {})",
                    pid, err
                ));
            }
        }

        let priority_class = if enabled {
            IDLE_PRIORITY_CLASS
        } else {
            NORMAL_PRIORITY_CLASS
        };
        let prio_ok = unsafe { SetPriorityClass(handle.0, priority_class) };
        if prio_ok == 0 {
            let err = unsafe { GetLastError() };
            return Err(format!(
                "Failed to set priority class for PID {} (Win32 error {})",
                pid, err
            ));
        }

        Ok(format!(
            "Efficiency mode {} for PID {}",
            if enabled { "enabled" } else { "disabled" },
            pid
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

// ─── DLL Inspector ───

#[derive(Debug, Serialize, Clone)]
pub struct ProcessDll {
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
}

#[tauri::command]
pub async fn get_process_dlls(pid: u32) -> Result<Vec<ProcessDll>, String> {
    let pid_val = pid;
    tokio::task::spawn_blocking(move || {
        let script = format!(
            r#"try {{ Get-Process -Id {} -ErrorAction Stop | Select-Object -ExpandProperty Modules | ForEach-Object {{ [PSCustomObject]@{{ Name=$_.ModuleName; Path=$_.FileName; Size=[uint64]$_.ModuleMemorySize }} }} | ConvertTo-Json -Compress }} catch {{ '[]' }}"#,
            pid_val
        );

        match run_powershell(&script) {
            Ok(output) => {
                let trimmed = output.trim();
                if trimmed.is_empty() || trimmed == "[]" || trimmed == "null" {
                    return Ok(vec![]);
                }

                // Parse JSON — could be single object or array
                let parsed: serde_json::Value =
                    serde_json::from_str(trimmed).unwrap_or(serde_json::Value::Array(vec![]));

                let items = match parsed {
                    serde_json::Value::Array(arr) => arr,
                    obj @ serde_json::Value::Object(_) => vec![obj],
                    _ => vec![],
                };

                let dlls: Vec<ProcessDll> = items
                    .iter()
                    .filter_map(|item| {
                        Some(ProcessDll {
                            name: item.get("Name")?.as_str()?.to_string(),
                            path: item.get("Path")?.as_str().unwrap_or("").to_string(),
                            size_bytes: item.get("Size")?.as_u64().unwrap_or(0),
                        })
                    })
                    .collect();

                Ok(dlls)
            }
            Err(e) => Err(format!("Failed to get DLLs: {}", e)),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Compute SHA256 hash of a file (for VirusTotal lookup)
#[tauri::command]
pub async fn get_file_hash(path: String) -> Result<String, String> {
    reject_unc_path(&path)?;
    tokio::task::spawn_blocking(move || {
        let script = r#"try { (Get-FileHash -LiteralPath $env:AIO_FILE_PATH -Algorithm SHA256 -ErrorAction Stop).Hash } catch { '' }"#;
        match run_powershell_env(script, &[("AIO_FILE_PATH", &path)]) {
            Ok(output) => {
                let hash = output.trim().to_string();
                if hash.len() == 64 {
                    Ok(hash)
                } else {
                    Err(format!("Invalid hash: {}", hash))
                }
            }
            Err(e) => Err(format!("Hash error: {}", e)),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[derive(Debug, Serialize, Clone)]
pub struct ProcessConnection {
    pub local_addr: String,
    pub remote_addr: String,
    pub state: String,
    pub protocol: String,
}

#[tauri::command]
pub async fn get_process_connections(pid: u32) -> Result<Vec<ProcessConnection>, String> {
    let pid_val = pid;
    tokio::task::spawn_blocking(move || {
        let script = format!(
            r#"$tcp = Get-NetTCPConnection -OwningProcess {} -ErrorAction SilentlyContinue | Select-Object @{{N='Local';E={{"$($_.LocalAddress):$($_.LocalPort)"}}}}, @{{N='Remote';E={{"$($_.RemoteAddress):$($_.RemotePort)"}}}}, State; $udp = Get-NetUDPEndpoint -OwningProcess {} -ErrorAction SilentlyContinue | Select-Object @{{N='Local';E={{"$($_.LocalAddress):$($_.LocalPort)"}}}}, @{{N='Remote';E={{'*'}}}}, @{{N='State';E={{'Listen'}}}}; $all = @(); if($tcp) {{ $all += $tcp | ForEach-Object {{ [PSCustomObject]@{{Local=$_.Local;Remote=$_.Remote;State=$_.State;Proto='TCP'}} }} }}; if($udp) {{ $all += $udp | ForEach-Object {{ [PSCustomObject]@{{Local=$_.Local;Remote=$_.Remote;State=$_.State;Proto='UDP'}} }} }}; $all | ConvertTo-Json -Compress"#,
            pid_val, pid_val
        );
        match run_powershell(&script) {
            Ok(output) => {
                let trimmed = output.trim();
                if trimmed.is_empty() || trimmed == "null" {
                    return Ok(vec![]);
                }
                let parsed: serde_json::Value =
                    serde_json::from_str(trimmed).unwrap_or(serde_json::Value::Array(vec![]));
                let items = match parsed {
                    serde_json::Value::Array(arr) => arr,
                    obj @ serde_json::Value::Object(_) => vec![obj],
                    _ => vec![],
                };
                let conns: Vec<ProcessConnection> = items
                    .iter()
                    .filter_map(|item| {
                        Some(ProcessConnection {
                            local_addr: item.get("Local")?.as_str()?.to_string(),
                            remote_addr: item.get("Remote")?.as_str().unwrap_or("*").to_string(),
                            state: item.get("State")?.as_str().unwrap_or("").to_string(),
                            protocol: item.get("Proto")?.as_str().unwrap_or("TCP").to_string(),
                        })
                    })
                    .collect();
                Ok(conns)
            }
            Err(e) => Err(format!("Connection query error: {}", e)),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_blocks_protected_pids_and_critical_os_processes() {
        assert!(validate_protected_process(0, None).is_err());
        assert!(validate_protected_process(4, None).is_err());
        assert!(validate_protected_process(std::process::id(), None).is_err());

        for proc_name in [
            "csrss.exe",
            "CSRSS",
            "smss.exe",
            "wininit.exe",
            "winlogon.exe",
            "services.exe",
            "lsass.exe",
            "fontdrvhost.exe",
            "dwm.exe",
        ] {
            assert!(validate_protected_process(99999, Some(proc_name)).is_err());
        }

        assert!(validate_protected_process(99999, Some("notepad.exe")).is_ok());
    }

    #[tokio::test]
    async fn test_suspend_process_blocks_self_and_pid_4() {
        assert!(suspend_process(0).await.is_err());
        assert!(suspend_process(4).await.is_err());
        assert!(suspend_process(std::process::id()).await.is_err());
    }

    #[tokio::test]
    async fn test_efficiency_mode_blocks_protected_pids() {
        assert!(set_efficiency_mode(0, true).await.is_err());
        assert!(set_efficiency_mode(4, true).await.is_err());
        assert!(set_efficiency_mode(std::process::id(), true).await.is_err());
    }

    #[tokio::test]
    async fn test_process_icon_cache_hits_and_misses() {
        let cache = get_icon_cache();
        let hit_key = "__unit_test_cached_hit__.exe";
        let miss_key = "__unit_test_cached_miss__.exe";
        cache.set(hit_key, Some("iVBORw0KGgo=".to_string()));
        cache.set(miss_key, None);

        let batch = get_process_icons(vec![
            hit_key.to_string(),
            miss_key.to_string(),
            "".to_string(),
        ])
        .await
        .expect("get_process_icons should succeed");

        assert_eq!(batch.get(hit_key), Some(&"iVBORw0KGgo=".to_string()));
        assert!(!batch.contains_key(miss_key));

        let single_hit = get_process_icon(hit_key.to_string())
            .await
            .expect("get_process_icon hit");
        assert_eq!(single_hit, Some("iVBORw0KGgo=".to_string()));

        let single_miss = get_process_icon(miss_key.to_string())
            .await
            .expect("get_process_icon miss");
        assert_eq!(single_miss, None);
    }

    #[tokio::test]
    async fn test_live_batch_icon_extraction_and_ecoqos_win32() {
        let cmd_exe = crate::utils::powershell::system32_exe("cmd.exe")
            .to_string_lossy()
            .to_string();
        let missing_exe = r"C:\Windows\System32\__definitely_nonexistent_binary__.exe".to_string();

        let icons = get_process_icons(vec![cmd_exe.clone(), missing_exe.clone()])
            .await
            .expect("batch icon extraction should succeed");
        assert!(
            icons.get(&cmd_exe).map(|s| s.len() > 32).unwrap_or(false),
            "cmd.exe should yield a non-empty base64 PNG icon"
        );
        assert!(!icons.contains_key(&missing_exe));
        // Negative result should now be cached as Some(None)
        assert_eq!(get_icon_cache().get(&missing_exe), Some(None));

        // Spawn a short-lived benign child process to verify Win32 EcoQoS FFI end-to-end
        use std::os::windows::process::CommandExt;
        let mut child = std::process::Command::new(&cmd_exe)
            .args(["/C", "ping", "-n", "10", "127.0.0.1"])
            .creation_flags(0x08000000)
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .spawn()
            .expect("spawn benign child process");

        let child_pid = child.id();
        let enable_res = set_efficiency_mode(child_pid, true).await;
        let disable_res = set_efficiency_mode(child_pid, false).await;
        let _ = child.kill();
        let _ = child.wait();

        assert!(
            enable_res.is_ok(),
            "EcoQoS enable should succeed on child PID: {:?}",
            enable_res
        );
        assert!(
            disable_res.is_ok(),
            "EcoQoS disable should succeed on child PID: {:?}",
            disable_res
        );
    }

    #[tokio::test]
    async fn test_get_process_affinity_native_win32() {
        let info = get_process_affinity(std::process::id())
            .await
            .expect("native get_process_affinity should succeed");
        assert!(info.process_mask > 0);
        assert!(info.system_mask > 0);
        assert!(info.core_count > 0);
    }
}
