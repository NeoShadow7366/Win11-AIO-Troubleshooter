import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ExportButton, { redactHtmlReportPii } from "./ExportButton";
import { api } from "../api";

const mockShowToast = vi.fn();

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: mockShowToast }),
}));

vi.mock("../api", () => ({
  api: {
    system: {
      generateSystemReport: vi.fn(),
    },
  },
}));

describe("ExportButton component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // Mock URL.createObjectURL and URL.revokeObjectURL
    globalThis.URL.createObjectURL = vi.fn().mockReturnValue("blob:mock-url");
    globalThis.URL.revokeObjectURL = vi.fn();
  });

  it("renders export button in idle state", () => {
    render(<ExportButton />);
    const btn = screen.getByRole("button", { name: /Export Report/i });
    expect(btn).toBeInTheDocument();
    expect(btn).toBeEnabled();
  });

  it("generates and triggers report download on click", async () => {
    vi.mocked(api.system.generateSystemReport).mockResolvedValue("<html><body>Report</body></html>");

    render(<ExportButton />);
    const btn = screen.getByRole("button", { name: /Export Report/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(api.system.generateSystemReport).toHaveBeenCalled();
      expect(globalThis.URL.createObjectURL).toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith("System report exported successfully", "success");
    });
  });

  it("redacts hostname, Windows user paths, and non-loopback IPv4 addresses when PII mode is enabled", async () => {
    const sampleHtml = [
      "<title>System Report — DESKTOP-SECRET99</title>",
      '<p class="subtitle">Generated 2026-10-26 · DESKTOP-SECRET99</p>',
      '<div class="card-label">Hostname</div><div class="card-value">DESKTOP-SECRET99</div>',
      "<td>C:\\Users\\AliceSmith\\AppData\\Local\\App.exe</td>",
      "<td>C:\\Users\\Public\\Desktop\\Shared.lnk</td>",
      "<td>192.168.1.44</td><td>203.0.113.9</td><td>127.0.0.1</td>",
    ].join("\n");

    const redacted = redactHtmlReportPii(sampleHtml);
    expect(redacted).not.toContain("DESKTOP-SECRET99");
    expect(redacted).toContain("[REDACTED-HOST]");
    expect(redacted).not.toContain("AliceSmith");
    expect(redacted).toContain("C:\\Users\\[REDACTED-USER]\\AppData\\Local\\App.exe");
    expect(redacted).toContain("C:\\Users\\Public\\Desktop\\Shared.lnk");
    expect(redacted).not.toContain("192.168.1.44");
    expect(redacted).not.toContain("203.0.113.9");
    expect(redacted).toContain("[REDACTED-IP]");
    expect(redacted).toContain("127.0.0.1");

    vi.mocked(api.system.generateSystemReport).mockResolvedValue(sampleHtml);
    render(<ExportButton />);

    const piiToggle = screen.getByRole("button", { name: /Redact PII in exported report/i });
    expect(piiToggle).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(piiToggle);
    expect(piiToggle).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: /Export Report/i }));

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith(
        "PII-redacted system report exported successfully",
        "success"
      );
    });
  });

  it("handles export errors gracefully and displays error toast", async () => {
    vi.mocked(api.system.generateSystemReport).mockRejectedValue(new Error("Report generation failed"));

    render(<ExportButton />);
    const btn = screen.getByRole("button", { name: /Export Report/i });
    fireEvent.click(btn);

    await waitFor(() => {
      expect(mockShowToast).toHaveBeenCalledWith("Report generation failed", "error");
    });
  });
});
