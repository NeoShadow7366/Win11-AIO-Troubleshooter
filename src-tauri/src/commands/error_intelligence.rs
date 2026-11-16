use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use sysinfo::{Disks, System};
use tauri::State;
use winreg::enums::*;
use winreg::RegKey;

use crate::utils::powershell::run_powershell_with_timeout;

// ─── Shared Data Contracts (matches `src/types/index.ts` 100%) ───

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SolutionAction {
    RunCliTool {
        tool_id: String,
    },
    FixDumpConfig,
    StartService {
        service_name: String,
    },
    SetPowerBalanced,
    Navigate {
        page: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        tab: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        query: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        severity: Option<String>,
    },
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RecommendedSolution {
    pub id: String,
    pub title: String,
    pub description: String,
    pub risk_level: String, // "safe" | "moderate" | "advanced"
    pub requires_admin: bool,
    pub estimated_time: String,
    pub creates_backup: bool,
    pub action: SolutionAction,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ErrorInsight {
    pub code: String,
    pub name: String,
    pub category: String,
    pub classification: String, // "critical" | "error" | "warning" | "benign_noise" | "info"
    pub confidence: String,     // "High" | "Medium" | "Low"
    pub plain_explanation: String,
    pub likely_causes: Vec<String>,
    pub is_safe_to_ignore: bool,
    pub solutions: Vec<RecommendedSolution>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DiagnosedIssue {
    pub id: String,
    pub severity: String,   // "critical" | "warning" | "info"
    pub confidence: String, // "High" | "Medium" | "Low"
    pub category: String,
    pub title: String,
    pub plain_explanation: String,
    pub evidence: Vec<String>,
    pub matched_error_code: Option<String>,
    pub solutions: Vec<RecommendedSolution>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct DiagnosticProbeSummary {
    pub probe_id: String,
    pub label: String,
    pub status: String, // "pass" | "warning" | "critical" | "skipped"
    pub summary: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct IssueAnalysisReport {
    pub scope: String,
    pub scanned_at: String,
    pub health_verdict: String, // "healthy" | "attention_needed" | "critical_issues"
    pub headline: String,
    pub probes: Vec<DiagnosticProbeSummary>,
    pub issues: Vec<DiagnosedIssue>,
    pub benign_noise_filtered: usize,
}

// ─── Reusable Solution Builders ───

fn sol_cli(
    id: &str,
    title: &str,
    description: &str,
    tool_id: &str,
    risk_level: &str,
    requires_admin: bool,
    estimated_time: &str,
) -> RecommendedSolution {
    RecommendedSolution {
        id: id.to_string(),
        title: title.to_string(),
        description: description.to_string(),
        risk_level: risk_level.to_string(),
        requires_admin,
        estimated_time: estimated_time.to_string(),
        creates_backup: tool_id == "restore_point",
        action: SolutionAction::RunCliTool {
            tool_id: tool_id.to_string(),
        },
    }
}

fn sol_nav(
    id: &str,
    title: &str,
    description: &str,
    page: &str,
    tab: Option<&str>,
    query: Option<&str>,
    severity: Option<&str>,
) -> RecommendedSolution {
    RecommendedSolution {
        id: id.to_string(),
        title: title.to_string(),
        description: description.to_string(),
        risk_level: "safe".to_string(),
        requires_admin: false,
        estimated_time: "< 1 min".to_string(),
        creates_backup: false,
        action: SolutionAction::Navigate {
            page: page.to_string(),
            tab: tab.map(str::to_string),
            query: query.map(str::to_string),
            severity: severity.map(str::to_string),
        },
    }
}

fn sol_fix_dumps() -> RecommendedSolution {
    RecommendedSolution {
        id: "fix_dump_config".to_string(),
        title: "Repair Crash Dump Configuration".to_string(),
        description: "Backs up CrashControl to a .reg file, enables Small Memory Dumps (Minidumps), creates C:\\Windows\\Minidump, and ensures a system-managed pagefile is active.".to_string(),
        risk_level: "safe".to_string(),
        requires_admin: true,
        estimated_time: "< 10 sec".to_string(),
        creates_backup: true,
        action: SolutionAction::FixDumpConfig,
    }
}

fn sol_power_balanced() -> RecommendedSolution {
    RecommendedSolution {
        id: "set_power_balanced".to_string(),
        title: "Switch to Balanced Power Plan".to_string(),
        description: "Restores full CPU turbo boost and PCIe responsiveness by switching away from Power Saver.".to_string(),
        risk_level: "safe".to_string(),
        requires_admin: false,
        estimated_time: "Instant".to_string(),
        creates_backup: false,
        action: SolutionAction::SetPowerBalanced,
    }
}

fn sol_start_service(service_name: &str, display_name: &str) -> RecommendedSolution {
    RecommendedSolution {
        id: format!("start_svc_{}", service_name.to_ascii_lowercase()),
        title: format!("Start '{}' Service", display_name),
        description: format!(
            "Starts the stopped '{}' ({}) automatic service immediately.",
            display_name, service_name
        ),
        risk_level: "safe".to_string(),
        requires_admin: true,
        estimated_time: "< 5 sec".to_string(),
        creates_backup: false,
        action: SolutionAction::StartService {
            service_name: service_name.to_string(),
        },
    }
}

// ─── 1. BSOD BugCheck Dictionary (34 Major Codes + Param1 & Driver Enrichment) ───

struct BugCheckSpec {
    code: u32,
    name: &'static str,
    category: &'static str,
    explanation: &'static str,
    causes: &'static [&'static str],
    mem_related: bool,
    gpu_related: bool,
    storage_related: bool,
}

const BUGCHECK_DB: &[BugCheckSpec] = &[
    BugCheckSpec {
        code: 0x0000000A,
        name: "IRQL_NOT_LESS_OR_EQUAL",
        category: "Kernel / Driver Memory",
        explanation: "A kernel-mode process or driver attempted to access paged or invalid memory while running at an elevated Interrupt Request Level (DISPATCH_LEVEL or higher).",
        causes: &[
            "Faulty or outdated third-party kernel driver (.sys)",
            "Unstable RAM or aggressive XMP/EXPO memory overclock",
            "Incompatible kernel-level antivirus or anti-cheat filter driver",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000018,
        name: "REFERENCE_BY_POINTER",
        category: "Kernel Object Management",
        explanation: "The reference count of a Windows kernel object became inconsistent with its open handle count, indicating driver reference-counting bugs or RAM bit-flips.",
        causes: &[
            "Third-party filter or device driver improperly releasing kernel objects",
            "Corrupted system files or RAM bit-flip",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000019,
        name: "BAD_POOL_HEADER",
        category: "Kernel Pool Memory",
        explanation: "A Windows kernel memory pool header was corrupted before allocation or deallocation, almost always caused by a buffer overrun in a device driver or failing RAM.",
        causes: &[
            "Buffer overrun in a storage, network, or audio kernel driver",
            "Defective RAM stick corrupting adjacent kernel pool blocks",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x0000001A,
        name: "MEMORY_MANAGEMENT",
        category: "Memory / Virtual Paging",
        explanation: "Windows detected a severe corruption in its virtual memory management structures (page tables, PFN database, or working set).",
        causes: &[
            "Defective physical RAM module or unstable XMP/EXPO profile",
            "Corrupted pagefile on a failing SSD/HDD",
            "Corrupted Windows system binaries",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x0000001E,
        name: "KMODE_EXCEPTION_NOT_HANDLED",
        category: "Kernel Exception",
        explanation: "A kernel-mode driver threw a CPU exception (such as an access violation or illegal instruction) that no exception handler caught.",
        causes: &[
            "Buggy third-party GPU, network, or anti-cheat driver",
            "Outdated motherboard BIOS microcode",
            "Unstable CPU undervolt or overclock",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000024,
        name: "NTFS_FILE_SYSTEM",
        category: "Storage / File System",
        explanation: "An unhandled exception occurred inside ntfs.sys while reading or writing NTFS file system metadata.",
        causes: &[
            "On-disk NTFS metadata corruption after power loss",
            "Failing SSD/HDD with uncorrectable read errors",
            "Faulty SATA/NVMe storage driver or cable",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x0000003B,
        name: "SYSTEM_SERVICE_EXCEPTION",
        category: "System Call / Graphics / Driver",
        explanation: "An exception occurred while transitioning from user-mode code into a privileged kernel system service routine (frequently win32kfull.sys or a GPU driver).",
        causes: &[
            "Graphics driver crash during DirectX/window rendering",
            "Corrupted Windows system files",
            "Unstable RAM or CPU cache voltage",
        ],
        mem_related: true,
        gpu_related: true,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x0000004E,
        name: "PFN_LIST_CORRUPT",
        category: "Physical Memory (PFN)",
        explanation: "The Page Frame Number (PFN) list tracking physical RAM pages was corrupted, typically by a driver passing a bad MDL descriptor or physical RAM failure.",
        causes: &[
            "Defective physical RAM DIMM",
            "Driver corrupting Direct Memory Access (DMA) descriptors",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000050,
        name: "PAGE_FAULT_IN_NONPAGED_AREA",
        category: "Kernel Memory / Drivers",
        explanation: "Kernel code referenced a memory address in nonpaged pool that does not exist or was already freed.",
        causes: &[
            "Faulty third-party device driver referencing freed memory",
            "Failing RAM stick or unstable memory timings",
            "Incompatible antivirus/EDR or disk encryption filter driver",
            "Corrupted NTFS volume or pagefile sectors",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x00000074,
        name: "BAD_SYSTEM_CONFIG_INFO",
        category: "Registry / Boot Configuration",
        explanation: "The SYSTEM registry hive or boot configuration data (BCD) is corrupted or unreadable during startup.",
        causes: &[
            "Sudden power loss during registry flush",
            "Bad blocks on boot drive",
            "Invalid manual bcdedit boot parameter edit",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x0000007A,
        name: "KERNEL_DATA_INPAGE_ERROR",
        category: "Storage / Pagefile I/O",
        explanation: "Windows failed to read a required kernel memory page from the pagefile on disk into RAM due to a storage I/O error.",
        causes: &[
            "Failing SSD/HDD or bad disk blocks on the system drive",
            "Loose SATA cable or overheating M.2 NVMe controller",
            "Storage controller reset (Event 129 / 153)",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x0000007B,
        name: "INACCESSIBLE_BOOT_DEVICE",
        category: "Boot / Storage Controller",
        explanation: "Windows lost access to the system boot partition during I/O initialization.",
        causes: &[
            "BIOS SATA/NVMe mode switched between AHCI, RAID, and VMD",
            "Corrupted boot storage driver (stornvme.sys / iaStorVD.sys)",
            "Failing boot SSD or damaged partition table",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x0000007E,
        name: "SYSTEM_THREAD_EXCEPTION_NOT_HANDLED",
        category: "Kernel System Thread",
        explanation: "A system worker thread generated an unhandled exception inside kernel space (check the faulting .sys module on the stack).",
        causes: &[
            "Crash in a third-party audio, Wi-Fi, USB, or GPU driver",
            "Outdated BIOS when running newer Windows builds",
            "Corrupted system files",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x0000007F,
        name: "UNEXPECTED_KERNEL_MODE_TRAP",
        category: "CPU / Kernel Stack Trap",
        explanation: "The CPU raised a hardware trap (commonly 0x8 Double Fault from kernel stack overflow or memory corruption) that the kernel could not recover from.",
        causes: &[
            "Unstable CPU overclock/undervolt or overheating",
            "Stacked filter drivers overflowing the kernel stack",
            "Defective RAM module",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x0000009C,
        name: "MACHINE_CHECK_EXCEPTION",
        category: "CPU / Hardware Fault",
        explanation: "The processor reported an unrecoverable hardware Machine Check Exception on its internal caches, interconnects, or memory controller.",
        causes: &[
            "CPU core voltage instability or thermal throttling failure",
            "Power supply transient droop under heavy load",
            "Motherboard VRM or CPU hardware defect",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x0000009F,
        name: "DRIVER_POWER_STATE_FAILURE",
        category: "Power Management / Drivers",
        explanation: "A device driver failed to complete a power state transition IRP in time during sleep, hibernate, Modern Standby, or shutdown.",
        causes: &[
            "Wi-Fi, Bluetooth, Thunderbolt, or discrete GPU driver hanging during sleep/wake",
            "Aggressive PCIe Link State Power Management (ASPM)",
            "Outdated chipset or ACPI firmware",
        ],
        mem_related: false,
        gpu_related: true,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x000000BE,
        name: "ATTEMPTED_WRITE_TO_READONLY_MEMORY",
        category: "Driver Memory Protection",
        explanation: "A kernel driver attempted to overwrite a read-only code or data segment in kernel memory.",
        causes: &[
            "Buggy or corrupted device driver",
            "Memory pointer corruption from unstable RAM",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x000000C2,
        name: "BAD_POOL_CALLER",
        category: "Driver Pool Allocation",
        explanation: "A kernel thread made an invalid memory pool request (such as double-freeing memory or freeing pool memory at an illegal IRQL).",
        causes: &[
            "Faulty third-party network, VPN, USB, or audio driver",
            "Outdated security/antivirus kernel filter",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x000000C4,
        name: "DRIVER_VERIFIER_DETECTED_VIOLATION",
        category: "Driver Verifier",
        explanation: "Windows Driver Verifier caught a monitored driver performing an illegal memory, IRQL, or I/O operation.",
        causes: &[
            "Faulty third-party driver flagged by verifier.exe",
            "Driver Verifier left enabled after troubleshooting (run 'verifier /reset' if no longer needed)",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x000000C5,
        name: "DRIVER_CORRUPTED_EXPOOL",
        category: "Kernel Pool Corruption",
        explanation: "Windows accessed corrupted executive pool memory at a high IRQL, caused by a misbehaving driver writing out of bounds.",
        causes: &[
            "Buggy kernel-mode driver writing past allocated pool bounds",
            "Unstable system RAM",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x000000CE,
        name: "DRIVER_UNLOADED_WITHOUT_CANCELLING_PENDING_OPERATIONS",
        category: "Driver Lifecycle",
        explanation: "A driver unloaded from memory without cancelling its timers, DPCs, or worker threads, causing the kernel to jump into unmapped memory.",
        causes: &[
            "Recently unloaded .sys driver (check Unloaded Modules in the minidump)",
            "Failed driver update or anti-cheat teardown bug",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x000000D1,
        name: "DRIVER_IRQL_NOT_LESS_OR_EQUAL",
        category: "Network / Storage / USB Driver",
        explanation: "A specific kernel-mode driver tried to touch pageable or invalid memory while executing at high IRQL (commonly network, USB, or anti-cheat drivers).",
        causes: &[
            "Faulty Wi-Fi/Ethernet driver (e.g. Netwtw14.sys, rtwlane.sys)",
            "Buggy USB, audio, or kernel anti-cheat driver (vgk.sys, bedaisy.sys)",
            "RAM instability corrupting driver pointers",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x000000EF,
        name: "CRITICAL_PROCESS_DIED",
        category: "Windows Core Process",
        explanation: "A user-mode process vital to Windows operation (csrss.exe, wininit.exe, services.exe, lsass.exe, or svchost.exe) terminated unexpectedly.",
        causes: &[
            "Corrupted Windows system files or failed Windows Update",
            "System SSD dropping offline under load (causing paging reads in csrss/svchost to fail)",
            "Malware or aggressive third-party system tweaker",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x000000F4,
        name: "CRITICAL_OBJECT_TERMINATION",
        category: "Windows Core Process / Storage",
        explanation: "A process or thread critical to OS survival exited or was terminated unexpectedly.",
        causes: &[
            "Boot SSD momentarily disconnecting during wake or heavy I/O",
            "Corrupted OS system binaries",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x000000FE,
        name: "BUGCODE_USB_DRIVER",
        category: "USB Subsystem",
        explanation: "An internal fatal error occurred inside the Windows USB host controller or hub driver stack.",
        causes: &[
            "Malfunctioning USB peripheral, hub, or shorted USB port",
            "Outdated chipset/USB xHCI controller driver",
            "USB selective suspend firmware bug",
        ],
        mem_related: false,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000109,
        name: "CRITICAL_STRUCTURE_CORRUPTION",
        category: "Kernel Patch Protection (PatchGuard)",
        explanation: "Kernel Patch Protection detected unauthorized modification or bit-corruption of critical Windows kernel code, IDT/GDT tables, or MSRs.",
        causes: &[
            "Unstable RAM or CPU cache corrupting kernel code pages",
            "Incompatible low-level driver, rootkit, or legacy tuning tool",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x0000010E,
        name: "VIDEO_MEMORY_MANAGEMENT_INTERNAL",
        category: "Graphics / VRAM",
        explanation: "The DirectX Video Memory Manager (dxgmms2.sys) detected an unrecoverable inconsistency while managing GPU VRAM or shared system memory.",
        causes: &[
            "Corrupted or buggy GPU display driver (NVIDIA / AMD / Intel)",
            "Unstable GPU VRAM overclock or failing video memory",
            "Hardware-accelerated GPU scheduling bug",
        ],
        mem_related: false,
        gpu_related: true,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000116,
        name: "VIDEO_TDR_FAILURE",
        category: "Graphics / GPU Driver",
        explanation: "Your GPU stopped responding to DirectX commands, Windows attempted to reset the display driver (Timeout Detection & Recovery), and the reset timed out.",
        causes: &[
            "Crashed or corrupted GPU driver (nvlddmkm.sys, amdkmdag.sys, igdkmd64.sys)",
            "GPU overheating, unstable GPU overclock/undervolt, or PCIe riser cable signal loss",
            "Insufficient PSU PCIe power delivery (daisy-chained power cables)",
        ],
        mem_related: false,
        gpu_related: true,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000119,
        name: "VIDEO_SCHEDULER_INTERNAL_ERROR",
        category: "Graphics / GPU Scheduler",
        explanation: "The Windows DirectX GPU Packet Scheduler detected an invalid command fence or fatal violation from the graphics driver.",
        causes: &[
            "GPU driver bug during game/video rendering or sleep wake",
            "Hardware-accelerated GPU scheduling conflict",
            "Failing GPU hardware or unstable VRAM clock",
        ],
        mem_related: false,
        gpu_related: true,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000124,
        name: "WHEA_UNCORRECTABLE_ERROR",
        category: "Fatal Hardware Fault (WHEA)",
        explanation: "The Windows Hardware Error Architecture received a fatal, uncorrectable hardware fault signal directly from the CPU, PCIe bus, or NVMe controller.",
        causes: &[
            "CPU voltage/clock instability, degraded boost curve, or CPU overheating",
            "NVMe SSD firmware hang or failing PCIe device/riser",
            "Outdated motherboard BIOS / AGESA / Intel microcode",
            "Failing power supply unit (PSU)",
        ],
        mem_related: true,
        gpu_related: true,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x00000133,
        name: "DPC_WATCHDOG_VIOLATION",
        category: "Driver Latency / Hang",
        explanation: "A kernel driver spent too long inside a Deferred Procedure Call (DPC) at DISPATCH_LEVEL, freezing CPU interrupts until the watchdog timer tripped.",
        causes: &[
            "NVMe/SATA storage driver waiting on an unresponsive SSD (stornvme.sys)",
            "GPU, Wi-Fi, or audio driver stuck in a spinlock",
            "Outdated SSD firmware or motherboard chipset drivers",
        ],
        mem_related: false,
        gpu_related: true,
        storage_related: true,
    },
    BugCheckSpec {
        code: 0x00000139,
        name: "KERNEL_SECURITY_CHECK_FAILURE",
        category: "Kernel Security / Memory Integrity",
        explanation: "Kernel code failed a fast-fail security check (__fastfail), most commonly due to a corrupted doubly-linked list entry or stack security cookie.",
        causes: &[
            "Third-party kernel driver corrupting list pointers (use-after-free)",
            "RAM bit-flip or unstable XMP/EXPO memory profile",
            "Corrupted Windows system files",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x0000013A,
        name: "KERNEL_MODE_HEAP_CORRUPTION",
        category: "Kernel Heap",
        explanation: "The Windows kernel segment heap detected internal metadata corruption (buffer overflow, double-free, or use-after-free in a driver).",
        causes: &[
            "Buggy third-party kernel driver corrupting heap allocations",
            "Defective system RAM",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: false,
    },
    BugCheckSpec {
        code: 0x00000154,
        name: "UNEXPECTED_STORE_EXCEPTION",
        category: "Memory Compression / Storage",
        explanation: "The Windows Kernel Store Manager caught an unexpected exception while decompressing memory pages or reading compressed pages from the pagefile.",
        causes: &[
            "Failing NVMe/SATA boot SSD dropping I/O requests",
            "Faulty physical RAM corrupting compressed store pages",
            "Outdated SSD firmware or storage controller driver",
        ],
        mem_related: true,
        gpu_related: false,
        storage_related: true,
    },
];

// ─── 2. HRESULT / NTSTATUS Dictionary ───

struct StatusSpec {
    code: u32,
    name: &'static str,
    category: &'static str,
    classification: &'static str,
    explanation: &'static str,
    causes: &'static [&'static str],
    win_update: bool,
    dism_sfc: bool,
}

const STATUS_DB: &[StatusSpec] = &[
    StatusSpec {
        code: 0x80070005,
        name: "E_ACCESSDENIED",
        category: "Permissions / Security",
        classification: "error",
        explanation: "Windows blocked the operation due to insufficient privileges, locked ACL permissions, or third-party antivirus interference.",
        causes: &[
            "Command or installer needs Administrator elevation",
            "Third-party antivirus or Controlled Folder Access blocking writes",
            "Corrupted file/registry ACLs in Windows Update or AppData",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x80070002,
        name: "ERROR_FILE_NOT_FOUND",
        category: "File System / Windows Update",
        classification: "error",
        explanation: "A required file or staged Windows Update payload could not be found at the expected path.",
        causes: &[
            "Incomplete or corrupted SoftwareDistribution download cache",
            "Missing system file or broken scheduled task target",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x80070020,
        name: "ERROR_SHARING_VIOLATION",
        category: "File Locking",
        classification: "warning",
        explanation: "The file cannot be accessed or updated because another process (often an antivirus scanner or background updater) holds an exclusive lock on it.",
        causes: &[
            "Real-time antivirus scanning a staged update file",
            "Application or background service still running during update",
        ],
        win_update: true,
        dism_sfc: false,
    },
    StatusSpec {
        code: 0x80070057,
        name: "E_INVALIDARG",
        category: "System / Windows Update",
        classification: "error",
        explanation: "A Windows API rejected an invalid parameter, commonly triggered by corrupted Windows Update cache metadata or damaged registry policy keys.",
        causes: &[
            "Corrupted SoftwareDistribution metadata",
            "Corrupted Component-Based Servicing (CBS) store",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x80070422,
        name: "ERROR_SERVICE_DISABLED",
        category: "Windows Services",
        classification: "error",
        explanation: "The requested feature failed because a required underlying Windows service (such as Windows Update or BITS) is disabled.",
        causes: &[
            "Windows Update (wuauserv) or Background Intelligent Transfer Service (BITS) set to Disabled",
            "Third-party 'debloat' script disabled core Windows services",
        ],
        win_update: false,
        dism_sfc: false,
    },
    StatusSpec {
        code: 0x80070490,
        name: "ERROR_NOT_FOUND",
        category: "Servicing / CBS Store",
        classification: "error",
        explanation: "Element Not Found in the Windows Component-Based Servicing manifest database, preventing updates or optional features from installing.",
        causes: &[
            "Corrupted CBS manifest in C:\\Windows\\WinSxS",
            "Interrupted cumulative update installation",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x80073712,
        name: "ERROR_SXS_COMPONENT_STORE_CORRUPT",
        category: "WinSxS Component Store",
        classification: "error",
        explanation: "The Side-by-Side (WinSxS) component store contains missing or corrupted files needed to service Windows.",
        causes: &[
            "Disk write error or forced power-off during an earlier update",
            "Aggressive third-party disk cleaner deleting WinSxS files",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x800F081F,
        name: "CBS_E_SOURCE_MISSING",
        category: "DISM / Servicing",
        classification: "error",
        explanation: "Component-Based Servicing could not find valid repair source files online or in the local WinSxS store.",
        causes: &[
            "Corrupted WinSxS component store",
            "WSUS group policy blocking DISM from reaching Windows Update servers",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x800F0831,
        name: "CBS_E_STORE_CORRUPTION",
        category: "Servicing Stack",
        classification: "error",
        explanation: "CBS encountered corruption or a missing prerequisite cumulative package manifest while staging an update.",
        causes: &[
            "Missing superseded Servicing Stack or cumulative package manifest",
            "Corrupted WinSxS component store",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x800F0922,
        name: "CBS_E_INSTALLERS_FAILED",
        category: "Update Installer / Boot Partition",
        classification: "error",
        explanation: "A Windows Update advanced installer failed — most commonly because the hidden EFI System Partition has less than 100 MB free or VPN software blocked network stack migration.",
        causes: &[
            "EFI System Reserved partition full (OEM firmware fonts/logs)",
            "Disconnected .NET Framework or VPN virtual adapter installer failure",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x800F0984,
        name: "PSFX_E_MATCHING_BINARY_MISSING",
        category: "WinSxS Delta Patching",
        classification: "error",
        explanation: "Forward/reverse delta patching failed because a binary in WinSxS does not match the expected baseline hash.",
        causes: &[
            "Out-of-sync WinSxS hardlinks or modified system binary",
            "Stale SoftwareDistribution update cache",
        ],
        win_update: true,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0x80240034,
        name: "WU_E_DOWNLOAD_FAILED",
        category: "Windows Update",
        classification: "warning",
        explanation: "Windows Update failed to download the update package cleanly.",
        causes: &[
            "Interrupted network connection or corrupted BITS job",
            "Stale files in C:\\Windows\\SoftwareDistribution\\Download",
        ],
        win_update: true,
        dism_sfc: false,
    },
    StatusSpec {
        code: 0x8024402C,
        name: "WU_E_PT_WINHTTP_NAME_NOT_RESOLVED",
        category: "Network / DNS / Update",
        classification: "warning",
        explanation: "Windows Update could not resolve Microsoft update server hostnames via WinHTTP.",
        causes: &[
            "Broken DNS server configuration or stale DNS cache",
            "Dead WinHTTP proxy or hosts file entry blocking Microsoft domains",
        ],
        win_update: false,
        dism_sfc: false,
    },
    StatusSpec {
        code: 0xC0000005,
        name: "STATUS_ACCESS_VIOLATION",
        category: "Application Crash",
        classification: "error",
        explanation: "An application attempted to read or write a memory address it does not own (null/dangling pointer dereference or corrupted DLL).",
        causes: &[
            "Bug in the crashing application or an injected overlay/hook DLL",
            "Corrupted GPU shader cache or outdated graphics driver",
            "Unstable system RAM",
        ],
        win_update: false,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0xC0000409,
        name: "STATUS_STACK_BUFFER_OVERRUN",
        category: "Application Crash (Fast-Fail)",
        classification: "error",
        explanation: "Windows immediately terminated the process after detecting a stack-based buffer overrun or an explicit __fastfail security abort.",
        causes: &[
            "Application bug or corrupted Visual C++ / system runtime DLL",
            "Third-party shell extension or overlay hook conflict",
        ],
        win_update: false,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0xC000007B,
        name: "STATUS_INVALID_IMAGE_FORMAT",
        category: "DLL Architecture Mismatch",
        classification: "error",
        explanation: "A 64-bit application attempted to load a 32-bit DLL (or vice versa), or a required runtime binary is truncated/corrupted.",
        causes: &[
            "Broken Microsoft Visual C++ Redistributable or DirectX DLLs",
            "32-bit DLL manually copied into System32 instead of SysWOW64",
        ],
        win_update: false,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0xC0000142,
        name: "STATUS_DLL_INIT_FAILED",
        category: "Application / DLL Initialization",
        classification: "error",
        explanation: "A dynamically linked library (DLL) returned failure from its DllMain initialization routine during process startup.",
        causes: &[
            "Corrupted Windows system DLLs or Visual C++ runtime",
            "Incompatible third-party antivirus/anti-cheat injection",
        ],
        win_update: false,
        dism_sfc: true,
    },
    StatusSpec {
        code: 0xE0434352,
        name: "CLR_EXCEPTION",
        category: ".NET Runtime Crash",
        classification: "error",
        explanation: "A .NET application crashed with an unhandled managed exception (ASCII 'CCR' = 0x434352). Check Event ID 1026 (.NET Runtime) right before Event 1000 for the exact C# stack trace.",
        causes: &[
            "Missing configuration file, permission error, or bug in the .NET app",
            "Damaged .NET Runtime installation",
        ],
        win_update: false,
        dism_sfc: true,
    },
];

// ─── 3. Known Kernel Drivers & Victim Binary Knowledge Base ───

struct DriverSpec {
    filename: &'static str,
    vendor: &'static str,
    category: &'static str,
    is_victim_binary: bool,
    explanation: &'static str,
    causes: &'static [&'static str],
}

const DRIVER_DB: &[DriverSpec] = &[
    DriverSpec {
        filename: "ntoskrnl.exe",
        vendor: "Microsoft Windows Kernel",
        category: "OS Kernel (Usually Victim, Not Culprit)",
        is_victim_binary: true,
        explanation: "ntoskrnl.exe is the core Windows NT kernel image. When tools list ntoskrnl.exe as the crash address, it almost NEVER means Windows itself is defective — ntoskrnl.exe simply executed KeBugCheckEx after a third-party .sys driver or bad RAM stick passed it a corrupted pointer!",
        causes: &[
            "A third-party .sys driver further down the call stack passed invalid memory to the kernel",
            "Unstable RAM / XMP profile flipping bits in kernel pool structures",
            "Corrupted system files (verify with SFC / DISM)",
        ],
    },
    DriverSpec {
        filename: "nvlddmkm.sys",
        vendor: "NVIDIA Corporation",
        category: "GPU Display Driver",
        is_victim_binary: false,
        explanation: "nvlddmkm.sys is the NVIDIA Windows Kernel Mode Display Driver. Crashes or TDR resets here point directly to GPU driver instability, unstable GPU clocks, PCIe riser issues, or power delivery.",
        causes: &[
            "Corrupted NVIDIA shader cache or driver upgrade residue (clean install or DDU recommended)",
            "GPU core/VRAM overclock or undervolt instability",
            "PCIe Gen4/Gen5 riser cable signal integrity error or PSU transient",
        ],
    },
    DriverSpec {
        filename: "amdkmdag.sys",
        vendor: "Advanced Micro Devices (AMD)",
        category: "GPU Display Driver",
        is_victim_binary: false,
        explanation: "amdkmdag.sys is the AMD Radeon Kernel Mode Display Driver. Timeouts or page faults here indicate GPU driver resets, MPO/ULPS power state glitches, or VRAM/power instability.",
        causes: &[
            "Outdated or corrupted AMD Adrenalin driver installation",
            "Multi-Plane Overlay (MPO) or aggressive GPU undervolt/overclock",
            "GPU thermal hotspot or PSU power transient",
        ],
    },
    DriverSpec {
        filename: "igdkmd64.sys",
        vendor: "Intel Corporation",
        category: "Integrated/Arc GPU Driver",
        is_victim_binary: false,
        explanation: "igdkmd64.sys is the Intel Graphics Kernel Mode Driver responsible for Intel UHD, Iris Xe, and Arc GPUs.",
        causes: &[
            "Outdated OEM Intel graphics driver",
            "Shared system RAM instability (iGPUs use system DDR4/DDR5 as VRAM)",
        ],
    },
    DriverSpec {
        filename: "dxgkrnl.sys",
        vendor: "Microsoft DirectX Graphics Kernel",
        category: "Graphics Subsystem",
        is_victim_binary: false,
        explanation: "dxgkrnl.sys is the Windows DirectX Graphics Kernel broker. It intentionally triggers BugCheck 0x116 / 0x119 when your vendor GPU driver (NVIDIA, AMD, or Intel) stops responding.",
        causes: &[
            "Vendor GPU driver hung and failed TDR recovery",
            "Corrupted DirectX / system files or unstable GPU hardware",
        ],
    },
    DriverSpec {
        filename: "rtwlane.sys",
        vendor: "Realtek Semiconductor",
        category: "Wi-Fi Network Driver",
        is_victim_binary: false,
        explanation: "rtwlane.sys is the Realtek PCIe Wireless LAN kernel driver, a well-known culprit behind IRQL_NOT_LESS_OR_EQUAL (0xD1) and sleep/wake (0x9F) crashes.",
        causes: &[
            "Outdated Realtek WLAN driver version",
            "PCIe Active State Power Management (ASPM) wake bug",
        ],
    },
    DriverSpec {
        filename: "netwtw14.sys",
        vendor: "Intel Corporation",
        category: "Wi-Fi Network Driver",
        is_victim_binary: false,
        explanation: "Netwtw14.sys (and Netwtw10/Netwtw12.sys) is the Intel Wireless Wi-Fi kernel driver.",
        causes: &[
            "Outdated Intel PROSet/Wireless Wi-Fi driver",
            "Modern Standby / sleep transition packet queue race condition",
        ],
    },
    DriverSpec {
        filename: "stornvme.sys",
        vendor: "Microsoft Standard NVM Express",
        category: "NVMe Storage Driver",
        is_victim_binary: false,
        explanation: "stornvme.sys is Windows' built-in NVMe SSD driver. When it appears in DPC_WATCHDOG_VIOLATION (0x133) or WHEA (0x124), the physical NVMe SSD usually stopped responding to I/O commands.",
        causes: &[
            "NVMe SSD thermal throttling or controller firmware hang",
            "Failing M.2 SSD or poorly seated M.2 slot",
            "PCIe power saving (NVMe APST) firmware incompatibility",
        ],
    },
    DriverSpec {
        filename: "vgk.sys",
        vendor: "Riot Games (Vanguard)",
        category: "Kernel Anti-Cheat Driver",
        is_victim_binary: false,
        explanation: "vgk.sys is Riot Vanguard's boot-start ring-0 anti-cheat driver. Because it loads at boot and hooks low-level memory protections, conflicts with BIOS virtualization/HVCI or RGB/hardware-monitoring drivers can trigger BSODs.",
        causes: &[
            "Conflict with vulnerable third-party hardware monitoring or RGB drivers",
            "Outdated motherboard BIOS, IOMMU, or Memory Integrity (HVCI) edge case",
        ],
    },
    DriverSpec {
        filename: "bedaisy.sys",
        vendor: "BattlEye Innovations",
        category: "Kernel Anti-Cheat Driver",
        is_victim_binary: false,
        explanation: "bedaisy.sys is the BattlEye kernel-mode anti-cheat driver loaded when launching BattlEye-protected games.",
        causes: &[
            "Corrupted BattlEye service files",
            "Conflict with kernel-mode overlays, debuggers, or outdated Windows builds",
        ],
    },
    DriverSpec {
        filename: "easyanticheat.sys",
        vendor: "Epic Games (Easy Anti-Cheat)",
        category: "Kernel Anti-Cheat Driver",
        is_victim_binary: false,
        explanation: "EasyAntiCheat.sys / EasyAntiCheat_EOS.sys is a ring-0 anti-cheat driver that can BSOD when conflicting with kernel hooks or unstable XMP memory.",
        causes: &[
            "Outdated BIOS microcode (especially 13th/14th Gen Intel or early AM5 AGESA)",
            "Conflict with third-party RGB/fan kernel drivers",
        ],
    },
];

// ─── 4. Device Manager CM_PROB Codes ───

fn lookup_cm_prob(code_num: u32) -> Option<ErrorInsight> {
    let (name, classification, explanation, causes): (&str, &str, &str, &[&str]) = match code_num {
        1 => (
            "CM_PROB_NOT_CONFIGURED",
            "warning",
            "This hardware device is not configured correctly because a matching driver is missing or incomplete.",
            &["Missing OEM chipset/device driver", "Interrupted driver installation"],
        ),
        10 => (
            "CM_PROB_FAILED_START",
            "error",
            "The device driver attempted to start the hardware, but returned an initialization error (Code 10).",
            &[
                "Outdated or incompatible device driver",
                "Insufficient USB port power or loose hardware connection",
                "Firmware hang requiring full power cycle",
            ],
        ),
        12 => (
            "CM_PROB_NORMAL_CONFLICT",
            "error",
            "This device cannot find enough free hardware resources (PCIe BAR memory, I/O ports, or IRQ lines) to operate.",
            &[
                "BIOS 'Above 4G Decoding' disabled with modern GPUs",
                "Motherboard PCIe lane sharing conflict",
            ],
        ),
        14 => (
            "CM_PROB_NEED_RESTART",
            "info",
            "A driver update or hardware reconfiguration is pending and requires a Windows restart to take effect.",
            &["Pending reboot after driver installation"],
        ),
        19 => (
            "CM_PROB_REGISTRY",
            "error",
            "Windows cannot start this hardware device because its UpperFilters/LowerFilters configuration in the registry is incomplete or damaged.",
            &[
                "Leftover UpperFilters/LowerFilters from uninstalled software",
                "Corrupted PnP device registry key",
            ],
        ),
        22 => (
            "CM_PROB_DISABLED",
            "info",
            "This device is administratively disabled in Device Manager.",
            &["Manually disabled by a user or power-management script"],
        ),
        28 => (
            "CM_PROB_FAILED_INSTALL",
            "warning",
            "No drivers are installed for this hardware device.",
            &[
                "Missing motherboard chipset, serial IO, or peripheral driver",
                "Windows Update optional driver updates not yet installed",
            ],
        ),
        31 => (
            "CM_PROB_FAILED_ADD",
            "error",
            "The device is not working properly because Windows cannot load the drivers required for it.",
            &[
                "Corrupted graphics or virtual adapter driver",
                "Driver blocked by Memory Integrity (HVCI)",
            ],
        ),
        32 => (
            "CM_PROB_DISABLED_SERVICE",
            "error",
            "The kernel driver service backing this device has its Start type set to Disabled in the registry.",
            &["Underlying driver service disabled in HKLM\\SYSTEM\\CurrentControlSet\\Services"],
        ),
        37 => (
            "CM_PROB_FAILED_DRIVER_ENTRY",
            "error",
            "Windows could not initialize the device driver (DriverEntry returned failure).",
            &["Corrupted .sys driver binary or incompatible Windows version"],
        ),
        39 => (
            "CM_PROB_DRIVER_FAILED_LOAD",
            "error",
            "Windows cannot load the device driver because the .sys binary is corrupted, missing, or blocked by Core Isolation (HVCI).",
            &[
                "Incompatible legacy driver blocked by Memory Integrity (HVCI)",
                "Missing or corrupted driver file in System32\\drivers",
            ],
        ),
        43 => (
            "CM_PROB_FAILED_POST_START",
            "error",
            "Windows stopped this device because the hardware itself reported a failure after starting (Code 43).",
            &[
                "USB descriptor failure or damaged USB cable/port",
                "GPU hardware/VRAM fault, modded VBIOS, or PCIe power issue",
                "Corrupted device driver state requiring clean reinstall",
            ],
        ),
        45 => (
            "CM_PROB_PHANTOM",
            "benign_noise",
            "This device is not currently connected to the computer (ghost/disconnected plug-and-play entry). Safe to ignore.",
            &["Unplugged USB peripheral or disconnected monitor"],
        ),
        48 => (
            "CM_PROB_DRIVER_BLOCKED",
            "error",
            "The software for this device has been blocked from starting because it is known to cause stability or security problems on Windows.",
            &["Vulnerable or deprecated driver on Microsoft's blocklist"],
        ),
        52 => (
            "CM_PROB_UNSIGNED_DRIVER",
            "error",
            "Windows cannot verify the digital signature for the drivers required for this device (Code 52).",
            &[
                "Unsigned or tampered .sys driver blocked by Secure Boot / Driver Signature Enforcement",
                "Missing root certificate or corrupted cat file",
            ],
        ),
        _ => return None,
    };

    let safe_ignore = classification == "benign_noise";
    let mut solutions = vec![sol_nav(
        "nav_drivers",
        "Inspect in Driver Manager",
        "View device status, driver version, signer, and problem codes.",
        "driver-manager",
        None,
        None,
        None,
    )];
    if matches!(code_num, 19 | 31 | 37 | 39 | 52) {
        solutions.push(sol_cli(
            "sfc_driver_repair",
            "Run System File Checker (SFC)",
            "Repairs corrupted signed Windows driver packages and system binaries.",
            "sfc",
            "safe",
            true,
            "3–5 min",
        ));
    }

    Some(ErrorInsight {
        code: format!("Code {}", code_num),
        name: name.to_string(),
        category: "Device Manager (PnP)".to_string(),
        classification: classification.to_string(),
        confidence: "High".to_string(),
        plain_explanation: explanation.to_string(),
        likely_causes: causes.iter().map(|s| (*s).to_string()).collect(),
        is_safe_to_ignore: safe_ignore,
        solutions,
    })
}

// ─── 5. Event ID + Benign OS Noise Classifier ───

pub fn lookup_event_insight(provider_hint: Option<&str>, event_id: u32) -> Option<ErrorInsight> {
    let raw_p = provider_hint.unwrap_or("").to_ascii_lowercase();
    let has_specific_provider = [
        "dcom",
        "distributedcom",
        "kernel-power",
        "eventlog",
        "eventtracing",
        "spp",
        "whea",
        "display",
        "disk",
        "stornvme",
        "storport",
        "ntfs",
        "application error",
        "hang",
        "service control",
        "scm",
        "dns",
        "windowsupdate",
    ]
    .iter()
    .any(|k| raw_p.contains(k));
    let p = if has_specific_provider {
        raw_p.as_str()
    } else {
        ""
    };

    // Benign OS Noise checks first!
    if event_id == 10016 && (p.is_empty() || p.contains("dcom") || p.contains("distributedcom")) {
        return Some(ErrorInsight {
            code: "Event 10016".to_string(),
            name: "DistributedCOM Permission Warning (Benign OS Noise)".to_string(),
            category: "Benign Windows Noise".to_string(),
            classification: "benign_noise".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "Windows logged that a background COM server requested local activation permissions not granted by default. Microsoft officially documents Event 10016 (KB4022522) as expected by-design behavior — modifying DCOM ACLs to hide it can actually weaken security.".to_string(),
            likely_causes: vec![
                "Standard Windows internal COM component behaviour (by design)".to_string(),
            ],
            is_safe_to_ignore: true,
            solutions: vec![],
        });
    }

    if event_id == 2 && (p.is_empty() || p.contains("eventtracing") || p.contains("kernel-eventtracing")) {
        return Some(ErrorInsight {
            code: "Event 2 (Kernel-EventTracing)".to_string(),
            name: "ETW Trace Session Status (Benign OS Noise)".to_string(),
            category: "Benign Windows Noise".to_string(),
            classification: "benign_noise".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "A background diagnostic Event Tracing for Windows (ETW) session failed to start or already existed during boot. This does not affect system stability or performance.".to_string(),
            likely_causes: vec![
                "Telemetry or ReadyBoot ETW session transiently unavailable at startup".to_string(),
            ],
            is_safe_to_ignore: true,
            solutions: vec![],
        });
    }

    if matches!(event_id, 16384 | 1003) && (p.is_empty() || p.contains("spp") || p.contains("security-spp")) {
        return Some(ErrorInsight {
            code: format!("Event {} (Security-SPP)", event_id),
            name: "Software Protection Platform Routine Check (Benign)".to_string(),
            category: "Benign Windows Noise".to_string(),
            classification: "benign_noise".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "Windows Software Protection Platform scheduled or completed its routine activation verification check. Completely normal background housekeeping.".to_string(),
            likely_causes: vec![
                "Routine Windows license activation timer".to_string(),
            ],
            is_safe_to_ignore: true,
            solutions: vec![],
        });
    }

    match event_id {
        41 if p.is_empty() || p.contains("kernel-power") => Some(ErrorInsight {
            code: "Event 41 (Kernel-Power)".to_string(),
            name: "Unexpected System Reboot / Power Loss".to_string(),
            category: "System Crash / Power".to_string(),
            classification: "critical".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "The system rebooted without cleanly shutting down first. This happens after a Blue Screen (BSOD), sudden power outage, PSU protection trip, thermal shutdown, or holding the power button.".to_string(),
            likely_causes: vec![
                "BSOD crash (check Minidump files or repair dump configuration if none were written)".to_string(),
                "Power supply (PSU) transient trip or loose power cable".to_string(),
                "CPU/GPU thermal protection shutdown or unstable BIOS overclock".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_fix_dumps(),
                sol_nav("nav_bsod_41", "Open BSOD & Crash Investigator", "Inspect minidumps and crash correlation hypotheses.", "bsod", None, None, None),
            ],
        }),
        6008 if p.is_empty() || p.contains("eventlog") => Some(ErrorInsight {
            code: "Event 6008 (EventLog)".to_string(),
            name: "Unexpected Shutdown Recorded".to_string(),
            category: "System Crash / Power".to_string(),
            classification: "error".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "The Event Log service detected on boot that the previous Windows session ended abruptly without a clean shutdown sequence.".to_string(),
            likely_causes: vec![
                "System freeze, BSOD, or sudden AC power loss".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_nav("nav_bsod_6008", "Inspect Crash History", "Correlate unexpected shutdowns with BSOD dumps and driver changes.", "bsod", None, None, None),
            ],
        }),
        4101 if p.is_empty() || p.contains("display") => Some(ErrorInsight {
            code: "Event 4101 (Display)".to_string(),
            name: "GPU Driver Timeout & Recovery (TDR)".to_string(),
            category: "Graphics / GPU".to_string(),
            classification: "warning".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "Your display driver stopped responding to GPU commands for over 2 seconds and Windows successfully restarted it (black screen flicker or game crash to desktop). Repeated 4101 events often escalate into BSOD 0x116.".to_string(),
            likely_causes: vec![
                "Unstable GPU overclock/undervolt or corrupted GPU driver".to_string(),
                "GPU overheating or PCIe power cable voltage drop".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_nav("nav_hw_4101", "Check GPU Temperature & Health", "Inspect live GPU thermal and hardware sensors.", "hardware-health", None, None, None),
                sol_cli("dxdiag_4101", "Run DirectX Diagnostics", "Verify DirectX display driver status and feature levels.", "dxdiag", "safe", false, "< 15 sec"),
            ],
        }),
        18 | 46 if p.is_empty() || p.contains("whea") => Some(ErrorInsight {
            code: format!("Event {} (WHEA-Logger)", event_id),
            name: "Fatal Uncorrected Hardware Error".to_string(),
            category: "Hardware Fault (WHEA)".to_string(),
            classification: "critical".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "The CPU or memory controller reported an uncorrectable hardware fault via Windows Hardware Error Architecture (Event 18 = Processor MCE, Event 46 = Memory).".to_string(),
            likely_causes: vec![
                "Unstable CPU Curve Optimizer / undervolt / overclock".to_string(),
                "Defective CPU core or physical RAM module".to_string(),
                "Outdated motherboard BIOS microcode".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_nav("nav_hw_whea_fatal", "Inspect WHEA Hardware Errors", "View detailed WHEA error component breakdown.", "hardware-health", None, None, None),
                sol_cli("mem_diag_whea", "Schedule Windows Memory Diagnostic", "Test physical RAM modules for uncorrectable errors on reboot.", "mem_diag", "moderate", true, "Requires restart"),
            ],
        }),
        17 | 19 if p.is_empty() || p.contains("whea") => Some(ErrorInsight {
            code: format!("Event {} (WHEA-Logger)", event_id),
            name: "Corrected Hardware Error Warning".to_string(),
            category: "Hardware Fault (WHEA)".to_string(),
            classification: "warning".to_string(),
            confidence: "High".to_string(),
            plain_explanation: if event_id == 17 {
                "PCI Express Advanced Error Reporting (AER) corrected bus transmission errors. Often caused by PCIe Gen4/Gen5 riser cables, ASPM power saving, or an unseated GPU/NVMe card.".to_string()
            } else {
                "The CPU corrected an internal cache or interconnect parity error (WHEA 19) — frequently seen with overly aggressive Infinity Fabric (FCLK) or memory controller clocks.".to_string()
            },
            likely_causes: vec![
                "PCIe link signal noise or ASPM power state glitch (Event 17)".to_string(),
                "Memory controller / Infinity Fabric clock instability (Event 19)".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_nav("nav_hw_whea_corr", "Inspect Hardware Health & WHEA Log", "Review corrected hardware error counts and thermals.", "hardware-health", None, None, None),
            ],
        }),
        7 | 11 | 51 | 153 if p.is_empty() || p.contains("disk") || p.contains("stornvme") || p.contains("storport") => Some(ErrorInsight {
            code: format!("Event {} (Disk)", event_id),
            name: match event_id {
                7 => "Bad Disk Block Detected",
                11 => "Storage Controller Hardware Error",
                51 => "Disk Paging I/O Warning",
                _ => "Disk I/O Retry Latency Warning",
            }.to_string(),
            category: "Storage / Disk Health".to_string(),
            classification: if matches!(event_id, 7 | 11) { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            plain_explanation: "Windows encountered physical block errors, controller failures, or timed-out I/O operations when reading or writing to a storage drive.".to_string(),
            likely_causes: vec![
                "Failing SSD/HDD media (verify S.M.A.R.T. health immediately)".to_string(),
                "Loose SATA cable or overheating M.2 NVMe drive".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_nav("nav_hw_disk", "Check S.M.A.R.T. Disk Health", "Inspect drive wear, read/write error counters, and temperatures.", "hardware-health", None, None, None),
                sol_cli("chkdsk_disk", "Run Check Disk (CHKDSK)", "Scan file system structures for bad clusters.", "chkdsk", "moderate", true, "5–15 min"),
            ],
        }),
        55 | 98 if p.is_empty() || p.contains("ntfs") => Some(ErrorInsight {
            code: format!("Event {} (NTFS)", event_id),
            name: "NTFS File System Corruption Detected".to_string(),
            category: "File System".to_string(),
            classification: if event_id == 55 { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            plain_explanation: "The NTFS file system structure on a mounted drive is corrupted or requires spot-fix repair.".to_string(),
            likely_causes: vec![
                "Unclean power loss during disk write".to_string(),
                "Underlying SSD/HDD sector failure".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_cli("chkdsk_ntfs", "Run Check Disk (CHKDSK)", "Repair corrupted NTFS metadata structures.", "chkdsk", "moderate", true, "5–15 min"),
                sol_nav("nav_hw_ntfs", "Verify S.M.A.R.T. Drive Health", "Confirm the physical drive is healthy.", "hardware-health", None, None, None),
            ],
        }),
        1000 if p.is_empty() || p.contains("application error") => Some(ErrorInsight {
            code: "Event 1000 (Application Error)".to_string(),
            name: "User-Mode Application Crash (APPCRASH)".to_string(),
            category: "Application Stability".to_string(),
            classification: "error".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "A user-mode program crashed due to an unhandled exception (check the faulting module name and exception code such as 0xc0000005 or 0xc0000409 in the event message).".to_string(),
            likely_causes: vec![
                "Bug in the application or an injected third-party DLL/overlay".to_string(),
                "Corrupted Visual C++ runtime or system DLLs".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_cli("sfc_app1000", "Run System File Checker (SFC)", "Verify shared Windows DLLs are intact.", "sfc", "safe", true, "3–5 min"),
                sol_nav("nav_logs_1000", "View Application Crash Logs", "Inspect faulting module and exception offset details.", "crash-logs", None, Some("1000"), Some("Error")),
            ],
        }),
        1002 if p.is_empty() || p.contains("hang") => Some(ErrorInsight {
            code: "Event 1002 (Application Hang)".to_string(),
            name: "Application UI Freeze (AppHangB1)".to_string(),
            category: "Application Stability".to_string(),
            classification: "warning".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "A desktop program stopped pumping Windows UI messages ('Not Responding') and was closed.".to_string(),
            likely_causes: vec![
                "Main UI thread blocked on slow disk/network I/O or deadlock".to_string(),
                "System RAM exhaustion causing heavy swap thrashing".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_nav("nav_proc_1002", "Check Resource Usage in Process Manager", "Identify high CPU, RAM, or disk I/O bottlenecks.", "processes", None, None, None),
            ],
        }),
        7000 | 7001 | 7023 | 7031 | 7034 if p.is_empty() || p.contains("service control manager") || p.contains("scm") => Some(ErrorInsight {
            code: format!("Event {} (SCM)", event_id),
            name: "Windows Service Startup Failure or Crash".to_string(),
            category: "Windows Services".to_string(),
            classification: "warning".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "The Service Control Manager reported that a Windows service failed to start, depended on a disabled service, or terminated unexpectedly.".to_string(),
            likely_causes: vec![
                "Disabled dependency service or broken third-party service binary".to_string(),
                "Corrupted system service configuration".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_nav("nav_svc_scm", "Open Services Manager", "Check stopped services and restart affected components.", "services", None, None, None),
            ],
        }),
        1014 if p.is_empty() || p.contains("dns") => Some(ErrorInsight {
            code: "Event 1014 (DNS Client)".to_string(),
            name: "DNS Name Resolution Timeout".to_string(),
            category: "Network / DNS".to_string(),
            classification: "warning".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "Name resolution timed out because none of the configured DNS servers responded in time.".to_string(),
            likely_causes: vec![
                "ISP or router DNS forwarder outage".to_string(),
                "Stale local DNS resolver cache or VPN DNS leak guard".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_cli("flush_dns_1014", "Flush DNS Resolver Cache", "Clears stale or poisoned local DNS entries.", "flush_dns", "safe", false, "Instant"),
                sol_nav("nav_net_1014", "Open Network Diagnostics", "Inspect adapter DNS servers and test lookup latency.", "network-diagnostics", None, None, None),
            ],
        }),
        20 if p.is_empty() || p.contains("windowsupdate") => Some(ErrorInsight {
            code: "Event 20 (WindowsUpdateClient)".to_string(),
            name: "Windows Update Installation Failure".to_string(),
            category: "Windows Update".to_string(),
            classification: "warning".to_string(),
            confidence: "High".to_string(),
            plain_explanation: "Windows Update failed to install a cumulative, driver, or security update package.".to_string(),
            likely_causes: vec![
                "Corrupted SoftwareDistribution download cache".to_string(),
                "Component-Based Servicing (WinSxS) corruption or low C: free space".to_string(),
            ],
            is_safe_to_ignore: false,
            solutions: vec![
                sol_cli("wucache_20", "Clear Windows Update Cache", "Resets SoftwareDistribution downloads and restarts wuauserv & BITS.", "clear_wucache", "safe", true, "< 30 sec"),
                sol_cli("dism_20", "Run DISM RestoreHealth", "Repairs the Windows component store so updates can install.", "dism", "safe", true, "5–10 min"),
            ],
        }),
        _ => None,
    }
}

fn lookup_driver_insight(query: &str) -> Option<ErrorInsight> {
    let clean = query
        .trim()
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(query)
        .trim()
        .to_ascii_lowercase();

    let normalized = match clean.as_str() {
        "netwtw10.sys" | "netwtw12.sys" | "netwtw14.sys" => "netwtw14.sys",
        "igdkmdn64.sys" | "igdkmd64.sys" => "igdkmd64.sys",
        "rtwlanu.sys" | "rt640x64.sys" | "rtwlane.sys" => "rtwlane.sys",
        "easyanticheat_eos.sys" | "easyanticheat.sys" => "easyanticheat.sys",
        other => other,
    };

    let spec = DRIVER_DB
        .iter()
        .find(|d| d.filename == normalized || d.filename.trim_end_matches(".sys") == normalized)?;

    let mut solutions = vec![sol_nav(
        "nav_drv_lookup",
        "Inspect Installed Drivers",
        "Check driver versions, dates, and problem status in Driver Manager.",
        "driver-manager",
        None,
        None,
        None,
    )];
    if spec.is_victim_binary {
        solutions.insert(
            0,
            sol_nav(
                "nav_bsod_ntos",
                "Analyze Minidump Call Stack",
                "Use the native MDMP parser to reveal third-party .sys drivers beneath ntoskrnl.exe.",
                "bsod",
                None,
                None,
                None,
            ),
        );
        solutions.push(sol_cli(
            "sfc_ntos",
            "Run System File Checker (SFC)",
            "Verify core Windows kernel binaries are unmodified.",
            "sfc",
            "safe",
            true,
            "3–5 min",
        ));
    }

    Some(ErrorInsight {
        code: spec.filename.to_string(),
        name: format!("{} ({})", spec.filename, spec.vendor),
        category: spec.category.to_string(),
        classification: if spec.is_victim_binary {
            "info".to_string()
        } else {
            "error".to_string()
        },
        confidence: "High".to_string(),
        plain_explanation: spec.explanation.to_string(),
        likely_causes: spec.causes.iter().map(|s| (*s).to_string()).collect(),
        is_safe_to_ignore: false,
        solutions,
    })
}

fn parse_u64_hex_or_dec(raw: &str) -> Option<u64> {
    let s = raw.trim().trim_matches(|c: char| c == '(' || c == ')' || c == ',');
    let hex_body = s
        .strip_prefix("0x")
        .or_else(|| s.strip_prefix("0X"))
        .unwrap_or(s);
    // Remove backtick separators used by WinDbg (`fffff800`12345678`)
    let compact: String = hex_body.chars().filter(|&c| c != '`').collect();
    if compact.is_empty() {
        return None;
    }
    if s.starts_with("0x") || s.starts_with("0X") || compact.chars().any(|c| matches!(c, 'a'..='f' | 'A'..='F')) {
        u64::from_str_radix(&compact, 16).ok()
    } else {
        compact.parse::<u64>().ok().or_else(|| u64::from_str_radix(&compact, 16).ok())
    }
}

/// Direct helper for `bsod_analyzer.rs` to enrich minidump analysis with BugCheck + Param1 + Driver intelligence.
pub fn lookup_bugcheck_insight(
    code: &str,
    params: &[String],
    faulting_module: Option<&str>,
) -> Option<ErrorInsight> {
    let trimmed = code.trim();
    if trimmed.is_empty() || trimmed.eq_ignore_ascii_case("unknown") {
        return None;
    }

    let spec = if let Some(val) = parse_u64_hex_or_dec(trimmed) {
        let code32 = val as u32;
        BUGCHECK_DB.iter().find(|b| b.code == code32)
    } else {
        let upper = trimmed.to_ascii_uppercase().replace([' ', '-'], "_");
        BUGCHECK_DB
            .iter()
            .find(|b| b.name == upper || b.name.contains(&upper))
    }?;

    let mut explanation = spec.explanation.to_string();
    let mut likely_causes: Vec<String> = spec.causes.iter().map(|s| (*s).to_string()).collect();

    // Decode Param1 for WHEA_UNCORRECTABLE_ERROR (0x124) & DPC_WATCHDOG_VIOLATION (0x133)
    if let Some(p1) = params.first().and_then(|p| parse_u64_hex_or_dec(p)) {
        if spec.code == 0x00000124 {
            let p1_detail = match p1 {
                0x0 => Some("Parameter 1 = 0x0: Fatal CPU Machine Check Exception (MCE) — check CPU voltage/undervolt, temperatures, and BIOS microcode."),
                0x1 => Some("Parameter 1 = 0x1: Corrected hardware error threshold exceeded."),
                0x2 => Some("Parameter 1 = 0x2: Fatal Non-Maskable Interrupt (NMI) hardware error."),
                0x4 => Some("Parameter 1 = 0x4: Fatal PCI Express (PCIe) hardware fault — inspect GPU seating, PCIe riser cables, and PCIe ASPM."),
                0x5 => Some("Parameter 1 = 0x5: Generic ACPI/Platform hardware error source."),
                0x10 => Some("Parameter 1 = 0x10: Fatal NVMe controller error — your M.2 NVMe SSD experienced an unrecoverable hardware or firmware fault."),
                _ => None,
            };
            if let Some(detail) = p1_detail {
                explanation.push(' ');
                explanation.push_str(detail);
                likely_causes.insert(0, detail.to_string());
            }
        } else if spec.code == 0x00000133 {
            let p1_detail = match p1 {
                0x0 => Some("Parameter 1 = 0x0: A single kernel DPC routine exceeded its maximum execution time limit."),
                0x1 => Some("Parameter 1 = 0x1: Cumulative DPC execution at DISPATCH_LEVEL exceeded the system watchdog timeout."),
                _ => None,
            };
            if let Some(detail) = p1_detail {
                explanation.push(' ');
                explanation.push_str(detail);
            }
        }
    }

    // Enrich with faulting module context if available
    if let Some(mod_name) = faulting_module.map(str::trim).filter(|m| !m.is_empty()) {
        if let Some(drv_insight) = lookup_driver_insight(mod_name) {
            explanation.push_str(&format!(" Faulting module context ({}): {}", drv_insight.code, drv_insight.plain_explanation));
            likely_causes.insert(
                0,
                format!("Attributed kernel module: {} — {}", drv_insight.code, drv_insight.name),
            );
        } else {
            likely_causes.insert(
                0,
                format!("Third-party / kernel driver on crash stack: {}", mod_name),
            );
        }
    }

    let mut solutions = Vec::new();
    if spec.gpu_related {
        solutions.push(sol_nav(
            "bsod_gpu_hw",
            "Check GPU Thermals & Drivers",
            "Inspect GPU temperatures and installed display driver version.",
            "hardware-health",
            None,
            None,
            None,
        ));
    }
    if spec.storage_related {
        solutions.push(sol_nav(
            "bsod_disk_smart",
            "Inspect Disk S.M.A.R.T. & WHEA Health",
            "Verify SSD/HDD wear, read/write error counters, and WHEA hardware faults.",
            "hardware-health",
            None,
            None,
            None,
        ));
    }
    solutions.push(sol_cli(
        "bsod_sfc",
        "Run System File Checker (SFC)",
        "Scans and repairs corrupted Windows kernel and driver files.",
        "sfc",
        "safe",
        true,
        "3–5 min",
    ));
    solutions.push(sol_cli(
        "bsod_dism",
        "Run DISM RestoreHealth",
        "Repairs the underlying Windows component store image.",
        "dism",
        "safe",
        true,
        "5–10 min",
    ));
    if spec.mem_related {
        solutions.push(sol_cli(
            "bsod_memdiag",
            "Schedule Windows Memory Diagnostic",
            "Tests physical RAM sticks for bit-flips on next restart.",
            "mem_diag",
            "moderate",
            true,
            "Requires restart",
        ));
    }
    solutions.push(sol_nav(
        "bsod_drivers",
        "Review Problematic or Recent Drivers",
        "Inspect Device Manager drivers and recent updates.",
        "driver-manager",
        None,
        None,
        None,
    ));

    Some(ErrorInsight {
        code: format!("0x{:08X}", spec.code),
        name: spec.name.to_string(),
        category: format!("BSOD ({})", spec.category),
        classification: "critical".to_string(),
        confidence: "High".to_string(),
        plain_explanation: explanation,
        likely_causes,
        is_safe_to_ignore: false,
        solutions,
    })
}

fn lookup_status_insight(code32: u32) -> Option<ErrorInsight> {
    let spec = STATUS_DB.iter().find(|s| s.code == code32)?;
    let mut solutions = Vec::new();

    if spec.code == 0x80070422 {
        solutions.push(sol_nav(
            "status_services",
            "Open Services Manager",
            "Check if Windows Update (wuauserv) or BITS is disabled.",
            "services",
            None,
            None,
            None,
        ));
    }
    if spec.code == 0x8024402C {
        solutions.push(sol_cli(
            "status_flush_dns",
            "Flush DNS Cache",
            "Clears stale DNS records so Windows Update servers can resolve.",
            "flush_dns",
            "safe",
            false,
            "Instant",
        ));
        solutions.push(sol_cli(
            "status_reset_net",
            "Reset Winsock Catalog",
            "Repairs corrupted WinHTTP / Winsock transport providers.",
            "reset_network",
            "moderate",
            true,
            "< 15 sec",
        ));
    }
    if spec.win_update {
        solutions.push(sol_cli(
            "status_wucache",
            "Clear Windows Update Cache",
            "Purges corrupted SoftwareDistribution downloads and restarts update services.",
            "clear_wucache",
            "safe",
            true,
            "< 30 sec",
        ));
    }
    if spec.dism_sfc {
        solutions.push(sol_cli(
            "status_dism",
            "Run DISM RestoreHealth",
            "Repairs WinSxS component store corruption.",
            "dism",
            "safe",
            true,
            "5–10 min",
        ));
        solutions.push(sol_cli(
            "status_sfc",
            "Run System File Checker (SFC)",
            "Restores missing or modified Windows system DLLs.",
            "sfc",
            "safe",
            true,
            "3–5 min",
        ));
    }

    Some(ErrorInsight {
        code: format!("0x{:08X}", spec.code),
        name: spec.name.to_string(),
        category: spec.category.to_string(),
        classification: spec.classification.to_string(),
        confidence: "High".to_string(),
        plain_explanation: spec.explanation.to_string(),
        likely_causes: spec.causes.iter().map(|s| (*s).to_string()).collect(),
        is_safe_to_ignore: false,
        solutions,
    })
}

/// Core synchronous classifier backing `lookup_error_code`.
pub fn classify_error_query(query: &str) -> Option<ErrorInsight> {
    let raw = query.trim();
    if raw.is_empty() {
        return None;
    }
    let lower = raw.to_ascii_lowercase();

    // 1. Direct `.sys` / `ntoskrnl.exe` driver lookup
    if lower.ends_with(".sys") || lower.ends_with(".exe") {
        if let Some(drv) = lookup_driver_insight(&lower) {
            return Some(drv);
        }
    }
    if let Some(drv) = lookup_driver_insight(&lower) {
        return Some(drv);
    }

    // 2. Device Manager `Code <N>` / `CM_PROB` lookup
    if lower.starts_with("code ")
        || lower.starts_with("error code ")
        || lower.contains("cm_prob")
        || lower.contains("device manager")
    {
        if let Some(num) = lower
            .split(|c: char| !c.is_ascii_digit())
            .find(|s| !s.is_empty())
            .and_then(|s| s.parse::<u32>().ok())
        {
            if let Some(cm) = lookup_cm_prob(num) {
                return Some(cm);
            }
        }
    }

    // 3. Explicit Event ID / Provider + Event ID lookup (e.g. "Event 10016", "DistributedCOM 10016", "Kernel-Power 41", "AppHangB1")
    if lower.contains("apphang") {
        return lookup_event_insight(Some("hang"), 1002);
    }
    let is_event_phrased = lower.starts_with("event")
        || lower.contains("dcom")
        || lower.contains("distributedcom")
        || lower.contains("kernel-power")
        || lower.contains("eventlog")
        || lower.contains("eventtracing")
        || lower.contains("security-spp")
        || lower.contains("whea")
        || lower.contains("display")
        || lower.contains("ntfs")
        || lower.contains("disk ")
        || lower.contains("scm")
        || lower.contains("service control")
        || lower.contains("dns")
        || lower.contains("windowsupdate")
        || lower.contains("application error");

    if is_event_phrased && !lower.starts_with("0x") {
        // Extract the last integer token (handles "Kernel-Power 41", "Event ID 10016", etc.)
        if let Some(evt_id) = lower
            .split(|c: char| !c.is_ascii_digit())
            .rfind(|s| !s.is_empty())
            .and_then(|s| s.parse::<u32>().ok())
        {
            if let Some(evt) = lookup_event_insight(Some(&lower), evt_id) {
                return Some(evt);
            }
        }
    }

    // 4. Hex / HRESULT / NTSTATUS / BugCheck code or symbolic name
    if lower.starts_with("0x") || lower.chars().all(|c| c.is_ascii_hexdigit()) {
        // If bare digits without hex letters (e.g. "10016" or "4101"), check unambiguous 4-5 digit Event IDs first!
        if !lower.starts_with("0x") && lower.chars().all(|c| c.is_ascii_digit()) {
            if let Ok(dec_id) = lower.parse::<u32>() {
                if matches!(
                    dec_id,
                    10016 | 16384 | 1003 | 6008 | 4101 | 1000 | 1002 | 1014 | 7000 | 7001 | 7023 | 7031 | 7034
                ) {
                    if let Some(evt) = lookup_event_insight(None, dec_id) {
                        return Some(evt);
                    }
                }
            }
        }

        // Try hex parsing for HRESULT / NTSTATUS / BugCheck
        let hex_body = lower.strip_prefix("0x").unwrap_or(&lower);
        if let Ok(val) = u32::from_str_radix(hex_body, 16) {
            if let Some(st) = lookup_status_insight(val) {
                return Some(st);
            }
            if let Some(bc) = lookup_bugcheck_insight(&format!("0x{:08x}", val), &[], None) {
                return Some(bc);
            }
        }
    }

    // 5. Symbolic name match against STATUS_DB and BUGCHECK_DB
    let sym = raw.to_ascii_uppercase().replace([' ', '-'], "_");
    if let Some(st_spec) = STATUS_DB
        .iter()
        .find(|s| s.name == sym || s.name.contains(&sym))
    {
        return lookup_status_insight(st_spec.code);
    }
    if let Some(bc) = lookup_bugcheck_insight(&sym, &[], None) {
        return Some(bc);
    }

    None
}

#[tauri::command]
pub async fn lookup_error_code(query: String) -> Result<Option<ErrorInsight>, String> {
    Ok(classify_error_query(&query))
}

// ─── 6. Intelligent Issue Analysis Engine (`run_issue_analysis`) ───

#[derive(Debug, Deserialize)]
struct PsEventProbeItem {
    #[serde(alias = "Id", default)]
    id: u32,
    #[serde(alias = "Provider", default)]
    provider: Option<String>,
    #[serde(alias = "Time", default)]
    time: Option<String>,
    #[serde(alias = "Message", default)]
    message: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct PsDriversServicesProbe {
    #[serde(alias = "ProblemDevices", default)]
    problem_devices: Option<Vec<PsProblemDevice>>,
    #[serde(alias = "StoppedAutoServices", default)]
    stopped_auto_services: Option<Vec<PsStoppedService>>,
}

#[derive(Debug, Deserialize)]
struct PsProblemDevice {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "Code", default)]
    code: Option<u32>,
}

#[derive(Debug, Deserialize)]
struct PsStoppedService {
    #[serde(alias = "Name", default)]
    name: Option<String>,
    #[serde(alias = "DisplayName", default)]
    display_name: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
struct PsNetworkProbe {
    #[serde(alias = "UpCount", default)]
    up_count: Option<u32>,
    #[serde(alias = "ActiveAdapter", default)]
    active_adapter: Option<String>,
    #[serde(alias = "Gateway", default)]
    gateway: Option<String>,
    #[serde(alias = "DnsOk", default)]
    dns_ok: Option<bool>,
}

///Services guarded by `services::CRITICAL_SERVICES` where `start_service` refuses mutation.
const PROTECTED_SERVICE_NAMES: &[&str] = &[
    "wuauserv",
    "windefend",
    "rpcss",
    "rpceptmapper",
    "dcomlaunch",
    "lsm",
    "samss",
    "lsass",
    "csrss",
    "smss",
    "wininit",
    "services",
    "cryptsvc",
    "brokerinfrastructure",
    "systemeventsbroker",
    "power",
    "plugplay",
    "eventlog",
    "winmgmt",
    "profsvc",
    "bfe",
    "mpssvc",
    "dhcp",
    "dnscache",
    "nsi",
    "schedule",
    "trustedinstaller",
    "gpsvc",
];

fn is_protected_service(name: &str) -> bool {
    let lower = name.trim().to_ascii_lowercase();
    PROTECTED_SERVICE_NAMES.contains(&lower.as_str())
}

fn is_benign_event_noise(provider: &str, event_id: u32) -> bool {
    let p = provider.to_ascii_lowercase();
    (event_id == 10016 && (p.contains("dcom") || p.contains("distributedcom")))
        || (event_id == 2 && p.contains("eventtracing"))
        || (matches!(event_id, 16384 | 1003) && p.contains("spp"))
        || (event_id == 360 && p.contains("user device registration"))
}

/// Determine which probes should run for a given scope.
fn scope_enables_probe(scope: &str, probe_id: &str) -> bool {
    match scope {
        "crashed-bsod" => matches!(
            probe_id,
            "crash_dumps" | "event_intelligence" | "drivers_services" | "hardware_thermals"
        ),
        "slow-pc" => matches!(
            probe_id,
            "resources_power" | "event_intelligence" | "drivers_services" | "hardware_thermals"
        ),
        "network-issues" => matches!(
            probe_id,
            "network_dns" | "drivers_services" | "event_intelligence"
        ),
        "disk-full" => matches!(
            probe_id,
            "resources_power" | "hardware_thermals" | "event_intelligence"
        ),
        "app-crashes" => matches!(
            probe_id,
            "resources_power" | "crash_dumps" | "event_intelligence"
        ),
        "windows-update" => matches!(
            probe_id,
            "resources_power" | "event_intelligence" | "drivers_services"
        ),
        _ => true, // "full" and any unknown scope run all 6 probes
    }
}

/// Probe 1: Resource & Power Probe (`sysinfo` CPU/RAM/Processes/Disks + active Power Plan check via `winreg`).
fn run_resource_power_probe(
    sys_arc: &Arc<Mutex<System>>,
    issues: &mut Vec<DiagnosedIssue>,
) -> DiagnosticProbeSummary {
    let (cpu_pct, ram_pct, ram_used_gb, ram_total_gb, top_cpu, top_mem) = {
        let mut sys = sys_arc.lock().unwrap_or_else(|e| e.into_inner());
        sys.refresh_cpu_usage();
        std::thread::sleep(Duration::from_millis(150));
        sys.refresh_cpu_usage();
        sys.refresh_memory();
        sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);

        let cpu = sys.global_cpu_usage();
        let ram_used = sys.used_memory();
        let ram_total = sys.total_memory();
        let ram_p = if ram_total > 0 {
            (ram_used as f64 / ram_total as f64) * 100.0
        } else {
            0.0
        };

        let cpu_count = sys.cpus().len().max(1) as f32;
        let mut best_cpu: Option<(String, f32)> = None;
        let mut best_mem: Option<(String, u64)> = None;
        for proc in sys.processes().values() {
            let pid_u32 = proc.pid().as_u32();
            if pid_u32 == 0 {
                continue;
            }
            let name = proc.name().to_string_lossy().to_string();
            let norm_cpu = (proc.cpu_usage() / cpu_count).clamp(0.0, 100.0);
            if best_cpu.as_ref().map(|(_, c)| norm_cpu > *c).unwrap_or(true) {
                best_cpu = Some((name.clone(), norm_cpu));
            }
            let mem_mb = proc.memory() / (1024 * 1024);
            if best_mem.as_ref().map(|(_, m)| mem_mb > *m).unwrap_or(true) {
                best_mem = Some((name, mem_mb));
            }
        }

        (
            cpu,
            ram_p,
            ram_used as f64 / 1_073_741_824.0,
            ram_total as f64 / 1_073_741_824.0,
            best_cpu,
            best_mem,
        )
    };

    let mut worst_status = "pass";
    let mut low_disks = Vec::new();

    let disks = Disks::new_with_refreshed_list();
    let mut seen_mounts = HashSet::new();
    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_string();
        if !seen_mounts.insert(mount.clone()) {
            continue;
        }
        let total = disk.total_space();
        // Ignore tiny EFI / recovery / optical mounts (< 20 GB)
        if total < 20 * 1_073_741_824 {
            continue;
        }
        let avail = disk.available_space();
        let free_gb = avail as f64 / 1_073_741_824.0;
        let free_pct = (avail as f64 / total as f64) * 100.0;

        if free_pct < 10.0 || free_gb < 15.0 {
            let is_crit = free_pct < 5.0 || free_gb < 5.0;
            if is_crit {
                worst_status = "critical";
            } else if worst_status == "pass" {
                worst_status = "warning";
            }
            low_disks.push((mount.clone(), free_gb, free_pct, is_crit));
        }
    }

    for (mount, free_gb, free_pct, is_crit) in &low_disks {
        issues.push(DiagnosedIssue {
            id: format!("low_disk_{}", mount.trim_end_matches(['\\', ':']).to_ascii_lowercase()),
            severity: if *is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Storage Capacity".to_string(),
            title: format!(
                "Low Free Space on {} ({:.1} GB / {:.0}% Free)",
                mount.trim_end_matches('\\'),
                free_gb,
                free_pct
            ),
            plain_explanation: "When a drive drops below 10% or 15 GB free space, SSD wear-leveling slows down, Windows Updates fail to stage, and virtual memory paging or crash dumps may fail.".to_string(),
            evidence: vec![format!(
                "Drive {} has {:.1} GB ({:.1}%) free remaining.",
                mount.trim_end_matches('\\'),
                free_gb,
                free_pct
            )],
            matched_error_code: None,
            solutions: vec![
                sol_cli(
                    "cleanup_low_disk",
                    "Run Deterministic Disk Cleanup",
                    "Safely cleans %TEMP%, Windows Temp, Explorer thumbcache, and old WER crash archives.",
                    "disk_cleanup",
                    "safe",
                    false,
                    "< 30 sec",
                ),
                sol_nav(
                    "nav_disk_space",
                    "Open Disk Space Analyzer",
                    "Locate the largest folders and files consuming space.",
                    "disk-analyzer",
                    None,
                    None,
                    None,
                ),
            ],
        });
    }

    if ram_pct >= 90.0 {
        let is_crit = ram_pct >= 95.0;
        if is_crit {
            worst_status = "critical";
        } else if worst_status == "pass" {
            worst_status = "warning";
        }
        let mut evidence = vec![format!(
            "Physical RAM usage: {:.1} / {:.1} GB ({:.0}%)",
            ram_used_gb, ram_total_gb, ram_pct
        )];
        if let Some((ref name, mb)) = top_mem {
            evidence.push(format!("Top memory consumer: {} ({} MB)", name, mb));
        }
        issues.push(DiagnosedIssue {
            id: "high_ram_pressure".to_string(),
            severity: if is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Performance / Memory".to_string(),
            title: format!("High Memory Pressure ({:.0}% RAM Used)", ram_pct),
            plain_explanation: "System physical memory is nearly exhausted, forcing Windows to page heavily to disk and risking application hangs or out-of-memory crashes.".to_string(),
            evidence,
            matched_error_code: None,
            solutions: vec![sol_nav(
                "nav_proc_ram",
                "Inspect Memory Hogs in Process Manager",
                "Sort running processes by RAM usage and close unneeded apps.",
                "processes",
                None,
                None,
                None,
            )],
        });
    }

    if cpu_pct >= 90.0 {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        let mut evidence = vec![format!("Global CPU utilization: {:.0}%", cpu_pct)];
        if let Some((ref name, pct)) = top_cpu {
            evidence.push(format!("Top CPU consumer: {} ({:.1}%)", name, pct));
        }
        issues.push(DiagnosedIssue {
            id: "high_cpu_load".to_string(),
            severity: "warning".to_string(),
            confidence: "Medium".to_string(),
            category: "Performance / CPU".to_string(),
            title: format!("Sustained High CPU Load ({:.0}%)", cpu_pct),
            plain_explanation: "Your processor is heavily saturated, which can cause UI stutter, audio crackling, and thermal throttling.".to_string(),
            evidence,
            matched_error_code: None,
            solutions: vec![sol_nav(
                "nav_proc_cpu",
                "Inspect CPU Usage in Process Manager",
                "Identify runaway background processes.",
                "processes",
                None,
                None,
                None,
            )],
        });
    }

    // Sub-millisecond Power Saver check via `winreg`
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    let active_guid: String = hklm
        .open_subkey_with_flags(
            r"SYSTEM\CurrentControlSet\Control\Power\User\PowerSchemes",
            KEY_READ,
        )
        .and_then(|k| k.get_value("ActivePowerScheme"))
        .unwrap_or_default();

    if active_guid.eq_ignore_ascii_case("a1841308-3541-4fab-bc81-f71556f20b4a") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        issues.push(DiagnosedIssue {
            id: "power_saver_active".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Power & Performance".to_string(),
            title: "Power Saver Plan Is Throttling CPU Performance".to_string(),
            plain_explanation: "Windows is currently using the 'Power saver' scheme, which caps processor clock frequencies and increases UI and application latency.".to_string(),
            evidence: vec![
                "ActivePowerScheme GUID: a1841308-3541-4fab-bc81-f71556f20b4a (Power saver)".to_string(),
            ],
            matched_error_code: None,
            solutions: vec![
                sol_power_balanced(),
                sol_nav(
                    "nav_power_plans",
                    "Open Power Plans",
                    "Compare and switch active Windows power plans.",
                    "power-plans",
                    None,
                    None,
                    None,
                ),
            ],
        });
    }

    DiagnosticProbeSummary {
        probe_id: "resources_power".to_string(),
        label: "Resource & Power".to_string(),
        status: worst_status.to_string(),
        summary: format!(
            "CPU {:.0}%, RAM {:.0}% ({:.1}/{:.0} GB), {} low-space drive(s)",
            cpu_pct,
            ram_pct,
            ram_used_gb,
            ram_total_gb,
            low_disks.len()
        ),
    }
}

/// Read `CrashControl` registry settings natively via `winreg` in < 1 ms.
fn read_crash_control_fast() -> (u32, String) {
    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    if let Ok(cc) = hklm.open_subkey_with_flags(
        r"SYSTEM\CurrentControlSet\Control\CrashControl",
        KEY_READ,
    ) {
        let enabled: u32 = cc.get_value("CrashDumpEnabled").unwrap_or(7);
        let raw_dir: String = cc
            .get_value("MinidumpDir")
            .unwrap_or_else(|_| r"C:\Windows\Minidump".to_string());
        let sys_root = std::env::var("SystemRoot").unwrap_or_else(|_| r"C:\Windows".to_string());
        let expanded = raw_dir.replace("%SystemRoot%", &sys_root);
        (enabled, expanded)
    } else {
        (7, r"C:\Windows\Minidump".to_string())
    }
}

/// Probe 2: Crash & Minidump Forensics Probe (last 14 days `.dmp` scan + native MDMP parse + `winreg` `CrashControl`).
fn run_crash_dump_probe(
    scope: &str,
    issues: &mut Vec<DiagnosedIssue>,
) -> (DiagnosticProbeSummary, u32) {
    let (dump_enabled_val, minidump_dir) = read_crash_control_fast();
    let dir_path = Path::new(&minidump_dir);
    let cutoff = SystemTime::now()
        .checked_sub(Duration::from_secs(14 * 86400))
        .unwrap_or(SystemTime::UNIX_EPOCH);

    let mut recent_dumps: Vec<(SystemTime, String, std::path::PathBuf)> = Vec::new();
    if dir_path.exists() {
        if let Ok(entries) = std::fs::read_dir(dir_path) {
            for entry in entries.flatten() {
                let p = entry.path();
                let is_dmp = p
                    .extension()
                    .and_then(|e| e.to_str())
                    .map(|e| e.eq_ignore_ascii_case("dmp"))
                    .unwrap_or(false);
                if !is_dmp {
                    continue;
                }
                if let Ok(meta) = entry.metadata() {
                    let ts = meta
                        .modified()
                        .or_else(|_| meta.created())
                        .unwrap_or(SystemTime::UNIX_EPOCH);
                    if ts >= cutoff {
                        let fname = p
                            .file_name()
                            .map(|n| n.to_string_lossy().to_string())
                            .unwrap_or_default();
                        recent_dumps.push((ts, fname, p));
                    }
                }
            }
        }
    }

    recent_dumps.sort_by_key(|b| std::cmp::Reverse(b.0));

    let mut status = "pass";

    if !recent_dumps.is_empty() {
        status = "critical";
        let newest_path = &recent_dumps[0].2;
        let parsed = crate::commands::bsod_analyzer::parse_dump_file_fast(newest_path);

        let mut evidence: Vec<String> = recent_dumps
            .iter()
            .take(4)
            .map(|(ts, fname, _)| {
                let dt: chrono::DateTime<chrono::Local> = (*ts).into();
                format!("Minidump: {} ({})", fname, dt.format("%Y-%m-%d %H:%M:%S"))
            })
            .collect();

        let mut matched_code: Option<String> = None;
        let mut plain_exp = format!(
            "{} Blue Screen minidump file(s) were recorded in the last 14 days.",
            recent_dumps.len()
        );
        let mut solutions = vec![sol_nav(
            "nav_bsod_recent",
            "Analyze Minidump in BSOD Analyzer",
            "Inspect binary call stack modules, parameters, and root-cause explanation.",
            "bsod",
            None,
            None,
            None,
        )];

        if let Some(ref md) = parsed {
            if let Some(ref bc) = md.bug_check_code {
                matched_code = Some(bc.clone());
                evidence.insert(0, format!("Newest BugCheck code: {}", bc));
            }
            if let Some(ref fm) = md.faulting_module {
                evidence.insert(1.min(evidence.len()), format!("Attributed kernel driver: {}", fm));
            }
            if let Some(ref bc) = md.bug_check_code {
                if let Some(ins) =
                    lookup_bugcheck_insight(bc, &md.parameters, md.faulting_module.as_deref())
                {
                    plain_exp = format!("{} ({}) — {}", ins.name, ins.code, ins.plain_explanation);
                    for s in ins.solutions.into_iter().take(3) {
                        solutions.push(s);
                    }
                }
            }
        }

        issues.push(DiagnosedIssue {
            id: "recent_bsod_minidumps".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "BSOD / Kernel Crash".to_string(),
            title: format!("{} Recent BSOD Minidump(s) Detected", recent_dumps.len()),
            plain_explanation: plain_exp,
            evidence,
            matched_error_code: matched_code,
            solutions,
        });
    }

    if dump_enabled_val == 0 && (!recent_dumps.is_empty() || scope == "crashed-bsod" || scope == "full") {
        if status == "pass" {
            status = "warning";
        }
        issues.push(DiagnosedIssue {
            id: "crash_dumps_disabled".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Crash Diagnostics".to_string(),
            title: "Windows Crash Dump Recording Is Disabled".to_string(),
            plain_explanation: "CrashDumpEnabled is set to 0 in the registry. If a Blue Screen occurs, Windows will reboot without saving any forensic minidump file.".to_string(),
            evidence: vec![
                "HKLM\\SYSTEM\\CurrentControlSet\\Control\\CrashControl\\CrashDumpEnabled = 0".to_string(),
            ],
            matched_error_code: None,
            solutions: vec![sol_fix_dumps()],
        });
    }

    let summary = if !recent_dumps.is_empty() {
        format!("{} minidump(s) in last 14 days", recent_dumps.len())
    } else if dump_enabled_val == 0 {
        "No recent dumps, but CrashDumpEnabled = 0".to_string()
    } else {
        "No BSOD minidumps in last 14 days; dump config active".to_string()
    };

    (
        DiagnosticProbeSummary {
            probe_id: "crash_dumps".to_string(),
            label: "Crash & Minidump Forensics".to_string(),
            status: status.to_string(),
            summary,
        },
        dump_enabled_val,
    )
}

/// Probe 3: System & App Event Intelligence Probe (single fast PS query, noise filtering, deduplication).
fn run_event_intelligence_probe(
    dump_enabled_val: u32,
    issues: &mut Vec<DiagnosedIssue>,
) -> (DiagnosticProbeSummary, usize) {
    let script = r#"
$since = (Get-Date).AddDays(-7)
$evts = @(Get-WinEvent -FilterHashtable @{
    LogName   = @('System', 'Application')
    Level     = @(1, 2, 3)
    StartTime = $since
} -MaxEvents 150 -ErrorAction SilentlyContinue)

if ($evts.Count -eq 0) {
    '[]'
} else {
    $evts | ForEach-Object {
        $m = if ($_.Message) { ($_.Message -replace '\s+', ' ').Trim() } else { '' }
        if ($m.Length -gt 220) { $m = $m.Substring(0, 220) }
        [PSCustomObject]@{
            Id       = [uint32]$_.Id
            Provider = [string]$_.ProviderName
            Time     = $_.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
            Message  = $m
        }
    } | ConvertTo-Json -Depth 3 -Compress
}
"#;

    let raw = run_powershell_with_timeout(script, Duration::from_secs(15)).unwrap_or_default();
    let trimmed = raw.trim();
    let events: Vec<PsEventProbeItem> = if trimmed.starts_with('[') {
        serde_json::from_str(trimmed).unwrap_or_default()
    } else if trimmed.starts_with('{') {
        serde_json::from_str::<PsEventProbeItem>(trimmed)
            .map(|single| vec![single])
            .unwrap_or_default()
    } else {
        Vec::new()
    };

    let mut noise_filtered = 0usize;
    let mut buckets: HashMap<&'static str, Vec<&PsEventProbeItem>> = HashMap::new();

    for ev in &events {
        let prov = ev.provider.as_deref().unwrap_or("");
        if is_benign_event_noise(prov, ev.id) {
            noise_filtered += 1;
            continue;
        }
        let p_low = prov.to_ascii_lowercase();
        let bucket_key: Option<&'static str> = if (ev.id == 41 && p_low.contains("kernel-power"))
            || (ev.id == 6008 && p_low.contains("eventlog"))
        {
            Some("unexpected_power_reboot")
        } else if matches!(ev.id, 18 | 46) && p_low.contains("whea") {
            Some("whea_fatal")
        } else if matches!(ev.id, 17 | 19) && p_low.contains("whea") {
            Some("whea_corrected")
        } else if ev.id == 4101 && p_low.contains("display") {
            Some("gpu_tdr_4101")
        } else if (matches!(ev.id, 7 | 11 | 51 | 153)
            && (p_low.contains("disk") || p_low.contains("stornvme") || p_low.contains("storport")))
            || (matches!(ev.id, 55 | 98) && p_low.contains("ntfs"))
        {
            Some("disk_ntfs_io")
        } else if ev.id == 1000 && p_low.contains("application error") {
            Some("app_crash_1000")
        } else if ev.id == 1002 && p_low.contains("hang") {
            Some("app_hang_1002")
        } else if ev.id == 20 && p_low.contains("windowsupdate") {
            Some("windows_update_20")
        } else if ev.id == 1014 && p_low.contains("dns") {
            Some("dns_timeout_1014")
        } else {
            None
        };

        if let Some(key) = bucket_key {
            buckets.entry(key).or_default().push(ev);
        }
    }

    let mut worst_status = "pass";
    let mut actionable_groups = 0usize;

    let build_evidence = |items: &[&PsEventProbeItem]| -> Vec<String> {
        let mut ev_list = vec![format!("Occurrences in last 7 days (sampled): {}", items.len())];
        for item in items.iter().take(3) {
            let t = item.time.as_deref().unwrap_or("Unknown");
            let p = item.provider.as_deref().unwrap_or("Event");
            let m: String = item
                .message
                .as_deref()
                .unwrap_or("")
                .chars()
                .take(140)
                .collect();
            ev_list.push(format!("[{}] {} (ID {}): {}", t, p, item.id, m));
        }
        ev_list
    };

    if let Some(items) = buckets.get("unexpected_power_reboot") {
        worst_status = "critical";
        actionable_groups += 1;
        let mut ins = lookup_event_insight(Some("kernel-power"), 41);
        let mut sols = ins
            .as_mut()
            .map(|i| std::mem::take(&mut i.solutions))
            .unwrap_or_default();
        if dump_enabled_val != 0 {
            sols.retain(|s| !matches!(s.action, SolutionAction::FixDumpConfig));
        }
        issues.push(DiagnosedIssue {
            id: "evt_kernel_power_41".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "System Crash / Power".to_string(),
            title: format!("{} Unexpected Reboot / Power-Loss Event(s)", items.len()),
            plain_explanation: ins
                .map(|i| i.plain_explanation)
                .unwrap_or_else(|| "Windows rebooted without shutting down cleanly.".to_string()),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 41 (Kernel-Power)".to_string()),
            solutions: sols,
        });
    }

    if let Some(items) = buckets.get("whea_fatal") {
        worst_status = "critical";
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("whea"), 18);
        issues.push(DiagnosedIssue {
            id: "evt_whea_fatal".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "Hardware Fault (WHEA)".to_string(),
            title: format!("{} Fatal WHEA Hardware Error(s) Logged", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 18 (WHEA-Logger)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("whea_corrected") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let sample_id = items[0].id;
        let ins = lookup_event_insight(Some("whea"), sample_id);
        issues.push(DiagnosedIssue {
            id: "evt_whea_corrected".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Hardware Fault (WHEA)".to_string(),
            title: format!("{} Corrected WHEA Hardware Warning(s)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some(format!("Event {} (WHEA-Logger)", sample_id)),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("gpu_tdr_4101") {
        let is_crit = items.len() >= 3;
        if is_crit {
            worst_status = "critical";
        } else if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("display"), 4101);
        issues.push(DiagnosedIssue {
            id: "evt_display_4101".to_string(),
            severity: if is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Graphics / GPU".to_string(),
            title: format!("{} Display Driver Timeout (TDR Event 4101) Reset(s)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 4101 (Display)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("disk_ntfs_io") {
        let has_severe = items.iter().any(|e| matches!(e.id, 7 | 11 | 55));
        if has_severe {
            worst_status = "critical";
        } else if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let sample_id = items[0].id;
        let ins = lookup_event_insight(Some("disk"), if sample_id == 55 || sample_id == 98 { 7 } else { sample_id });
        issues.push(DiagnosedIssue {
            id: "evt_disk_ntfs_errors".to_string(),
            severity: if has_severe { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Storage / File System".to_string(),
            title: format!("{} Disk I/O or NTFS Error Event(s)", items.len()),
            plain_explanation: "Windows logged storage block, controller, I/O timeout, or NTFS corruption events in the System log.".to_string(),
            evidence: build_evidence(items),
            matched_error_code: Some(format!("Event {}", sample_id)),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("app_crash_1000") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("application error"), 1000);
        issues.push(DiagnosedIssue {
            id: "evt_app_crash_1000".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Application Stability".to_string(),
            title: format!("{} Application Crash(es) Logged (Event 1000)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 1000 (Application Error)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("app_hang_1002") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("hang"), 1002);
        issues.push(DiagnosedIssue {
            id: "evt_app_hang_1002".to_string(),
            severity: "warning".to_string(),
            confidence: "Medium".to_string(),
            category: "Application Stability".to_string(),
            title: format!("{} Application Hang(s) Logged (Event 1002)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 1002 (Application Hang)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("windows_update_20") {
        if worst_status == "pass" {
            worst_status = "warning";
        }
        actionable_groups += 1;
        let ins = lookup_event_insight(Some("windowsupdate"), 20);
        issues.push(DiagnosedIssue {
            id: "evt_windows_update_20".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Windows Update".to_string(),
            title: format!("{} Windows Update Failure(s) (Event 20)", items.len()),
            plain_explanation: ins
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_default(),
            evidence: build_evidence(items),
            matched_error_code: Some("Event 20 (WindowsUpdateClient)".to_string()),
            solutions: ins.map(|i| i.solutions).unwrap_or_default(),
        });
    }

    if let Some(items) = buckets.get("dns_timeout_1014") {
        if items.len() >= 2 {
            if worst_status == "pass" {
                worst_status = "warning";
            }
            actionable_groups += 1;
            let ins = lookup_event_insight(Some("dns"), 1014);
            issues.push(DiagnosedIssue {
                id: "evt_dns_1014".to_string(),
                severity: "warning".to_string(),
                confidence: "Medium".to_string(),
                category: "Network / DNS".to_string(),
                title: format!("{} DNS Resolution Timeout(s) (Event 1014)", items.len()),
                plain_explanation: ins
                    .as_ref()
                    .map(|i| i.plain_explanation.clone())
                    .unwrap_or_default(),
                evidence: build_evidence(items),
                matched_error_code: Some("Event 1014 (DNS Client)".to_string()),
                solutions: ins.map(|i| i.solutions).unwrap_or_default(),
            });
        }
    }

    (
        DiagnosticProbeSummary {
            probe_id: "event_intelligence".to_string(),
            label: "Event Log Intelligence".to_string(),
            status: worst_status.to_string(),
            summary: format!(
                "Scanned {} recent events ({} actionable pattern(s), {} benign OS noise filtered)",
                events.len(),
                actionable_groups,
                noise_filtered
            ),
        },
        noise_filtered,
    )
}

/// Probe 4: Drivers & Services Probe (problem PnP devices != 0 & stopped non-trigger Automatic services).
fn run_drivers_services_probe(issues: &mut Vec<DiagnosedIssue>) -> DiagnosticProbeSummary {
    let script = r#"
$res = @{}
try {
    $res['ProblemDevices'] = @(Get-CimInstance Win32_PnPEntity -ErrorAction Stop |
        Where-Object { $null -ne $_.ConfigManagerErrorCode -and $_.ConfigManagerErrorCode -ne 0 -and $_.ConfigManagerErrorCode -ne 45 } |
        Select-Object -First 15 @{N='Name';E={$_.Name}}, @{N='Code';E={[uint32]$_.ConfigManagerErrorCode}})
} catch {
    $res['ProblemDevices'] = @()
}

try {
    $idleOk = @('sppsvc','RemoteRegistry','TrustedInstaller','WbioSrvc','MapsBroker','DoSvc','ShellHWDetection','CDPSvc','StateRepository','gupdate','edgeupdate','brave','GoogleUpdaterInternalService','GoogleUpdaterService','wuauserv','BITS')
    $stopped = @()
    $autoSvcs = Get-CimInstance Win32_Service -Filter "StartMode='Auto' AND State='Stopped'" -ErrorAction Stop
    foreach ($s in $autoSvcs) {
        $n = [string]$s.Name
        if ($idleOk -contains $n) { continue }
        # Skip Trigger-Start services and Delayed-Auto services that exited cleanly (ExitCode 0)
        $svcReg = "HKLM:\SYSTEM\CurrentControlSet\Services\$n"
        if (Test-Path "$svcReg\TriggerInfo") { continue }
        $delayed = (Get-ItemProperty -LiteralPath $svcReg -Name 'DelayedAutoStart' -ErrorAction SilentlyContinue).DelayedAutoStart
        if ($delayed -eq 1 -and $s.ExitCode -eq 0) { continue }
        if ($s.ExitCode -eq 0 -and $n -match 'Update|Telemetry|Sync|OneSync|cbdhsvc|CDPUserSvc|PimIndex|Unistore|UserData') { continue }
        $stopped += [PSCustomObject]@{
            Name        = $n
            DisplayName = [string]$s.DisplayName
        }
        if ($stopped.Count -ge 10) { break }
    }
    $res['StoppedAutoServices'] = $stopped
} catch {
    $res['StoppedAutoServices'] = @()
}

$res | ConvertTo-Json -Depth 4 -Compress
"#;

    let raw = run_powershell_with_timeout(script, Duration::from_secs(15)).unwrap_or_default();
    let parsed: PsDriversServicesProbe = serde_json::from_str(raw.trim()).unwrap_or_default();

    let problem_devs = parsed.problem_devices.unwrap_or_default();
    let stopped_svcs = parsed.stopped_auto_services.unwrap_or_default();

    let mut status = "pass";

    // Filter out user-disabled (Code 22) into info/skip vs real errors
    let active_fault_devs: Vec<&PsProblemDevice> = problem_devs
        .iter()
        .filter(|d| d.code.unwrap_or(0) != 22)
        .collect();

    if !active_fault_devs.is_empty() {
        status = "warning";
        let first_code = active_fault_devs[0].code.unwrap_or(0);
        let cm_insight = lookup_cm_prob(first_code);
        let evidence: Vec<String> = active_fault_devs
            .iter()
            .take(6)
            .map(|d| {
                format!(
                    "{} — Code {}",
                    d.name.as_deref().unwrap_or("Unknown Device"),
                    d.code.unwrap_or(0)
                )
            })
            .collect();

        issues.push(DiagnosedIssue {
            id: "pnp_problem_devices".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Drivers & Hardware".to_string(),
            title: format!("{} Hardware Device(s) Reporting Driver Errors", active_fault_devs.len()),
            plain_explanation: cm_insight
                .as_ref()
                .map(|i| i.plain_explanation.clone())
                .unwrap_or_else(|| {
                    "One or more Plug-and-Play devices reported a non-zero ConfigManagerErrorCode in Device Manager.".to_string()
                }),
            evidence,
            matched_error_code: Some(format!("Code {}", first_code)),
            solutions: vec![sol_nav(
                "nav_drv_problems",
                "Inspect Problem Devices in Driver Manager",
                "Review device error codes, driver versions, and signing status.",
                "driver-manager",
                None,
                None,
                None,
            )],
        });
    }

    if !stopped_svcs.is_empty() {
        if status == "pass" {
            status = "warning";
        }
        let mut evidence = Vec::new();
        let mut solutions = Vec::new();

        for svc in stopped_svcs.iter().take(5) {
            let name = svc.name.as_deref().unwrap_or("").trim();
            let disp = svc.display_name.as_deref().unwrap_or(name).trim();
            if name.is_empty() {
                continue;
            }
            evidence.push(format!("{} ({}) — Automatic, currently Stopped", disp, name));
            if !is_protected_service(name) && solutions.len() < 3 {
                solutions.push(sol_start_service(name, disp));
            }
        }
        solutions.push(sol_nav(
            "nav_svcs_stopped",
            "Open Services Manager",
            "Inspect service status and startup types.",
            "services",
            None,
            None,
            None,
        ));

        issues.push(DiagnosedIssue {
            id: "stopped_auto_services".to_string(),
            severity: "warning".to_string(),
            confidence: "Medium".to_string(),
            category: "Windows Services".to_string(),
            title: format!("{} Non-Trigger Automatic Service(s) Stopped", stopped_svcs.len()),
            plain_explanation: "One or more services configured to run automatically (without trigger-start conditions) are currently stopped.".to_string(),
            evidence,
            matched_error_code: None,
            solutions,
        });
    }

    DiagnosticProbeSummary {
        probe_id: "drivers_services".to_string(),
        label: "Drivers & Critical Services".to_string(),
        status: status.to_string(),
        summary: format!(
            "{} problem device(s), {} stopped automatic service(s)",
            active_fault_devs.len(),
            stopped_svcs.len()
        ),
    }
}

/// Probe 5: Hardware, Thermal & Battery Probe (`HardwareHealth` S.M.A.R.T., temps >= 85°C, WHEA > 0, battery wear >= 30%).
fn run_hardware_thermal_probe(issues: &mut Vec<DiagnosedIssue>) -> DiagnosticProbeSummary {
    let hw = crate::commands::hardware_health::collect_hardware_health_sync();
    let mut status = "pass";

    // 1. S.M.A.R.T. Disk Health & Wear
    for disk in &hw.disk_health {
        let h_low = disk.health_status.trim().to_ascii_lowercase();
        let is_unhealthy = !h_low.is_empty() && h_low != "healthy" && h_low != "unknown";
        let high_wear = disk.wear_percentage.map(|w| w > 80.0).unwrap_or(false);

        if is_unhealthy || high_wear {
            let is_crit = is_unhealthy;
            if is_crit {
                status = "critical";
            } else if status == "pass" {
                status = "warning";
            }
            let mut evidence = vec![format!(
                "{} ({}) — HealthStatus: {}, OperationalStatus: {}",
                disk.name, disk.media_type, disk.health_status, disk.operational_status
            )];
            if let Some(wear) = disk.wear_percentage {
                evidence.push(format!("S.M.A.R.T. Wear Indicator: {:.0}%", wear));
            }
            if let Some(re) = disk.read_errors.filter(|&e| e > 0) {
                evidence.push(format!("Total uncorrectable read errors: {}", re));
            }

            issues.push(DiagnosedIssue {
                id: format!("smart_disk_{}", disk.name.replace(' ', "_").to_ascii_lowercase()),
                severity: if is_crit { "critical" } else { "warning" }.to_string(),
                confidence: "High".to_string(),
                category: "Hardware / S.M.A.R.T.".to_string(),
                title: format!("Storage Drive Health Warning: {}", disk.name),
                plain_explanation: "Physical storage reliability telemetry reports degraded drive health or high NAND flash wear (>80%). Back up important files immediately.".to_string(),
                evidence,
                matched_error_code: None,
                solutions: vec![sol_nav(
                    "nav_hw_smart",
                    "Inspect Drive S.M.A.R.T. Telemetry",
                    "View full physical disk health metrics.",
                    "hardware-health",
                    None,
                    None,
                    None,
                )],
            });
        }
    }

    // 2. CPU / GPU Thermal Check (>= 85°C)
    let max_cpu_temp = hw
        .cpu_temps
        .iter()
        .map(|c| c.temperature_c)
        .fold(0.0_f64, f64::max);
    let gpu_temp = hw.gpu_info.as_ref().and_then(|g| g.temperature_c).unwrap_or(0.0);

    if max_cpu_temp >= 85.0 || gpu_temp >= 85.0 {
        let is_crit = max_cpu_temp >= 95.0 || gpu_temp >= 92.0;
        if is_crit {
            status = "critical";
        } else if status == "pass" {
            status = "warning";
        }
        let mut evidence = Vec::new();
        if max_cpu_temp >= 85.0 {
            evidence.push(format!("Peak CPU thermal sensor: {:.1} °C", max_cpu_temp));
        }
        if gpu_temp >= 85.0 {
            evidence.push(format!("GPU temperature: {:.1} °C", gpu_temp));
        }

        issues.push(DiagnosedIssue {
            id: "thermal_throttling_risk".to_string(),
            severity: if is_crit { "critical" } else { "warning" }.to_string(),
            confidence: "High".to_string(),
            category: "Thermals & Cooling".to_string(),
            title: "High Component Temperature Detected (>= 85 °C)".to_string(),
            plain_explanation: "CPU or GPU temperatures are in the thermal throttling zone, which reduces sustained clock speeds and can cause sudden shutdowns or TDR resets.".to_string(),
            evidence,
            matched_error_code: None,
            solutions: vec![sol_nav(
                "nav_hw_temps",
                "Monitor Live Temperatures",
                "Inspect CPU, GPU, and drive thermal zones.",
                "hardware-health",
                None,
                None,
                None,
            )],
        });
    }

    // 3. WHEA Errors Summary (only add if Event Probe didn't already create `evt_whea_*`)
    if let Some(ref whea) = hw.whea_errors {
        if whea.total_count > 0 && !issues.iter().any(|i| i.id.starts_with("evt_whea_")) {
            let is_crit = whea.fatal_count > 0;
            if is_crit {
                status = "critical";
            } else if status == "pass" {
                status = "warning";
            }
            issues.push(DiagnosedIssue {
                id: "hw_whea_errors".to_string(),
                severity: if is_crit { "critical" } else { "warning" }.to_string(),
                confidence: "High".to_string(),
                category: "Hardware Fault (WHEA)".to_string(),
                title: format!(
                    "{} WHEA Hardware Error(s) in Last 30 Days ({} Fatal)",
                    whea.total_count, whea.fatal_count
                ),
                plain_explanation: "Windows Hardware Error Architecture logged low-level processor, memory, or PCIe bus errors.".to_string(),
                evidence: whea
                    .recent_entries
                    .iter()
                    .take(3)
                    .map(|e| format!("[{}] Event {} ({}): {}", e.timestamp, e.event_id, e.component, e.message))
                    .collect(),
                matched_error_code: Some("0x00000124".to_string()),
                solutions: vec![sol_nav(
                    "nav_hw_whea_probe",
                    "View WHEA Error Details",
                    "Open Hardware Health to review recent WHEA events.",
                    "hardware-health",
                    None,
                    None,
                    None,
                )],
            });
        }
    }

    // 4. Battery Wear (>= 30%)
    if let Some(ref bat) = hw.battery {
        if bat.present {
            if let Some(wear) = bat.wear_percent {
                if wear >= 30.0 {
                    if status == "pass" {
                        status = "warning";
                    }
                    let mut evidence = vec![format!("Battery capacity wear: {:.1}%", wear)];
                    if let (Some(d), Some(f)) = (bat.design_capacity_mwh, bat.full_charge_capacity_mwh) {
                        evidence.push(format!(
                            "Full charge capacity: {} mWh vs {} mWh design capacity",
                            f, d
                        ));
                    }
                    issues.push(DiagnosedIssue {
                        id: "battery_degraded_wear".to_string(),
                        severity: "warning".to_string(),
                        confidence: "High".to_string(),
                        category: "Battery Health".to_string(),
                        title: format!("Laptop Battery Degraded ({:.0}% Wear)", wear),
                        plain_explanation: "Your battery holds significantly less energy than its factory design capacity, reducing unplugged runtime and risking sudden shutdowns under peak load.".to_string(),
                        evidence,
                        matched_error_code: None,
                        solutions: vec![
                            sol_cli(
                                "gen_bat_report",
                                "Generate Windows Battery Report",
                                "Creates a detailed HTML battery capacity history report.",
                                "battery_report",
                                "safe",
                                false,
                                "< 10 sec",
                            ),
                            sol_nav(
                                "nav_hw_bat",
                                "Inspect Battery Telemetry",
                                "View charge rate, cycle count, and capacity in Hardware Health.",
                                "hardware-health",
                                None,
                                None,
                                None,
                            ),
                        ],
                    });
                }
            }
        }
    }

    let whea_cnt = hw.whea_errors.as_ref().map(|w| w.total_count).unwrap_or(0);
    DiagnosticProbeSummary {
        probe_id: "hardware_thermals".to_string(),
        label: "Hardware, S.M.A.R.T. & Thermals".to_string(),
        status: status.to_string(),
        summary: format!(
            "{} disk(s) checked, WHEA 30d: {}",
            hw.disk_health.len(),
            whea_cnt
        ),
    }
}

/// Probe 6: Network & DNS Connectivity Probe.
fn run_network_dns_probe(issues: &mut Vec<DiagnosedIssue>) -> DiagnosticProbeSummary {
    let script = r#"
$up = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object { $_.Status -eq 'Up' -and $_.InterfaceDescription -notmatch 'Loopback' })
$gw = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Select-Object -First 1
$dnsOk = $false
if ($up.Count -gt 0) {
    try {
        $null = [System.Net.Dns]::GetHostAddresses('dns.msftncsi.com')
        $dnsOk = $true
    } catch {
        $dnsOk = $false
    }
}
[PSCustomObject]@{
    UpCount       = $up.Count
    ActiveAdapter = if ($up.Count -gt 0) { [string]$up[0].Name } else { '' }
    Gateway       = if ($gw) { [string]$gw.NextHop } else { '' }
    DnsOk         = $dnsOk
} | ConvertTo-Json -Compress
"#;

    let raw = run_powershell_with_timeout(script, Duration::from_secs(10)).unwrap_or_default();
    let net: PsNetworkProbe = serde_json::from_str(raw.trim()).unwrap_or_default();

    let up_count = net.up_count.unwrap_or(0);
    let gw = net.gateway.unwrap_or_default();
    let dns_ok = net.dns_ok.unwrap_or(false);
    let adapter = net.active_adapter.unwrap_or_default();

    if up_count == 0 {
        issues.push(DiagnosedIssue {
            id: "net_no_active_adapter".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "Network Connectivity".to_string(),
            title: "No Active Network Adapter Connected".to_string(),
            plain_explanation: "No physical or virtual network adapter is currently in the 'Up' link state.".to_string(),
            evidence: vec!["Get-NetAdapter reported 0 adapters with Status = 'Up'.".to_string()],
            matched_error_code: None,
            solutions: vec![
                sol_cli(
                    "net_restart_adapters",
                    "Restart Network Adapters",
                    "Cycles all network interfaces via Restart-NetAdapter.",
                    "restart_adapters",
                    "safe",
                    true,
                    "< 15 sec",
                ),
                sol_nav(
                    "nav_net_down",
                    "Open Network Diagnostics",
                    "Inspect disabled or disconnected adapters.",
                    "network-diagnostics",
                    None,
                    None,
                    None,
                ),
            ],
        });
        return DiagnosticProbeSummary {
            probe_id: "network_dns".to_string(),
            label: "Network & DNS Connectivity".to_string(),
            status: "critical".to_string(),
            summary: "0 active network adapters".to_string(),
        };
    }

    if gw.trim().is_empty() {
        issues.push(DiagnosedIssue {
            id: "net_missing_gateway".to_string(),
            severity: "critical".to_string(),
            confidence: "High".to_string(),
            category: "Network Connectivity".to_string(),
            title: "Missing Default IPv4 Gateway".to_string(),
            plain_explanation: "Your network adapter is connected, but no default gateway route (0.0.0.0/0) is configured — usually caused by DHCP failure (169.254.x.x APIPA).".to_string(),
            evidence: vec![format!("Adapter '{}' is Up, but no 0.0.0.0/0 route exists.", adapter)],
            matched_error_code: None,
            solutions: vec![
                sol_cli(
                    "net_release_renew",
                    "Release & Renew DHCP Lease",
                    "Requests a fresh IPv4 address and gateway from your router.",
                    "release_renew",
                    "safe",
                    false,
                    "< 15 sec",
                ),
                sol_cli(
                    "net_reset_ip",
                    "Reset TCP/IP Stack",
                    "Resets Windows IPv4/IPv6 routing tables.",
                    "reset_ip",
                    "moderate",
                    true,
                    "< 15 sec",
                ),
            ],
        });
        return DiagnosticProbeSummary {
            probe_id: "network_dns".to_string(),
            label: "Network & DNS Connectivity".to_string(),
            status: "critical".to_string(),
            summary: format!("Adapter '{}' Up, missing default gateway", adapter),
        };
    }

    if !dns_ok {
        issues.push(DiagnosedIssue {
            id: "net_dns_resolution_failed".to_string(),
            severity: "warning".to_string(),
            confidence: "High".to_string(),
            category: "Network / DNS".to_string(),
            title: "DNS Name Resolution Failed".to_string(),
            plain_explanation: "Your network link and default gateway are present, but resolving internet hostnames failed.".to_string(),
            evidence: vec![format!(
                "Adapter '{}' (Gateway {}) failed to resolve dns.msftncsi.com.",
                adapter, gw
            )],
            matched_error_code: Some("0x8024402C".to_string()),
            solutions: vec![
                sol_cli(
                    "net_flush_dns",
                    "Flush DNS Resolver Cache",
                    "Clears cached negative DNS responses.",
                    "flush_dns",
                    "safe",
                    false,
                    "Instant",
                ),
                sol_nav(
                    "nav_net_dns",
                    "Open Network Diagnostics",
                    "Test ping and inspect configured DNS servers.",
                    "network-diagnostics",
                    None,
                    None,
                    None,
                ),
            ],
        });
        return DiagnosticProbeSummary {
            probe_id: "network_dns".to_string(),
            label: "Network & DNS Connectivity".to_string(),
            status: "warning".to_string(),
            summary: format!("Adapter '{}' Up (GW {}), DNS failed", adapter, gw),
        };
    }

    DiagnosticProbeSummary {
        probe_id: "network_dns".to_string(),
        label: "Network & DNS Connectivity".to_string(),
        status: "pass".to_string(),
        summary: format!("Adapter '{}' Up, gateway {}, DNS healthy", adapter, gw),
    }
}

fn severity_rank(s: &str) -> u8 {
    match s {
        "critical" => 0,
        "warning" => 1,
        _ => 2,
    }
}

fn confidence_rank(c: &str) -> u8 {
    match c {
        "High" => 0,
        "Medium" => 1,
        _ => 2,
    }
}

/// Pure, deterministic report finalizer sorting issues and computing `health_verdict` + `headline`.
pub fn finalize_issue_report(
    scope: &str,
    probes: Vec<DiagnosticProbeSummary>,
    mut issues: Vec<DiagnosedIssue>,
    benign_noise_filtered: usize,
) -> IssueAnalysisReport {
    issues.sort_by(|a, b| {
        severity_rank(&a.severity)
            .cmp(&severity_rank(&b.severity))
            .then_with(|| confidence_rank(&a.confidence).cmp(&confidence_rank(&b.confidence)))
    });

    let crit_count = issues.iter().filter(|i| i.severity == "critical").count();
    let warn_count = issues.iter().filter(|i| i.severity == "warning").count();

    let (health_verdict, headline) = if crit_count > 0 {
        let msg = if warn_count > 0 {
            format!(
                "Detected {} critical issue{} and {} warning{} requiring attention.",
                crit_count,
                if crit_count == 1 { "" } else { "s" },
                warn_count,
                if warn_count == 1 { "" } else { "s" }
            )
        } else {
            format!(
                "Detected {} critical issue{} requiring immediate attention.",
                crit_count,
                if crit_count == 1 { "" } else { "s" }
            )
        };
        ("critical_issues".to_string(), msg)
    } else if warn_count > 0 {
        (
            "attention_needed".to_string(),
            format!(
                "No critical failures found, but {} warning{} should be reviewed.",
                warn_count,
                if warn_count == 1 { "" } else { "s" }
            ),
        )
    } else {
        let suffix = if benign_noise_filtered > 0 {
            format!(
                " ({} harmless Windows noise event{} automatically filtered out.)",
                benign_noise_filtered,
                if benign_noise_filtered == 1 { "" } else { "s" }
            )
        } else {
            String::new()
        };
        (
            "healthy".to_string(),
            format!(
                "All diagnostic probes passed — no actionable issues found.{}",
                suffix
            ),
        )
    };

    IssueAnalysisReport {
        scope: scope.to_string(),
        scanned_at: chrono::Local::now().format("%Y-%m-%d %H:%M:%S").to_string(),
        health_verdict,
        headline,
        probes,
        issues,
        benign_noise_filtered,
    }
}

#[tauri::command]
pub async fn run_issue_analysis(
    scope: String,
    system: State<'_, Arc<Mutex<System>>>,
) -> Result<IssueAnalysisReport, String> {
    let sys_arc = Arc::clone(&system);
    let normalized_scope = if scope.trim().is_empty() {
        "full".to_string()
    } else {
        scope.trim().to_ascii_lowercase()
    };

    tokio::task::spawn_blocking(move || {
        let mut probes = Vec::with_capacity(6);
        let mut issues = Vec::new();
        let mut benign_noise_filtered = 0usize;

        // 1. Resource & Power Probe
        if scope_enables_probe(&normalized_scope, "resources_power") {
            probes.push(run_resource_power_probe(&sys_arc, &mut issues));
        } else {
            probes.push(DiagnosticProbeSummary {
                probe_id: "resources_power".to_string(),
                label: "Resource & Power".to_string(),
                status: "skipped".to_string(),
                summary: "Skipped for selected diagnostic scope".to_string(),
            });
        }

        // 2. Crash & Minidump Probe
        let dump_enabled_val = if scope_enables_probe(&normalized_scope, "crash_dumps") {
            let (summary, enabled) = run_crash_dump_probe(&normalized_scope, &mut issues);
            probes.push(summary);
            enabled
        } else {
            probes.push(DiagnosticProbeSummary {
                probe_id: "crash_dumps".to_string(),
                label: "Crash & Minidump Forensics".to_string(),
                status: "skipped".to_string(),
                summary: "Skipped for selected diagnostic scope".to_string(),
            });
            read_crash_control_fast().0
        };

        // 3. System & App Event Intelligence Probe
        if scope_enables_probe(&normalized_scope, "event_intelligence") {
            let (summary, filtered) =
                run_event_intelligence_probe(dump_enabled_val, &mut issues);
            probes.push(summary);
            benign_noise_filtered += filtered;
        } else {
            probes.push(DiagnosticProbeSummary {
                probe_id: "event_intelligence".to_string(),
                label: "Event Log Intelligence".to_string(),
                status: "skipped".to_string(),
                summary: "Skipped for selected diagnostic scope".to_string(),
            });
        }

        // 4. Drivers & Services Probe
        if scope_enables_probe(&normalized_scope, "drivers_services") {
            probes.push(run_drivers_services_probe(&mut issues));
        } else {
            probes.push(DiagnosticProbeSummary {
                probe_id: "drivers_services".to_string(),
                label: "Drivers & Critical Services".to_string(),
                status: "skipped".to_string(),
                summary: "Skipped for selected diagnostic scope".to_string(),
            });
        }

        // 5. Hardware, Thermal & Battery Probe
        if scope_enables_probe(&normalized_scope, "hardware_thermals") {
            probes.push(run_hardware_thermal_probe(&mut issues));
        } else {
            probes.push(DiagnosticProbeSummary {
                probe_id: "hardware_thermals".to_string(),
                label: "Hardware, S.M.A.R.T. & Thermals".to_string(),
                status: "skipped".to_string(),
                summary: "Skipped for selected diagnostic scope".to_string(),
            });
        }

        // 6. Network & DNS Probe
        if scope_enables_probe(&normalized_scope, "network_dns") {
            probes.push(run_network_dns_probe(&mut issues));
        } else {
            probes.push(DiagnosticProbeSummary {
                probe_id: "network_dns".to_string(),
                label: "Network & DNS Connectivity".to_string(),
                status: "skipped".to_string(),
                summary: "Skipped for selected diagnostic scope".to_string(),
            });
        }

        Ok(finalize_issue_report(
            &normalized_scope,
            probes,
            issues,
            benign_noise_filtered,
        ))
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bugcheck_lookup_and_whea_param1_decoding() {
        assert!(BUGCHECK_DB.len() >= 30, "Must support 30+ BugCheck codes");

        let tdr = lookup_bugcheck_insight("0x116", &[], Some("nvlddmkm.sys"))
            .expect("0x116 must resolve");
        assert_eq!(tdr.name, "VIDEO_TDR_FAILURE");
        assert_eq!(tdr.classification, "critical");
        assert!(tdr.plain_explanation.contains("nvlddmkm.sys"));

        let whea_nvme =
            lookup_bugcheck_insight("0x00000124", &["0x0000000000000010".to_string()], None)
                .expect("0x124 must resolve");
        assert_eq!(whea_nvme.name, "WHEA_UNCORRECTABLE_ERROR");
        assert!(whea_nvme.plain_explanation.contains("NVMe"));
    }

    #[test]
    fn test_hresult_and_ntstatus_lookup() {
        let wu = classify_error_query("0x800f081f").expect("CBS_E_SOURCE_MISSING");
        assert_eq!(wu.name, "CBS_E_SOURCE_MISSING");
        assert!(!wu.is_safe_to_ignore);

        let av = classify_error_query("0xc0000005").expect("STATUS_ACCESS_VIOLATION");
        assert_eq!(av.name, "STATUS_ACCESS_VIOLATION");
    }

    #[test]
    fn test_event_10016_benign_noise_classification() {
        let dcom = classify_error_query("Event 10016").expect("Event 10016 must resolve");
        assert_eq!(dcom.classification, "benign_noise");
        assert!(dcom.is_safe_to_ignore);

        let dcom_bare = classify_error_query("10016").expect("Bare 10016 must resolve");
        assert_eq!(dcom_bare.classification, "benign_noise");
        assert!(dcom_bare.is_safe_to_ignore);

        let etw = classify_error_query("Event 2").expect("Event 2 must resolve");
        assert_eq!(etw.classification, "benign_noise");
        assert!(etw.is_safe_to_ignore);

        let kp = classify_error_query("Kernel-Power 41").expect("Kernel-Power 41 must resolve");
        assert_eq!(kp.classification, "critical");
        assert!(!kp.is_safe_to_ignore);

        assert!(is_benign_event_noise("Microsoft-Windows-DistributedCOM", 10016));
        assert!(is_benign_event_noise("Microsoft-Windows-Kernel-EventTracing", 2));
        assert!(is_benign_event_noise("Microsoft-Windows-Security-SPP", 16384));
    }

    #[test]
    fn test_device_manager_code_43_and_sys_driver_lookup() {
        let c43 = classify_error_query("Code 43").expect("Code 43 must resolve");
        assert_eq!(c43.code, "Code 43");
        assert_eq!(c43.name, "CM_PROB_FAILED_POST_START");

        let ntos = classify_error_query("ntoskrnl.exe").expect("ntoskrnl.exe must resolve");
        assert!(ntos.plain_explanation.contains("almost NEVER"));

        let vgk = classify_error_query("vgk.sys").expect("vgk.sys must resolve");
        assert!(vgk.name.contains("Vanguard"));
    }

    #[test]
    fn test_solution_action_serde_tag_and_verdict_calculation() {
        let nav = SolutionAction::Navigate {
            page: "bsod".to_string(),
            tab: None,
            query: Some("0x116".to_string()),
            severity: None,
        };
        let json = serde_json::to_value(&nav).expect("serialize SolutionAction");
        assert_eq!(json["kind"], "navigate");
        assert_eq!(json["page"], "bsod");
        assert_eq!(json["query"], "0x116");
        assert!(json.get("tab").is_none());

        let healthy = finalize_issue_report("full", vec![], vec![], 12);
        assert_eq!(healthy.health_verdict, "healthy");
        assert_eq!(healthy.benign_noise_filtered, 12);

        let warn_issue = DiagnosedIssue {
            id: "w1".into(),
            severity: "warning".into(),
            confidence: "Medium".into(),
            category: "Test".into(),
            title: "Warning".into(),
            plain_explanation: "Warn".into(),
            evidence: vec![],
            matched_error_code: None,
            solutions: vec![],
        };
        let crit_issue = DiagnosedIssue {
            id: "c1".into(),
            severity: "critical".into(),
            confidence: "High".into(),
            category: "Test".into(),
            title: "Critical".into(),
            plain_explanation: "Crit".into(),
            evidence: vec![],
            matched_error_code: None,
            solutions: vec![],
        };

        let attn = finalize_issue_report("full", vec![], vec![warn_issue.clone()], 0);
        assert_eq!(attn.health_verdict, "attention_needed");

        let crit = finalize_issue_report("full", vec![], vec![warn_issue, crit_issue], 3);
        assert_eq!(crit.health_verdict, "critical_issues");
        assert_eq!(crit.issues[0].severity, "critical", "Critical issues must sort first");
    }
}
