import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import FirewallViewer from "./FirewallViewer";
import { api } from "../api";
import type { FirewallRule } from "../types";

vi.mock("../api", () => ({
  api: {
    maintenance: {
      getFirewallRules: vi.fn(),
      toggleFirewallRule: vi.fn(),
      removeFirewallRule: vi.fn(),
      createFirewallRule: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("FirewallViewer component", () => {
  const sampleRules: FirewallRule[] = [
    {
      name: "{rule-1}",
      display_name: "Core Networking (DNS-Out)",
      direction: "Outbound",
      action: "Allow",
      enabled: true,
      profile: "Any",
      protocol: "UDP",
      local_port: "",
      remote_port: "53",
      remote_address: "",
      program: "%SystemRoot%\\System32\\svchost.exe",
    },
    {
      name: "{rule-2}",
      display_name: "Blocked Suspicious App",
      direction: "Inbound",
      action: "Block",
      enabled: false,
      profile: "Domain,Private",
      protocol: "TCP",
      local_port: "8080",
      remote_port: "",
      remote_address: "",
      program: "C:\\Temp\\unknown.exe",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.maintenance.getFirewallRules).mockResolvedValue(sampleRules);
    vi.mocked(api.maintenance.toggleFirewallRule).mockResolvedValue("OK");
    vi.mocked(api.maintenance.removeFirewallRule).mockResolvedValue("OK");
    vi.mocked(api.maintenance.createFirewallRule).mockResolvedValue("OK");
  });

  it("renders firewall rules list correctly", async () => {
    render(<FirewallViewer />);

    expect(await screen.findByText("Core Networking (DNS-Out)")).toBeInTheDocument();
  });

  it("handles toggling rule state", async () => {
    render(<FirewallViewer />);

    expect(await screen.findByText("Core Networking (DNS-Out)")).toBeInTheDocument();

    const toggleBtn = screen.getByTitle("Disable rule");
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(api.maintenance.toggleFirewallRule).toHaveBeenCalledWith("{rule-1}", false);
    });
  });

  it("does not select row when Enter/Space is pressed on inline action buttons", async () => {
    render(<FirewallViewer />);

    expect(await screen.findByText("Core Networking (DNS-Out)")).toBeInTheDocument();

    const toggleBtn = screen.getByTitle("Disable rule");
    const prevented = !fireEvent.keyDown(toggleBtn, { key: "Enter" });

    expect(prevented).toBe(false);
    expect(screen.queryByRole("button", { name: "Close rule details" })).not.toBeInTheDocument();
  });
});
