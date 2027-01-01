pub mod admin;
pub mod ai_diagnostics;
pub mod app_history;
pub mod app_insights;
pub mod bsod_analyzer;
pub mod cli_tools;
pub mod crash_investigation;
pub mod crash_logs;
#[allow(
    clippy::empty_line_after_doc_comments,
    clippy::let_and_return,
    clippy::manual_is_multiple_of,
    clippy::useless_format,
    clippy::manual_clamp
)]
pub mod crash_timeline;
pub mod disk_analyzer;
pub mod disk_management;
pub mod driver_manager;
pub mod env_vars;
pub mod error_intelligence;
pub mod event_logs;
pub mod export;
pub mod favorites;
pub mod firewall;
pub mod hardware_health;
#[allow(clippy::vec_init_then_push)]
pub mod health_score;
pub mod hosts_file;
pub mod installed_programs;
pub mod network_diagnostics;
pub mod power_plans;
pub mod processes;
pub mod registry;
pub mod reliability_history;
pub mod restore_points;
#[allow(clippy::collapsible_match)]
pub mod security_dashboard;
pub mod services;
#[allow(
    clippy::empty_line_after_doc_comments,
    clippy::unnecessary_filter_map,
    clippy::collapsible_match
)]
pub mod smart_alerts;
pub mod startup_manager;
pub mod system_info;
pub mod system_snapshot;
pub mod task_scheduler;
pub mod users;
pub mod windows_update;
