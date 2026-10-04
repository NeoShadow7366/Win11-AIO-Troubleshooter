import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import DiskVolumesTab from "./DiskVolumesTab";
import { api } from "../api";
import type { BitLockerStatus, StorageSenseConfig } from "../types";

const mockShowToast = vi.fn();
vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../api", () => ({
  api: {
    disks: {
      getBitLockerStatus: vi.fn(),
      getPhysicalDisks: vi.fn(),
      getStorageSenseConfig: vi.fn(),
      getDiskQuotas: vi.fn(),
      getShadowCopies: vi.fn(),
    },
  },
}));

describe("DiskVolumesTab component", () => {
  const sampleBitLocker: BitLockerStatus = {
    drive_letter: "C:",
    protection_status: "Protected",
    encryption_method: "XTS-AES 128",
    volume_status: "FullyEncrypted",
    lock_status: "Unlocked",
    key_protectors: ["Tpm", "RecoveryPassword"],
    encryption_percentage: 100,
  };

  const sampleStorageSense: StorageSenseConfig = {
    enabled: true,
    run_frequency_days: 30,
    delete_temp_files: true,
    delete_recycle_bin_days: 14,
    delete_downloads_days: 30,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.disks.getBitLockerStatus).mockResolvedValue([sampleBitLocker]);
    vi.mocked(api.disks.getPhysicalDisks).mockResolvedValue([]);
    vi.mocked(api.disks.getStorageSenseConfig).mockResolvedValue(sampleStorageSense);
    vi.mocked(api.disks.getDiskQuotas).mockResolvedValue([]);
    vi.mocked(api.disks.getShadowCopies).mockResolvedValue([]);
  });

  it("renders volumes tabs and loads BitLocker status by default", async () => {
    render(
      <DiskVolumesTab selectedDrive="C:" isAdmin={true} onAdminRequired={vi.fn()} />
    );

    expect(screen.getByText(/BitLocker/i)).toBeInTheDocument();
    const statusElements = await screen.findAllByText("FullyEncrypted");
    expect(statusElements.length).toBeGreaterThan(0);
    expect(screen.getByText("XTS-AES 128")).toBeInTheDocument();
  });

  it("switches to Storage Sense tab and loads config", async () => {
    render(
      <DiskVolumesTab selectedDrive="C:" isAdmin={true} onAdminRequired={vi.fn()} />
    );

    const storageSenseTab = screen.getByRole("button", { name: /Storage Sense/i });
    fireEvent.click(storageSenseTab);

    expect(await screen.findByText(/Automatically free up disk space/i)).toBeInTheDocument();
  });
});
