import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ProcessesHub from "./ProcessesHub";
import { ActiveSubTabContext, PageActiveContext } from "../../contexts/AppContexts";

const mockClearIntent = vi.fn();
let mockIntent: { targetPage?: string; tab?: string; nonce: number } | null = null;

vi.mock("../../hooks/useNavigationIntent", () => ({
  useNavigationIntent: () => ({
    intent: mockIntent,
    clearIntent: mockClearIntent,
    navigateWithIntent: vi.fn(),
  }),
}));

vi.mock("../ProcessManager", () => ({
  default: () => <div data-testid="tab-process-manager">Process Manager View</div>,
}));

vi.mock("../AppInsights", () => ({
  default: () => <div data-testid="tab-app-insights">App Insights View</div>,
}));

vi.mock("../AppHistory", () => ({
  default: () => <div data-testid="tab-app-history">App History View</div>,
}));

vi.mock("../UsersPage", () => ({
  default: () => <div data-testid="tab-users-page">User Sessions View</div>,
}));

describe("ProcessesHub", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIntent = null;
  });

  function renderHub() {
    const setActiveSubTab = vi.fn();
    render(
      <PageActiveContext.Provider value={true}>
        <ActiveSubTabContext.Provider value={{ activeSubTab: null, setActiveSubTab }}>
          <ProcessesHub />
        </ActiveSubTabContext.Provider>
      </PageActiveContext.Provider>
    );
    return { setActiveSubTab };
  }

  it("renders all four process tabs and syncs active sub-tab on switch", async () => {
    const { setActiveSubTab } = renderHub();

    expect(screen.getByRole("tab", { name: /Live Processes/i })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /App Insights/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Resource History/i })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /User Sessions/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId("tab-process-manager")).toBeInTheDocument();
    });
    expect(setActiveSubTab).toHaveBeenCalledWith("processes", "processes");

    fireEvent.click(screen.getByRole("tab", { name: /App Insights/i }));

    expect(screen.getByRole("tab", { name: /App Insights/i })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => {
      expect(screen.getByTestId("tab-app-insights")).toBeInTheDocument();
    });
    expect(setActiveSubTab).toHaveBeenCalledWith("appinsights", "processes");
  });

  it("honors initial navigation intent matching a processes hub tab", async () => {
    mockIntent = { targetPage: "processes", tab: "users", nonce: 7 };
    const { setActiveSubTab } = renderHub();

    expect(screen.getByRole("tab", { name: /User Sessions/i })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => {
      expect(screen.getByTestId("tab-users-page")).toBeInTheDocument();
    });
    expect(setActiveSubTab).toHaveBeenCalledWith("users", "processes");
  });
});
