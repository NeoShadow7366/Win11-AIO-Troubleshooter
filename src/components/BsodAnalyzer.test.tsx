import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import BsodAnalyzer from "./BsodAnalyzer";
import { NavigationIntentContext } from "../hooks/useNavigationIntent";
import { api } from "../api";
import type { MinidumpInfo, BsodRecord } from "../types";

vi.mock("../api", () => ({
  api: {
    events: {
      getMinidumps: vi.fn(),
      getBsodHistory: vi.fn(),
      analyzeDump: vi.fn(),
      openDumpFile: vi.fn(),
      openDumpFolder: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
}));

vi.mock("./CrashInvestigation", () => ({
  default: () => <div>Crash Investigation Subview</div>,
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn(),
}));

describe("BsodAnalyzer component", () => {
  const sampleDumps: MinidumpInfo[] = [
    {
      filename: "092026-10234-01.dmp",
      full_path: "C:\\Windows\\Minidump\\092026-10234-01.dmp",
      date_created: "2026-09-20 14:22:10",
      size_kb: 512,
    },
  ];

  const sampleBsods: BsodRecord[] = [
    {
      date: "2026-09-20 14:22:00",
      bugcheck_code: "0x0000003B",
      description: "SYSTEM_SERVICE_EXCEPTION",
      parameters: "0x00000000c0000005, 0xfffff80123456789",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.events.getMinidumps).mockResolvedValue(sampleDumps);
    vi.mocked(api.events.getBsodHistory).mockResolvedValue(sampleBsods);
  });

  it("loads and displays minidumps and BSOD history", async () => {
    render(<BsodAnalyzer />);

    expect(await screen.findByText("092026-10234-01.dmp")).toBeInTheDocument();
    expect(screen.getByText("0x0000003B")).toBeInTheDocument();
    expect(screen.getByText("SYSTEM_SERVICE_EXCEPTION")).toBeInTheDocument();
  });

  it("analyzes dump on click and renders details", async () => {
    vi.mocked(api.events.analyzeDump).mockResolvedValueOnce({
      bug_check_code: "0x0000003B",
      bug_check_description: "A system service exception occurred in ntoskrnl.exe",
      timestamp: "2026-09-20 14:22:10",
      parameters: ["0xc0000005"],
      faulting_module: "ntoskrnl.exe",
      process_at_crash: "System",
      system_uptime: "2 days, 4 hours",
      dump_type: "Kernel Minidump",
      os_version: "Windows 11 Build 26100",
      raw_output: "Dump analysis output",
    });

    render(<BsodAnalyzer />);

    const dumpRow = await screen.findByText("092026-10234-01.dmp");
    fireEvent.click(dumpRow);

    await waitFor(() => {
      expect(api.events.analyzeDump).toHaveBeenCalledWith("C:\\Windows\\Minidump\\092026-10234-01.dmp");
    });

    expect(await screen.findByText("ntoskrnl.exe")).toBeInTheDocument();
  });

  it("switches to investigation tab", async () => {
    render(<BsodAnalyzer />);

    const investigationTab = await screen.findByRole("button", { name: /investigation/i });
    fireEvent.click(investigationTab);

    expect(await screen.findByText("Crash Investigation Subview")).toBeInTheDocument();
  });

  it("hides duplicate internal tab switcher when embeddedInHub is true and dispatches driver/process deep-links", async () => {
    const navigateWithIntent = vi.fn();
    vi.mocked(api.events.analyzeDump).mockResolvedValueOnce({
      bug_check_code: "0x00000116",
      bug_check_description: "VIDEO_TDR_FAILURE",
      timestamp: "2026-09-20 14:22:10",
      parameters: ["0xfffffa80"],
      faulting_module: "nvlddmkm.sys",
      process_at_crash: "game.exe",
      system_uptime: "1 hour",
      dump_type: "Kernel Minidump",
      os_version: "Windows 11 Build 26100",
      raw_output: "Dump analysis output",
    });

    render(
      <NavigationIntentContext.Provider
        value={{ intent: null, navigateWithIntent, clearIntent: vi.fn() }}
      >
        <BsodAnalyzer embeddedInHub />
      </NavigationIntentContext.Provider>
    );

    expect(await screen.findByText("092026-10234-01.dmp")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /BSOD Analysis/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Crash Investigation/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("092026-10234-01.dmp"));
    expect(await screen.findByText("nvlddmkm.sys")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Inspect in Drivers →" }));
    expect(navigateWithIntent).toHaveBeenCalledWith("drivers", { query: "nvlddmkm" });

    fireEvent.click(screen.getByRole("button", { name: "Inspect Process →" }));
    expect(navigateWithIntent).toHaveBeenCalledWith("processes", { query: "game.exe" });
  });
});
