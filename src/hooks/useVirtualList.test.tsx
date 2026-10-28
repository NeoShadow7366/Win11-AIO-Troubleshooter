import { useState } from "react";
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useVirtualList } from "./useVirtualList";

function VirtualHarness({ initialCount = 10000 }: { initialCount?: number }) {
  const [count, setCount] = useState(initialCount);
  const { containerRef, virtualItems, totalSize, paddingTop, paddingBottom } = useVirtualList({
    count,
    estimateSize: 40,
    overscan: 4,
    fallbackHeight: 400,
  });

  return (
    <div>
      <button type="button" onClick={() => setCount(5)}>
        Shrink List
      </button>
      <button type="button" onClick={() => setCount(initialCount)}>
        Restore List
      </button>
      <div data-testid="total-size">{totalSize}</div>
      <div
        ref={containerRef}
        data-testid="scroll-box"
        style={{ height: 400, overflowY: "auto" }}
      >
        {paddingTop > 0 && <div data-testid="pad-top" style={{ height: paddingTop }} />}
        {virtualItems.map((item) => (
          <div key={item.index} data-testid="virtual-row">
            Row {item.index}
          </div>
        ))}
        {paddingBottom > 0 && <div data-testid="pad-bottom" style={{ height: paddingBottom }} />}
      </div>
    </div>
  );
}

describe("useVirtualList", () => {
  it("windows 10,000 items to a small DOM slice and updates window on scroll", () => {
    render(<VirtualHarness initialCount={10000} />);

    expect(screen.getByTestId("total-size")).toHaveTextContent("400000");
    const initialRows = screen.getAllByTestId("virtual-row");
    // 400px / 40px = 10 visible + 4 overscan = 14 rows instead of 10,000!
    expect(initialRows.length).toBeLessThanOrEqual(20);
    expect(screen.getByText("Row 0")).toBeInTheDocument();
    expect(screen.queryByText("Row 500")).not.toBeInTheDocument();

    const scrollBox = screen.getByTestId("scroll-box");
    Object.defineProperty(scrollBox, "clientHeight", { value: 400, configurable: true });
    scrollBox.scrollTop = 20000; // index 500
    fireEvent.scroll(scrollBox);

    expect(screen.getByText("Row 500")).toBeInTheDocument();
    expect(screen.queryByText("Row 0")).not.toBeInTheDocument();
  });

  it("clamps scroll offset when filtering shrinks list so rows never disappear", () => {
    render(<VirtualHarness initialCount={10000} />);

    const scrollBox = screen.getByTestId("scroll-box");
    Object.defineProperty(scrollBox, "clientHeight", { value: 400, configurable: true });
    scrollBox.scrollTop = 200000;
    fireEvent.scroll(scrollBox);

    // Filter down to 5 items while scrolled deep
    fireEvent.click(screen.getByRole("button", { name: "Shrink List" }));

    expect(screen.getByText("Row 0")).toBeInTheDocument();
    expect(screen.getByText("Row 4")).toBeInTheDocument();

    // Clearing filter after DOM scrollTop was clamped to 0 keeps Row 0 visible without blank paddingTop
    fireEvent.click(screen.getByRole("button", { name: "Restore List" }));
    expect(screen.getByText("Row 0")).toBeInTheDocument();
    expect(screen.queryByTestId("pad-top")).not.toBeInTheDocument();
  });
});
