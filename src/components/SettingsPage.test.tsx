import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import SettingsPage from "./SettingsPage";
import { api } from "../api";
import { checkForUpdates } from "../utils/updateChecker";

const mockNavigate = vi.fn();
const mockToggleTheme = vi.fn();
const mockShowToast = vi.fn();

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../utils/updateChecker", () => ({
  checkForUpdates: vi.fn().mockResolvedValue(null),
}));

vi.mock("../api", () => ({
  api: {
    system: {
      setCloseToTray: vi.fn().mockResolvedValue(undefined),
      setExternalIpEnabled: vi.fn().mockResolvedValue(undefined),
      getSystemStats: vi.fn(),
      openLogDirectory: vi.fn().mockResolvedValue(undefined),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("./Layout", () => ({
  useTheme: () => ({ theme: "dark", toggleTheme: mockToggleTheme }),
  useNavigate: () => mockNavigate,
}));

describe("SettingsPage component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders settings controls, defaults processAutoRefresh to true, and syncs close to tray", async () => {
    render(<SettingsPage />);

    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByText(/Dashboard Refresh/i)).toBeInTheDocument();
    expect(screen.getByText(/Minimize to Tray/i)).toBeInTheDocument();

    const switches = screen.getAllByRole("switch");
    expect(switches[0]).toHaveAttribute("aria-checked", "true");
    expect(switches[1]).toHaveAttribute("aria-checked", "false");

    expect(api.system.setCloseToTray).toHaveBeenCalledWith(false);
  });

  it("requires confirmation for reset defaults and shows toast on confirm", () => {
    render(<SettingsPage />);

    const resetBtn = screen.getByRole("button", { name: /Reset Defaults/i });
    fireEvent.click(resetBtn);

    expect(mockShowToast).not.toHaveBeenCalled();
    expect(screen.getByText("Reset Settings to Defaults")).toBeInTheDocument();

    const confirmBtns = screen.getAllByRole("button", { name: /Reset Defaults/i });
    fireEvent.click(confirmBtns[confirmBtns.length - 1]);

    expect(mockShowToast).toHaveBeenCalledWith("Settings reset to defaults", "success");
    expect(screen.getByText("Settings")).toBeInTheDocument();
  });

  it("opens log directory and checks for updates in About section", async () => {
    vi.mocked(checkForUpdates).mockResolvedValueOnce({
      latestVersion: "2.9.0",
      downloadUrl: "https://github.com/NeoShadow7366/Win11-AIO-Troubleshooter/releases/tag/v2.9.0",
      releaseNotes: "Important improvements",
      isNewer: true,
    });

    render(<SettingsPage />);

    fireEvent.click(screen.getByRole("button", { name: /Open Log Folder/i }));
    await waitFor(() => {
      expect(api.system.openLogDirectory).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole("button", { name: /Check for Updates/i }));
    await waitFor(() => {
      expect(checkForUpdates).toHaveBeenCalledWith(true);
    });
    expect(await screen.findByText(/Version v2\.9\.0 is available/i)).toBeInTheDocument();
    expect(screen.getByText("Important improvements")).toBeInTheDocument();
  });

  it("renders Smart Alerts Engine in Notification Alerts and navigates to smartalerts on click", () => {
    render(<SettingsPage />);

    expect(screen.getByText(/Notification Alerts/i)).toBeInTheDocument();
    expect(screen.getByText("Smart Alerts Engine")).toBeInTheDocument();
    expect(screen.queryByText(/CPU Alert Threshold/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/RAM Alert Threshold/i)).not.toBeInTheDocument();

    const configureBtn = screen.getByRole("button", { name: /Configure Smart Alerts/i });
    fireEvent.click(configureBtn);

    expect(mockNavigate).toHaveBeenCalledWith("smartalerts");
  });

  it("toggles Always Launch as Administrator in Privileges & Administration and persists setting", () => {
    render(<SettingsPage />);

    expect(screen.getByText("Privileges & Administration")).toBeInTheDocument();
    const adminSwitch = screen.getByRole("switch", {
      name: /Always Launch as Administrator/i,
    });
    expect(adminSwitch).toHaveAttribute("aria-checked", "false");

    fireEvent.click(adminSwitch);
    expect(adminSwitch).toHaveAttribute("aria-checked", "true");

    const saved = JSON.parse(localStorage.getItem("aio-settings") || "{}");
    expect(saved.alwaysLaunchAsAdmin).toBe(true);
  });

  it("toggles External IP Lookup and syncs preference to Rust backend", () => {
    render(<SettingsPage />);

    const externalIpSwitch = screen.getByRole("switch", {
      name: /External IP Lookup/i,
    });
    expect(externalIpSwitch).toHaveAttribute("aria-checked", "true");
    expect(api.system.setExternalIpEnabled).toHaveBeenCalledWith(true);

    fireEvent.click(externalIpSwitch);
    expect(externalIpSwitch).toHaveAttribute("aria-checked", "false");
    expect(api.system.setExternalIpEnabled).toHaveBeenCalledWith(false);

    const saved = JSON.parse(localStorage.getItem("aio-settings") || "{}");
    expect(saved.externalIpLookup).toBe(false);
  });
});
