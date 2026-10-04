import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import DiskPartitionsTab from "./DiskPartitionsTab";
import { api } from "../api";
import type { PhysicalDiskLayout } from "../types";

const mockShowToast = vi.fn();
vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../api", () => ({
  api: {
    disks: {
      getPhysicalDisks: vi.fn(),
      rescanDisks: vi.fn(),
    },
  },
}));

describe("DiskPartitionsTab component", () => {
  const sampleDisks: PhysicalDiskLayout[] = [
    {
      disk_number: 0,
      friendly_name: "NVMe Samsung 980 PRO 1TB",
      media_type: "SSD",
      bus_type: "NVMe",
      size_bytes: 1000204886016,
      partition_style: "GPT",
      health_status: "Healthy",
      is_offline: false,
      is_read_only: false,
      serial_number: "S123456789",
      firmware_version: "5B2QGXA7",
      partitions: [
        {
          disk_number: 0,
          partition_number: 1,
          drive_letter: null,
          size_bytes: 104857600,
          offset_bytes: 1048576,
          type_name: "System",
          gpt_type: "{c12a7328-f81f-11d2-ba4b-00a0c93ec93b}",
          is_boot: false,
          is_system: true,
          is_hidden: false,
          is_active: false,
          access_paths: [],
        },
        {
          disk_number: 0,
          partition_number: 2,
          drive_letter: "C",
          size_bytes: 999000000000,
          offset_bytes: 105906176,
          type_name: "Basic data",
          gpt_type: "{ebd0a0a2-b9e5-4433-87c0-68b6b72699c7}",
          is_boot: true,
          is_system: false,
          is_hidden: false,
          is_active: true,
          access_paths: ["C:\\"],
        },
      ],
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.disks.getPhysicalDisks).mockResolvedValue(sampleDisks);
    vi.mocked(api.disks.rescanDisks).mockResolvedValue(undefined as unknown as string);
  });

  it("renders empty state when no physical disks are found", async () => {
    vi.mocked(api.disks.getPhysicalDisks).mockResolvedValue([]);
    render(<DiskPartitionsTab isAdmin={true} onAdminRequired={vi.fn()} />);

    expect(await screen.findByText("No physical disks found")).toBeInTheDocument();
  });

  it("renders physical disks and partitions layout", async () => {
    render(<DiskPartitionsTab isAdmin={true} onAdminRequired={vi.fn()} />);

    expect(await screen.findByText(/NVMe Samsung 980 PRO 1TB/i)).toBeInTheDocument();
    expect(screen.getByText("SSD")).toBeInTheDocument();
    expect(screen.getByText("Healthy")).toBeInTheDocument();
    expect(screen.getAllByText("C:").length).toBeGreaterThan(0);
  });

  it("calls onAdminRequired if rescan clicked when non-admin", async () => {
    const onAdminRequired = vi.fn();
    render(<DiskPartitionsTab isAdmin={false} onAdminRequired={onAdminRequired} />);

    const rescanBtn = await screen.findByRole("button", { name: /^Rescan/i });
    fireEvent.click(rescanBtn);

    expect(onAdminRequired).toHaveBeenCalled();
    expect(api.disks.rescanDisks).not.toHaveBeenCalled();
  });

  it("triggers rescan when admin", async () => {
    const onAdminRequired = vi.fn();
    render(<DiskPartitionsTab isAdmin={true} onAdminRequired={onAdminRequired} />);

    const rescanBtn = await screen.findByRole("button", { name: /^Rescan/i });
    fireEvent.click(rescanBtn);

    expect(api.disks.rescanDisks).toHaveBeenCalled();
    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Disk rescan complete", "success");
    });
    expect(screen.getByRole("button", { name: /^Rescan/i })).toBeInTheDocument();
  });
});
