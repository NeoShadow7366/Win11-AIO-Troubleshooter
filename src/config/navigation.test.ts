import { describe, it, expect } from "vitest";
import {
  PRIMARY_HUB_IDS,
  STANDALONE_PAGE_IDS,
  PIVOT_HUB_TABS,
  SHORTCUT_PAGES,
  PAGE_TITLES,
  PAGE_DESCRIPTIONS,
  isStandalonePage,
  formatHeaderTitle,
} from "./navigation";
import { HUB_ROUTE_ALIASES } from "../hooks/useNavigationIntent";

describe("Canonical Navigation & Help Metadata Registry", () => {
  it("defines non-empty PAGE_TITLES and PAGE_DESCRIPTIONS for all 16 primary hubs and settings", () => {
    expect(PRIMARY_HUB_IDS).toHaveLength(16);
    expect(PRIMARY_HUB_IDS).toContain("aidiagnostics");
    expect(PAGE_TITLES["aidiagnostics"]).toBe("AI Diagnostics");

    for (const hubId of [...PRIMARY_HUB_IDS, "settings"]) {
      expect(PAGE_TITLES[hubId], `Missing title for ${hubId}`).toBeTruthy();
      expect(PAGE_TITLES[hubId].trim().length).toBeGreaterThan(0);
      expect(PAGE_DESCRIPTIONS[hubId], `Missing description for ${hubId}`).toBeTruthy();
      expect(PAGE_DESCRIPTIONS[hubId].trim().length).toBeGreaterThan(20);
    }
  });

  it("defines non-empty PAGE_TITLES and PAGE_DESCRIPTIONS for every Pivot Hub and all sub-tab IDs", () => {
    const pivotHubEntries = Object.entries(PIVOT_HUB_TABS);
    expect(pivotHubEntries).toHaveLength(11);

    for (const [hubId, tabIds] of pivotHubEntries) {
      expect(PRIMARY_HUB_IDS).toContain(hubId);
      expect(isStandalonePage(hubId)).toBe(false);
      expect(tabIds.length).toBeGreaterThanOrEqual(2);

      for (const tabId of tabIds) {
        expect(PAGE_TITLES[tabId], `Missing title for sub-tab ${hubId}:${tabId}`).toBeTruthy();
        expect(PAGE_TITLES[tabId].trim().length).toBeGreaterThan(0);
        expect(
          PAGE_DESCRIPTIONS[tabId],
          `Missing description for sub-tab ${hubId}:${tabId}`
        ).toBeTruthy();
        expect(PAGE_DESCRIPTIONS[tabId].trim().length).toBeGreaterThan(20);
      }
    }

    // Verify all 16 legacy/deep-link HUB_ROUTE_ALIASES have metadata and match PIVOT_HUB_TABS
    const aliasEntries = Object.entries(HUB_ROUTE_ALIASES);
    expect(aliasEntries).toHaveLength(16);
    for (const [aliasId, { hub, tab }] of aliasEntries) {
      expect(PIVOT_HUB_TABS[hub]).toContain(tab);
      expect(PAGE_TITLES[aliasId]?.trim().length).toBeGreaterThan(0);
      expect(PAGE_DESCRIPTIONS[aliasId]?.trim().length).toBeGreaterThan(20);
    }
  });

  it("aligns SHORTCUT_PAGES (Ctrl+1..9) with Hub IDs and Sidebar Ctrl+4 = perfmon", () => {
    expect(SHORTCUT_PAGES).toEqual([
      "dashboard",
      "processes",
      "services",
      "perfmon",
      "network",
      "quicktools",
      "startup",
      "eventviewer",
      "appinsights",
    ]);

    // Ctrl+1..8 are direct primary Hub IDs
    for (const shortcutId of SHORTCUT_PAGES.slice(0, 8)) {
      expect(PRIMARY_HUB_IDS).toContain(shortcutId);
    }

    // Every shortcut target has title & description and resolves cleanly
    for (const shortcutId of SHORTCUT_PAGES) {
      expect(PAGE_TITLES[shortcutId]).toBeTruthy();
      expect(PAGE_DESCRIPTIONS[shortcutId]).toBeTruthy();
      const isPrimary = (PRIMARY_HUB_IDS as readonly string[]).includes(shortcutId);
      const isAlias = Boolean(HUB_ROUTE_ALIASES[shortcutId]);
      expect(isPrimary || isAlias).toBe(true);
    }
  });

  it("identifies standalone non-pivot pages and formats dynamic hub/sub-tab titles", () => {
    for (const id of STANDALONE_PAGE_IDS) {
      expect(isStandalonePage(id)).toBe(true);
    }
    expect(isStandalonePage("aidiagnostics")).toBe(true);
    expect(isStandalonePage("processes")).toBe(false);

    expect(formatHeaderTitle("dashboard", null)).toBe("Dashboard");
    expect(formatHeaderTitle("aidiagnostics", null)).toBe("AI Diagnostics");
    expect(formatHeaderTitle("processes", "processes")).toBe("Processes & Apps");
    expect(formatHeaderTitle("processes", "appinsights")).toBe("Processes & Apps — App Insights");
    expect(formatHeaderTitle("bsod", "investigation")).toBe(
      "Stability & Crash Center — Root-Cause Hypotheses"
    );
  });
});
