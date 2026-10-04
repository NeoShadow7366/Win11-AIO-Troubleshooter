import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import AppHistory from "./AppHistory";
import { api } from "../api";
import type { AppHistoryEntry } from "../types";

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      getAppHistory: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("AppHistory component", () => {
  const sampleHistory: AppHistoryEntry[] = [
    {
      name: "chrome.exe",
      cpu_time_secs: 145.2,
      memory_current_mb: 512.4,
      memory_peak_mb: 768.1,
      disk_read_bytes: 10485760,
      disk_write_bytes: 5242880,
      instance_count: 8,
      net_bytes_sent: 1024,
      net_bytes_recv: 2048,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.diagnostics.getAppHistory).mockResolvedValue(sampleHistory);
  });

  it("renders application history list with resource metrics", async () => {
    render(<AppHistory />);

    expect(await screen.findByText("chrome.exe")).toBeInTheDocument();
    expect(screen.getAllByText(/512 MB/).length).toBeGreaterThanOrEqual(1);
  });
});
