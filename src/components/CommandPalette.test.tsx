import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import CommandPalette from "./CommandPalette";
import { api } from "../api";

const mockToggleTheme = vi.fn();
const mockPromptAdmin = vi.fn();
const mockShowToast = vi.fn();
let mockIsAdmin = true;

vi.mock("./Layout", () => ({
  useTheme: () => ({ theme: "dark", toggleTheme: mockToggleTheme }),
  useAdmin: () => ({ isAdmin: mockIsAdmin, promptAdmin: mockPromptAdmin }),
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../api", () => ({
  api: {
    system: {
      createRestorePoint: vi.fn().mockResolvedValue(undefined),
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
    mockIsAdmin = true;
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

  it("requires confirmation before running Clean Windows Temp Files as admin", async () => {
    mockIsAdmin = true;
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={vi.fn()} activePage="dashboard" />
    );

    fireEvent.click(screen.getByText("Clean Windows Temp Files"));
    expect(api.maintenance.runCliTool).not.toHaveBeenCalled();

    const confirmBtn = screen.getByRole("button", { name: /Confirm & Run/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(api.maintenance.runCliTool).toHaveBeenCalledWith("clear_temp", expect.anything());
    });
    expect(api.maintenance.runCliTool).not.toHaveBeenCalledWith("clean_temp", expect.anything());
    expect(mockShowToast).toHaveBeenCalledWith("Windows temp files cleanup initiated", "success");
    expect(onClose).toHaveBeenCalled();
  });

  it("cancels confirmation cleanly without executing action", () => {
    mockIsAdmin = true;
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={vi.fn()} activePage="dashboard" />
    );

    fireEvent.click(screen.getByText("Flush DNS Resolver Cache"));
    expect(api.maintenance.runCliTool).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("button", { name: /Confirm & Run/i })).not.toBeInTheDocument();
    expect(api.maintenance.runCliTool).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("prompts for admin without running CLI when Flush DNS Resolver Cache is selected while not admin", () => {
    mockIsAdmin = false;
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={vi.fn()} activePage="dashboard" />
    );

    fireEvent.click(screen.getByText("Flush DNS Resolver Cache"));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPromptAdmin).toHaveBeenCalledTimes(1);
    expect(api.maintenance.runCliTool).not.toHaveBeenCalled();
  });

  it("prompts for admin without creating restore point when Create System Restore Point is selected while not admin", () => {
    mockIsAdmin = false;
    const onClose = vi.fn();

    render(
      <CommandPalette open={true} onClose={onClose} onNavigate={vi.fn()} activePage="dashboard" />
    );

    fireEvent.click(screen.getByText("Create System Restore Point"));

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(mockPromptAdmin).toHaveBeenCalledTimes(1);
    expect(api.system.createRestorePoint).not.toHaveBeenCalled();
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

  it("handles ArrowDown safely when search results are empty", () => {
    render(
      <CommandPalette open={true} onClose={vi.fn()} onNavigate={vi.fn()} activePage="dashboard" />
    );

    const input = screen.getByPlaceholderText(/Search views, tools/i);
    fireEvent.change(input, { target: { value: "zzzzzz_nonexistent" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(input).not.toHaveAttribute("aria-activedescendant");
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
