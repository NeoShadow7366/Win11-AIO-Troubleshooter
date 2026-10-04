import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import TaskScheduler from "./TaskScheduler";
import { api } from "../api";
import type { ScheduledTaskInfo } from "../types";

vi.mock("../api", () => ({
  api: {
    maintenance: {
      getAllScheduledTasks: vi.fn(),
      toggleScheduledTaskState: vi.fn(),
      runScheduledTask: vi.fn(),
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

describe("TaskScheduler component", () => {
  const sampleTasks: ScheduledTaskInfo[] = [
    {
      task_name: "GoogleUpdateTaskMachineUA",
      task_path: "\\Google\\Update\\",
      state: "Ready",
      last_run_time: "2026-09-30T10:00:00Z",
      last_result: 0,
      next_run_time: "2026-10-04T10:00:00Z",
      author: "Google LLC",
      description: "Keeps your Google software up to date",
      command: "C:\\Program Files\\Google\\Update\\GoogleUpdate.exe /ua /installsource scheduler",
      trigger_type: "Daily",
    },
    {
      task_name: "OneDrive Standalone Update Task",
      task_path: "\\Microsoft\\OneDrive\\",
      state: "Disabled",
      last_run_time: "2026-09-28T08:00:00Z",
      last_result: 0,
      next_run_time: "",
      author: "Microsoft Corporation",
      description: "Keeps OneDrive updated",
      command: "C:\\Program Files\\Microsoft OneDrive\\OneDriveStandaloneUpdater.exe",
      trigger_type: "Daily",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.maintenance.getAllScheduledTasks).mockResolvedValue(sampleTasks);
    vi.mocked(api.maintenance.toggleScheduledTaskState).mockResolvedValue(undefined);
    vi.mocked(api.maintenance.runScheduledTask).mockResolvedValue(undefined);
  });

  it("loads and displays scheduled tasks list", async () => {
    render(<TaskScheduler />);

    await waitFor(() => {
      expect(api.maintenance.getAllScheduledTasks).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText("GoogleUpdateTaskMachineUA")).toBeInTheDocument();
    expect(screen.getByText("OneDrive Standalone Update Task")).toBeInTheDocument();
  });

  it("filters scheduled tasks via search input", async () => {
    render(<TaskScheduler />);

    expect(await screen.findByText("GoogleUpdateTaskMachineUA")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Search tasks/i);
    fireEvent.change(searchInput, { target: { value: "OneDrive" } });

    expect(screen.queryByText("GoogleUpdateTaskMachineUA")).not.toBeInTheDocument();
    expect(screen.getByText("OneDrive Standalone Update Task")).toBeInTheDocument();
  });
});
