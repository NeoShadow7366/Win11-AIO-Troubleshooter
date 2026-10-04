import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => {
  cleanup();
});

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class MockChannel {
    id = 1;
    onmessage = () => {};
  },
  invoke: vi.fn(),
}));

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

if (typeof window !== "undefined") {
  window.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
  if (window.HTMLElement) {
    window.HTMLElement.prototype.scrollIntoView = () => {};
  }
}
globalThis.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;
