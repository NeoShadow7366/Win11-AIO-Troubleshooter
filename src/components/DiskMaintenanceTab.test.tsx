import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import DiskMaintenanceTab from "./DiskMaintenanceTab";
import { api } from "../api";
import type { CleanupTarget, OptimizeStatus } from "../types";

const mockShowToast = vi.fn();
vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../api", () => ({
  api: {
    disks: {
      getCleanupTargets: vi.fn(),
      runCleanup: vi.fn(),
      getOptimizeStatus: vi.fn(),
      runOptimize: vi.fn(),
      runErrorCheck: vi.fn(),
      mountImage: vi.fn(),
      dismountImage: vi.fn(),
    },
  },
}));

describe("DiskMaintenanceTab component", () => {
  const sampleTargets: CleanupTarget[] = [
    {
      id: "temp_files",
      name: "Temporary Files",
      description: "Files created by apps that are no longer needed",
      size_bytes: 104857600, // 100 MB
    },
    {
      id: "recycle_bin",
      name: "Recycle Bin",
      description: "Files deleted by user",
      size_bytes: 52428800, // 50 MB
    },
  ];

  const sampleOptimize: OptimizeStatus[] = [
    {
      drive_letter: "C:",
      media_type: "SSD",
      last_optimized: "2026-03-01",
      current_status: "OK (Needs optimization)",
      fragment_percent: null,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.disks.getCleanupTargets).mockResolvedValue(sampleTargets);
    vi.mocked(api.disks.runCleanup).mockResolvedValue("Cleaned 150 MB");
    vi.mocked(api.disks.getOptimizeStatus).mockResolvedValue(sampleOptimize);
    vi.mocked(api.disks.runOptimize).mockResolvedValue("Trim completed");
  });

  it("renders cleanup section with targets and handles selection", async () => {
    render(
      <DiskMaintenanceTab selectedDrive="C:" isAdmin={true} onAdminRequired={vi.fn()} />
    );

    expect(await screen.findByText("Temporary Files")).toBeInTheDocument();
    expect(screen.getByText("Recycle Bin")).toBeInTheDocument();
    expect(screen.getByText("2 of 2 selected")).toBeInTheDocument();

    const tempCheckbox = screen.getByLabelText(/Temporary Files/i);
    fireEvent.click(tempCheckbox);

    expect(screen.getByText("1 of 2 selected")).toBeInTheDocument();
  });

  it("renders optimize drives section and shows drive status", async () => {
    render(
      <DiskMaintenanceTab selectedDrive="C:" isAdmin={true} onAdminRequired={vi.fn()} />
    );

    expect(await screen.findByText("Optimize Drives")).toBeInTheDocument();
    expect(await screen.findByText("OK (Needs optimization)")).toBeInTheDocument();
  });

  it("requires admin when non-admin attempts drive optimization", async () => {
    const onAdminRequired = vi.fn();
    render(
      <DiskMaintenanceTab selectedDrive="C:" isAdmin={false} onAdminRequired={onAdminRequired} />
    );

    const optimizeBtn = await screen.findByRole("button", { name: /Retrim/i });
    fireEvent.click(optimizeBtn);

    expect(onAdminRequired).toHaveBeenCalled();
    expect(api.disks.runOptimize).not.toHaveBeenCalled();
  });

  it("runs drive optimization when admin", async () => {
    const onAdminRequired = vi.fn();
    render(
      <DiskMaintenanceTab selectedDrive="C:" isAdmin={true} onAdminRequired={onAdminRequired} />
    );

    const optimizeBtn = await screen.findByRole("button", { name: /Retrim/i });
    fireEvent.click(optimizeBtn);

    expect(api.disks.runOptimize).toHaveBeenCalledWith("C:");
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Trim completed", "success");
    });
  });
});
