import { useState, useCallback } from "react";
import Layout from "./components/Layout";
import { HUB_ROUTE_ALIASES } from "./hooks/useNavigationIntent";

const STORAGE_KEY = "aio-active-page";

export default function App() {
  const [activePage, setActivePage] = useState(() => {
    try {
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
