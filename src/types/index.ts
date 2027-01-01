// ─── System ───

export interface DiskInfo {
  name: string;
  mount_point: string;
  disk_type: string;
  file_system: string;
  total: number;
  used: number;
}

export interface SystemStats {
  cpu_usage: number;
  per_core_usage: number[];
  ram_used: number;
  ram_total: number;
  disk_used: number;
  disk_total: number;
  disks: DiskInfo[];
  internal_ip: string;
  external_ip: string;
  net_rx_bytes: number;
  net_tx_bytes: number;
  gpu_usage: number | null;
  gpu_memory_used: number | null;
  gpu_memory_total: number | null;
  cpu_speed_mhz: number | null;
  disk_read_bytes: number;
  disk_write_bytes: number;
  ram_available: number;
  swap_used: number;
  swap_total: number;
  ram_cached: number | null;
  ram_committed: number | null;
  ram_commit_limit: number | null;
  ram_paged_pool: number | null;
  ram_non_paged_pool: number | null;
}

export interface SystemSpecs {
  os_version: string;
  cpu_name: string;
  gpu_name: string;
  uptime: string;
  hostname: string;
}

// ─── Processes ───

export interface ProcessInfo {
  pid: number;
  name: string;
  cpu_usage: number;
  memory_mb: number;
  status: string;
  path: string | null;
  disk_read_bytes: number;
  disk_write_bytes: number;
  parent_pid: number | null;
  net_bytes_sent: number;
  net_bytes_recv: number;
}

export interface ProcessDetails {
  pid: number;
  name: string;
  cpu_usage: number;
  memory_mb: number;
  status: string;
  path: string | null;
  command_line: string | null;
  user: string | null;
  parent_pid: number | null;
  thread_count: number | null;
  start_time: string | null;
  description: string | null;
  company: string | null;
  priority: string | null;
}

export interface ProcessDll {
  name: string;
  path: string;
  size_bytes: number;
}

export interface AppHistoryEntry {
  name: string;
  cpu_time_secs: number;
  memory_peak_mb: number;
  memory_current_mb: number;
  disk_read_bytes: number;
  disk_write_bytes: number;
  instance_count: number;
  net_bytes_sent: number;
  net_bytes_recv: number;
}

export interface ProcessConnection {
  local_addr: string;
  remote_addr: string;
  state: string;
  protocol: string;
}

export interface AffinityInfo {
  process_mask: number;
  system_mask: number;
  core_count: number;
}

// ─── Users ───

export interface UserSession {
  username: string;
  session_id: number;
  status: string;
  logon_time: string | null;
  cpu_total: number;
  memory_mb: number;
  process_count: number;
  is_admin: boolean;
  account_type: string;
}

export interface LocalUserAccount {
  name: string;
  full_name: string;
  description: string;
  enabled: boolean;
  is_admin: boolean;
  last_logon: string;
  password_last_set: string;
  password_expires: boolean;
  account_source: string;
}

// ─── Services ───

export interface ServiceInfo {
  name: string;
  display_name: string;
  status: string;
  start_type: string;
}

// ─── Event Logs ───

export interface EventLogEntry {
  time_created: string;
  level: string;
  source: string;
  event_id: number;
  message: string;
  task_category?: string | null;
  keywords?: string | null;
  user?: string | null;
  computer?: string | null;
  opcode?: string | null;
}

export interface ServiceInsightResult {
  executable_path: string | null;
  description: string | null;
  start_mode: string | null;
  state: string | null;
  process_id: number | null;
}

// ─── App Insights ───

export interface AppInsightResult {
  processes: ProcessInfo[];
  event_logs: EventLogEntry[];
  exe_path: string | null;
  install_directory: string | null;
  appdata_directory: string | null;
}

// ─── BSOD ───

export interface MinidumpInfo {
  filename: string;
  full_path: string;
  date_created: string;
  size_kb: number;
}

export interface BsodRecord {
  date: string;
  bugcheck_code: string;
  description: string;
  parameters: string;
}

export interface DumpAnalysis {
  bug_check_code: string;
  bug_check_name?: string | null;
  bug_check_description: string;
  timestamp: string;
  parameters: string[];
  faulting_module: string | null;
  process_at_crash: string | null;
  system_uptime: string | null;
  dump_type: string | null;
  os_version: string | null;
  stack_modules?: string[];
  unloaded_modules?: string[];
  insight?: ErrorInsight | null;
  raw_output: string;
}

// ─── Favorites ───

export interface FavoriteItem {
  item_type: string;
  name: string;
  display_name: string | null;
  path: string | null;
}

// ─── Crash Logs ───

export interface CrashLogResult {
  entries: EventLogEntry[];
  total_count: number;
}

export interface LogChannelInfo {
  name: string;
  record_count: number;
  max_size: number;
  log_type: string;
}

export interface LogProperties {
  log_name: string;
  record_count: number;
  max_size_mb: number;
  current_size_mb: number;
  log_mode: string;
  is_enabled: boolean;
  log_file_path: string;
}

export interface EventDetailResult {
  full_message: string;
  xml_content: string;
}

// ─── CLI Tool Output (Channel streaming) ───

export type CliOutput =
  | { type: "Stdout"; line: string }
  | { type: "Stderr"; line: string }
  | { type: "Complete"; exit_code: number }
  | { type: "Error"; message: string };

// ─── Navigation ───

export interface NavItem {
  id: string;
  label: string;
  icon: string;
}

// ─── Restore Points ───

export interface RestorePoint {
  sequence_number: number;
  description: string;
  creation_time: string;
  restore_point_type: string;
}

// ─── Driver Manager ───

export interface DriverInfo {
  name: string;
  device_name: string;
  manufacturer: string;
  status: string;
  driver_version: string;
  driver_date: string;
  device_class: string;
  inf_name: string;
  is_signed: boolean;
  has_problem: boolean;
  problem_code: number | null;
  problem_description: string | null;
  pnp_problem_code: number | null;
}

// ─── Task Scheduler ───

export interface ScheduledTaskInfo {
  task_name: string;
  task_path: string;
  state: string;
  description: string;
  author: string;
  trigger_type: string;
  next_run_time: string;
  last_run_time: string;
  last_result: number;
  command: string;
}

// ─── Installed Programs ───

export interface InstalledProgram {
  name: string;
  version: string;
  publisher: string;
  install_date: string;
  install_location: string;
  estimated_size_kb: number;
  uninstall_string: string;
  is_system_component: boolean;
}

// ─── Disk Space Analyzer ───

export interface DiskSpaceEntry {
  name: string;
  path: string;
  size_bytes: number;
  is_directory: boolean;
  children: DiskSpaceEntry[] | null;
}

export interface LargeFileEntry {
  name: string;
  path: string;
  size_bytes: number;
  last_modified: string;
  extension: string;
}

export interface FileTypeCategoryBreakdown {
  category: string;
  total_size_bytes: number;
  file_count: number;
}

export interface DiskHealthInfo {
  temperature: number | null;
  power_on_hours: number | null;
  read_errors_total: number | null;
  write_errors_total: number | null;
  wear: number | null;
  device_id: string;
  model: string;
  media_type: string;
  status: string;
}

// ─── Disk Management (Tier 1 + 2) ───

export interface PartitionInfo {
  partition_number: number;
  drive_letter: string | null;
  size_bytes: number;
  offset_bytes: number;
  type_name: string;
  gpt_type: string;
  is_active: boolean;
  is_boot: boolean;
  is_system: boolean;
  is_hidden: boolean;
  disk_number: number;
  access_paths: string[];
}

export interface PhysicalDiskLayout {
  disk_number: number;
  friendly_name: string;
  media_type: string;
  bus_type: string;
  size_bytes: number;
  partition_style: string;
  is_offline: boolean;
  is_read_only: boolean;
  health_status: string;
  serial_number: string;
  firmware_version: string;
  partitions: PartitionInfo[];
}

export interface CleanupTarget {
  id: string;
  name: string;
  size_bytes: number;
  description: string;
}

export interface OptimizeStatus {
  drive_letter: string;
  media_type: string;
  last_optimized: string;
  current_status: string;
  fragment_percent: number | null;
}

export interface ErrorCheckResult {
  drive_letter: string;
  status: string;
  details: string;
}

export interface BitLockerStatus {
  drive_letter: string;
  protection_status: string;
  encryption_method: string;
  volume_status: string;
  lock_status: string;
  key_protectors: string[];
  encryption_percentage: number;
}

export interface StorageSenseConfig {
  enabled: boolean;
  run_frequency_days: number;
  delete_temp_files: boolean;
  delete_recycle_bin_days: number;
  delete_downloads_days: number;
}

export interface DiskQuotaEntry {
  user: string;
  used_bytes: number;
  limit_bytes: number;
  warning_bytes: number;
  status: string;
}

export interface ShadowCopy {
  id: string;
  volume: string;
  creation_time: string;
  size_bytes: number;
  provider: string;
}

export interface StorageBreakdownCategory {
  category: string;
  size_bytes: number;
  file_count: number;
  description: string;
}

// ─── Firewall ───

export interface FirewallRule {
  name: string;
  display_name: string;
  direction: string;
  action: string;
  enabled: boolean;
  profile: string;
  protocol: string;
  local_port: string;
  remote_port: string;
  remote_address: string;
  program: string;
}

// ─── Windows Update ───

export interface WindowsUpdateInfo {
  title: string;
  kb_article: string;
  date: string;
  status: string;
  support_url: string;
  description: string;
  update_type: string;
}

export interface PendingUpdate {
  title: string;
  kb_article: string;
  description: string;
  is_downloaded: boolean;
  is_mandatory: boolean;
  size_mb: number;
}

// ─── Hosts File ───

export interface HostsEntry {
  ip: string;
  hostname: string;
  comment: string | null;
  enabled: boolean;
  line_number: number;
}

export interface HostsFileData {
  entries: HostsEntry[];
  raw_header: string;
}

// ─── Power Plans ───

export interface PowerPlan {
  guid: string;
  name: string;
  is_active: boolean;
}

export interface PowerSetting {
  name: string;
  subgroup: string;
  ac_value: string;
  dc_value: string;
}

// ─── Environment Variables ───

export interface EnvVar {
  name: string;
  value: string;
  expanded_value: string;
  var_type: string;
  scope: string;
}

export interface EnvVarsData {
  user_vars: EnvVar[];
  system_vars: EnvVar[];
}

// ─── Registry Browser ───

export interface RegistryKey {
  name: string;
  path: string;
  child_count: number;
}

export interface RegistryValue {
  name: string;
  data: string;
  reg_type: string;
}

export interface RegistrySearchResult {
  path: string;
  match_type: string;
  name: string;
  value: string | null;
}

// ─── Bandwidth Monitor ───

export interface ProcessBandwidth {
  pid: number;
  name: string;
  bytes_sent: number;
  bytes_received: number;
  connections: number;
}

export interface AdapterThroughput {
  adapter_name: string;
  received_bytes: number;
  sent_bytes: number;
}

// ─── Reliability History ───

export interface ReliabilityRecord {
  time_generated: string;
  source_name: string;
  event_identifier: number;
  message: string;
  record_type: string; // "ApplicationFailure" | "WindowsFailure" | "MiscellaneousFailure" | "Warning" | "Information"
  product_name: string;
  log_file: string;
}

export interface StabilityIndexEntry {
  date: string; // "YYYY-MM-DD"
  stability_index: number; // 1.0 – 10.0
}

// ─── Crash Investigation ───

export interface CrashDumpConfig {
  dump_type: number;
  dump_type_label: string;
  dump_file_path: string;
  minidump_dir: string;
  dump_enabled: boolean;
  auto_reboot: boolean;
  overwrite_existing: boolean;
  dump_drive_free_gb: number;
  dump_drive_total_gb: number;
  pagefile_size_mb: number;
  issues: string[];
  recommendations: string[];
}

export interface UnexpectedShutdown {
  date: string;
  event_id: number;
  source: string;
  message: string;
  has_matching_dump: boolean;
  bugcheck_code: string | null;
}

export interface WerReport {
  report_folder: string;
  event_type: string;
  date_created: string;
  application: string;
  description: string;
  details: [string, string][];
}

export interface DriverChange {
  date: string;
  driver_name: string;
  driver_version: string;
  driver_provider: string;
  change_type: string;
  device_name: string;
}

export interface CrashHypothesis {
  confidence: string; // "High" | "Medium" | "Low"
  title: string;
  description: string;
  evidence: string[];
  recommended_actions: string[];
}

export interface CrashInvestigation {
  dump_config: CrashDumpConfig;
  unexpected_shutdowns: UnexpectedShutdown[];
  wer_reports: WerReport[];
  recent_driver_changes: DriverChange[];
  hypotheses: CrashHypothesis[];
  summary: string;
}

// ─── System Snapshots ───

export interface SnapshotCounts {
  programs: number;
  services: number;
  startup_items: number;
  drivers: number;
  env_vars: number;
}

export interface SnapshotSummary {
  id: string;
  label: string;
  timestamp: string;
  counts: SnapshotCounts;
}

export interface SnapshotProgram {
  name: string;
  version: string;
  publisher: string;
}

export interface SnapshotService {
  name: string;
  display_name: string;
  status: string;
  start_type: string;
}

export interface SnapshotStartupItem {
  name: string;
  command: string;
  location: string;
  enabled: boolean;
}

export interface SnapshotDriver {
  name: string;
  version: string;
  provider: string;
}

export interface SnapshotEnvVar {
  name: string;
  value: string;
  scope: string;
}

export interface ChangedItem<T> {
  before: T;
  after: T;
}

export interface SnapshotDiff {
  before_id: string;
  after_id: string;
  before_label: string;
  after_label: string;
  before_timestamp: string;
  after_timestamp: string;
  programs_added: SnapshotProgram[];
  programs_removed: SnapshotProgram[];
  programs_changed: ChangedItem<SnapshotProgram>[];
  services_added: SnapshotService[];
  services_removed: SnapshotService[];
  services_changed: ChangedItem<SnapshotService>[];
  startup_added: SnapshotStartupItem[];
  startup_removed: SnapshotStartupItem[];
  startup_changed: ChangedItem<SnapshotStartupItem>[];
  drivers_added: SnapshotDriver[];
  drivers_removed: SnapshotDriver[];
  drivers_changed: ChangedItem<SnapshotDriver>[];
  env_vars_added: SnapshotEnvVar[];
  env_vars_removed: SnapshotEnvVar[];
  env_vars_changed: ChangedItem<SnapshotEnvVar>[];
  total_changes: number;
}

// ─── Health Score ───

export interface HealthCategory {
  name: string;
  score: number;
  icon: string;
  status: string;
  detail: string;
  action: string | null;
}

export interface SystemHealthScore {
  overall_score: number;
  overall_status: string;
  categories: HealthCategory[];
}

// ─── Startup Items ───

export interface StartupItem {
  name: string;
  command: string | null;
  location: string;
  source: string;
  enabled: boolean;
  publisher: string | null;
  boot_impact_ms?: number | null;
  signature_status?: "Valid" | "Unsigned" | "Invalid" | "Unknown" | null;
  binary_path?: string | null;
}

export interface BootDegradationApp {
  name: string;
  path: string;
  degradation_ms: number;
}

export interface BootPerformanceSummary {
  last_boot_duration_ms: number | null;
  main_path_boot_ms: number | null;
  boot_post_boot_ms: number | null;
  last_boot_timestamp: string | null;
  degradation_apps: BootDegradationApp[];
}

// ─── Network Diagnostics ───

export interface NetworkInterface {
  name: string;
  description: string;
  status: string;
  mac_address: string | null;
  link_speed: string | null;
  interface_type: string | null;
  ipv4_address: string | null;
  subnet_prefix: number | null;
  ipv6_address: string | null;
  gateway: string | null;
  dns_servers: string | null;
  dhcp_enabled: boolean | null;
  interface_index: number | null;
}

export interface NetworkConnection {
  local_address: string;
  local_port: number;
  remote_address: string;
  remote_port: number;
  state: string;
  process_id: number;
  process_name: string | null;
}

export interface DnsRecord {
  name: string;
  record_type: number | null;
  data: string | null;
  ttl: number | null;
}

export interface DnsLookupResult {
  records: DnsRecord[];
  query: string;
}

export interface WifiInfo {
  connected: boolean;
  ssid: string | null;
  signal_strength: number | null;
  channel: number | null;
  band: string | null;
  auth_type: string | null;
  bssid: string | null;
  radio_type: string | null;
  receive_rate_mbps: number | null;
  transmit_rate_mbps: number | null;
  raw_interface: string;
}

export interface AdapterStatistics {
  bytes_sent: number;
  bytes_received: number;
  unicast_packets_sent: number;
  unicast_packets_received: number;
  outbound_discarded: number;
  inbound_discarded: number;
  outbound_errors: number;
  inbound_errors: number;
}

// ─── Crash Timeline ───

export type CrashTimelineEventKind =
  | "minidump"
  | "bsod_record"
  | "unexpected_shutdown"
  | "wer_crash"
  | "reliability_failure"
  | "critical_event"
  | "driver_change";

export interface CrashTimelineEvent {
  timestamp: string;
  kind: CrashTimelineEventKind;
  severity: "critical" | "warning" | "info";
  title: string;
  summary: string;
  details: [string, string][];
  correlated: boolean;
}

export interface CrashTimelineResult {
  events: CrashTimelineEvent[];
  crash_timestamps: string[];
  total_crashes: number;
  total_app_crashes: number;
  date_range_days: number;
}

// ─── Smart Alerts ───

export interface AlertRule {
  id: string;
  enabled: boolean;
  category: string;
  threshold: number;
  label: string;
  description: string;
}

export interface FiredAlert {
  rule_id: string;
  category: string;
  severity: "warning" | "critical";
  title: string;
  message: string;
  timestamp: number;
  value: number;
  threshold: number;
  source?: "rule" | "ai_diagnostics";
  confidence?: "High" | "Medium" | "Low";
  finding_id?: string;
  scan_id?: string;
}

export interface AlertCheckResult {
  fired: FiredAlert[];
  cpu_pct: number;
  ram_pct: number;
  checked_at: number;
}

// ─── Hardware Health ───

export interface CpuTempInfo {
  zone: string;
  temperature_c: number;
}

export interface GpuHealthInfo {
  name: string;
  temperature_c: number | null;
  utilization_pct: number | null;
  fan_speed_pct: number | null;
}

export interface BatteryHealthInfo {
  present: boolean;
  status: string;
  charge_percent: number;
  design_capacity_mwh: number | null;
  full_charge_capacity_mwh: number | null;
  wear_percent: number | null;
  cycle_count: number | null;
  power_rate_mw: number | null;
}

export interface WheaErrorEntry {
  timestamp: string;
  event_id: number;
  error_source: string;
  component: string;
  message: string;
}

export interface WheaErrorSummary {
  total_count: number;
  fatal_count: number;
  corrected_count: number;
  recent_entries: WheaErrorEntry[];
}

export interface HardwareDiskHealth {
  name: string;
  media_type: string;
  health_status: string;
  operational_status: string;
  size_bytes: number;
  temperature_c: number | null;
  power_on_hours: number | null;
  read_errors: number | null;
  write_errors: number | null;
  wear_percentage: number | null;
}

export interface RamModule {
  manufacturer: string;
  speed_mhz: number;
  capacity_bytes: number;
}

export interface RamHealthInfo {
  modules: RamModule[];
  total_capacity_bytes: number;
  speed_mhz: number;
}

export interface HardwareHealth {
  cpu_temps: CpuTempInfo[];
  gpu_info: GpuHealthInfo | null;
  disk_health: HardwareDiskHealth[];
  ram_info: RamHealthInfo;
  battery?: BatteryHealthInfo | null;
  whea_errors?: WheaErrorSummary | null;
}

// ─── Issue Analysis & Error Intelligence (v2.6) ───

export type ErrorClassification = "critical" | "error" | "warning" | "benign_noise" | "info";

export type SolutionAction =
  | { kind: "run_cli_tool"; tool_id: string }
  | { kind: "fix_dump_config" }
  | { kind: "start_service"; service_name: string }
  | { kind: "set_power_balanced" }
  | { kind: "navigate"; page: string; tab?: string; query?: string; severity?: string };

export interface RecommendedSolution {
  id: string;
  title: string;
  description: string;
  risk_level: "safe" | "moderate" | "advanced";
  requires_admin: boolean;
  estimated_time: string;
  creates_backup: boolean;
  action: SolutionAction;
}

export interface ErrorInsight {
  code: string;
  name: string;
  category: string;
  classification: ErrorClassification;
  confidence: "High" | "Medium" | "Low";
  plain_explanation: string;
  likely_causes: string[];
  is_safe_to_ignore: boolean;
  solutions: RecommendedSolution[];
}

export interface DiagnosedIssue {
  id: string;
  severity: "critical" | "warning" | "info";
  confidence: "High" | "Medium" | "Low";
  category: string;
  title: string;
  plain_explanation: string;
  evidence: string[];
  matched_error_code: string | null;
  solutions: RecommendedSolution[];
}

export interface DiagnosticProbeSummary {
  probe_id: string;
  label: string;
  status: "pass" | "warning" | "critical" | "skipped";
  summary: string;
}

export interface IssueAnalysisReport {
  scope: string;
  scanned_at: string;
  health_verdict: "healthy" | "attention_needed" | "critical_issues";
  headline: string;
  probes: DiagnosticProbeSummary[];
  issues: DiagnosedIssue[];
  benign_noise_filtered: number;
}

// ─── Security Dashboard ───

export interface DefenderStatus {
  enabled: boolean;
  real_time_protection: boolean;
  last_scan_time: string;
  signature_age_days: number;
  threats_found: number;
  quick_scan_age_days: number;
}

export interface FirewallProfile {
  name: string;
  enabled: boolean;
  default_inbound_action: string;
  default_outbound_action: string;
}

export interface BitLockerVolume {
  drive_letter: string;
  protection_status: string;
  encryption_percentage: number;
  encryption_method: string;
}

export interface UacInfo {
  level: number;
  description: string;
}

export interface OpenPort {
  port: number;
  protocol: string;
  process_name: string;
  process_id: number;
  state: string;
  suspicious: boolean;
  reason: string;
}

export interface SecurityUpdate {
  title: string;
  kb_article: string;
  severity: string;
  published: string;
}

export interface SecurityDashboardData {
  defender: DefenderStatus | null;
  firewall_profiles: FirewallProfile[];
  bitlocker_volumes: BitLockerVolume[];
  uac: UacInfo | null;
  open_ports: OpenPort[];
  security_updates: SecurityUpdate[];
  overall_score: number;
  overall_status: string;
  issues: string[];
  last_checked: string;
}

// ─── Local AI Diagnostics Hub ───

export type AiScanMode = "quick" | "full";

export type AiProviderKind = "ollama" | "openai_compat";

export interface AiScanConfig {
  mode: AiScanMode;
  provider_kind: AiProviderKind;
  endpoint: string;
  model: string;
  auto_start_ollama: boolean;
  deterministic_only: boolean;
}

export type LocalAiDetectionState =
  | "ollama_missing"
  | "ollama_stopped"
  | "no_models"
  | "ready";

export interface ModelRecommendation {
  name: string;
  label: string;
  size_gb: number;
  tier: "high" | "mid" | "compact" | string;
  description: string;
  recommended_for_hardware: boolean;
}

export interface HardwareTierProfile {
  tier: "high" | "mid" | "compact" | string;
  total_ram_gb: number;
  available_ram_gb: number;
  gpu_name: string | null;
  gpu_vram_gb: number | null;
  gpu_vram_wmi_capped: boolean;
  free_disk_gb: number;
  recommended_models: ModelRecommendation[];
}

export interface AiModelInfo {
  name: string;
  size_bytes: number | null;
  modified_at: string | null;
  parameter_size: string | null;
  quantization_level: string | null;
}

export interface LocalAiStatus {
  state: LocalAiDetectionState;
  provider_kind: AiProviderKind;
  endpoint: string;
  provider_reachable: boolean;
  ollama_installed: boolean;
  ollama_path: string | null;
  installed_models: AiModelInfo[];
  hardware: HardwareTierProfile;
  message: string;
}

export interface PullProgressEvent {
  model: string;
  status: string;
  completed: number | null;
  total: number | null;
  percent: number | null;
  done: boolean;
  error: string | null;
}

export interface AiProgressEvent {
  step_index: number;
  total_steps: number;
  step_id: string;
  title: string;
  detail: string;
  status: "running" | "done" | "skipped" | "warning" | "error";
  elapsed_ms: number;
  counts?: Record<string, number> | null;
}

export interface EvidenceItem {
  id: string;
  source: string;
  category: string;
  severity: "critical" | "warning" | "info";
  summary: string;
  count: number;
}

export interface RedactionReport {
  user_paths_redacted: number;
  domain_users_redacted: number;
  sids_redacted: number;
  ips_redacted: number;
  hostnames_redacted: number;
  emails_redacted: number;
  total_redactions: number;
}

export interface DeterministicStats {
  health_score: number;
  health_grade: string;
  cpu_usage_pct: number;
  ram_usage_pct: number;
  available_ram_gb: number;
  total_ram_gb: number;
  critical_events_count: number;
  error_events_count: number;
  warning_events_count: number;
  benign_noise_filtered: number;
  minidump_count: number;
  reliability_failures_count: number;
  probes_passed: number;
  probes_warning: number;
  probes_critical: number;
  stopped_auto_services: number;
}

export interface SecurityTelemetrySummary {
  is_admin: boolean;
  security_admin_collected: boolean;
  skipped_reason: string | null;
  defender_enabled: boolean;
  rtp_enabled: boolean;
  firewall_enabled: boolean;
  uac_enabled: boolean;
  open_ports_count: number;
  failed_logons_24h: number | null;
  account_lockouts_7d: number | null;
  admin_account_changes_7d: number | null;
  audit_log_cleared_7d: number | null;
  defender_threat_events_7d: number;
  path_anomaly_flag: boolean;
  encoded_powershell_flag: boolean;
}

export interface EvidenceDossier {
  scan_id: string;
  scan_mode: AiScanMode | string;
  generated_at: string;
  is_admin: boolean;
  deterministic_stats: DeterministicStats;
  security_summary: SecurityTelemetrySummary;
  evidence_items: EvidenceItem[];
  redaction_report: RedactionReport;
  estimated_tokens: number;
  prompt_xml: string;
}

export interface AiFinding {
  id: string;
  pattern_key: string;
  severity: "critical" | "warning" | "info";
  confidence: "High" | "Medium" | "Low";
  title: string;
  explanation: string;
  evidence_ids: string[];
  cited_evidence: EvidenceItem[];
  target_page: string;
  recommended_solution_id: string;
  resolved_solution: RecommendedSolution | null;
  source: "ai" | "deterministic";
}

export type AiInferenceStatus =
  | "completed"
  | "fallback_deterministic"
  | "skipped_low_ram"
  | "timeout_fallback"
  | "cancelled";

export interface AiTrendDiff {
  previous_scan_id: string;
  previous_scanned_at: string;
  health_score_delta: number;
  critical_delta: number;
  warning_delta: number;
  new_finding_titles: string[];
  resolved_finding_titles: string[];
}

export interface AiDiagnosticReport {
  scan_id: string;
  scanned_at: string;
  scan_mode: AiScanMode | string;
  provider_kind: AiProviderKind | string;
  model_used: string;
  ai_status: AiInferenceStatus;
  fallback_reason: string | null;
  duration_ms: number;
  overall_assessment: string;
  deterministic_stats: DeterministicStats;
  findings: AiFinding[];
  muted_count: number;
  blocked_findings_count: number;
  dossier: EvidenceDossier;
  trend_diff: AiTrendDiff | null;
}

export interface AiFollowupTurn {
  role: "user" | "assistant";
  content: string;
}

export interface AiFollowupResponse {
  answer: string;
  cited_evidence_ids: string[];
  blocked_by_guardrail: boolean;
}

export interface MutedPatternEntry {
  pattern_key: string;
  title: string;
  category: string;
  muted_at: string;
}

export interface AiScanHistorySummary {
  scan_id: string;
  scanned_at: string;
  scan_mode: AiScanMode | string;
  model_used: string;
  ai_status: AiInferenceStatus;
  health_score: number;
  critical_count: number;
  warning_count: number;
  findings_count: number;
  duration_ms: number;
}

