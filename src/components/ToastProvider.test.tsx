import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";
import { ToastProvider, useToast } from "./ToastProvider";

function TestConsumer() {
  const { showToast } = useToast();
  return (
    <div>
      <button onClick={() => showToast("Success message", "success")}>Show Success</button>
      <button onClick={() => showToast("Error message", "error")}>Show Error</button>
      <button onClick={() => showToast("Warning message", "warning")}>Show Warning</button>
      <button onClick={() => showToast("Info message", "info")}>Show Info</button>
    </div>
  );
}

describe("ToastProvider component", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders toast when showToast is called", () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText("Show Success"));
    expect(screen.getByText("Success message")).toBeInTheDocument();
  });

  it("auto-dismisses toast after timer expires", () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText("Show Error"));
    expect(screen.getByText("Error message")).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4500);
    });

    expect(screen.queryByText("Error message")).not.toBeInTheDocument();
  });

  it("manually dismisses toast when close button is clicked", () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText("Show Warning"));
    expect(screen.getByText("Warning message")).toBeInTheDocument();

    const closeBtn = screen.getByRole("button", { name: "" }); // lucide X button
    fireEvent.click(closeBtn);

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(screen.queryByText("Warning message")).not.toBeInTheDocument();
  });
});
