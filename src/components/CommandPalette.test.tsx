import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import CommandPalette from "./CommandPalette";

const mockToggleTheme = vi.fn();
const mockShowToast = vi.fn();

vi.mock("./Layout", () => ({
  useTheme: () => ({ theme: "dark", toggleTheme: mockToggleTheme }),
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../api", () => ({
  api: {
    system: {
      createRestorePoint: vi.fn(),
      generateSystemReport: vi.fn().mockResolvedValue("<html>Report</html>"),
    },
    maintenance: {
      runCliTool: vi.fn().mockResolvedValue(undefined),
    },
  },
}));

describe("CommandPalette component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("does not render when open is false", () => {
    const { container } = render(
      <CommandPalette open={false} onClose={vi.fn()} onNavigate={vi.fn()} activePage="dashboard" />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders search input and results when open is true", () => {
    render(
      <CommandPalette open={true} onClose={vi.fn()} onNavigate={vi.fn()} activePage="dashboard" />
    );

    expect(screen.getByPlaceholderText(/Search views, tools, or type > for actions/i)).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Processes")).toBeInTheDocument();
  });

  it("filters items by fuzzy match query", () => {
    render(
      <CommandPalette open={true} onClose={vi.fn()} onNavigate={vi.fn()} activePage="dashboard" />
    );

    const input = screen.getByPlaceholderText(/Search views, tools/i);
    fireEvent.change(input, { target: { value: "hosts" } });

    expect(screen.getByText("Hosts File Editor")).toBeInTheDocument();
    expect(screen.queryByText("Disk Analyzer")).not.toBeInTheDocument();
  });

  it("filters actions when > prefix is typed", () => {
    render(
      <CommandPalette open={true} onClose={vi.fn()} onNavigate={vi.fn()} activePage="dashboard" />
    );

    const input = screen.getByPlaceholderText(/Search views, tools/i);
    fireEvent.change(input, { target: { value: ">" } });

    expect(screen.getByText("Toggle Theme (Dark / Light)")).toBeInTheDocument();
    expect(screen.getByText("Flush DNS Resolver Cache")).toBeInTheDocument();
    expect(screen.queryByText("Dashboard")).not.toBeInTheDocument();
  });

  it("calls onNavigate and onClose when a page is selected", () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={onNavigate} activePage="dashboard" />
    );

    const processItem = screen.getByText("Processes");
    fireEvent.click(processItem);

    expect(onNavigate).toHaveBeenCalledWith("processes");
    expect(onClose).toHaveBeenCalled();
  });

  it("executes action when an action item is clicked", async () => {
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={vi.fn()} activePage="dashboard" />
    );

    const toggleThemeItem = screen.getByText("Toggle Theme (Dark / Light)");
    fireEvent.click(toggleThemeItem);

    expect(mockToggleTheme).toHaveBeenCalled();
    expect(mockShowToast).toHaveBeenCalledWith("Theme switched successfully", "success");
    expect(onClose).toHaveBeenCalled();
  });

  it("handles keyboard navigation and Enter key selection", () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={onNavigate} activePage="dashboard" />
    );

    const input = screen.getByPlaceholderText(/Search views, tools/i);
    fireEvent.change(input, { target: { value: "registry" } });

    fireEvent.keyDown(input, { key: "Enter" });
    expect(onNavigate).toHaveBeenCalledWith("registry");
    expect(onClose).toHaveBeenCalled();
  });

  it("closes when backdrop is clicked", () => {
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={vi.fn()} activePage="dashboard" />
    );

    const backdrop = screen.getByTestId("command-palette-backdrop");
    fireEvent.click(backdrop);

    expect(onClose).toHaveBeenCalled();
  });
});
