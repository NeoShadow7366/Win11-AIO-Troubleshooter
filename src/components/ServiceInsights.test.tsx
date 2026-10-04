import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ServiceInsights from "./ServiceInsights";
import { api } from "../api";
import type { ServiceInfo, FavoriteItem, ServiceInsightResult } from "../types";

vi.mock("../api", () => ({
  api: {
    services: {
      getServices: vi.fn(),
      getFavorites: vi.fn(),
      getServiceInsights: vi.fn(),
      addFavorite: vi.fn(),
      removeFavorite: vi.fn(),
    },
    events: {
      getEventLogs: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("ServiceInsights component", () => {
  const sampleServices: ServiceInfo[] = [
    {
      name: "wuauserv",
      display_name: "Windows Update",
      status: "Running",
      start_type: "Manual",
    },
    {
      name: "Spooler",
      display_name: "Print Spooler",
      status: "Running",
      start_type: "Automatic",
    },
  ];

  const sampleFavorites: FavoriteItem[] = [
    {
      item_type: "service",
      name: "wuauserv",
      display_name: "Windows Update",
      path: null,
    },
  ];

  const sampleInsight: ServiceInsightResult = {
    executable_path: "C:\\WINDOWS\\system32\\svchost.exe -k netsvcs -p",
    description: "Enables the detection, download, and installation of updates for Windows and other programs.",
    start_mode: "Manual",
    state: "Running",
    process_id: 1234,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.services.getServices).mockResolvedValue(sampleServices);
    vi.mocked(api.services.getFavorites).mockResolvedValue(sampleFavorites);
    vi.mocked(api.services.getServiceInsights).mockResolvedValue(sampleInsight);
    vi.mocked(api.events.getEventLogs).mockResolvedValue([]);
  });

  it("renders services list and favorites", async () => {
    render(<ServiceInsights />);

    const wuElements = await screen.findAllByText("Windows Update");
    expect(wuElements.length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Print Spooler")).toBeInTheDocument();
  });

  it("opens details pane when a service is selected", async () => {
    render(<ServiceInsights />);

    const wuElements = await screen.findAllByText("Windows Update");
    fireEvent.click(wuElements[0]);

    await waitFor(() => {
      expect(api.services.getServiceInsights).toHaveBeenCalledWith("wuauserv");
    });
  });
});
