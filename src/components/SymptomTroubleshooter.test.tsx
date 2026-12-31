import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import SymptomTroubleshooter from "./SymptomTroubleshooter";
import { PlaybookProvider, PlaybookDrawer } from "./PlaybookDrawer";
import type { IssueAnalysisReport } from "../types";

const mockNavigate = vi.fn();
const mockPromptAdmin = vi.fn();
const mockShowToast = vi.fn();
const mockRunIssueAnalysis = vi.fn();
const mockLookupErrorCode = vi.fn();
const mockRepairCrashDumpConfig = vi.fn();

vi.mock("./Layout", () => ({
  useNavigate: () => mockNavigate,
  useAdmin: () => ({
    isAdmin: true,
    promptAdmin: mockPromptAdmin,
  }),
}));

vi.mock("../contexts/AppContexts", () => ({
  useNavigate: () => mockNavigate,
  useAdmin: () => ({
    isAdmin: true,
    promptAdmin: mockPromptAdmin,
  }),
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      runIssueAnalysis: (...args: unknown[]) => mockRunIssueAnalysis(...args),
      lookupErrorCode: (...args: unknown[]) => mockLookupErrorCode(...args),
      repairCrashDumpConfig: (...args: unknown[]) => mockRepairCrashDumpConfig(...args),
    },
  },
}));

describe("SymptomTroubleshooter component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  it("renders all 6 symptom workflows and routes with contextual intent when a step is clicked", () => {
    render(<SymptomTroubleshooter />);

    expect(screen.getByText("What issue are you solving?")).toBeInTheDocument();
    expect(screen.getByText("PC is Slow or Hot")).toBeInTheDocument();
    expect(screen.getByText("PC Crashed or Blue Screen")).toBeInTheDocument();
    expect(screen.getByText("Internet or Wi-Fi Issues")).toBeInTheDocument();
    expect(screen.getByText("Disk Almost Full")).toBeInTheDocument();
    expect(screen.getByText("App or Game Crashing")).toBeInTheDocument();
    expect(screen.getByText("Windows Update / System File Errors")).toBeInTheDocument();

    // Expand Disk Almost Full workflow and check accurate step 3 description
    fireEvent.click(screen.getByRole("button", { name: /Disk Almost Full/i }));
    expect(
      screen.getByText("Review large installed programs and remove unused apps")
    ).toBeInTheDocument();

    // Expand BSOD workflow and trigger step navigation
    fireEvent.click(screen.getByRole("button", { name: /PC Crashed or Blue Screen/i }));
    const stepBtn = screen.getByRole("button", {
      name: /Run Root-Cause Hypothesis Engine/i,
    });
    expect(stepBtn).toBeInTheDocument();

    fireEvent.click(stepBtn);
    expect(mockNavigate).toHaveBeenCalledWith("bsod", { tab: "investigation" });
  });

  it("supports collapsing and persists state in localStorage", () => {
    render(<SymptomTroubleshooter />);

    const collapseBtn = screen.getByRole("button", {
      name: /Collapse guided troubleshooter/i,
    });
    fireEvent.click(collapseBtn);

    expect(screen.queryByText("PC is Slow or Hot")).not.toBeInTheDocument();
    expect(localStorage.getItem("aio-symptom-strip-collapsed")).toBe("true");

    const expandBtn = screen.getByRole("button", {
      name: /Expand guided troubleshooter/i,
    });
    fireEvent.click(expandBtn);
    expect(screen.getByText("PC is Slow or Hot")).toBeInTheDocument();
    expect(localStorage.getItem("aio-symptom-strip-collapsed")).toBe("false");
  });

  it("runs 'Scan My PC' (runIssueAnalysis) and renders verdict, filtered noise badge, probes, detected issues, and 1-click solutions", async () => {
    const sampleReport: IssueAnalysisReport = {
      scope: "full",
      scanned_at: "2026-11-16T03:00:00Z",
      health_verdict: "critical_issues",
      headline: "Detected 1 critical crash dump configuration problem on this PC",
      benign_noise_filtered: 4,
      probes: [
        {
          probe_id: "cpu-mem",
          label: "CPU & Memory",
          status: "pass",
          summary: "Normal load",
        },
        {
          probe_id: "crash-dumps",
          label: "Crash Dumps",
          status: "critical",
          summary: "Minidumps disabled",
        },
      ],
      issues: [
        {
          id: "issue-dump-disabled",
          severity: "critical",
          confidence: "High",
          category: "BSOD / Kernel",
          title: "Crash Minidump Recording Is Disabled",
          plain_explanation:
            "Windows is not configured to save small memory dumps, preventing root-cause analysis after sudden reboots.",
          evidence: [
            "CrashDumpEnabled = 0 in HKLM\\SYSTEM\\CurrentControlSet\\Control\\CrashControl",
            "2 Kernel-Power Event 41 entries in the last 7 days",
          ],
          matched_error_code: "Event 41",
          solutions: [
            {
              id: "sol-fix-dump",
              title: "Enable Small Memory Dumps",
              description: "Configure CrashDumpEnabled=3 and 2GB+ pagefile",
              risk_level: "safe",
              requires_admin: true,
              estimated_time: "5s",
              creates_backup: false,
              action: { kind: "fix_dump_config" },
            },
            {
              id: "sol-open-bsod",
              title: "Open Stability Center",
              description: "Inspect recent shutdowns",
              risk_level: "safe",
              requires_admin: false,
              estimated_time: "Instant",
              creates_backup: false,
              action: { kind: "navigate", page: "bsod", tab: "investigation" },
            },
          ],
        },
      ],
    };

    mockRunIssueAnalysis.mockResolvedValueOnce(sampleReport);
    mockRepairCrashDumpConfig.mockResolvedValueOnce("Minidump recording enabled");

    render(
      <PlaybookProvider onNavigate={mockNavigate} isAdmin={true}>
        <SymptomTroubleshooter />
        <PlaybookDrawer />
      </PlaybookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /Scan My PC/i }));

    expect(mockRunIssueAnalysis).toHaveBeenCalledWith("full");

    await waitFor(() => {
      expect(
        screen.getByText("Detected 1 critical crash dump configuration problem on this PC")
      ).toBeInTheDocument();
    });

    expect(
      screen.getByText(/Filtered 4 harmless OS background warnings/i)
    ).toBeInTheDocument();
    expect(screen.getByText("Crash Minidump Recording Is Disabled")).toBeInTheDocument();
    expect(
      screen.getByText(/CrashDumpEnabled = 0 in HKLM/i)
    ).toBeInTheDocument();

    // Execute 1-click direct fix solution
    fireEvent.click(screen.getByRole("button", { name: /Enable Small Memory Dumps/i }));
    await waitFor(() => {
      expect(mockRepairCrashDumpConfig).toHaveBeenCalledTimes(1);
    });

    // Pin issue to Investigation Playbook Drawer
    fireEvent.click(screen.getByRole("button", { name: /Pin to Playbook/i }));
    const drawer = screen.getByRole("complementary", {
      name: /Investigation Playbook/i,
    });
    expect(drawer).toBeInTheDocument();

    // Toggle step checkbox and mark resolved
    const stepCheckbox = screen.getByRole("checkbox", {
      name: /Mark step 1 \(Enable Small Memory Dumps\) completed/i,
    });
    fireEvent.click(stepCheckbox);
    expect(stepCheckbox).toBeChecked();

    fireEvent.click(screen.getByRole("button", { name: /Mark Resolved/i }));
    expect(
      screen.queryByRole("complementary", { name: /Investigation Playbook/i })
    ).not.toBeInTheDocument();
  });

  it("decodes error codes via lookupErrorCode and falls back cleanly to offline signature matching", async () => {
    // First call returns null so offline fallback decodes Event 10016
    mockLookupErrorCode.mockResolvedValueOnce(null);

    render(<SymptomTroubleshooter />);

    const input = screen.getByPlaceholderText(
      /Paste error code or event \(e\.g\. 0x116, 0x80070005, Event 10016, Code 43\)/i
    );
    fireEvent.change(input, { target: { value: "Event 10016" } });
    fireEvent.click(screen.getByRole("button", { name: /Analyze Error/i }));

    await waitFor(() => {
      expect(mockLookupErrorCode).toHaveBeenCalledWith("Event 10016");
      expect(
        screen.getByText("Benign DCOM Launch Permission Warning")
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Safe to Ignore \(Benign OS Noise\)/i)
    ).toBeInTheDocument();

    // Click quick sample chip 0x80070005 (offline fallback when backend rejects)
    mockLookupErrorCode.mockRejectedValueOnce(new Error("IPC offline"));
    fireEvent.click(screen.getByRole("button", { name: "0x80070005" }));

    await waitFor(() => {
      expect(mockLookupErrorCode).toHaveBeenCalledWith("0x80070005");
      expect(
        screen.getByText(/E_ACCESSDENIED \(Access Denied\)/i)
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("button", { name: /Reset Windows Update Download Cache/i })
    ).toBeInTheDocument();

    // Unknown error code shows Event Viewer jump fallback
    mockLookupErrorCode.mockResolvedValueOnce(null);
    fireEvent.change(input, { target: { value: "MY_UNKNOWN_CODE_999" } });
    fireEvent.click(screen.getByRole("button", { name: /Analyze Error/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/No exact signature match for/i)
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Search Event Viewer/i }));
    expect(mockNavigate).toHaveBeenCalledWith("eventviewer", {
      query: "MY_UNKNOWN_CODE_999",
    });
  });

  it("supports workflow-scoped automated check and pinning a workflow to PlaybookDrawer with Escape minimize", async () => {
    mockRunIssueAnalysis.mockResolvedValueOnce({
      scope: "network-issues",
      scanned_at: "2026-11-16T03:05:00Z",
      health_verdict: "healthy",
      headline: "Network adapters and DNS resolution are healthy",
      benign_noise_filtered: 0,
      probes: [{ probe_id: "net", label: "Network", status: "pass", summary: "Connected" }],
      issues: [],
    });

    render(
      <PlaybookProvider onNavigate={mockNavigate}>
        <SymptomTroubleshooter />
        <PlaybookDrawer />
      </PlaybookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /Internet or Wi-Fi Issues/i }));
    fireEvent.click(screen.getByRole("button", { name: /Run Live Automated Check/i }));

    await waitFor(() => {
      expect(mockRunIssueAnalysis).toHaveBeenCalledWith("network-issues");
      expect(
        screen.getByText("Network adapters and DNS resolution are healthy")
      ).toBeInTheDocument();
    });

    // Pin workflow to playbook
    fireEvent.click(screen.getByRole("button", { name: /Pin to Playbook/i }));
    expect(
      screen.getByRole("complementary", { name: /Investigation Playbook/i })
    ).toBeInTheDocument();
    expect(sessionStorage.getItem("aio-active-playbook")).toContain("network-issues");

    // Minimize drawer via Escape key while keeping playbook persisted in sessionStorage
    fireEvent.keyDown(window, { key: "Escape" });
    expect(
      screen.queryByRole("complementary", { name: /Investigation Playbook/i })
    ).not.toBeInTheDocument();
    expect(sessionStorage.getItem("aio-active-playbook")).toContain("network-issues");
  });

  it("clears selected symptom cleanly when collapsed", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<SymptomTroubleshooter />);

      fireEvent.click(screen.getByRole("button", { name: /Disk Almost Full/i }));
      expect(
        screen.getByText("Review large installed programs and remove unused apps")
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Collapse guided troubleshooter/i }));
      expect(localStorage.getItem("aio-symptom-strip-collapsed")).toBe("true");

      fireEvent.click(screen.getByRole("button", { name: /Expand guided troubleshooter/i }));
      expect(
        screen.queryByText("Review large installed programs and remove unused apps")
      ).not.toBeInTheDocument();
      expect(errorSpy).not.toHaveBeenCalled();
    } finally {
      errorSpy.mockRestore();
    }
  });
});
