use serde::Serialize;

use crate::utils::powershell::{
    parse_powershell_json, reject_ps_wildcards, run_powershell, run_powershell_env,
};

#[derive(Debug, Serialize, Clone)]
pub struct ScheduledTaskInfo {
    pub task_name: String,
    pub task_path: String,
    pub state: String,
    pub description: String,
    pub author: String,
    pub trigger_type: String,
    pub next_run_time: String,
    pub last_run_time: String,
    pub last_result: u32,
    pub command: String,
}

fn is_protected_windows_task_path(task_path: &str) -> bool {
    let mut normalized = task_path.trim().replace('/', "\\").to_ascii_lowercase();
    if !normalized.starts_with('\\') {
        normalized.insert(0, '\\');
    }
    normalized == r"\microsoft\windows" || normalized.starts_with(r"\microsoft\windows\")
}

/// List all scheduled tasks with details.
#[tauri::command]
pub async fn get_all_scheduled_tasks() -> Result<Vec<ScheduledTaskInfo>, String> {
    tokio::task::spawn_blocking(|| {
        let script = r#"
            try {
                $tasks = Get-ScheduledTask -ErrorAction Stop | ForEach-Object {
                    $info = $_ | Get-ScheduledTaskInfo -ErrorAction SilentlyContinue
                    $trigger = ""
                    if ($_.Triggers.Count -gt 0) {
                        $trigClass = $_.Triggers[0].CimClass.CimClassName
                        $trigger = switch -Wildcard ($trigClass) {
                            '*Logon*'        { "At Logon" }
                            '*Boot*'         { "At Startup" }
                            '*Daily*'        { "Daily" }
                            '*Weekly*'       { "Weekly" }
                            '*Monthly*'      { "Monthly" }
                            '*Idle*'         { "On Idle" }
                            '*Registration*' { "On Registration" }
                            '*Event*'        { "On Event" }
                            '*Time*'         { "One Time" }
                            default          { $trigClass -replace 'MSFT_Task','' -replace 'Trigger','' }
                        }
                    }

                    $cmd = ""
                    if ($_.Actions.Count -gt 0) {
                        $action = $_.Actions[0]
                        $cmd = if ($action.Execute) { $action.Execute } else { "" }
                        if ($action.Arguments) { $cmd += " " + $action.Arguments }
                    }

                    $nextRun = ""
                    $lastRun = ""
                    $lastResult = 0
                    if ($info) {
                        if ($info.NextRunTime -and $info.NextRunTime -ne [datetime]::MinValue) {
                            $nextRun = $info.NextRunTime.ToString("yyyy-MM-ddTHH:mm:ss")
                        }
                        if ($info.LastRunTime -and $info.LastRunTime.Year -gt 1999) {
                            $lastRun = $info.LastRunTime.ToString("yyyy-MM-ddTHH:mm:ss")
                        }
                        $lastResult = $info.LastTaskResult
                    }

                    [PSCustomObject]@{
                        TaskName    = $_.TaskName
                        TaskPath    = $_.TaskPath
                        State       = [string]$_.State
                        Description = if ($_.Description) { $_.Description.Substring(0, [Math]::Min(200, $_.Description.Length)) } else { "" }
                        Author      = if ($_.Author) { $_.Author } else { "" }
                        TriggerType = $trigger
                        NextRunTime = $nextRun
                        LastRunTime = $lastRun
                        LastResult  = $lastResult
                        Command     = $cmd
                    }
                }
                $tasks | ConvertTo-Json -Depth 3 -Compress
            } catch {
                "[]"
            }
        "#;

        let output =
            run_powershell(script).map_err(|e| format!("Failed to get scheduled tasks: {}", e))?;
        let trimmed = output.trim();

        if trimmed.is_empty() || trimmed == "[]" || trimmed == "null" {
            return Ok(Vec::new());
        }

        let arr: Vec<serde_json::Value> = parse_powershell_json(trimmed)?;

        let mut tasks = Vec::new();
        for item in &arr {
            tasks.push(ScheduledTaskInfo {
                task_name: item["TaskName"].as_str().unwrap_or("").to_string(),
                task_path: item["TaskPath"].as_str().unwrap_or("\\").to_string(),
                state: item["State"].as_str().unwrap_or("Unknown").to_string(),
                description: item["Description"].as_str().unwrap_or("").to_string(),
                author: item["Author"].as_str().unwrap_or("").to_string(),
                trigger_type: item["TriggerType"].as_str().unwrap_or("").to_string(),
                next_run_time: item["NextRunTime"].as_str().unwrap_or("").to_string(),
                last_run_time: item["LastRunTime"].as_str().unwrap_or("").to_string(),
                last_result: item["LastResult"].as_u64().unwrap_or(0) as u32,
                command: item["Command"].as_str().unwrap_or("").to_string(),
            });
        }

        Ok(tasks)
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Enable or disable a scheduled task.
#[tauri::command]
pub async fn toggle_scheduled_task_state(
    task_name: String,
    task_path: String,
    enable: bool,
) -> Result<(), String> {
    reject_ps_wildcards(&task_name, "Task name")?;
    reject_ps_wildcards(&task_path, "Task path")?;
    if !enable && is_protected_windows_task_path(&task_path) {
        return Err(format!(
            "Refusing to disable protected Windows system scheduled task '{}{}'.",
            task_path, task_name
        ));
    }

    let script = if enable {
        r#"Enable-ScheduledTask -TaskName $env:AIO_TASK_NAME -TaskPath $env:AIO_TASK_PATH -ErrorAction Stop | Out-Null"#
    } else {
        r#"Disable-ScheduledTask -TaskName $env:AIO_TASK_NAME -TaskPath $env:AIO_TASK_PATH -ErrorAction Stop | Out-Null"#
    };

    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            script,
            &[("AIO_TASK_NAME", &task_name), ("AIO_TASK_PATH", &task_path)],
        )
        .map(|_| ())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

/// Run a scheduled task immediately.
#[tauri::command]
pub async fn run_scheduled_task(task_name: String, task_path: String) -> Result<(), String> {
    reject_ps_wildcards(&task_name, "Task name")?;
    reject_ps_wildcards(&task_path, "Task path")?;

    tokio::task::spawn_blocking(move || {
        run_powershell_env(
            r#"Start-ScheduledTask -TaskName $env:AIO_TASK_NAME -TaskPath $env:AIO_TASK_PATH -ErrorAction Stop"#,
            &[("AIO_TASK_NAME", &task_name), ("AIO_TASK_PATH", &task_path)],
        )
        .map(|_| ())
    })
    .await
    .map_err(|e| format!("Task join error: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_protected_windows_task_path_detection() {
        assert!(is_protected_windows_task_path(r"\Microsoft\Windows\Defrag\"));
        assert!(is_protected_windows_task_path(r"Microsoft\Windows\Defrag\"));
        assert!(is_protected_windows_task_path(r"\microsoft\windows\WindowsUpdate\"));
        assert!(is_protected_windows_task_path(r"/Microsoft/Windows/Time Synchronization/"));
        assert!(!is_protected_windows_task_path(r"\"));
        assert!(!is_protected_windows_task_path(r"\GoogleSystem\GoogleUpdater\"));
    }

    #[tokio::test]
    async fn test_blocks_disabling_windows_system_task() {
        let err = toggle_scheduled_task_state(
            "ScheduledDefrag".to_string(),
            r"\Microsoft\Windows\Defrag\".to_string(),
            false,
        )
        .await;
        assert!(err.is_err());

        let err_no_leading = toggle_scheduled_task_state(
            "ScheduledDefrag".to_string(),
            r"Microsoft\Windows\Defrag\".to_string(),
            false,
        )
        .await;
        assert!(err_no_leading.is_err());

        assert!(toggle_scheduled_task_state("*".to_string(), r"\".to_string(), false).await.is_err());
        assert!(toggle_scheduled_task_state("Task".to_string(), r"\*".to_string(), false).await.is_err());
        assert!(run_scheduled_task("Task?".to_string(), r"\".to_string()).await.is_err());
    }
}
