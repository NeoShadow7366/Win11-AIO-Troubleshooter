use serde::Serialize;
use std::sync::atomic::{AtomicU32, Ordering};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;

use crate::utils::powershell::{powershell_exe, system32_exe};

static RUNNING_CLI_PID: AtomicU32 = AtomicU32::new(0);

const DISK_CLEANUP_SCRIPT: &str = r#"
Write-Host '=== AIO Deterministic Disk Cleanup ==='
Write-Host ''

function Invoke-SafeCleanupTarget {
    param(
        [string]$Label,
        [string]$TargetDir,
        [string]$FileFilter = ''
    )
    if ([string]::IsNullOrWhiteSpace($TargetDir) -or -not (Test-Path -LiteralPath $TargetDir)) {
        Write-Host ("[SKIP] {0}: 0.00 MB freed (path not found)" -f $Label)
        return [long]0
    }

    if ($FileFilter) {
        $before = [long]((Get-ChildItem -LiteralPath $TargetDir -Filter $FileFilter -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum)
        Get-ChildItem -LiteralPath $TargetDir -Filter $FileFilter -File -Force -ErrorAction SilentlyContinue |
            ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
        $after = [long]((Get-ChildItem -LiteralPath $TargetDir -Filter $FileFilter -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum)
    } else {
        $before = [long]((Get-ChildItem -LiteralPath $TargetDir -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum)
        Get-ChildItem -LiteralPath $TargetDir -Force -ErrorAction SilentlyContinue |
            Where-Object { -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) } |
            ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
        $after = [long]((Get-ChildItem -LiteralPath $TargetDir -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum)
    }

    $freedBytes = [Math]::Max([long]0, ($before - $after))
    $freedMB = [Math]::Round($freedBytes / 1MB, 2)
    Write-Host ("[OK]   {0}: freed {1:N2} MB" -f $Label, $freedMB)
    return $freedBytes
}

$totalBytes = [long]0
$totalBytes += Invoke-SafeCleanupTarget -Label 'User Temp (%TEMP%)' -TargetDir $env:TEMP
$winTemp = if ($env:SystemRoot) { Join-Path $env:SystemRoot 'Temp' } else { 'C:\Windows\Temp' }
$totalBytes += Invoke-SafeCleanupTarget -Label 'Windows Temp (C:\Windows\Temp)' -TargetDir $winTemp
$explorerCache = Join-Path $env:LOCALAPPDATA 'Microsoft\Windows\Explorer'
$totalBytes += Invoke-SafeCleanupTarget -Label 'Explorer Thumbnail Cache (thumbcache_*.db)' -TargetDir $explorerCache -FileFilter 'thumbcache_*.db'
$werArchive = Join-Path $env:ProgramData 'Microsoft\Windows\WER\ReportArchive'
$totalBytes += Invoke-SafeCleanupTarget -Label 'WER ReportArchive' -TargetDir $werArchive
$werQueue = Join-Path $env:ProgramData 'Microsoft\Windows\WER\ReportQueue'
$totalBytes += Invoke-SafeCleanupTarget -Label 'WER ReportQueue' -TargetDir $werQueue

$totalMB = [Math]::Round($totalBytes / 1MB, 2)
Write-Host ''
Write-Host ("Total space reclaimed: {0:N2} MB" -f $totalMB)
"#;

/// Typed streaming output sent to the frontend via Tauri Channel.
#[derive(Clone, Serialize)]
#[serde(tag = "type")]
#[allow(dead_code)]
pub enum CliOutput {
    Stdout { line: String },
    Stderr { line: String },
    Complete { exit_code: i32 },
    Error { message: String },
}

/// Maps a tool_id to the actual system command to execute.
fn get_tool_command(tool_id: &str) -> Option<(&str, Vec<&str>)> {
    match tool_id {
        // ─── System Repair ───
        "sfc" => Some(("cmd", vec!["/C", "sfc", "/scannow"])),
        "dism" => Some((
            "cmd",
            vec!["/C", "DISM", "/Online", "/Cleanup-Image", "/RestoreHealth"],
        )),
        "chkdsk" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "Write-Host 'Running Check Disk on C: drive...'; Write-Host 'If the drive is in use, it will be scheduled for next restart.'; Write-Host ''; $proc = Start-Process -FilePath 'chkdsk.exe' -ArgumentList 'C:', '/f' -NoNewWindow -PassThru -Wait -RedirectStandardInput (New-Item -Path $env:TEMP\\chkdsk_input.txt -Value 'Y' -Force).FullName 2>&1; Write-Host ''; Write-Host 'Check Disk complete. If scheduled, it will run on next restart.'"],
        )),
        "component_cleanup" => Some((
            "cmd",
            vec!["/C", "DISM", "/Online", "/Cleanup-Image", "/StartComponentCleanup"],
        )),
        "restore_point" => Some((
            "powershell",
            vec!["-NoProfile", "-Command", "Checkpoint-Computer -Description 'AIO-Troubleshooter' -RestorePointType MODIFY_SETTINGS"],
        )),

        // ─── Network ───
        "flush_dns" => Some(("cmd", vec!["/C", "ipconfig", "/flushdns"])),
        "reset_network" => Some(("cmd", vec!["/C", "netsh", "winsock", "reset"])),
        "reset_ip" => Some(("cmd", vec!["/C", "netsh", "int", "ip", "reset"])),
        "release_renew" => Some((
            "cmd",
            vec!["/C", "ipconfig", "/release", "&", "ipconfig", "/renew"],
        )),
        "restart_adapters" => Some((
            "powershell",
            vec!["-NoProfile", "-Command", "Get-NetAdapter | Restart-NetAdapter -Confirm:$false"],
        )),
        "display_dns" => Some(("cmd", vec!["/C", "ipconfig", "/displaydns"])),

        // ─── Performance ───
        "disk_cleanup" => Some((
            "powershell",
            vec!["-NoProfile", "-NonInteractive", "-Command", DISK_CLEANUP_SCRIPT],
        )),
        "empty_recycle" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "$shell = New-Object -ComObject Shell.Application; $bin = $shell.Namespace(0xA); $count = $bin.Items().Count; $size = ($bin.Items() | Measure-Object -Property Size -Sum -ErrorAction SilentlyContinue).Sum; if ($count -eq 0) { Write-Host 'Recycle Bin is already empty.' } else { Write-Host \"Recycle Bin contains $count item(s)\"; Clear-RecycleBin -Force -ErrorAction SilentlyContinue; if ($?) { $freed = [math]::Round($size / 1MB, 2); Write-Host \"Recycle Bin emptied. Freed approximately $freed MB.\" } else { Write-Host 'Failed to empty Recycle Bin.' } }"],
        )),
        "clear_temp" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "Write-Host 'Clearing temp files...'; $before = (Get-ChildItem -LiteralPath $env:TEMP -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum; Get-ChildItem -LiteralPath $env:TEMP -Force -ErrorAction SilentlyContinue | Where-Object { -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }; $after = (Get-ChildItem -LiteralPath $env:TEMP -Recurse -File -Force -ErrorAction SilentlyContinue | Measure-Object -Property Length -Sum).Sum; $freed = [math]::Round(($before - $after) / 1MB, 2); Write-Host \"Freed $freed MB from temp folder.\""],
        )),
        "defrag" => Some(("cmd", vec!["/C", "defrag", "C:", "/U", "/V"])),
        "power_report" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "$report = \"$env:USERPROFILE\\Desktop\\energy-report.html\"; powercfg /energy /output $report; Write-Host \"Energy report saved to: $report\"; Start-Process $report"],
        )),
        "clear_wucache" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "Stop-Service wuauserv -Force -ErrorAction SilentlyContinue; Stop-Service bits -Force -ErrorAction SilentlyContinue; $wuDir = 'C:\\Windows\\SoftwareDistribution\\Download'; if (Test-Path -LiteralPath $wuDir) { Get-ChildItem -LiteralPath $wuDir -Force -ErrorAction SilentlyContinue | Where-Object { -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Recurse -Force -ErrorAction SilentlyContinue } }; Start-Service wuauserv; Start-Service bits; Write-Host 'Windows Update cache cleared and services restarted.'"],
        )),

        // ─── Security & Policy ───
        "gpupdate" => Some(("cmd", vec!["/C", "gpupdate", "/force"])),
        "defender_scan" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "Write-Host 'Starting Windows Defender Quick Scan...'; Start-MpScan -ScanType QuickScan; Write-Host 'Quick Scan initiated. Check Windows Security for results.'"],
        )),
        "clear_creds" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "Write-Host 'Listing cached credentials:'; cmdkey /list; Write-Host ''; Write-Host 'To remove a specific credential, use: cmdkey /delete:<target>'"],
        )),

        // ─── Diagnostics ───
        "systeminfo" => Some(("cmd", vec!["/C", "systeminfo"])),
        "battery_report" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "$report = \"$env:USERPROFILE\\Desktop\\battery-report.html\"; powercfg /batteryreport /output $report; Write-Host \"Battery report saved to: $report\"; Start-Process $report"],
        )),
        "wifi_report" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "netsh wlan show wlanreport; $report = 'C:\\ProgramData\\Microsoft\\Windows\\WlanReport\\wlan-report-latest.html'; if (Test-Path $report) { Write-Host \"WiFi report generated at: $report\"; Start-Process $report } else { Write-Host 'Report generation failed or WiFi not available.' }"],
        )),
        "dxdiag" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "$report = \"$env:USERPROFILE\\Desktop\\dxdiag-report.txt\"; Write-Host 'Running DirectX Diagnostics...'; dxdiag /t $report; Start-Sleep -Seconds 8; if (Test-Path $report) { Write-Host \"DxDiag report saved to: $report\"; Get-Content $report | Select-Object -First 30 } else { Write-Host 'Report not generated yet. Check Desktop in a few seconds.' }"],
        )),
        "mem_diag" => Some((
            "powershell",
            vec!["-NoProfile", "-Command",
                 "Write-Host 'Scheduling Windows Memory Diagnostic...'; Write-Host 'Your computer will restart to run the memory test.'; Write-Host 'Save all work before proceeding.'; mdsched.exe"],
        )),
        _ => None,
    }
}

/// Runs a CLI diagnostic tool and streams its output line-by-line to the frontend
/// via a Tauri Channel. This allows the UI to display real-time progress.
#[tauri::command]
pub async fn run_cli_tool(
    tool_id: String,
    on_output: tauri::ipc::Channel<CliOutput>,
) -> Result<(), String> {
    let (program, args) = get_tool_command(&tool_id)
        .ok_or_else(|| format!("Unknown tool_id: '{}'. Valid IDs: sfc, dism, flush_dns, reset_network, chkdsk, gpupdate, disk_cleanup, reset_ip", tool_id))?;

    let resolved_program = match program {
        "cmd" => system32_exe("cmd.exe"),
        "powershell" => powershell_exe(),
        other => std::path::PathBuf::from(other),
    };

    let mut child = Command::new(resolved_program)
        .args(&args)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .kill_on_drop(true)
        .creation_flags(0x08000000) // CREATE_NO_WINDOW - prevent cmd window flashing
        .spawn()
        .map_err(|e| format!("Failed to spawn '{}': {}", tool_id, e))?;

    let spawned_pid = child.id().unwrap_or(0);
    if spawned_pid != 0 {
        let _ = RUNNING_CLI_PID.compare_exchange(
            0,
            spawned_pid,
            Ordering::SeqCst,
            Ordering::SeqCst,
        );
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed to capture stdout".to_string())?;
    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "Failed to capture stderr".to_string())?;

    let on_output_stdout = on_output.clone();
    let on_output_stderr = on_output.clone();

    // Spawn a task to read stdout line-by-line
    let stdout_handle = tokio::spawn(async move {
        let reader = BufReader::new(stdout);
        let mut lines = reader.lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = on_output_stdout.send(CliOutput::Stdout { line });
        }
    });

    // Spawn a task to read stderr line-by-line
    let stderr_handle = tokio::spawn(async move {
        let reader = BufReader::new(stderr);
        let mut lines = reader.lines();
        while let Ok(Some(line)) = lines.next_line().await {
            let _ = on_output_stderr.send(CliOutput::Stderr { line });
        }
    });

    // Wait for the child process to exit
    let wait_res = child.wait().await;
    if spawned_pid != 0 {
        let _ = RUNNING_CLI_PID.compare_exchange(
            spawned_pid,
            0,
            Ordering::SeqCst,
            Ordering::SeqCst,
        );
    }
    let status = wait_res.map_err(|e| format!("Failed to wait for process: {}", e))?;

    // Ensure we've finished reading all output
    let _ = stdout_handle.await;
    let _ = stderr_handle.await;

    // Send completion event
    let exit_code = status.code().unwrap_or(-1);
    on_output
        .send(CliOutput::Complete { exit_code })
        .map_err(|e| format!("Failed to send completion event: {}", e))?;

    Ok(())
}

/// Terminates the currently running CLI tool process tree (if any).
#[tauri::command]
pub async fn cancel_cli_tool() -> Result<String, String> {
    let pid = RUNNING_CLI_PID.swap(0, Ordering::SeqCst);
    if pid == 0 {
        return Ok("No active CLI tool is running.".to_string());
    }

    let status = Command::new(system32_exe("taskkill.exe"))
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .creation_flags(0x08000000)
        .status()
        .await
        .map_err(|e| format!("Failed to invoke taskkill: {}", e))?;

    if status.success() {
        Ok(format!("Stopped running tool (PID {}).", pid))
    } else {
        Ok(format!("Cancellation requested for PID {}.", pid))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_disk_cleanup_uses_deterministic_ps_script() {
        let (prog, args) = get_tool_command("disk_cleanup").expect("disk_cleanup registered");
        assert_eq!(prog, "powershell");
        let joined = args.join(" ");
        assert!(!joined.contains("cleanmgr"));
        assert!(joined.contains("thumbcache_*.db"));
        assert!(joined.contains("ReportArchive"));
        assert!(joined.contains("ReportQueue"));
        assert!(joined.contains("Total space reclaimed"));
    }
}
