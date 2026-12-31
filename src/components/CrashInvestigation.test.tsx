import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import CrashInvestigationPanel from "./CrashInvestigation";
import { api } from "../api";
import type { CrashInvestigation } from "../types";

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      runCrashInvestigation: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("../contexts/AppContexts", () => ({
  usePageVisible: () => true,
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
  useNavigate: () => vi.fn(),
}));

describe("CrashInvestigation component", () => {
  const sampleInvestigation: CrashInvestigation = {
    summary: "NVIDIA display driver crash detected repeatedly.",
    hypotheses: [
      {
        title: "Graphics Driver Fault",
        description: "Frequent TDR and bug checks pointing to NVIDIA kernel driver nvlddmkm.sys.",
        confidence: "High",
        evidence: ["nvlddmkm.sys fault in VIDEO_TDR_FAILURE"],
        recommended_actions: ["Perform clean GPU driver installation with DDU"],
      },
    ],
    dump_config: {
      dump_enabled: true,
      dump_type: 1,
      dump_type_label: "Automatic",
      dump_file_path: "%SystemRoot%\\MEMORY.DMP",
      minidump_dir: "%SystemRoot%\\Minidump",
      overwrite_existing: true,
      auto_reboot: false,
      dump_drive_free_gb: 150,
      dump_drive_total_gb: 512,
      pagefile_size_mb: 16384,
      issues: [],
      recommendations: [],
    },
    unexpected_shutdowns: [],
    wer_reports: [],
    recent_driver_changes: [],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.diagnostics.runCrashInvestigation).mockResolvedValue(sampleInvestigation);
  });

  it("renders crash investigation findings and hypotheses", async () => {
    render(<CrashInvestigationPanel />);

    expect(await screen.findByText("Graphics Driver Fault")).toBeInTheDocument();
    expect(screen.getByText(/NVIDIA display driver crash detected repeatedly/)).toBeInTheDocument();
  });
});
