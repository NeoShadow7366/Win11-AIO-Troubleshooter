import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import PageErrorBoundary from "./PageErrorBoundary";

function Boom({ shouldThrow, message = "Test render failure" }: { shouldThrow: boolean; message?: string }) {
  if (shouldThrow) {
    throw new Error(message);
  }
  return <div data-testid="healthy-child">All systems nominal</div>;
}

describe("PageErrorBoundary", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders children cleanly when no error occurs", () => {
    render(
      <PageErrorBoundary fallbackTitle="Custom Fallback">
        <Boom shouldThrow={false} />
      </PageErrorBoundary>
    );

    expect(screen.getByTestId("healthy-child")).toHaveTextContent("All systems nominal");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("catches child render errors and lets the user retry", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    let shouldThrow = true;
    function DynamicChild() {
      return <Boom shouldThrow={shouldThrow} message="Crash in widget" />;
    }

    const { rerender } = render(
      <PageErrorBoundary fallbackTitle="Diagnostics View Crashed">
        <DynamicChild />
      </PageErrorBoundary>
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Diagnostics View Crashed")).toBeInTheDocument();
    expect(screen.getByText("Crash in widget")).toBeInTheDocument();

    shouldThrow = false;
    rerender(
      <PageErrorBoundary fallbackTitle="Diagnostics View Crashed">
        <DynamicChild />
      </PageErrorBoundary>
    );

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByTestId("healthy-child")).toHaveTextContent("All systems nominal");
  });

  it("resets error state automatically when resetKey changes", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});

    const { rerender } = render(
      <PageErrorBoundary resetKey="tab-a" fallbackTitle="Broken Section">
        <Boom shouldThrow={true} message="Failed on tab A" />
      </PageErrorBoundary>
    );

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByText("Failed on tab A")).toBeInTheDocument();

    rerender(
      <PageErrorBoundary resetKey="tab-b" fallbackTitle="Broken Section">
        <Boom shouldThrow={false} />
      </PageErrorBoundary>
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByTestId("healthy-child")).toBeInTheDocument();
  });
});
