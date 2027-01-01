use serde::{Deserialize, Serialize};
use std::fs;
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::Command;

use crate::commands::error_intelligence::{lookup_bugcheck_insight, ErrorInsight};
use crate::utils::powershell::{reject_unc_path, run_powershell, run_powershell_env, system32_exe};

const MAX_MINIDUMP_READ_BYTES: u64 = 64 * 1024 * 1024; // 64 MB safety cap
const MAX_STACK_SCAN_BYTES: usize = 16 * 1024 * 1024; // 16 MB scan cap for sub-10ms latency
const MDMP_SIGNATURE: u32 = 0x504d_444d; // "MDMP" little-endian

#[derive(Debug, Serialize, Clone)]
pub struct MinidumpInfo {
    pub filename: String,
    pub full_path: String,
    pub date_created: String,
    pub size_kb: u64,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BsodRecord {
    pub date: String,
    pub bugcheck_code: String,
    pub description: String,
    pub parameters: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct DumpAnalysis {
    pub bug_check_code: String,
    pub bug_check_name: Option<String>,
    pub bug_check_description: String,
    pub timestamp: String,
    pub parameters: Vec<String>,
    pub faulting_module: Option<String>,
    pub process_at_crash: Option<String>,
    pub system_uptime: Option<String>,
    pub dump_type: Option<String>,
    pub os_version: Option<String>,
    pub stack_modules: Vec<String>,
    pub unloaded_modules: Vec<String>,
    pub insight: Option<ErrorInsight>,
    pub raw_output: String,
}

/// Structured result of native Rust binary minidump (`MDMP` / `PAGEDU64`) parsing.
#[derive(Debug, Clone, Default)]
pub struct ParsedMinidump {
    pub bug_check_code: Option<String>,
    pub parameters: Vec<String>,
    pub timestamp_formatted: Option<String>,
    pub os_version: Option<String>,
    pub system_uptime: Option<String>,
    pub dump_type: Option<String>,
    pub faulting_module: Option<String>,
    pub stack_modules: Vec<String>,
    pub unloaded_modules: Vec<String>,
}

#[derive(Debug, Clone)]
struct LoadedKernelModule {
    base: u64,
    end: u64,
    basename: String,
    is_sys: bool,
}

/// Raw deserialization from PowerShell BSOD event output.
#[derive(Debug, Deserialize)]
struct RawBsodRecord {
    #[serde(alias = "Date")]
    date: Option<String>,
    #[serde(alias = "BugcheckCode")]
    bugcheck_code: Option<String>,
    #[serde(alias = "Description")]
    description: Option<String>,
    #[serde(alias = "Parameters")]
    parameters: Option<String>,
}

// ─── Bounds-Checked Binary Readers (Zero-Panic) ───

fn read_u16_le(data: &[u8], offset: usize) -> Option<u16> {
    let end = offset.checked_add(2)?;
    let slice = data.get(offset..end)?;
    Some(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(data: &[u8], offset: usize) -> Option<u32> {
    let end = offset.checked_add(4)?;
    let slice = data.get(offset..end)?;
    Some(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_u64_le(data: &[u8], offset: usize) -> Option<u64> {
    let end = offset.checked_add(8)?;
    let slice = data.get(offset..end)?;
    Some(u64::from_le_bytes([
        slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
    ]))
}

/// Read a UTF-16LE `MINIDUMP_STRING` (4-byte byte-length prefix followed by UTF-16LE code units).
/// Returns `(decoded_string, total_bytes_occupied)`.
fn read_minidump_string(data: &[u8], rva: usize) -> Option<(String, usize)> {
    if rva == 0 {
        return None;
    }
    let byte_len = read_u32_le(data, rva)? as usize;
    if byte_len > 8192 {
        return None;
    }
    let start = rva.checked_add(4)?;
    let end = start.checked_add(byte_len)?;
    let raw = data.get(start..end)?;

    let utf16_units: Vec<u16> = raw
        .as_chunks::<2>()
        .0
        .iter()
        .map(|&c| u16::from_le_bytes(c))
        .collect();

    let decoded: String = char::decode_utf16(utf16_units)
        .map(|r| r.unwrap_or(char::REPLACEMENT_CHARACTER))
        .collect();

    let clean = decoded.trim_matches('\0').trim().to_string();
    Some((clean, 4 + byte_len))
}

fn extract_module_basename(full_path: &str) -> String {
    full_path
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(full_path)
        .trim_matches('\0')
        .trim()
        .to_string()
}

fn format_uptime_secs(secs: u64) -> String {
    let days = secs / 86400;
    let hours = (secs % 86400) / 3600;
    let mins = (secs % 3600) / 60;
    let rem_secs = secs % 60;
    if days > 0 {
        format!("{}d {}h {}m", days, hours, mins)
    } else if hours > 0 {
        format!("{}h {}m {}s", hours, mins, rem_secs)
    } else if mins > 0 {
        format!("{}m {}s", mins, rem_secs)
    } else {
        format!("{}s", rem_secs)
    }
}

/// Core Microsoft OS kernel plumbing excluded from primary `faulting_module` blame.
fn is_excluded_microsoft_core_module(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    if lower.starts_with("win32k") {
        return true;
    }
    matches!(
        lower.as_str(),
        "ntoskrnl.exe"
            | "ntkrnlmp.exe"
            | "ntkrnlpa.exe"
            | "hal.dll"
            | "fltmgr.sys"
            | "wdf01000.sys"
            | "wdfldr.sys"
            | "ndis.sys"
            | "ntfs.sys"
            | "ci.sys"
            | "clfs.sys"
            | "tm.sys"
            | "pshed.sys"
            | "werkernel.sys"
            | "cng.sys"
            | "ksecdd.sys"
            | "msrpc.sys"
            | "netio.sys"
            | "acpi.sys"
            | "pci.sys"
            | "volmgr.sys"
            | "volmgrx.sys"
            | "partmgr.sys"
            | "mountmgr.sys"
            | "classpnp.sys"
            | "storport.sys"
            | "clipsp.sys"
    )
}

/// Microsoft subsystem `.sys` drivers — secondary priority behind true third-party `.sys` drivers.
fn is_microsoft_subsystem_driver(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "dxgkrnl.sys"
            | "dxgmms2.sys"
            | "watchdog.sys"
            | "stornvme.sys"
            | "storahci.sys"
            | "tcpip.sys"
            | "usbxhci.sys"
            | "usbhub3.sys"
            | "ucx01000.sys"
            | "hdaudbus.sys"
            | "fastfat.sys"
    )
}

fn select_faulting_module(stack_modules: &[String], unloaded_modules: &[String]) -> Option<String> {
    // Priority 1: Non-Microsoft third-party `.sys` driver on the stack (e.g. nvlddmkm.sys, amdkmdag.sys, vgk.sys)
    if let Some(third_party) = stack_modules.iter().find(|m| {
        m.to_ascii_lowercase().ends_with(".sys")
            && !is_excluded_microsoft_core_module(m)
            && !is_microsoft_subsystem_driver(m)
    }) {
        return Some(third_party.clone());
    }

    // Priority 2: Actionable Microsoft subsystem `.sys` driver (e.g. dxgkrnl.sys, stornvme.sys)
    if let Some(subsys) = stack_modules.iter().find(|m| {
        m.to_ascii_lowercase().ends_with(".sys") && !is_excluded_microsoft_core_module(m)
    }) {
        return Some(subsys.clone());
    }

    // Priority 3: Third-party unloaded `.sys` driver if stack only contained OS kernel frames
    if let Some(unloaded_tp) = unloaded_modules.iter().find(|m| {
        m.to_ascii_lowercase().ends_with(".sys")
            && !is_excluded_microsoft_core_module(m)
            && !is_microsoft_subsystem_driver(m)
    }) {
        return Some(unloaded_tp.clone());
    }

    None
}

fn merge_ranges(mut ranges: Vec<(usize, usize)>) -> Vec<(usize, usize)> {
    ranges.retain(|(s, e)| s < e);
    ranges.sort_by_key(|r| r.0);
    let mut merged: Vec<(usize, usize)> = Vec::with_capacity(ranges.len());
    for (s, e) in ranges {
        if let Some(last) = merged.last_mut() {
            if s <= last.1 {
                if e > last.1 {
                    last.1 = e;
                }
                continue;
            }
        }
        merged.push((s, e));
    }
    merged
}

/// Bounds-checked, zero-panic native parser for Microsoft `MDMP` (`0x504d444d`) minidump files.
pub fn parse_minidump_bytes(data: &[u8]) -> Option<ParsedMinidump> {
    if data.len() < 32 {
        return None;
    }

    let magic = read_u32_le(data, 0)?;
    if magic != MDMP_SIGNATURE {
        return None;
    }

    let stream_count = (read_u32_le(data, 8)? as usize).min(4096);
    let stream_dir_rva = read_u32_le(data, 12)? as usize;
    let header_timestamp = read_u32_le(data, 20)?;
    let flags = read_u64_le(data, 24).unwrap_or(0);

    let timestamp_formatted = (header_timestamp > 0).then_some(header_timestamp).and_then(|ts| {
        chrono::DateTime::from_timestamp(ts as i64, 0)
            .map(|utc| utc.with_timezone(&chrono::Local).format("%Y-%m-%d %H:%M:%S").to_string())
    });

    let dump_type = Some(if (flags & 0x0000_0002) != 0 {
        "Full Memory Minidump (MDMP)".to_string()
    } else {
        "Minidump (MDMP)".to_string()
    });

    let mut parsed = ParsedMinidump {
        timestamp_formatted,
        dump_type,
        ..ParsedMinidump::default()
    };

    let mut excluded_ranges: Vec<(usize, usize)> = vec![(0, 32)];
    let dir_bytes = stream_count.saturating_mul(12);
    excluded_ranges.push((
        stream_dir_rva,
        stream_dir_rva.saturating_add(dir_bytes).min(data.len()),
    ));

    let mut explicit_scan_ranges: Vec<(usize, usize)> = Vec::new();
    let mut direct_addresses: Vec<u64> = Vec::new();
    let mut loaded_modules: Vec<LoadedKernelModule> = Vec::new();

    for i in 0..stream_count {
        let Some(entry_off) = stream_dir_rva.checked_add(i.saturating_mul(12)) else {
            break;
        };
        if entry_off.saturating_add(12) > data.len() {
            break;
        }

        let Some(stream_type) = read_u32_le(data, entry_off) else {
            continue;
        };
        let Some(data_size) = read_u32_le(data, entry_off + 4).map(|v| v as usize) else {
            continue;
        };
        let Some(rva) = read_u32_le(data, entry_off + 8).map(|v| v as usize) else {
            continue;
        };

        if rva == 0 || data_size == 0 {
            continue;
        }
        let Some(stream_end) = rva.checked_add(data_size) else {
            continue;
        };
        if stream_end > data.len() {
            continue;
        }

        match stream_type {
            // SystemInfoStream (7)
            7 => {
                excluded_ranges.push((rva, stream_end));
                if data_size >= 20 {
                    let arch = read_u16_le(data, rva).unwrap_or(0xFFFF);
                    let major = read_u32_le(data, rva + 8).unwrap_or(0);
                    let minor = read_u32_le(data, rva + 12).unwrap_or(0);
                    let build = read_u32_le(data, rva + 16).unwrap_or(0);
                    let arch_label = match arch {
                        9 => "x64",
                        12 => "ARM64",
                        0 => "x86",
                        5 => "ARM",
                        _ => "Unknown",
                    };
                    if major > 0 || build > 0 {
                        parsed.os_version = Some(format!(
                            "Windows NT {}.{} Build {} ({})",
                            major, minor, build, arch_label
                        ));
                    }
                }
            }
            // ExceptionStream (6) — MINIDUMP_EXCEPTION_STREAM
            6 => {
                excluded_ranges.push((rva, stream_end));
                if data_size >= 12 {
                    if let Some(code) = read_u32_le(data, rva + 8) {
                        if code != 0 {
                            parsed.bug_check_code = Some(format!("0x{:08x}", code));
                        }
                    }
                }
                if data_size >= 32 {
                    if let Some(exc_addr) = read_u64_le(data, rva + 24) {
                        if exc_addr != 0 {
                            direct_addresses.push(exc_addr);
                        }
                    }
                }
                if data_size >= 40 {
                    let num_params =
                        (read_u32_le(data, rva + 32).unwrap_or(0) as usize).min(15);
                    for p_idx in 0..num_params {
                        let p_off = rva + 40 + p_idx * 8;
                        if p_off + 8 > stream_end {
                            break;
                        }
                        if let Some(p_val) = read_u64_le(data, p_off) {
                            if p_idx < 4 {
                                parsed.parameters.push(format!("0x{:016x}", p_val));
                            }
                            if p_val != 0 {
                                direct_addresses.push(p_val);
                            }
                        }
                    }
                }
                if data_size >= 168 {
                    let ctx_size = read_u32_le(data, rva + 160).unwrap_or(0) as usize;
                    let ctx_rva = read_u32_le(data, rva + 164).unwrap_or(0) as usize;
                    if ctx_rva > 0 && ctx_size >= 8 {
                        if let Some(ctx_end) = ctx_rva.checked_add(ctx_size) {
                            if ctx_end <= data.len() {
                                explicit_scan_ranges.push((ctx_rva, ctx_end));
                            }
                        }
                    }
                }
            }
            // MiscInfoStream (15) — MINIDUMP_MISC_INFO
            15 => {
                excluded_ranges.push((rva, stream_end));
                if data_size >= 16 {
                    let flags1 = read_u32_le(data, rva + 4).unwrap_or(0);
                    // MINIDUMP_MISC1_PROCESS_TIMES = 0x2
                    if (flags1 & 0x2) != 0 {
                        let create_time = read_u32_le(data, rva + 12).unwrap_or(0);
                        if create_time > 0 && header_timestamp >= create_time {
                            let elapsed = (header_timestamp - create_time) as u64;
                            if elapsed <= 365 * 86400 * 5 {
                                parsed.system_uptime = Some(format_uptime_secs(elapsed));
                            }
                        }
                    }
                }
            }
            // ModuleListStream (4) — 4-byte count + 108-byte MINIDUMP_MODULE records
            4 => {
                excluded_ranges.push((rva, stream_end));
                if data_size >= 4 {
                    let mod_count = (read_u32_le(data, rva).unwrap_or(0) as usize).min(2048);
                    for m_idx in 0..mod_count {
                        let Some(m_off) = rva
                            .checked_add(4)
                            .and_then(|o| o.checked_add(m_idx.saturating_mul(108)))
                        else {
                            break;
                        };
                        if m_off.saturating_add(108) > stream_end {
                            break;
                        }
                        let Some(base) = read_u64_le(data, m_off) else {
                            continue;
                        };
                        let Some(size) = read_u32_le(data, m_off + 8) else {
                            continue;
                        };
                        let Some(name_rva) = read_u32_le(data, m_off + 20).map(|v| v as usize)
                        else {
                            continue;
                        };
                        if let Some((full_name, span)) = read_minidump_string(data, name_rva) {
                            excluded_ranges.push((
                                name_rva,
                                name_rva.saturating_add(span).min(data.len()),
                            ));
                            let basename = extract_module_basename(&full_name);
                            if size > 0 && !basename.is_empty() {
                                let is_sys = basename.to_ascii_lowercase().ends_with(".sys");
                                loaded_modules.push(LoadedKernelModule {
                                    base,
                                    end: base.saturating_add(size as u64),
                                    basename,
                                    is_sys,
                                });
                            }
                        }
                    }
                }
            }
            // UnloadedModuleListStream (14) — MINIDUMP_UNLOADED_MODULE_LIST
            14 => {
                excluded_ranges.push((rva, stream_end));
                if data_size >= 12 {
                    let hdr_size = read_u32_le(data, rva).unwrap_or(0) as usize;
                    let entry_size = read_u32_le(data, rva + 4).unwrap_or(0) as usize;
                    let count = (read_u32_le(data, rva + 8).unwrap_or(0) as usize).min(1024);
                    if hdr_size >= 12 && entry_size >= 24 {
                        for u_idx in 0..count {
                            let Some(u_off) = rva
                                .checked_add(hdr_size)
                                .and_then(|o| o.checked_add(u_idx.saturating_mul(entry_size)))
                            else {
                                break;
                            };
                            if u_off.saturating_add(entry_size) > stream_end {
                                break;
                            }
                            let name_rva = read_u32_le(data, u_off + 20).unwrap_or(0) as usize;
                            if let Some((full_name, span)) = read_minidump_string(data, name_rva) {
                                excluded_ranges.push((
                                    name_rva,
                                    name_rva.saturating_add(span).min(data.len()),
                                ));
                                let basename = extract_module_basename(&full_name);
                                if !basename.is_empty()
                                    && !parsed
                                        .unloaded_modules
                                        .iter()
                                        .any(|u| u.eq_ignore_ascii_case(&basename))
                                {
                                    parsed.unloaded_modules.push(basename);
                                }
                            }
                        }
                    }
                }
            }
            // MemoryListStream (5) — 4-byte count + 16-byte MINIDUMP_MEMORY_DESCRIPTOR
            5 => {
                excluded_ranges.push((rva, stream_end));
                if data_size >= 4 {
                    let mem_count = (read_u32_le(data, rva).unwrap_or(0) as usize).min(4096);
                    for k in 0..mem_count {
                        let d_off = rva.saturating_add(4).saturating_add(k.saturating_mul(16));
                        if d_off.saturating_add(16) > stream_end {
                            break;
                        }
                        let m_size = read_u32_le(data, d_off + 8).unwrap_or(0) as usize;
                        let m_rva = read_u32_le(data, d_off + 12).unwrap_or(0) as usize;
                        if m_rva > 0 && m_size >= 8 {
                            if let Some(m_end) = m_rva.checked_add(m_size) {
                                if m_end <= data.len() {
                                    explicit_scan_ranges.push((m_rva, m_end));
                                }
                            }
                        }
                    }
                }
            }
            // ThreadListStream (3) — 4-byte count + 48-byte MINIDUMP_THREAD
            3 => {
                excluded_ranges.push((rva, stream_end));
                if data_size >= 4 {
                    let thr_count = (read_u32_le(data, rva).unwrap_or(0) as usize).min(1024);
                    for t in 0..thr_count {
                        let t_off = rva.saturating_add(4).saturating_add(t.saturating_mul(48));
                        if t_off.saturating_add(48) > stream_end {
                            break;
                        }
                        let st_size = read_u32_le(data, t_off + 24).unwrap_or(0) as usize;
                        let st_rva = read_u32_le(data, t_off + 28).unwrap_or(0) as usize;
                        if st_rva > 0 && st_size >= 8 {
                            if let Some(st_end) = st_rva.checked_add(st_size) {
                                if st_end <= data.len() {
                                    explicit_scan_ranges.push((st_rva, st_end));
                                }
                            }
                        }
                        let cx_size = read_u32_le(data, t_off + 32).unwrap_or(0) as usize;
                        let cx_rva = read_u32_le(data, t_off + 36).unwrap_or(0) as usize;
                        if cx_rva > 0 && cx_size >= 8 {
                            if let Some(cx_end) = cx_rva.checked_add(cx_size) {
                                if cx_end <= data.len() {
                                    explicit_scan_ranges.push((cx_rva, cx_end));
                                }
                            }
                        }
                    }
                }
            }
            _ => {}
        }
    }

    // ─── Third-Party Kernel Stack Attribution ───
    let sys_modules: Vec<&LoadedKernelModule> =
        loaded_modules.iter().filter(|m| m.is_sys).collect();

    if !sys_modules.is_empty() {
        let min_base = sys_modules.iter().map(|m| m.base).min().unwrap_or(u64::MAX);
        let max_end = sys_modules.iter().map(|m| m.end).max().unwrap_or(0);

        let mut record_addr = |addr: u64| {
            if addr < min_base || addr >= max_end {
                return;
            }
            for m in &sys_modules {
                if addr >= m.base && addr < m.end {
                    if !parsed
                        .stack_modules
                        .iter()
                        .any(|existing| existing.eq_ignore_ascii_case(&m.basename))
                    {
                        parsed.stack_modules.push(m.basename.clone());
                    }
                    break;
                }
            }
        };

        // 1. Check ExceptionAddress and ExceptionInformation parameters first
        for &addr in &direct_addresses {
            record_addr(addr);
        }

        // 2. Scan explicit memory/thread stack ranges at 4-byte alignment (covers 8-byte & 4-byte aligned u64s)
        let mut scanned_bytes = 0usize;
        for (start, end) in merge_ranges(explicit_scan_ranges) {
            let aligned_start = start & !3usize;
            let mut off = aligned_start.max(start);
            while off.saturating_add(8) <= end && scanned_bytes < MAX_STACK_SCAN_BYTES {
                if let Some(val) = read_u64_le(data, off) {
                    record_addr(val);
                }
                off += 4;
                scanned_bytes += 4;
            }
        }

        // 3. Scan remaining file body outside metadata streams (handles embedded/raw stack buffers)
        let merged_excluded = merge_ranges(excluded_ranges);
        let mut cursor = 0usize;
        let mut ex_idx = 0usize;
        while cursor.saturating_add(8) <= data.len() && scanned_bytes < MAX_STACK_SCAN_BYTES {
            while ex_idx < merged_excluded.len() && merged_excluded[ex_idx].1 <= cursor {
                ex_idx += 1;
            }
            if ex_idx < merged_excluded.len() {
                let (ex_s, ex_e) = merged_excluded[ex_idx];
                if cursor + 8 > ex_s {
                    // Align next cursor to 4-byte boundary at or after `ex_e`
                    cursor = (ex_e.saturating_add(3)) & !3usize;
                    continue;
                }
            }
            if let Some(val) = read_u64_le(data, cursor) {
                record_addr(val);
            }
            cursor += 4;
            scanned_bytes += 4;
        }
    }

    parsed.faulting_module =
        select_faulting_module(&parsed.stack_modules, &parsed.unloaded_modules);

    Some(parsed)
}

/// Fallback parser for Windows x64 `PAGEDU64` (`_DUMP_HEADER64`) kernel small memory dumps.
fn parse_pagedump64_bytes(data: &[u8]) -> Option<ParsedMinidump> {
    if data.len() < 128 || data.get(0..8)? != b"PAGEDU64" {
        return None;
    }

    let build = read_u32_le(data, 0x0C).unwrap_or(0);
    let machine = read_u32_le(data, 0x30).unwrap_or(0);
    let bugcheck = read_u32_le(data, 0x38).unwrap_or(0);

    let arch_str = match machine {
        0x8664 => "x64",
        0xAA64 => "ARM64",
        0x014C => "x86",
        _ => "x64",
    };

    let mut parameters = Vec::with_capacity(4);
    for idx in 0..4 {
        if let Some(p) = read_u64_le(data, 0x40 + idx * 8) {
            parameters.push(format!("0x{:016x}", p));
        }
    }

    Some(ParsedMinidump {
        bug_check_code: (bugcheck != 0).then(|| format!("0x{:08x}", bugcheck)),
        parameters,
        os_version: (build > 0).then(|| format!("Windows NT 10.0 Build {} ({})", build, arch_str)),
        dump_type: Some("Kernel Minidump (PAGEDU64)".to_string()),
        ..ParsedMinidump::default()
    })
}

/// Fast, bounded file helper used by `error_intelligence.rs` Crash & Minidump Probe.
pub fn parse_dump_file_fast(path: &Path) -> Option<ParsedMinidump> {
    let meta = fs::metadata(path).ok()?;
    if meta.len() == 0 || meta.len() > MAX_MINIDUMP_READ_BYTES {
        return None;
    }
    let bytes = fs::read(path).ok()?;
    parse_minidump_bytes(&bytes).or_else(|| parse_pagedump64_bytes(&bytes))
}

/// Lists all .dmp minidump files in C:\Windows\Minidump.
/// Returns file metadata sorted by creation date (newest first).
#[tauri::command]
pub async fn get_minidumps() -> Result<Vec<MinidumpInfo>, String> {
    tokio::task::spawn_blocking(|| {
        let minidump_path = Path::new(r"C:\Windows\Minidump");

        if !minidump_path.exists() {
            return Ok(vec![]);
        }

        let entries = fs::read_dir(minidump_path)
            .map_err(|e| format!("Failed to read Minidump directory: {}", e))?;

        let mut dumps: Vec<MinidumpInfo> = Vec::new();

        for entry in entries.flatten() {
            let path = entry.path();
            if path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("dmp"))
                .unwrap_or(false)
            {
                let metadata = entry.metadata().ok();
                let filename = path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();

                let full_path = path.to_string_lossy().to_string();

                let date_created = metadata
                    .as_ref()
                    .and_then(|m| m.created().ok())
                    .map(|t| {
                        let dt: chrono::DateTime<chrono::Local> = t.into();
                        dt.format("%Y-%m-%d %H:%M:%S").to_string()
                    })
                    .unwrap_or_else(|| "Unknown".to_string());

                let size_kb = metadata.as_ref().map(|m| m.len() / 1024).unwrap_or(0);

                dumps.push(MinidumpInfo {
                    filename,
                    full_path,
                    date_created,
                    size_kb,
                });
            }
        }

        // Sort newest first
        dumps.sort_by(|a, b| b.date_created.cmp(&a.date_created));

        Ok(dumps)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Analyze a specific dump file using the native MDMP binary parser first, merging with
/// Windows Event Log fallback when needed, and attaching rich Error Intelligence insights.
#[tauri::command]
pub async fn analyze_dump(dump_file: String) -> Result<DumpAnalysis, String> {
    reject_unc_path(&dump_file)?;
    let is_dmp = Path::new(&dump_file)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("dmp"))
        .unwrap_or(false);
    if !is_dmp {
        return Err("Invalid dump file path: must end with .dmp".to_string());
    }

    tokio::task::spawn_blocking(move || {
        // 1. Native Rust Binary Minidump Parse (if <= 64 MB)
        let dump_path = Path::new(&dump_file);
        let native_parsed = parse_dump_file_fast(dump_path);

        // 2. Event Log fallback & process-at-crash correlation
        let script = r#"
            $dumpPath = $env:AIO_DUMP_PATH
            $file = Get-Item -LiteralPath $dumpPath -ErrorAction SilentlyContinue
            if (-not $file) {
                @{} | ConvertTo-Json
                exit
            }
            $result = @{
                FileName = $file.Name
                DateCreated = $file.CreationTime.ToString('yyyy-MM-dd HH:mm:ss')
                SizeKB = [math]::Round($file.Length / 1024, 1)
            }

            $dumpTime = $file.CreationTime
            $startTime = $dumpTime.AddMinutes(-5)
            $endTime = $dumpTime.AddMinutes(5)

            try {
                $events = Get-WinEvent -FilterHashtable @{
                    LogName='System'
                    ProviderName='Microsoft-Windows-WER-SystemErrorReporting'
                    StartTime=$startTime
                    EndTime=$endTime
                } -MaxEvents 1 -ErrorAction Stop

                $evt = $events[0]
                $msg = $evt.Message

                $bugcheck = ''
                $params = @()
                $allHex = [regex]::Matches($msg, '0x[0-9A-Fa-f]+')
                if ($allHex.Count -gt 0) {
                    $bugcheck = $allHex[0].Value
                    if ($allHex.Count -gt 1) {
                        $params = $allHex | Select-Object -Skip 1 | ForEach-Object { $_.Value }
                    }
                }

                $result['BugCheckCode'] = $bugcheck
                $result['Parameters'] = @($params)
                $result['Description'] = $msg
                $result['EventTime'] = $evt.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
            } catch {}

            try {
                $bcEvents = Get-WinEvent -FilterHashtable @{
                    LogName='System'
                    ProviderName='Microsoft-Windows-Kernel-Power','EventLog'
                    StartTime=$startTime
                    EndTime=$endTime
                } -MaxEvents 3 -ErrorAction Stop

                foreach ($e in $bcEvents) {
                    if ($e.Message -match 'process') {
                        if ($e.Message -match 'process\s+(\S+)') {
                            $result['ProcessAtCrash'] = $Matches[1]
                        }
                    }
                }
            } catch {}

            $result | ConvertTo-Json -Depth 4
        "#;

        let ps_raw_output = run_powershell_env(script, &[("AIO_DUMP_PATH", &dump_file)])
            .unwrap_or_else(|e| format!("Analysis failed: {}", e));

        let parsed_json: serde_json::Value = serde_json::from_str(&ps_raw_output)
            .unwrap_or_else(|_| serde_json::Value::Object(serde_json::Map::new()));

        let ev_bug_check = parsed_json
            .get("BugCheckCode")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(String::from);

        let ev_description = parsed_json
            .get("Description")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();

        let ev_timestamp = parsed_json
            .get("EventTime")
            .or_else(|| parsed_json.get("DateCreated"))
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(String::from);

        let ev_parameters: Vec<String> = parsed_json
            .get("Parameters")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default();

        let process_at_crash = parsed_json
            .get("ProcessAtCrash")
            .and_then(|v| v.as_str())
            .map(String::from);

        let ev_faulting_module = if ev_description.contains(".sys") {
            let re = regex_lite::Regex::new(r"(\w+\.sys)").ok();
            re.and_then(|r| r.find(&ev_description).map(|m| m.as_str().to_string()))
        } else {
            None
        };

        // 3. Merge Native Binary MDMP results with Event Log fallback
        let bug_check_code = native_parsed
            .as_ref()
            .and_then(|n| n.bug_check_code.clone())
            .or(ev_bug_check)
            .unwrap_or_else(|| "Unknown".to_string());

        let parameters = match native_parsed.as_ref() {
            Some(n) if !n.parameters.is_empty() => n.parameters.clone(),
            _ => ev_parameters,
        };

        let timestamp = native_parsed
            .as_ref()
            .and_then(|n| n.timestamp_formatted.clone())
            .or(ev_timestamp)
            .unwrap_or_else(|| "Unknown".to_string());

        let faulting_module = native_parsed
            .as_ref()
            .and_then(|n| n.faulting_module.clone())
            .or(ev_faulting_module);

        let system_uptime = native_parsed.as_ref().and_then(|n| n.system_uptime.clone());
        let dump_type = native_parsed
            .as_ref()
            .and_then(|n| n.dump_type.clone())
            .or_else(|| Some("Minidump".to_string()));
        let os_version = native_parsed.as_ref().and_then(|n| n.os_version.clone());
        let stack_modules = native_parsed
            .as_ref()
            .map(|n| n.stack_modules.clone())
            .unwrap_or_default();
        let unloaded_modules = native_parsed
            .as_ref()
            .map(|n| n.unloaded_modules.clone())
            .unwrap_or_default();

        // 4. Attach Error Intelligence insight & BugCheck symbolic name
        let insight =
            lookup_bugcheck_insight(&bug_check_code, &parameters, faulting_module.as_deref());
        let bug_check_name = insight.as_ref().map(|i| i.name.clone());

        let bug_check_description = if !ev_description.trim().is_empty() {
            ev_description
        } else if let Some(ref ins) = insight {
            ins.plain_explanation.clone()
        } else {
            String::new()
        };

        let raw_output = if let Some(ref n) = native_parsed {
            format!(
                "[Native Binary Minidump Parser]\nBugCheck: {}\nOS: {}\nFaulting Module: {}\nStack Modules: {:?}\nUnloaded Modules: {:?}\n\n[Windows Event Log Correlation]\n{}",
                bug_check_code,
                n.os_version.as_deref().unwrap_or("N/A"),
                faulting_module.as_deref().unwrap_or("None"),
                stack_modules,
                unloaded_modules,
                ps_raw_output
            )
        } else {
            ps_raw_output
        };

        Ok(DumpAnalysis {
            bug_check_code,
            bug_check_name,
            bug_check_description,
            timestamp,
            parameters,
            faulting_module,
            process_at_crash,
            system_uptime,
            dump_type,
            os_version,
            stack_modules,
            unloaded_modules,
            insight,
            raw_output,
        })
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Retrieves BSOD history from Windows Event Log using the WER-SystemErrorReporting provider.
/// Parses bugcheck codes and parameters from event messages.
#[tauri::command]
pub async fn get_bsod_history() -> Result<Vec<BsodRecord>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            try {
                $events = Get-WinEvent -FilterHashtable @{LogName='System'; ProviderName='Microsoft-Windows-WER-SystemErrorReporting'} -MaxEvents 20 -ErrorAction Stop
                $events | ForEach-Object {
                    $msg = $_.Message
                    $bugcheck = ''
                    $params = ''
                    $desc = $msg
                    if ($msg -match '0x([0-9A-Fa-f]+)') {
                        $bugcheck = '0x' + $Matches[1]
                    }
                    $paramMatches = [regex]::Matches($msg, '0x[0-9A-Fa-f]+')
                    if ($paramMatches.Count -gt 1) {
                        $params = ($paramMatches | Select-Object -Skip 1 | ForEach-Object { $_.Value }) -join ', '
                    }
                    if ($desc.Length -gt 300) {
                        $desc = $desc.Substring(0, 300) + '...'
                    }
                    [PSCustomObject]@{
                        Date = $_.TimeCreated.ToString('yyyy-MM-dd HH:mm:ss')
                        BugcheckCode = $bugcheck
                        Description = $desc
                        Parameters = $params
                    }
                } | ConvertTo-Json -Depth 3
            } catch {
                if ($_.Exception.Message -like '*No events were found*') {
                    Write-Output '[]'
                } else {
                    throw $_
                }
            }
        "#;

        let raw = run_powershell(script)?;

        if raw.is_empty() || raw == "[]" {
            return Ok(vec![]);
        }

        let raw_records: Vec<RawBsodRecord> = serde_json::from_str(&raw)
            .or_else(|_| serde_json::from_str::<RawBsodRecord>(&raw).map(|single| vec![single]))
            .map_err(|e| format!("Failed to parse BSOD event JSON: {}", e))?;

        let records: Vec<BsodRecord> = raw_records
            .into_iter()
            .map(|raw| BsodRecord {
                date: raw.date.unwrap_or_else(|| "Unknown".to_string()),
                bugcheck_code: raw.bugcheck_code.unwrap_or_else(|| "Unknown".to_string()),
                description: raw.description.unwrap_or_default(),
                parameters: raw.parameters.unwrap_or_default(),
            })
            .collect();

        Ok(records)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Validate that `path` is an existing `.dmp` file on disk and reveal it safely in Explorer.
fn reveal_verified_dump_in_explorer(path: &str) -> Result<(), String> {
    if path.contains('"') || path.contains('\r') || path.contains('\n') || path.contains('\0') {
        return Err("Invalid characters in dump path".to_string());
    }
    let p = Path::new(path);
    let is_dmp = p
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.eq_ignore_ascii_case("dmp"))
        .unwrap_or(false);
    if !is_dmp {
        return Err("Invalid dump file path: must end with .dmp".to_string());
    }
    if !p.is_file() {
        return Err(format!("Dump file does not exist: {}", path));
    }

    Command::new(system32_exe("explorer.exe"))
        .raw_arg(format!("/select,\"{}\"", path))
        .spawn()
        .map_err(|e| format!("Failed to launch Explorer: {}", e))?;

    Ok(())
}

/// Reveal a verified `.dmp` file in Windows Explorer (never executes arbitrary files via `Start-Process`).
#[tauri::command]
pub async fn open_dump_file(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || reveal_verified_dump_in_explorer(&path))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

/// Open the folder containing a verified `.dmp` file in Windows Explorer with the file selected.
#[tauri::command]
pub async fn open_dump_folder(path: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || reveal_verified_dump_in_explorer(&path))
        .await
        .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn push_minidump_string(buf: &mut Vec<u8>, s: &str) -> u32 {
        while !buf.len().is_multiple_of(4) {
            buf.push(0);
        }
        let rva = buf.len() as u32;
        let utf16: Vec<u16> = s.encode_utf16().collect();
        let byte_len = (utf16.len() * 2) as u32;
        buf.extend_from_slice(&byte_len.to_le_bytes());
        for u in utf16 {
            buf.extend_from_slice(&u.to_le_bytes());
        }
        buf.extend_from_slice(&0u16.to_le_bytes()); // trailing UTF-16 NUL
        rva
    }

    fn push_module_record(buf: &mut Vec<u8>, base: u64, size: u32, name_rva: u32) {
        let start = buf.len();
        buf.extend_from_slice(&base.to_le_bytes()); // 0..8 BaseOfImage
        buf.extend_from_slice(&size.to_le_bytes()); // 8..12 SizeOfImage
        buf.extend_from_slice(&0u32.to_le_bytes()); // 12..16 CheckSum
        buf.extend_from_slice(&0u32.to_le_bytes()); // 16..20 TimeDateStamp
        buf.extend_from_slice(&name_rva.to_le_bytes()); // 20..24 ModuleNameRva
        buf.resize(start + 108, 0); // pad remaining MINIDUMP_MODULE fields to 108 bytes
    }

    #[test]
    fn test_rejects_non_dmp_or_nonexistent_paths() {
        assert!(reveal_verified_dump_in_explorer(r"C:\Windows\System32\cmd.exe").is_err());
        assert!(reveal_verified_dump_in_explorer(r"C:\nonexistent\fake.DMP").is_err());
    }

    #[test]
    fn test_parse_synthetic_mdmp_extracts_bugcheck_build_and_third_party_driver() {
        let mut mdmp = Vec::new();

        // 1. MINIDUMP_HEADER (32 bytes)
        let stream_count: u32 = 5;
        let dir_rva: u32 = 32;
        let crash_ts: u32 = 1_730_003_600;
        mdmp.extend_from_slice(&MDMP_SIGNATURE.to_le_bytes()); // 0..4 Magic "MDMP"
        mdmp.extend_from_slice(&0x0000_A793u32.to_le_bytes()); // 4..8 Version
        mdmp.extend_from_slice(&stream_count.to_le_bytes()); // 8..12 NumberOfStreams
        mdmp.extend_from_slice(&dir_rva.to_le_bytes()); // 12..16 StreamDirectoryRva
        mdmp.extend_from_slice(&0u32.to_le_bytes()); // 16..20 CheckSum
        mdmp.extend_from_slice(&crash_ts.to_le_bytes()); // 20..24 TimeDateStamp
        mdmp.extend_from_slice(&0u64.to_le_bytes()); // 24..32 Flags

        // Reserve 5 * 12 = 60 bytes for MINIDUMP_DIRECTORY
        let dir_pos = mdmp.len();
        mdmp.resize(dir_pos + (stream_count as usize) * 12, 0);

        // Stream 0: SystemInfoStream (type = 7, 56 bytes)
        let sysinfo_rva = mdmp.len() as u32;
        mdmp.extend_from_slice(&9u16.to_le_bytes()); // ProcessorArchitecture = AMD64 (9)
        mdmp.extend_from_slice(&0u16.to_le_bytes()); // ProcessorLevel
        mdmp.extend_from_slice(&0u16.to_le_bytes()); // ProcessorRevision
        mdmp.push(16); // NumberOfProcessors
        mdmp.push(1); // ProductType
        mdmp.extend_from_slice(&10u32.to_le_bytes()); // MajorVersion = 10
        mdmp.extend_from_slice(&0u32.to_le_bytes()); // MinorVersion = 0
        mdmp.extend_from_slice(&22631u32.to_le_bytes()); // BuildNumber = 22631
        mdmp.resize((sysinfo_rva as usize) + 56, 0);

        // Stream 1: ExceptionStream (type = 6, 168 bytes) with BugCheck 0x116 (VIDEO_TDR_FAILURE)
        let exc_rva = mdmp.len() as u32;
        mdmp.extend_from_slice(&4u32.to_le_bytes()); // ThreadId
        mdmp.extend_from_slice(&0u32.to_le_bytes()); // __alignment
        mdmp.extend_from_slice(&0x0000_0116u32.to_le_bytes()); // ExceptionCode = 0x116
        mdmp.extend_from_slice(&0u32.to_le_bytes()); // ExceptionFlags
        mdmp.extend_from_slice(&0u64.to_le_bytes()); // ExceptionRecord
        mdmp.extend_from_slice(&0xffff_f800_0420_1000u64.to_le_bytes()); // ExceptionAddress (in ntoskrnl.exe)
        mdmp.extend_from_slice(&4u32.to_le_bytes()); // NumberParameters = 4
        mdmp.extend_from_slice(&0u32.to_le_bytes()); // __unusedAlignment
        mdmp.extend_from_slice(&0xffff_e001_1234_0000u64.to_le_bytes()); // Param1
        mdmp.extend_from_slice(&0xffff_f805_5012_3450u64.to_le_bytes()); // Param2 (inside nvlddmkm.sys!)
        mdmp.extend_from_slice(&0xffff_ffff_c000_009au64.to_le_bytes()); // Param3
        mdmp.extend_from_slice(&0x0000_0000_0000_0004u64.to_le_bytes()); // Param4
        mdmp.resize((exc_rva as usize) + 168, 0);

        // Stream 2: MiscInfoStream (type = 15, 24 bytes)
        let misc_rva = mdmp.len() as u32;
        mdmp.extend_from_slice(&24u32.to_le_bytes()); // SizeOfInfo
        mdmp.extend_from_slice(&0x3u32.to_le_bytes()); // Flags1 = PID | PROCESS_TIMES
        mdmp.extend_from_slice(&4u32.to_le_bytes()); // ProcessId
        mdmp.extend_from_slice(&(crash_ts - 3720).to_le_bytes()); // CreateTime (1h 2m uptime)
        mdmp.extend_from_slice(&0u32.to_le_bytes());
        mdmp.extend_from_slice(&0u32.to_le_bytes());

        // Strings for loaded and unloaded modules
        let ntos_name_rva = push_minidump_string(&mut mdmp, r"\SystemRoot\system32\ntoskrnl.exe");
        let dxg_name_rva =
            push_minidump_string(&mut mdmp, r"\SystemRoot\System32\drivers\dxgkrnl.sys");
        let nv_name_rva =
            push_minidump_string(&mut mdmp, r"\SystemRoot\System32\DriverStore\nvlddmkm.sys");
        let vgk_name_rva = push_minidump_string(&mut mdmp, "vgk.sys");

        while !mdmp.len().is_multiple_of(8) {
            mdmp.push(0);
        }

        // Stream 3: ModuleListStream (type = 4) with ntoskrnl.exe, dxgkrnl.sys, and nvlddmkm.sys
        let mod_rva = mdmp.len() as u32;
        mdmp.extend_from_slice(&3u32.to_le_bytes()); // NumberOfModules = 3
        push_module_record(&mut mdmp, 0xffff_f800_0400_0000, 0x0100_0000, ntos_name_rva);
        push_module_record(&mut mdmp, 0xffff_f802_2000_0000, 0x0040_0000, dxg_name_rva);
        push_module_record(&mut mdmp, 0xffff_f805_5000_0000, 0x0380_0000, nv_name_rva);
        let mod_size = (mdmp.len() as u32) - mod_rva;

        // Stream 4: UnloadedModuleListStream (type = 14) with vgk.sys
        let unl_rva = mdmp.len() as u32;
        mdmp.extend_from_slice(&12u32.to_le_bytes()); // SizeOfHeader = 12
        mdmp.extend_from_slice(&24u32.to_le_bytes()); // SizeOfEntry = 24
        mdmp.extend_from_slice(&1u32.to_le_bytes()); // NumberOfEntries = 1
        mdmp.extend_from_slice(&0xffff_f807_7000_0000u64.to_le_bytes()); // BaseOfImage
        mdmp.extend_from_slice(&0x0010_0000u32.to_le_bytes()); // SizeOfImage
        mdmp.extend_from_slice(&0u32.to_le_bytes()); // CheckSum
        mdmp.extend_from_slice(&0u32.to_le_bytes()); // TimeDateStamp
        mdmp.extend_from_slice(&vgk_name_rva.to_le_bytes()); // ModuleNameRva
        let unl_size = (mdmp.len() as u32) - unl_rva;

        // Raw kernel stack buffer containing frames in ntoskrnl.exe, dxgkrnl.sys, and nvlddmkm.sys
        while !mdmp.len().is_multiple_of(8) {
            mdmp.push(0);
        }
        mdmp.extend_from_slice(&0xffff_f800_0415_0020u64.to_le_bytes()); // ntoskrnl frame
        mdmp.extend_from_slice(&0xffff_f802_2011_0080u64.to_le_bytes()); // dxgkrnl frame
        mdmp.extend_from_slice(&0xffff_f805_5088_99a0u64.to_le_bytes()); // nvlddmkm frame

        // Populate MINIDUMP_DIRECTORY entries
        let write_dir = |buf: &mut [u8], idx: usize, stype: u32, size: u32, rva: u32| {
            let off = dir_pos + idx * 12;
            buf[off..off + 4].copy_from_slice(&stype.to_le_bytes());
            buf[off + 4..off + 8].copy_from_slice(&size.to_le_bytes());
            buf[off + 8..off + 12].copy_from_slice(&rva.to_le_bytes());
        };
        write_dir(&mut mdmp, 0, 7, 56, sysinfo_rva);
        write_dir(&mut mdmp, 1, 6, 168, exc_rva);
        write_dir(&mut mdmp, 2, 15, 24, misc_rva);
        write_dir(&mut mdmp, 3, 4, mod_size, mod_rva);
        write_dir(&mut mdmp, 4, 14, unl_size, unl_rva);

        let parsed = parse_minidump_bytes(&mdmp).expect("synthetic MDMP must parse");
        assert_eq!(parsed.bug_check_code.as_deref(), Some("0x00000116"));
        assert_eq!(parsed.parameters.len(), 4);
        let os_ver = parsed.os_version.expect("OS version extracted");
        assert!(os_ver.contains("Build 22631"), "got os_version: {}", os_ver);
        assert!(os_ver.contains("x64"));
        assert_eq!(parsed.faulting_module.as_deref(), Some("nvlddmkm.sys"));
        assert!(parsed.stack_modules.contains(&"nvlddmkm.sys".to_string()));
        assert!(parsed.stack_modules.contains(&"dxgkrnl.sys".to_string()));
        assert_eq!(parsed.unloaded_modules, vec!["vgk.sys".to_string()]);
        assert_eq!(parsed.system_uptime.as_deref(), Some("1h 2m 0s"));
    }

    #[test]
    fn test_parse_minidump_handles_truncated_and_corrupt_bytes_without_panic() {
        assert!(parse_minidump_bytes(&[]).is_none());
        assert!(parse_minidump_bytes(b"NOT_AN_MDMP_FILE_AT_ALL_1234567890").is_none());

        // Header claiming 999999 streams at out-of-bounds RVA must never panic
        let mut corrupt = vec![0u8; 40];
        corrupt[0..4].copy_from_slice(&MDMP_SIGNATURE.to_le_bytes());
        corrupt[8..12].copy_from_slice(&999_999u32.to_le_bytes());
        corrupt[12..16].copy_from_slice(&0xFFFF_FFF0u32.to_le_bytes());
        let res = parse_minidump_bytes(&corrupt);
        assert!(res.is_some());
        assert!(res.and_then(|r| r.bug_check_code).is_none());
    }
}
