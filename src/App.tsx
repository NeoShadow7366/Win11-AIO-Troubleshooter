import { useState, useCallback } from "react";
import Layout from "./components/Layout";
import { HUB_ROUTE_ALIASES } from "./hooks/useNavigationIntent";

const STORAGE_KEY = "aio-active-page";
const UAC_HANDOFF_KEY = "aio-uac-handoff";
const UAC_HANDOFF_TTL_MS = 60_000;
const MAX_HISTORY_ENTRIES = 30;

interface NavHistoryState {
  history: string[];
  index: number;
}

function getInitialPage(): string {
  try {
    const handoffRaw = localStorage.getItem(UAC_HANDOFF_KEY);
    if (handoffRaw !== null) {
      localStorage.removeItem(UAC_HANDOFF_KEY);
      try {
        const parsed = JSON.parse(handoffRaw) as {
          activePage?: unknown;
          timestamp?: unknown;
        };
        if (
          typeof parsed?.activePage === "string" &&
          parsed.activePage.length > 0 &&
          typeof parsed?.timestamp === "number" &&
          Number.isFinite(parsed.timestamp) &&
          Date.now() - parsed.timestamp < UAC_HANDOFF_TTL_MS
        ) {
          const resolved = HUB_ROUTE_ALIASES[parsed.activePage]?.hub || parsed.activePage;
          localStorage.setItem(STORAGE_KEY, resolved);
          return resolved;
        }
      } catch {
        // Malformed UAC handoff payload — fall back to saved page
      }
    }

    const saved = localStorage.getItem(STORAGE_KEY) || "dashboard";
    return HUB_ROUTE_ALIASES[saved]?.hub || saved;
  } catch {
    return "dashboard";
  }
}

export default function App() {
  const [navState, setNavState] = useState<NavHistoryState>(() => ({
    history: [getInitialPage()],
    index: 0,
  }));

  const activePage = navState.history[navState.index] ?? "dashboard";
  const canGoBack = navState.index > 0;
  const canGoForward = navState.index < navState.history.length - 1;
  const previousPage = canGoBack ? navState.history[navState.index - 1] : undefined;

  const handleNavigate = useCallback((page: string) => {
    const resolved = HUB_ROUTE_ALIASES[page]?.hub || page;
    try {
      localStorage.setItem(STORAGE_KEY, resolved);
    } catch {
      // localStorage unavailable
    }
    setNavState((prev) => {
      const current = prev.history[prev.index];
      if (resolved === current) return prev;
      const truncated = prev.history.slice(0, prev.index + 1);
      const appended = [...truncated, resolved];
      const nextHistory =
        appended.length > MAX_HISTORY_ENTRIES
          ? appended.slice(appended.length - MAX_HISTORY_ENTRIES)
          : appended;
      return {
        history: nextHistory,
        index: nextHistory.length - 1,
      };
    });
  }, []);

  const handleGoBack = useCallback(() => {
    setNavState((prev) => {
      if (prev.index <= 0) return prev;
      const nextIndex = prev.index - 1;
      const nextPage = prev.history[nextIndex];
      try {
        localStorage.setItem(STORAGE_KEY, nextPage);
      } catch {
        // localStorage unavailable
      }
      return { ...prev, index: nextIndex };
    });
  }, []);

  const handleGoForward = useCallback(() => {
    setNavState((prev) => {
      if (prev.index >= prev.history.length - 1) return prev;
      const nextIndex = prev.index + 1;
      const nextPage = prev.history[nextIndex];
      try {
        localStorage.setItem(STORAGE_KEY, nextPage);
      } catch {
        // localStorage unavailable
      }
      return { ...prev, index: nextIndex };
    });
  }, []);

  return (
    <Layout
      activePage={activePage}
      onNavigate={handleNavigate}
      canGoBack={canGoBack}
      canGoForward={canGoForward}
      previousPage={previousPage}
      onGoBack={handleGoBack}
      onGoForward={handleGoForward}
    />
  );
}
