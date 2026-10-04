import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import EnvironmentVars from "./EnvironmentVars";
import { api } from "../api";
import type { EnvVarsData } from "../types";

vi.mock("../api", () => ({
  api: {
    config: {
      getEnvVars: vi.fn(),
      setEnvVar: vi.fn(),
      deleteEnvVar: vi.fn(),
      exportEnvVars: vi.fn(),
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

describe("EnvironmentVars component", () => {
  const sampleEnvData: EnvVarsData = {
    user_vars: [
      {
        name: "GOPATH",
        value: "C:\\Users\\User\\go",
        expanded_value: "C:\\Users\\User\\go",
        var_type: "REG_SZ",
        scope: "User",
      },
    ],
    system_vars: [
      {
        name: "JAVA_HOME",
        value: "C:\\Program Files\\Java\\jdk-21",
        expanded_value: "C:\\Program Files\\Java\\jdk-21",
        var_type: "REG_SZ",
        scope: "System",
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.config.getEnvVars).mockResolvedValue(sampleEnvData);
    vi.mocked(api.config.setEnvVar).mockResolvedValue("Variable saved");
    vi.mocked(api.config.deleteEnvVar).mockResolvedValue("Variable deleted");
  });

  it("renders user and system environment variables", async () => {
    render(<EnvironmentVars />);

    expect(await screen.findByText("GOPATH")).toBeInTheDocument();
    expect(screen.getByText("JAVA_HOME")).toBeInTheDocument();
  });

  it("filters environment variables when searching", async () => {
    render(<EnvironmentVars />);

    expect(await screen.findByText("GOPATH")).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText("Search variables...");
    fireEvent.change(searchInput, { target: { value: "JAVA" } });

    expect(screen.getByText("JAVA_HOME")).toBeInTheDocument();
    expect(screen.queryByText("GOPATH")).not.toBeInTheDocument();
  });
});
