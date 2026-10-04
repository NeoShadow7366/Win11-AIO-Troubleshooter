import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Layout from "./Layout";
import { api } from "../api";

const mockShowToast = vi.fn();
vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("./TitleBar", () => ({
  default: () => <div data-testid="titlebar">TitleBar</div>,
}));

vi.mock("./Dashboard", () => ({
  default: () => <div data-testid="dashboard-page">Dashboard</div>,
}));

vi.mock("./Sidebar", () => ({
  default: ({ activePage, onNavigate }: { activePage: string; onNavigate: (p: string) => void }) => (
    <nav data-testid="sidebar">
      <button onClick={() => onNavigate("settings")}>Nav Settings</button>
      <span>Active: {activePage}</span>
    </nav>
  ),
}));

vi.mock("./CommandPalette", () => ({
  default: ({ open, onClose }: { open: boolean; onClose: () => void }) => (
    open ? <div data-testid="command-palette"><button onClick={onClose}>Close Palette</button></div> : null
  ),
}));

vi.mock("../utils/updateChecker", () => ({
  checkForUpdates: vi.fn().mockResolvedValue(null),
}));

vi.mock("../api", () => ({
  api: {
    system: {
      isAdmin: vi.fn().mockResolvedValue(false),
      relaunchAsAdmin: vi.fn().mockResolvedValue(undefined),
    },
    maintenance: {
      getDefaultAlertRules: vi.fn().mockResolvedValue([]),
      checkAlerts: vi.fn().mockResolvedValue({ fired: [] }),
    },
  },
}));

describe("Layout component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders TitleBar, Sidebar, and non-admin banner when not elevated", async () => {
    vi.mocked(api.system.isAdmin).mockResolvedValue(false);
    const onNavigate = vi.fn();

    render(<Layout activePage="dashboard" onNavigate={onNavigate} />);

    expect(screen.getByTestId("titlebar")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar")).toBeInTheDocument();
    expect(await screen.findByText(/Running without administrator privileges/i)).toBeInTheDocument();
  });

  it("allows dismissing non-admin banner", async () => {
    vi.mocked(api.system.isAdmin).mockResolvedValue(false);
    render(<Layout activePage="dashboard" onNavigate={vi.fn()} />);

    const dismissBtn = await screen.findByLabelText(/Dismiss banner/i);
    fireEvent.click(dismissBtn);

    expect(screen.queryByText(/Running without administrator privileges/i)).not.toBeInTheDocument();
  });

  it("toggles command palette with Ctrl+K and F1", () => {
    render(<Layout activePage="dashboard" onNavigate={vi.fn()} />);

    expect(screen.queryByTestId("command-palette")).not.toBeInTheDocument();

    // Trigger Ctrl+K
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByTestId("command-palette")).toBeInTheDocument();

    // Trigger Escape to close
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("command-palette")).not.toBeInTheDocument();

    // Trigger F1
    fireEvent.keyDown(window, { key: "F1" });
    expect(screen.getByTestId("command-palette")).toBeInTheDocument();
  });

  it("navigates to settings on Ctrl+, shortcut", () => {
    const onNavigate = vi.fn();
    render(<Layout activePage="dashboard" onNavigate={onNavigate} />);

    fireEvent.keyDown(window, { key: ",", ctrlKey: true });
    expect(onNavigate).toHaveBeenCalledWith("settings");
  });

  it("toggles theme on Ctrl+Shift+T shortcut", () => {
    render(<Layout activePage="dashboard" onNavigate={vi.fn()} />);

    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");

    fireEvent.keyDown(window, { key: "t", ctrlKey: true, shiftKey: true });
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    fireEvent.keyDown(window, { key: "t", ctrlKey: true, shiftKey: true });
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });
});
