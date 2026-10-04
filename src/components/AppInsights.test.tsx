import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AppInsights from "./AppInsights";
import { api } from "../api";
import type { ProcessInfo, FavoriteItem, AppInsightResult } from "../types";

const mockNavigate = vi.fn();

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  useNavigate: () => mockNavigate,
  usePageVisible: () => true,
}));

vi.mock("../api", () => ({
  api: {
    processes: {
      getProcesses: vi.fn(),
      getAppInsights: vi.fn(),
    },
    system: {
      getFavorites: vi.fn(),
      openPathInExplorer: vi.fn(),
    },
  },
}));

describe("AppInsights component", () => {
  const sampleProcesses: ProcessInfo[] = [
    {
      pid: 1001,
      name: "chrome.exe",
      cpu_usage: 4.5,
      memory_mb: 250.0,
      status: "Running",
      path: "C:\\Program Files\\Google\\Chrome\\chrome.exe",
      disk_read_bytes: 1024,
      disk_write_bytes: 2048,
      parent_pid: 1,
      net_bytes_sent: 100,
      net_bytes_recv: 200,
    },
    {
      pid: 1002,
      name: "chrome.exe",
      cpu_usage: 2.1,
      memory_mb: 180.0,
      status: "Running",
      path: "C:\\Program Files\\Google\\Chrome\\chrome.exe",
      disk_read_bytes: 512,
      disk_write_bytes: 1024,
      parent_pid: 1001,
      net_bytes_sent: 50,
      net_bytes_recv: 100,
    },
    {
      pid: 2001,
      name: "code.exe",
      cpu_usage: 1.2,
      memory_mb: 320.0,
      status: "Running",
      path: "C:\\Program Files\\VSCode\\Code.exe",
      disk_read_bytes: 2048,
      disk_write_bytes: 4096,
      parent_pid: 1,
      net_bytes_sent: 0,
      net_bytes_recv: 0,
    },
  ];

  const sampleFavorites: FavoriteItem[] = [];

  const sampleInsight: AppInsightResult = {
    processes: [sampleProcesses[0]],
    event_logs: [
      {
        time_created: "2026-10-02 12:00:00",
        level: "Warning",
        source: "Application",
        event_id: 1001,
        message: "High memory utilization warning",
      },
    ],
    exe_path: "C:\\Program Files\\Google\\Chrome\\chrome.exe",
    install_directory: "C:\\Program Files\\Google\\Chrome",
    appdata_directory: "C:\\Users\\User\\AppData\\Local\\Google\\Chrome",
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.processes.getProcesses).mockResolvedValue(sampleProcesses);
    vi.mocked(api.system.getFavorites).mockResolvedValue(sampleFavorites);
    vi.mocked(api.processes.getAppInsights).mockResolvedValue(sampleInsight);
  });

  it("loads and groups running processes by application name", async () => {
    render(<AppInsights />);

    expect(await screen.findByText("chrome")).toBeInTheDocument();
    expect(screen.getByText("code")).toBeInTheDocument();
    expect(screen.getByText(/2 processes/i)).toBeInTheDocument();
  });

  it("filters application list via search input", async () => {
    render(<AppInsights />);

    expect(await screen.findByText("chrome")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Filter applications/i);
    fireEvent.change(searchInput, { target: { value: "code" } });

    expect(screen.getByText("code")).toBeInTheDocument();
    expect(screen.queryByText("chrome")).not.toBeInTheDocument();
  });

  it("loads and displays deep insights when selecting an app", async () => {
    render(<AppInsights />);

    const appItem = await screen.findByText("chrome");
    fireEvent.click(appItem);

    await waitFor(() => {
      expect(api.processes.getAppInsights).toHaveBeenCalledWith("chrome");
    });

    expect(await screen.findByText("High memory utilization warning")).toBeInTheDocument();
    expect(screen.getByText("Exe Path")).toBeInTheDocument();
  });
});
