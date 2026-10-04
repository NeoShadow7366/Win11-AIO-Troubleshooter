import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import App from "./App";

vi.mock("./components/Layout", () => ({
  default: ({ activePage, onNavigate }: { activePage: string; onNavigate: (p: string) => void }) => (
    <div data-testid="layout">
      <span>Page: {activePage}</span>
      <button onClick={() => onNavigate("network")}>Go Network</button>
    </div>
  ),
}));

describe("App root component", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("loads dashboard as default page when localStorage is empty", () => {
    render(<App />);
    expect(screen.getByText("Page: dashboard")).toBeInTheDocument();
  });

  it("restores previously saved active page from localStorage", () => {
    localStorage.setItem("aio-active-page", "processes");
    render(<App />);
    expect(screen.getByText("Page: processes")).toBeInTheDocument();
  });

  it("updates page state and persists to localStorage on navigation", () => {
    render(<App />);
    const navBtn = screen.getByRole("button", { name: /Go Network/i });
    fireEvent.click(navBtn);

    expect(screen.getByText("Page: network")).toBeInTheDocument();
    expect(localStorage.getItem("aio-active-page")).toBe("network");
  });
});
