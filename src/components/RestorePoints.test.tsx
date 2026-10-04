import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import RestorePoints from "./RestorePoints";
import { api } from "../api";
import type { RestorePoint } from "../types";

vi.mock("../api", () => ({
  api: {
    system: {
      getRestorePoints: vi.fn(),
      createRestorePoint: vi.fn(),
      restoreToPoint: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
}));

describe("RestorePoints component", () => {
  const samplePoints: RestorePoint[] = [
    {
      sequence_number: 142,
      description: "Windows Update Installed",
      creation_time: "2026-09-25T14:30:00Z",
      restore_point_type: "APPLICATION_INSTALL",
    },
    {
      sequence_number: 141,
      description: "Manual System Checkpoint",
      creation_time: "2026-09-20T10:00:00Z",
      restore_point_type: "CHECKPOINT",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.getRestorePoints).mockResolvedValue(samplePoints);
    vi.mocked(api.system.createRestorePoint).mockResolvedValue(undefined);
  });

  it("loads and displays restore points list", async () => {
    render(<RestorePoints />);

    await waitFor(() => {
      expect(api.system.getRestorePoints).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText("Windows Update Installed")).toBeInTheDocument();
    expect(screen.getByText("Manual System Checkpoint")).toBeInTheDocument();
    expect(screen.getByText("App Install")).toBeInTheDocument();
  });

  it("triggers restore point creation on Create button click", async () => {
    render(<RestorePoints />);

    expect(await screen.findByText("Windows Update Installed")).toBeInTheDocument();

    const createBtn = screen.getByRole("button", { name: /Create Restore Point/i });
    fireEvent.click(createBtn);

    await waitFor(() => {
      expect(api.system.createRestorePoint).toHaveBeenCalledTimes(1);
    });
  });
});
