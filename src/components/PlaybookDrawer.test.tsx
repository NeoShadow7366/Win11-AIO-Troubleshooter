import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PlaybookProvider, PlaybookDrawer, usePlaybook } from "./PlaybookDrawer";
import type { DiagnosedIssue } from "../types";

const mockShowToast = vi.fn();
const mockRepairCrashDumpConfig = vi.fn().mockResolvedValue("Dump settings repaired");
const mockStartService = vi.fn().mockResolvedValue(undefined);
const mockSetActivePowerPlan = vi.fn().mockResolvedValue(undefined);

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      repairCrashDumpConfig: (...args: unknown[]) => mockRepairCrashDumpConfig(...args),
    },
    services: {
      startService: (...args: unknown[]) => mockStartService(...args),
    },
    system: {
      setActivePowerPlan: (...args: unknown[]) => mockSetActivePowerPlan(...args),
    },
  },
}));

const sampleIssue: DiagnosedIssue = {
  id: "issue-svc-1",
  title: "Windows Update Service Stopped",
  severity: "warning",
  category: "Services",
  confidence: "High",
  plain_explanation: "The wuauserv service is not running.",
  matched_error_code: null,
  evidence: ["Service state: Stopped", "Exit code: 1077"],
  solutions: [
    {
      id: "sol-start-svc",
      title: "Start Windows Update",
      description: "Starts wuauserv immediately",
      risk_level: "safe",
      requires_admin: true,
      estimated_time: "5s",
      creates_backup: false,
      action: { kind: "start_service", service_name: "wuauserv" },
    },
    {
      id: "sol-open-svc",
      title: "Inspect Services",
      description: "Open the Services view",
      risk_level: "safe",
      requires_admin: false,
      estimated_time: "10s",
      creates_backup: false,
      action: { kind: "navigate", page: "services", query: "wuauserv" },
    },
  ],
};

function Harness({ issue }: { issue?: DiagnosedIssue }) {
  const { pinIssue, pinWorkflow, playbook } = usePlaybook();
  return (
    <div>
      <button
        type="button"
        onClick={() =>
          pinWorkflow({
            id: "wf-disk-health",
            title: "Disk Health Audit",
            subtitle: "2 guided checks",
            steps: [
              {
                label: "Open SMART Diagnostics",
                detail: "Inspect NVMe wear indicators",
                page: "storage",
                intent: { tab: "hardware", query: "smart" },
              },
            ],
          })
        }
      >
        Pin Workflow
      </button>
      {issue && (
        <button type="button" onClick={() => pinIssue(issue)}>
          Pin Issue
        </button>
      )}
      <span data-testid="playbook-state">{playbook ? playbook.id : "none"}</span>
    </div>
  );
}

describe("PlaybookDrawer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
  });

  it("pins a workflow, navigates on step action, minimizes, and resolves", () => {
    const onNavigate = vi.fn();

    render(
      <PlaybookProvider onNavigate={onNavigate} isAdmin={true}>
        <Harness />
        <PlaybookDrawer />
      </PlaybookProvider>
    );

    expect(screen.queryByRole("complementary", { name: /investigation playbook/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Pin Workflow" }));

    expect(screen.getByRole("complementary", { name: /investigation playbook/i })).toBeInTheDocument();
    expect(screen.getByText("Disk Health Audit")).toBeInTheDocument();
    expect(screen.getByText(/Open SMART Diagnostics/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Open$/i }));
    expect(onNavigate).toHaveBeenCalledWith("storage", { tab: "hardware", query: "smart" });

    fireEvent.click(screen.getByRole("button", { name: "Minimize" }));
    expect(screen.queryByRole("complementary", { name: /investigation playbook/i })).not.toBeInTheDocument();
    expect(screen.getByTestId("playbook-state")).toHaveTextContent("wf-disk-health");

    fireEvent.click(screen.getByRole("button", { name: "Pin Workflow" }));
    fireEvent.click(screen.getByRole("button", { name: /Mark Resolved/i }));
    expect(screen.getByTestId("playbook-state")).toHaveTextContent("none");
    expect(mockShowToast).toHaveBeenCalledWith("Investigation playbook marked as resolved", "success");
  });

  it("enforces admin elevation before executing admin remediation steps", async () => {
    const promptAdmin = vi.fn();
    const onNavigate = vi.fn();

    const { rerender } = render(
      <PlaybookProvider onNavigate={onNavigate} isAdmin={false} promptAdmin={promptAdmin}>
        <Harness issue={sampleIssue} />
        <PlaybookDrawer />
      </PlaybookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Pin Issue" }));
    expect(screen.getByText("Service state: Stopped")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Run Fix/i }));
    expect(promptAdmin).toHaveBeenCalledTimes(1);
    expect(mockStartService).not.toHaveBeenCalled();

    rerender(
      <PlaybookProvider onNavigate={onNavigate} isAdmin={true} promptAdmin={promptAdmin}>
        <Harness issue={sampleIssue} />
        <PlaybookDrawer />
      </PlaybookProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: /Run Fix/i }));
    await waitFor(() => {
      expect(mockStartService).toHaveBeenCalledWith("wuauserv");
    });
    expect(mockShowToast).toHaveBeenCalledWith('Started service "wuauserv"', "success");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  });
});
