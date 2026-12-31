import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import DriverManager from "./DriverManager";
import { api } from "../api";
import type { DriverInfo } from "../types";

vi.mock("../api", () => ({
  api: {
    maintenance: {
      getDrivers: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("../contexts/AppContexts", () => ({
  usePageVisible: () => true,
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
  useNavigate: () => vi.fn(),
}));

describe("DriverManager component", () => {
  const sampleDrivers: DriverInfo[] = [
    {
      name: "NVIDIA GeForce RTX 4080",
      device_name: "NVIDIA GeForce RTX 4080",
      device_class: "Display",
      driver_version: "560.94",
      driver_date: "2026-08-20",
      manufacturer: "NVIDIA",
      status: "OK",
      is_signed: true,
      inf_name: "oem12.inf",
      has_problem: false,
      problem_code: null,
      problem_description: null,
      pnp_problem_code: null,
    },
    {
      name: "Realtek Gaming 2.5GbE Family Controller",
      device_name: "Realtek Gaming 2.5GbE Family Controller",
      device_class: "Net",
      driver_version: "10.068.0815.2023",
      driver_date: "2023-08-15",
      manufacturer: "Realtek",
      status: "Error",
      is_signed: false,
      inf_name: "netrt640.inf",
      has_problem: true,
      problem_code: 10,
      problem_description: "This device cannot start.",
      pnp_problem_code: 10,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.maintenance.getDrivers).mockResolvedValue(sampleDrivers);
  });

  it("loads and displays device drivers list", async () => {
    render(<DriverManager />);

    await waitFor(() => {
      expect(api.maintenance.getDrivers).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText("NVIDIA GeForce RTX 4080")).toBeInTheDocument();
    expect(screen.getByText("Realtek Gaming 2.5GbE Family Controller")).toBeInTheDocument();
  });

  it("filters drivers based on search input", async () => {
    render(<DriverManager />);

    expect(await screen.findByText("NVIDIA GeForce RTX 4080")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Search drivers\.\.\./i);
    fireEvent.change(searchInput, { target: { value: "Realtek" } });

    expect(screen.queryByText("NVIDIA GeForce RTX 4080")).not.toBeInTheDocument();
    expect(screen.getByText("Realtek Gaming 2.5GbE Family Controller")).toBeInTheDocument();
  });
});
