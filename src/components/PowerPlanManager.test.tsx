import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import PowerPlanManager from "./PowerPlanManager";
import { api } from "../api";
import type { PowerPlan, PowerSetting } from "../types";

vi.mock("../api", () => ({
  api: {
    system: {
      getPowerPlans: vi.fn(),
      getPowerPlanSettings: vi.fn(),
      setActivePowerPlan: vi.fn(),
      deletePowerPlan: vi.fn(),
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

describe("PowerPlanManager component", () => {
  const samplePlans: PowerPlan[] = [
    {
      guid: "381b4222-f694-41f0-9685-ff5bb260df2e",
      name: "Balanced",
      is_active: true,
    },
    {
      guid: "8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c",
      name: "High performance",
      is_active: false,
    },
  ];

  const sampleSettings: PowerSetting[] = [
    {
      name: "Turn off display after",
      subgroup: "Display",
      ac_value: "0x00000384",
      dc_value: "0x0000012c",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.getPowerPlans).mockResolvedValue(samplePlans);
    vi.mocked(api.system.getPowerPlanSettings).mockResolvedValue(sampleSettings);
    vi.mocked(api.system.setActivePowerPlan).mockResolvedValue(undefined);
  });

  it("loads and displays power plans", async () => {
    render(<PowerPlanManager />);

    await waitFor(() => {
      expect(api.system.getPowerPlans).toHaveBeenCalledTimes(1);
    });

    const balancedElements = await screen.findAllByText("Balanced");
    expect(balancedElements.length).toBeGreaterThan(0);
    expect(screen.getByText("High performance")).toBeInTheDocument();
    expect(screen.getByText("ACTIVE")).toBeInTheDocument();
  });

  it("expands plan to load settings", async () => {
    render(<PowerPlanManager />);

    const expandBtn = await screen.findByLabelText("Expand Balanced settings");
    fireEvent.click(expandBtn);

    await waitFor(() => {
      expect(api.system.getPowerPlanSettings).toHaveBeenCalledWith("381b4222-f694-41f0-9685-ff5bb260df2e");
    });

    expect(await screen.findByText("Turn off display after")).toBeInTheDocument();
  });
});
