import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import RegistryBrowser, { formatRegFileContent, type RegistryBackupEntry } from "./RegistryBrowser";
import { api } from "../api";
import type { RegistryKey, RegistryValue } from "../types";

vi.mock("../api", () => ({
  api: {
    config: {
      getRegistryChildren: vi.fn(),
      getRegistryValues: vi.fn(),
      setRegistryValue: vi.fn(),
      deleteRegistryValue: vi.fn(),
      searchRegistry: vi.fn(),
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

describe("RegistryBrowser component", () => {
  const sampleChildren: RegistryKey[] = [
    {
      name: "Microsoft",
      path: "HKLM:\\SOFTWARE\\Microsoft",
      child_count: 5,
    },
  ];

  const sampleValues: RegistryValue[] = [
    {
      name: "ProgramFilesDir",
      data: "C:\\Program Files",
      reg_type: "REG_SZ",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    vi.mocked(api.config.getRegistryChildren).mockResolvedValue(sampleChildren);
    vi.mocked(api.config.getRegistryValues).mockResolvedValue(sampleValues);
    vi.mocked(api.config.setRegistryValue).mockResolvedValue("Value set successfully");
    vi.mocked(api.config.deleteRegistryValue).mockResolvedValue("Value deleted successfully");
  });

  it("renders registry tree roots and allows selecting a hive", async () => {
    render(<RegistryBrowser />);

    expect(await screen.findByText("HKLM")).toBeInTheDocument();
    expect(screen.getByText("HKCU")).toBeInTheDocument();
  });

  it("loads and displays registry values upon key selection", async () => {
    render(<RegistryBrowser />);

    const hklm = await screen.findByText("HKLM");
    fireEvent.click(hklm);

    expect(await screen.findByText("ProgramFilesDir")).toBeInTheDocument();
    expect(screen.getByText("C:\\Program Files")).toBeInTheDocument();
  });

  it("serializes Regedit5 .reg files accurately across DWord, QWord, Binary, ExpandString, MultiString, String, and deletions", () => {
    const base: Omit<RegistryBackupEntry, "existed" | "previousData" | "previousType"> = {
      id: "b1",
      timestamp: "2026-10-27T10:00:00.000Z",
      action: "Test",
      path: "HKCU:\\Software\\Test",
      valueName: "SampleValue",
    };

    expect(
      formatRegFileContent({ ...base, existed: false, previousData: null, previousType: "DWord" })
    ).toContain('"SampleValue"=-');

    expect(
      formatRegFileContent({ ...base, existed: true, previousData: "1", previousType: "DWord" })
    ).toContain('"SampleValue"=dword:00000001');

    expect(
      formatRegFileContent({ ...base, existed: true, previousData: "42", previousType: "QWord" })
    ).toContain('"SampleValue"=hex(b):2a,00,00,00,00,00,00,00');

    expect(
      formatRegFileContent({ ...base, existed: true, previousData: "41 42 0F", previousType: "Binary" })
    ).toContain('"SampleValue"=hex:41,42,0f');

    expect(
      formatRegFileContent({ ...base, existed: true, previousData: "A", previousType: "ExpandString" })
    ).toContain('"SampleValue"=hex(2):41,00,00,00');

    expect(
      formatRegFileContent({ ...base, existed: true, previousData: "A\nB", previousType: "MultiString" })
    ).toContain('"SampleValue"=hex(7):41,00,00,00,42,00,00,00,00,00');

    expect(
      formatRegFileContent({
        ...base,
        valueName: "(Default)",
        existed: true,
        previousData: "C:\\Tools",
        previousType: "String",
      })
    ).toContain('@="C:\\\\Tools"');
  });

  it("applies and reverts a Common Tweak while recording and restoring local backup snapshots", async () => {
    const explorerAdvPath = "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced";
    let hideFileExtVal = "0x00000001 (1)";

    vi.mocked(api.config.getRegistryValues).mockImplementation(async (path: string) => {
      if (path === explorerAdvPath) {
        return [{ name: "HideFileExt", data: hideFileExtVal, reg_type: "DWord" }];
      }
      return [];
    });

    vi.mocked(api.config.setRegistryValue).mockImplementation(async (path, name, val) => {
      if (path === explorerAdvPath && name === "HideFileExt") {
        hideFileExtVal = `0x0000000${val} (${val})`;
      }
      return "OK";
    });

    render(<RegistryBrowser />);
    expect(await screen.findByText("HKCU")).toBeInTheDocument();

    // Enable Edit Mode and expand Common Tweaks
    fireEvent.click(screen.getByRole("button", { name: /Enable Edit Mode/i }));
    fireEvent.click(screen.getByRole("button", { name: /Common Tweaks/i }));

    const extLabel = await screen.findByText("Show File Extensions");
    const tweakRow = extLabel.closest("div.flex.items-center.gap-3") as HTMLElement;
    expect(tweakRow).not.toBeNull();

    // Apply tweak (sets HideFileExt = "0")
    fireEvent.click(within(tweakRow).getByRole("button", { name: /Apply/i }));

    await waitFor(() => {
      expect(api.config.setRegistryValue).toHaveBeenCalledWith(
        explorerAdvPath,
        "HideFileExt",
        "0",
        "DWord"
      );
    });

    // Status flips to Applied and Revert button appears without unmounting tweakRow
    const revertBtn = await within(tweakRow).findByRole("button", { name: /Revert/i });
    expect(tweakRow.isConnected).toBe(true);
    fireEvent.click(revertBtn);

    await waitFor(() => {
      expect(api.config.setRegistryValue).toHaveBeenCalledWith(
        explorerAdvPath,
        "HideFileExt",
        "1",
        "DWord"
      );
    });
    expect(tweakRow.isConnected).toBe(true);

    // Open Backups drawer and verify snapshots were recorded and 1-click Restore works
    const backupsBtn = screen.getByRole("button", { name: "Registry backup history" });
    fireEvent.click(backupsBtn);

    expect(await screen.findByText("Applied tweak: Show File Extensions")).toBeInTheDocument();
    const restoreBtns = screen.getAllByRole("button", { name: /Restore/i });
    fireEvent.click(restoreBtns[0]);

    await waitFor(() => {
      expect(api.config.setRegistryValue).toHaveBeenCalledTimes(3);
    });

    // Clear history prompts confirmation before wiping saved backups
    fireEvent.click(screen.getByRole("button", { name: /Clear history/i }));
    const confirmDialog = await screen.findByRole("dialog", { name: /Clear Registry Backup History/i });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: /Clear History/i }));

    await waitFor(() => {
      expect(localStorage.getItem("aio-registry-backups")).toBeNull();
    });
  });
});
