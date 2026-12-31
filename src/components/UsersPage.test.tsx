import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import UsersPage from "./UsersPage";
import { api } from "../api";
import type { UserSession, LocalUserAccount } from "../types";

vi.mock("../api", () => ({
  api: {
    system: {
      getLoggedInUsers: vi.fn(),
      getAllLocalUsers: vi.fn(),
      signOutUser: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("UsersPage component", () => {
  const sampleSessions: UserSession[] = [
    {
      session_id: 1,
      username: "Administrator",
      status: "Active",
      logon_time: "2026-10-03 08:30:00",
      memory_mb: 2048,
      cpu_total: 12.5,
      process_count: 85,
      is_admin: true,
      account_type: "Local",
    },
  ];

  const sampleAccounts: LocalUserAccount[] = [
    {
      name: "Administrator",
      full_name: "Built-in Administrator",
      description: "Built-in account for administering the computer/domain",
      enabled: true,
      password_expires: false,
      is_admin: true,
      last_logon: "2026-10-03 08:30:00",
      password_last_set: "2026-01-01 00:00:00",
      account_source: "Local",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.system.getLoggedInUsers).mockResolvedValue(sampleSessions);
    vi.mocked(api.system.getAllLocalUsers).mockResolvedValue(sampleAccounts);
  });

  it("loads and displays active user sessions", async () => {
    render(<UsersPage />);

    await waitFor(() => {
      expect(api.system.getLoggedInUsers).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText("Administrator")).toBeInTheDocument();
    const activeElements = await screen.findAllByText("Active");
    expect(activeElements.length).toBeGreaterThan(0);
  });

  it("switches to all accounts tab and renders local user accounts", async () => {
    render(<UsersPage />);

    const accountsTab = screen.getByRole("button", { name: /All Accounts/i });
    fireEvent.click(accountsTab);

    await waitFor(() => {
      expect(api.system.getAllLocalUsers).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText("Built-in Administrator")).toBeInTheDocument();
  });

  it("opens the sign out confirmation modal with dialog ARIA semantics and closes on Escape", async () => {
    render(<UsersPage />);

    const signOutTrigger = await screen.findByTitle("Sign out Administrator");
    fireEvent.click(signOutTrigger);

    const dialog = screen.getByRole("dialog", { name: /Sign Out User/i });
    expect(dialog).toHaveAttribute("aria-modal", "true");

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByRole("dialog", { name: /Sign Out User/i })).not.toBeInTheDocument();
  });
});
