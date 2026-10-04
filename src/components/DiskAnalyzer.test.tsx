import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import DiskAnalyzer from "./DiskAnalyzer";
import { api } from "../api";
import type {
  SystemStats,
  DiskSpaceEntry,
  LargeFileEntry,
} from "../types";

vi.mock("../api", () => ({
  api: {
    system: {
      getSystemStats: vi.fn(),
      openPathInExplorer: vi.fn(),
    },
    disks: {
      getDiskOverview: vi.fn(),
      scanDirectorySizes: vi.fn(),
      getLargestFiles: vi.fn(),
      getFileTypeBreakdown: vi.fn(),
      getDiskHealth: vi.fn(),
      getFullStorageBreakdown: vi.fn(),
      getPhysicalDisks: vi.fn(),
      rescanDisks: vi.fn(),
      getCleanupTargets: vi.fn(),
      runCleanup: vi.fn(),
      getOptimizeStatus: vi.fn(),
      runOptimize: vi.fn(),
      runErrorCheck: vi.fn(),
      mountDiskImage: vi.fn(),
      dismountDiskImage: vi.fn(),
      changeDriveLetter: vi.fn(),
      formatVolume: vi.fn(),
      getBitLockerStatus: vi.fn(),
      getStorageSenseConfig: vi.fn(),
      setStorageSenseEnabled: vi.fn(),
      getDiskQuotas: vi.fn(),
      getShadowCopies: vi.fn(),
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

describe("DiskAnalyzer component", () => {
  const sampleStats: Partial<SystemStats> = {
    disks: [
      {
        name: "Local Disk (C:)",
        mount_point: "C:\\",
        total: 1000000000000,
        used: 500000000000,
        disk_type: "SSD",
        file_system: "NTFS",
      },
    ],
  };

  const sampleOverview: DiskSpaceEntry[] = [
    {
      name: "Windows",
      path: "C:\\Windows",
      size_bytes: 35000000000,
      is_directory: true,
      children: null,
    },
    {
      name: "Program Files",
      path: "C:\\Program Files",
      size_bytes: 45000000000,
      is_directory: true,
      children: null,
    },
    {
      name: "pagefile.sys",
      path: "C:\\pagefile.sys",
      size_bytes: 8000000000,
      is_directory: false,
      children: null,
    },
  ];

  const sampleLargest: LargeFileEntry[] = [
    {
      name: "virtual_disk.vhd",
      path: "C:\\VMs\\virtual_disk.vhd",
      size_bytes: 64000000000,
      last_modified: "2026-09-01T12:00:00Z",
      extension: "vhd",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.getSystemStats).mockResolvedValue(sampleStats as SystemStats);
    vi.mocked(api.disks.getDiskOverview).mockResolvedValue(sampleOverview);
    vi.mocked(api.disks.getLargestFiles).mockResolvedValue(sampleLargest);
  });

  it("loads drive overview and renders folder entries", async () => {
    render(<DiskAnalyzer />);

    await waitFor(() => {
      expect(api.disks.getDiskOverview).toHaveBeenCalledWith("C:\\");
    });

    const windowsElements = await screen.findAllByText("Windows");
    expect(windowsElements.length).toBeGreaterThan(0);
    const pagefileElements = await screen.findAllByText("pagefile.sys");
    expect(pagefileElements.length).toBeGreaterThan(0);
  });

  it("switches to largest files sub-tab and loads large files", async () => {
    render(<DiskAnalyzer />);

    const windowsElements = await screen.findAllByText("Windows");
    expect(windowsElements.length).toBeGreaterThan(0);

    const largestTab = screen.getByRole("button", { name: /Largest Files/i });
    fireEvent.click(largestTab);

    await waitFor(() => {
      expect(api.disks.getLargestFiles).toHaveBeenCalledWith("C:\\", 50);
    });

    expect(await screen.findByText("virtual_disk.vhd")).toBeInTheDocument();
  });
});
