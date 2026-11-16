import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import StartupManager from "./StartupManager";
import { api } from "../api";

vi.mock("../api", () => ({
  api: {
    startup: {
      getStartupItems: vi.fn(),
      toggleStartupItem: vi.fn(),
      getBootPerformance: vi.fn(),
    },
    system: {
      getLastBiosTime: vi.fn(),
      openPathInExplorer: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  useAdmin: () => ({ isAdmin: true, promptAdmin: vi.fn() }),
}));

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn(),
}));

describe("StartupManager component", () => {
  const sampleItems = [
    {
      name: "Discord",
      command: "C:\\Users\\User\\AppData\\Local\\Discord\\app-1.0.9000\\Discord.exe",
      location: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
      source: "Registry",
      enabled: true,
      publisher: "Discord Inc.",
    },
    {
      name: "Spotify",
      command: "C:\\Users\\User\\AppData\\Roaming\\Spotify\\Spotify.exe",
      location: "StartupFolder",
      source: "StartupFolder",
      enabled: false,
      publisher: "Spotify AB",
    },
    {
      name: "OneDrive",
      command: "C:\\Program Files\\Microsoft OneDrive\\OneDrive.exe",
      location: "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
      source: "Registry",
      enabled: true,
      publisher: "Microsoft Corporation",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.startup.getStartupItems).mockResolvedValue(sampleItems);
    vi.mocked(api.system.getLastBiosTime).mockResolvedValue(4.8);
  });

  it("renders startup items and BIOS time cleanly", async () => {
    render(<StartupManager />);

    expect(await screen.findByText("Discord")).toBeInTheDocument();
    expect(screen.getByText("Spotify")).toBeInTheDocument();
    expect(screen.getByText("OneDrive")).toBeInTheDocument();
    expect(await screen.findByText("4.8s")).toBeInTheDocument();
  });

  it("filters startup items by search query", async () => {
    render(<StartupManager />);

    expect(await screen.findByText("Discord")).toBeInTheDocument();
    const searchInput = screen.getByPlaceholderText(/Search startup items/i);

    fireEvent.change(searchInput, { target: { value: "spotify" } });

    await waitFor(() => {
      expect(screen.getByText("Spotify")).toBeInTheDocument();
      expect(screen.queryByText("Discord")).not.toBeInTheDocument();
    });
  });

  it("toggles startup item state on switch click", async () => {
    render(<StartupManager />);

    expect(await screen.findByText("Discord")).toBeInTheDocument();

    const switches = screen.getAllByRole("switch");
    expect(switches.length).toBeGreaterThan(0);

    // Toggle Discord (first item, currently enabled)
    fireEvent.click(switches[0]);

    expect(api.startup.toggleStartupItem).toHaveBeenCalledWith({
      name: "Discord",
      source: "Registry",
      location: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
      enabled: false,
    });
  });

  it("renders Last Boot Telemetry banner, measured boot_impact_ms badge, and Unsigned warning badge", async () => {
    vi.mocked(api.startup.getBootPerformance).mockResolvedValue({
      last_boot_duration_ms: 18400,
      main_path_boot_ms: 9200,
      boot_post_boot_ms: 9200,
      last_boot_timestamp: "2026-11-15T08:00:00Z",
      degradation_apps: [{ name: "CustomUpdater.exe", path: "C:\\Tools\\CustomUpdater.exe", degradation_ms: 1350 }],
    });

    vi.mocked(api.startup.getStartupItems).mockResolvedValue([
      {
        name: "CustomUpdater",
        command: "C:\\Tools\\CustomUpdater.exe --silent",
        location: "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        source: "Registry",
        enabled: true,
        publisher: null,
        boot_impact_ms: 1350,
        signature_status: "Unsigned",
        binary_path: "C:\\Tools\\CustomUpdater.exe",
      },
      {
        name: "SignedHelper",
        command: "C:\\Program Files\\Helper\\helper.exe",
        location: "HKLM\\Software\\Microsoft\\Windows\\CurrentVersion\\Run",
        source: "Registry",
        enabled: true,
        publisher: "Trusted Corp",
        boot_impact_ms: 420,
        signature_status: "Valid",
        binary_path: "C:\\Program Files\\Helper\\helper.exe",
      },
    ]);

    render(<StartupManager />);

    expect(await screen.findByText("Last Boot Telemetry")).toBeInTheDocument();
    expect(screen.getByText("18.4s")).toBeInTheDocument();
    expect(screen.getAllByText("9200 ms").length).toBeGreaterThanOrEqual(2);

    // Measured boot_impact_ms badges
    expect(screen.getByText("+1350 ms")).toBeInTheDocument();
    expect(screen.getByText("+420 ms")).toBeInTheDocument();

    // Unsigned warning badge rendered only for unsigned item
    const unsignedBadges = screen.getAllByText("Unsigned");
    expect(unsignedBadges).toHaveLength(1);
    expect(unsignedBadges[0]).toHaveClass("text-warning");
  });
});
