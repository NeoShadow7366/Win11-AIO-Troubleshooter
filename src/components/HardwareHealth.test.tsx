import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import HardwareHealth from "./HardwareHealth";
import { api } from "../api";
import type { HardwareHealth as HardwareHealthType } from "../types";

vi.mock("../api", () => ({
  api: {
    hardware: {
      getHardwareHealth: vi.fn(),
      startLhm: vi.fn(),
      stopLhm: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
}));

vi.mock("../hooks/useSettings", () => ({
  useSettings: () => ({ hardwareRefreshMs: 10000 }),
}));

describe("HardwareHealth component", () => {
  const sampleData: HardwareHealthType = {
    cpu_temps: [
      { zone: "ACPI\\CPU_Core_0", temperature_c: 54 },
      { zone: "ACPI\\CPU_Package", temperature_c: 62 },
    ],
    gpu_info: {
      name: "NVIDIA GeForce RTX 4080",
      temperature_c: 48,
      utilization_pct: 22,
      fan_speed_pct: 35,
    },
    disk_health: [
      {
        name: "Samsung SSD 980 PRO 1TB",
        media_type: "SSD",
        health_status: "Healthy",
        operational_status: "OK",
        size_bytes: 1000204886016,
        temperature_c: 41,
        power_on_hours: 4200,
        read_errors: 0,
        write_errors: 0,
        wear_percentage: 12,
      },
    ],
    ram_info: {
      modules: [
        { manufacturer: "Corsair", speed_mhz: 6000, capacity_bytes: 17179869184 },
        { manufacturer: "Corsair", speed_mhz: 6000, capacity_bytes: 17179869184 },
      ],
      total_capacity_bytes: 34359738368,
      speed_mhz: 6000,
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.hardware.getHardwareHealth).mockResolvedValue(sampleData);
    vi.mocked(api.hardware.startLhm).mockResolvedValue(undefined);
  });

  it("renders CPU, GPU, RAM, and Disk metrics when loaded", async () => {
    render(<HardwareHealth />);

    // CPU temperatures
    expect(await screen.findByText("54")).toBeInTheDocument();
    expect(screen.getByText("62")).toBeInTheDocument();

    // GPU
    expect(screen.getByText("NVIDIA GeForce RTX 4080")).toBeInTheDocument();
    expect(screen.getByText("22%")).toBeInTheDocument();
    expect(screen.getByText("35%")).toBeInTheDocument();

    // RAM
    expect(screen.getByText("32.0 GB")).toBeInTheDocument();
    expect(screen.getByText("6000 MHz")).toBeInTheDocument();
    expect(screen.getAllByText("Corsair")).toHaveLength(2);

    // Disk
    expect(screen.getByText("Samsung SSD 980 PRO 1TB")).toBeInTheDocument();
    expect(screen.getByText("41°C")).toBeInTheDocument();
    expect(screen.getByText("12%")).toBeInTheDocument();
  });

  it("triggers refresh when clicking refresh button", async () => {
    render(<HardwareHealth />);

    await screen.findByText("NVIDIA GeForce RTX 4080");
    expect(api.hardware.getHardwareHealth).toHaveBeenCalledTimes(1);

    const refreshButton = screen.getByTitle("Refresh");
    fireEvent.click(refreshButton);

    await waitFor(() => {
      expect(api.hardware.getHardwareHealth).toHaveBeenCalledTimes(2);
    });
  });
});
