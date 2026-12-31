import { createContext, useContext } from "react";
import type { NavigationIntentInput } from "../hooks/useNavigationIntent";

/* ─── Admin Context ─── */
export interface AdminContextType {
  isAdmin: boolean;
  promptAdmin: () => void;
}

export const AdminContext = createContext<AdminContextType>({
  isAdmin: false,
  promptAdmin: () => {},
});

export function useAdmin(): AdminContextType {
  return useContext(AdminContext);
}

/* ─── Navigation Context ─── */
export type NavigateFn = (page: string, intent?: NavigationIntentInput) => void;
export const NavigateContext = createContext<NavigateFn>(() => {});

export function useNavigate(): NavigateFn {
  return useContext(NavigateContext);
}

/* ─── Page Visibility Context ─── */
export const PageVisibilityContext = createContext<string>("dashboard");
export const PageActiveContext = createContext<boolean | null>(null);

export function useIsPageActive(): boolean {
  const slotActive = useContext(PageActiveContext);
  return slotActive ?? true;
}

export function usePageVisible(pageId: string): boolean {
  const slotActive = useContext(PageActiveContext);
  const activePage = useContext(PageVisibilityContext);
  if (slotActive !== null) return slotActive;
  return activePage === pageId;
}

/* ─── Active Sub-Tab Context (Pivot Hubs -> Dynamic Header & Help) ─── */
export interface ActiveSubTabContextType {
  activeSubTab: string | null;
  setActiveSubTab: (tabId: string | null, hubId?: string) => void;
}

export const ActiveSubTabContext = createContext<ActiveSubTabContextType>({
  activeSubTab: null,
  setActiveSubTab: () => {},
});

/* ─── Theme Context ─── */
export type Theme = "dark" | "light";

export interface ThemeContextType {
  theme: Theme;
  toggleTheme: () => void;
}

export const ThemeContext = createContext<ThemeContextType>({
  theme: "dark",
  toggleTheme: () => {},
});

export function useTheme(): ThemeContextType {
  return useContext(ThemeContext);
}
