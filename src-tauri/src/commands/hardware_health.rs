use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::OnceLock;
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::utils::cache::TtlCache;
use crate::utils::powershell::{run_powershell, run_powershell_env, run_powershell_json};

static HW_CACHE: OnceLock<TtlCache<HardwareHealth>> = OnceLock::new();
fn get_hw_cache() -> &'static TtlCache<HardwareHealth> {
    HW_CACHE.get_or_init(|| TtlCache::new(Duration::from_secs(5)))
}

/// Tracks whether LibreHardwareMonitor was spawned by this application session,
/// ensuring we only terminate it on exit if we started it ourselves.
static LHM_STARTED_BY_APP: AtomicBool = AtomicBool::new(false);

// ─── Public Structs ───

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct CpuTempInfo {
    pub zone: String,
    pub temperature_c: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GpuHealthInfo {
    pub name: String,
    pub temperature_c: f64,
    pub utilization_pct: f64,
    pub fan_speed_pct: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DiskHealthInfo {
    pub name: String,
    pub media_type: String,
    pub health_status: String,
    pub operational_status: String,
    pub size_bytes: u64,
    pub temperature_c: Option<f64>,
    pub power_on_hours: Option<u64>,
    pub read_errors: Option<u64>,
    pub write_errors: Option<u64>,
    pub wear_percentage: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RamModule {
    pub manufacturer: String,
    pub speed_mhz: u64,
    pub capacity_bytes: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RamHealthInfo {
    pub modules: Vec<RamModule>,
    pub total_capacity_bytes: u64,
    pub speed_mhz: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct HardwareHealth {
    pub cpu_temps: Vec<CpuTempInfo>,
    pub gpu_info: Option<GpuHealthInfo>,
    pub disk_health: Vec<DiskHealthInfo>,
    pub ram_info: RamHealthInfo,
}

// ─── Deserialization helpers (PowerShell JSON output) ───

#[derive(Debug, Deserialize)]
struct PsThermalZone {
    #[serde(alias = "InstanceName", default)]
    instance_name: Option<String>,
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "CurrentTemperature", alias = "Temperature", default)]
    temperature: Option<f64>,
}

// ─── Combined hardware health result from single PS script ───

#[derive(Debug, Deserialize, Default)]
struct PsCombinedHealth {
    #[serde(alias = "Disks", default)]
    disks: Option<Vec<PsCombinedDisk>>,
    #[serde(alias = "Ram", default)]
    ram: Option<Vec<PsCombinedRam>>,
}

#[derive(Debug, Deserialize)]
struct PsCombinedDisk {
    #[serde(alias = "FriendlyName", default)]
    friendly_name: Option<String>,
    #[serde(alias = "MediaType", default)]
    media_type: Option<String>,
    #[serde(alias = "HealthStatus", default)]
    health_status: Option<String>,
    #[serde(alias = "OperationalStatus", default)]
    operational_status: Option<String>,
    #[serde(alias = "Size", default)]
    size: Option<u64>,
    #[serde(alias = "Temperature", default)]
    temperature: Option<f64>,
    #[serde(alias = "PowerOnHours", default)]
    power_on_hours: Option<u64>,
    #[serde(alias = "ReadErrorsTotal", default)]
    read_errors_total: Option<u64>,
    #[serde(alias = "WriteErrorsTotal", default)]
    write_errors_total: Option<u64>,
    #[serde(alias = "Wear", default)]
    wear: Option<f64>,
}

#[derive(Debug, Deserialize)]
struct PsCombinedRam {
    #[serde(alias = "Manufacturer", default)]
    manufacturer: Option<String>,
    #[serde(alias = "Speed", default)]
    speed: Option<u64>,
    #[serde(alias = "Capacity", default)]
    capacity: Option<u64>,
}

// ─── Commands ───

#[tauri::command]
pub async fn get_hardware_health() -> Result<HardwareHealth, String> {
    // Return cached result if fresh (5s TTL)
    if let Some(cached) = get_hw_cache().get() {
        return Ok(cached);
    }

    tokio::task::spawn_blocking(|| {
        let (disk_health, ram_info) = get_disk_and_ram();
        let cpu_temps = get_cpu_temps();
        let gpu_info = get_gpu_info();

        let result = HardwareHealth {
            cpu_temps,
            gpu_info,
            disk_health,
            ram_info,
        };

        // Cache the fresh data
        get_hw_cache().set(result.clone());

        Ok(result)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Combined disk health + RAM info in a single PowerShell invocation
fn get_disk_and_ram() -> (Vec<DiskHealthInfo>, RamHealthInfo) {
    let script = r#"
$result = @{}

# Disk health with reliability counters joined
try {
    $physDisks = @(Get-PhysicalDisk -ErrorAction Stop)
    $counters = @{}
    try {
        Get-PhysicalDisk -ErrorAction SilentlyContinue |
            Get-StorageReliabilityCounter -ErrorAction SilentlyContinue |
            ForEach-Object { $counters[[string]$_.DeviceId] = $_ }
    } catch {}

    $diskList = @()
    foreach ($d in $physDisks) {
        $c = $counters[[string]$d.DeviceId]
        $diskList += [PSCustomObject]@{
            FriendlyName      = $d.FriendlyName
            MediaType         = [string]$d.MediaType
            HealthStatus      = [string]$d.HealthStatus
            OperationalStatus = [string]$d.OperationalStatus
            Size              = $d.Size
            Temperature       = if ($c) { $c.Temperature } else { $null }
            PowerOnHours      = if ($c) { $c.PowerOnHours } else { $null }
            ReadErrorsTotal   = if ($c) { $c.ReadErrorsTotal } else { $null }
            WriteErrorsTotal  = if ($c) { $c.WriteErrorsTotal } else { $null }
            Wear              = if ($c) { $c.Wear } else { $null }
        }
    }
    $result['Disks'] = $diskList
} catch {
    $result['Disks'] = @()
}

# RAM modules
try {
    $result['Ram'] = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction Stop |
        Select-Object Manufacturer, Speed, Capacity)
} catch {
    $result['Ram'] = @()
}

$result | ConvertTo-Json -Depth 4 -Compress
"#;

    let output = run_powershell(script).unwrap_or_default();
    let data: PsCombinedHealth = serde_json::from_str(output.trim()).unwrap_or_default();

    // Parse disks
    let disk_health: Vec<DiskHealthInfo> = data
        .disks
        .unwrap_or_default()
        .into_iter()
        .map(|d| DiskHealthInfo {
            name: d.friendly_name.unwrap_or_else(|| "Unknown Disk".to_string()),
            media_type: d.media_type.unwrap_or_else(|| "Unknown".to_string()),
            health_status: d.health_status.unwrap_or_else(|| "Unknown".to_string()),
            operational_status: d
                .operational_status
                .unwrap_or_else(|| "Unknown".to_string()),
            size_bytes: d.size.unwrap_or(0),
            temperature_c: d.temperature,
            power_on_hours: d.power_on_hours,
            read_errors: d.read_errors_total,
            write_errors: d.write_errors_total,
            wear_percentage: d.wear,
        })
        .collect();

    // Parse RAM
    let ram_modules: Vec<RamModule> = data
        .ram
        .unwrap_or_default()
        .into_iter()
        .map(|m| RamModule {
            manufacturer: m
                .manufacturer
                .unwrap_or_else(|| "Unknown".to_string())
                .trim()
                .to_string(),
            speed_mhz: m.speed.unwrap_or(0),
            capacity_bytes: m.capacity.unwrap_or(0),
        })
        .collect();

    let total_capacity: u64 = ram_modules.iter().map(|m| m.capacity_bytes).sum();
    let speed = ram_modules.first().map(|m| m.speed_mhz).unwrap_or(0);

    let ram_info = RamHealthInfo {
        modules: ram_modules,
        total_capacity_bytes: total_capacity,
        speed_mhz: speed,
    };

    (disk_health, ram_info)
}

fn get_cpu_temps() -> Vec<CpuTempInfo> {
    // Method 1: WMI MSAcpi thermal zone (requires admin on most systems)
    if let Ok(zones) = run_powershell_json::<Vec<PsThermalZone>>(
        r#"@(Get-CimInstance -Namespace root/WMI -ClassName MSAcpi_ThermalZoneTemperature -ErrorAction Stop | Select-Object InstanceName, CurrentTemperature) | ConvertTo-Json -Depth 3"#,
    ) {
        let temps: Vec<CpuTempInfo> = zones
            .into_iter()
            .filter_map(|z| {
                let raw_temp = z.temperature?;
                // MSAcpi reports in decikelvin
                let celsius = (raw_temp / 10.0) - 273.15;
                if !(0.0..=150.0).contains(&celsius) {
                    return None;
                }
                Some(CpuTempInfo {
                    zone: z
                        .instance_name
                        .unwrap_or_else(|| "Thermal Zone".to_string()),
                    temperature_c: (celsius * 10.0).round() / 10.0,
                })
            })
            .collect();

        if !temps.is_empty() {
            return temps;
        }
    }

    // Method 2: Performance counter thermal zones (reported in Kelvin, NOT decikelvin)
    if let Ok(zones) = run_powershell_json::<Vec<PsThermalZone>>(
        r#"@(Get-CimInstance -Namespace root/cimv2 -ClassName Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction Stop | Select-Object Name, Temperature) | ConvertTo-Json -Depth 3"#,
    ) {
        let temps: Vec<CpuTempInfo> = zones
            .into_iter()
            .filter_map(|z| {
                let kelvin = z.temperature?;
                // This source reports in Kelvin (not decikelvin)
                let celsius = kelvin - 273.15;
                if !(0.0..=150.0).contains(&celsius) {
                    return None;
                }
                Some(CpuTempInfo {
                    zone: z.name.unwrap_or_else(|| "Thermal Zone".to_string()),
                    temperature_c: (celsius * 10.0).round() / 10.0,
                })
            })
            .collect();

        if !temps.is_empty() {
            return temps;
        }
    }

    // Method 3: Query root/LibreHardwareMonitor FIRST, falling back to root/OpenHardwareMonitor
    for namespace in ["root/LibreHardwareMonitor", "root/OpenHardwareMonitor"] {
        let query = format!(
            "@(Get-CimInstance -Namespace {} -ClassName Sensor -ErrorAction Stop | Where-Object {{ $_.SensorType -eq 'Temperature' -and $_.Name -like '*CPU*' }} | Select-Object @{{N='Name';E={{$_.Name}}}}, @{{N='Temperature';E={{$_.Value}}}} | Select-Object -First 8) | ConvertTo-Json -Depth 3",
            namespace
        );
        if let Ok(zones) = run_powershell_json::<Vec<PsThermalZone>>(&query) {
            let temps: Vec<CpuTempInfo> = zones
                .into_iter()
                .filter_map(|z| {
                    let celsius = z.temperature?;
                    if !(0.0..=150.0).contains(&celsius) {
                        return None;
                    }
                    Some(CpuTempInfo {
                        zone: z.name.unwrap_or_else(|| "CPU".to_string()),
                        temperature_c: (celsius * 10.0).round() / 10.0,
                    })
                })
                .collect();

            if !temps.is_empty() {
                return temps;
            }
        }
    }

    // Method 4: Win32_TemperatureProbe (available on some OEM BIOS implementations)
    if let Ok(zones) = run_powershell_json::<Vec<PsThermalZone>>(
        r#"@(Get-CimInstance -Namespace root/cimv2 -ClassName Win32_TemperatureProbe -ErrorAction Stop | Where-Object { $_.CurrentReading -ne $null -and $_.CurrentReading -gt 0 } | Select-Object @{N='Name';E={$_.Description}}, @{N='Temperature';E={$_.CurrentReading}} | Select-Object -First 8) | ConvertTo-Json -Depth 3"#,
    ) {
        let temps: Vec<CpuTempInfo> = zones
            .into_iter()
            .filter_map(|z| {
                let raw = z.temperature?;
                // CurrentReading is in decikelvin on most systems: divide by 10 → Kelvin → subtract 273.15
                let celsius = (raw / 10.0) - 273.15;
                // Some OEMs report directly in Celsius — if decikelvin conversion gives sub-zero, try direct
                let celsius = if celsius < 0.0 { raw } else { celsius };
                if !(0.0..=150.0).contains(&celsius) {
                    return None;
                }
                Some(CpuTempInfo {
                    zone: z
                        .name
                        .unwrap_or_else(|| "Temperature Probe".to_string()),
                    temperature_c: (celsius * 10.0).round() / 10.0,
                })
            })
            .collect();

        if !temps.is_empty() {
            return temps;
        }
    }

    Vec::new()
}

// ─── GPU Info ───

fn get_gpu_info() -> Option<GpuHealthInfo> {
    // Try nvidia-smi first (best data for NVIDIA GPUs)
    let result = run_powershell(
        r#"$paths = @(
            'C:\Program Files\NVIDIA Corporation\NVSMI\nvidia-smi.exe',
            'C:\Windows\System32\nvidia-smi.exe',
            (Get-Command nvidia-smi -ErrorAction SilentlyContinue).Path
        ) | Where-Object { $_ -and (Test-Path $_ -ErrorAction SilentlyContinue) } | Select-Object -First 1
        if ($paths) { & $paths --query-gpu=temperature.gpu,utilization.gpu,name,fan.speed --format=csv,noheader,nounits 2>$null }
        else { Write-Error 'not found' }"#,
    );

    if let Ok(output) = result {
        let line = output.trim();
        if !line.is_empty() {
            let parts: Vec<&str> = line.split(',').map(|s| s.trim()).collect();
            if parts.len() >= 3 {
                let temp: f64 = parts[0].parse().unwrap_or(0.0);
                let util: f64 = parts[1].parse().unwrap_or(0.0);
                let name = parts[2].to_string();
                let fan = parts.get(3).and_then(|s| s.parse::<f64>().ok());

                return Some(GpuHealthInfo {
                    name,
                    temperature_c: temp,
                    utilization_pct: util,
                    fan_speed_pct: fan,
                });
            }
        }
    }

    // Fallback: WMI Win32_VideoController for AMD/Intel GPUs
    // Gets GPU name; tries LibreHardwareMonitor WMI for temp if available
    let wmi_result = run_powershell(
        r#"$gpu = Get-CimInstance Win32_VideoController | Where-Object { $_.Status -eq 'OK' } | Select-Object -First 1
if ($gpu) {
    $temp = $null
    $util = $null
    $fan = $null
    # Try LibreHardwareMonitor WMI namespace for detailed sensor data
    try {
        $sensors = Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -ErrorAction Stop
        $gpuSensors = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'GPU' }
        if ($gpuSensors) { $temp = ($gpuSensors | Select-Object -First 1).Value }
        $gpuUtil = $sensors | Where-Object { $_.SensorType -eq 'Load' -and $_.Name -match 'GPU Core' }
        if ($gpuUtil) { $util = ($gpuUtil | Select-Object -First 1).Value }
        $gpuFan = $sensors | Where-Object { $_.SensorType -eq 'Fan' -and $_.Name -match 'GPU' }
        if ($gpuFan) { $fan = ($gpuFan | Select-Object -First 1).Value }
    } catch {}
    # Try OpenHardwareMonitor as another fallback
    if (-not $temp) {
        try {
            $sensors = Get-CimInstance -Namespace root/OpenHardwareMonitor -ClassName Sensor -ErrorAction Stop
            $gpuSensors = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'GPU' }
            if ($gpuSensors) { $temp = ($gpuSensors | Select-Object -First 1).Value }
        } catch {}
    }
    [PSCustomObject]@{
        Name = $gpu.Name
        Temperature = $temp
        Utilization = $util
        FanSpeed = $fan
    } | ConvertTo-Json
} else { Write-Error 'no gpu' }"#,
    );

    if let Ok(output) = wmi_result {
        let trimmed = output.trim();
        if !trimmed.is_empty() {
            if let Ok(val) = serde_json::from_str::<serde_json::Value>(trimmed) {
                let name = val
                    .get("Name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Unknown GPU")
                    .to_string();
                let temp = val
                    .get("Temperature")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                let util = val
                    .get("Utilization")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.0);
                let fan = val.get("FanSpeed").and_then(|v| v.as_f64());
                return Some(GpuHealthInfo {
                    name,
                    temperature_c: temp,
                    utilization_pct: util,
                    fan_speed_pct: fan,
                });
            }
        }
    }

    None
}

#[tauri::command]
pub async fn start_lhm(app: tauri::AppHandle) -> Result<(), String> {
    use tauri::Manager;
    let resource_path = app
        .path()
        .resolve(
            "resources/LibreHardwareMonitor/LibreHardwareMonitor.exe",
            tauri::path::BaseDirectory::Resource,
        )
        .map_err(|e| format!("Failed to resolve resource path: {}", e))?;

    if !resource_path.exists() {
        return Err("LibreHardwareMonitor.exe not found in resources.".into());
    }

    let exe_path = resource_path.to_string_lossy().to_string();

    tokio::task::spawn_blocking(move || {
        let status = run_powershell_env(
            r#"
$existing = Get-Process -Name LibreHardwareMonitor -ErrorAction SilentlyContinue
if ($existing) {
    'ALREADY_RUNNING'
} else {
    Start-Process -FilePath $env:AIO_LHM_EXE -WindowStyle Minimized -PassThru -ErrorAction Stop | Out-Null
    'STARTED'
}
"#,
            &[("AIO_LHM_EXE", &exe_path)],
        )
        .map_err(|e| format!("Failed to start LHM: {}", e))?;

        if status.trim() == "STARTED" {
            LHM_STARTED_BY_APP.store(true, Ordering::SeqCst);
        }
        get_hw_cache().invalidate();
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[tauri::command]
pub async fn stop_lhm() -> Result<(), String> {
    tokio::task::spawn_blocking(|| {
        run_powershell("Stop-Process -Name LibreHardwareMonitor -Force -ErrorAction SilentlyContinue")
            .map_err(|e| format!("Failed to stop LHM: {}", e))?;
        LHM_STARTED_BY_APP.store(false, Ordering::SeqCst);
        get_hw_cache().invalidate();
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Terminate LibreHardwareMonitor on application exit ONLY if this application started it.
pub fn cleanup_lhm_on_exit() {
    if LHM_STARTED_BY_APP.swap(false, Ordering::SeqCst) {
        let _ = run_powershell(
            "Stop-Process -Name LibreHardwareMonitor -Force -ErrorAction SilentlyContinue",
        );
    }
}
