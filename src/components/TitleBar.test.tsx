import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import TitleBar from "./TitleBar";

const mockMinimize = vi.fn();
const mockToggleMaximize = vi.fn();
const mockClose = vi.fn();
const mockIsMaximized = vi.fn().mockResolvedValue(false);
const mockOnResized = vi.fn().mockResolvedValue(() => {});

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    minimize: mockMinimize,
    toggleMaximize: mockToggleMaximize,
    close: mockClose,
    isMaximized: mockIsMaximized,
    onResized: mockOnResized,
  }),
}));

describe("TitleBar component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renders branding and window control buttons", async () => {
    render(<TitleBar />);

    expect(screen.getByText("AIO Troubleshooter")).toBeInTheDocument();
    expect(screen.getByLabelText("Minimize")).toBeInTheDocument();
    expect(screen.getByLabelText("Maximize")).toBeInTheDocument();
    expect(screen.getByLabelText("Close")).toBeInTheDocument();
  });

  it("triggers minimize on clicking minimize button", () => {
    render(<TitleBar />);

    fireEvent.click(screen.getByLabelText("Minimize"));
    expect(mockMinimize).toHaveBeenCalledTimes(1);
  });

  it("triggers toggleMaximize on clicking maximize button", () => {
    render(<TitleBar />);

    fireEvent.click(screen.getByLabelText("Maximize"));
    expect(mockToggleMaximize).toHaveBeenCalledTimes(1);
  });

  it("triggers close on clicking close button", () => {
    render(<TitleBar />);

    fireEvent.click(screen.getByLabelText("Close"));
    expect(mockClose).toHaveBeenCalledTimes(1);
  });
});
