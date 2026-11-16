import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { useVirtualList, getRovingVirtualIndex } from "./useVirtualList";

function VirtualHarness({
  initialCount = 10000,
  variableHeights = false,
}: {
  initialCount?: number;
  variableHeights?: boolean;
}) {
  const [count, setCount] = useState(initialCount);
  const { containerRef, virtualItems, totalSize, paddingTop, paddingBottom, scrollToIndex } =
    useVirtualList({
      count,
      estimateSize: 40,
      getItemSize: variableHeights ? (index) => (index % 2 === 0 ? 50 : 100) : undefined,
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
      <button type="button" onClick={() => scrollToIndex(250, "start")}>
        Scroll Start 250
      </button>
      <button type="button" onClick={() => scrollToIndex(500, "center")}>
        Scroll Center 500
      </button>
      <button type="button" onClick={() => scrollToIndex(999, "end")}>
        Scroll End 999
      </button>
      <button type="button" onClick={() => scrollToIndex(600, "auto")}>
        Scroll Auto 600
      </button>
      <div data-testid="total-size">{totalSize}</div>
      <div
        ref={containerRef}
        data-testid="scroll-box"
        style={{ height: 400, overflowY: "auto" }}
      >
        {paddingTop > 0 && <div data-testid="pad-top" style={{ height: paddingTop }} />}
        {virtualItems.map((item) => (
          <div
            key={item.index}
            data-testid="virtual-row"
            data-size={item.size}
            data-start={item.start}
          >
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

  it("supports variable-height rows via getItemSize with binary-searched offsets", () => {
    render(<VirtualHarness initialCount={1000} variableHeights />);

    // 500 even rows * 50px + 500 odd rows * 100px = 75,000px total height
    expect(screen.getByTestId("total-size")).toHaveTextContent("75000");

    const row0 = screen.getByText("Row 0");
    const row1 = screen.getByText("Row 1");
    expect(row0).toHaveAttribute("data-size", "50");
    expect(row0).toHaveAttribute("data-start", "0");
    expect(row1).toHaveAttribute("data-size", "100");
    expect(row1).toHaveAttribute("data-start", "50");

    const scrollBox = screen.getByTestId("scroll-box");
    Object.defineProperty(scrollBox, "clientHeight", { value: 400, configurable: true });
    // Each pair (even+odd) is 150px; 100 pairs = 15,000px -> Row 200
    scrollBox.scrollTop = 15000;
    fireEvent.scroll(scrollBox);

    expect(screen.getByText("Row 200")).toBeInTheDocument();
    expect(screen.queryByText("Row 0")).not.toBeInTheDocument();
  });

  it("scrolls programmatically via scrollToIndex across start, center, end, and auto alignments", () => {
    render(<VirtualHarness initialCount={1000} variableHeights />);

    const scrollBox = screen.getByTestId("scroll-box");
    Object.defineProperty(scrollBox, "clientHeight", { value: 400, configurable: true });

    // Start alignment: index 250 -> 125 pairs * 150px = 18,750px
    fireEvent.click(screen.getByRole("button", { name: "Scroll Start 250" }));
    expect(scrollBox.scrollTop).toBe(18750);
    expect(screen.getByText("Row 250")).toBeInTheDocument();

    // Center alignment: index 500 (even, size 50) -> start 37,500 - (400 - 50) / 2 = 37,325px
    fireEvent.click(screen.getByRole("button", { name: "Scroll Center 500" }));
    expect(scrollBox.scrollTop).toBe(37325);
    expect(screen.getByText("Row 500")).toBeInTheDocument();

    // Auto alignment down to offscreen index 600 (even, start 45,000, end 45,050) -> 45,050 - 400 = 44,650px
    fireEvent.click(screen.getByRole("button", { name: "Scroll Auto 600" }));
    expect(scrollBox.scrollTop).toBe(44650);
    expect(screen.getByText("Row 600")).toBeInTheDocument();

    // End alignment to last item 999 (odd, start 74,900, end 75,000) -> 75,000 - 400 = 74,600px
    fireEvent.click(screen.getByRole("button", { name: "Scroll End 999" }));
    expect(scrollBox.scrollTop).toBe(74600);
    expect(screen.getByText("Row 999")).toBeInTheDocument();
  });

  it("coalesces burst scroll events via requestAnimationFrame and cancels pending RAF on unmount", () => {
    let rafCallback: FrameRequestCallback | null = null;
    const rafSpy = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((cb: FrameRequestCallback) => {
        rafCallback = cb;
        return 42;
      });
    const cancelSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    try {
      const { unmount } = render(<VirtualHarness initialCount={10000} />);
      const scrollBox = screen.getByTestId("scroll-box");
      Object.defineProperty(scrollBox, "clientHeight", { value: 400, configurable: true });

      // Burst of 3 scroll events within a single animation frame
      scrollBox.scrollTop = 4000;
      fireEvent.scroll(scrollBox);
      scrollBox.scrollTop = 8000;
      fireEvent.scroll(scrollBox);
      scrollBox.scrollTop = 20000;
      fireEvent.scroll(scrollBox);

      expect(rafSpy).toHaveBeenCalledTimes(1);
      expect(screen.queryByText("Row 500")).not.toBeInTheDocument();

      // Flush animation frame -> coalesced to final scrollTop (20000 -> Row 500)
      act(() => {
        rafCallback?.(16.6);
      });
      expect(screen.getByText("Row 500")).toBeInTheDocument();

      // Trigger another scroll so a new RAF is pending, then unmount
      scrollBox.scrollTop = 24000;
      fireEvent.scroll(scrollBox);
      unmount();
      expect(cancelSpy).toHaveBeenCalledWith(42);
    } finally {
      rafSpy.mockRestore();
      cancelSpy.mockRestore();
    }
  });

  it("computes clamped roving keyboard indices for ArrowDown, ArrowUp, Home, and End", () => {
    expect(getRovingVirtualIndex(0, "ArrowUp", 10)).toBe(0);
    expect(getRovingVirtualIndex(0, "ArrowDown", 10)).toBe(1);
    expect(getRovingVirtualIndex(9, "ArrowDown", 10)).toBe(9);
    expect(getRovingVirtualIndex(5, "Home", 10)).toBe(0);
    expect(getRovingVirtualIndex(5, "End", 10)).toBe(9);
    expect(getRovingVirtualIndex(5, "Enter", 10)).toBeNull();
    expect(getRovingVirtualIndex(0, "ArrowDown", 0)).toBeNull();
  });
});
