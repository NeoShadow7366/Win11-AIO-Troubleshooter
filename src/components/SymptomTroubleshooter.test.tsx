import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import SymptomTroubleshooter from "./SymptomTroubleshooter";

const mockNavigate = vi.fn();

vi.mock("./Layout", () => ({
  useNavigate: () => mockNavigate,
}));

describe("SymptomTroubleshooter component", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it("renders all 4 symptom cards and routes with contextual intent when a step is clicked", () => {
    render(<SymptomTroubleshooter />);

    expect(screen.getByText("What issue are you solving?")).toBeInTheDocument();
    expect(screen.getByText("PC is Slow or Hot")).toBeInTheDocument();
    expect(screen.getByText("PC Crashed or Blue Screen")).toBeInTheDocument();
    expect(screen.getByText("Internet or Wi-Fi Issues")).toBeInTheDocument();
    expect(screen.getByText("Disk Almost Full")).toBeInTheDocument();

    // Expand BSOD workflow
    fireEvent.click(screen.getByRole("button", { name: /PC Crashed or Blue Screen/i }));
    const stepBtn = screen.getByRole("button", { name: /Run Root-Cause Hypothesis Engine/i });
    expect(stepBtn).toBeInTheDocument();

    fireEvent.click(stepBtn);
    expect(mockNavigate).toHaveBeenCalledWith("bsod", { tab: "investigation" });
  });

  it("supports collapsing and persists state in localStorage", () => {
    render(<SymptomTroubleshooter />);

    const collapseBtn = screen.getByRole("button", { name: /Collapse guided troubleshooter/i });
    fireEvent.click(collapseBtn);

    expect(screen.queryByText("PC is Slow or Hot")).not.toBeInTheDocument();
    expect(localStorage.getItem("aio-symptom-strip-collapsed")).toBe("true");

    const expandBtn = screen.getByRole("button", { name: /Expand guided troubleshooter/i });
    fireEvent.click(expandBtn);
    expect(screen.getByText("PC is Slow or Hot")).toBeInTheDocument();
    expect(localStorage.getItem("aio-symptom-strip-collapsed")).toBe("false");
  });
});
