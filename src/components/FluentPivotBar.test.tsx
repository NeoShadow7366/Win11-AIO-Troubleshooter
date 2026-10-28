import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { FluentPivotHub, type PivotTabDefinition } from "./FluentPivotBar";
import { useIsPageActive } from "./Layout";
import {
  NavigationIntentProvider,
  resolveHubNavigation,
  useNavigationIntent,
} from "../hooks/useNavigationIntent";

function TabActivityProbe({ name }: { name: string }) {
  const isActive = useIsPageActive();
  return (
    <div data-testid={`probe-${name}`} data-active={String(isActive)}>
      Content {name}
    </div>
  );
}

describe("FluentPivotHub & NavigationIntent deep-linking", () => {
  const sampleTabs: PivotTabDefinition[] = [
    {
      id: "security",
      label: "Security Posture",
      subtitle: "Defender & BitLocker",
      render: () => <TabActivityProbe name="security" />,
    },
    {
      id: "firewall",
      label: "Firewall Rules",
      badge: 42,
      subtitle: "Inbound & outbound rules",
      render: () => <TabActivityProbe name="firewall" />,
    },
    {
      id: "audit",
      label: "Audit Log",
      render: () => <TabActivityProbe name="audit" />,
    },
  ];

  it("renders WAI-ARIA tablist with roving tabindex and lazy-mounts unvisited tabs", () => {
    render(
      <FluentPivotHub
        hubId="security"
        ariaLabel="Security views"
        tabs={sampleTabs}
        defaultTabId="security"
      />
    );

    const tablist = screen.getByRole("tablist", { name: "Security views" });
    expect(tablist).toBeInTheDocument();

    const secTab = screen.getByRole("tab", { name: /Security Posture/i });
    const fwTab = screen.getByRole("tab", { name: /Firewall Rules/i });
    expect(secTab).toHaveAttribute("aria-selected", "true");
    expect(secTab).toHaveAttribute("tabIndex", "0");
    expect(fwTab).toHaveAttribute("aria-selected", "false");
    expect(fwTab).toHaveAttribute("tabIndex", "-1");

    // Default tab is mounted; unvisited tabs are not yet mounted
    expect(screen.getByTestId("probe-security")).toHaveAttribute("data-active", "true");
    expect(screen.queryByTestId("probe-firewall")).not.toBeInTheDocument();

    // Selecting Firewall mounts it and pauses PageActiveContext on the hidden tab
    fireEvent.click(fwTab);
    expect(screen.getByTestId("probe-firewall")).toHaveAttribute("data-active", "true");
    expect(screen.getByTestId("probe-security")).toHaveAttribute("data-active", "false");
  });

  it("supports keyboard navigation with ArrowRight, ArrowLeft, Home, and End", () => {
    render(
      <FluentPivotHub
        hubId="security"
        ariaLabel="Security views"
        tabs={sampleTabs}
        defaultTabId="security"
      />
    );

    const secTab = screen.getByRole("tab", { name: /Security Posture/i });
    const fwTab = screen.getByRole("tab", { name: /Firewall Rules/i });
    const auditTab = screen.getByRole("tab", { name: /Audit Log/i });

    secTab.focus();
    fireEvent.keyDown(secTab, { key: "ArrowRight" });
    expect(fwTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(fwTab);

    fireEvent.keyDown(fwTab, { key: "End" });
    expect(auditTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(auditTab);

    fireEvent.keyDown(auditTab, { key: "Home" });
    expect(secTab).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(secTab);

    // Wrap-around ArrowLeft from index 0 -> last tab
    fireEvent.keyDown(secTab, { key: "ArrowLeft" });
    expect(auditTab).toHaveAttribute("aria-selected", "true");
  });

  it("resolves legacy secondary route aliases and activates target Pivot tab via NavigationIntent", () => {
    const resolved = resolveHubNavigation("firewall", { query: "Port 443" });
    expect(resolved.targetPage).toBe("security");
    expect(resolved.resolvedIntent?.tab).toBe("firewall");
    expect(resolved.resolvedIntent?.query).toBe("Port 443");

    const onNavigatePage = vi.fn();

    function DeepLinkTrigger() {
      const { navigateWithIntent } = useNavigationIntent();
      return (
        <button type="button" onClick={() => navigateWithIntent("firewall")}>
          Jump to Firewall
        </button>
      );
    }

    render(
      <NavigationIntentProvider onNavigatePage={onNavigatePage}>
        <DeepLinkTrigger />
        <FluentPivotHub
          hubId="security"
          ariaLabel="Security views"
          tabs={sampleTabs}
          defaultTabId="security"
        />
      </NavigationIntentProvider>
    );

    fireEvent.click(screen.getByRole("button", { name: "Jump to Firewall" }));
    expect(onNavigatePage).toHaveBeenCalledWith("security");
    expect(screen.getByRole("tab", { name: /Firewall Rules/i })).toHaveAttribute(
      "aria-selected",
      "true"
    );
    expect(screen.getByTestId("probe-firewall")).toBeInTheDocument();
  });
});
