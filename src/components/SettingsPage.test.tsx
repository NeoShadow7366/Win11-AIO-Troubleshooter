import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SettingsPage from "./SettingsPage";
import { api } from "../api";

const mockNavigate = vi.fn();
const mockToggleTheme = vi.fn();
const mockShowToast = vi.fn();

vi.mock("../api", () => ({
  api: {
    system: {
      setCloseToTray: vi.fn().mockResolvedValue(undefined),
      getSystemStats: vi.fn(),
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

  it("triggers reset defaults and shows toast", () => {
    render(<SettingsPage />);

    const resetBtn = screen.getByRole("button", { name: /Reset Defaults/i });
    fireEvent.click(resetBtn);

    expect(mockShowToast).toHaveBeenCalledWith("Settings reset to defaults", "success");
    expect(screen.getByText("Settings")).toBeInTheDocument();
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
});
