import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  LayoutDashboard, Cpu, Settings, FileText, Search, Wrench, Skull, Zap,
  Thermometer, Power, Network, History, CircuitBoard, CalendarClock, Package,
  PieChart, ShieldCheck, CloudDownload, Users, BarChart3, Activity,
  Terminal, FileEdit, Battery, BookKey, Command,
} from "lucide-react";
import type { ReactNode } from "react";

interface PageEntry {
  id: string;
  label: string;
  section: string;
  icon: ReactNode;
  shortcut?: string;
}

// All pages with their icons and sections
const ALL_PAGES: PageEntry[] = [
  // Overview
  { id: "dashboard",       label: "Dashboard",         section: "Overview",  icon: <LayoutDashboard className="w-4 h-4" />, shortcut: "Ctrl+1" },
  // Monitor
  { id: "processes",       label: "Processes",         section: "Monitor",   icon: <Cpu className="w-4 h-4" />, shortcut: "Ctrl+2" },
  { id: "services",        label: "Services",          section: "Monitor",   icon: <Settings className="w-4 h-4" />, shortcut: "Ctrl+3" },
  { id: "hardware",        label: "Hardware Health",    section: "Monitor",   icon: <Thermometer className="w-4 h-4" />, shortcut: "Ctrl+4" },
  { id: "perfmon",         label: "Performance",       section: "Monitor",   icon: <Activity className="w-4 h-4" /> },
  { id: "network",         label: "Network Diag.",     section: "Monitor",   icon: <Network className="w-4 h-4" />, shortcut: "Ctrl+5" },
  { id: "drivers",         label: "Driver Manager",    section: "Monitor",   icon: <CircuitBoard className="w-4 h-4" /> },
  { id: "diskanalyzer",    label: "Disk Analyzer",     section: "Monitor",   icon: <PieChart className="w-4 h-4" /> },
  { id: "firewall",        label: "Firewall Manager",  section: "Monitor",   icon: <ShieldCheck className="w-4 h-4" /> },
  { id: "users",           label: "Users",             section: "Monitor",   icon: <Users className="w-4 h-4" /> },
  // Tools
  { id: "quicktools",      label: "Quick Tools",       section: "Tools",     icon: <Wrench className="w-4 h-4" />, shortcut: "Ctrl+6" },
  { id: "startup",         label: "Startup Manager",   section: "Tools",     icon: <Power className="w-4 h-4" />, shortcut: "Ctrl+7" },
  { id: "restorepoints",   label: "Restore Points",    section: "Tools",     icon: <History className="w-4 h-4" /> },
  { id: "taskscheduler",   label: "Task Scheduler",    section: "Tools",     icon: <CalendarClock className="w-4 h-4" /> },
  { id: "programs",        label: "Programs",          section: "Tools",     icon: <Package className="w-4 h-4" /> },
  { id: "envvars",         label: "Environment",       section: "Tools",     icon: <Terminal className="w-4 h-4" /> },
  { id: "hostsfile",       label: "Hosts File",        section: "Tools",     icon: <FileEdit className="w-4 h-4" /> },
  { id: "powerplans",      label: "Power Plans",       section: "Tools",     icon: <Battery className="w-4 h-4" /> },
  { id: "registry",        label: "Registry",          section: "Tools",     icon: <BookKey className="w-4 h-4" /> },
  { id: "windowsupdate",   label: "Windows Update",    section: "Tools",     icon: <CloudDownload className="w-4 h-4" /> },
  // Insights
  { id: "eventviewer",     label: "Event Viewer",      section: "Insights",  icon: <FileText className="w-4 h-4" />, shortcut: "Ctrl+8" },
  { id: "appinsights",     label: "App Insights",      section: "Insights",  icon: <Search className="w-4 h-4" />, shortcut: "Ctrl+9" },
  { id: "serviceinsights", label: "Service Insights",  section: "Insights",  icon: <Zap className="w-4 h-4" /> },
  { id: "bsod",            label: "BSOD Analyzer",     section: "Insights",  icon: <Skull className="w-4 h-4" /> },
  { id: "apphistory",      label: "App History",       section: "Insights",  icon: <BarChart3 className="w-4 h-4" /> },
];

// Simple fuzzy match: check if all chars of query appear in order in target
function fuzzyMatch(query: string, target: string): { match: boolean; score: number } {
  const q = query.toLowerCase();
  const t = target.toLowerCase();

  // Exact substring match gets highest score
  if (t.includes(q)) {
    const idx = t.indexOf(q);
    return { match: true, score: 100 - idx };
  }

  // Fuzzy: all chars of query must appear in order
  let qi = 0;
  let score = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      score += (ti === 0 || t[ti - 1] === " " || t[ti - 1] === "-") ? 10 : 1; // bonus for word boundaries
      qi++;
    }
  }

  return { match: qi === q.length, score };
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (page: string) => void;
  activePage: string;
}

export default function CommandPalette({ open, onClose, onNavigate, activePage }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Filter and sort pages by fuzzy match score
  const filtered = useMemo(() => {
    if (!query.trim()) return ALL_PAGES;

    return ALL_PAGES
      .map(page => {
        const labelMatch = fuzzyMatch(query, page.label);
        const sectionMatch = fuzzyMatch(query, page.section);
        const idMatch = fuzzyMatch(query, page.id);
        const bestScore = Math.max(labelMatch.score, sectionMatch.score * 0.5, idMatch.score * 0.7);
        const isMatch = labelMatch.match || sectionMatch.match || idMatch.match;
        return { page, score: bestScore, isMatch };
      })
      .filter(r => r.isMatch)
      .sort((a, b) => b.score - a.score)
      .map(r => r.page);
  }, [query]);

  // Reset selection when query changes
  useEffect(() => { setSelectedIndex(0); }, [query]);

  // Focus input when opened
  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  // Scroll selected item into view
  useEffect(() => {
    if (listRef.current) {
      const items = listRef.current.querySelectorAll("[data-palette-item]");
      items[selectedIndex]?.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex]);

  const handleSelect = useCallback((pageId: string) => {
    onNavigate(pageId);
    onClose();
  }, [onNavigate, onClose]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        setSelectedIndex(i => Math.min(i + 1, filtered.length - 1));
        break;
      case "ArrowUp":
        e.preventDefault();
        setSelectedIndex(i => Math.max(i - 1, 0));
        break;
      case "Enter":
        e.preventDefault();
        if (filtered[selectedIndex]) {
          handleSelect(filtered[selectedIndex].id);
        }
        break;
      case "Escape":
        e.preventDefault();
        onClose();
        break;
    }
  }, [filtered, selectedIndex, handleSelect, onClose]);

  if (!open) return null;

  // Group by section for display (when no query)
  const sections = !query.trim()
    ? ["Overview", "Monitor", "Tools", "Insights"].map(s => ({
        title: s,
        items: filtered.filter(p => p.section === s),
      })).filter(s => s.items.length > 0)
    : [{ title: "", items: filtered }];

  return (
    <>
      {/* Backdrop */}
      <div
        className="fixed inset-0 z-[999] bg-black/50 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />

      {/* Palette */}
      <div className="fixed inset-0 z-[1000] flex items-start justify-center pt-[15vh] pointer-events-none">
        <div
          className="w-full max-w-[520px] pointer-events-auto rounded-2xl overflow-hidden
                     bg-bg-base/95 backdrop-blur-xl border border-border-light shadow-2xl
                     animate-slide-up"
          style={{ boxShadow: "0 25px 60px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.06)" }}
        >
          {/* Search Input */}
          <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
            <Command className="w-4 h-4 text-accent shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search pages..."
              className="flex-1 bg-transparent text-[14px] text-text-primary placeholder:text-text-tertiary
                         outline-none"
              autoComplete="off"
              spellCheck={false}
            />
            <kbd className="text-[10px] text-text-tertiary bg-surface px-1.5 py-0.5 rounded border border-border font-mono">
              ESC
            </kbd>
          </div>

          {/* Results */}
          <div ref={listRef} className="max-h-[400px] overflow-y-auto py-2">
            {filtered.length === 0 ? (
              <div className="flex flex-col items-center py-8 text-text-tertiary">
                <Search className="w-8 h-8 mb-2 opacity-30" />
                <span className="text-[13px]">No pages match "{query}"</span>
              </div>
            ) : (
              sections.map((section, si) => (
                <div key={si}>
                  {section.title && (
                    <div className="px-4 py-1.5 text-[10px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
                      {section.title}
                    </div>
                  )}
                  {section.items.map(page => {
                    const globalIdx = filtered.indexOf(page);
                    const isSelected = globalIdx === selectedIndex;
                    const isActive = page.id === activePage;

                    return (
                      <button
                        key={page.id}
                        data-palette-item
                        onClick={() => handleSelect(page.id)}
                        onMouseEnter={() => setSelectedIndex(globalIdx)}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors duration-100
                                   ${isSelected ? "bg-accent/10" : "hover:bg-surface-hover"}
                                   ${isActive ? "text-accent" : "text-text-secondary"}`}
                      >
                        <span className={`shrink-0 ${isSelected ? "text-accent" : "text-text-tertiary"}`}>
                          {page.icon}
                        </span>
                        <span className="flex-1 text-[13px] font-medium truncate">
                          {page.label}
                        </span>
                        {isActive && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-accent/10 text-accent font-medium">
                            active
                          </span>
                        )}
                        {page.shortcut && (
                          <kbd className="text-[10px] text-text-tertiary font-mono bg-surface px-1.5 py-0.5 rounded border border-border">
                            {page.shortcut}
                          </kbd>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>

          {/* Footer hint */}
          <div className="flex items-center gap-4 px-4 py-2.5 border-t border-border text-[10px] text-text-tertiary">
            <span className="flex items-center gap-1">
              <kbd className="bg-surface px-1 py-0.5 rounded border border-border font-mono">↑↓</kbd>
              navigate
            </span>
            <span className="flex items-center gap-1">
              <kbd className="bg-surface px-1 py-0.5 rounded border border-border font-mono">↵</kbd>
              open
            </span>
            <span className="flex items-center gap-1">
              <kbd className="bg-surface px-1 py-0.5 rounded border border-border font-mono">esc</kbd>
              close
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
