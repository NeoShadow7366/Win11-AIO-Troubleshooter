use super::{ErrorInsight, RecommendedSolution, SolutionAction};
// ─── Reusable Solution Builders ───

pub(super) fn sol_cli(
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

pub(super) fn sol_nav(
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

pub(super) fn sol_fix_dumps() -> RecommendedSolution {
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

pub(super) fn sol_power_balanced() -> RecommendedSolution {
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

pub(super) fn sol_start_service(service_name: &str, display_name: &str) -> RecommendedSolution {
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

pub(super) struct BugCheckSpec {
    code: u32,
    name: &'static str,
    category: &'static str,
    explanation: &'static str,
    causes: &'static [&'static str],
    mem_related: bool,
    gpu_related: bool,
    storage_related: bool,
}

pub(super) const BUGCHECK_DB: &[BugCheckSpec] = &[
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

pub(super) fn lookup_cm_prob(code_num: u32) -> Option<ErrorInsight> {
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
