use crate::utils::powershell::run_powershell;

/// Check if the current process is running with administrator privileges.
#[tauri::command]
pub async fn is_admin() -> Result<bool, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
            $principal = New-Object Security.Principal.WindowsPrincipal($identity)
            $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
        "#;
        let result = run_powershell(script)?;
        Ok(result.trim().eq_ignore_ascii_case("true"))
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
        let exe_str = exe_path.to_string_lossy().replace('\'', "''");

        // Use Start-Process with -Verb RunAs to elevate via ShellExecuteEx (detached via UAC broker).
        let script = format!(
            r#"
            $p = Start-Process -FilePath '{}' -Verb RunAs -PassThru -ErrorAction Stop
            if ($p) {{
                Write-Host "Launched PID: $($p.Id)"
            }} else {{
                throw 'Failed to launch elevated process'
            }}
            "#,
            exe_str
        );
        run_powershell(&script)?;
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
    tokio::task::spawn_blocking(move || {
        let sanitized = path.replace('\'', "''");
        let is_dir = std::path::Path::new(&path).is_dir();

        let script = if is_dir {
            format!(r#"explorer.exe '{}'"#, sanitized)
        } else {
            format!(r#"explorer.exe /select,'{}'"#, sanitized)
        };
        run_powershell(&script)?;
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
        let downloads = std::path::PathBuf::from(user_profile).join("Downloads");

        let sanitized = downloads.to_string_lossy().replace('\'', "''");
        let script = format!(r#"explorer.exe '{}'"#, sanitized);
        run_powershell(&script)?;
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
