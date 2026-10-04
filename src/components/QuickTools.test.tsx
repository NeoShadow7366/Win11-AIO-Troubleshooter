import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import QuickTools from "./QuickTools";
import { api } from "../api";

const mockPromptAdmin = vi.fn();

vi.mock("./Layout", () => ({
  useAdmin: () => ({ isAdmin: true, promptAdmin: mockPromptAdmin }),
  usePageVisible: () => true,
}));

vi.mock("../api", () => ({
  api: {
    maintenance: {
      runCliTool: vi.fn().mockResolvedValue(undefined),
    },
  },
}));

describe("QuickTools component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders tools overview and category tabs", () => {
    render(<QuickTools />);

    expect(screen.getByText("PC Healthcare")).toBeInTheDocument();
    expect(screen.getByText("Clear Temp Files")).toBeInTheDocument();
    expect(screen.getByText("Flush DNS")).toBeInTheDocument();
  });

  it("filters tools list when category tab is clicked", () => {
    render(<QuickTools />);

    const networkTab = screen.getByRole("button", { name: /Network/i });
    fireEvent.click(networkTab);

    expect(screen.getByText("Flush DNS")).toBeInTheDocument();
    expect(screen.queryByText("Defragment Drive")).not.toBeInTheDocument();
  });

  it("filters tools by search query", () => {
    render(<QuickTools />);

    const searchInput = screen.getByPlaceholderText(/Search tools/i);
    fireEvent.change(searchInput, { target: { value: "dns" } });

    expect(screen.getByText("Flush DNS")).toBeInTheDocument();
    expect(screen.queryByText("Clear Temp Files")).not.toBeInTheDocument();
  });

  it("executes CLI tool on clicking Run button", async () => {
    render(<QuickTools />);

    // Clear Temp Files is non-destructive and doesn't require confirmation
    const searchInput = screen.getByPlaceholderText(/Search tools/i);
    fireEvent.change(searchInput, { target: { value: "Clear Temp Files" } });

    const runBtn = screen.getByRole("button", { name: /^Run$/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(api.maintenance.runCliTool).toHaveBeenCalledWith("clear_temp", expect.anything());
    });
  });
});
