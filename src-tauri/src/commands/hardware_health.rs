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
    pub temperature_c: Option<f64>,
    pub utilization_pct: Option<f64>,
    pub fan_speed_pct: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BatteryHealthInfo {
    pub present: bool,
    pub status: String,
    pub charge_percent: u32,
    pub design_capacity_mwh: Option<u64>,
    pub full_charge_capacity_mwh: Option<u64>,
    pub wear_percent: Option<f64>,
    pub cycle_count: Option<u64>,
    pub power_rate_mw: Option<f64>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WheaErrorEntry {
    pub timestamp: String,
    pub event_id: u32,
    pub error_source: String,
    pub component: String,
    pub message: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct WheaErrorSummary {
    pub total_count: usize,
    pub fatal_count: usize,
    pub corrected_count: usize,
    pub recent_entries: Vec<WheaErrorEntry>,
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
    pub battery: Option<BatteryHealthInfo>,
    pub whea_errors: Option<WheaErrorSummary>,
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
    #[serde(alias = "Battery", default)]
    battery: Option<PsCombinedBattery>,
    #[serde(alias = "Whea", default)]
    whea: Option<PsCombinedWhea>,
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

#[derive(Debug, Deserialize, Default)]
struct PsCombinedBattery {
    #[serde(alias = "Present", default)]
    present: Option<bool>,
    #[serde(alias = "Status", default)]
    status: Option<String>,
    #[serde(alias = "ChargePercent", default)]
    charge_percent: Option<u32>,
    #[serde(alias = "DesignCapacity", default)]
    design_capacity: Option<u64>,
    #[serde(alias = "FullChargeCapacity", default)]
    full_charge_capacity: Option<u64>,
    #[serde(alias = "CycleCount", default)]
    cycle_count: Option<u64>,
    #[serde(alias = "PowerRateMw", default)]
    power_rate_mw: Option<f64>,
}

#[derive(Debug, Deserialize, Default)]
struct PsCombinedWhea {
    #[serde(alias = "TotalCount", default)]
    total_count: Option<usize>,
    #[serde(alias = "FatalCount", default)]
    fatal_count: Option<usize>,
    #[serde(alias = "CorrectedCount", default)]
    corrected_count: Option<usize>,
    #[serde(alias = "Entries", default)]
    entries: Option<Vec<PsWheaEntry>>,
}

#[derive(Debug, Deserialize)]
struct PsWheaEntry {
    #[serde(alias = "Timestamp", default)]
    timestamp: Option<String>,
    #[serde(alias = "EventId", default)]
    event_id: Option<u32>,
    #[serde(alias = "ErrorSource", default)]
    error_source: Option<String>,
    #[serde(alias = "Component", default)]
    component: Option<String>,
    #[serde(alias = "Message", default)]
    message: Option<String>,
}

// ─── Commands ───

/// Synchronous collector with 5-second TTL cache, reusable by background diagnostic probes.
pub fn collect_hardware_health_sync() -> HardwareHealth {
    if let Some(cached) = get_hw_cache().get() {
        return cached;
    }

    let (disk_health, ram_info, battery, whea_errors) = get_combined_hw_telemetry();
    let cpu_temps = get_cpu_temps();
    let gpu_info = get_gpu_info();

    let result = HardwareHealth {
        cpu_temps,
        gpu_info,
        disk_health,
        ram_info,
        battery: Some(battery),
        whea_errors: Some(whea_errors),
    };

    get_hw_cache().set(result.clone());
    result
}

#[tauri::command]
pub async fn get_hardware_health() -> Result<HardwareHealth, String> {
    if let Some(cached) = get_hw_cache().get() {
        return Ok(cached);
    }

    tokio::task::spawn_blocking(|| Ok(collect_hardware_health_sync()))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Compute battery wear percentage safely from design and full-charge capacity (mWh).
fn compute_battery_wear(design_mwh: Option<u64>, full_mwh: Option<u64>) -> Option<f64> {
    let design = design_mwh.filter(|&d| d > 0)?;
    let full = full_mwh.filter(|&f| f > 0)?;
    if full >= design {
        return Some(0.0);
    }
    let wear = (1.0 - (full as f64 / design as f64)) * 100.0;
    Some(((wear * 10.0).round() / 10.0).clamp(0.0, 100.0))
}

/// Combined disk health, RAM, Battery, and WHEA telemetry in a single PowerShell invocation.
fn get_combined_hw_telemetry() -> (
    Vec<DiskHealthInfo>,
    RamHealthInfo,
    BatteryHealthInfo,
    WheaErrorSummary,
) {
    let script = r#"
$result = @{}

# 1. Disk health with reliability counters joined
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

# 2. RAM modules
try {
    $result['Ram'] = @(Get-CimInstance Win32_PhysicalMemory -ErrorAction Stop |
        Select-Object Manufacturer, Speed, Capacity)
} catch {
    $result['Ram'] = @()
}

# 3. Battery health (safe on desktop PCs without batteries)
try {
    $bats = @(Get-CimInstance -Namespace root/cimv2 -ClassName Win32_Battery -ErrorAction Stop)
    if ($bats.Count -gt 0) {
        $b = $bats[0]
        $charge = if ($null -ne $b.EstimatedChargeRemaining) { [int]$b.EstimatedChargeRemaining } else { 0 }
        if ($charge -gt 100) { $charge = 100 }
        $statusCode = [int]$b.BatteryStatus
        $statusText = switch ($statusCode) {
            1 { 'Discharging' }
            2 { 'AC Power' }
            3 { 'Fully Charged' }
            4 { 'Low' }
            5 { 'Critical' }
            6 { 'Charging' }
            7 { 'Charging' }
            8 { 'Charging' }
            9 { 'Charging' }
            default { 'Connected' }
        }
        $designCap = $null
        $fullCap = $null
        $cycles = $null
        $rateMw = $null
        try {
            $sd = Get-CimInstance -Namespace root/WMI -ClassName BatteryStaticData -ErrorAction Stop | Select-Object -First 1
            if ($sd -and $sd.DesignedCapacity -gt 0 -and $sd.DesignedCapacity -lt 500000) {
                $designCap = [uint64]$sd.DesignedCapacity
            }
        } catch {}
        try {
            $fc = Get-CimInstance -Namespace root/WMI -ClassName BatteryFullChargedCapacity -ErrorAction Stop | Select-Object -First 1
            if ($fc -and $fc.FullChargedCapacity -gt 0 -and $fc.FullChargedCapacity -lt 500000) {
                $fullCap = [uint64]$fc.FullChargedCapacity
            }
        } catch {}
        try {
            $cc = Get-CimInstance -Namespace root/WMI -ClassName BatteryCycleCount -ErrorAction Stop | Select-Object -First 1
            if ($cc -and $null -ne $cc.CycleCount -and $cc.CycleCount -lt 100000) {
                $cycles = [uint64]$cc.CycleCount
            }
        } catch {}
        try {
            $bs = Get-CimInstance -Namespace root/WMI -ClassName BatteryStatus -ErrorAction Stop | Select-Object -First 1
            if ($bs) {
                if ($bs.Charging -and $bs.ChargeRate -gt 0 -and $bs.ChargeRate -lt 300000) {
                    $rateMw = [double]$bs.ChargeRate
                    $statusText = 'Charging'
                } elseif ($bs.Discharging -and $bs.DischargeRate -gt 0 -and $bs.DischargeRate -lt 300000) {
                    $rateMw = [double]$bs.DischargeRate
                    $statusText = 'Discharging'
                }
            }
        } catch {}
        $result['Battery'] = [PSCustomObject]@{
            Present            = $true
            Status             = $statusText
            ChargePercent      = $charge
            DesignCapacity     = $designCap
            FullChargeCapacity = $fullCap
            CycleCount         = $cycles
            PowerRateMw        = $rateMw
        }
    } else {
        $result['Battery'] = [PSCustomObject]@{ Present = $false; Status = 'No Battery'; ChargePercent = 0 }
    }
} catch {
    $result['Battery'] = [PSCustomObject]@{ Present = $false; Status = 'No Battery'; ChargePercent = 0 }
}

# 4. WHEA Hardware Error Logger summary (last 30 days)
try {
    $wheaEvts = @(Get-WinEvent -FilterHashtable @{
        LogName      = 'System'
        ProviderName = 'Microsoft-Windows-WHEA-Logger'
        StartTime    = (Get-Date).AddDays(-30)
    } -MaxEvents 50 -ErrorAction Stop)

    $fatal = 0
    $corrected = 0
    $entries = @()
    foreach ($e in $wheaEvts) {
        $id = [int]$e.Id
        if ($id -in @(1, 18, 20, 46) -or ($e.Level -le 2 -and $id -notin @(17, 19, 47))) {
            $fatal++
        } else {
            $corrected++
        }
        if ($entries.Count -lt 10) {
            $msg = if ($e.Message) { ($e.Message -replace '\s+', ' ').Trim() } else { '' }
            $src = 'Hardware'
            $comp = 'System'
            if ($msg -match 'Error Source:\s*([^\.]+)') { $src = $Matches[1].Trim() }
            elseif ($id -in @(18, 19)) { $src = 'Machine Check Exception' }
            elseif ($id -eq 17) { $src = 'PCI Express (AER)' }

            if ($msg -match 'Component:\s*([^\.]+)') { $comp = $Matches[1].Trim() }
            elseif ($id -in @(18, 19)) { $comp = 'Processor Core' }
            elseif ($id -eq 17) { $comp = 'PCI Express Device' }
            elseif ($id -in @(46, 47)) { $comp = 'Memory' }

            $entries += [PSCustomObject]@{
                Timestamp   = $e.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
                EventId     = $id
                ErrorSource = $src
                Component   = $comp
                Message     = $msg
            }
        }
    }
    $result['Whea'] = [PSCustomObject]@{
        TotalCount     = $wheaEvts.Count
        FatalCount     = $fatal
        CorrectedCount = $corrected
        Entries        = $entries
    }
} catch {
    $result['Whea'] = [PSCustomObject]@{
        TotalCount     = 0
        FatalCount     = 0
        CorrectedCount = 0
        Entries        = @()
    }
}

$result | ConvertTo-Json -Depth 5 -Compress
"#;

    let output = run_powershell(script).unwrap_or_default();
    let data: PsCombinedHealth = serde_json::from_str(output.trim()).unwrap_or_default();

    parse_combined_hw_telemetry(data)
}

fn parse_combined_hw_telemetry(
    data: PsCombinedHealth,
) -> (
    Vec<DiskHealthInfo>,
    RamHealthInfo,
    BatteryHealthInfo,
    WheaErrorSummary,
) {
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

    // Parse Battery
    let raw_bat = data.battery.unwrap_or_default();
    let present = raw_bat.present.unwrap_or(false);
    let battery = if present {
        let wear_percent =
            compute_battery_wear(raw_bat.design_capacity, raw_bat.full_charge_capacity);
        BatteryHealthInfo {
            present: true,
            status: raw_bat.status.unwrap_or_else(|| "Connected".to_string()),
            charge_percent: raw_bat.charge_percent.unwrap_or(0).min(100),
            design_capacity_mwh: raw_bat.design_capacity,
            full_charge_capacity_mwh: raw_bat.full_charge_capacity,
            wear_percent,
            cycle_count: raw_bat.cycle_count,
            power_rate_mw: raw_bat.power_rate_mw,
        }
    } else {
        BatteryHealthInfo {
            present: false,
            status: "No Battery".to_string(),
            charge_percent: 0,
            design_capacity_mwh: None,
            full_charge_capacity_mwh: None,
            wear_percent: None,
            cycle_count: None,
            power_rate_mw: None,
        }
    };

    // Parse WHEA errors
    let raw_whea = data.whea.unwrap_or_default();
    let recent_entries: Vec<WheaErrorEntry> = raw_whea
        .entries
        .unwrap_or_default()
        .into_iter()
        .map(|e| {
            let msg = e.message.unwrap_or_default();
            let truncated_msg: String = msg.chars().take(240).collect();
            WheaErrorEntry {
                timestamp: e.timestamp.unwrap_or_else(|| "Unknown".to_string()),
                event_id: e.event_id.unwrap_or(0),
                error_source: e.error_source.unwrap_or_else(|| "Hardware".to_string()),
                component: e.component.unwrap_or_else(|| "System".to_string()),
                message: truncated_msg,
            }
        })
        .collect();

    let whea_errors = WheaErrorSummary {
        total_count: raw_whea.total_count.unwrap_or(0),
        fatal_count: raw_whea.fatal_count.unwrap_or(0),
        corrected_count: raw_whea.corrected_count.unwrap_or(0),
        recent_entries,
    };

    (disk_health, ram_info, battery, whea_errors)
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

fn parse_wmi_gpu_json(trimmed: &str) -> Option<GpuHealthInfo> {
    if trimmed.is_empty() {
        return None;
    }
    let val = serde_json::from_str::<serde_json::Value>(trimmed).ok()?;
    let name = val
        .get("Name")
        .and_then(|v| v.as_str())
        .unwrap_or("Unknown GPU")
        .to_string();
    let temp = val
        .get("Temperature")
        .and_then(|v| v.as_f64())
        .filter(|t| (0.0..=150.0).contains(t));
    let util = val
        .get("Utilization")
        .and_then(|v| v.as_f64())
        .filter(|u| (0.0..=100.0).contains(u));
    let fan = val
        .get("FanSpeed")
        .and_then(|v| v.as_f64())
        .filter(|f| (0.0..=100.0).contains(f));
    Some(GpuHealthInfo {
        name,
        temperature_c: temp,
        utilization_pct: util,
        fan_speed_pct: fan,
    })
}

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
        let line = output.lines().next().unwrap_or("").trim();
        if !line.is_empty() {
            let parts: Vec<&str> = line.split(',').map(|s| s.trim()).collect();
            if parts.len() >= 3 {
                let temp = parts[0]
                    .parse::<f64>()
                    .ok()
                    .filter(|t| (0.0..=150.0).contains(t));
                let util = parts[1]
                    .parse::<f64>()
                    .ok()
                    .filter(|u| (0.0..=100.0).contains(u));
                let name = parts[2].to_string();
                let fan = parts
                    .get(3)
                    .and_then(|s| s.parse::<f64>().ok())
                    .filter(|f| (0.0..=100.0).contains(f));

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
    // Gets GPU name; tries LibreHardwareMonitor / OpenHardwareMonitor WMI for temp/load if available
    let wmi_result = run_powershell(
        r#"$gpu = Get-CimInstance Win32_VideoController | Where-Object { $_.Status -eq 'OK' } | Select-Object -First 1
if ($gpu) {
    $temp = $null
    $util = $null
    $fan = $null
    try {
        $sensors = Get-CimInstance -Namespace root/LibreHardwareMonitor -ClassName Sensor -ErrorAction Stop
        $gpuSensors = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'GPU' }
        if ($gpuSensors) { $temp = ($gpuSensors | Select-Object -First 1).Value }
        $gpuUtil = $sensors | Where-Object { $_.SensorType -eq 'Load' -and $_.Name -match 'GPU Core' }
        if ($gpuUtil) { $util = ($gpuUtil | Select-Object -First 1).Value }
        $gpuFan = $sensors | Where-Object { $_.SensorType -eq 'Control' -and $_.Name -match 'GPU Fan' }
        if ($gpuFan) { $fan = ($gpuFan | Select-Object -First 1).Value }
    } catch {}
    if ($null -eq $temp) {
        try {
            $sensors = Get-CimInstance -Namespace root/OpenHardwareMonitor -ClassName Sensor -ErrorAction Stop
            $gpuSensors = $sensors | Where-Object { $_.SensorType -eq 'Temperature' -and $_.Name -match 'GPU' }
            if ($gpuSensors) { $temp = ($gpuSensors | Select-Object -First 1).Value }
            $gpuUtil = $sensors | Where-Object { $_.SensorType -eq 'Load' -and $_.Name -match 'GPU Core' }
            if ($gpuUtil) { $util = ($gpuUtil | Select-Object -First 1).Value }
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
        if let Some(info) = parse_wmi_gpu_json(output.trim()) {
            return Some(info);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_wmi_gpu_null_sensors_return_none_instead_of_zero() {
        let json = r#"{"Name":"AMD Radeon RX 7800 XT","Temperature":null,"Utilization":null,"FanSpeed":null}"#;
        let gpu = parse_wmi_gpu_json(json).expect("valid gpu json");
        assert_eq!(gpu.name, "AMD Radeon RX 7800 XT");
        assert_eq!(gpu.temperature_c, None);
        assert_eq!(gpu.utilization_pct, None);
        assert_eq!(gpu.fan_speed_pct, None);
    }

    #[test]
    fn test_battery_wear_and_desktop_no_battery_fallback() {
        assert_eq!(compute_battery_wear(Some(60_000), Some(45_000)), Some(25.0));
        assert_eq!(compute_battery_wear(Some(50_000), Some(52_000)), Some(0.0));
        assert_eq!(compute_battery_wear(None, Some(45_000)), None);

        let (_, _, bat, whea) = parse_combined_hw_telemetry(PsCombinedHealth::default());
        assert!(!bat.present);
        assert_eq!(bat.status, "No Battery");
        assert_eq!(whea.total_count, 0);
    }
}
