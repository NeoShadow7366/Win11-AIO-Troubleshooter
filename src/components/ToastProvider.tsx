import { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo } from "react";
import { X, CheckCircle2, AlertTriangle, AlertCircle, Info } from "lucide-react";

/* ─── Types ─── */
type ToastType = "success" | "error" | "warning" | "info";

interface Toast {
  id: number;
  message: string;
  type: ToastType;
  exiting: boolean;
}

interface ToastContextType {
  showToast: (message: string, type?: ToastType) => void;
}

const ToastContext = createContext<ToastContextType>({
  showToast: () => {},
});

export function useToast() {
  return useContext(ToastContext);
}

/* ─── Config ─── */
const MAX_TOASTS = 3;
const AUTO_DISMISS_MS = 4000;
const EXIT_DURATION_MS = 200;

const TOAST_STYLES: Record<ToastType, { bg: string; border: string; icon: string; text: string }> = {
  success: {
    bg: "bg-success/10",
    border: "border-success/25",
    icon: "text-success",
    text: "text-success/90",
  },
  error: {
    bg: "bg-danger/10",
    border: "border-danger/25",
    icon: "text-danger",
    text: "text-danger/90",
  },
  warning: {
    bg: "bg-warning/10",
    border: "border-warning/25",
    icon: "text-warning",
    text: "text-warning/90",
  },
  info: {
    bg: "bg-accent/10",
    border: "border-accent/25",
    icon: "text-accent",
    text: "text-accent/90",
  },
};

const TOAST_ICONS: Record<ToastType, React.ReactNode> = {
  success: <CheckCircle2 className="w-4 h-4" />,
  error: <AlertCircle className="w-4 h-4" />,
  warning: <AlertTriangle className="w-4 h-4" />,
  info: <Info className="w-4 h-4" />,
};

/* ─── Provider ─── */
interface ToastTimerEntry {
  timerId: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
  paused: boolean;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef<Map<number, ToastTimerEntry>>(new Map());
  const exitTimersRef = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = timersRef.current;
    const exitTimers = exitTimersRef.current;
    return () => {
      timers.forEach((entry) => {
        if (entry.timerId) clearTimeout(entry.timerId);
      });
      timers.clear();
      exitTimers.forEach((timerId) => clearTimeout(timerId));
      exitTimers.clear();
    };
  }, []);

  const dismissToast = useCallback((id: number) => {
    const entry = timersRef.current.get(id);
    if (entry?.timerId) {
      clearTimeout(entry.timerId);
    }
    timersRef.current.delete(id);

    setToasts((prev) =>
      prev.map((t) => (t.id === id ? { ...t, exiting: true } : t))
    );
    if (!exitTimersRef.current.has(id)) {
      const exitId = setTimeout(() => {
        exitTimersRef.current.delete(id);
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, EXIT_DURATION_MS);
      exitTimersRef.current.set(id, exitId);
    }
  }, []);

  const pauseToast = useCallback((id: number) => {
    const entry = timersRef.current.get(id);
    if (!entry || entry.paused) return;
    if (entry.timerId) {
      clearTimeout(entry.timerId);
    }
    const elapsed = Date.now() - entry.startedAt;
    entry.remaining = Math.max(800, entry.remaining - elapsed);
    entry.paused = true;
    entry.timerId = null;
  }, []);

  const resumeToast = useCallback(
    (id: number) => {
      const entry = timersRef.current.get(id);
      if (!entry || !entry.paused) return;
      entry.paused = false;
      entry.startedAt = Date.now();
      entry.timerId = setTimeout(() => dismissToast(id), entry.remaining);
    },
    [dismissToast]
  );

  const showToast = useCallback(
    (message: string, type: ToastType = "info") => {
      // Evict oldest active non-exiting toasts synchronously before adding new one
      while (timersRef.current.size >= MAX_TOASTS) {
        const oldestActiveId = timersRef.current.keys().next().value;
        if (oldestActiveId === undefined) break;
        dismissToast(oldestActiveId);
      }

      const id = ++idRef.current;
      const newToast: Toast = { id, message, type, exiting: false };

      setToasts((prev) => [...prev, newToast]);

      // Auto-dismiss (pausable on hover/focus)
      const timerId = setTimeout(() => dismissToast(id), AUTO_DISMISS_MS);
      timersRef.current.set(id, {
        timerId,
        remaining: AUTO_DISMISS_MS,
        startedAt: Date.now(),
        paused: false,
      });
    },
    [dismissToast]
  );

  const contextValue = useMemo(() => ({ showToast }), [showToast]);

  return (
    <ToastContext.Provider value={contextValue}>
      {children}

      {/* Toast Container */}
      <div
        id="toast-container"
        role="region"
        aria-label="Notifications"
        className="fixed bottom-4 right-4 z-[100] flex flex-col gap-2 pointer-events-none"
        style={{ maxWidth: "380px" }}
      >
        {toasts.map((toast) => {
          const styles = TOAST_STYLES[toast.type];
          const isAlert = toast.type === "error" || toast.type === "warning";
          return (
            <div
              key={toast.id}
              role={isAlert ? "alert" : "status"}
              aria-live={toast.type === "error" ? "assertive" : "polite"}
              aria-atomic="true"
              onMouseEnter={() => pauseToast(toast.id)}
              onMouseLeave={() => resumeToast(toast.id)}
              onFocus={() => pauseToast(toast.id)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  resumeToast(toast.id);
                }
              }}
              className={`pointer-events-auto rounded-xl bg-bg-base/95 backdrop-blur-xl border
                         shadow-lg shadow-black/20 overflow-hidden ${styles.border}
                         ${toast.exiting ? "toast-exit" : "toast-enter"}`}
            >
              <div className={`flex items-start gap-3 px-4 py-3 ${styles.bg}`}>
                <span aria-hidden="true" className={`${styles.icon} shrink-0 mt-0.5`}>
                  {TOAST_ICONS[toast.type]}
                </span>
                <p className={`text-[13px] leading-relaxed flex-1 ${styles.text}`}>
                  {toast.message}
                </p>
                <button
                  type="button"
                  aria-label="Dismiss notification"
                  onClick={() => dismissToast(toast.id)}
                  className="shrink-0 flex items-center justify-center w-5 h-5 rounded
                             text-text-tertiary hover:text-text-secondary hover:bg-surface-hover
                             transition-all duration-150 mt-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
