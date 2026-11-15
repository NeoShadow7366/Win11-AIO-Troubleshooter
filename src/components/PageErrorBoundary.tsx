import React from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export interface PageErrorBoundaryProps {
  children: React.ReactNode;
  resetKey?: string | number;
  fallbackTitle?: string;
}

interface PageErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Windows 11 Fluent error boundary isolating per-page and per-pivot-tab
 * rendering exceptions with a recovery action.
 */
export class PageErrorBoundary extends React.Component<
  PageErrorBoundaryProps,
  PageErrorBoundaryState
> {
  constructor(props: PageErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: unknown): PageErrorBoundaryState {
    const normalized =
      error instanceof Error
        ? error
        : new Error(typeof error === "string" ? error : "Unexpected rendering error");
    return { hasError: true, error: normalized };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    console.error("[PageErrorBoundary] Caught rendering error:", error, errorInfo);
  }

  componentDidUpdate(prevProps: PageErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleReset = (): void => {
    this.setState({ hasError: false, error: null });
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="glass-panel p-6 m-2 flex flex-col items-center justify-center text-center gap-4 animate-fade-in"
        >
          <div className="flex items-center justify-center w-11 h-11 rounded-full bg-danger/15">
            <AlertTriangle className="w-5 h-5 text-danger" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1.5 max-w-md">
            <h2 className="text-[14px] font-semibold text-text-primary">
              {this.props.fallbackTitle ?? "Something went wrong in this view"}
            </h2>
            <p className="text-[12px] text-text-secondary break-words font-mono bg-surface px-3 py-2 rounded-lg border border-border">
              {this.state.error?.message || "An unexpected error occurred while rendering this section."}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleReset}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 hover:bg-accent text-on-accent transition-colors duration-200 flex items-center gap-2"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Try Again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default PageErrorBoundary;
