import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import RegistryBrowser from "./RegistryBrowser";
import { api } from "../api";
import type { RegistryKey, RegistryValue } from "../types";

vi.mock("../api", () => ({
  api: {
    config: {
      getRegistryChildren: vi.fn(),
      getRegistryValues: vi.fn(),
      setRegistryValue: vi.fn(),
      deleteRegistryValue: vi.fn(),
      searchRegistry: vi.fn(),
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

describe("RegistryBrowser component", () => {
  const sampleChildren: RegistryKey[] = [
    {
      name: "Microsoft",
      path: "HKLM:\\SOFTWARE\\Microsoft",
      child_count: 5,
    },
  ];

  const sampleValues: RegistryValue[] = [
    {
      name: "ProgramFilesDir",
      data: "C:\\Program Files",
      reg_type: "REG_SZ",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.config.getRegistryChildren).mockResolvedValue(sampleChildren);
    vi.mocked(api.config.getRegistryValues).mockResolvedValue(sampleValues);
  });

  it("renders registry tree roots and allows selecting a hive", async () => {
    render(<RegistryBrowser />);

    expect(await screen.findByText("HKLM")).toBeInTheDocument();
    expect(screen.getByText("HKCU")).toBeInTheDocument();
  });

  it("loads and displays registry values upon key selection", async () => {
    render(<RegistryBrowser />);

    const hklm = await screen.findByText("HKLM");
    fireEvent.click(hklm);

    expect(await screen.findByText("ProgramFilesDir")).toBeInTheDocument();
    expect(screen.getByText("C:\\Program Files")).toBeInTheDocument();
  });
});
