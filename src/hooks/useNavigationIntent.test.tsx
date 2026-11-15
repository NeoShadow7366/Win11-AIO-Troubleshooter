import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import {
  HUB_ROUTE_ALIASES,
  NavigationIntentProvider,
  resolveHubNavigation,
  useNavigationIntent,
} from "./useNavigationIntent";

describe("useNavigationIntent & resolveHubNavigation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("HUB_ROUTE_ALIASES and resolveHubNavigation", () => {
    it("maps consolidated legacy route IDs to their parent Pivot Hub and default tab", () => {
      const expectedMappings: Array<[string, string, string]> = [
        ["drivers", "services", "drivers"],
        ["serviceinsights", "services", "serviceinsights"],
        ["firewall", "security", "firewall"],
        ["crashtimeline", "bsod", "crashtimeline"],
        ["reliability", "bsod", "reliability"],
        ["hostsfile", "network", "hostsfile"],
        ["envvars", "registry", "envvars"],
        ["restorepoints", "snapshots", "restorepoints"],
        ["appinsights", "processes", "appinsights"],
        ["apphistory", "processes", "apphistory"],
        ["users", "processes", "users"],
        ["hardware", "perfmon", "hardware"],
        ["powerplans", "perfmon", "powerplans"],
        ["taskscheduler", "startup", "taskscheduler"],
        ["ostools", "quicktools", "ostools"],
        ["windowsupdate", "programs", "windowsupdate"],
      ];

      for (const [legacyRoute, expectedHub, expectedTab] of expectedMappings) {
        expect(HUB_ROUTE_ALIASES[legacyRoute]).toEqual({
          hub: expectedHub,
          tab: expectedTab,
        });

        const { targetPage, resolvedIntent } = resolveHubNavigation(legacyRoute);
        expect(targetPage).toBe(expectedHub);
        expect(resolvedIntent).not.toBeNull();
        expect(resolvedIntent).toMatchObject({
          targetPage: expectedHub,
          tab: expectedTab,
        });
        expect(typeof resolvedIntent?.nonce).toBe("number");
        expect(Number.isFinite(resolvedIntent?.nonce)).toBe(true);
      }
    });

    it("preserves explicit intent payload properties and allows overriding tab on aliased routes", () => {
      const { targetPage, resolvedIntent } = resolveHubNavigation("drivers", {
        query: "nvlddmkm",
        severity: "critical",
        tab: "custom-tab",
      });

      expect(targetPage).toBe("services");
      expect(resolvedIntent).toMatchObject({
        targetPage: "services",
        tab: "custom-tab",
        query: "nvlddmkm",
        severity: "critical",
      });
    });

    it("passes primary hub routes through directly with null intent when no payload is provided", () => {
      for (const directPage of ["dashboard", "bsod", "network", "security", "registry", "snapshots"]) {
        const resultWithoutInput = resolveHubNavigation(directPage);
        expect(resultWithoutInput).toEqual({
          targetPage: directPage,
          resolvedIntent: null,
        });

        const resultWithEmptyObject = resolveHubNavigation(directPage, {});
        expect(resultWithEmptyObject).toEqual({
          targetPage: directPage,
          resolvedIntent: null,
        });
      }
    });

    it("attaches intent payload and nonce when navigating directly to a primary hub route with parameters", () => {
      const { targetPage, resolvedIntent } = resolveHubNavigation("processes", {
        pid: 4242,
        query: "explorer.exe",
      });

      expect(targetPage).toBe("processes");
      expect(resolvedIntent).toMatchObject({
        targetPage: "processes",
        pid: 4242,
        query: "explorer.exe",
      });
      expect(typeof resolvedIntent?.nonce).toBe("number");
    });
  });

  describe("NavigationIntentProvider & controller lifecycle", () => {
    it("increments nonce across sequential navigateWithIntent calls and invokes onNavigatePage with resolved hub", () => {
      let fakeNow = 1_700_000_000_000;
      vi.spyOn(Date, "now").mockImplementation(() => {
        fakeNow += 10;
        return fakeNow;
      });

      const onNavigatePage = vi.fn();
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <NavigationIntentProvider onNavigatePage={onNavigatePage}>
          {children}
        </NavigationIntentProvider>
      );

      const { result } = renderHook(() => useNavigationIntent(), { wrapper });
      expect(result.current.intent).toBeNull();

      act(() => {
        result.current.navigateWithIntent("drivers", { query: "acpi" });
      });

      expect(onNavigatePage).toHaveBeenLastCalledWith("services");
      const firstIntent = result.current.intent;
      expect(firstIntent).not.toBeNull();
      expect(firstIntent).toMatchObject({
        targetPage: "services",
        tab: "drivers",
        query: "acpi",
      });

      act(() => {
        result.current.navigateWithIntent("firewall", { severity: "high" });
      });

      expect(onNavigatePage).toHaveBeenLastCalledWith("security");
      const secondIntent = result.current.intent;
      expect(secondIntent).not.toBeNull();
      expect(secondIntent).toMatchObject({
        targetPage: "security",
        tab: "firewall",
        severity: "high",
      });

      expect(secondIntent!.nonce).toBeGreaterThan(firstIntent!.nonce);
      expect(onNavigatePage).toHaveBeenCalledTimes(2);
    });

    it("clears active intent via clearIntent() and guards against stale nonce clearing", () => {
      let fakeNow = 1_700_000_000_000;
      vi.spyOn(Date, "now").mockImplementation(() => {
        fakeNow += 10;
        return fakeNow;
      });

      const onNavigatePage = vi.fn();
      const wrapper = ({ children }: { children: React.ReactNode }) => (
        <NavigationIntentProvider onNavigatePage={onNavigatePage}>
          {children}
        </NavigationIntentProvider>
      );

      const { result } = renderHook(() => useNavigationIntent(), { wrapper });

      act(() => {
        result.current.navigateWithIntent("envvars", { query: "PATH" });
      });
      const firstNonce = result.current.intent!.nonce;

      // Navigate again before first consumer clears its nonce
      act(() => {
        result.current.navigateWithIntent("hostsfile", { query: "localhost" });
      });
      const secondNonce = result.current.intent!.nonce;
      expect(secondNonce).not.toBe(firstNonce);

      // Stale nonce must NOT wipe out the newer intent
      act(() => {
        result.current.clearIntent(firstNonce);
      });
      expect(result.current.intent?.nonce).toBe(secondNonce);

      // Matching nonce clears the intent
      act(() => {
        result.current.clearIntent(secondNonce);
      });
      expect(result.current.intent).toBeNull();

      // Unconditional clearIntent() also clears any active intent
      act(() => {
        result.current.navigateWithIntent("restorepoints");
      });
      expect(result.current.intent).toMatchObject({
        targetPage: "snapshots",
        tab: "restorepoints",
      });

      act(() => {
        result.current.clearIntent();
      });
      expect(result.current.intent).toBeNull();
    });

    it("provides safe no-op defaults when used outside NavigationIntentProvider", () => {
      const { result } = renderHook(() => useNavigationIntent());
      expect(result.current.intent).toBeNull();

      act(() => {
        result.current.navigateWithIntent("drivers");
        result.current.clearIntent();
      });

      expect(result.current.intent).toBeNull();
    });
  });
});
