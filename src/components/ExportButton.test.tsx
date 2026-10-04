import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import ExportButton from "./ExportButton";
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
