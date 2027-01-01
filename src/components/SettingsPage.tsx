import { useState, useEffect, useRef } from "react";
import { open } from "@tauri-apps/plugin-shell";
import { api } from "../api";
import {
  RefreshCw,
  Monitor,
  Globe,
  Palette,
  Clock,
  Info,
  ExternalLink,
  Heart,
  Bell,
  MonitorCog,
  ArrowRight,
  ShieldCheck,
  FolderOpen,
  ArrowUpCircle,
  Loader2,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useTheme, useNavigate } from "./Layout";
import { useToast } from "./ToastProvider";
import FluentSwitch from "./FluentSwitch";
import ConfirmDialog from "./ConfirmDialog";
import { checkForUpdates, type UpdateInfo } from "../utils/updateChecker";
import { APP_FALLBACK_VERSION } from "../config/version";
import {
  type AppSettings,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from "../hooks/useSettings";

/* ─── Component ─── */
export default function SettingsPage() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const didMountSettingsRef = useRef(false);

  useEffect(() => {
    if (!didMountSettingsRef.current) {
      didMountSettingsRef.current = true;
      return;
    }
    saveSettings(settings);
  }, [settings]);

  const update = <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [clearingAiHistory, setClearingAiHistory] = useState(false);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateCheckInfo, setUpdateCheckInfo] = useState<UpdateInfo | null>(null);
  const [upToDateChecked, setUpToDateChecked] = useState(false);

  const resetDefaults = () => {
    setSettings({ ...DEFAULT_SETTINGS });
    setConfirmResetOpen(false);
    showToast("Settings reset to defaults", "success");
  };

  const handleCheckForUpdates = async () => {
    setCheckingUpdate(true);
    setUpToDateChecked(false);
    try {
      const info = await checkForUpdates(true);
      if (info?.isNewer) {
        setUpdateCheckInfo(info);
        showToast(`Update available: v${info.latestVersion}`, "info");
      } else {
        setUpdateCheckInfo(null);
        setUpToDateChecked(true);
        showToast(`You're running the latest version (v${appVersion})`, "success");
      }
    } finally {
      setCheckingUpdate(false);
    }
  };

  const handleOpenLogs = async () => {
    try {
      await api.system.openLogDirectory();
    } catch (err) {
      showToast(
        `Failed to open log directory: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    }
  };

  const handleClearAiHistory = async () => {
    const fn = api?.aiDiagnostics?.clearAiHistory;
    if (typeof fn !== "function") return;
    setClearingAiHistory(true);
    try {
      await fn();
      showToast("AI Diagnostics history cleared", "success");
    } catch (err) {
      showToast(
        `Failed to clear AI history: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    } finally {
      setClearingAiHistory(false);
    }
  };

  const [appVersion, setAppVersion] = useState("...");

  // Read version dynamically from Tauri config
  useEffect(() => {
    import("@tauri-apps/api/app")
      .then(({ getVersion }) => getVersion().then(setAppVersion))
      .catch(() => setAppVersion(APP_FALLBACK_VERSION));
  }, []);

  // Sync close-to-tray with Rust backend
  useEffect(() => {
    api.system.setCloseToTray(settings.closeToTray).catch(() => {});
  }, [settings.closeToTray]);

  // Sync external IP lookup preference with Rust backend
  useEffect(() => {
    api.system.setExternalIpEnabled?.(settings.externalIpLookup)?.catch(() => {});
  }, [settings.externalIpLookup]);

  return (
    <div className="flex flex-col gap-6 h-full animate-fade-in overflow-y-auto pb-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="sr-only">Settings</h2>
          <p className="text-[13px] text-text-secondary">Configure application behavior and preferences</p>
        </div>
        <button
          type="button"
          onClick={() => setConfirmResetOpen(true)}
          className="flex items-center gap-2 h-9 px-4 rounded-lg text-[12.5px] font-medium
                     border border-border bg-surface text-text-secondary
                     hover:bg-surface-hover transition-all duration-200"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Reset Defaults
        </button>
      </div>

      {/* Appearance */}
      <SettingsSection title="Appearance" icon={<Palette className="w-4 h-4" />}>
        <SettingsRow
          label="Theme"
          description="Switch between dark and light mode"
        >
          <div
            role="group"
            aria-label="Theme"
            className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border"
          >
            <button
              type="button"
              aria-pressed={theme === "dark"}
              onClick={() => { if (theme === "light") toggleTheme(); }}
              className={`h-7 px-3.5 rounded-md text-[12px] font-medium transition-all duration-200
                ${theme === "dark"
                  ? "bg-accent/15 text-accent"
                  : "text-text-tertiary hover:text-text-secondary"
                }`}
            >
              Dark
            </button>
            <button
              type="button"
              aria-pressed={theme === "light"}
              onClick={() => { if (theme === "dark") toggleTheme(); }}
              className={`h-7 px-3.5 rounded-md text-[12px] font-medium transition-all duration-200
                ${theme === "light"
                  ? "bg-accent/15 text-accent"
                  : "text-text-tertiary hover:text-text-secondary"
                }`}
            >
              Light
            </button>
          </div>
        </SettingsRow>
      </SettingsSection>

      {/* Performance */}
      <SettingsSection title="Performance" icon={<Monitor className="w-4 h-4" />}>
        <SettingsRow
          label="Dashboard Refresh Interval"
          description="How often the dashboard fetches new system stats"
        >
          <IntervalSelect
            label="Dashboard Refresh Interval"
            value={settings.dashboardRefreshMs}
            onChange={(v) => update("dashboardRefreshMs", v)}
            options={[
              { value: 1000, label: "1s" },
              { value: 2000, label: "2s" },
              { value: 3000, label: "3s" },
              { value: 5000, label: "5s" },
              { value: 10000, label: "10s" },
            ]}
          />
        </SettingsRow>

        <SettingsRow
          label="Hardware Health Refresh"
          description="Auto-refresh interval for hardware monitoring"
        >
          <IntervalSelect
            label="Hardware Health Refresh"
            value={settings.hardwareRefreshMs}
            onChange={(v) => update("hardwareRefreshMs", v)}
            options={[
              { value: 3000, label: "3s" },
              { value: 5000, label: "5s" },
              { value: 10000, label: "10s" },
              { value: 15000, label: "15s" },
              { value: 30000, label: "30s" },
            ]}
          />
        </SettingsRow>

        <SettingsRow
          label="Auto-Refresh Process List"
          description="Automatically refresh the process manager view"
        >
          <FluentSwitch
            checked={settings.processAutoRefresh}
            onChange={(v) => update("processAutoRefresh", v)}
            ariaLabel="Auto-Refresh Process List"
          />
        </SettingsRow>
      </SettingsSection>

      {/* System Tray */}
      <SettingsSection title="System Tray" icon={<MonitorCog className="w-4 h-4" />}>
        <SettingsRow
          label="Minimize to Tray on Close"
          description="Keep running in system tray when you close the window"
        >
          <FluentSwitch
            checked={settings.closeToTray}
            onChange={(v) => update("closeToTray", v)}
            ariaLabel="Minimize to Tray on Close"
          />
        </SettingsRow>
      </SettingsSection>

      {/* Privileges & Administration */}
      <SettingsSection title="Privileges & Administration" icon={<ShieldCheck className="w-4 h-4" />}>
        <SettingsRow
          label="Always Launch as Administrator"
          description="Automatically prompt for Windows UAC elevation when launching without administrator rights"
        >
          <FluentSwitch
            checked={settings.alwaysLaunchAsAdmin}
            onChange={(v) => update("alwaysLaunchAsAdmin", v)}
            ariaLabel="Always Launch as Administrator"
          />
        </SettingsRow>
      </SettingsSection>

      {/* Notification Alerts */}
      <SettingsSection title="Notification Alerts" icon={<Bell className="w-4 h-4" />}>
        <SettingsRow
          label="Smart Alerts Engine"
          description="Configure CPU, RAM, low disk space, event log error, and BSOD minidump thresholds plus background polling intervals in one place"
        >
          <button
            type="button"
            onClick={() => navigate("smartalerts")}
            className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                       bg-accent/15 text-accent border border-accent/25
                       hover:bg-accent/25 transition-all duration-200"
          >
            <span>Configure Smart Alerts</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </SettingsRow>
      </SettingsSection>

      {/* Network */}
      <SettingsSection title="Network Defaults" icon={<Globe className="w-4 h-4" />}>
        <SettingsRow
          label="Default Ping Count"
          description="Number of ping requests to send"
        >
          <NumberInput
            label="Default Ping Count"
            value={settings.defaultPingCount}
            onChange={(v) => update("defaultPingCount", v)}
            min={1}
            max={50}
          />
        </SettingsRow>

        <SettingsRow
          label="Default Traceroute Hops"
          description="Maximum hop count for traceroute"
        >
          <NumberInput
            label="Default Traceroute Hops"
            value={settings.defaultTracerouteHops}
            onChange={(v) => update("defaultTracerouteHops", v)}
            min={5}
            max={64}
          />
        </SettingsRow>

        <SettingsRow
          label="External IP Lookup"
          description="Periodically query api.ipify.org to display your public IP on the Dashboard"
        >
          <FluentSwitch
            checked={settings.externalIpLookup}
            onChange={(v) => update("externalIpLookup", v)}
            ariaLabel="External IP Lookup"
          />
        </SettingsRow>
      </SettingsSection>

      {/* AI Diagnostics (Opt-In) — placed above About to preserve existing switch indexes */}
      <SettingsSection title="AI Diagnostics (Opt-In)" icon={<Sparkles className="w-4 h-4" />}>
        <SettingsRow
          label="Enable Local AI Diagnostics"
          description="Strictly opt-in, loopback-only local AI diagnostic analysis (requires consent in setup)"
        >
          <FluentSwitch
            checked={settings.aiDiagnosticsEnabled}
            onChange={(v) => {
              setSettings((prev) => ({
                ...prev,
                aiDiagnosticsEnabled: v,
                aiConsentAccepted: v ? prev.aiConsentAccepted : false,
              }));
            }}
            ariaLabel="Enable Local AI Diagnostics"
          />
        </SettingsRow>

        <SettingsRow
          label="Auto-Start Ollama on Scan"
          description="Automatically start local Ollama if installed and stopped when running a scan"
        >
          <FluentSwitch
            checked={settings.aiAutoStartOllama}
            onChange={(v) => update("aiAutoStartOllama", v)}
            ariaLabel="Auto-Start Ollama on Scan"
          />
        </SettingsRow>

        <SettingsRow
          label="Auto-Scan on Startup"
          description="Run a quick AI diagnostic check once per session after startup settles"
        >
          <FluentSwitch
            checked={settings.aiAutoScanOnStartup}
            onChange={(v) => update("aiAutoScanOnStartup", v)}
            ariaLabel="Auto-Scan on Startup"
          />
        </SettingsRow>

        <SettingsRow
          label="Mirror Findings to Smart Alerts"
          description="Mirror Critical and High-confidence Warning AI findings to Smart Alerts (30-min dedup)"
        >
          <FluentSwitch
            checked={settings.aiMirrorToSmartAlerts}
            onChange={(v) => update("aiMirrorToSmartAlerts", v)}
            ariaLabel="Mirror Findings to Smart Alerts"
          />
        </SettingsRow>

        <SettingsRow
          label="Provider, Model & History"
          description={`${settings.aiProviderKind === "ollama" ? "Ollama" : "OpenAI-Compatible"} · ${settings.aiEndpoint} · Model: ${settings.aiSelectedModel || "Not selected"} · Consent: ${settings.aiConsentAccepted ? "Accepted" : "Pending"}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => navigate("aidiagnostics")}
              className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                         bg-accent/15 text-accent border border-accent/25
                         hover:bg-accent/25 transition-all duration-200"
            >
              <span>Open AI Diagnostics Setup</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClearAiHistory}
              disabled={clearingAiHistory}
              className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                         bg-surface text-danger/85 border border-border
                         hover:bg-danger/10 hover:border-danger/30 disabled:opacity-50 transition-all duration-200"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{clearingAiHistory ? "Clearing..." : "Clear All AI History"}</span>
            </button>
          </div>
        </SettingsRow>
      </SettingsSection>

      {/* About */}
      <SettingsSection title="About" icon={<Info className="w-4 h-4" />}>
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-accent/10">
              <Heart className="w-5 h-5 text-accent" />
            </div>
            <div>
              <span className="text-[13px] font-semibold text-text-primary/90 block">AIO Troubleshooter</span>
              <span className="text-[11px] text-text-tertiary font-mono">v{appVersion}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCheckForUpdates}
              disabled={checkingUpdate}
              className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                         bg-accent/15 text-accent border border-accent/25
                         hover:bg-accent/25 disabled:opacity-50 transition-all duration-200"
            >
              {checkingUpdate ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowUpCircle className="w-3.5 h-3.5" />
              )}
              {checkingUpdate ? "Checking..." : "Check for Updates"}
            </button>
            <button
              type="button"
              onClick={handleOpenLogs}
              className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                         bg-surface text-text-secondary hover:bg-surface-hover
                         border border-border transition-all duration-200"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Open Log Folder
            </button>
            <button
              type="button"
              onClick={() => open("https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter").catch(() => {})}
              className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                         bg-surface text-text-secondary hover:bg-surface-hover
                         border border-border transition-all duration-200"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              GitHub
            </button>
          </div>
        </div>
        {updateCheckInfo && (
          <div className="px-4 py-3 bg-accent/5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-accent">
                Version v{updateCheckInfo.latestVersion} is available
              </span>
              <button
                type="button"
                onClick={() => open(updateCheckInfo.downloadUrl).catch(() => {})}
                className="flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-medium bg-accent text-on-accent hover:bg-accent-hover transition-colors"
              >
                <ExternalLink className="w-3 h-3" />
                Download Release
              </button>
            </div>
            {updateCheckInfo.releaseNotes && (
              <p className="text-[11.5px] text-text-secondary whitespace-pre-line line-clamp-4">
                {updateCheckInfo.releaseNotes}
              </p>
            )}
          </div>
        )}
        {!updateCheckInfo && upToDateChecked && (
          <div className="px-4 py-2 text-[11.5px] text-success">
            You&apos;re up to date (v{appVersion}).
          </div>
        )}
        <div className="px-4 pb-3 pt-2">
          <div className="flex items-center gap-2">
            <Clock className="w-3 h-3 text-text-tertiary" />
            <span className="text-[11px] text-text-tertiary">
              Built with Tauri v2, React, and Rust
            </span>
          </div>
        </div>
      </SettingsSection>

      <ConfirmDialog
        open={confirmResetOpen}
        title="Reset Settings to Defaults"
        message="This will restore all refresh intervals, network defaults, tray behavior, and elevation preferences to their default values."
        confirmLabel="Reset Defaults"
        variant="warning"
        onConfirm={resetDefaults}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}

/* ─── Settings Section ─── */
function SettingsSection({
  title,
  icon,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section>
      <div className="flex items-center gap-2 mb-3 px-1">
        <span className="text-text-tertiary">{icon}</span>
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
          {title}
        </h2>
      </div>
      <div className="glass-panel overflow-hidden divide-y divide-border">
        {children}
      </div>
    </section>
  );
}

/* ─── Settings Row ─── */
function SettingsRow({
  label,
  description,
  children,
}: {
  label: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between px-4 py-3.5">
      <div className="flex flex-col gap-0.5 mr-8">
        <span className="text-[13px] font-medium text-text-primary/85">{label}</span>
        <span className="text-[11.5px] text-text-tertiary">{description}</span>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/* ─── Interval Select ─── */
function IntervalSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  options: { value: number; label: string }[];
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border"
    >
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          aria-pressed={value === opt.value}
          onClick={() => onChange(opt.value)}
          className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all duration-200
            ${value === opt.value
              ? "bg-accent/15 text-accent"
              : "text-text-tertiary hover:text-text-secondary"
            }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

/* ─── Number Input ─── */
function NumberInput({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={value <= min}
        aria-label={`Decrease ${label}`}
        onClick={() => onChange(Math.max(min, value - 1))}
        className="flex items-center justify-center w-7 h-7 rounded-md
                   bg-surface border border-border text-text-tertiary
                   hover:bg-surface-hover hover:text-text-secondary disabled:opacity-40
                   transition-all duration-200 text-[14px] font-bold"
      >
        −
      </button>
      <span
        role="spinbutton"
        aria-label={label}
        aria-valuenow={value}
        aria-valuemin={min}
        aria-valuemax={max}
        className="w-10 text-center text-[13px] font-mono text-text-primary/80 tabular-nums"
      >
        {value}
      </span>
      <button
        type="button"
        disabled={value >= max}
        aria-label={`Increase ${label}`}
        onClick={() => onChange(Math.min(max, value + 1))}
        className="flex items-center justify-center w-7 h-7 rounded-md
                   bg-surface border border-border text-text-tertiary
                   hover:bg-surface-hover hover:text-text-secondary disabled:opacity-40
                   transition-all duration-200 text-[14px] font-bold"
      >
        +
      </button>
    </div>
  );
}
