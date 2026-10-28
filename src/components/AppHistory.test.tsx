import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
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
    localStorage.clear();
    vi.mocked(api.diagnostics.getAppHistory).mockResolvedValue(sampleHistory);
  });

  it("renders application history list with resource metrics and formatted CPU Time", async () => {
    render(<AppHistory />);

    const appCell = await screen.findByText("chrome.exe");
    expect(appCell).toBeInTheDocument();

    // Column & summary stat renamed and formatted as human-readable duration (145.2s -> 2m 25s)
    expect(screen.getByRole("button", { name: /^CPU Time$/i })).toBeInTheDocument();
    expect(screen.getByText("Total CPU Time")).toBeInTheDocument();

    const row = appCell.closest("div")!;
    expect(within(row).getByText("2m 25s")).toBeInTheDocument();
    expect(screen.getAllByText("2m 25s").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/145\.2/)).not.toBeInTheDocument();

    expect(screen.getAllByText(/512 MB/).length).toBeGreaterThanOrEqual(1);
  });
});
