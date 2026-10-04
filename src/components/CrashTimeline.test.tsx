import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import CrashTimeline from "./CrashTimeline";
import { api } from "../api";
import type { CrashTimelineResult } from "../types";

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      getCrashTimeline: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("CrashTimeline component", () => {
  const sampleTimeline: CrashTimelineResult = {
    events: [
      {
        timestamp: "2026-10-02T15:30:00Z",
        kind: "bsod_record",
        severity: "critical",
        title: "SYSTEM_SERVICE_EXCEPTION (0x0000003B)",
        summary: "Bug check occurred at memory address 0xfffff8023192.",
        details: [["BugCheckCode", "0x0000003B"]],
        correlated: true,
      },
    ],
    crash_timestamps: ["2026-10-02T15:30:00Z"],
    total_crashes: 1,
    total_app_crashes: 0,
    date_range_days: 30,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.diagnostics.getCrashTimeline).mockResolvedValue(sampleTimeline);
  });

  it("renders timeline events and summary counts", async () => {
    render(<CrashTimeline />);

    expect(await screen.findByText("SYSTEM_SERVICE_EXCEPTION (0x0000003B)")).toBeInTheDocument();
    expect(screen.getByText(/Bug check occurred at memory address/)).toBeInTheDocument();
  });
});
