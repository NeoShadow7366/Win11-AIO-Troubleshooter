import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import HostsFileEditor from "./HostsFileEditor";
import { api } from "../api";
import type { HostsFileData } from "../types";

vi.mock("../api", () => ({
  api: {
    config: {
      getHostsEntries: vi.fn(),
      saveHostsFile: vi.fn(),
      importHostsBlocklist: vi.fn(),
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

describe("HostsFileEditor component", () => {
  const sampleData: HostsFileData = {
    raw_header: "# Sample header",
    entries: [
      {
        ip: "127.0.0.1",
        hostname: "localhost",
        comment: "local loopback",
        enabled: true,
        line_number: 1,
      },
      {
        ip: "0.0.0.0",
        hostname: "telemetry.ads.example.com",
        comment: "ad blocker entry",
        enabled: true,
        line_number: 2,
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.config.getHostsEntries).mockResolvedValue(sampleData);
    vi.mocked(api.config.saveHostsFile).mockResolvedValue("Hosts file saved successfully");
  });

  it("renders hosts file entries properly", async () => {
    render(<HostsFileEditor />);

    expect(await screen.findByText("localhost")).toBeInTheDocument();
    expect(screen.getByText("telemetry.ads.example.com")).toBeInTheDocument();
  });

  it("allows saving changes via api.config.saveHostsFile", async () => {
    render(<HostsFileEditor />);

    expect(await screen.findByText("localhost")).toBeInTheDocument();

    // Toggle the first entry switch so hasChanges becomes true
    const switches = screen.getAllByRole("switch");
    fireEvent.click(switches[0]);

    const saveBtn = screen.getByRole("button", { name: /save/i });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(api.config.saveHostsFile).toHaveBeenCalled();
    });
  });
});
