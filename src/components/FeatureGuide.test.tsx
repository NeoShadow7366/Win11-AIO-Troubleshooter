import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import FeatureGuide from "./FeatureGuide";

describe("FeatureGuide component", () => {
  it("does not render when open is false", () => {
    const { container } = render(<FeatureGuide open={false} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders feature guide modal with title and features list when open is true", () => {
    render(<FeatureGuide open={true} onClose={vi.fn()} />);

    expect(screen.getByText("Feature Guide")).toBeInTheDocument();
    expect(screen.getByText("Dashboard")).toBeInTheDocument();
    expect(screen.getByText("Process Manager")).toBeInTheDocument();
  });

  it("selects a feature and displays its detailed instructions", () => {
    render(<FeatureGuide open={true} onClose={vi.fn()} />);

    const processesBtn = screen.getByText("Process Manager");
    fireEvent.click(processesBtn);

    expect(screen.getByText("How to Use")).toBeInTheDocument();
  });

  it("calls onClose when close button is clicked", () => {
    const onClose = vi.fn();
    render(<FeatureGuide open={true} onClose={onClose} />);

    // Header close button containing X icon
    const closeBtns = screen.getAllByRole("button");
    // Find the button in header (first or close button)
    fireEvent.click(closeBtns[0]);

    expect(onClose).toHaveBeenCalled();
  });
});
