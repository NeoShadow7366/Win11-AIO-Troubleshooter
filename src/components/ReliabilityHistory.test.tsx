import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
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

const DAY_MS = 24 * 60 * 60 * 1000;

describe("ReliabilityHistory component", () => {
  let sampleRecords: ReliabilityRecord[];
  let sampleStability: StabilityIndexEntry[];

  beforeEach(() => {
    vi.clearAllMocks();

    const recentDate = new Date(Date.now() - 2 * DAY_MS);
    const recentIso = recentDate.toISOString();
    const recentYmd = recentIso.slice(0, 10);

    sampleRecords = [
      {
        time_generated: recentIso,
        event_identifier: 1000,
        source_name: "Application Error",
        message: "Faulting application name: test.exe",
        record_type: "ApplicationFailure",
        product_name: "test.exe",
        log_file: "Application",
      },
    ];

    sampleStability = [
      {
        date: recentYmd,
        stability_index: 8.5,
      },
    ];

    vi.mocked(api.diagnostics.getReliabilityRecords).mockResolvedValue(sampleRecords);
    vi.mocked(api.diagnostics.getStabilityIndex).mockResolvedValue(sampleStability);
  });

  it("renders stability index and reliability events properly", async () => {
    render(<ReliabilityHistory />);

    expect(await screen.findByText("Faulting application name: test.exe")).toBeInTheDocument();
    expect(screen.getByText("8.50")).toBeInTheDocument();
  });

  it("renders empty state cleanly when no reliability records exist", async () => {
    vi.mocked(api.diagnostics.getReliabilityRecords).mockResolvedValue([]);
    vi.mocked(api.diagnostics.getStabilityIndex).mockResolvedValue([]);

    render(<ReliabilityHistory />);

    expect(await screen.findByText("No events for the selected filters")).toBeInTheDocument();
    expect(screen.getByText("No stability data available")).toBeInTheDocument();
  });

  it("filters events accurately when switching time ranges between 7 days and All", async () => {
    const twoDaysAgoIso = new Date(Date.now() - 2 * DAY_MS).toISOString();
    const fifteenDaysAgoIso = new Date(Date.now() - 15 * DAY_MS).toISOString();
    const fourMonthsAgoIso = new Date(Date.now() - 120 * DAY_MS).toISOString();

    vi.mocked(api.diagnostics.getReliabilityRecords).mockResolvedValue([
      {
        time_generated: twoDaysAgoIso,
        event_identifier: 1000,
        source_name: "Application Error",
        message: "Recent crash: app_recent.exe",
        record_type: "ApplicationFailure",
        product_name: "app_recent.exe",
        log_file: "Application",
      },
      {
        time_generated: fifteenDaysAgoIso,
        event_identifier: 1001,
        source_name: "Application Error",
        message: "Mid-range crash: app_15d.exe",
        record_type: "Warning",
        product_name: "app_15d.exe",
        log_file: "Application",
      },
      {
        time_generated: fourMonthsAgoIso,
        event_identifier: 1002,
        source_name: "Windows Error Reporting",
        message: "Historical crash: app_120d.exe",
        record_type: "WindowsFailure",
        product_name: "Windows",
        log_file: "System",
      },
    ]);

    render(<ReliabilityHistory />);

    // Default 30-day window shows 2d and 15d records, hides 120d record
    expect(await screen.findByText("Recent crash: app_recent.exe")).toBeInTheDocument();
    expect(screen.getByText("Mid-range crash: app_15d.exe")).toBeInTheDocument();
    expect(screen.queryByText("Historical crash: app_120d.exe")).not.toBeInTheDocument();

    // Switching to 7 days hides 15d record while keeping 2d record
    fireEvent.click(screen.getByRole("button", { name: "7 days" }));
    expect(screen.getByText("Recent crash: app_recent.exe")).toBeInTheDocument();
    expect(screen.queryByText("Mid-range crash: app_15d.exe")).not.toBeInTheDocument();
    expect(screen.queryByText("Historical crash: app_120d.exe")).not.toBeInTheDocument();

    // Switching to All reveals all historical records
    fireEvent.click(screen.getByRole("button", { name: "All" }));
    expect(screen.getByText("Recent crash: app_recent.exe")).toBeInTheDocument();
    expect(screen.getByText("Mid-range crash: app_15d.exe")).toBeInTheDocument();
    expect(screen.getByText("Historical crash: app_120d.exe")).toBeInTheDocument();
  });
});
