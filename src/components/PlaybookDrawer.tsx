import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Loader2,
  Lock,
  PanelRightClose,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import type { DiagnosedIssue, SolutionAction } from "../types";
import type { NavigationIntentInput } from "../hooks/useNavigationIntent";

const PLAYBOOK_STORAGE_KEY = "aio-active-playbook";
const PLAYBOOK_OPEN_STORAGE_KEY = "aio-playbook-drawer-open";
const BALANCED_POWER_PLAN_GUID = "381b4222-f694-41f0-9685-ff5bb260df2e";

export interface PlaybookWorkflowStepInput {
  label: string;
  detail: string;
  page: string;
  intent?: NavigationIntentInput;
}

export interface PlaybookWorkflowInput {
  id: string;
  title: string;
  subtitle: string;
  steps: PlaybookWorkflowStepInput[];
}

interface StoredPlaybookStep {
  id: string;
  label: string;
  detail: string;
  completed: boolean;
  requiresAdmin?: boolean;
  solutionAction?: SolutionAction;
  workflowNav?: {
    page: string;
    intent?: NavigationIntentInput;
  };
}

interface StoredPlaybook {
  id: string;
  title: string;
  subtitle: string;
  evidence?: string[];
  steps: StoredPlaybookStep[];
}

export interface PlaybookStep {
  id: string;
  label: string;
  detail: string;
  completed: boolean;
  requiresAdmin?: boolean;
  isDirectFix?: boolean;
  onRun: () => void | Promise<void>;
}

export interface ActivePlaybook {
  id: string;
  title: string;
  subtitle: string;
  evidence?: string[];
  steps: PlaybookStep[];
}

export interface PlaybookContextValue {
  playbook: ActivePlaybook | null;
  isOpen: boolean;
  busyStepId: string | null;
  setIsOpen: (open: boolean) => void;
  toggleDrawer: () => void;
  closeDrawer: () => void;
  pinIssue: (issue: DiagnosedIssue) => void;
  pinWorkflow: (workflow: PlaybookWorkflowInput) => void;
  pinPlaybook: (source: DiagnosedIssue | PlaybookWorkflowInput) => void;
  toggleStep: (stepId: string) => void;
  markResolved: () => void;
}

const DEFAULT_PLAYBOOK_CONTEXT: PlaybookContextValue = {
  playbook: null,
  isOpen: false,
  busyStepId: null,
  setIsOpen: () => {},
  toggleDrawer: () => {},
  closeDrawer: () => {},
  pinIssue: () => {},
  pinWorkflow: () => {},
  pinPlaybook: () => {},
  toggleStep: () => {},
  markResolved: () => {},
};

export const PlaybookContext = createContext<PlaybookContextValue>(DEFAULT_PLAYBOOK_CONTEXT);

export function usePlaybook(): PlaybookContextValue {
  return useContext(PlaybookContext);
}

function loadStoredPlaybook(): StoredPlaybook | null {
  try {
    const raw = sessionStorage.getItem(PLAYBOOK_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredPlaybook;
    if (
      parsed &&
      typeof parsed.id === "string" &&
      typeof parsed.title === "string" &&
      Array.isArray(parsed.steps)
    ) {
      return parsed;
    }
  } catch {
    // sessionStorage unavailable or malformed JSON
  }
  return null;
}

function loadStoredDrawerOpen(hasPlaybook: boolean): boolean {
  if (!hasPlaybook) return false;
  try {
    const raw = sessionStorage.getItem(PLAYBOOK_OPEN_STORAGE_KEY);
    if (raw === null) return true;
    return raw === "true";
  } catch {
    return true;
  }
}

function saveStoredPlaybook(playbook: StoredPlaybook | null): void {
  try {
    if (playbook) {
      sessionStorage.setItem(PLAYBOOK_STORAGE_KEY, JSON.stringify(playbook));
    } else {
      sessionStorage.removeItem(PLAYBOOK_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota / security errors
  }
}

function saveStoredDrawerOpen(isOpen: boolean): void {
  try {
    sessionStorage.setItem(PLAYBOOK_OPEN_STORAGE_KEY, String(isOpen));
  } catch {
    // Ignore storage errors
  }
}

interface PlaybookProviderProps {
  children: React.ReactNode;
  onNavigate?: (page: string, intent?: NavigationIntentInput) => void;
  isAdmin?: boolean;
  promptAdmin?: () => void;
}

export function PlaybookProvider({
  children,
  onNavigate,
  isAdmin = false,
  promptAdmin,
}: PlaybookProviderProps) {
  const { showToast } = useToast();
  const [stored, setStored] = useState<StoredPlaybook | null>(() => loadStoredPlaybook());
  const [isOpen, setIsOpenState] = useState<boolean>(() =>
    loadStoredDrawerOpen(loadStoredPlaybook() !== null)
  );
  const [busyStepId, setBusyStepId] = useState<string | null>(null);

  const setIsOpen = useCallback((next: boolean) => {
    setIsOpenState(next);
    saveStoredDrawerOpen(next);
  }, []);

  const toggleDrawer = useCallback(() => {
    setIsOpenState((prev) => {
      const next = !prev;
      saveStoredDrawerOpen(next);
      return next;
    });
  }, []);

  const closeDrawer = useCallback(() => {
    setIsOpen(false);
  }, [setIsOpen]);

  const pinIssue = useCallback(
    (issue: DiagnosedIssue) => {
      const next: StoredPlaybook = {
        id: issue.id,
        title: issue.title,
        subtitle: `${issue.category} · ${issue.confidence} Confidence`,
        evidence: issue.evidence.length > 0 ? issue.evidence : undefined,
        steps: issue.solutions.map((sol) => ({
          id: sol.id,
          label: sol.title,
          detail: `${sol.description} (${sol.estimated_time})`,
          completed: false,
          requiresAdmin: sol.requires_admin,
          solutionAction: sol.action,
        })),
      };
      setStored(next);
      saveStoredPlaybook(next);
      setIsOpen(true);
    },
    [setIsOpen]
  );

  const pinWorkflow = useCallback(
    (workflow: PlaybookWorkflowInput) => {
      const next: StoredPlaybook = {
        id: workflow.id,
        title: workflow.title,
        subtitle: workflow.subtitle,
        steps: workflow.steps.map((step, idx) => ({
          id: `${workflow.id}-step-${idx + 1}`,
          label: step.label,
          detail: step.detail,
          completed: false,
          workflowNav: {
            page: step.page,
            intent: step.intent,
          },
        })),
      };
      setStored(next);
      saveStoredPlaybook(next);
      setIsOpen(true);
    },
    [setIsOpen]
  );

  const pinPlaybook = useCallback(
    (source: DiagnosedIssue | PlaybookWorkflowInput) => {
      if ("steps" in source) {
        pinWorkflow(source);
      } else {
        pinIssue(source);
      }
    },
    [pinIssue, pinWorkflow]
  );

  const toggleStep = useCallback((stepId: string) => {
    setStored((prev) => {
      if (!prev) return null;
      const next: StoredPlaybook = {
        ...prev,
        steps: prev.steps.map((s) =>
          s.id === stepId ? { ...s, completed: !s.completed } : s
        ),
      };
      saveStoredPlaybook(next);
      return next;
    });
  }, []);

  const markStepCompleted = useCallback((stepId: string) => {
    setStored((prev) => {
      if (!prev) return null;
      const next: StoredPlaybook = {
        ...prev,
        steps: prev.steps.map((s) =>
          s.id === stepId ? { ...s, completed: true } : s
        ),
      };
      saveStoredPlaybook(next);
      return next;
    });
  }, []);

  const executeStoredStep = useCallback(
    async (step: StoredPlaybookStep) => {
      if (step.requiresAdmin && !isAdmin) {
        promptAdmin?.();
        return;
      }

      if (step.workflowNav) {
        if (step.workflowNav.intent) {
          onNavigate?.(step.workflowNav.page, step.workflowNav.intent);
        } else {
          onNavigate?.(step.workflowNav.page);
        }
        return;
      }

      const act = step.solutionAction;
      if (!act) return;

      if (act.kind === "navigate") {
        onNavigate?.(act.page, {
          tab: act.tab,
          query: act.query,
          severity: act.severity,
        });
        return;
      }

      if (act.kind === "run_cli_tool") {
        onNavigate?.("quicktools", {
          tab: "quicktools",
          toolId: act.tool_id,
          query: act.tool_id,
        });
        return;
      }

      setBusyStepId(step.id);
      try {
        if (act.kind === "fix_dump_config") {
          const msg = await api.diagnostics.repairCrashDumpConfig();
          showToast(msg || "Crash dump configuration repaired", "success");
        } else if (act.kind === "start_service") {
          await api.services.startService(act.service_name);
          showToast(`Started service "${act.service_name}"`, "success");
        } else if (act.kind === "set_power_balanced") {
          await api.system.setActivePowerPlan(BALANCED_POWER_PLAN_GUID);
          showToast("Switched active power plan to Balanced", "success");
        }
        markStepCompleted(step.id);
      } catch (err) {
        showToast(
          `Action failed: ${err instanceof Error ? err.message : String(err)}`,
          "error"
        );
      } finally {
        setBusyStepId(null);
      }
    },
    [isAdmin, markStepCompleted, onNavigate, promptAdmin, showToast]
  );

  const markResolved = useCallback(() => {
    setStored(null);
    saveStoredPlaybook(null);
    setIsOpenState(false);
    try {
      sessionStorage.removeItem(PLAYBOOK_OPEN_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    showToast("Investigation playbook marked as resolved", "success");
  }, [showToast]);

  const playbook = useMemo<ActivePlaybook | null>(() => {
    if (!stored) return null;
    return {
      id: stored.id,
      title: stored.title,
      subtitle: stored.subtitle,
      evidence: stored.evidence,
      steps: stored.steps.map((step) => {
        const isDirectFix = Boolean(
          step.solutionAction &&
            step.solutionAction.kind !== "navigate" &&
            step.solutionAction.kind !== "run_cli_tool"
        );
        return {
          id: step.id,
          label: step.label,
          detail: step.detail,
          completed: step.completed,
          requiresAdmin: step.requiresAdmin,
          isDirectFix,
          onRun: () => executeStoredStep(step),
        };
      }),
    };
  }, [stored, executeStoredStep]);

  const contextValue = useMemo<PlaybookContextValue>(
    () => ({
      playbook,
      isOpen,
      busyStepId,
      setIsOpen,
      toggleDrawer,
      closeDrawer,
      pinIssue,
      pinWorkflow,
      pinPlaybook,
      toggleStep,
      markResolved,
    }),
    [
      playbook,
      isOpen,
      busyStepId,
      setIsOpen,
      toggleDrawer,
      closeDrawer,
      pinIssue,
      pinWorkflow,
      pinPlaybook,
      toggleStep,
      markResolved,
    ]
  );

  return (
    <PlaybookContext.Provider value={contextValue}>
      {children}
    </PlaybookContext.Provider>
  );
}

export function PlaybookDrawer() {
  const { playbook, isOpen, busyStepId, closeDrawer, toggleStep, markResolved } =
    usePlaybook();

  useEffect(() => {
    if (!isOpen || !playbook) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      closeDrawer();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, playbook, closeDrawer]);

  if (!playbook || !isOpen) return null;

  const completedCount = playbook.steps.filter((s) => s.completed).length;
  const totalCount = playbook.steps.length;
  const progressPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return (
    <aside
      aria-label="Investigation Playbook"
      className="w-[340px] max-w-[90vw] border-l border-border bg-surface/95 backdrop-blur-md shrink-0 flex flex-col min-h-0 animate-fade-in
                 max-xl:fixed max-xl:right-0 max-xl:top-[36px] max-xl:bottom-0 max-xl:z-40 max-xl:shadow-2xl max-xl:bg-bg-base/95"
    >
      {/* Drawer Header */}
      <div className="flex items-center justify-between gap-2 px-4 h-12 border-b border-border shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center justify-center w-6 h-6 rounded-md bg-accent/15 text-accent shrink-0">
            <ClipboardList className="w-3.5 h-3.5" />
          </div>
          <span className="text-[12.5px] font-semibold text-text-primary truncate">
            Investigation Playbook
          </span>
          {totalCount > 0 && (
            <span className="text-[10.5px] font-mono px-1.5 py-0.5 rounded-full bg-accent/15 text-accent shrink-0">
              {completedCount}/{totalCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={closeDrawer}
            title="Minimize playbook (Escape)"
            aria-label="Minimize playbook"
            className="flex items-center justify-center w-6 h-6 rounded-md text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-colors"
          >
            <PanelRightClose className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={closeDrawer}
            title="Close playbook drawer"
            aria-label="Close playbook drawer"
            className="flex items-center justify-center w-6 h-6 rounded-md text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3.5">
        {/* Title & Progress */}
        <div className="rounded-xl bg-bg-base/70 border border-border p-3">
          <div className="flex items-start gap-2">
            <Sparkles className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <h3 className="text-[13px] font-semibold text-text-primary leading-snug">
                {playbook.title}
              </h3>
              <p className="text-[11px] text-text-tertiary mt-0.5 leading-relaxed">
                {playbook.subtitle}
              </p>
            </div>
          </div>

          {totalCount > 0 && (
            <div className="mt-3">
              <div className="flex items-center justify-between text-[10.5px] text-text-tertiary mb-1">
                <span>Checklist Progress</span>
                <span className="font-mono">{progressPct}%</span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={progressPct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Playbook step completion"
                className="h-1.5 w-full rounded-full bg-surface-hover overflow-hidden"
              >
                <div
                  className="h-full bg-accent transition-all duration-200 rounded-full"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Captured Evidence */}
        {playbook.evidence && playbook.evidence.length > 0 && (
          <div className="rounded-xl bg-bg-base/50 border border-border/80 p-3">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-text-tertiary block mb-1.5">
              Captured Evidence
            </span>
            <ul className="space-y-1">
              {playbook.evidence.map((ev, idx) => (
                <li
                  key={idx}
                  className="text-[11px] text-text-secondary leading-snug flex items-start gap-1.5"
                >
                  <span className="text-accent font-bold shrink-0">•</span>
                  <span className="break-words">{ev}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Actionable Steps */}
        <div className="flex flex-col gap-2">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-text-tertiary">
            Remediation Steps
          </span>
          {playbook.steps.length === 0 ? (
            <p className="text-[11.5px] text-text-tertiary italic">
              No manual remediation steps required.
            </p>
          ) : (
            playbook.steps.map((step, idx) => {
              const isBusy = busyStepId === step.id;
              return (
                <div
                  key={step.id}
                  className={`rounded-xl border p-2.5 transition-all ${
                    step.completed
                      ? "bg-success/5 border-success/25"
                      : "bg-bg-base/70 border-border hover:border-accent/30"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={step.completed}
                      onChange={() => toggleStep(step.id)}
                      aria-label={`Mark step ${idx + 1} (${step.label}) completed`}
                      className="mt-0.5 h-3.5 w-3.5 rounded border-border accent-[var(--color-accent)] cursor-pointer shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`text-[12px] font-semibold leading-snug ${
                            step.completed
                              ? "line-through text-text-tertiary"
                              : "text-text-primary"
                          }`}
                        >
                          {idx + 1}. {step.label}
                        </span>
                        {step.requiresAdmin && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[9.5px] font-medium bg-warning/15 text-warning shrink-0">
                            <Lock className="w-2.5 h-2.5" />
                            Admin
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-text-tertiary mt-0.5 leading-snug">
                        {step.detail}
                      </p>
                      <div className="mt-2 flex items-center justify-end">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => step.onRun()}
                          className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-md text-[11px] font-medium transition-all disabled:opacity-60 ${
                            step.isDirectFix
                              ? "bg-accent text-on-accent hover:bg-accent/90"
                              : "bg-surface border border-border text-text-secondary hover:text-accent hover:border-accent/40"
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : step.isDirectFix ? (
                            <>
                              <Wrench className="w-3 h-3" />
                              <span>Run Fix</span>
                            </>
                          ) : (
                            <>
                              <span>Open</span>
                              <ArrowRight className="w-3 h-3" />
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="p-3.5 border-t border-border bg-bg-base/40 shrink-0 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={closeDrawer}
          className="h-8 px-3 rounded-lg text-[11.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
        >
          Minimize
        </button>
        <button
          type="button"
          onClick={markResolved}
          className="flex-1 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold bg-accent text-on-accent hover:bg-accent/90 transition-colors"
        >
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Mark Resolved</span>
        </button>
      </div>
    </aside>
  );
}

export default PlaybookDrawer;
