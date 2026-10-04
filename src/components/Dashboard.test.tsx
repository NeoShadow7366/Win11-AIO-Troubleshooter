import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Dashboard from "./Dashboard";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    system: {
      getSystemStats: vi.fn(),
      getSystemSpecs: vi.fn(),
      getHealthScore: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

export const mockNavigate = vi.fn();
vi.mock("./Layout", () => ({
  usePageVisible: () => true,
  useTheme: () => ({ theme: "dark", toggleTheme: vi.fn() }),
  useNavigate: () => mockNavigate,
}));

vi.mock("../hooks/useSettings", () => ({
  useSettings: () => ({
    settings: {
      dashboardRefreshInterval: "2s",
      processRefreshInterval: "2s",
      servicesRefreshInterval: "5s",
      closeToTray: false,
      systemTrayEnabled: true,
      alertCpuThreshold: 90,
      alertRamThreshold: 90,
      alertDiskThreshold: 90,
      alertAutoRefresh: true,
      alertAutoRefreshInterval: "30s",
      netDefaultPingHost: "8.8.8.8",
      netDefaultTracerouteHost: "8.8.8.8",
      netDefaultDnsHost: "google.com",
    },
    updateSetting: vi.fn(),
  }),
}));

describe("Dashboard component", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.mocked(api.system.getSystemStats).mockResolvedValue({
      cpu_usage: 25.5,
      per_core_usage: [20, 30],
      ram_used: 8 * 1024 * 1024 * 1024,
      ram_total: 16 * 1024 * 1024 * 1024,
      disk_used: 100 * 1024 * 1024 * 1024,
      disk_total: 500 * 1024 * 1024 * 1024,
      disks: [
        {
          name: "Local Disk",
          mount_point: "C:",
          disk_type: "SSD",
          file_system: "NTFS",
          total: 500 * 1024 * 1024 * 1024,
          used: 100 * 1024 * 1024 * 1024,
        },
      ],
      internal_ip: "192.168.1.50",
      external_ip: "203.0.113.1",
      net_rx_bytes: 1000000,
      net_tx_bytes: 500000,
      gpu_usage: 15,
      gpu_memory_used: 2048,
      gpu_memory_total: 8192,
      cpu_speed_mhz: 3600,
      disk_read_bytes: 1024,
      disk_write_bytes: 2048,
      ram_available: 8 * 1024 * 1024 * 1024,
      swap_used: 0,
      swap_total: 4 * 1024 * 1024 * 1024,
      ram_cached: 2 * 1024 * 1024 * 1024,
      ram_committed: 10 * 1024 * 1024 * 1024,
      ram_commit_limit: 20 * 1024 * 1024 * 1024,
      ram_paged_pool: 512 * 1024 * 1024,
      ram_non_paged_pool: 256 * 1024 * 1024,
    });

    vi.mocked(api.system.getSystemSpecs).mockResolvedValue({
      os_version: "Windows 11 Pro 23H2",
      cpu_name: "AMD Ryzen 7 7800X3D",
      gpu_name: "NVIDIA GeForce RTX 4080",
      uptime: "3 days, 4 hours",
      hostname: "WORKSTATION-PRO",
    });

    vi.mocked(api.system.getHealthScore).mockResolvedValue({
      overall_score: 95,
      overall_status: "Excellent",
      categories: [
        {
          name: "CPU Usage",
          score: 100,
          icon: "Cpu",
          status: "Optimal",
          detail: "CPU load is low",
          action: null,
        },
      ],
    });
  });

  it("renders system specifications cleanly", async () => {
    render(<Dashboard />);

    expect(await screen.findByText("AMD Ryzen 7 7800X3D")).toBeInTheDocument();
    expect(await screen.findByText("Windows 11 Pro 23H2")).toBeInTheDocument();
    expect(await screen.findByText("WORKSTATION-PRO")).toBeInTheDocument();
  });

  it("renders 1-click triage assistant with actionable remediation button and routes on click", async () => {
    vi.mocked(api.system.getHealthScore).mockResolvedValueOnce({
      overall_score: 68,
      overall_status: "fair",
      categories: [
        {
          name: "Startup Load",
          score: 55,
          icon: "Rocket",
          status: "warning",
          detail: "16 startup programs detected",
          action: "Disable non-essential startup items",
        },
        {
          name: "Disk Space",
          score: 45,
          icon: "HardDrive",
          status: "critical",
          detail: "Drive C: has less than 15GB remaining",
          action: "Clean temporary files or uninstall apps",
        },
      ],
    });

    render(<Dashboard />);

    expect(await screen.findByText("1-Click Triage Recommendations")).toBeInTheDocument();
    expect(screen.getAllByText("Startup Load").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("16 startup programs detected")).toBeInTheDocument();

    const startupBtn = screen.getByRole("button", { name: /Manage Startup Apps/i });
    expect(startupBtn).toBeInTheDocument();

    const diskBtn = screen.getByRole("button", { name: /Open Disk Analyzer/i });
    expect(diskBtn).toBeInTheDocument();

    fireEvent.click(startupBtn);
    expect(mockNavigate).toHaveBeenCalledWith("startup");

    fireEvent.click(diskBtn);
    expect(mockNavigate).toHaveBeenCalledWith("diskanalyzer");
  });

  it("triggers rescan when clicking Rescan System", async () => {
    render(<Dashboard />);

    const rescanBtn = await screen.findByRole("button", { name: /Rescan System/i });
    expect(rescanBtn).toBeInTheDocument();

    fireEvent.click(rescanBtn);
    expect(api.system.getHealthScore).toHaveBeenCalledTimes(2);
  });
});
