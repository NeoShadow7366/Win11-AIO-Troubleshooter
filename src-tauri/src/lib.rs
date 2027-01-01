mod commands;
mod utils;

use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use sysinfo::System;
use tauri::{
    Manager,
    menu::{MenuBuilder, MenuItemBuilder},
    tray::TrayIconBuilder,
};

// Global flag: whether the app should minimize to tray on close
static CLOSE_TO_TRAY: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_close_to_tray(enabled: bool) {
    CLOSE_TO_TRAY.store(enabled, Ordering::Relaxed);
}

#[tauri::command]
fn get_close_to_tray() -> bool {
    CLOSE_TO_TRAY.load(Ordering::Relaxed)
}

#[tauri::command]
async fn open_log_directory(app: tauri::AppHandle) -> Result<(), String> {
    let log_dir = app.path().app_log_dir().map_err(|e| e.to_string())?;
    if !log_dir.exists() {
        std::fs::create_dir_all(&log_dir).map_err(|e| e.to_string())?;
    }
    let path_str = log_dir.to_string_lossy().to_string();
    crate::commands::admin::open_path_in_explorer(path_str).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(Arc::new(Mutex::new(System::new())))
        .plugin(tauri_plugin_shell::init())
        .plugin(
            tauri_plugin_log::Builder::new()
                .targets([
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Stdout),
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::LogDir { file_name: None }),
                    #[cfg(debug_assertions)]
                    tauri_plugin_log::Target::new(tauri_plugin_log::TargetKind::Webview),
                ])
                .max_file_size(10 * 1024 * 1024) // 10 MB rolling limit
                .rotation_strategy(tauri_plugin_log::RotationStrategy::KeepOne)
                .level(log::LevelFilter::Info)
                .build(),
        )
        .setup(|app| {
            log::info!("AIO Troubleshooter initialized successfully. Version: {}", env!("CARGO_PKG_VERSION"));
            log::info!("Telemetry engine, Win32 registry acceleration, and background monitoring active.");
            // ─── System Tray ───
            let show_item = MenuItemBuilder::with_id("show", "Show Window").build(app)?;
            let quit_item = MenuItemBuilder::with_id("quit", "Quit").build(app)?;

            let menu = MenuBuilder::new(app)
                .item(&show_item)
                .separator()
                .item(&quit_item)
                .build()?;

            let tray_icon = app
                .default_window_icon()
                .ok_or("Missing default window icon")?
                .clone();

            let _tray = TrayIconBuilder::with_id("main")
                .icon(tray_icon)
                .tooltip("AIO Troubleshooter — Loading...")
                .menu(&menu)
                .on_menu_event(|app, event| {
                    match event.id().as_ref() {
                        "show" => {
                            if let Some(window) = app.get_webview_window("main") {
                                let _ = window.show();
                                let _ = window.unminimize();
                                let _ = window.set_focus();
                            }
                        }
                        "quit" => {
                            commands::hardware_health::cleanup_lhm_on_exit();
                            app.exit(0);
                        }
                        _ => {}
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let tauri::tray::TrayIconEvent::Click {
                        button: tauri::tray::MouseButton::Left, ..
                    } = event
                    {
                        if let Some(window) = tray.app_handle().get_webview_window("main") {
                            let _ = window.show();
                            let _ = window.unminimize();
                            let _ = window.set_focus();
                        }
                    }
                })
                .build(app)?;

            // Spawn background task to update tray tooltip with CPU/RAM stats using a dedicated System instance
            // so its 3s cadence never resets get_system_stats()'s CPU delta baseline.
            let app_handle = app.handle().clone();
            std::thread::spawn(move || {
                let mut sys = System::new();
                sys.refresh_cpu_usage();
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    sys.refresh_cpu_usage();
                    sys.refresh_memory();
                    let cpu = sys.global_cpu_usage();
                    let ram_used = sys.used_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
                    let ram_total = sys.total_memory() as f64 / (1024.0 * 1024.0 * 1024.0);
                    let ram_pct = if ram_total > 0.0 {
                        (ram_used / ram_total) * 100.0
                    } else {
                        0.0
                    };

                    let tooltip = format!(
                        "AIO Troubleshooter\nCPU: {:.0}%  |  RAM: {:.1}/{:.0} GB ({:.0}%)",
                        cpu, ram_used, ram_total, ram_pct
                    );

                    if let Some(tray) = app_handle.tray_by_id("main") {
                        let _ = tray.set_tooltip(Some(&tooltip));
                    }
                }
            });

            // ─── Close-to-tray ───
            let window = app
                .get_webview_window("main")
                .ok_or("Main window not found")?;
            let win_clone = window.clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    if CLOSE_TO_TRAY.load(Ordering::Relaxed) {
                        api.prevent_close();
                        let _ = win_clone.hide();
                    } else {
                        commands::hardware_health::cleanup_lhm_on_exit();
                    }
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            // Tray and app settings
            set_close_to_tray,
            get_close_to_tray,
            open_log_directory,
            // System info
            commands::system_info::get_system_stats,
            commands::system_info::get_system_specs,
            commands::system_info::get_last_bios_time,
            commands::system_info::set_external_ip_enabled,
            // Processes
            commands::processes::get_processes,
            commands::processes::get_process_details,
            commands::processes::get_process_icon,
            commands::processes::get_process_icons,
            commands::processes::kill_process,
            commands::processes::kill_process_tree,
            commands::processes::set_process_priority,
            commands::processes::suspend_process,
            commands::processes::resume_process,
            commands::processes::get_process_affinity,
            commands::processes::set_process_affinity,
            commands::processes::set_efficiency_mode,
            commands::processes::get_process_dlls,
            commands::processes::get_file_hash,
            commands::processes::get_process_connections,
            // Users
            commands::users::get_logged_in_users,
            commands::users::sign_out_user,
            commands::users::get_all_local_users,
            // Services
            commands::services::get_services,
            commands::services::start_service,
            commands::services::stop_service,
            commands::services::restart_service,
            commands::services::set_service_start_type,
            commands::services::get_service_insights,
            // Event logs
            commands::event_logs::get_event_logs,
            // App insights
            commands::app_insights::get_app_insights,
            // CLI tools
            commands::cli_tools::run_cli_tool,
            commands::cli_tools::cancel_cli_tool,
            // BSOD analyzer
            commands::bsod_analyzer::get_minidumps,
            commands::bsod_analyzer::get_bsod_history,
            commands::bsod_analyzer::analyze_dump,
            commands::bsod_analyzer::open_dump_file,
            commands::bsod_analyzer::open_dump_folder,
            // Favorites
            commands::favorites::get_favorites,
            commands::favorites::add_favorite,
            commands::favorites::remove_favorite,
            // Crash logs
            commands::crash_logs::get_crash_logs,
            commands::crash_logs::export_all_crash_logs,
            commands::crash_logs::get_event_full_message,
            commands::crash_logs::get_event_detail,
            commands::crash_logs::get_evtx_file_logs,
            commands::crash_logs::list_log_channels,
            commands::crash_logs::open_evtx_dialog,
            commands::crash_logs::query_xpath,
            commands::crash_logs::get_log_properties,
            commands::crash_logs::clear_event_log,
            commands::crash_logs::query_remote_events,
            commands::crash_logs::attach_task_to_event,
            // Admin / utilities
            commands::admin::is_admin,
            commands::admin::relaunch_as_admin,
            commands::admin::open_path_in_explorer,
            commands::admin::open_downloads_folder,
            commands::admin::open_services_msc,
            commands::admin::launch_os_tool,
            // App history
            commands::app_history::get_app_history,
            // ─── V2 Features ───
            commands::hardware_health::get_hardware_health,
            commands::hardware_health::start_lhm,
            commands::hardware_health::stop_lhm,
            commands::health_score::get_health_score,
            commands::startup_manager::get_startup_items,
            commands::startup_manager::toggle_startup_item,
            commands::startup_manager::get_boot_performance,
            commands::network_diagnostics::get_network_interfaces,
            commands::network_diagnostics::enable_adapter,
            commands::network_diagnostics::disable_adapter,
            commands::network_diagnostics::restart_adapter,
            commands::network_diagnostics::renew_adapter_dhcp,
            commands::network_diagnostics::get_adapter_statistics,
            commands::network_diagnostics::get_active_connections,
            commands::network_diagnostics::ping_host,
            commands::network_diagnostics::traceroute_host,
            commands::network_diagnostics::dns_lookup,
            commands::network_diagnostics::get_wifi_info,
            commands::network_diagnostics::get_process_bandwidth,
            commands::network_diagnostics::get_adapter_throughput,
            commands::export::generate_system_report,
            commands::restore_points::get_restore_points,
            commands::restore_points::restore_to_point,
            commands::driver_manager::get_drivers,
            commands::task_scheduler::get_all_scheduled_tasks,
            commands::task_scheduler::toggle_scheduled_task_state,
            commands::task_scheduler::run_scheduled_task,
            commands::installed_programs::get_installed_programs,
            commands::installed_programs::uninstall_program,
            commands::disk_analyzer::scan_directory_sizes,
            commands::disk_analyzer::get_disk_overview,
            commands::disk_analyzer::get_largest_files,
            commands::disk_analyzer::get_file_type_breakdown,
            commands::disk_analyzer::get_disk_health,
            // Disk management (Tier 1 + 2)
            commands::disk_management::get_physical_disks,
            commands::disk_management::rescan_disks,
            commands::disk_management::get_cleanup_targets,
            commands::disk_management::run_cleanup,
            commands::disk_management::get_optimize_status,
            commands::disk_management::run_optimize,
            commands::disk_management::run_error_check,
            commands::disk_management::mount_disk_image,
            commands::disk_management::dismount_disk_image,
            commands::disk_management::change_drive_letter,
            commands::disk_management::format_volume,
            commands::disk_management::get_bitlocker_status,
            commands::disk_management::get_storage_sense_config,
            commands::disk_management::set_storage_sense_enabled,
            commands::disk_management::get_disk_quotas,
            commands::disk_management::get_shadow_copies,
            commands::disk_management::get_full_storage_breakdown,
            commands::firewall::get_firewall_rules,
            commands::firewall::create_firewall_rule,
            commands::firewall::remove_firewall_rule,
            commands::firewall::toggle_firewall_rule,
            commands::windows_update::get_update_history,
            commands::windows_update::check_pending_updates,
            // ─── V3 Features ───
            commands::env_vars::get_env_vars,
            commands::env_vars::set_env_var,
            commands::env_vars::delete_env_var,
            commands::env_vars::export_env_vars,
            commands::hosts_file::get_hosts_entries,
            commands::hosts_file::save_hosts_file,
            commands::hosts_file::import_hosts_blocklist,
            commands::power_plans::get_power_plans,
            commands::power_plans::set_active_power_plan,
            commands::power_plans::get_power_plan_settings,
            commands::power_plans::delete_power_plan,
            commands::registry::get_registry_children,
            commands::registry::get_registry_values,
            commands::registry::set_registry_value,
            commands::registry::delete_registry_value,
            commands::registry::search_registry,
            // ─── Reliability History ───
            commands::reliability_history::get_reliability_records,
            commands::reliability_history::get_stability_index,
            // ─── Crash Investigation ───
            commands::crash_investigation::get_crash_dump_config,
            commands::crash_investigation::get_unexpected_shutdowns,
            commands::crash_investigation::get_wer_reports,
            commands::crash_investigation::get_recent_driver_changes,
            commands::crash_investigation::run_crash_investigation,
            commands::crash_investigation::repair_crash_dump_config,
            // ─── Issue Analysis & Error Intelligence (v2.6) ───
            commands::error_intelligence::lookup_error_code,
            commands::error_intelligence::run_issue_analysis,
            // ─── System Snapshots ───
            commands::system_snapshot::take_snapshot,
            commands::system_snapshot::list_snapshots,
            commands::system_snapshot::delete_snapshot,
            commands::system_snapshot::compare_snapshots,
            // ─── Security Dashboard ───
            commands::security_dashboard::get_security_dashboard,
            commands::security_dashboard::refresh_security_dashboard,
            // ─── Smart Alerts ───
            commands::smart_alerts::check_alerts,
            commands::smart_alerts::get_default_alert_rules,
            // ─── Crash Timeline ───
            commands::crash_timeline::get_crash_timeline,
            // ─── Local AI Diagnostics Hub ───
            commands::ai_diagnostics::detect_local_ai,
            commands::ai_diagnostics::install_ollama,
            commands::ai_diagnostics::start_ollama_service,
            commands::ai_diagnostics::pull_ollama_model,
            commands::ai_diagnostics::cancel_ollama_pull,
            commands::ai_diagnostics::run_ai_diagnostic_scan,
            commands::ai_diagnostics::cancel_ai_diagnostic_scan,
            commands::ai_diagnostics::ask_ai_followup,
            commands::ai_diagnostics::get_ai_scan_history,
            commands::ai_diagnostics::get_ai_scan_report,
            commands::ai_diagnostics::clear_ai_history,
            commands::ai_diagnostics::get_muted_patterns,
            commands::ai_diagnostics::mute_ai_pattern,
            commands::ai_diagnostics::unmute_ai_pattern,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
