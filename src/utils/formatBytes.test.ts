import { describe, it, expect } from "vitest";
import { formatBytes } from "./formatBytes";

describe("formatBytes utility", () => {
  it("formats 0 bytes correctly", () => {
    expect(formatBytes(0)).toBe("0 B");
  });

  it("formats bytes, kilobytes, megabytes, and gigabytes", () => {
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1048576)).toBe("1.0 MB");
    expect(formatBytes(1073741824)).toBe("1.0 GB");
  });

  it("respects decimal places parameter", () => {
    expect(formatBytes(1536, 0)).toBe("2 KB");
    expect(formatBytes(1536, 2)).toBe("1.50 KB");
  });

  it("handles negative and invalid values gracefully", () => {
    expect(formatBytes(-1024)).toBe("0 B");
    expect(formatBytes(NaN)).toBe("0 B");
  });
});
