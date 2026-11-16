import React, { Suspense, useCallback, useContext, useEffect, useId, useRef, useState } from "react";
import { ActiveSubTabContext, PageActiveContext, useIsPageActive } from "./Layout";
import PageErrorBoundary from "./PageErrorBoundary";
import { useNavigationIntent } from "../hooks/useNavigationIntent";

export interface PivotTabItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string | number;
  subtitle?: string;
}

export interface PivotTabDefinition extends PivotTabItem {
  render: () => React.ReactNode;
}

export interface FluentPivotBarProps {
  ariaLabel: string;
  tabs: PivotTabItem[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  idPrefix?: string;
}

/**
 * Windows 11 Fluent Pivot tab bar with full WAI-ARIA tablist semantics
 * and roving tabindex keyboard navigation (ArrowLeft, ArrowRight, Home, End).
 */
export function FluentPivotBar({
  ariaLabel,
  tabs,
  activeTab,
  onSelectTab,
  idPrefix,
}: FluentPivotBarProps) {
  const generatedId = useId();
  const prefix = idPrefix ?? generatedId;
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeEntry = tabs.find((t) => t.id === activeTab);

  const focusAndSelect = useCallback(
    (index: number) => {
      const clamped = ((index % tabs.length) + tabs.length) % tabs.length;
      const target = tabs[clamped];
      if (!target) return;
      onSelectTab(target.id);
      tabRefs.current[clamped]?.focus();
    },
    [tabs, onSelectTab]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent, idx: number) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        focusAndSelect(idx + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        focusAndSelect(idx - 1);
      } else if (e.key === "Home") {
        e.preventDefault();
        focusAndSelect(0);
      } else if (e.key === "End") {
        e.preventDefault();
        focusAndSelect(tabs.length - 1);
      }
    },
    [focusAndSelect, tabs.length]
  );

  return (
    <div className="flex items-center justify-between gap-4 border-b border-border pb-0 mb-4 shrink-0">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="flex items-center gap-1 overflow-x-auto"
      >
        {tabs.map((tab, idx) => {
          const isSelected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={`${prefix}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={`${prefix}-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => onSelectTab(tab.id)}
              onKeyDown={(e) => handleKeyDown(e, idx)}
              className={`relative flex items-center gap-2 px-3.5 h-9 rounded-t-lg text-[12.5px] font-medium whitespace-nowrap transition-colors duration-150
                ${
                  isSelected
                    ? "text-text-primary font-semibold bg-surface/60"
                    : "text-text-secondary hover:text-text-primary hover:bg-surface/40"
                }`}
            >
              {tab.icon && (
                <span className={isSelected ? "text-accent" : "text-text-tertiary"}>
                  {tab.icon}
                </span>
              )}
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${
                    isSelected
                      ? "bg-accent/15 text-accent"
                      : "bg-surface-hover text-text-tertiary"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
              {/* Windows 11 Fluent Pivot bottom indicator */}
              <span
                aria-hidden="true"
                className={`absolute bottom-0 left-2.5 right-2.5 h-[2.5px] rounded-full transition-all duration-200 ${
                  isSelected ? "bg-accent opacity-100" : "bg-transparent opacity-0"
                }`}
              />
            </button>
          );
        })}
      </div>

      {activeEntry?.subtitle && (
        <span className="hidden lg:inline text-[11.5px] text-text-tertiary truncate max-w-[320px]">
          {activeEntry.subtitle}
        </span>
      )}
    </div>
  );
}

function HubSubViewFallback() {
  return (
    <div className="flex flex-col gap-3 p-2 animate-fade-in">
      <div className="h-8 w-44 shimmer" />
      <div className="h-56 shimmer" />
    </div>
  );
}

export interface FluentPivotHubProps {
  hubId: string;
  ariaLabel: string;
  tabs: PivotTabDefinition[];
  defaultTabId?: string;
}

/**
 * Cohesive Windows 11 Pivot Hub that lazy-mounts visited sub-views,
 * pauses background polling on inactive tabs via PageActiveContext,
 * and responds to contextual deep-link intents.
 */
export function FluentPivotHub({
  hubId,
  ariaLabel,
  tabs,
  defaultTabId,
}: FluentPivotHubProps) {
  const baseId = useId();
  const isHubActive = useIsPageActive();
  const { setActiveSubTab } = useContext(ActiveSubTabContext);
  const { intent } = useNavigationIntent();
  const lastNonceRef = useRef<number>(0);

  const initialTab = (() => {
    if (
      intent &&
      (!intent.targetPage || intent.targetPage === hubId) &&
      intent.tab &&
      tabs.some((t) => t.id === intent.tab)
    ) {
      return intent.tab;
    }
    return defaultTabId ?? tabs[0]?.id ?? "";
  })();

  const [activeTab, setActiveTab] = useState<string>(initialTab);
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set([initialTab]));

  const selectTab = useCallback((tabId: string) => {
    setActiveTab(tabId);
    setVisitedTabs((prev) => {
      if (prev.has(tabId)) return prev;
      const next = new Set(prev);
      next.add(tabId);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!intent || intent.nonce === lastNonceRef.current) return;
    if (intent.targetPage && intent.targetPage !== hubId) return;
    lastNonceRef.current = intent.nonce;
    if (intent.tab && tabs.some((t) => t.id === intent.tab)) {
      selectTab(intent.tab);
    }
  }, [intent, hubId, tabs, selectTab]);

  useEffect(() => {
    if (isHubActive && activeTab) {
      setActiveSubTab(activeTab, hubId);
    }
  }, [isHubActive, activeTab, hubId, setActiveSubTab]);

  return (
    <div className="flex flex-col flex-1 min-h-0 h-full">
      <FluentPivotBar
        idPrefix={baseId}
        ariaLabel={ariaLabel}
        tabs={tabs}
        activeTab={activeTab}
        onSelectTab={selectTab}
      />
      <div className="flex flex-col flex-1 min-h-0">
        {tabs.map((tab) => {
          if (!visitedTabs.has(tab.id)) return null;
          const isSelected = tab.id === activeTab;
          return (
            <div
              key={tab.id}
              id={`${baseId}-panel-${tab.id}`}
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${tab.id}`}
              hidden={!isSelected}
              className={isSelected ? "flex flex-col flex-1 min-h-0 animate-fade-in" : "hidden"}
            >
              <PageActiveContext.Provider value={isHubActive && isSelected}>
                <PageErrorBoundary resetKey={`${hubId}:${tab.id}:${activeTab}`}>
                  <Suspense fallback={<HubSubViewFallback />}>
                    {tab.render()}
                  </Suspense>
                </PageErrorBoundary>
              </PageActiveContext.Provider>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default FluentPivotBar;
