import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import PerformanceMonitor from "./PerformanceMonitor";
import { api } from "../api";
import type { SystemStats } from "../types";

vi.mock("../api", () => ({
  api: {
    system: {
      getSystemStats: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

vi.mock("../hooks/useSettings", () => ({
  useSettings: () => ({ dashboardRefreshMs: 5000 }),
}));

describe("PerformanceMonitor component", () => {
  const sampleStats: SystemStats = {
    cpu_usage: 24.5,
    per_core_usage: [20, 25, 30, 22],
    ram_used: 16000000000,
    ram_total: 32000000000,
    ram_available: 16000000000,
    swap_used: 0,
    swap_total: 4000000000,
    ram_cached: 2000000000,
    ram_committed: 18000000000,
    ram_commit_limit: 36000000000,
    ram_paged_pool: 500000000,
    ram_non_paged_pool: 300000000,
    disk_used: 100000000000,
    disk_total: 500000000000,
    disk_read_bytes: 5242880,
    disk_write_bytes: 2097152,
    net_rx_bytes: 10485760,
    net_tx_bytes: 2097152,
    internal_ip: "192.168.1.100",
    external_ip: "203.0.113.1",
    disks: [],
    gpu_usage: 18.0,
    gpu_memory_used: 2048,
    gpu_memory_total: 8192,
    cpu_speed_mhz: 3600,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.getSystemStats).mockResolvedValue(sampleStats);
  });

  it("fetches system statistics and renders performance charts", async () => {
    render(<PerformanceMonitor />);

    await waitFor(() => {
      expect(api.system.getSystemStats).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText(/CPU Usage/i)).toBeInTheDocument();
    expect(screen.getByText(/Memory Usage/i)).toBeInTheDocument();
    expect(screen.getByText(/Disk Read/i)).toBeInTheDocument();
    expect(screen.getByText(/Download/i)).toBeInTheDocument();
  });
});
