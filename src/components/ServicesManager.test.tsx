import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ServicesManager from "./ServicesManager";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    services: {
      getServices: vi.fn(),
      getServiceInsights: vi.fn(),
      startService: vi.fn(),
      stopService: vi.fn(),
      restartService: vi.fn(),
      getFavorites: vi.fn(),
      addFavorite: vi.fn(),
      removeFavorite: vi.fn(),
    },
    system: {
      openServicesMsc: vi.fn(),
      openPathInExplorer: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn(),
}));

describe("ServicesManager component", () => {
  const sampleServices = [
    {
      name: "wuauserv",
      display_name: "Windows Update",
      status: "Running",
      start_type: "Automatic",
    },
    {
      name: "Spooler",
      display_name: "Print Spooler",
      status: "Stopped",
      start_type: "Manual",
    },
    {
      name: "bthserv",
      display_name: "Bluetooth Support Service",
      status: "Running",
      start_type: "Manual",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.services.getServices).mockResolvedValue(sampleServices);
    vi.mocked(api.services.getFavorites).mockResolvedValue([]);
  });

  it("renders services list and counts", async () => {
    render(<ServicesManager />);

    expect(await screen.findByText("Windows Update")).toBeInTheDocument();
    expect(screen.getByText("Print Spooler")).toBeInTheDocument();
    expect(screen.getByText("Bluetooth Support Service")).toBeInTheDocument();
  });

  it("filters services by running/stopped status tab", async () => {
    render(<ServicesManager />);

    expect(await screen.findByText("Windows Update")).toBeInTheDocument();

    // Click 'Stopped' tab
    const stoppedTab = screen.getByRole("button", { name: /Stopped/i });
    fireEvent.click(stoppedTab);

    await waitFor(() => {
      expect(screen.getByText("Print Spooler")).toBeInTheDocument();
      expect(screen.queryByText("Windows Update")).not.toBeInTheDocument();
    });
  });

  it("opens service insight panel on row click", async () => {
    vi.mocked(api.services.getServiceInsights).mockResolvedValueOnce({
      description: "Enables the detection, download, and installation of updates for Windows.",
      executable_path: "C:\\Windows\\system32\\svchost.exe -k netsvcs -p",
      start_mode: "Automatic",
      state: "Running",
      process_id: 1234,
    });

    render(<ServicesManager />);

    const row = await screen.findByText("Windows Update");
    fireEvent.click(row);

    expect(api.services.getServiceInsights).toHaveBeenCalledWith("wuauserv");
    expect(await screen.findByText(/Enables the detection, download, and installation/i)).toBeInTheDocument();
  });
});
