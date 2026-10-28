import { describe, it, expect, vi, beforeEach } from "vitest";
import { isNewerVersion, checkForUpdates } from "./updateChecker";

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
  });

  describe("checkForUpdates", () => {
    beforeEach(() => {
      localStorage.clear();
      vi.restoreAllMocks();
    });

    it("returns update info when remote release is newer and force is true", async () => {
      const mockRelease = {
        tag_name: "v2.6.0",
        html_url: "https://github.com/test/release/2.6.0",
        body: "Fixed several bugs and improved performance",
      };

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockRelease,
      } as Response);

      const result = await checkForUpdates(true);
      expect(result).not.toBeNull();
      expect(result?.isNewer).toBe(true);
      expect(result?.latestVersion).toBe("2.6.0");
      expect(result?.downloadUrl).toBe(mockRelease.html_url);
    });

    it("returns null when remote is equal or older", async () => {
      const mockRelease = {
        tag_name: "v2.5.0",
        html_url: "https://github.com/test/release/2.5.0",
        body: "Current version",
      };

      globalThis.fetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => mockRelease,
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
