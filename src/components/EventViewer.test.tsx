import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import EventViewer from "./EventViewer";
import { api } from "../api";
import type { CrashLogResult } from "../types";

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn().mockResolvedValue(undefined),
}));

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

vi.mock("../contexts/AppContexts", () => ({
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
  usePageVisible: () => true,
  useNavigate: () => vi.fn(),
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
    localStorage.clear();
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

  it("does not fire getCrashLogs per keystroke when typing in Filter by source... until Enter or Search", async () => {
    render(<EventViewer />);

    await screen.findByText("The Print Spooler service terminated unexpectedly.");
    expect(api.events.getCrashLogs).toHaveBeenCalledTimes(1);

    const sourceInput = screen.getByPlaceholderText("Filter by source...");
    fireEvent.change(sourceInput, { target: { value: "D" } });
    fireEvent.change(sourceInput, { target: { value: "Di" } });
    fireEvent.change(sourceInput, { target: { value: "Dis" } });
    fireEvent.change(sourceInput, { target: { value: "Disk" } });

    // No extra IPC calls while typing
    expect(api.events.getCrashLogs).toHaveBeenCalledTimes(1);

    // Pressing Enter triggers query with current sourceFilter
    fireEvent.keyDown(sourceInput, { key: "Enter" });
    await waitFor(() => {
      expect(api.events.getCrashLogs).toHaveBeenCalledTimes(2);
    });
    expect(api.events.getCrashLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceFilter: "Disk" })
    );

    // Typing again still does not fire until Search button is clicked
    fireEvent.change(sourceInput, { target: { value: "Service Control Manager" } });
    expect(api.events.getCrashLogs).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: /^Search$/i }));
    await waitFor(() => {
      expect(api.events.getCrashLogs).toHaveBeenCalledTimes(3);
    });
    expect(api.events.getCrashLogs).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceFilter: "Service Control Manager" })
    );
  });

  it("opens confirmation dialog when clicking Clear This Log in Log Properties before calling clearEventLog", async () => {
    vi.mocked(api.events.getLogProperties).mockResolvedValue({
      log_name: "System",
      record_count: 1234,
      max_size_mb: 20,
      current_size_mb: 12.5,
      log_mode: "Circular",
      is_enabled: true,
      log_file_path: "C:\\Windows\\System32\\winevt\\Logs\\System.evtx",
    });
    vi.mocked(api.events.clearEventLog).mockResolvedValue("Cleared");

    render(<EventViewer />);
    await screen.findByText("The Print Spooler service terminated unexpectedly.");

    // Open Log Properties modal
    fireEvent.click(screen.getByTitle("Log Properties & Management"));

    const clearTriggerBtn = await screen.findByRole("button", { name: /Clear This Log/i });
    fireEvent.click(clearTriggerBtn);

    // Destructive clear must NOT run immediately; confirmation dialog must appear
    expect(api.events.clearEventLog).not.toHaveBeenCalled();
    expect(screen.getByText('Clear "System" Event Log?')).toBeInTheDocument();

    // Cancelling dismisses confirmation without clearing
    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
    expect(screen.queryByText('Clear "System" Event Log?')).not.toBeInTheDocument();
    expect(api.events.clearEventLog).not.toHaveBeenCalled();

    // Re-opening confirmation and clicking "Clear Log" executes clearEventLog
    fireEvent.click(screen.getByRole("button", { name: /Clear This Log/i }));
    fireEvent.click(screen.getByRole("button", { name: /^Clear Log$/i }));

    await waitFor(() => {
      expect(api.events.clearEventLog).toHaveBeenCalledWith("System");
    });
  });
});
