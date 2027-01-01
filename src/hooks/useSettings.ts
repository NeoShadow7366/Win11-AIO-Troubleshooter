import { useState, useEffect } from "react";
import type { AiProviderKind } from "../types";

export interface AppSettings {
  dashboardRefreshMs: number;
  hardwareRefreshMs: number;
  defaultPingCount: number;
  defaultTracerouteHops: number;
  processAutoRefresh: boolean;
  closeToTray: boolean;
  alwaysLaunchAsAdmin: boolean;
  externalIpLookup: boolean;
  alertCpuThreshold: number;
  alertRamThreshold: number;
  alertsEnabled: boolean;
  aiDiagnosticsEnabled: boolean;
  aiConsentAccepted: boolean;
  aiProviderKind: AiProviderKind;
  aiEndpoint: string;
  aiSelectedModel: string;
  aiAutoStartOllama: boolean;
  aiAutoScanOnStartup: boolean;
  aiMirrorToSmartAlerts: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  dashboardRefreshMs: 2000,
  hardwareRefreshMs: 5000,
  defaultPingCount: 4,
  defaultTracerouteHops: 30,
  processAutoRefresh: true,
  closeToTray: false,
  alwaysLaunchAsAdmin: false,
  externalIpLookup: true,
  alertCpuThreshold: 90,
  alertRamThreshold: 90,
  alertsEnabled: false,
  aiDiagnosticsEnabled: false,
  aiConsentAccepted: false,
  aiProviderKind: "ollama",
  aiEndpoint: "http://127.0.0.1:11434",
  aiSelectedModel: "",
  aiAutoStartOllama: false,
  aiAutoScanOnStartup: false,
  aiMirrorToSmartAlerts: false,
};

export const STORAGE_KEY = "aio-settings";

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_SETTINGS };
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    window.dispatchEvent(new Event("aio-settings-changed"));
  } catch { /* ignore */ }
}

export function useSettings(): AppSettings {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setSettings(loadSettings());
    };
    const onCustom = () => setSettings(loadSettings());
    window.addEventListener("storage", onStorage);
    window.addEventListener("aio-settings-changed", onCustom);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("aio-settings-changed", onCustom);
    };
  }, []);

  return settings;
}
