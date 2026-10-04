import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import SecurityDashboard from "./SecurityDashboard";
import { api } from "../api";
import type { SecurityDashboardData } from "../types";

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      getSecurityDashboard: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("SecurityDashboard component", () => {
  const sampleData: SecurityDashboardData = {
    defender: {
      enabled: true,
      real_time_protection: true,
      last_scan_time: "2026-10-02 14:00:00",
      signature_age_days: 0,
      threats_found: 0,
      quick_scan_age_days: 1,
    },
    firewall_profiles: [
      {
        name: "Domain",
        enabled: true,
        default_inbound_action: "Block",
        default_outbound_action: "Allow",
      },
    ],
    bitlocker_volumes: [
      {
        drive_letter: "C:",
        protection_status: "Protected",
        encryption_percentage: 100,
        encryption_method: "XTS-AES 128",
      },
    ],
    uac: {
      level: 3,
      description: "Always notify",
    },
    open_ports: [],
    security_updates: [],
    overall_score: 95,
    overall_status: "secure",
    issues: [],
    last_checked: "2026-10-02 14:00:00",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.diagnostics.getSecurityDashboard).mockResolvedValue(sampleData);
  });

  it("renders security score and defender status", async () => {
    render(<SecurityDashboard />);

    expect(await screen.findByText("95")).toBeInTheDocument();
    expect(screen.getByText("Windows Defender")).toBeInTheDocument();
  });
});
