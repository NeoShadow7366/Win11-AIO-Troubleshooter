import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  DEFAULT_SETTINGS,
  STORAGE_KEY,
  loadSettings,
  saveSettings,
  useSettings,
  type AppSettings,
} from "./useSettings";

describe("useSettings hook & persistence helpers", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("initializes with DEFAULT_SETTINGS when localStorage is empty", () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    const { result } = renderHook(() => useSettings());
    expect(result.current).toEqual(DEFAULT_SETTINGS);
  });

  it("merges partial stored settings with DEFAULT_SETTINGS and persists updates via saveSettings", () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        dashboardRefreshMs: 5000,
        closeToTray: true,
      })
    );

    const merged = loadSettings();
    expect(merged).toEqual({
      ...DEFAULT_SETTINGS,
      dashboardRefreshMs: 5000,
      closeToTray: true,
    });

    const { result } = renderHook(() => useSettings());
    expect(result.current.dashboardRefreshMs).toBe(5000);
    expect(result.current.closeToTray).toBe(true);
    expect(result.current.hardwareRefreshMs).toBe(DEFAULT_SETTINGS.hardwareRefreshMs);

    const updated: AppSettings = {
      ...result.current,
      alertCpuThreshold: 75,
      alertsEnabled: true,
    };

    act(() => {
      saveSettings(updated);
    });

    const rawPersisted = localStorage.getItem(STORAGE_KEY);
    expect(rawPersisted).not.toBeNull();
    expect(JSON.parse(rawPersisted!)).toEqual(updated);
    expect(result.current).toEqual(updated);
  });

  it("falls back gracefully to DEFAULT_SETTINGS when localStorage contains corrupt JSON", () => {
    localStorage.setItem(STORAGE_KEY, "{corrupt-json: [unterminated");

    expect(() => loadSettings()).not.toThrow();
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);

    const { result } = renderHook(() => useSettings());
    expect(result.current).toEqual(DEFAULT_SETTINGS);
  });

  it("synchronizes settings across multiple hook instances via 'aio-settings-changed' and 'storage' events", () => {
    const instanceA = renderHook(() => useSettings());
    const instanceB = renderHook(() => useSettings());

    expect(instanceA.result.current).toEqual(DEFAULT_SETTINGS);
    expect(instanceB.result.current).toEqual(DEFAULT_SETTINGS);

    const nextSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      defaultPingCount: 8,
      processAutoRefresh: false,
      alertsEnabled: true,
    };

    act(() => {
      saveSettings(nextSettings);
    });

    expect(instanceA.result.current).toEqual(nextSettings);
    expect(instanceB.result.current).toEqual(nextSettings);

    // Simulate cross-window StorageEvent update for STORAGE_KEY
    const externalPatch = {
      ...nextSettings,
      defaultTracerouteHops: 15,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(externalPatch));

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "unrelated-key" }));
    });
    // Unrelated storage key should not trigger reload
    expect(instanceA.result.current.defaultTracerouteHops).toBe(DEFAULT_SETTINGS.defaultTracerouteHops);

    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
    });
    expect(instanceA.result.current.defaultTracerouteHops).toBe(15);
    expect(instanceB.result.current.defaultTracerouteHops).toBe(15);

    instanceA.unmount();
    instanceB.unmount();
  });
});
