import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import ReliabilityHistory from "./ReliabilityHistory";
import { api } from "../api";
import type { ReliabilityRecord, StabilityIndexEntry } from "../types";

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      getReliabilityRecords: vi.fn(),
      getStabilityIndex: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("ReliabilityHistory component", () => {
  const sampleRecords: ReliabilityRecord[] = [
    {
      time_generated: "2026-10-02T10:30:00Z",
      event_identifier: 1000,
      source_name: "Application Error",
      message: "Faulting application name: test.exe",
      record_type: "ApplicationFailure",
      product_name: "test.exe",
      log_file: "Application",
    },
  ];

  const sampleStability: StabilityIndexEntry[] = [
    {
      date: "2026-10-02",
      stability_index: 8.5,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.diagnostics.getReliabilityRecords).mockResolvedValue(sampleRecords);
    vi.mocked(api.diagnostics.getStabilityIndex).mockResolvedValue(sampleStability);
  });

  it("renders stability index and reliability events properly", async () => {
    render(<ReliabilityHistory />);

    expect(await screen.findByText("Faulting application name: test.exe")).toBeInTheDocument();
  });
});
