import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import Sidebar from "./Sidebar";

vi.mock("./Layout", () => ({
  useTheme: () => ({ theme: "dark", toggleTheme: vi.fn() }),
}));

vi.mock("./FeatureGuide", () => ({
  default: () => null,
}));

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn().mockResolvedValue("2.3.0"),
}));

describe("Sidebar component", () => {
  const onNavigateMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders the sidebar and default pinned tools", async () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    expect(screen.getByText("Navigation")).toBeInTheDocument();
    expect(screen.getByText("Pinned")).toBeInTheDocument();
    // Default pinned items include Dashboard, Processes, Quick Tools, Event Viewer
    expect(screen.getAllByText("Dashboard").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Processes").length).toBeGreaterThanOrEqual(1);
  });

  it("navigates when clicking a navigation entry", () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    const processesBtn = screen.getAllByRole("button", { name: /processes/i })[0];
    fireEvent.click(processesBtn);

    expect(onNavigateMock).toHaveBeenCalledWith("processes");
  });

  it("filters navigation items when typing into the search filter", () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    const searchInput = screen.getByPlaceholderText("Filter tools...");
    fireEvent.change(searchInput, { target: { value: "firewall" } });

    // "Firewall Manager" should be visible
    expect(screen.getByText("Firewall Manager")).toBeInTheDocument();
    // Non-matching tools like "Power Plans" should not be visible
    expect(screen.queryByText("Power Plans")).not.toBeInTheDocument();
  });

  it("collapses and expands sections when clicking section headers", () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    // Monitor section has "Driver Manager"
    expect(screen.getByText("Driver Manager")).toBeInTheDocument();

    const monitorHeader = screen.getByText(/Monitor/i);
    fireEvent.click(monitorHeader);

    // After collapsing the section, "Driver Manager" shouldn't be rendered in the section
    // (Note: if Driver Manager is not pinned, it will be gone from view)
    expect(screen.queryByText("Driver Manager")).not.toBeInTheDocument();

    // Click again to expand
    fireEvent.click(monitorHeader);
    expect(screen.getByText("Driver Manager")).toBeInTheDocument();
  });
});
