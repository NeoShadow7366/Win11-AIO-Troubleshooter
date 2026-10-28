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
      <button
        onClick={() => {
          for (let i = 1; i <= 6; i++) {
            showToast(`Burst ${i}`, "info");
          }
        }}
      >
        Show Burst
      </button>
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

    const closeBtn = screen.getByRole("button", { name: /dismiss notification/i });
    fireEvent.click(closeBtn);

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(screen.queryByText("Warning message")).not.toBeInTheDocument();
  });

  it("pauses auto-dismiss while hovered and resumes on mouse leave", () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText("Show Info"));
    const statusToast = screen.getByRole("status");
    expect(statusToast).toHaveTextContent("Info message");

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    fireEvent.mouseEnter(statusToast);

    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(screen.getByText("Info message")).toBeInTheDocument();

    fireEvent.mouseLeave(statusToast);
    act(() => {
      vi.advanceTimersByTime(2500);
    });
    expect(screen.queryByText("Info message")).not.toBeInTheDocument();
  });

  it("caps active toasts at MAX_TOASTS (3) during a synchronous 6-toast burst", () => {
    render(
      <ToastProvider>
        <TestConsumer />
      </ToastProvider>
    );

    fireEvent.click(screen.getByText("Show Burst"));

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(screen.queryByText("Burst 1")).not.toBeInTheDocument();
    expect(screen.queryByText("Burst 2")).not.toBeInTheDocument();
    expect(screen.queryByText("Burst 3")).not.toBeInTheDocument();
    expect(screen.getByText("Burst 4")).toBeInTheDocument();
    expect(screen.getByText("Burst 5")).toBeInTheDocument();
    expect(screen.getByText("Burst 6")).toBeInTheDocument();
  });
});
