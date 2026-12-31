import { useContext } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import Layout, { ActiveSubTabContext, usePageVisible } from "./Layout";
import { STORAGE_KEY, DEFAULT_SETTINGS } from "../hooks/useSettings";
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

vi.mock("./RestorePoints", () => ({
  default: () => {
    const visible = usePageVisible("restorepoints");
    return <div data-testid="restorepoints-probe" data-visible={String(visible)} />;
  },
}));

vi.mock("./TaskScheduler", () => ({
  default: () => {
    const visible = usePageVisible("taskscheduler");
    return <div data-testid="taskscheduler-probe" data-visible={String(visible)} />;
  },
}));

vi.mock("./PowerPlanManager", () => ({
  default: () => {
    const visible = usePageVisible("powerplans");
    return <div data-testid="powerplans-probe" data-visible={String(visible)} />;
  },
}));

vi.mock("./hubs/ProcessesHub", () => ({
  default: () => {
    const { setActiveSubTab } = useContext(ActiveSubTabContext);
    return (
      <div data-testid="processes-hub-probe">
        <button
          type="button"
          onClick={() => setActiveSubTab("appinsights", "processes")}
        >
          Switch to App Insights
        </button>
      </div>
    );
  },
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
      setCloseToTray: vi.fn().mockResolvedValue(undefined),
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
    sessionStorage.clear();
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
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

  it("opens command palette when header Open command palette (Ctrl+K) button is clicked", () => {
    render(<Layout activePage="dashboard" onNavigate={vi.fn()} />);

    expect(screen.queryByTestId("command-palette")).not.toBeInTheDocument();

    const openPaletteBtn = screen.getByRole("button", { name: "Open command palette (Ctrl+K)" });
    fireEvent.click(openPaletteBtn);

    expect(screen.getByTestId("command-palette")).toBeInTheDocument();
  });

  it("does not flash 100% zoom badge on initial mount, and displays indicator on user zoom", () => {
    render(<Layout activePage="dashboard" onNavigate={vi.fn()} />);

    expect(screen.queryByText("100%")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "=", ctrlKey: true });
    expect(screen.getByText("105%")).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "0", ctrlKey: true });
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("returns true from real usePageVisible for restorepoints, taskscheduler, and powerplans when activePage matches", async () => {
    const { rerender } = render(<Layout activePage="restorepoints" onNavigate={vi.fn()} />);

    const restoreProbe = await screen.findByTestId("restorepoints-probe");
    expect(restoreProbe).toHaveAttribute("data-visible", "true");

    rerender(<Layout activePage="taskscheduler" onNavigate={vi.fn()} />);
    const taskProbe = await screen.findByTestId("taskscheduler-probe");
    expect(taskProbe).toHaveAttribute("data-visible", "true");
    expect(screen.getByTestId("restorepoints-probe")).toHaveAttribute("data-visible", "false");

    rerender(<Layout activePage="powerplans" onNavigate={vi.fn()} />);
    const powerProbe = await screen.findByTestId("powerplans-probe");
    expect(powerProbe).toHaveAttribute("data-visible", "true");
    expect(screen.getByTestId("taskscheduler-probe")).toHaveAttribute("data-visible", "false");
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

  it("pauses page polling visibility when document.visibilityState becomes hidden and resumes when visible", async () => {
    render(<Layout activePage="restorepoints" onNavigate={vi.fn()} />);

    const restoreProbe = await screen.findByTestId("restorepoints-probe");
    expect(restoreProbe).toHaveAttribute("data-visible", "true");

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    fireEvent(document, new Event("visibilitychange"));
    expect(restoreProbe).toHaveAttribute("data-visible", "false");

    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "visible",
    });
    fireEvent(document, new Event("visibilitychange"));
    expect(restoreProbe).toHaveAttribute("data-visible", "true");
  });

  it("guards global Ctrl+1..9, Ctrl+,, and Ctrl+/ shortcuts while an aria-modal dialog is open", () => {
    const onNavigate = vi.fn();
    render(<Layout activePage="dashboard" onNavigate={onNavigate} />);

    const modal = document.createElement("div");
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    document.body.appendChild(modal);

    try {
      fireEvent.keyDown(window, { key: ",", ctrlKey: true });
      fireEvent.keyDown(window, { key: "4", ctrlKey: true });
      fireEvent.keyDown(window, { key: "/", ctrlKey: true });

      expect(onNavigate).not.toHaveBeenCalled();
      expect(screen.queryByText(/How to use Dashboard/i)).not.toBeInTheDocument();
    } finally {
      document.body.removeChild(modal);
    }

    // Once modal is closed, Ctrl+4 navigates to perfmon (matching Sidebar Ctrl+4)
    fireEvent.keyDown(window, { key: "4", ctrlKey: true });
    expect(onNavigate).toHaveBeenCalledWith("perfmon");
  });

  it("updates header title and help popover dynamically from ActiveSubTabContext and resets on standalone pages", async () => {
    const { rerender } = render(<Layout activePage="processes" onNavigate={vi.fn()} />);

    const switchBtn = await screen.findByRole("button", { name: "Switch to App Insights" });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Processes & Apps");

    fireEvent.click(switchBtn);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Processes & Apps — App Insights"
    );

    fireEvent.click(screen.getByRole("button", { name: "How to use this page" }));
    expect(screen.getByText("How to use App Insights")).toBeInTheDocument();

    rerender(<Layout activePage="dashboard" onNavigate={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Dashboard");
  });

  it("automatically triggers relaunchAsAdmin once per session when alwaysLaunchAsAdmin is enabled and not elevated", async () => {
    vi.mocked(api.system.isAdmin).mockResolvedValue(false);
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, alwaysLaunchAsAdmin: true })
    );

    render(<Layout activePage="dashboard" onNavigate={vi.fn()} />);

    await waitFor(() => {
      expect(api.system.relaunchAsAdmin).toHaveBeenCalledTimes(1);
    });
    expect(sessionStorage.getItem("aio-auto-admin-attempted")).toBe("1");
  });

  it("syncs closeToTray preference to Rust backend on startup", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...DEFAULT_SETTINGS, closeToTray: true })
    );

    render(<Layout activePage="dashboard" onNavigate={vi.fn()} />);

    await waitFor(() => {
      expect(api.system.setCloseToTray).toHaveBeenCalledWith(true);
    });
  });

  it("renders Forward button when canGoBack is false and canGoForward is true", () => {
    const onGoForward = vi.fn();
    render(
      <Layout
        activePage="dashboard"
        onNavigate={vi.fn()}
        canGoBack={false}
        canGoForward={true}
        onGoForward={onGoForward}
      />
    );

    const forwardBtn = screen.getByRole("button", { name: "Go forward" });
    expect(forwardBtn).toBeInTheDocument();
    fireEvent.click(forwardBtn);
    expect(onGoForward).toHaveBeenCalledTimes(1);
  });
});
