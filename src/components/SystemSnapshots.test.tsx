import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import SystemSnapshots from "./SystemSnapshots";
import { api } from "../api";
import type { SnapshotSummary, SnapshotDiff } from "../types";

vi.mock("../api", () => ({
  api: {
    snapshots: {
      listSnapshots: vi.fn(),
      takeSnapshot: vi.fn(),
      deleteSnapshot: vi.fn(),
      compareSnapshots: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("SystemSnapshots component", () => {
  const sampleSnapshots: SnapshotSummary[] = [
    {
      id: "snap-12345",
      label: "Baseline Clean Install",
      timestamp: "2026-10-01 10:00:00",
      counts: {
        programs: 50,
        services: 120,
        startup_items: 10,
        drivers: 80,
        env_vars: 45,
      },
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.snapshots.listSnapshots).mockResolvedValue(sampleSnapshots);
  });

  it("renders existing snapshots list", async () => {
    render(<SystemSnapshots />);

    expect(await screen.findByText("Baseline Clean Install")).toBeInTheDocument();
    expect(screen.getByText(/Oct 1, 2026/)).toBeInTheDocument();
  });

  it("allows keyboard selection via Space and Enter to compare two snapshots", async () => {
    const twoSnapshots: SnapshotSummary[] = [
      {
        id: "snap-1",
        label: "Baseline Clean Install",
        timestamp: "2026-10-01 10:00:00",
        counts: { programs: 50, services: 120, startup_items: 10, drivers: 80, env_vars: 45 },
      },
      {
        id: "snap-2",
        label: "Post GPU Driver Update",
        timestamp: "2026-10-05 14:30:00",
        counts: { programs: 51, services: 120, startup_items: 10, drivers: 81, env_vars: 45 },
      },
    ];

    const sampleDiff: SnapshotDiff = {
      before_id: "snap-1",
      after_id: "snap-2",
      before_label: "Baseline Clean Install",
      after_label: "Post GPU Driver Update",
      before_timestamp: "2026-10-01 10:00:00",
      after_timestamp: "2026-10-05 14:30:00",
      programs_added: [{ name: "NVIDIA App", version: "11.0.1", publisher: "NVIDIA" }],
      programs_removed: [],
      programs_changed: [],
      services_added: [],
      services_removed: [],
      services_changed: [],
      startup_added: [],
      startup_removed: [],
      startup_changed: [],
      drivers_added: [],
      drivers_removed: [],
      drivers_changed: [],
      env_vars_added: [],
      env_vars_removed: [],
      env_vars_changed: [],
      total_changes: 1,
    };

    vi.mocked(api.snapshots.listSnapshots).mockResolvedValue(twoSnapshots);
    vi.mocked(api.snapshots.compareSnapshots).mockResolvedValue(sampleDiff);

    render(<SystemSnapshots />);

    const cardA = await screen.findByRole("checkbox", { name: /Baseline Clean Install/i });
    const cardB = screen.getByRole("checkbox", { name: /Post GPU Driver Update/i });

    expect(cardA).toHaveAttribute("aria-checked", "false");
    expect(cardB).toHaveAttribute("aria-checked", "false");

    // Select first snapshot with Space, second snapshot with Enter
    fireEvent.keyDown(cardA, { key: " " });
    expect(cardA).toHaveAttribute("aria-checked", "true");

    fireEvent.keyDown(cardB, { key: "Enter" });
    expect(cardB).toHaveAttribute("aria-checked", "true");

    const compareBtn = screen.getByRole("button", { name: /Compare Selected/i });
    fireEvent.click(compareBtn);

    await waitFor(() => {
      expect(api.snapshots.compareSnapshots).toHaveBeenCalledWith("snap-1", "snap-2");
    });

    expect(await screen.findByText("Comparison Results")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  });
});
