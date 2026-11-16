import { useCallback, useEffect, useMemo, useState } from "react";

export interface VirtualItem {
  index: number;
  start: number;
  size: number;
}

export interface UseVirtualListOptions {
  /** Total number of rows/items in the list. */
  count: number;
  /** Default/estimated height (in px) of a single row. */
  estimateSize: number;
  /** Optional per-row dynamic height (in px), e.g. when a row is expanded inline. */
  getItemSize?: (index: number) => number;
  /** Extra rows rendered above and below the visible viewport (default: 8). */
  overscan?: number;
  /**
   * Fallback viewport height (in px) used before layout measurement completes
   * or in headless test environments (JSDOM where clientHeight === 0).
   */
  fallbackHeight?: number;
}

export type VirtualContainerRef<T extends HTMLElement = HTMLDivElement> = ((
  node: T | null,
) => void) & { current: T | null };

export interface UseVirtualListResult<T extends HTMLElement = HTMLDivElement> {
  containerRef: VirtualContainerRef<T>;
  virtualItems: VirtualItem[];
  totalSize: number;
  paddingTop: number;
  paddingBottom: number;
  scrollToIndex: (index: number, align?: "start" | "center" | "end" | "auto") => void;
}

/**
 * Computes the next clamped row index for WAI-ARIA roving tabindex keyboard navigation
 * (`ArrowDown`, `ArrowUp`, `Home`, `End`) inside a virtualized grid or listbox.
 */
export function getRovingVirtualIndex(
  currentIndex: number,
  key: string,
  count: number,
): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return Math.min(count - 1, Math.max(0, currentIndex) + 1);
    case "ArrowUp":
      return Math.max(0, currentIndex - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

function findStartIndex(offsets: Float64Array, targetOffset: number, count: number): number {
  let low = 0;
  let high = count - 1;
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const start = offsets[mid];
    const end = offsets[mid + 1];
    if (end <= targetOffset) {
      low = mid + 1;
    } else if (start > targetOffset) {
      high = mid - 1;
    } else {
      return mid;
    }
  }
  return Math.min(low, Math.max(0, count - 1));
}

/**
 * Lightweight, zero-dependency row virtualizer for high-density Windows diagnostic tables
 * and lists (1,500–150,000+ rows). Supports both O(1) uniform row math and prefix-sum
 * binary search for expandable rows, with automatic JSDOM fallback sizing.
 */
export function useVirtualList<T extends HTMLElement = HTMLDivElement>({
  count,
  estimateSize,
  getItemSize,
  overscan = 8,
  fallbackHeight = 640,
}: UseVirtualListOptions): UseVirtualListResult<T> {
  const [containerEl, setContainerEl] = useState<T | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(0);

  const containerRef = useMemo(() => {
    const fn = ((node: T | null) => {
      fn.current = node;
      setContainerEl(node);
    }) as VirtualContainerRef<T>;
    fn.current = null;
    return fn;
  }, []);

  useEffect(() => {
    const el = containerEl;
    if (!el) {
      setScrollTop(0);
      setContainerHeight(0);
      return;
    }

    let rafId: number | null = null;
    let hasPendingScroll = false;

    const measure = () => {
      const h = el.clientHeight;
      setContainerHeight((prev) => (prev !== h ? h : prev));
    };

    const syncScroll = () => {
      const top = el.scrollTop;
      setScrollTop((prev) => (prev !== top ? top : prev));
    };

    const handleScroll = () => {
      if (typeof requestAnimationFrame === "undefined") {
        syncScroll();
        return;
      }
      if (rafId !== null) {
        hasPendingScroll = true;
        return;
      }
      syncScroll();
      hasPendingScroll = false;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        if (hasPendingScroll) {
          hasPendingScroll = false;
          syncScroll();
        }
      });
    };

    measure();
    syncScroll();

    el.addEventListener("scroll", handleScroll, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      ro = new ResizeObserver(() => {
        measure();
        syncScroll();
      });
      ro.observe(el);
    }

    return () => {
      el.removeEventListener("scroll", handleScroll);
      ro?.disconnect();
      if (rafId !== null && typeof cancelAnimationFrame !== "undefined") {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    };
  }, [containerEl]);

  const offsets = useMemo(() => {
    if (!getItemSize || count <= 0) return null;
    const arr = new Float64Array(count + 1);
    let running = 0;
    for (let i = 0; i < count; i++) {
      arr[i] = running;
      running += Math.max(1, getItemSize(i));
    }
    arr[count] = running;
    return arr;
  }, [count, getItemSize]);

  const rowSize = Math.max(1, estimateSize);
  const totalSize = count <= 0 ? 0 : offsets ? offsets[count] : count * rowSize;
  const viewportHeight = containerHeight > 0 ? containerHeight : fallbackHeight;

  // Clamp scrollTop against current totalSize so filtering a scrolled list never flashes empty
  const maxScrollTop = Math.max(0, totalSize - viewportHeight);
  const effectiveScrollTop = Math.max(0, Math.min(scrollTop, maxScrollTop));

  // Keep React scrollTop synced when DOM scrollTop is clamped/reset by filter changes or hidden-tab display switches
  useEffect(() => {
    if (!containerEl) return;
    const domTop = Math.min(containerEl.scrollTop, maxScrollTop);
    if (containerEl.scrollTop !== domTop) {
      containerEl.scrollTop = domTop;
    }
    setScrollTop((prev) => (prev !== domTop ? domTop : prev));
  }, [containerEl, count, totalSize, maxScrollTop]);

  const { virtualItems, paddingTop, paddingBottom } = useMemo(() => {
    if (count <= 0) {
      return { virtualItems: [] as VirtualItem[], paddingTop: 0, paddingBottom: 0 };
    }

    let startIndex: number;
    let endIndex: number;

    if (offsets) {
      const rawStart = findStartIndex(offsets, effectiveScrollTop, count);
      const rawEnd = findStartIndex(
        offsets,
        Math.min(totalSize - 1, effectiveScrollTop + viewportHeight),
        count,
      );
      startIndex = Math.max(0, rawStart - overscan);
      endIndex = Math.min(count - 1, rawEnd + overscan);

      const items: VirtualItem[] = [];
      for (let i = startIndex; i <= endIndex; i++) {
        items.push({
          index: i,
          start: offsets[i],
          size: offsets[i + 1] - offsets[i],
        });
      }
      const pTop = offsets[startIndex];
      const pBottom = Math.max(0, totalSize - offsets[endIndex + 1]);
      return { virtualItems: items, paddingTop: pTop, paddingBottom: pBottom };
    }

    const rawStart = Math.floor(effectiveScrollTop / rowSize);
    const rawEnd = Math.ceil((effectiveScrollTop + viewportHeight) / rowSize) - 1;
    startIndex = Math.max(0, rawStart - overscan);
    endIndex = Math.min(count - 1, Math.max(rawStart, rawEnd) + overscan);

    const items: VirtualItem[] = [];
    for (let i = startIndex; i <= endIndex; i++) {
      items.push({
        index: i,
        start: i * rowSize,
        size: rowSize,
      });
    }
    const pTop = startIndex * rowSize;
    const pBottom = Math.max(0, totalSize - (endIndex + 1) * rowSize);
    return { virtualItems: items, paddingTop: pTop, paddingBottom: pBottom };
  }, [count, offsets, effectiveScrollTop, viewportHeight, overscan, rowSize, totalSize]);

  const scrollToIndex = useCallback(
    (index: number, align: "start" | "center" | "end" | "auto" = "auto") => {
      const el = containerRef.current;
      if (!el || count <= 0) return;
      const clamped = Math.max(0, Math.min(count - 1, index));
      const itemStart = offsets ? offsets[clamped] : clamped * rowSize;
      const itemSize = offsets ? offsets[clamped + 1] - offsets[clamped] : rowSize;
      const itemEnd = itemStart + itemSize;
      const viewStart = el.scrollTop;
      const viewHeight = el.clientHeight > 0 ? el.clientHeight : fallbackHeight;
      const viewEnd = viewStart + viewHeight;

      let nextTop = viewStart;
      if (align === "start") {
        nextTop = itemStart;
      } else if (align === "end") {
        nextTop = itemEnd - viewHeight;
      } else if (align === "center") {
        nextTop = itemStart - (viewHeight - itemSize) / 2;
      } else {
        if (itemStart < viewStart) {
          nextTop = itemStart;
        } else if (itemEnd > viewEnd) {
          nextTop = itemEnd - viewHeight;
        } else {
          return;
        }
      }

      const finalTop = Math.max(0, Math.min(Math.max(0, totalSize - viewHeight), nextTop));
      el.scrollTop = finalTop;
      setScrollTop(finalTop);
    },
    [count, offsets, rowSize, fallbackHeight, totalSize],
  );

  return {
    containerRef,
    virtualItems,
    totalSize,
    paddingTop,
    paddingBottom,
    scrollToIndex,
  };
}
