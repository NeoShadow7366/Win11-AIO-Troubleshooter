import { describe, it, expect, vi, beforeEach } from "vitest";
import { getVersion } from "@tauri-apps/api/app";
import { APP_FALLBACK_VERSION } from "../config/version";
import { isNewerVersion, checkForUpdates } from "./updateChecker";

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn(),
}));

const [fbMajor, fbMinor] = APP_FALLBACK_VERSION.split(".").map((n) => parseInt(n, 10));
const NEWER_VERSION = `${fbMajor}.${fbMinor + 1}.0`;

describe("updateChecker utility", () => {
  describe("isNewerVersion", () => {
    it("returns true when remote is higher minor version", () => {
      expect(isNewerVersion("2.4.0", "2.3.0")).toBe(true);
    });

    it("returns true when remote is higher patch version", () => {
      expect(isNewerVersion("2.3.1", "2.3.0")).toBe(true);
    });

    it("returns true when remote is higher major version", () => {
      expect(isNewerVersion("3.0.0", "2.3.0")).toBe(true);
    });

    it("returns false when versions are identical", () => {
      expect(isNewerVersion("2.3.0", "2.3.0")).toBe(false);
    });

    it("returns false when remote is older version", () => {
      expect(isNewerVersion("2.2.9", "2.3.0")).toBe(false);
      expect(isNewerVersion("1.9.0", "2.3.0")).toBe(false);
    });

    it("handles 'v' prefix gracefully", () => {
      expect(isNewerVersion("v2.4.0", "2.3.0")).toBe(true);
      expect(isNewerVersion("v2.3.0", "v2.3.0")).toBe(false);
    });

    it("handles pre-release and build metadata without NaN", () => {
      // Pre-release of a higher core version is newer than current stable
      expect(isNewerVersion("2.6.0-rc.1", "2.5.0")).toBe(true);
      // Stable is newer than pre-release of the same core version
      expect(isNewerVersion("2.5.0", "2.5.0-rc.1")).toBe(true);
      // Pre-release of the same core version is NOT newer than stable
      expect(isNewerVersion("2.5.0-rc.1", "2.5.0")).toBe(false);
      // Build metadata does not affect precedence
      expect(isNewerVersion("2.5.0+build1", "2.5.0")).toBe(false);
      expect(isNewerVersion("2.5.1+build42", "2.5.0+build99")).toBe(true);
      // Pre-release numeric progression
      expect(isNewerVersion("2.6.0-rc.2", "2.6.0-rc.1")).toBe(true);
      expect(isNewerVersion("2.6.0-rc.1", "2.6.0-rc.2")).toBe(false);
    });
  });

  describe("checkForUpdates", () => {
    beforeEach(() => {
      localStorage.clear();
      vi.clearAllMocks();
      vi.mocked(getVersion).mockRejectedValue(new Error("Outside Tauri runtime"));
    });

    it("returns update info when remote release is newer and force is true", async () => {
      const mockRelease = {
        tag_name: `v${NEWER_VERSION}`,
        html_url: `https://github.com/test/release/${NEWER_VERSION}`,
        body: "Fixed several bugs and improved performance",
      };

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockRelease,
      } as Response);

      const result = await checkForUpdates(true);
      expect(result).not.toBeNull();
      expect(result?.isNewer).toBe(true);
      expect(result?.latestVersion).toBe(NEWER_VERSION);
      expect(result?.downloadUrl).toBe(mockRelease.html_url);
      expect(localStorage.getItem("aio-update-cached-info")).not.toBeNull();
    });

    it("replays cached UpdateInfo during the 24h throttle window when still newer, and suppresses once upgraded", async () => {
      const mockRelease = {
        tag_name: `v${NEWER_VERSION}`,
        html_url: `https://github.com/test/release/${NEWER_VERSION}`,
        body: `Release notes for ${NEWER_VERSION}`,
      };

      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockRelease,
      } as Response);
      globalThis.fetch = fetchMock;

      // Initial unforced check populates last-check timestamp + cached UpdateInfo
      const first = await checkForUpdates(false);
      expect(first?.latestVersion).toBe(NEWER_VERSION);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Subsequent launch within 24h should NOT hit network, yet still return cached UpdateInfo
      const second = await checkForUpdates(false);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(second).toEqual({
        latestVersion: NEWER_VERSION,
        downloadUrl: mockRelease.html_url,
        releaseNotes: mockRelease.body,
        isNewer: true,
      });

      // Simulate user upgrading the app to NEWER_VERSION via Tauri getVersion()
      vi.mocked(getVersion).mockResolvedValue(NEWER_VERSION);
      const afterUpgrade = await checkForUpdates(false);
      expect(afterUpgrade).toBeNull();
      expect(localStorage.getItem("aio-update-cached-info")).toBeNull();
    });

    it("returns null when remote is equal or older", async () => {
      const mockRelease = {
        tag_name: `v${APP_FALLBACK_VERSION}`,
        html_url: `https://github.com/test/release/${APP_FALLBACK_VERSION}`,
        body: "Current version",
      };

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockRelease,
      } as Response);

      const result = await checkForUpdates(true);
      expect(result).toBeNull();
    });

    it("returns null when GitHub API responds with non-OK HTTP status", async () => {
      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
      } as Response);

      const result = await checkForUpdates(true);
      expect(result).toBeNull();
    });

    it("handles fetch failure gracefully", async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error("Network failure"));

      const result = await checkForUpdates(true);
      expect(result).toBeNull();
    });
  });
});
