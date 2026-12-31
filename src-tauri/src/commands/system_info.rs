use serde::Serialize;
use std::net::UdpSocket;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use sysinfo::{Disks, Networks, System};
use tauri::State;

use crate::utils::cache::TtlCache;
use crate::utils::powershell::{run_powershell, system32_exe};

const CREATE_NO_WINDOW: u32 = 0x08000000;

// ─── Win32 FFI: Kernel32 Performance Information & PDH Disk Counters ───

#[repr(C)]
struct PerformanceInformation {
    cb: u32,
    commit_total: usize,
    commit_limit: usize,
    commit_peak: usize,
    physical_total: usize,
    physical_available: usize,
    system_cache: usize,
    kernel_total: usize,
    kernel_paged: usize,
    kernel_nonpaged: usize,
    page_size: usize,
    handle_count: u32,
    process_count: u32,
    thread_count: u32,
}

#[link(name = "kernel32")]
extern "system" {
    fn K32GetPerformanceInfo(
        pPerformanceInformation: *mut PerformanceInformation,
        cb: u32,
    ) -> i32;
}

const PDH_FMT_LARGE: u32 = 0x0000_0400;
const PDH_CSTATUS_VALID_DATA: u32 = 0x0000_0000;
const PDH_CSTATUS_NEW_DATA: u32 = 0x0000_0001;

#[repr(C)]
struct PdhFmtCounterValueLarge {
    c_status: u32,
    large_value: i64,
}

#[link(name = "pdh")]
extern "system" {
    fn PdhOpenQueryW(
        szDataSource: *const u16,
        dwUserData: usize,
        phQuery: *mut isize,
    ) -> i32;
    fn PdhAddEnglishCounterW(
        hQuery: isize,
        szFullCounterPath: *const u16,
        dwUserData: usize,
        phCounter: *mut isize,
    ) -> i32;
    fn PdhCollectQueryData(hQuery: isize) -> i32;
    fn PdhGetFormattedCounterValue(
        hCounter: isize,
        dwFormat: u32,
        lpdwType: *mut u32,
        pValue: *mut PdhFmtCounterValueLarge,
    ) -> i32;
    fn PdhCloseQuery(hQuery: isize) -> i32;
}

fn encode_utf16_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

struct SingleflightGuard<'a>(&'a AtomicBool);

impl Drop for SingleflightGuard<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

// ─── Public Structs ───

#[derive(Debug, Serialize, Clone)]
pub struct DiskInfo {
    pub name: String,
    pub mount_point: String,
    pub disk_type: String,
    pub file_system: String,
    pub total: u64,
    pub used: u64,
}

#[derive(Debug, Serialize, Clone)]
pub struct SystemStats {
    pub cpu_usage: f32,
    pub per_core_usage: Vec<f32>,
    pub ram_used: u64,
    pub ram_total: u64,
    pub disk_used: u64,
    pub disk_total: u64,
    pub disks: Vec<DiskInfo>,
    pub internal_ip: String,
    pub external_ip: String,
    pub net_rx_bytes: u64,
    pub net_tx_bytes: u64,
    pub gpu_usage: Option<f32>,
    pub gpu_memory_used: Option<u64>,
    pub gpu_memory_total: Option<u64>,
    pub cpu_speed_mhz: Option<u32>,
    pub disk_read_bytes: u64,
    pub disk_write_bytes: u64,
    pub ram_available: u64,
    pub swap_used: u64,
    pub swap_total: u64,
    pub ram_cached: Option<u64>,
    pub ram_committed: Option<u64>,
    pub ram_commit_limit: Option<u64>,
    pub ram_paged_pool: Option<u64>,
    pub ram_non_paged_pool: Option<u64>,
}

#[derive(Debug, Serialize, Clone)]
pub struct SystemSpecs {
    pub os_version: String,
    pub cpu_name: String,
    pub gpu_name: String,
    pub uptime: String,
    pub hostname: String,
}

// ─── Internal IP Cache (pure-Rust UDP routing lookup, 15s TTL, 0 subprocesses) ───

static INTERNAL_IP_CACHE: OnceLock<TtlCache<String>> = OnceLock::new();

fn query_internal_ip() -> String {
    UdpSocket::bind("0.0.0.0:0")
        .and_then(|s| {
            s.connect("8.8.8.8:80")?;
            s.local_addr()
        })
        .map(|a| a.ip().to_string())
        .ok()
        .filter(|ip| ip != "0.0.0.0")
        .unwrap_or_else(|| "Unavailable".to_string())
}

fn get_cached_internal_ip() -> String {
    let cache = INTERNAL_IP_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(15)));
    if let Some(ip) = cache.get() {
        return ip;
    }
    let ip = query_internal_ip();
    cache.set(ip.clone());
    ip
}

// ─── External IP Cache (non-blocking singleflight every 60 seconds) ───

static EXTERNAL_IP_CACHE: OnceLock<Mutex<(String, Option<Instant>)>> = OnceLock::new();
static EXTERNAL_IP_REFRESHING: AtomicBool = AtomicBool::new(false);
static EXTERNAL_IP_ENABLED: AtomicBool = AtomicBool::new(true);

#[tauri::command]
pub fn set_external_ip_enabled(enabled: bool) {
    EXTERNAL_IP_ENABLED.store(enabled, Ordering::Release);
    if let Some(cache) = EXTERNAL_IP_CACHE.get() {
        let mut guard = cache.lock().unwrap_or_else(|e| e.into_inner());
        if !enabled {
            *guard = ("Disabled".to_string(), None);
        } else if guard.0 == "Disabled" {
            *guard = ("Fetching...".to_string(), None);
        }
    }
}

fn query_external_ip() -> String {
    Command::new(system32_exe("curl.exe"))
        .args(["-s", "--max-time", "3", "https://api.ipify.org"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .and_then(|out| {
            if out.status.success() {
                let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
                if !s.is_empty() && s.len() <= 64 {
                    Some(s)
                } else {
                    None
                }
            } else {
                None
            }
        })
        .unwrap_or_else(|| "Unavailable".to_string())
}

fn get_cached_external_ip() -> String {
    if !EXTERNAL_IP_ENABLED.load(Ordering::Acquire) {
        return "Disabled".to_string();
    }

    let cache = EXTERNAL_IP_CACHE.get_or_init(|| Mutex::new(("Fetching...".to_string(), None)));

    let (current, needs_refresh) = {
        let guard = cache.lock().unwrap_or_else(|e| e.into_inner());
        let stale = match guard.1 {
            Some(ts) => ts.elapsed() >= Duration::from_secs(60),
            None => true,
        };
        (guard.0.clone(), stale)
    };

    if needs_refresh
        && EXTERNAL_IP_REFRESHING
            .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
            .is_ok()
    {
        std::thread::spawn(|| {
            let _reset = SingleflightGuard(&EXTERNAL_IP_REFRESHING);
            let ip = query_external_ip();
            if let Some(cache) = EXTERNAL_IP_CACHE.get() {
                let mut guard = cache.lock().unwrap_or_else(|e| e.into_inner());
                *guard = (ip, Some(Instant::now()));
            }
        });
    }

    current
}

// ─── GPU Data Cache (one-time nvidia-smi path discovery, 5s TTL, lock-free I/O) ───

#[derive(Debug, Clone, Default)]
struct GpuData {
    gpu_usage: Option<f32>,
    gpu_memory_used: Option<u64>,
    gpu_memory_total: Option<u64>,
}

static NVIDIA_SMI_PATH: OnceLock<Option<PathBuf>> = OnceLock::new();
static GPU_CACHE: OnceLock<Mutex<(GpuData, Option<Instant>)>> = OnceLock::new();
static GPU_REFRESHING: AtomicBool = AtomicBool::new(false);

fn get_nvidia_smi_path() -> Option<&'static Path> {
    NVIDIA_SMI_PATH
        .get_or_init(|| {
            let sys32 = system32_exe("nvidia-smi.exe");
            if sys32.exists() {
                return Some(sys32);
            }
            let nvsmi = PathBuf::from(r"C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe");
            if nvsmi.exists() {
                return Some(nvsmi);
            }
            None
        })
        .as_deref()
}

fn query_nvidia_gpu(smi_path: &Path) -> GpuData {
    let output = Command::new(smi_path)
        .args([
            "--query-gpu=utilization.gpu,memory.used,memory.total",
            "--format=csv,noheader,nounits",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    match output {
        Ok(out) if out.status.success() => {
            let stdout = String::from_utf8_lossy(&out.stdout);
            let first_line = stdout.lines().next().unwrap_or("");
            let parts: Vec<&str> = first_line.split(',').map(|s| s.trim()).collect();
            if parts.len() >= 3 {
                GpuData {
                    gpu_usage: parts[0].parse::<f32>().ok(),
                    gpu_memory_used: parts[1].parse::<u64>().ok(),
                    gpu_memory_total: parts[2].parse::<u64>().ok(),
                }
            } else {
                GpuData::default()
            }
        }
        _ => GpuData::default(),
    }
}

fn get_cached_gpu_data() -> GpuData {
    let Some(smi_path) = get_nvidia_smi_path() else {
        return GpuData::default();
    };

    let cache = GPU_CACHE.get_or_init(|| Mutex::new((GpuData::default(), None)));
    let (current, is_first, needs_refresh) = {
        let guard = cache.lock().unwrap_or_else(|e| e.into_inner());
        match guard.1 {
            Some(ts) => (guard.0.clone(), false, ts.elapsed() >= Duration::from_secs(5)),
            None => (guard.0.clone(), true, true),
        }
    };

    if !needs_refresh {
        return current;
    }

    if GPU_REFRESHING
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_ok()
    {
        if is_first {
            let _reset = SingleflightGuard(&GPU_REFRESHING);
            let data = query_nvidia_gpu(smi_path);
            let mut guard = cache.lock().unwrap_or_else(|e| e.into_inner());
            *guard = (data.clone(), Some(Instant::now()));
            return data;
        }

        std::thread::spawn(move || {
            let _reset = SingleflightGuard(&GPU_REFRESHING);
            let data = query_nvidia_gpu(smi_path);
            if let Some(cache) = GPU_CACHE.get() {
                let mut guard = cache.lock().unwrap_or_else(|e| e.into_inner());
                *guard = (data, Some(Instant::now()));
            }
        });
    }

    current
}

// ─── Disk I/O Cache (persistent Win32 PDH query, 0 subprocesses) ───

#[derive(Debug, Clone, Default)]
struct DiskIoData {
    read: u64,
    write: u64,
}

struct PdhDiskCounters {
    query: isize,
    read_counter: isize,
    write_counter: isize,
}

impl PdhDiskCounters {
    fn new() -> Option<Self> {
        let mut query: isize = 0;
        let status = unsafe { PdhOpenQueryW(std::ptr::null(), 0, &mut query) };
        if status != 0 || query == 0 {
            return None;
        }

        let read_path = encode_utf16_null(r"\PhysicalDisk(_Total)\Disk Read Bytes/sec");
        let write_path = encode_utf16_null(r"\PhysicalDisk(_Total)\Disk Write Bytes/sec");

        let mut read_counter: isize = 0;
        let mut write_counter: isize = 0;

        let r_status =
            unsafe { PdhAddEnglishCounterW(query, read_path.as_ptr(), 0, &mut read_counter) };
        if r_status != 0 {
            unsafe {
                let _ = PdhCloseQuery(query);
            }
            return None;
        }

        let w_status =
            unsafe { PdhAddEnglishCounterW(query, write_path.as_ptr(), 0, &mut write_counter) };
        if w_status != 0 {
            unsafe {
                let _ = PdhCloseQuery(query);
            }
            return None;
        }

        // Baseline sample for rate counter calculation
        unsafe {
            let _ = PdhCollectQueryData(query);
        }

        Some(Self {
            query,
            read_counter,
            write_counter,
        })
    }

    fn sample(&mut self) -> DiskIoData {
        let status = unsafe { PdhCollectQueryData(self.query) };
        if status != 0 {
            return DiskIoData::default();
        }

        DiskIoData {
            read: Self::read_large_counter(self.read_counter),
            write: Self::read_large_counter(self.write_counter),
        }
    }

    fn read_large_counter(counter: isize) -> u64 {
        let mut val = PdhFmtCounterValueLarge {
            c_status: 0,
            large_value: 0,
        };
        let status = unsafe {
            PdhGetFormattedCounterValue(counter, PDH_FMT_LARGE, std::ptr::null_mut(), &mut val)
        };
        if status == 0
            && (val.c_status == PDH_CSTATUS_VALID_DATA || val.c_status == PDH_CSTATUS_NEW_DATA)
            && val.large_value >= 0
        {
            val.large_value as u64
        } else {
            0
        }
    }
}

impl Drop for PdhDiskCounters {
    fn drop(&mut self) {
        if self.query != 0 {
            unsafe {
                let _ = PdhCloseQuery(self.query);
            }
        }
    }
}

static PDH_DISK_COUNTERS: OnceLock<Mutex<Option<PdhDiskCounters>>> = OnceLock::new();
static DISK_IO_CACHE: OnceLock<TtlCache<DiskIoData>> = OnceLock::new();

fn get_cached_disk_io() -> DiskIoData {
    let cache = DISK_IO_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(2)));
    if let Some(cached) = cache.get() {
        return cached;
    }

    let counters_lock = PDH_DISK_COUNTERS.get_or_init(|| Mutex::new(PdhDiskCounters::new()));
    let mut guard = counters_lock.lock().unwrap_or_else(|e| e.into_inner());
    let data = match guard.as_mut() {
        Some(counters) => counters.sample(),
        None => DiskIoData::default(),
    };
    drop(guard);

    cache.set(data.clone());
    data
}

// ─── Memory Composition Cache (Win32 K32GetPerformanceInfo, 5s TTL, 0 subprocesses) ───

#[derive(Debug, Clone, Default)]
struct MemoryComposition {
    cached: Option<u64>,
    committed: Option<u64>,
    commit_limit: Option<u64>,
    paged_pool: Option<u64>,
    non_paged_pool: Option<u64>,
}

static MEMORY_COMP_CACHE: OnceLock<TtlCache<MemoryComposition>> = OnceLock::new();

fn query_memory_composition() -> MemoryComposition {
    let mut info: PerformanceInformation = unsafe { std::mem::zeroed() };
    let cb = std::mem::size_of::<PerformanceInformation>() as u32;
    info.cb = cb;

    let ok = unsafe { K32GetPerformanceInfo(&mut info, cb) };
    if ok != 0 && info.page_size > 0 {
        let page_size = info.page_size as u64;
        MemoryComposition {
            cached: Some((info.system_cache as u64).saturating_mul(page_size)),
            committed: Some((info.commit_total as u64).saturating_mul(page_size)),
            commit_limit: Some((info.commit_limit as u64).saturating_mul(page_size)),
            paged_pool: Some((info.kernel_paged as u64).saturating_mul(page_size)),
            non_paged_pool: Some((info.kernel_nonpaged as u64).saturating_mul(page_size)),
        }
    } else {
        MemoryComposition::default()
    }
}

fn get_cached_memory_composition() -> MemoryComposition {
    let cache = MEMORY_COMP_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(5)));
    if let Some(cached) = cache.get() {
        return cached;
    }
    let data = query_memory_composition();
    cache.set(data.clone());
    data
}

// ─── Static GPU Name Cache (queried once per application lifetime) ───

static GPU_NAME_CACHE: OnceLock<String> = OnceLock::new();

fn get_cached_gpu_name() -> String {
    GPU_NAME_CACHE
        .get_or_init(|| {
            run_powershell(
                "Get-CimInstance Win32_VideoController | Select-Object -First 1 -ExpandProperty Name",
            )
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "Unknown GPU".to_string())
        })
        .clone()
}

/// Returns live system statistics: CPU usage, RAM, per-disk info, and IP addresses.
/// Uses shared System state — no sleep needed since the frontend polls every 2 seconds,
/// providing a natural delta between refreshes.
#[tauri::command]
pub async fn get_system_stats(
    sys_state: State<'_, Arc<Mutex<System>>>,
) -> Result<SystemStats, String> {
    let sys_arc = Arc::clone(&sys_state);

    tokio::task::spawn_blocking(move || {
        // Lock, refresh, extract CPU/RAM/frequency, then drop the lock quickly
        let (
            cpu_usage,
            per_core_usage,
            ram_used,
            ram_total,
            ram_available,
            swap_used,
            swap_total,
            cpu_speed_mhz,
        ) = {
            let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
            sys.refresh_cpu_usage();
            sys.refresh_memory();
            (
                sys.global_cpu_usage(),
                sys.cpus().iter().map(|c| c.cpu_usage()).collect::<Vec<f32>>(),
                sys.used_memory(),
                sys.total_memory(),
                sys.available_memory(),
                sys.used_swap(),
                sys.total_swap(),
                sys.cpus().first().map(|c| c.frequency() as u32),
            )
        };

        // Enumerate each disk individually (not behind the lock)
        let sysinfo_disks = Disks::new_with_refreshed_list();
        let mut disk_total: u64 = 0;
        let mut disk_available: u64 = 0;
        let mut disks: Vec<DiskInfo> = Vec::new();

        for disk in sysinfo_disks.list() {
            let total = disk.total_space();
            let available = disk.available_space();
            let used = total.saturating_sub(available);

            disk_total += total;
            disk_available += available;

            let disk_type = match disk.kind() {
                sysinfo::DiskKind::SSD => "SSD",
                sysinfo::DiskKind::HDD => "HDD",
                _ => "Unknown",
            };

            let file_system = disk.file_system().to_string_lossy().to_string();
            let mount_point = disk.mount_point().to_string_lossy().to_string();

            let name = disk.name().to_string_lossy().to_string();
            let display_name = if name.is_empty() {
                format!("Local Disk ({})", mount_point.trim_end_matches('\\'))
            } else {
                format!("{} ({})", name, mount_point.trim_end_matches('\\'))
            };

            disks.push(DiskInfo {
                name: display_name,
                mount_point,
                disk_type: disk_type.to_string(),
                file_system,
                total,
                used,
            });
        }

        let disk_used = disk_total.saturating_sub(disk_available);

        // Pure-Rust internal IP (cached 15s, 0 subprocess spawns)
        let internal_ip = get_cached_internal_ip();

        // External IP (cached 60s, non-blocking singleflight)
        let external_ip = get_cached_external_ip();

        // Network throughput (total bytes since boot across all interfaces)
        let networks = Networks::new_with_refreshed_list();
        let (mut net_rx, mut net_tx) = (0u64, 0u64);
        for (_name, data) in &networks {
            net_rx += data.total_received();
            net_tx += data.total_transmitted();
        }

        // GPU usage (cached 5s, skipped completely on non-NVIDIA systems)
        let gpu_data = get_cached_gpu_data();

        // Disk I/O rates via persistent Win32 PDH query (cached 2s, 0 subprocess spawns)
        let disk_io = get_cached_disk_io();

        // Memory composition via Win32 K32GetPerformanceInfo (cached 5s, 0 subprocess spawns)
        let mem_comp = get_cached_memory_composition();

        Ok(SystemStats {
            cpu_usage,
            per_core_usage,
            ram_used,
            ram_total,
            disk_used,
            disk_total,
            disks,
            internal_ip,
            external_ip,
            net_rx_bytes: net_rx,
            net_tx_bytes: net_tx,
            gpu_usage: gpu_data.gpu_usage,
            gpu_memory_used: gpu_data.gpu_memory_used,
            gpu_memory_total: gpu_data.gpu_memory_total,
            cpu_speed_mhz,
            disk_read_bytes: disk_io.read,
            disk_write_bytes: disk_io.write,
            ram_available,
            swap_used,
            swap_total,
            ram_cached: mem_comp.cached,
            ram_committed: mem_comp.committed,
            ram_commit_limit: mem_comp.commit_limit,
            ram_paged_pool: mem_comp.paged_pool,
            ram_non_paged_pool: mem_comp.non_paged_pool,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Returns static system specifications: OS, CPU, GPU, uptime, hostname.
#[tauri::command]
pub async fn get_system_specs(
    sys_state: State<'_, Arc<Mutex<System>>>,
) -> Result<SystemSpecs, String> {
    let sys_arc = Arc::clone(&sys_state);

    tokio::task::spawn_blocking(move || {
        // Lock, ensure CPU brand list is populated without resetting CPU usage delta, extract, drop lock
        let cpu_name = {
            let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
            if sys.cpus().is_empty() {
                sys.refresh_cpu_list(sysinfo::CpuRefreshKind::everything());
            }
            sys.cpus()
                .first()
                .map(|cpu| cpu.brand().to_string())
                .unwrap_or_else(|| "Unknown CPU".to_string())
        };

        // OS version
        let os_version = format!(
            "{} {}",
            System::name().unwrap_or_else(|| "Unknown OS".to_string()),
            System::os_version().unwrap_or_default(),
        );

        // Hostname
        let hostname = System::host_name().unwrap_or_else(|| "Unknown".to_string());

        // Uptime - format as human-readable
        let uptime_secs = System::uptime();
        let days = uptime_secs / 86400;
        let hours = (uptime_secs % 86400) / 3600;
        let mins = (uptime_secs % 3600) / 60;
        let uptime = if days > 0 {
            format!("{}d {}h {}m", days, hours, mins)
        } else if hours > 0 {
            format!("{}h {}m", hours, mins)
        } else {
            format!("{}m", mins)
        };

        // Static GPU name cached in OnceLock
        let gpu_name = get_cached_gpu_name();

        Ok(SystemSpecs {
            os_version,
            cpu_name,
            gpu_name,
            uptime,
            hostname,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Returns the last BIOS time in seconds (time from power-on to OS handoff)
#[tauri::command]
pub async fn get_last_bios_time() -> Result<f64, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"try { $ev = Get-WinEvent -FilterHashtable @{LogName='System';ID=27;ProviderName='Microsoft-Windows-Diagnostics-Performance'} -MaxEvents 1 -ErrorAction SilentlyContinue; if($ev) { ($ev.Properties[0].Value / 1000) } else { $b = (Get-CimInstance Win32_OperatingSystem).LastBootUpTime; (New-TimeSpan -Start $b -End (Get-Date)).TotalSeconds } } catch { -1 }"#;
        match run_powershell(script) {
            Ok(output) => {
                let trimmed = output.trim();
                trimmed
                    .parse::<f64>()
                    .map_err(|e| format!("Parse error: {} (raw: {})", e, trimmed))
            }
            Err(e) => Err(format!("PowerShell error: {}", e)),
        }
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_k32_get_performance_info_memory_composition() {
        let comp = query_memory_composition();
        let committed = comp.committed.expect("ram_committed should be populated");
        let commit_limit = comp
            .commit_limit
            .expect("ram_commit_limit should be populated");
        assert!(committed > 0, "ram_committed must be > 0");
        assert!(
            commit_limit >= committed,
            "ram_commit_limit ({}) must be >= ram_committed ({})",
            commit_limit,
            committed
        );
        assert!(comp.cached.is_some());
        assert!(comp.paged_pool.is_some());
        assert!(comp.non_paged_pool.is_some());
    }

    #[test]
    fn test_pdh_disk_io_initialization() {
        if let Some(mut counters) = PdhDiskCounters::new() {
            std::thread::sleep(Duration::from_millis(25));
            let sample = counters.sample();
            // Values are u64 rates (>= 0) and query closes cleanly on Drop
            let _ = (sample.read, sample.write);
        }
        let cached = get_cached_disk_io();
        let _ = (cached.read, cached.write);
    }

    #[test]
    fn test_udp_socket_internal_ip_helper() {
        let ip = query_internal_ip();
        assert!(!ip.is_empty());
        assert_ne!(ip, "0.0.0.0");
        if ip != "Unavailable" {
            let parsed: std::net::IpAddr = ip
                .parse()
                .expect("internal IP must be 'Unavailable' or a valid IP address");
            assert!(!parsed.is_unspecified());
        }
        let cached_ip = get_cached_internal_ip();
        assert!(!cached_ip.is_empty());
    }

    #[test]
    fn test_external_ip_opt_out_toggle() {
        set_external_ip_enabled(false);
        assert_eq!(get_cached_external_ip(), "Disabled");
        set_external_ip_enabled(true);
    }
}
