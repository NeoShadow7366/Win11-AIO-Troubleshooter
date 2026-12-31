import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import InstalledPrograms from "./InstalledPrograms";
import { api } from "../api";
import type { InstalledProgram } from "../types";

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../api", () => ({
  api: {
    maintenance: {
      getInstalledPrograms: vi.fn(),
      uninstallProgram: vi.fn(),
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
  usePageVisible: () => true,
}));

describe("InstalledPrograms component", () => {
  const samplePrograms: InstalledProgram[] = [
    {
      name: "Visual Studio Code",
      version: "1.93.1",
      publisher: "Microsoft Corporation",
      install_date: "20260901",
      estimated_size_kb: 450000,
      uninstall_string: "C:\\Users\\User\\AppData\\Local\\Programs\\Microsoft VS Code\\unins000.exe",
      install_location: "C:\\Users\\User\\AppData\\Local\\Programs\\Microsoft VS Code",
      is_system_component: false,
    },
    {
      name: "Git version 2.46.0",
      version: "2.46.0",
      publisher: "The Git Development Community",
      install_date: "20260815",
      estimated_size_kb: 280000,
      uninstall_string: "C:\\Program Files\\Git\\unins000.exe",
      install_location: "C:\\Program Files\\Git",
      is_system_component: false,
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.maintenance.getInstalledPrograms).mockResolvedValue(samplePrograms);
    vi.mocked(api.maintenance.uninstallProgram).mockResolvedValue(undefined);
    vi.mocked(api.system.openPathInExplorer).mockResolvedValue(undefined);
  });

  it("loads and displays installed programs list", async () => {
    render(<InstalledPrograms />);

    await waitFor(() => {
      expect(api.maintenance.getInstalledPrograms).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText("Visual Studio Code")).toBeInTheDocument();
    expect(screen.getByText("Git version 2.46.0")).toBeInTheDocument();
  });

  it("filters installed programs via search input", async () => {
    render(<InstalledPrograms />);

    expect(await screen.findByText("Visual Studio Code")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Search programs/i);
    fireEvent.change(searchInput, { target: { value: "Git" } });

    expect(screen.queryByText("Visual Studio Code")).not.toBeInTheDocument();
    expect(screen.getByText("Git version 2.46.0")).toBeInTheDocument();
  });
});
