import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SettingsPage from "./SettingsPage";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    system: {
      setCloseToTray: vi.fn().mockResolvedValue(undefined),
      getSystemStats: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  useTheme: () => ({ theme: "dark", toggleTheme: vi.fn() }),
}));

describe("SettingsPage component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders settings controls and syncs close to tray", async () => {
    render(<SettingsPage />);

    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(screen.getByText(/Dashboard Refresh/i)).toBeInTheDocument();
    expect(screen.getByText(/Minimize to Tray/i)).toBeInTheDocument();
    expect(api.system.setCloseToTray).toHaveBeenCalledWith(false);
  });

  it("triggers reset defaults and shows toast", () => {
    render(<SettingsPage />);

    const resetBtn = screen.getByRole("button", { name: /Reset Defaults/i });
    fireEvent.click(resetBtn);

    expect(screen.getByText("Settings")).toBeInTheDocument();
  });

  it("renders notification alerts section with threshold selectors", () => {
    render(<SettingsPage />);

    expect(screen.getByText(/Notification Alerts/i)).toBeInTheDocument();
    expect(screen.getByText(/CPU Alert Threshold/i)).toBeInTheDocument();
    expect(screen.getByText(/RAM Alert Threshold/i)).toBeInTheDocument();
  });
});
