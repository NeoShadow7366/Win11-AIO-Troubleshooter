import { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-shell";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  Server,
  ShieldCheck,
  Sliders,
  Sparkles,
  X,
} from "lucide-react";
import { useAiDiagnostics } from "../contexts/AiDiagnosticsContext";
import { loadSettings, saveSettings, useSettings } from "../hooks/useSettings";
import FluentSwitch from "./FluentSwitch";
import type { AiProviderKind, AiScanMode } from "../types";

const OLLAMA_DEFAULT_ENDPOINT = "http://127.0.0.1:11434";
const OPENAI_COMPAT_DEFAULT_ENDPOINT = "http://127.0.0.1:1234";
const OLLAMA_DOWNLOAD_URL = "https://ollama.com/download/windows";

const OMITTED_PII_FIELDS = [
  "Hostname",
  "Username",
  "External IP",
  "MAC",
  "SSID",
  "Volume labels",
  "Disk serials",
  "Env var values",
  "Process command lines",
  "Raw Security log text",
];

function isLoopbackEndpoint(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]")
    );
  } catch {
    return false;
  }
}

function formatBytesMb(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export interface AiDiagnosticsSetupWizardProps {
  initialStep?: 1 | 2 | 3;
  onComplete: () => void;
  onRunDeterministic: () => void;
  onRunScan: (mode: AiScanMode) => void;
  onClose?: () => void;
}

export default function AiDiagnosticsSetupWizard({
  initialStep = 1,
  onComplete,
  onRunDeterministic,
  onRunScan,
  onClose,
}: AiDiagnosticsSetupWizardProps) {
  const settings = useSettings();
  const {
    localAiStatus,
    detectingLocalAi,
    installingOllama,
    startingOllama,
    pullingModel,
    pullProgress,
    error,
    clearError,
    refreshLocalAi,
    installOllama,
    startOllamaService,
    pullModel,
    cancelPull,
    scanMode,
    setScanMode,
  } = useAiDiagnostics();

  const [step, setStep] = useState<1 | 2 | 3>(initialStep);
  const [consentChecked, setConsentChecked] = useState(
    settings.aiConsentAccepted && settings.aiDiagnosticsEnabled
  );
  const [providerKind, setProviderKind] = useState<AiProviderKind>(settings.aiProviderKind);
  const [endpoint, setEndpoint] = useState<string>(settings.aiEndpoint);
  const [selectedModel, setSelectedModel] = useState<string>(settings.aiSelectedModel);
  const [pullModelChoice, setPullModelChoice] = useState<string>("");
  const [endpointError, setEndpointError] = useState<string | null>(null);

  useEffect(() => {
    setConsentChecked(settings.aiConsentAccepted && settings.aiDiagnosticsEnabled);
    setProviderKind(settings.aiProviderKind);
    setEndpoint(settings.aiEndpoint);
    setSelectedModel(settings.aiSelectedModel);
  }, [
    settings.aiConsentAccepted,
    settings.aiDiagnosticsEnabled,
    settings.aiProviderKind,
    settings.aiEndpoint,
    settings.aiSelectedModel,
  ]);

  const localAiStatusRef = useRef(localAiStatus);
  localAiStatusRef.current = localAiStatus;
  const detectingLocalAiRef = useRef(detectingLocalAi);
  detectingLocalAiRef.current = detectingLocalAi;

  // Detect Local AI automatically when entering Step 2 (unless already checking or populated for this provider)
  useEffect(() => {
    if (step !== 2) return;
    if (!isLoopbackEndpoint(endpoint)) return;
    if (detectingLocalAiRef.current) return;
    const existing = localAiStatusRef.current;
    if (existing && existing.provider_kind === providerKind) return;
    void refreshLocalAi(providerKind, endpoint);
  }, [step, providerKind, refreshLocalAi]);

  // Sync default selected model & pull recommendation when localAiStatus updates
  useEffect(() => {
    if (!localAiStatus) return;
    const installedNames = localAiStatus.installed_models.map((m) => m.name);
    if (installedNames.length > 0) {
      if (!selectedModel || !installedNames.includes(selectedModel)) {
        const nextModel = installedNames[0];
        setSelectedModel(nextModel);
        const latest = loadSettings();
        saveSettings({ ...latest, aiSelectedModel: nextModel });
      }
    }
    const recs = localAiStatus.hardware.recommended_models;
    if (!pullModelChoice && recs.length > 0) {
      const preferred = recs.find((r) => r.recommended_for_hardware) ?? recs[0];
      setPullModelChoice(preferred.name);
    }
  }, [localAiStatus, selectedModel, pullModelChoice]);

  const persistConsent = (accepted: boolean) => {
    setConsentChecked(accepted);
    const latest = loadSettings();
    saveSettings({
      ...latest,
      aiDiagnosticsEnabled: accepted,
      aiConsentAccepted: accepted,
    });
  };

  const handleProviderSwitch = (nextProvider: AiProviderKind) => {
    const nextEndpoint =
      nextProvider === "ollama"
        ? OLLAMA_DEFAULT_ENDPOINT
        : endpoint && endpoint !== OLLAMA_DEFAULT_ENDPOINT
          ? endpoint
          : OPENAI_COMPAT_DEFAULT_ENDPOINT;
    setProviderKind(nextProvider);
    setEndpoint(nextEndpoint);
    setEndpointError(null);
    const latest = loadSettings();
    saveSettings({
      ...latest,
      aiProviderKind: nextProvider,
      aiEndpoint: nextEndpoint,
    });
  };

  const handleEndpointChange = (value: string) => {
    setEndpoint(value);
    if (!isLoopbackEndpoint(value)) {
      setEndpointError(
        "v1 AI Diagnostics only allows loopback endpoints (127.0.0.1, localhost, or ::1)."
      );
      return;
    }
    setEndpointError(null);
    const latest = loadSettings();
    saveSettings({
      ...latest,
      aiEndpoint: value.trim(),
    });
  };

  const handleModelSelect = (modelName: string) => {
    setSelectedModel(modelName);
    const latest = loadSettings();
    saveSettings({
      ...latest,
      aiSelectedModel: modelName,
    });
  };

  const handleTestRefresh = () => {
    clearError();
    if (!isLoopbackEndpoint(endpoint)) {
      setEndpointError(
        "v1 AI Diagnostics only allows loopback endpoints (127.0.0.1, localhost, or ::1)."
      );
      return;
    }
    setEndpointError(null);
    void refreshLocalAi(providerKind, endpoint.trim());
  };

  const handleExternalDownload = () => {
    try {
      void open(OLLAMA_DOWNLOAD_URL).catch(() => {});
    } catch {
      /* ignore in non-Tauri environments */
    }
  };

  const updateSetting = <K extends keyof ReturnType<typeof loadSettings>>(
    key: K,
    value: ReturnType<typeof loadSettings>[K]
  ) => {
    const latest = loadSettings();
    saveSettings({ ...latest, [key]: value });
  };

  const hardware = localAiStatus?.hardware;
  const recommendations = hardware?.recommended_models ?? [];
  const installedModelNames = new Set(
    localAiStatus?.installed_models.map((m) => m.name) ?? []
  );
  const tierLabel =
    hardware?.tier === "high"
      ? "High Tier"
      : hardware?.tier === "mid"
        ? "Mid Tier"
        : hardware?.tier === "compact"
          ? "Compact Tier"
          : null;

  return (
    <div className="glass-panel p-5 flex flex-col gap-5 animate-fade-in">
      {/* Header & Stepper */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
        <div className="flex items-center gap-3">
          <div className="flex items-center justify-center w-9 h-9 rounded-xl bg-accent/15 text-accent">
            <Sparkles className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-[15px] font-semibold text-text-primary">
              Local AI Diagnostics Setup
            </h2>
            <p className="text-[12px] text-text-secondary">
              Strictly opt-in, loopback-only AI analysis with instant deterministic fallback
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRunDeterministic}
            className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-primary hover:bg-surface-hover transition-colors"
          >
            <Play className="w-3.5 h-3.5 text-accent" />
            Run Deterministic Scan Now
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close setup wizard"
              className="flex items-center justify-center w-8 h-8 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 3-Step Indicator */}
      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Setup steps">
        {[
          { num: 1 as const, label: "1. Privacy & Consent" },
          { num: 2 as const, label: "2. Local AI Provider" },
          { num: 3 as const, label: "3. Scan Mode & Automation" },
        ].map((item) => {
          const active = step === item.num;
          const completed = step > item.num;
          const disabled = item.num > 1 && !consentChecked;
          return (
            <button
              key={item.num}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={disabled}
              onClick={() => setStep(item.num)}
              className={`flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-[12px] font-medium border transition-all ${
                active
                  ? "bg-accent/15 text-accent border-accent/35"
                  : completed
                    ? "bg-success/10 text-success border-success/25"
                    : "bg-surface text-text-tertiary border-border disabled:opacity-50"
              }`}
            >
              {completed && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-danger/10 border border-danger/25 text-[12px] text-danger"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="truncate">{error}</span>
          </div>
          <button
            type="button"
            onClick={clearError}
            className="text-[11px] underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Step 1: Privacy & Consent */}
      {step === 1 && (
        <div className="flex flex-col gap-4 animate-fade-in">
          <div className="rounded-xl bg-surface border border-border p-4 flex flex-col gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-success shrink-0 mt-0.5" />
              <div className="flex flex-col gap-1">
                <h3 className="text-[13.5px] font-semibold text-text-primary">
                  Strictly Local-Only Processing &amp; PII Minimization
                </h3>
                <p className="text-[12px] text-text-secondary leading-relaxed">
                  All diagnostic collection, scrubbing, and AI inference happen strictly on this
                  PC over loopback (<code className="font-mono text-accent">127.0.0.1</code> /{" "}
                  <code className="font-mono text-accent">localhost</code>). No telemetry, logs,
                  or prompts ever leave your device.
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-border">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-tertiary block mb-2">
                Omitted PII Fields (Never Collected or Sent to AI)
              </span>
              <div className="flex flex-wrap gap-1.5">
                {OMITTED_PII_FIELDS.map((field) => (
                  <span
                    key={field}
                    className="px-2 py-0.5 rounded-md text-[11px] bg-bg-card border border-border text-text-secondary"
                  >
                    {field}
                  </span>
                ))}
              </div>
            </div>

            <p className="text-[11.5px] text-text-tertiary">
              Read-only analysis only: AI Diagnostics never runs repairs automatically and blocks any
              advice attempting to disable Windows Defender, Firewall, or UAC.
            </p>
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-surface border border-border cursor-pointer hover:border-accent/35 transition-colors">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => persistConsent(e.target.checked)}
              aria-label="Enable Local AI Diagnostics and accept local-only processing"
              className="mt-0.5 h-4 w-4 rounded border-border accent-[var(--color-accent)]"
            />
            <div className="flex flex-col gap-0.5">
              <span className="text-[13px] font-medium text-text-primary">
                I understand and consent to strictly local-only AI diagnostic analysis
              </span>
              <span className="text-[11.5px] text-text-tertiary">
                Opt-in is disabled by default. You can disable AI Diagnostics or run deterministic
                scans at any time.
              </span>
            </div>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              onClick={onRunDeterministic}
              className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              Run Deterministic Scan Now
            </button>

            <button
              type="button"
              disabled={!consentChecked}
              onClick={() => setStep(2)}
              className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-40 transition-colors"
            >
              <span>Continue to Local AI Setup</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Step 2: Local AI Detection & Provider Setup */}
      {step === 2 && (
        <div className="flex flex-col gap-4 animate-fade-in">
          {/* Provider Switcher & Loopback Endpoint */}
          <div className="rounded-xl bg-surface border border-border p-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-accent" />
                <span className="text-[13px] font-semibold text-text-primary">
                  Local AI Provider (Loopback-Only)
                </span>
              </div>

              <div
                role="group"
                aria-label="AI Provider"
                className="flex items-center gap-1 bg-bg-base/60 p-0.5 rounded-lg border border-border"
              >
                <button
                  type="button"
                  aria-pressed={providerKind === "ollama"}
                  onClick={() => handleProviderSwitch("ollama")}
                  className={`h-7 px-3 rounded-md text-[12px] font-medium transition-colors ${
                    providerKind === "ollama"
                      ? "bg-accent/15 text-accent"
                      : "text-text-tertiary hover:text-text-primary"
                  }`}
                >
                  Ollama
                </button>
                <button
                  type="button"
                  aria-pressed={providerKind === "openai_compat"}
                  onClick={() => handleProviderSwitch("openai_compat")}
                  className={`h-7 px-3 rounded-md text-[12px] font-medium transition-colors ${
                    providerKind === "openai_compat"
                      ? "bg-accent/15 text-accent"
                      : "text-text-tertiary hover:text-text-primary"
                  }`}
                >
                  OpenAI-Compatible Localhost
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="ai-endpoint-input" className="text-[12px] text-text-secondary shrink-0">
                Endpoint:
              </label>
              <input
                id="ai-endpoint-input"
                type="text"
                value={endpoint}
                onChange={(e) => handleEndpointChange(e.target.value)}
                placeholder={
                  providerKind === "ollama"
                    ? OLLAMA_DEFAULT_ENDPOINT
                    : OPENAI_COMPAT_DEFAULT_ENDPOINT
                }
                className="flex-1 min-w-[220px] h-8 px-3 rounded-lg bg-bg-base border border-border text-[12.5px] font-mono text-text-primary focus:outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={handleTestRefresh}
                disabled={detectingLocalAi}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface-hover border border-border text-text-primary hover:border-accent/40 disabled:opacity-50 transition-colors"
              >
                {detectingLocalAi ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="w-3.5 h-3.5" />
                )}
                <span>Test / Refresh</span>
              </button>
            </div>
            {endpointError && (
              <p role="alert" className="text-[11.5px] text-danger">
                {endpointError}
              </p>
            )}
          </div>

          {/* Hardware Tier Profile Card */}
          {hardware && (
            <div className="rounded-xl bg-surface border border-border p-4 flex flex-col gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-accent" />
                  <span className="text-[13px] font-semibold text-text-primary">
                    Hardware Tier Profile
                  </span>
                </div>
                {tierLabel && (
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-accent/15 text-accent border border-accent/25">
                    {tierLabel}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[12px]">
                <div className="px-3 py-2 rounded-lg bg-bg-card border border-border">
                  <span className="text-text-tertiary block text-[10.5px]">System RAM</span>
                  <span className="font-mono font-semibold text-text-primary">
                    {hardware.total_ram_gb.toFixed(1)} GB ({hardware.available_ram_gb.toFixed(1)} GB free)
                  </span>
                </div>
                <div className="px-3 py-2 rounded-lg bg-bg-card border border-border">
                  <span className="text-text-tertiary block text-[10.5px]">GPU VRAM</span>
                  <span className="font-mono font-semibold text-text-primary truncate block">
                    {hardware.gpu_vram_gb != null
                      ? `${hardware.gpu_vram_gb.toFixed(1)} GB`
                      : "N/A"}
                    {hardware.gpu_vram_wmi_capped ? " (WMI 4 GB cap)" : ""}
                    {hardware.gpu_name ? ` (${hardware.gpu_name})` : ""}
                  </span>
                </div>
                <div className="px-3 py-2 rounded-lg bg-bg-card border border-border">
                  <span className="text-text-tertiary block text-[10.5px]">Free Disk</span>
                  <span className="font-mono font-semibold text-text-primary">
                    {hardware.free_disk_gb.toFixed(1)} GB
                  </span>
                </div>
              </div>

              {recommendations.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-text-secondary">
                  <span className="text-text-tertiary">Recommended for {tierLabel}:</span>
                  {recommendations
                    .filter((rec) => rec.recommended_for_hardware)
                    .map((rec) => (
                      <span
                        key={rec.name}
                        className="px-2 py-0.5 rounded-md bg-bg-card border border-border font-mono text-[11px]"
                      >
                        {rec.name} ({rec.size_gb.toFixed(1)} GB)
                      </span>
                    ))}
                </div>
              )}
            </div>
          )}

          {/* 4-State Detection Panel */}
          {detectingLocalAi && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl bg-accent/10 border border-accent/25 p-3.5 flex items-center gap-2.5 text-[12.5px] text-text-primary"
            >
              <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
              <span>
                {localAiStatus
                  ? "Re-checking local endpoint and hardware capabilities..."
                  : "Detecting local AI runtime and hardware tier..."}
              </span>
            </div>
          )}

          {installingOllama && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl bg-accent/10 border border-accent/30 p-4 flex items-start gap-3"
            >
              <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0 mt-0.5" />
              <div className="flex flex-col gap-0.5">
                <span className="text-[13px] font-semibold text-text-primary">
                  Installing Ollama via winget...
                </span>
                <span className="text-[12px] text-text-secondary">
                  Downloading and running the Windows Package Manager installer (typically 1–3
                  minutes). Please keep this window open — status refreshes automatically when
                  finished.
                </span>
              </div>
            </div>
          )}

          {startingOllama && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-xl bg-accent/10 border border-accent/30 p-4 flex items-start gap-3"
            >
              <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0 mt-0.5" />
              <div className="flex flex-col gap-0.5">
                <span className="text-[13px] font-semibold text-text-primary">
                  Starting Local Ollama Service...
                </span>
                <span className="text-[12px] text-text-secondary">
                  Launching the background Ollama server and waiting for loopback{" "}
                  <code className="font-mono text-accent">127.0.0.1</code> to respond.
                </span>
              </div>
            </div>
          )}

          {localAiStatus?.state === "ollama_missing" && (
            <div className="rounded-xl bg-warning/10 border border-warning/25 p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-[13px] font-semibold text-text-primary">
                      Ollama Not Found on This PC
                    </h3>
                    <p className="text-[12px] text-text-secondary mt-0.5">
                      {localAiStatus.message ||
                        "Install Ollama via winget, download directly, switch to LM Studio / OpenAI-Compatible Localhost, or run a deterministic scan now."}
                    </p>
                  </div>
                </div>
                <span className="text-[10.5px] px-2 py-0.5 rounded-full font-semibold bg-warning/20 text-warning border border-warning/30 shrink-0">
                  Action Needed
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void installOllama()}
                  disabled={installingOllama}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 transition-colors"
                >
                  {installingOllama ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  <span>{installingOllama ? "Installing Ollama..." : "Install Ollama (winget)"}</span>
                </button>

                <button
                  type="button"
                  onClick={handleExternalDownload}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Download from ollama.com</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleProviderSwitch("openai_compat")}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>Use LM Studio / Localhost</span>
                </button>
              </div>
            </div>
          )}

          {localAiStatus?.state === "ollama_stopped" && (
            <div className="rounded-xl bg-warning/10 border border-warning/25 p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-[13px] font-semibold text-text-primary">
                      {providerKind === "ollama"
                        ? "Ollama Is Installed but Stopped"
                        : "OpenAI-Compatible Localhost Unreachable"}
                    </h3>
                    <p className="text-[12px] text-text-secondary mt-0.5">
                      {localAiStatus.message}
                    </p>
                  </div>
                </div>
                <span className="text-[10.5px] px-2 py-0.5 rounded-full font-semibold bg-warning/20 text-warning border border-warning/30 shrink-0">
                  Action Needed
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  {providerKind === "ollama" && (
                    <button
                      type="button"
                      onClick={() => void startOllamaService(endpoint)}
                      disabled={startingOllama}
                      className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 transition-colors"
                    >
                      {startingOllama ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>{startingOllama ? "Starting Ollama..." : "Start Ollama"}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleTestRefresh}
                    className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry Connection</span>
                  </button>
                </div>

                {providerKind === "ollama" && (
                  <div className="flex items-center gap-2.5">
                    <span className="text-[12px] text-text-secondary">
                      Auto-Start Ollama on Scan
                    </span>
                    <FluentSwitch
                      checked={settings.aiAutoStartOllama}
                      onChange={(v) => updateSetting("aiAutoStartOllama", v)}
                      ariaLabel="Auto-Start Ollama on Scan"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {localAiStatus?.state === "no_models" && (
            <div className="rounded-xl bg-surface border border-warning/30 p-4 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-2.5">
                <div className="flex items-start gap-2.5">
                  <HardDrive className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-[13px] font-semibold text-text-primary">
                      No Models Installed Yet
                    </h3>
                    <p className="text-[12px] text-text-secondary mt-0.5">
                      {providerKind === "ollama"
                        ? "Choose a hardware-recommended model below to pull directly in-app."
                        : "Load a model in your OpenAI-compatible localhost server, then click Test / Refresh."}
                    </p>
                  </div>
                </div>
                <span className="text-[10.5px] px-2 py-0.5 rounded-full font-semibold bg-warning/20 text-warning border border-warning/30 shrink-0">
                  Action Needed
                </span>
              </div>

              {providerKind === "ollama" && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {recommendations.map((rec) => {
                      const isInstalled = installedModelNames.has(rec.name);
                      return (
                        <button
                          key={rec.name}
                          type="button"
                          onClick={() => setPullModelChoice(rec.name)}
                          className={`text-left p-3 rounded-lg border transition-colors ${
                            pullModelChoice === rec.name
                              ? "bg-accent/10 border-accent/40"
                              : "bg-bg-card border-border hover:border-border-hover"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[12.5px] font-semibold font-mono text-text-primary">
                              {rec.name}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {rec.recommended_for_hardware && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent/15 text-accent font-medium">
                                  Recommended
                                </span>
                              )}
                              {isInstalled && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-success/15 text-success font-medium">
                                  Installed
                                </span>
                              )}
                              <span className="text-[11px] font-mono text-text-tertiary">
                                {rec.size_gb.toFixed(1)} GB
                              </span>
                            </div>
                          </div>
                          <p className="text-[11px] text-text-secondary mt-1">{rec.description}</p>
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!pullModelChoice || Boolean(pullingModel)}
                      onClick={() => void pullModel(pullModelChoice, endpoint)}
                      className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50 transition-colors"
                    >
                      {pullingModel ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {pullingModel ? `Pulling ${pullingModel}...` : `Pull ${pullModelChoice || "Model"}`}
                      </span>
                    </button>

                    {pullingModel && (
                      <button
                        type="button"
                        onClick={() => void cancelPull()}
                        className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-danger/15 text-danger border border-danger/25 hover:bg-danger/25 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>

                  {pullingModel && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="flex flex-col gap-1.5 p-3 rounded-lg bg-bg-card border border-accent/30"
                    >
                      <div className="flex items-center justify-between text-[11.5px]">
                        <span className="flex items-center gap-1.5 text-text-primary truncate">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                          <span className="truncate">
                            {pullProgress?.status || `Preparing download for ${pullingModel}...`}
                          </span>
                        </span>
                        <span className="font-mono text-accent shrink-0 ml-2">
                          {pullProgress?.percent != null && pullProgress.percent > 0
                            ? `${pullProgress.percent.toFixed(0)}%`
                            : "Starting..."}
                        </span>
                      </div>
                      <div className="h-2 w-full rounded-full bg-surface overflow-hidden">
                        {pullProgress?.percent != null && pullProgress.percent > 0 ? (
                          <div
                            className="h-full bg-accent transition-all duration-200 rounded-full"
                            style={{ width: `${Math.min(100, Math.max(0, pullProgress.percent))}%` }}
                          />
                        ) : (
                          <div className="h-full w-1/3 bg-accent/80 rounded-full animate-pulse" />
                        )}
                      </div>
                      {pullProgress?.completed != null && pullProgress?.total != null && (
                        <span className="text-[10.5px] font-mono text-text-tertiary">
                          {formatBytesMb(pullProgress.completed)} / {formatBytesMb(pullProgress.total)}
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {localAiStatus?.state === "ready" && (
            <div className="rounded-xl bg-success/10 border border-success/25 p-4 flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                  <span className="text-[13px] font-semibold text-text-primary">
                    Local AI Ready ({localAiStatus.installed_models.length} model
                    {localAiStatus.installed_models.length === 1 ? "" : "s"} available)
                  </span>
                </div>
                <span className="text-[10.5px] px-2 py-0.5 rounded-full font-semibold bg-success/20 text-success border border-success/30 shrink-0">
                  Ready
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="ai-model-select" className="text-[12px] text-text-secondary">
                  Active Model:
                </label>
                <select
                  id="ai-model-select"
                  value={selectedModel}
                  onChange={(e) => handleModelSelect(e.target.value)}
                  className="h-8 px-3 rounded-lg bg-bg-base border border-border text-[12.5px] font-mono text-text-primary focus:outline-none focus:border-accent"
                >
                  {localAiStatus.installed_models.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.name}
                      {m.parameter_size ? ` (${m.parameter_size})` : ""}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => onRunScan("quick")}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent-hover transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Quick Check</span>
                </button>
                <button
                  type="button"
                  onClick={() => onRunScan("full")}
                  className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium bg-surface border border-border text-text-primary hover:bg-surface-hover transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5 text-accent" />
                  <span>Full Deep Scan</span>
                </button>
              </div>
            </div>
          )}

          {/* Step 2 Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[12.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={onRunDeterministic}
                className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[12.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Deterministic Scan Now</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              {localAiStatus && localAiStatus.state !== "ready" && (
                <span className="text-[11.5px] text-warning">
                  Provider not ready yet — you can still configure scan preferences or run
                  deterministic scans
                </span>
              )}
              <button
                type="button"
                onClick={() => setStep(3)}
                className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-semibold bg-accent text-on-accent hover:bg-accent-hover transition-colors"
              >
                <span>Continue to Scan Mode</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Step 3: Scan Mode & Automation */}
      {step === 3 && (
        <div className="flex flex-col gap-4 animate-fade-in">
          <div className="rounded-xl bg-surface border border-border p-4 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-accent" />
              <h3 className="text-[13px] font-semibold text-text-primary">
                Default Scan Mode
              </h3>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                aria-pressed={scanMode === "quick"}
                onClick={() => setScanMode("quick")}
                className={`text-left p-3.5 rounded-xl border transition-colors ${
                  scanMode === "quick"
                    ? "bg-accent/10 border-accent/40"
                    : "bg-bg-card border-border hover:border-border-hover"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-text-primary">
                    Quick Check (24h)
                  </span>
                  <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-accent/15 text-accent font-medium">
                    Default for startup
                  </span>
                </div>
                <p className="text-[11.5px] text-text-secondary mt-1">
                  24h critical errors, system health score, and security posture counters.
                </p>
              </button>

              <button
                type="button"
                aria-pressed={scanMode === "full"}
                onClick={() => setScanMode("full")}
                className={`text-left p-3.5 rounded-xl border transition-colors ${
                  scanMode === "full"
                    ? "bg-accent/10 border-accent/40"
                    : "bg-bg-card border-border hover:border-border-hover"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-[13px] font-semibold text-text-primary">
                    Full Deep Scan (7d)
                  </span>
                  <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-surface text-text-tertiary border border-border font-medium">
                    Thorough
                  </span>
                </div>
                <p className="text-[11.5px] text-text-secondary mt-1">
                  7-day deduplicated Event Logs, all probes, BSOD/Reliability, and S.M.A.R.T. health.
                </p>
              </button>
            </div>
          </div>

          <div className="rounded-xl bg-surface border border-border divide-y divide-border">
            <div className="flex items-center justify-between px-4 py-3">
              <div className="pr-4">
                <span className="text-[13px] font-medium text-text-primary block">
                  Mirror Findings to Smart Alerts
                </span>
                <span className="text-[11.5px] text-text-tertiary">
                  Send Critical and High-confidence Warning findings to Smart Alerts (30-min dedup)
                </span>
              </div>
              <FluentSwitch
                checked={settings.aiMirrorToSmartAlerts}
                onChange={(v) => updateSetting("aiMirrorToSmartAlerts", v)}
                ariaLabel="Mirror Findings to Smart Alerts"
              />
            </div>

            <div className="flex items-center justify-between px-4 py-3">
              <div className="pr-4">
                <span className="text-[13px] font-medium text-text-primary block">
                  Auto-Scan on Startup
                </span>
                <span className="text-[11.5px] text-text-tertiary">
                  Run a background Quick Check once per session after launch settles
                </span>
              </div>
              <FluentSwitch
                checked={settings.aiAutoScanOnStartup}
                onChange={(v) => updateSetting("aiAutoScanOnStartup", v)}
                ariaLabel="Auto-Scan on Startup"
              />
            </div>

            <div className="flex items-center justify-between px-4 py-3">
              <div className="pr-4">
                <span className="text-[13px] font-medium text-text-primary block">
                  Auto-Start Ollama on Scan
                </span>
                <span className="text-[11.5px] text-text-tertiary">
                  Automatically start local Ollama if stopped when initiating a scan
                </span>
              </div>
              <FluentSwitch
                checked={settings.aiAutoStartOllama}
                onChange={(v) => updateSetting("aiAutoStartOllama", v)}
                ariaLabel="Auto-Start Ollama on Scan"
              />
            </div>
          </div>

          {/* Step 3 Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[12.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={onRunDeterministic}
                className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[12.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Run Deterministic Scan Now</span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onComplete}
                className="flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[12.5px] font-medium bg-surface border border-border text-text-primary hover:bg-surface-hover transition-colors"
              >
                <span>Save &amp; Open Hub</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onComplete();
                  onRunScan(scanMode);
                }}
                className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12.5px] font-semibold bg-accent text-on-accent hover:bg-accent-hover transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {scanMode === "full" ? "Finish & Run Full Deep Scan" : "Finish & Run Quick Check"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
