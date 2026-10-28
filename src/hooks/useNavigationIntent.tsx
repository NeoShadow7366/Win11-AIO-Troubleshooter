import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

export interface NavigationIntent {
  targetPage?: string;
  tab?: string;
  query?: string;
  pid?: number;
  severity?: string;
  drive?: string;
  toolId?: string;
  nonce: number;
}

export type NavigationIntentInput = Omit<NavigationIntent, "nonce">;

export interface NavigationIntentContextValue {
  intent: NavigationIntent | null;
  navigateWithIntent: (page: string, intent?: NavigationIntentInput) => void;
  clearIntent: (nonce?: number) => void;
}

const DEFAULT_CONTEXT: NavigationIntentContextValue = {
  intent: null,
  navigateWithIntent: () => {},
  clearIntent: () => {},
};

export const NavigationIntentContext = createContext<NavigationIntentContextValue>(DEFAULT_CONTEXT);

/**
 * Legacy / secondary route IDs consolidated into Windows 11 Fluent Pivot Hubs.
 * Navigating to any alias automatically activates its parent Hub and selects the matching Pivot tab.
 */
export const HUB_ROUTE_ALIASES: Record<string, { hub: string; tab: string }> = {
  appinsights:     { hub: "processes",  tab: "appinsights" },
  apphistory:      { hub: "processes",  tab: "apphistory" },
  users:           { hub: "processes",  tab: "users" },
  hardware:        { hub: "perfmon",    tab: "hardware" },
  powerplans:      { hub: "perfmon",    tab: "powerplans" },
  taskscheduler:   { hub: "startup",    tab: "taskscheduler" },
  crashtimeline:   { hub: "bsod",       tab: "crashtimeline" },
  reliability:     { hub: "bsod",       tab: "reliability" },
  hostsfile:       { hub: "network",    tab: "hostsfile" },
  firewall:        { hub: "security",   tab: "firewall" },
  ostools:         { hub: "quicktools", tab: "ostools" },
  serviceinsights: { hub: "services",   tab: "serviceinsights" },
  drivers:         { hub: "services",   tab: "drivers" },
  windowsupdate:   { hub: "programs",   tab: "windowsupdate" },
  envvars:         { hub: "registry",   tab: "envvars" },
  restorepoints:   { hub: "snapshots",  tab: "restorepoints" },
};

export function resolveHubNavigation(
  page: string,
  input?: NavigationIntentInput
): { targetPage: string; resolvedIntent: NavigationIntent | null } {
  const nonce = Date.now() + Math.random();
  const alias = HUB_ROUTE_ALIASES[page];
  if (alias) {
    return {
      targetPage: alias.hub,
      resolvedIntent: {
        ...input,
        targetPage: alias.hub,
        tab: input?.tab ?? alias.tab,
        nonce,
      },
    };
  }
  if (input && Object.keys(input).length > 0) {
    return {
      targetPage: page,
      resolvedIntent: {
        ...input,
        targetPage: page,
        nonce,
      },
    };
  }
  return { targetPage: page, resolvedIntent: null };
}

export function useNavigationIntentController(
  onNavigatePage: (page: string) => void,
  initialIntent: NavigationIntent | null = null
): NavigationIntentContextValue {
  const [intent, setIntent] = useState<NavigationIntent | null>(initialIntent);
  const onNavigateRef = useRef(onNavigatePage);
  onNavigateRef.current = onNavigatePage;

  const navigateWithIntent = useCallback((page: string, input?: NavigationIntentInput) => {
    const { targetPage, resolvedIntent } = resolveHubNavigation(page, input);
    setIntent(resolvedIntent);
    onNavigateRef.current(targetPage);
  }, []);

  const clearIntent = useCallback((nonce?: number) => {
    setIntent((prev) => {
      if (!prev) return null;
      if (nonce !== undefined && prev.nonce !== nonce) return prev;
      return null;
    });
  }, []);

  return useMemo(
    () => ({ intent, navigateWithIntent, clearIntent }),
    [intent, navigateWithIntent, clearIntent]
  );
}

export function NavigationIntentProvider({
  onNavigatePage,
  initialIntent = null,
  children,
}: {
  onNavigatePage: (page: string) => void;
  initialIntent?: NavigationIntent | null;
  children: React.ReactNode;
}) {
  const controller = useNavigationIntentController(onNavigatePage, initialIntent);
  return (
    <NavigationIntentContext.Provider value={controller}>
      {children}
    </NavigationIntentContext.Provider>
  );
}

export function useNavigationIntent(): NavigationIntentContextValue {
  return useContext(NavigationIntentContext);
}
