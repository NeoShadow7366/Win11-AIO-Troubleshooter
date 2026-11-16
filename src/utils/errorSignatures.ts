import type { DriverInfo, ErrorInsight, EventLogEntry, RecommendedSolution } from "../types";

/**
 * Instant, zero-IPC client-side Windows error recognizer used across virtualized
 * views (EventViewer, DriverManager, BsodAnalyzer) and as an offline fallback
 * for interactive error lookups.
 */

function cliToolSolution(
  id: string,
  title: string,
  description: string,
  toolId: string,
  estimatedTime: string,
  riskLevel: "safe" | "moderate" | "advanced" = "safe",
  requiresAdmin = true
): RecommendedSolution {
  return {
    id,
    title,
    description,
    risk_level: riskLevel,
    requires_admin: requiresAdmin,
    estimated_time: estimatedTime,
    creates_backup: toolId === "restore_point",
    action: { kind: "run_cli_tool", tool_id: toolId },
  };
}

function navSolution(
  id: string,
  title: string,
  description: string,
  page: string,
  opts?: { tab?: string; query?: string; severity?: string; riskLevel?: "safe" | "moderate" | "advanced" }
): RecommendedSolution {
  return {
    id,
    title,
    description,
    risk_level: opts?.riskLevel ?? "safe",
    requires_admin: false,
    estimated_time: "Instant",
    creates_backup: false,
    action: {
      kind: "navigate",
      page,
      tab: opts?.tab,
      query: opts?.query,
      severity: opts?.severity,
    },
  };
}

const BUGCHECK_SIGNATURES: Record<number, Omit<ErrorInsight, "code">> = {
  0x116: {
    name: "VIDEO_TDR_FAILURE",
    category: "GPU / Display",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "Windows attempted to reset your display driver after the GPU stopped responding, and the driver failed to recover in time.",
    likely_causes: [
      "Corrupted, outdated, or unstable NVIDIA/AMD/Intel graphics driver",
      "GPU thermal throttling, unstable overclock/undervolt, or insufficient PCIe power",
      "Corrupted DirectX shader cache or Windows system files",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("inspect-gpu-drv", "Inspect Display Drivers", "Check GPU driver version and signing status in Driver Manager", "drivers", { query: "Display" }),
      navSolution("check-gpu-temp", "Check GPU Temperature & Sensors", "Verify the GPU is not overheating under load", "hardware"),
      cliToolSolution("sfc-gpu", "Run SFC System File Scan", "Repair corrupted DirectX or OS display components", "sfc", "5–10m", "safe", true),
    ],
  },
  0x119: {
    name: "VIDEO_SCHEDULER_INTERNAL_ERROR",
    category: "GPU / Display",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "The Windows GPU packet scheduler detected a fatal violation in graphics command submission or VRAM state.",
    likely_causes: [
      "Display driver bug (often triggered by Hardware-Accelerated GPU Scheduling or browser overlays)",
      "Failing GPU VRAM or unstable GPU memory clock",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("inspect-gpu-drv-119", "Audit Display Drivers", "Review display kernel driver version and recent updates", "drivers", { query: "Display" }),
      cliToolSolution("dism-119", "Repair Component Store (DISM)", "Restore healthy Windows graphics subsystem binaries", "dism", "10–20m", "safe", true),
    ],
  },
  0x9f: {
    name: "DRIVER_POWER_STATE_FAILURE",
    category: "Service / Driver",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "A device driver failed to complete a sleep, hibernate, wake, or power-transition request within the kernel timeout.",
    likely_causes: [
      "Wi-Fi, Bluetooth, USB dock, or dGPU driver hanging during Modern Standby / Sleep",
      "Outdated chipset or storage controller firmware",
      "Aggressive PCIe Link State Power Management in the active Power Plan",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("audit-drivers-9f", "Audit Problem & Network/USB Drivers", "Inspect third-party drivers involved in power transitions", "drivers"),
      navSolution("review-power-9f", "Review Active Power Plan", "Switch to Balanced power settings or inspect sleep timeouts", "powerplans"),
      cliToolSolution("power-rpt-9f", "Generate Power & Energy Report", "Identify devices blocking clean power state transitions", "power_report", "60s", "safe", true),
    ],
  },
  0x124: {
    name: "WHEA_UNCORRECTABLE_ERROR",
    category: "Hardware / WHEA",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "The CPU or PCIe/NVMe hardware reported a fatal hardware-level error via Windows Hardware Error Architecture (WHEA).",
    likely_causes: [
      "Unstable CPU core voltage, Curve Optimizer/undervolt, or XMP/EXPO RAM profile",
      "CPU thermal runaway or VRM overheating",
      "Failing NVMe SSD or loose PCIe riser/slot connection",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("check-whea-hw", "Check Thermals, S.M.A.R.T. & WHEA Errors", "Inspect CPU/NVMe temperatures and WHEA hardware error logs", "hardware"),
      navSolution("view-whea-events", "Inspect WHEA-Logger Events", "Filter Event Viewer to WHEA-Logger entries for exact bank/APIC ID", "eventviewer", { query: "WHEA-Logger" }),
    ],
  },
  0xef: {
    name: "CRITICAL_PROCESS_DIED",
    category: "BSOD / Kernel",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "A mandatory Windows user-mode system process (such as csrss.exe, services.exe, svchost.exe, or wininit.exe) terminated unexpectedly.",
    likely_causes: [
      "Corrupted Windows system DLLs or component store",
      "System drive I/O drops or bad sectors causing paging read failures",
      "Third-party antivirus or system hook injecting into critical processes",
    ],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("dism-ef", "Run DISM RestoreHealth", "Repair corrupted Windows image components first", "dism", "10–20m", "safe", true),
      cliToolSolution("sfc-ef", "Run SFC /scannow", "Verify and replace damaged system binaries", "sfc", "5–10m", "safe", true),
      navSolution("check-disk-ef", "Verify System Drive S.M.A.R.T. Health", "Rule out SSD/NVMe drops under load", "hardware"),
    ],
  },
  0x1a: {
    name: "MEMORY_MANAGEMENT",
    category: "Hardware / WHEA",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "The Windows kernel memory manager detected severe page table, PTE, or physical RAM corruption.",
    likely_causes: [
      "Defective RAM stick or unstable XMP/EXPO memory frequency",
      "Corrupted pagefile on disk",
      "Faulty kernel-mode driver corrupting physical pages",
    ],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("memdiag-1a", "Schedule Windows Memory Diagnostic", "Test physical RAM modules on next reboot", "mem_diag", "Reboot", "moderate", true),
      cliToolSolution("sfc-1a", "Run SFC System File Scan", "Check for corrupted OS binaries caused by bad RAM writes", "sfc", "5–10m", "safe", true),
    ],
  },
  0x50: {
    name: "PAGE_FAULT_IN_NONPAGED_AREA",
    category: "BSOD / Kernel",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "Kernel code referenced an invalid memory address in nonpaged memory that must always remain resident.",
    likely_causes: [
      "Buggy third-party kernel driver (anti-cheat, VPN, RGB, or storage filter driver)",
      "Faulty system RAM flipping pointer bits",
      "Corrupted NTFS volume or pagefile",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("drivers-50", "Inspect Third-Party Kernel Drivers", "Check recently updated or unsigned drivers", "drivers"),
      cliToolSolution("sfc-50", "Run SFC /scannow", "Repair damaged kernel/driver files", "sfc", "5–10m", "safe", true),
    ],
  },
  0x3b: {
    name: "SYSTEM_SERVICE_EXCEPTION",
    category: "BSOD / Kernel",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "An exception occurred while transitioning from user-mode code into a privileged kernel system service routine (often win32kfull.sys or a GPU/audio driver).",
    likely_causes: [
      "Graphics, audio, or input peripheral driver bug",
      "Corrupted Windows GUI subsystem binaries",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("drivers-3b", "Audit Display & Audio Drivers", "Inspect third-party drivers in Driver Manager", "drivers"),
      cliToolSolution("sfc-3b", "Run SFC System File Scan", "Verify Windows win32k and kernel system files", "sfc", "5–10m", "safe", true),
    ],
  },
  0xd1: {
    name: "DRIVER_IRQL_NOT_LESS_OR_EQUAL",
    category: "Service / Driver",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "A kernel-mode driver attempted to access pageable or invalid memory while running at a high Interrupt Request Level (IRQL).",
    likely_causes: [
      "Network adapter (NDIS), Wi-Fi, VPN tunnel, or USB driver bug",
      "Incompatible anti-cheat or security kernel filter driver",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("drivers-d1", "Inspect Network & Kernel Drivers", "Locate the faulting .sys module in Driver Manager", "drivers"),
      cliToolSolution("winsock-d1", "Reset Winsock Catalog", "Clean up broken network layered service providers if network-related", "reset_network", "15s", "moderate", true),
    ],
  },
  0x0a: {
    name: "IRQL_NOT_LESS_OR_EQUAL",
    category: "BSOD / Kernel",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "Kernel or driver code touched invalid or paged-out memory while interrupts were masked at elevated IRQL.",
    likely_causes: [
      "Unstable RAM / CPU memory controller or overclock",
      "Buggy device driver corrupting kernel pool pointers",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("drivers-0a", "Audit Device Drivers", "Check recently changed or unsigned drivers", "drivers"),
      cliToolSolution("sfc-0a", "Run SFC /scannow", "Verify OS kernel integrity", "sfc", "5–10m", "safe", true),
    ],
  },
  0x7e: {
    name: "SYSTEM_THREAD_EXCEPTION_NOT_HANDLED",
    category: "Service / Driver",
    classification: "critical",
    confidence: "High",
    plain_explanation: "A kernel system thread generated an unhandled exception (commonly an access violation inside a third-party .sys driver).",
    likely_causes: ["Outdated or incompatible hardware driver", "BIOS/UEFI firmware mismatch"],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("drivers-7e", "Review Device Drivers", "Filter problem or unsigned drivers", "drivers"),
      cliToolSolution("sfc-7e", "Run SFC /scannow", "Repair system files", "sfc", "5–10m", "safe", true),
    ],
  },
  0x133: {
    name: "DPC_WATCHDOG_VIOLATION",
    category: "Service / Driver",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "A driver stayed inside a Deferred Procedure Call (DPC) routine for too long, freezing CPU interrupt processing.",
    likely_causes: [
      "NVMe/SATA storage firmware or StorAHCI/stornvme timeout",
      "Wi-Fi, GPU, or HDAudio driver stalling interrupts",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("hw-133", "Check SSD/NVMe Health & Firmware", "Inspect disk S.M.A.R.T. read/write errors and temperatures", "hardware"),
      navSolution("drivers-133", "Audit Storage & Network Drivers", "Review storage and network controller drivers", "drivers"),
    ],
  },
  0x139: {
    name: "KERNEL_SECURITY_CHECK_FAILURE",
    category: "BSOD / Kernel",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "Windows Kernel Patch Protection / __fastfail detected corrupted stack cookies, linked lists, or security structures.",
    likely_causes: [
      "Driver buffer overrun corrupting adjacent kernel structures",
      "Memory instability (bad DIMM or XMP profile)",
    ],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("sfc-139", "Run SFC /scannow", "Verify system file integrity", "sfc", "5–10m", "safe", true),
      navSolution("drivers-139", "Audit Kernel Drivers", "Check recently updated third-party drivers", "drivers"),
    ],
  },
  0x7a: {
    name: "KERNEL_DATA_INPAGE_ERROR",
    category: "Storage / File System",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "Windows could not read a required memory page from the pagefile on disk due to an I/O or controller error.",
    likely_causes: [
      "NVMe/SSD disconnecting under load or overheating",
      "Bad disk sectors or loose M.2/SATA connection",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("smart-7a", "Inspect Drive S.M.A.R.T. & Wear", "Check read/write errors and drive health immediately", "hardware"),
      cliToolSolution("chkdsk-7a", "Schedule Check Disk (CHKDSK)", "Scan and repair NTFS bad clusters on reboot", "chkdsk", "10–30m", "moderate", true),
    ],
  },
};

const HRESULT_SIGNATURES: Record<string, Omit<ErrorInsight, "code">> = {
  "0x80070005": {
    name: "E_ACCESSDENIED (Access Denied)",
    category: "Windows Update / Servicing",
    classification: "error",
    confidence: "High",
    plain_explanation:
      "A Windows Update, installer, or servicing operation was blocked by insufficient permissions, file locks, or tampered ACLs.",
    likely_causes: [
      "Running an administrative operation without UAC elevation",
      "Third-party antivirus locking SoftwareDistribution or registry keys",
      "Corrupted Windows Update cache permissions",
    ],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("wucache-80070005", "Reset Windows Update Download Cache", "Stop wuauserv/BITS, clear locked cache files, and restart services", "clear_wucache", "30s", "safe", true),
      cliToolSolution("sfc-80070005", "Run SFC /scannow", "Repair system file permissions and hashes", "sfc", "5–10m", "safe", true),
    ],
  },
  "0x80070002": {
    name: "ERROR_FILE_NOT_FOUND",
    category: "Windows Update / Servicing",
    classification: "error",
    confidence: "High",
    plain_explanation:
      "Windows Update or an installer expected a staging/payload file that is missing from SoftwareDistribution or the component store.",
    likely_causes: [
      "Interrupted update download or partial cleanup in SoftwareDistribution",
      "Drive letter or user profile path mismatch",
    ],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("wucache-80070002", "Clear Windows Update Cache", "Force Windows Update to re-fetch clean update manifests", "clear_wucache", "30s", "safe", true),
      cliToolSolution("dism-80070002", "Run DISM RestoreHealth", "Rebuild missing component store payloads", "dism", "10–20m", "safe", true),
    ],
  },
  "0x80070020": {
    name: "ERROR_SHARING_VIOLATION",
    category: "Windows Update / Servicing",
    classification: "warning",
    confidence: "High",
    plain_explanation:
      "The file cannot be accessed because another background process or real-time scanner is holding an exclusive lock on it.",
    likely_causes: [
      "Background updater, game launcher, or antivirus scanning the file mid-install",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("procs-80070020", "Inspect Active Processes", "Check background processes holding high disk I/O", "processes"),
      cliToolSolution("wucache-80070020", "Restart Update Services & Clear Cache", "Release BITS/wuauserv file locks", "clear_wucache", "30s", "safe", true),
    ],
  },
  "0x80073712": {
    name: "ERROR_SXS_COMPONENT_STORE_CORRUPT",
    category: "Windows Update / Servicing",
    classification: "critical",
    confidence: "High",
    plain_explanation:
      "The Windows WinSxS side-by-side component store is damaged, blocking cumulative updates and feature installs.",
    likely_causes: ["Unexpected power loss during a previous Windows Update", "Disk write error in C:\\Windows\\WinSxS"],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("dism-80073712", "Repair WinSxS Store via DISM", "Download healthy replacement manifests from Windows Update", "dism", "10–20m", "safe", true),
      cliToolSolution("sfc-80073712", "Follow Up with SFC /scannow", "Repair system files after DISM completes", "sfc", "5–10m", "safe", true),
    ],
  },
  "0x800f081f": {
    name: "CBS_E_SOURCE_MISSING",
    category: "Windows Update / Servicing",
    classification: "error",
    confidence: "High",
    plain_explanation:
      "Component-Based Servicing (CBS) could not locate required source files while repairing or installing an update or optional feature.",
    likely_causes: ["Missing WinSxS payload files", "WSUS/group policy blocking online Windows Update repair sources"],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("dism-800f081f", "Run DISM /RestoreHealth", "Fetch clean servicing payloads online", "dism", "10–20m", "safe", true),
      cliToolSolution("wucache-800f081f", "Clear Stale Update Cache", "Reset SoftwareDistribution downloads", "clear_wucache", "30s", "safe", true),
    ],
  },
  "0x800f0922": {
    name: "CBS_E_INSTALLERS_FAILED",
    category: "Windows Update / Servicing",
    classification: "error",
    confidence: "High",
    plain_explanation:
      "A Windows Update installer script failed—most commonly due to an EFI System Partition with less than 15 MB free space or disconnected VPN.",
    likely_causes: [
      "System Reserved / EFI partition nearly full (common when vendor BIOS fonts fill EFI)",
      "Active VPN blocking Windows Update connectivity during servicing",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("part-800f0922", "Inspect EFI & System Partitions", "Check partition sizes and layout in Storage & Disks", "diskanalyzer", { tab: "partitions" }),
      cliToolSolution("comp-800f0922", "Run DISM Component Cleanup", "Reclaim space from superseded servicing components", "component_cleanup", "5–15m", "safe", true),
    ],
  },
  "0xc0000005": {
    name: "STATUS_ACCESS_VIOLATION",
    category: "Application Crash",
    classification: "error",
    confidence: "High",
    plain_explanation:
      "An application crashed after reading or writing a null, freed, or protected memory address.",
    likely_causes: [
      "Bug in the application, game mod, or third-party overlay (Discord/RivaTuner/GeForce Overlay)",
      "Corrupted Visual C++ Redistributable or GPU shader cache",
      "Unstable XMP/EXPO system RAM",
    ],
    is_safe_to_ignore: false,
    solutions: [
      navSolution("app-c0000005", "Inspect Crashing App in App Insights", "Check faulting module path and correlated events", "appinsights"),
      cliToolSolution("sfc-c0000005", "Verify OS Runtime DLLs (SFC)", "Ensure Windows system DLLs are intact", "sfc", "5–10m", "safe", true),
    ],
  },
  "0xc0000409": {
    name: "STATUS_STACK_BUFFER_OVERRUN (__fastfail)",
    category: "Application Crash",
    classification: "error",
    confidence: "High",
    plain_explanation:
      "Windows Control Flow Guard / Stack Cookie protection immediately terminated the process upon detecting stack corruption or an explicit __fastfail abort.",
    likely_causes: [
      "Application internal assertion failure or corrupted local AppData cache",
      "Corrupted system UI library (ucrtbase.dll / combase.dll)",
    ],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("sfc-c0000409", "Run SFC /scannow", "Verify ucrtbase.dll and core OS libraries", "sfc", "5–10m", "safe", true),
      cliToolSolution("temp-c0000409", "Clear Temporary App Caches", "Purge corrupted temporary runtime files", "clear_temp", "15s", "safe", false),
    ],
  },
  "0xc000007b": {
    name: "STATUS_INVALID_IMAGE_FORMAT",
    category: "Application Crash",
    classification: "error",
    confidence: "High",
    plain_explanation:
      "A 64-bit program attempted to load a 32-bit DLL (or vice versa), or a required Visual C++ / DirectX binary is corrupted.",
    likely_causes: ["Mixed 32-bit/64-bit DLL copied manually into game/app folder", "Damaged MSVC / DirectX runtime"],
    is_safe_to_ignore: false,
    solutions: [
      cliToolSolution("sfc-c000007b", "Run SFC /scannow", "Repair system System32/SysWOW64 DLLs", "sfc", "5–10m", "safe", true),
      navSolution("prog-c000007b", "Review Visual C++ Runtimes", "Check installed Microsoft Visual C++ Redistributables", "programs", { query: "Visual C++" }),
    ],
  },
};

const DRIVER_PROBLEM_CODES: Record<number, { name: string; explanation: string; causes: string[] }> = {
  1: {
    name: "CM_PROB_NOT_CONFIGURED (Code 1)",
    explanation: "This device is not configured correctly and lacks an installed driver.",
    causes: ["Missing chipset or peripheral driver after clean Windows install"],
  },
  10: {
    name: "CM_PROB_FAILED_START (Code 10)",
    explanation: "The device driver loaded, but the hardware failed to start or respond to initialization.",
    causes: ["Incompatible driver version", "Insufficient USB port power or hardware fault"],
  },
  22: {
    name: "CM_PROB_DISABLED (Code 22)",
    explanation: "This device was manually disabled in Device Manager.",
    causes: ["User or IT policy disabled the hardware adapter"],
  },
  28: {
    name: "CM_PROB_FAILED_INSTALL (Code 28)",
    explanation: "No drivers are installed for this device.",
    causes: ["Missing vendor chipset, PCIe, or USB driver package"],
  },
  31: {
    name: "CM_PROB_FAILED_ADD (Code 31)",
    explanation: "Windows cannot load the drivers required for this device.",
    causes: ["Display driver conflict or corrupted driver store entry"],
  },
  43: {
    name: "CM_PROB_FAILED_POST_START (Code 43)",
    explanation: "Windows stopped this device because the hardware or driver reported a runtime failure.",
    causes: ["GPU/USB hardware reset failure, bad cable, VRAM fault, or corrupted driver"],
  },
  52: {
    name: "CM_PROB_UNSIGNED_DRIVER (Code 52)",
    explanation: "Windows blocked this kernel driver because its digital signature could not be verified.",
    causes: ["Legacy/unsigned driver blocked by Secure Boot or Driver Signature Enforcement"],
  },
};

export function normalizeHexCode(raw: string): number | null {
  const cleaned = raw.trim().toLowerCase();
  const hexMatch = cleaned.match(/0x([0-9a-f]{1,8})\b/);
  if (hexMatch) {
    return parseInt(hexMatch[1], 16);
  }
  if (/^[0-9a-f]{1,4}$/.test(cleaned) && /[a-f]/.test(cleaned)) {
    return parseInt(cleaned, 16);
  }
  return null;
}

export function matchBugCheckInsight(codeStr: string): ErrorInsight | null {
  const num = normalizeHexCode(codeStr);
  if (num === null) return null;
  const entry = BUGCHECK_SIGNATURES[num];
  if (!entry) return null;
  const formattedHex = `0x${num.toString(16).toUpperCase().padStart(8, "0")}`;
  return {
    code: formattedHex,
    ...entry,
  };
}

export function matchDriverProblemInsight(driver: Pick<DriverInfo, "device_name" | "name" | "problem_code" | "pnp_problem_code" | "is_signed" | "has_problem">): ErrorInsight | null {
  const code = driver.problem_code ?? driver.pnp_problem_code;
  if (code && DRIVER_PROBLEM_CODES[code]) {
    const info = DRIVER_PROBLEM_CODES[code];
    return {
      code: `Code ${code}`,
      name: info.name,
      category: "Service / Driver",
      classification: code === 22 ? "warning" : "error",
      confidence: "High",
      plain_explanation: `${driver.device_name || driver.name}: ${info.explanation}`,
      likely_causes: info.causes,
      is_safe_to_ignore: false,
      solutions: [
        navSolution("open-devmgmt", "Open Windows Device Manager", "Update, roll back, or re-enable the device in devmgmt.msc", "quicktools", { tab: "ostools", query: "Device Manager" }),
        navSolution("check-wu-drv", "Check Optional / Pending Windows Updates", "Look for WHQL-signed driver updates", "windowsupdate"),
      ],
    };
  }
  if (driver.has_problem) {
    return {
      code: code ? `Code ${code}` : "PNP_ERR",
      name: "Device Driver Problem Detected",
      category: "Service / Driver",
      classification: "warning",
      confidence: "Medium",
      plain_explanation: `${driver.device_name || driver.name} is reporting an abnormal PnP status.`,
      likely_causes: ["Outdated or mismatched device driver", "Hardware initialization error"],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("open-devmgmt-generic", "Inspect in Device Manager", "Launch devmgmt.msc to inspect device properties", "quicktools", { tab: "ostools", query: "Device Manager" }),
      ],
    };
  }
  return null;
}

export function matchEventInsight(entry: Pick<EventLogEntry, "source" | "event_id" | "message" | "level">): ErrorInsight | null {
  const src = (entry.source || "").toLowerCase();
  const id = entry.event_id;
  const msg = entry.message || "";

  // 1. Benign Windows Noise Classifier (stops users from chasing harmless OS events!)
  if (id === 10016 && (src.includes("distributedcom") || src.includes("dcom"))) {
    return {
      code: "Event 10016 (DCOM)",
      name: "Benign DCOM Launch Permission Warning",
      category: "Benign OS Noise",
      classification: "benign_noise",
      confidence: "High",
      plain_explanation:
        "Microsoft confirms DistributedCOM Event 10016 is by-design Windows background behavior when an app queries COM permissions and safely falls back. It does NOT cause crashes, slowdowns, or BSODs.",
      likely_causes: ["Default Windows COM security descriptor self-check (by design)"],
      is_safe_to_ignore: true,
      solutions: [],
    };
  }

  if (id === 2 && src.includes("kernel-eventtracing")) {
    return {
      code: "Event 2 (ETW Session)",
      name: "Benign Diagnostic Trace Session Warning",
      category: "Benign OS Noise",
      classification: "benign_noise",
      confidence: "High",
      plain_explanation:
        "A background diagnostic trace session was already stopped or hit a harmless buffer notice. This is routine Windows telemetry noise.",
      likely_causes: ["Background ETW logger lifecycle"],
      is_safe_to_ignore: true,
      solutions: [],
    };
  }

  if ((id === 16384 || id === 1003) && src.includes("security-spp")) {
    return {
      code: `Event ${id} (SPP)`,
      name: "Routine Windows Licensing Verification",
      category: "Benign OS Noise",
      classification: "benign_noise",
      confidence: "High",
      plain_explanation: "Software Protection Platform scheduled or completed a routine license check. Safe to ignore.",
      likely_causes: ["Scheduled Windows activation check"],
      is_safe_to_ignore: true,
      solutions: [],
    };
  }

  // 2. Actionable Critical / Error Signatures
  if (id === 41 && src.includes("kernel-power")) {
    return {
      code: "Event 41 (Kernel-Power)",
      name: "Unexpected Power Loss or Hard Freeze Reboot",
      category: "BSOD / Kernel",
      classification: "critical",
      confidence: "High",
      plain_explanation:
        "Windows restarted without shutting down cleanly first. Event 41 is recorded on boot AFTER a BSOD, sudden power supply trip, thermal shutdown, or held power button.",
      likely_causes: [
        "Silent BSOD where memory dump failed to write (check BugcheckCode in XML)",
        "PSU transient power trip under GPU+CPU load spike or loose power cable",
        "CPU/GPU thermal protection trip",
      ],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("kp41-investigate", "Run Crash Root-Cause Hypotheses", "Correlate dump config, recent driver changes, and WER logs", "bsod", { tab: "investigation" }),
        navSolution("kp41-timeline", "Inspect ±5m Crash Timeline", "See warnings right before the sudden reboot", "crashtimeline"),
        navSolution("kp41-hw", "Check CPU/GPU Thermals & Sensors", "Rule out overheating trips", "hardware"),
      ],
    };
  }

  if (id === 6008 && src.includes("eventlog")) {
    return {
      code: "Event 6008 (EventLog)",
      name: "Dirty System Shutdown Detected",
      category: "BSOD / Kernel",
      classification: "error",
      confidence: "High",
      plain_explanation: "The previous system shutdown at the reported timestamp was unexpected (power loss, freeze, or kernel crash).",
      likely_causes: ["System hang, BSOD, or sudden AC/battery power loss"],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("e6008-timeline", "Open Correlated Crash Timeline", "Inspect events surrounding the dirty shutdown", "crashtimeline"),
      ],
    };
  }

  if (id === 4101 && src.includes("display")) {
    return {
      code: "Event 4101 (Display TDR)",
      name: "Display Driver Stopped Responding and Recovered",
      category: "GPU / Display",
      classification: "error",
      confidence: "High",
      plain_explanation:
        "Your GPU froze for >2 seconds (Timeout Detection & Recovery), causing a brief black screen or game crash before Windows restarted the display driver.",
      likely_causes: [
        "Unstable GPU overclock/undervolt or overheating hotspot",
        "Graphics driver bug with current game or browser hardware acceleration",
      ],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("tdr-drv", "Inspect Display Driver", "Check GPU driver version in Driver Manager", "drivers", { query: "Display" }),
        navSolution("tdr-hw", "Check GPU Temperature", "Verify GPU thermal headroom", "hardware"),
      ],
    };
  }

  if ((id === 17 || id === 18 || id === 19 || id === 46) && src.includes("whea")) {
    const isFatal = id === 18 || id === 46;
    return {
      code: `Event ${id} (WHEA-Logger)`,
      name: isFatal ? "Fatal Hardware Error (CPU / Cache / Memory)" : "Corrected PCIe / Hardware Bus Error",
      category: "Hardware / WHEA",
      classification: isFatal ? "critical" : "warning",
      confidence: "High",
      plain_explanation: isFatal
        ? "The processor or memory subsystem reported an uncorrectable hardware fault that forced a reboot."
        : "PCIe Active State Power Management (ASPM) or a hardware bus corrected transmission errors—repeated floods degrade stability and FPS.",
      likely_causes: isFatal
        ? ["Unstable CPU Curve Optimizer / undervolt or RAM XMP/EXPO", "Defective CPU core or DIMM"]
        : ["PCIe riser cable signal loss or PCIe Link State Power Management"],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("whea-hw", "Open Hardware Health & WHEA Monitor", "Review thermal, RAM, and WHEA telemetry", "hardware"),
        navSolution("whea-power", "Review Power Plan PCIe Settings", "Switch to High Performance / Balanced", "powerplans"),
      ],
    };
  }

  if ((id === 7 || id === 11 || id === 51 || id === 153) && (src.includes("disk") || src.includes("stornvme") || src.includes("storahci"))) {
    return {
      code: `Event ${id} (Disk I/O)`,
      name: id === 7 ? "Bad Disk Block Detected" : "Storage Controller I/O Timeout or Retry",
      category: "Storage / File System",
      classification: id === 7 ? "critical" : "error",
      confidence: "High",
      plain_explanation:
        id === 7
          ? "The storage drive reported a physical bad block—back up critical data and inspect S.M.A.R.T. immediately."
          : "A disk read/write request timed out and had to be retried, causing system stutters or freezes.",
      likely_causes: ["Failing SSD/HDD media or overheating NVMe controller", "Loose SATA/M.2 connection or outdated NVMe firmware"],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("disk-smart", "Check S.M.A.R.T. Wear & Read/Write Errors", "Inspect physical disk health immediately", "hardware"),
        cliToolSolution("disk-chkdsk", "Run Check Disk (CHKDSK)", "Scan file system metadata for corruption", "chkdsk", "10–30m", "moderate", true),
      ],
    };
  }

  if ((id === 55 || id === 98) && src.includes("ntfs")) {
    return {
      code: `Event ${id} (NTFS)`,
      name: "NTFS File System Structure Corruption",
      category: "Storage / File System",
      classification: "critical",
      confidence: "High",
      plain_explanation: "Windows detected corrupted NTFS metadata on a storage volume that requires repair.",
      likely_causes: ["Unclean power loss during disk write", "Underlying SSD/HDD sector error"],
      is_safe_to_ignore: false,
      solutions: [
        cliToolSolution("ntfs-chkdsk", "Run Check Disk Repair", "Repair NTFS file system structures", "chkdsk", "10–30m", "moderate", true),
        navSolution("ntfs-smart", "Verify Drive S.M.A.R.T. Status", "Check physical drive health", "hardware"),
      ],
    };
  }

  if (id === 1000 && src.includes("application error")) {
    const excMatch = msg.match(/0x[0-9a-fA-F]{8}/);
    const excKey = excMatch ? excMatch[0].toLowerCase() : null;
    if (excKey && HRESULT_SIGNATURES[excKey]) {
      return {
        code: `Event 1000 (${excMatch![0]})`,
        ...HRESULT_SIGNATURES[excKey],
      };
    }
    return {
      code: "Event 1000 (AppCrash)",
      name: "Application Crash (Unhandled Exception)",
      category: "Application Crash",
      classification: "error",
      confidence: "High",
      plain_explanation: "A user-mode program crashed due to an unhandled exception in the faulting module listed in the event details.",
      likely_causes: ["Bug in the application or a third-party DLL/plugin", "Corrupted local configuration or runtime library"],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("app-1000", "Inspect App in App Insights", "Correlate crash frequency and install directory", "appinsights"),
        cliToolSolution("sfc-1000", "Verify OS Libraries (SFC)", "Rule out damaged system DLLs", "sfc", "5–10m", "safe", true),
      ],
    };
  }

  if ((id === 7000 || id === 7001 || id === 7023 || id === 7031 || id === 7034) && src.includes("service control manager")) {
    return {
      code: `Event ${id} (SCM)`,
      name: id === 7031 || id === 7034 ? "Windows Service Terminated Unexpectedly" : "Windows Service Failed to Start",
      category: "Service / Driver",
      classification: "error",
      confidence: "High",
      plain_explanation: "A background Windows service failed to start or crashed mid-execution.",
      likely_causes: ["Disabled dependency service", "Missing service binary or corrupted configuration"],
      is_safe_to_ignore: false,
      solutions: [
        navSolution("scm-services", "Open Services Manager", "Check service status, startup type, and insights", "services"),
      ],
    };
  }

  if (id === 1014 && src.includes("dns")) {
    return {
      code: "Event 1014 (DNS Timeout)",
      name: "DNS Name Resolution Timed Out",
      category: "Network / DNS",
      classification: "warning",
      confidence: "High",
      plain_explanation: "None of the configured DNS servers responded in time when resolving a domain name.",
      likely_causes: ["Unresponsive router/ISP DNS forwarder", "Brief Wi-Fi/Ethernet packet drop"],
      is_safe_to_ignore: false,
      solutions: [
        cliToolSolution("dns-flush-1014", "Flush DNS Resolver Cache", "Clear stale cached DNS records immediately", "flush_dns", "3s", "safe", false),
        navSolution("dns-net-1014", "Test DNS & Ping in Network Diagnostics", "Compare ISP DNS vs 1.1.1.1 / 8.8.8.8", "network"),
      ],
    };
  }

  if (id === 20 && src.includes("windowsupdateclient")) {
    const hrMatch = msg.match(/0x[0-9a-fA-F]{8}/);
    const hrKey = hrMatch ? hrMatch[0].toLowerCase() : null;
    if (hrKey && HRESULT_SIGNATURES[hrKey]) {
      return {
        code: `Update Error ${hrMatch![0]}`,
        ...HRESULT_SIGNATURES[hrKey],
      };
    }
    return {
      code: "Event 20 (Windows Update)",
      name: "Windows Update Installation Failure",
      category: "Windows Update / Servicing",
      classification: "error",
      confidence: "High",
      plain_explanation: "A Windows Update package failed to install.",
      likely_causes: ["Corrupted SoftwareDistribution download cache", "Pending system reboot or WinSxS corruption"],
      is_safe_to_ignore: false,
      solutions: [
        cliToolSolution("wu20-cache", "Clear Windows Update Cache", "Reset SoftwareDistribution downloads and restart BITS/wuauserv", "clear_wucache", "30s", "safe", true),
        cliToolSolution("wu20-dism", "Repair Component Store (DISM)", "Fix underlying servicing corruption", "dism", "10–20m", "safe", true),
      ],
    };
  }

  // Check if message contains a known HRESULT / NTSTATUS hex code
  const anyHex = msg.match(/0x[0-9a-fA-F]{8}/);
  if (anyHex) {
    const key = anyHex[0].toLowerCase();
    if (HRESULT_SIGNATURES[key]) {
      return {
        code: anyHex[0],
        ...HRESULT_SIGNATURES[key],
      };
    }
  }

  return null;
}

/**
 * Universal free-text / code offline lookup fallback (`"0x116"`, `"0x80070005"`, `"Event 10016"`, `"Code 43"`).
 */
export function matchErrorQueryOffline(query: string): ErrorInsight | null {
  const q = query.trim();
  if (!q) return null;
  const lower = q.toLowerCase();

  // Direct HRESULT match
  const hrMatch = lower.match(/0x[0-9a-f]{8}/);
  if (hrMatch && HRESULT_SIGNATURES[hrMatch[0]]) {
    return { code: hrMatch[0].toUpperCase().replace("0X", "0x"), ...HRESULT_SIGNATURES[hrMatch[0]] };
  }

  // BugCheck hex or name match
  const bc = matchBugCheckInsight(q);
  if (bc) return bc;
  for (const [numStr, sig] of Object.entries(BUGCHECK_SIGNATURES)) {
    if (sig.name.toLowerCase().includes(lower) || lower.includes(sig.name.toLowerCase())) {
      const n = Number(numStr);
      return { code: `0x${n.toString(16).toUpperCase().padStart(8, "0")}`, ...sig };
    }
  }

  // Device Manager Code N match
  const codeMatch = lower.match(/\bcode\s+(\d{1,2})\b/);
  if (codeMatch) {
    const codeNum = Number(codeMatch[1]);
    return matchDriverProblemInsight({
      name: "Device",
      device_name: "Hardware Device",
      problem_code: codeNum,
      pnp_problem_code: codeNum,
      is_signed: true,
      has_problem: true,
    });
  }

  // Event ID match (e.g. "10016", "Event 41", "4101")
  const evtMatch = lower.match(/^(?:event\s*(?:id)?\s*)?(\d{1,5})$/);
  const evtId = evtMatch ? Number(evtMatch[1]) : null;
  if (evtId === 10016 || lower.includes("10016")) {
    return matchEventInsight({ source: "DistributedCOM", event_id: 10016, message: "", level: "Warning" });
  }
  if (evtId === 41 || lower.includes("kernel-power")) {
    return matchEventInsight({ source: "Microsoft-Windows-Kernel-Power", event_id: 41, message: "", level: "Critical" });
  }
  if (evtId === 4101 || lower.includes("tdr") || lower.includes("nvlddmkm") || lower.includes("amdkmdag")) {
    return matchEventInsight({ source: "Display", event_id: 4101, message: "", level: "Warning" });
  }
  if (evtId === 6008) {
    return matchEventInsight({ source: "EventLog", event_id: 6008, message: "", level: "Error" });
  }
  if (evtId === 1000) {
    return matchEventInsight({ source: "Application Error", event_id: 1000, message: "", level: "Error" });
  }
  if (evtId === 18 || evtId === 19 || lower.includes("whea")) {
    return matchEventInsight({ source: "Microsoft-Windows-WHEA-Logger", event_id: evtId ?? 18, message: "", level: "Error" });
  }

  return null;
}
