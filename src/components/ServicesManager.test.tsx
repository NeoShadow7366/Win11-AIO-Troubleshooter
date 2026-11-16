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
      setServiceStartType: vi.fn(),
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
    vi.mocked(api.services.setServiceStartType).mockResolvedValue("Startup type updated");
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

  it("opens service insight panel on row click and allows changing startup type", async () => {
    vi.mocked(api.services.getServiceInsights).mockResolvedValue({
      description: "Enables print queue management.",
      executable_path: "C:\\Windows\\System32\\spoolsv.exe",
      start_mode: "Manual",
      state: "Stopped",
      process_id: 2468,
    });

    render(<ServicesManager />);

    const row = await screen.findByText("Print Spooler");
    fireEvent.click(row);

    expect(api.services.getServiceInsights).toHaveBeenCalledWith("Spooler");
    expect(await screen.findByText(/Enables print queue management/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /View Process/i })).toBeInTheDocument();

    const disabledBtn = screen.getByRole("button", { name: "Disabled" });
    fireEvent.click(disabledBtn);

    await waitFor(() => {
      expect(api.services.setServiceStartType).toHaveBeenCalledWith("Spooler", "Disabled");
    });
  });

  it("requires ConfirmDialog confirmation before stopping a running service", async () => {
    vi.mocked(api.services.stopService).mockResolvedValue("Stopped wuauserv");

    render(<ServicesManager />);

    expect(await screen.findByText("Windows Update")).toBeInTheDocument();

    const stopBtn = screen.getByRole("button", { name: "Stop Windows Update" });
    fireEvent.click(stopBtn);

    // Must NOT stop immediately before user confirms
    expect(api.services.stopService).not.toHaveBeenCalled();

    const dialog = screen.getByRole("dialog");
    expect(dialog).toBeInTheDocument();
    expect(screen.getByText(/Stop Running Service/i)).toBeInTheDocument();

    const confirmBtn = screen.getByRole("button", { name: "Stop Service" });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(api.services.stopService).toHaveBeenCalledWith("wuauserv");
    });
  });

  it("supports roving tabindex and ArrowDown/Home/End keyboard navigation across grid rows", async () => {
    render(<ServicesManager />);

    expect(await screen.findByText("Windows Update")).toBeInTheDocument();

    const grid = screen.getByRole("grid", { name: "Windows services" });
    expect(grid).toHaveAttribute("aria-rowcount", "3");

    const rows = screen.getAllByRole("row");
    expect(rows[0]).toHaveAttribute("tabindex", "0");
    expect(rows[0]).toHaveAttribute("aria-rowindex", "1");
    expect(rows[1]).toHaveAttribute("tabindex", "-1");
    expect(rows[2]).toHaveAttribute("tabindex", "-1");

    rows[0].focus();
    fireEvent.keyDown(rows[0], { key: "ArrowDown" });
    expect(rows[1]).toHaveFocus();
    expect(rows[1]).toHaveAttribute("tabindex", "0");
    expect(rows[0]).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(rows[1], { key: "End" });
    expect(rows[2]).toHaveFocus();
    expect(rows[2]).toHaveAttribute("aria-rowindex", "3");

    fireEvent.keyDown(rows[2], { key: "Home" });
    expect(rows[0]).toHaveFocus();
  });
});
