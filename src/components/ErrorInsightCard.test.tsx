import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ErrorInsight } from "../types";
import ErrorInsightCard from "./ErrorInsightCard";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  isAdmin: false,
  promptAdmin: vi.fn(),
  showToast: vi.fn(),
  repairCrashDumpConfig: vi.fn(),
  startService: vi.fn(),
  setActivePowerPlan: vi.fn(),
}));

vi.mock("../api", () => ({
  api: {
    diagnostics: {
      repairCrashDumpConfig: mocks.repairCrashDumpConfig,
    },
    services: {
      startService: mocks.startService,
    },
    system: {
      setActivePowerPlan: mocks.setActivePowerPlan,
    },
  },
}));

vi.mock("../contexts/AppContexts", () => ({
  useNavigate: () => mocks.navigate,
  useAdmin: () => ({
    isAdmin: mocks.isAdmin,
    promptAdmin: mocks.promptAdmin,
  }),
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({
    showToast: mocks.showToast,
  }),
}));

const actionableInsight: ErrorInsight = {
  code: "0x00000116",
  name: "VIDEO_TDR_FAILURE",
  category: "GPU / Display",
  classification: "critical",
  confidence: "High",
  plain_explanation:
    "Windows attempted to reset your display driver after the GPU stopped responding.",
  likely_causes: [
    "Corrupted or unstable graphics driver",
    "GPU thermal throttling under load",
  ],
  is_safe_to_ignore: false,
  solutions: [
    {
      id: "inspect-gpu-drv",
      title: "Inspect Display Drivers",
      description: "Check GPU driver version in Driver Manager",
      risk_level: "safe",
      requires_admin: false,
      estimated_time: "Instant",
      creates_backup: false,
      action: {
        kind: "navigate",
        page: "drivers",
        tab: "all",
        query: "Display",
        severity: "error",
      },
    },
    {
      id: "sfc-gpu",
      title: "Run SFC System File Scan",
      description: "Repair corrupted OS display components",
      risk_level: "safe",
      requires_admin: true,
      estimated_time: "5–10m",
      creates_backup: false,
      action: {
        kind: "run_cli_tool",
        tool_id: "sfc",
      },
    },
  ],
};

const benignNoiseInsight: ErrorInsight = {
  code: "Event 10016 (DCOM)",
  name: "Benign DCOM Launch Permission Warning",
  category: "Benign OS Noise",
  classification: "benign_noise",
  confidence: "High",
  plain_explanation:
    "DistributedCOM Event 10016 is by-design Windows background behavior and does not cause crashes.",
  likely_causes: ["Default Windows COM security descriptor self-check (by design)"],
  is_safe_to_ignore: true,
  solutions: [],
};

describe("ErrorInsightCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.isAdmin = false;
  });

  it("renders an actionable ErrorInsight with code, name, explanation, root causes, and solution buttons", () => {
    render(<ErrorInsightCard insight={actionableInsight} />);

    expect(
      screen.getByRole("region", { name: "Diagnostic insight for 0x00000116" })
    ).toBeInTheDocument();
    expect(screen.getByText("0x00000116")).toBeInTheDocument();
    expect(screen.getByText("VIDEO_TDR_FAILURE")).toBeInTheDocument();
    expect(screen.getByText("GPU / Display · High Confidence")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Windows attempted to reset your display driver after the GPU stopped responding."
      )
    ).toBeInTheDocument();

    expect(screen.getByText("Most Likely Root Causes")).toBeInTheDocument();
    expect(screen.getByText("Corrupted or unstable graphics driver")).toBeInTheDocument();
    expect(screen.getByText("GPU thermal throttling under load")).toBeInTheDocument();

    expect(
      screen.getByRole("button", { name: /Inspect Display Drivers/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Run SFC System File Scan/i })
    ).toBeInTheDocument();
  });

  it("renders benign noise badge and hides the root-cause list when is_safe_to_ignore is true", () => {
    render(<ErrorInsightCard insight={benignNoiseInsight} />);

    expect(
      screen.getByText("Safe to Ignore (Benign OS Noise)")
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "DistributedCOM Event 10016 is by-design Windows background behavior and does not cause crashes."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("Most Likely Root Causes")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Default Windows COM security descriptor self-check (by design)")
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Recommended Solutions")).not.toBeInTheDocument();
  });

  it("prompts for Admin elevation and blocks backend mutations when isAdmin is false", () => {
    mocks.isAdmin = false;

    const adminMutationInsight: ErrorInsight = {
      ...actionableInsight,
      solutions: [
        {
          id: "fix-dump",
          title: "Repair Crash Dump Config",
          description: "Enable Small Memory Dump (256 KB)",
          risk_level: "safe",
          requires_admin: true,
          estimated_time: "2s",
          creates_backup: false,
          action: { kind: "fix_dump_config" },
        },
      ],
    };

    render(<ErrorInsightCard insight={adminMutationInsight} />);

    expect(screen.getByText("Admin")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Repair Crash Dump Config/i })
    );

    expect(mocks.promptAdmin).toHaveBeenCalledTimes(1);
    expect(mocks.repairCrashDumpConfig).not.toHaveBeenCalled();
    expect(mocks.startService).not.toHaveBeenCalled();
    expect(mocks.setActivePowerPlan).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("executes fix_dump_config, start_service, and set_power_balanced mutations when isAdmin is true", async () => {
    mocks.isAdmin = true;
    mocks.repairCrashDumpConfig.mockResolvedValue("Crash dump settings restored");
    mocks.startService.mockResolvedValue(undefined);
    mocks.setActivePowerPlan.mockResolvedValue(undefined);
    const onActionComplete = vi.fn();

    const directMutationInsight: ErrorInsight = {
      ...actionableInsight,
      solutions: [
        {
          id: "fix-dump",
          title: "Repair Crash Dump Config",
          description: "Enable minidump creation",
          risk_level: "safe",
          requires_admin: true,
          estimated_time: "2s",
          creates_backup: false,
          action: { kind: "fix_dump_config" },
        },
        {
          id: "start-spooler",
          title: "Start Print Spooler",
          description: "Restart Spooler service",
          risk_level: "safe",
          requires_admin: true,
          estimated_time: "3s",
          creates_backup: false,
          action: { kind: "start_service", service_name: "Spooler" },
        },
        {
          id: "power-balanced",
          title: "Switch to Balanced Power Plan",
          description: "Restore balanced PCIe & CPU states",
          risk_level: "safe",
          requires_admin: true,
          estimated_time: "1s",
          creates_backup: false,
          action: { kind: "set_power_balanced" },
        },
      ],
    };

    render(
      <ErrorInsightCard
        insight={directMutationInsight}
        onActionComplete={onActionComplete}
      />
    );

    expect(screen.getAllByText("Fix")).toHaveLength(3);

    fireEvent.click(
      screen.getByRole("button", { name: /Repair Crash Dump Config/i })
    );
    await waitFor(() => {
      expect(mocks.repairCrashDumpConfig).toHaveBeenCalledTimes(1);
      expect(mocks.showToast).toHaveBeenCalledWith(
        "Crash dump settings restored",
        "success"
      );
      expect(screen.getAllByText("Fix")).toHaveLength(2);
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Start Print Spooler/i })
    );
    await waitFor(() => {
      expect(mocks.startService).toHaveBeenCalledWith("Spooler");
      expect(mocks.showToast).toHaveBeenCalledWith(
        'Started service "Spooler"',
        "success"
      );
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Switch to Balanced Power Plan/i })
    );
    await waitFor(() => {
      expect(mocks.setActivePowerPlan).toHaveBeenCalledWith(
        "381b4222-f694-41f0-9685-ff5bb260df2e"
      );
      expect(mocks.showToast).toHaveBeenCalledWith(
        "Switched active power plan to Balanced",
        "success"
      );
      expect(screen.queryByText("Fix")).not.toBeInTheDocument();
    });

    expect(onActionComplete).toHaveBeenCalledTimes(3);
  });

  it("navigates to target views for navigate actions and deep-links CLI tools to quicktools", () => {
    mocks.isAdmin = true;

    render(<ErrorInsightCard insight={actionableInsight} />);

    fireEvent.click(
      screen.getByRole("button", { name: /Inspect Display Drivers/i })
    );
    expect(mocks.navigate).toHaveBeenCalledWith("drivers", {
      tab: "all",
      query: "Display",
      severity: "error",
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Run SFC System File Scan/i })
    );
    expect(mocks.navigate).toHaveBeenCalledWith("quicktools", {
      tab: "quicktools",
      toolId: "sfc",
      query: "sfc",
    });
  });
});
