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
  getVersion: vi.fn().mockResolvedValue("2.5.0"),
}));

describe("Sidebar component", () => {
  const onNavigateMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders the consolidated 15-hub sidebar and default pinned tools", () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    expect(screen.getByText("Navigation")).toBeInTheDocument();
    expect(screen.getByText("Pinned")).toBeInTheDocument();
    expect(screen.getAllByText("Dashboard").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Processes & Apps").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Repair & OS Tools").length).toBeGreaterThanOrEqual(1);
  });

  it("navigates when clicking a primary hub entry", () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    const processesBtn = screen.getAllByRole("button", { name: /^Processes & Apps$/i })[0];
    fireEvent.click(processesBtn);

    expect(onNavigateMock).toHaveBeenCalledWith("processes");
  });

  it("filters hubs by sub-tool keywords and deep-links directly to the matched sub-tool route", () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    const searchInput = screen.getByPlaceholderText("Filter tools...");
    fireEvent.change(searchInput, { target: { value: "firewall" } });

    expect(screen.getByText("Security & Firewall")).toBeInTheDocument();
    expect(screen.getByText(/Firewall Rules/i)).toBeInTheDocument();
    expect(screen.queryByText("Performance & Hardware")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText(/Firewall Rules/i));
    expect(onNavigateMock).toHaveBeenCalledWith("firewall");
  });

  it("collapses and expands sections when clicking section headers", () => {
    render(<Sidebar activePage="dashboard" onNavigate={onNavigateMock} />);

    expect(screen.getByText("Services & Drivers")).toBeInTheDocument();

    const repairHeader = screen.getByRole("button", { name: /Repair & Configuration/i });
    fireEvent.click(repairHeader);

    expect(screen.queryByText("Services & Drivers")).not.toBeInTheDocument();

    fireEvent.click(repairHeader);
    expect(screen.getByText("Services & Drivers")).toBeInTheDocument();
  });
});
