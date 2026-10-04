import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import EventViewerModals, { EventViewerModalsProps } from "./EventViewerModals";

describe("EventViewerModals component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  const defaultProps: EventViewerModalsProps = {
    showBrowseLogs: false,
    setShowBrowseLogs: vi.fn(),
    logChannels: [
      { name: "Application", record_count: 1500, max_size: 20, log_type: "Administrative" },
      { name: "System", record_count: 3200, max_size: 20, log_type: "Administrative" },
    ],
    loadingChannels: false,
    channelSearch: "",
    setChannelSearch: vi.fn(),
    selectChannel: vi.fn(),

    showXPathEditor: false,
    setShowXPathEditor: vi.fn(),
    xpathQuery: "*[System[(Level=1 or Level=2)]]",
    setXpathQuery: vi.fn(),
    xpathLogName: "System",
    setXpathLogName: vi.fn(),
    xpathMaxEvents: 50,
    setXpathMaxEvents: vi.fn(),
    executeXPath: vi.fn(),

    showLogProps: false,
    setShowLogProps: vi.fn(),
    logPropsName: "System",
    setLogPropsName: vi.fn(),
    logProps: {
      log_name: "System",
      record_count: 3200,
      max_size_mb: 20,
      current_size_mb: 18.5,
      log_mode: "Circular",
      is_enabled: true,
      log_file_path: "C:\\Windows\\System32\\Winevt\\Logs\\System.evtx",
    },
    loadingProps: false,
    fetchLogProperties: vi.fn(),
    handleClearLog: vi.fn(),

    showPSModal: false,
    setShowPSModal: vi.fn(),
    psCommand: "Get-WinEvent -LogName System -MaxEvents 50",
    showToast: vi.fn(),

    showSavedViews: false,
    setShowSavedViews: vi.fn(),
    savedViews: [
      { name: "Critical Errors", filters: { level: "Critical" } },
    ],
    loadView: vi.fn(),
    deleteView: vi.fn(),

    showBookmarks: false,
    setShowBookmarks: vi.fn(),
    bookmarks: [],
    setBookmarks: vi.fn(),

    showSuppression: false,
    setShowSuppression: vi.fn(),
    suppressionRules: [{ source: "Service Control Manager", eventId: 7036 }],
    removeSuppression: vi.fn(),

    showDashboard: false,
    setShowDashboard: vi.fn(),
    dashboardData: null,

    showDiff: false,
    setShowDiff: vi.fn(),
    result: null,
    diffA: 0,
    setDiffA: vi.fn(),
    diffB: 1,
    setDiffB: vi.fn(),

    showRemote: false,
    setShowRemote: vi.fn(),
    remoteComputer: "SERVER01",
    setRemoteComputer: vi.fn(),
    remoteLog: "System",
    setRemoteLog: vi.fn(),
    remoteLevel: "Error",
    setRemoteLevel: vi.fn(),
    loadingRemote: false,
    queryRemote: vi.fn(),

    showAttachTask: false,
    setShowAttachTask: vi.fn(),
    taskName: "OnCrashEvent",
    setTaskName: vi.fn(),
    taskSource: "Application Error",
    setTaskSource: vi.fn(),
    taskEventId: 1000,
    setTaskEventId: vi.fn(),
    taskLogName: "Application",
    setTaskLogName: vi.fn(),
    taskActionType: "powershell",
    setTaskActionType: vi.fn(),
    taskActionValue: "Send-MailMessage ...",
    setTaskActionValue: vi.fn(),
    handleAttachTask: vi.fn(),

    showCorrelation: false,
    setShowCorrelation: vi.fn(),
    correlatedGroups: [],
  };

  it("renders nothing when all modals are closed", () => {
    const { container } = render(<EventViewerModals {...defaultProps} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders Browse All Logs modal and allows selecting channel", () => {
    const selectChannel = vi.fn();
    render(
      <EventViewerModals
        {...defaultProps}
        showBrowseLogs={true}
        selectChannel={selectChannel}
      />
    );

    expect(screen.getByText("Browse All Log Channels")).toBeInTheDocument();
    expect(screen.getByText("Application")).toBeInTheDocument();
    expect(screen.getByText("System")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Application"));
    expect(selectChannel).toHaveBeenCalledWith("Application");
  });

  it("renders XPath Editor modal and triggers executeXPath", () => {
    const executeXPath = vi.fn();
    render(
      <EventViewerModals
        {...defaultProps}
        showXPathEditor={true}
        executeXPath={executeXPath}
      />
    );

    expect(screen.getByText("XPath Query Editor")).toBeInTheDocument();
    const runBtn = screen.getByRole("button", { name: /Execute Query/i });
    fireEvent.click(runBtn);

    expect(executeXPath).toHaveBeenCalled();
  });

  it("renders Log Properties modal with details", () => {
    render(
      <EventViewerModals
        {...defaultProps}
        showLogProps={true}
      />
    );

    expect(screen.getByText("Log Properties")).toBeInTheDocument();
    expect(screen.getByText("3,200")).toBeInTheDocument();
    expect(screen.getByText("Circular")).toBeInTheDocument();
  });

  it("renders PowerShell command modal and handles copy", () => {
    const showToast = vi.fn();
    render(
      <EventViewerModals
        {...defaultProps}
        showPSModal={true}
        showToast={showToast}
      />
    );

    expect(screen.getByText("PowerShell Command")).toBeInTheDocument();
    expect(screen.getByText(/Get-WinEvent -LogName System/i)).toBeInTheDocument();

    const copyBtn = screen.getByRole("button", { name: /Copy Command/i });
    fireEvent.click(copyBtn);
    expect(showToast).toHaveBeenCalledWith("Copied to clipboard", "success");
  });

  it("renders Remote Computer modal and handles query", () => {
    const queryRemote = vi.fn();
    render(
      <EventViewerModals
        {...defaultProps}
        showRemote={true}
        queryRemote={queryRemote}
      />
    );

    expect(screen.getByText(/Connect to Remote Computer/i)).toBeInTheDocument();
    const connectBtn = screen.getByRole("button", { name: /Connect & Load Events/i });
    fireEvent.click(connectBtn);
    expect(queryRemote).toHaveBeenCalled();
  });
});
