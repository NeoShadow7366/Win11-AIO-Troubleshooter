import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import SystemSnapshots from "./SystemSnapshots";
import { api } from "../api";
import type { SnapshotSummary } from "../types";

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
});
