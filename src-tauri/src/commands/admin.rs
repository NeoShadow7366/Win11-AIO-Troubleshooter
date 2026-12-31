use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::Command;

use crate::utils::powershell::{run_powershell, run_powershell_env};

fn explorer_exe() -> PathBuf {
    let sys_root = std::env::var("SystemRoot")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| r"C:\Windows".to_string());
    let candidate = PathBuf::from(sys_root).join("explorer.exe");
    if candidate.exists() {
        candidate
    } else {
        PathBuf::from("explorer.exe")
    }
}

fn validate_explorer_path(path: &str) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Path cannot be empty.".to_string());
    }
    if trimmed.contains('"') || trimmed.chars().any(|c| c.is_control()) {
        return Err("Path contains disallowed characters.".to_string());
    }
    Ok(())
}

const TOKEN_QUERY: u32 = 0x0008;
const TOKEN_ELEVATION_CLASS: i32 = 20;

#[repr(C)]
struct TokenElevation {
    token_is_elevated: u32,
}

#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> isize;
    fn CloseHandle(hObject: isize) -> i32;
}

#[link(name = "advapi32")]
extern "system" {
    fn OpenProcessToken(
        ProcessHandle: isize,
        DesiredAccess: u32,
        TokenHandle: *mut isize,
    ) -> i32;
    fn GetTokenInformation(
        TokenHandle: isize,
        TokenInformationClass: i32,
        TokenInformation: *mut core::ffi::c_void,
        TokenInformationLength: u32,
        ReturnLength: *mut u32,
    ) -> i32;
}

struct TokenHandle(isize);

impl Drop for TokenHandle {
    fn drop(&mut self) {
        if self.0 != 0 {
            unsafe {
                let _ = CloseHandle(self.0);
            }
        }
    }
}

/// Check if the current process is running with administrator privileges via Win32 TokenElevation.
#[tauri::command]
pub async fn is_admin() -> Result<bool, String> {
    tokio::task::spawn_blocking(|| {
        let mut raw_token: isize = 0;
        let ok = unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut raw_token) };
        if ok == 0 || raw_token == 0 {
            return Err("Failed to open current process token.".to_string());
        }
        let token = TokenHandle(raw_token);

        let mut elevation = TokenElevation {
            token_is_elevated: 0,
        };
        let mut return_len: u32 = 0;
        let info_ok = unsafe {
            GetTokenInformation(
                token.0,
                TOKEN_ELEVATION_CLASS,
                (&mut elevation as *mut TokenElevation).cast::<core::ffi::c_void>(),
                std::mem::size_of::<TokenElevation>() as u32,
                &mut return_len,
            )
        };
        if info_ok == 0 {
            return Err("Failed to query process token elevation.".to_string());
        }
        Ok(elevation.token_is_elevated != 0)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Relaunch the application as administrator using runas verb.
/// Returns Ok if the elevated process was launched successfully, then exits
/// the current unprivileged instance (including its tray icon) shortly after.
#[tauri::command]
pub async fn relaunch_as_admin(app: tauri::AppHandle) -> Result<(), String> {
    tokio::task::spawn_blocking(|| {
        let exe_path = std::env::current_exe()
            .map_err(|e| format!("Failed to get exe path: {}", e))?;
        let exe_str = exe_path.to_string_lossy().to_string();

        // Use Start-Process with -Verb RunAs to elevate via ShellExecuteEx (detached via UAC broker).
        let script = r#"
            $p = Start-Process -FilePath $env:AIO_EXE_PATH -Verb RunAs -PassThru -ErrorAction Stop
            if ($p) {
                Write-Host "Launched PID: $($p.Id)"
            } else {
                throw 'Failed to launch elevated process'
            }
        "#;
        run_powershell_env(script, &[("AIO_EXE_PATH", &exe_str)])?;
        Ok::<(), String>(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))??;

    // Allow the IPC response to flush to the frontend, then exit this non-admin process & tray icon.
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(400));
        app.exit(0);
    });

    Ok(())
}

/// Open a folder or file path in Windows Explorer.
/// If the path is a directory, opens it. If it's a file, opens the containing folder and selects it.
#[tauri::command]
pub async fn open_path_in_explorer(path: String) -> Result<(), String> {
    validate_explorer_path(&path)?;
    tokio::task::spawn_blocking(move || {
        let is_dir = std::path::Path::new(&path).is_dir();
        let mut cmd = Command::new(explorer_exe());
        if is_dir {
            cmd.arg(&path);
        } else {
            cmd.raw_arg(format!("/select,\"{}\"", path));
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to launch Explorer: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Open the user's Downloads folder in Windows Explorer.
#[tauri::command]
pub async fn open_downloads_folder() -> Result<(), String> {
    tokio::task::spawn_blocking(|| {
        let user_profile = std::env::var("USERPROFILE")
            .map_err(|_| "Could not determine user profile directory".to_string())?;
        let downloads = PathBuf::from(user_profile).join("Downloads");

        Command::new(explorer_exe())
            .arg(&downloads)
            .spawn()
            .map_err(|e| format!("Failed to launch Explorer: {}", e))?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Open the Windows Services management console (services.msc).
#[tauri::command]
pub async fn open_services_msc() -> Result<(), String> {
    tokio::task::spawn_blocking(|| {
        run_powershell("Start-Process 'services.msc'")?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Maps an OS tool ID to the Start-Process target string.
fn get_os_tool_command(tool_id: &str) -> Option<&'static str> {
    match tool_id {
        // ─── System Information ───
        "msinfo32"          => Some("msinfo32.exe"),
        "dxdiag"            => Some("dxdiag.exe"),
        "msconfig"          => Some("msconfig.exe"),
        "resmon"            => Some("resmon.exe"),
        "perfmon"           => Some("perfmon.exe"),
        "taskmgr"           => Some("taskmgr.exe"),
        "devmgmt"           => Some("devmgmt.msc"),
        // ─── System Repair & Maintenance ───
        "cleanmgr"          => Some("cleanmgr.exe"),
        "dfrgui"            => Some("dfrgui.exe"),
        "mdsched"           => Some("mdsched.exe"),
        "perfmon_rel"       => Some("perfmon"),
        "rstrui"            => Some("rstrui.exe"),
        "winupdate"         => Some("ms-settings:windowsupdate"),
        // ─── Network ───
        "ncpa"              => Some("ncpa.cpl"),
        "wf_msc"            => Some("wf.msc"),
        "inetcpl"           => Some("inetcpl.cpl"),
        "net_diag"          => Some("msdt.exe"),
        // ─── Security & Policy ───
        "secpol"            => Some("secpol.msc"),
        "gpedit"            => Some("gpedit.msc"),
        "certmgr"           => Some("certmgr.msc"),
        "windefender"       => Some("windowsdefender:"),
        "uac_settings"      => Some("UserAccountControlSettings.exe"),
        "credmgr"           => Some("control"),
        "bitlocker"         => Some("control"),
        // ─── Events & Diagnostics ───
        "eventvwr"          => Some("eventvwr.msc"),
        "psr"               => Some("psr.exe"),
        "wercon"            => Some("wercon.exe"),
        // ─── Administration ───
        "compmgmt"          => Some("compmgmt.msc"),
        "services_msc"      => Some("services.msc"),
        "taskschd"          => Some("taskschd.msc"),
        "regedit"           => Some("regedit.exe"),
        "diskmgmt"          => Some("diskmgmt.msc"),
        "dcomcnfg"          => Some("dcomcnfg.exe"),
        "lusrmgr"           => Some("lusrmgr.msc"),
        _                   => None,
    }
}

/// Launch a built-in Windows OS tool by ID.
/// The tool opens in its own window (fire-and-forget).
/// Windows handles UAC elevation automatically for tools that require it.
#[tauri::command]
pub async fn launch_os_tool(tool_id: String) -> Result<(), String> {
    let target = get_os_tool_command(&tool_id)
        .ok_or_else(|| format!("Unknown OS tool ID: '{}'", tool_id))?;

    let script = match tool_id.as_str() {
        // credmgr needs an argument
        "credmgr" => "Start-Process 'control' -ArgumentList '/name Microsoft.CredentialManager'".to_string(),
        // BitLocker control panel
        "bitlocker" => "Start-Process 'control' -ArgumentList '/name Microsoft.BitLockerDriveEncryption'".to_string(),
        // perfmon /rel for Reliability Monitor
        "perfmon_rel" => "Start-Process 'perfmon' -ArgumentList '/rel'".to_string(),
        // msdt for network diagnostics
        "net_diag" => "Start-Process 'msdt.exe' -ArgumentList '-id NetworkDiagnosticsNetworkAdapter'".to_string(),
        // URI schemes (ms-settings, windowsdefender)
        "winupdate" | "windefender" => format!("Start-Process '{}'", target),
        _ => format!("Start-Process '{}'", target),
    };

    tokio::task::spawn_blocking(move || {
        run_powershell(&script)?;
        Ok(())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_explorer_path() {
        assert!(validate_explorer_path(r"C:\Windows\System32\notepad.exe").is_ok());
        assert!(validate_explorer_path(r"C:\Users\Alice\O’Reilly\file.txt").is_ok());
        assert!(validate_explorer_path("").is_err());
        assert!(validate_explorer_path("   ").is_err());
        assert!(validate_explorer_path("C:\\test\"quote").is_err());
        assert!(validate_explorer_path("C:\\test\nline").is_err());
        assert!(validate_explorer_path("C:\\test\rline").is_err());
        assert!(validate_explorer_path("C:\\test\0null").is_err());
    }

    #[tokio::test]
    async fn test_is_admin_native_token_check() {
        let res = is_admin().await;
        assert!(res.is_ok(), "native is_admin failed: {:?}", res);
    }
}
