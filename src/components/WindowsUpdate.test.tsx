import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import WindowsUpdate from "./WindowsUpdate";
import { api } from "../api";
import type { WindowsUpdateInfo, PendingUpdate } from "../types";

vi.mock("../api", () => ({
  api: {
    updates: {
      getUpdateHistory: vi.fn(),
      checkPendingUpdates: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn(),
}));

describe("WindowsUpdate component", () => {
  const sampleHistory: WindowsUpdateInfo[] = [
    {
      title: "2026-09 Cumulative Update for Windows 11 (KB5043076)",
      description: "Security and quality fixes",
      date: "2026-09-12T10:00:00Z",
      status: "Succeeded",
      kb_article: "KB5043076",
      update_type: "Software",
      support_url: "https://support.microsoft.com/kb/5043076",
    },
    {
      title: "Windows Intelligence Update",
      description: "Defender definition update",
      date: "2026-09-15T08:00:00Z",
      status: "Failed",
      kb_article: "KB2267602",
      update_type: "Definition",
      support_url: "",
    },
  ];

  const samplePending: PendingUpdate[] = [
    {
      title: "2026-10 Security Update (KB5044284)",
      description: "Critical security patch",
      is_downloaded: true,
      is_mandatory: true,
      kb_article: "KB5044284",
      size_mb: 250,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.updates.getUpdateHistory).mockResolvedValue(sampleHistory);
    vi.mocked(api.updates.checkPendingUpdates).mockResolvedValue(samplePending);
  });

  it("loads and displays update history on mount", async () => {
    render(<WindowsUpdate />);

    expect(await screen.findByText(/Cumulative Update for Windows 11/i)).toBeInTheDocument();
    expect(screen.getByText("Windows Intelligence Update")).toBeInTheDocument();
    expect(screen.getByText("Succeeded")).toBeInTheDocument();
    expect(screen.getByText("Failed")).toBeInTheDocument();
  });

  it("switches to pending updates tab and checks for pending updates", async () => {
    render(<WindowsUpdate />);

    await screen.findByText(/Cumulative Update for Windows 11/i);

    const pendingTab = screen.getByRole("button", { name: /Available Updates/i });
    fireEvent.click(pendingTab);

    await waitFor(() => {
      expect(api.updates.checkPendingUpdates).toHaveBeenCalled();
    });

    expect(await screen.findByText(/2026-10 Security Update/i)).toBeInTheDocument();
  });
});
