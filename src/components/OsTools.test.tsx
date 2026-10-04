import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import OsTools from "./OsTools";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    system: {
      launchOsTool: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

describe("OsTools component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.launchOsTool).mockResolvedValue(undefined);
  });

  it("renders OS tools list and categories", () => {
    render(<OsTools />);

    expect(screen.getByText("All Tools")).toBeInTheDocument();
    expect(screen.getByText("Task Manager")).toBeInTheDocument();
    expect(screen.getByText("Device Manager")).toBeInTheDocument();
  });

  it("launches selected tool on Launch button click", async () => {
    render(<OsTools />);

    const launchButtons = screen.getAllByRole("button", { name: /Launch/i });
    expect(launchButtons.length).toBeGreaterThan(0);

    fireEvent.click(launchButtons[0]);

    await waitFor(() => {
      expect(api.system.launchOsTool).toHaveBeenCalledTimes(1);
    });
  });
});
