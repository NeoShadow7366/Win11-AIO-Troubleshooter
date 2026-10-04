import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import SmartAlerts from "./SmartAlerts";
import { api } from "../api";
import type { AlertRule, AlertCheckResult } from "../types";

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

vi.mock("../api", () => ({
  api: {
    maintenance: {
      getDefaultAlertRules: vi.fn(),
      checkAlerts: vi.fn(),
    },
  },
}));

describe("SmartAlerts component", () => {
  const sampleRules: AlertRule[] = [
    {
      id: "cpu_high",
      category: "cpu",
      label: "High CPU Usage",
      description: "Alert when CPU usage exceeds 90%",
      threshold: 90,
      enabled: true,
    },
    {
      id: "ram_high",
      category: "ram",
      label: "High Memory Usage",
      description: "Alert when RAM usage exceeds 85%",
      threshold: 85,
      enabled: true,
    },
  ];

  const sampleCheckResult: AlertCheckResult = {
    fired: [
      {
        rule_id: "cpu_high",
        category: "cpu",
        severity: "warning",
        title: "High CPU Detected",
        message: "CPU is running at 94% usage.",
        timestamp: Math.floor(Date.now() / 1000),
        value: 94,
        threshold: 90,
      },
    ],
    cpu_pct: 94,
    ram_pct: 72,
    checked_at: Math.floor(Date.now() / 1000),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(api.maintenance.getDefaultAlertRules).mockResolvedValue(sampleRules);
    vi.mocked(api.maintenance.checkAlerts).mockResolvedValue(sampleCheckResult);
  });

  it("loads default alert rules and executes initial check", async () => {
    render(<SmartAlerts />);

    expect(await screen.findByText("Smart Alerts")).toBeInTheDocument();
    expect(await screen.findByText("High CPU Detected")).toBeInTheDocument();
    expect(screen.getByText("CPU is running at 94% usage.")).toBeInTheDocument();
  });

  it("switches to rules tab and displays configurable rules", async () => {
    render(<SmartAlerts />);

    expect(await screen.findByText("Smart Alerts")).toBeInTheDocument();

    const rulesTab = screen.getByRole("button", { name: /Rules/i });
    fireEvent.click(rulesTab);

    expect(await screen.findByText("High CPU Usage")).toBeInTheDocument();
    expect(screen.getByText("High Memory Usage")).toBeInTheDocument();
  });

  it("triggers manual check on clicking Check Now button", async () => {
    render(<SmartAlerts />);

    expect(await screen.findByText("Smart Alerts")).toBeInTheDocument();

    const checkNowBtn = screen.getByRole("button", { name: /Check Now/i });
    fireEvent.click(checkNowBtn);

    await waitFor(() => {
      expect(api.maintenance.checkAlerts).toHaveBeenCalled();
    });
  });
});
