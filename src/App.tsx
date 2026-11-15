import { useState, useCallback } from "react";
import Layout from "./components/Layout";
import { HUB_ROUTE_ALIASES } from "./hooks/useNavigationIntent";

const STORAGE_KEY = "aio-active-page";
const UAC_HANDOFF_KEY = "aio-uac-handoff";
const UAC_HANDOFF_TTL_MS = 60_000;

export default function App() {
  const [activePage, setActivePage] = useState(() => {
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
  });

  const handleNavigate = useCallback((page: string) => {
    const resolved = HUB_ROUTE_ALIASES[page]?.hub || page;
    setActivePage(resolved);
    try {
      localStorage.setItem(STORAGE_KEY, resolved);
    } catch {
      // localStorage unavailable
    }
  }, []);

  return (
    <Layout activePage={activePage} onNavigate={handleNavigate} />
  );
}
