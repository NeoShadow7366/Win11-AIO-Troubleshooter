import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ProcessManager from "./ProcessManager";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    processes: {
      getProcesses: vi.fn(),
      getProcessDetails: vi.fn(),
      getProcessIcon: vi.fn(),
      killProcess: vi.fn(),
      killProcessTree: vi.fn(),
      setProcessPriority: vi.fn(),
      suspendProcess: vi.fn(),
      resumeProcess: vi.fn(),
      getProcessAffinity: vi.fn(),
      setProcessAffinity: vi.fn(),
      setEfficiencyMode: vi.fn(),
      getProcessDlls: vi.fn(),
      getFileHash: vi.fn(),
      getProcessConnections: vi.fn(),
    },
    system: {
      getFavorites: vi.fn(),
      addFavorite: vi.fn(),
      removeFavorite: vi.fn(),
      openPathInExplorer: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn(),
}));

describe("ProcessManager component", () => {
  const sampleProcesses = [
    {
      pid: 1024,
      name: "chrome.exe",
      cpu_usage: 12.5,
      memory_mb: 512.0,
      status: "Running",
      disk_io: 1048576,
      path: "C:\\Program Files\\Google\\Chrome\\chrome.exe",
      disk_read_bytes: 1024,
      disk_write_bytes: 2048,
      parent_pid: 100,
      net_bytes_sent: 5000,
      net_bytes_recv: 10000,
    },
    {
      pid: 2048,
      name: "code.exe",
      cpu_usage: 4.2,
      memory_mb: 850.5,
      status: "Running",
      disk_io: 204800,
      path: "C:\\Program Files\\VSCode\\code.exe",
      disk_read_bytes: 2048,
      disk_write_bytes: 4096,
      parent_pid: 100,
      net_bytes_sent: 1000,
      net_bytes_recv: 2000,
    },
    {
      pid: 4096,
      name: "notepad.exe",
      cpu_usage: 0.1,
      memory_mb: 25.0,
      status: "Running",
      disk_io: 0,
      path: "C:\\Windows\\notepad.exe",
      disk_read_bytes: 0,
      disk_write_bytes: 0,
      parent_pid: 100,
      net_bytes_sent: 0,
      net_bytes_recv: 0,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.processes.getProcesses).mockResolvedValue(sampleProcesses);
    vi.mocked(api.system.getFavorites).mockResolvedValue([]);
    vi.mocked(api.processes.getProcessIcon).mockResolvedValue(null);
  });

  it("renders process list with metrics cleanly", async () => {
    render(<ProcessManager />);

    expect(await screen.findByText("chrome.exe")).toBeInTheDocument();
    expect(screen.getByText("code.exe")).toBeInTheDocument();
    expect(screen.getByText("notepad.exe")).toBeInTheDocument();
    expect(screen.getByText("1024")).toBeInTheDocument();
    expect(screen.getByText("2048")).toBeInTheDocument();
    expect(screen.getByText("4096")).toBeInTheDocument();
  });

  it("filters processes by name using search bar", async () => {
    render(<ProcessManager />);

    expect(await screen.findByText("chrome.exe")).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText(/Search processes/i);

    fireEvent.change(searchInput, { target: { value: "notepad" } });

    await waitFor(() => {
      expect(screen.getByText("notepad.exe")).toBeInTheDocument();
      expect(screen.queryByText("chrome.exe")).not.toBeInTheDocument();
      expect(screen.queryByText("code.exe")).not.toBeInTheDocument();
    });
  });

  it("allows killing a process and triggers confirmation dialog", async () => {
    render(<ProcessManager />);

    expect(await screen.findByText("notepad.exe")).toBeInTheDocument();

    // Find kill button for notepad
    const killBtn = screen.getByTitle("Kill notepad.exe");
    expect(killBtn).toBeInTheDocument();

    fireEvent.click(killBtn);

    // Confirmation dialog should appear
    expect(await screen.findByText(/Are you sure you want to terminate/i)).toBeInTheDocument();

    const confirmBtn = screen.getByRole("button", { name: /Kill Process/i });
    fireEvent.click(confirmBtn);

    expect(api.processes.killProcess).toHaveBeenCalledWith(4096);
  });
});
