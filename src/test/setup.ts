import "@testing-library/jest-dom/vitest";
import * as matchers from "@testing-library/jest-dom/matchers";
import { cleanup } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";

expect.extend(matchers);

afterEach(() => {
  cleanup();
  try {
    localStorage.clear();
  } catch {
    // Ignore storage clear errors in non-DOM environments
  }
  try {
    sessionStorage.clear();
  } catch {
    // Ignore storage clear errors in non-DOM environments
  }
});

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class MockChannel<T = unknown> {
    id = 1;
    onmessage: (message: T) => void = () => {};

    constructor(onmessage?: (message: T) => void) {
      if (typeof onmessage === "function") {
        this.onmessage = onmessage;
      }
    }

    send(message: T): void {
      this.onmessage(message);
    }
  },
  invoke: vi.fn(),
}));

vi.mock("@tauri-apps/api/app", () => ({
  getVersion: vi.fn().mockResolvedValue("2.5.0"),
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
