import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import EventViewer from "./EventViewer";
import { api } from "../api";
import type { CrashLogResult } from "../types";

vi.mock("../api", () => ({
  api: {
    events: {
      getCrashLogs: vi.fn(),
      exportAllCrashLogs: vi.fn(),
      getEventDetail: vi.fn(),
      openEvtxDialog: vi.fn(),
      getEvtxFileLogs: vi.fn(),
      listLogChannels: vi.fn(),
      queryXpath: vi.fn(),
      getLogProperties: vi.fn(),
      clearEventLog: vi.fn(),
      queryRemoteEvents: vi.fn(),
      attachTaskToEvent: vi.fn(),
    },
    system: {
      openPathInExplorer: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
  usePageVisible: () => true,
}));

describe("EventViewer component", () => {
  const sampleLogs: CrashLogResult = {
    entries: [
      {
        time_created: "2026-10-03 10:15:30",
        level: "Error",
        source: "Service Control Manager",
        event_id: 7034,
        message: "The Print Spooler service terminated unexpectedly.",
        task_category: "None",
        keywords: "Classic",
        user: "SYSTEM",
        computer: "TEST-PC",
        opcode: "Info",
      },
      {
        time_created: "2026-10-03 10:12:00",
        level: "Warning",
        source: "Disk",
        event_id: 51,
        message: "An error was detected on device \\Device\\Harddisk0\\DR0 during a paging operation.",
        task_category: "None",
        keywords: "Classic",
        user: null,
        computer: "TEST-PC",
        opcode: "Info",
      },
    ],
    total_count: 2,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.events.getCrashLogs).mockResolvedValue(sampleLogs);
    vi.mocked(api.events.getEventDetail).mockResolvedValue({
      full_message: "The Print Spooler service terminated unexpectedly. 1 time(s).",
      xml_content: "<Event>Detailed XML</Event>",
    });
  });

  it("loads and displays event log entries on mount", async () => {
    render(<EventViewer />);

    expect(await screen.findByText("The Print Spooler service terminated unexpectedly.")).toBeInTheDocument();
    expect(screen.getByText("Service Control Manager")).toBeInTheDocument();
    expect(screen.getByText("7034")).toBeInTheDocument();
    expect(screen.getByText("Disk")).toBeInTheDocument();
    expect(api.events.getCrashLogs).toHaveBeenCalled();
  });

  it("expands an event row to reveal full details", async () => {
    render(<EventViewer />);

    const rowMessage = await screen.findByText("The Print Spooler service terminated unexpectedly.");
    fireEvent.click(rowMessage);

    await waitFor(() => {
      expect(api.events.getEventDetail).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: 7034,
          timeCreated: "2026-10-03 10:15:30",
        })
      );
    });

    expect(await screen.findByText(/The Print Spooler service terminated unexpectedly\. 1 time\(s\)\./i)).toBeInTheDocument();
  });

  it("queries XPath when XPath editor is submitted", async () => {
    vi.mocked(api.events.queryXpath).mockResolvedValue({
      entries: [
        {
          time_created: "2026-10-03 11:00:00",
          level: "Critical",
          source: "Kernel-Power",
          event_id: 41,
          message: "The system has rebooted without cleanly shutting down first.",
        },
      ],
      total_count: 1,
    });

    render(<EventViewer />);

    await screen.findByText("The Print Spooler service terminated unexpectedly.");

    // Open XPath modal
    const xpathBtn = screen.getByTitle("XPath Query Editor");
    fireEvent.click(xpathBtn);

    expect(screen.getByText("XPath Query Editor")).toBeInTheDocument();

    const runBtn = screen.getByRole("button", { name: /Execute Query/i });
    fireEvent.click(runBtn);

    await waitFor(() => {
      expect(api.events.queryXpath).toHaveBeenCalled();
    });

    expect(await screen.findByText("The system has rebooted without cleanly shutting down first.")).toBeInTheDocument();
  });
});
