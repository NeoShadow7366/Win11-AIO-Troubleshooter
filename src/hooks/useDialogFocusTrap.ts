import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

/**
 * Tracks active modal containers in mount order so stacked dialogs
 * (e.g. a ConfirmDialog opened above a drawer/modal) only trap Tab
 * and handle Escape on the topmost active dialog.
 */
const activeTrapStack: HTMLElement[] = [];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => {
    if (el.hasAttribute("disabled") || el.getAttribute("aria-hidden") === "true" || el.tabIndex === -1) {
      return false;
    }
    if (el.closest("[hidden], [inert]")) {
      return false;
    }
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      const style = window.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden") {
        return false;
      }
    }
    return true;
  });
}

export interface DialogFocusTrapOptions {
  /** Invoked when Escape is pressed while this dialog is the topmost modal. */
  onClose?: () => void;
  /** Optional ref to receive initial focus instead of the first focusable element. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Restore focus to the previously focused element on close/unmount (default: true). */
  restoreFocus?: boolean;
}

/**
 * Accessible WCAG 2.2 AA modal focus trap with stacked-dialog support,
 * Escape-to-close handling, and automatic focus restoration.
 */
export function useDialogFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  open: boolean,
  options?: DialogFocusTrapOptions,
): void {
  const onClose = options?.onClose;
  const initialFocusRef = options?.initialFocusRef;
  const restoreFocus = options?.restoreFocus ?? true;

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Keep latest onClose without re-running focus initialization on callback identity changes.
  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;

    const previousActiveElement =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;

    activeTrapStack.push(container);

    // Move initial focus inside the dialog if not already within it
    const targetInitial = initialFocusRef?.current;
    if (targetInitial && !targetInitial.hasAttribute("disabled")) {
      targetInitial.focus();
    } else if (!container.contains(document.activeElement)) {
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!container.hasAttribute("tabindex")) {
          container.setAttribute("tabindex", "-1");
        }
        container.focus();
      }
    }

    return () => {
      const idx = activeTrapStack.lastIndexOf(container);
      if (idx !== -1) {
        activeTrapStack.splice(idx, 1);
      }
      if (
        restoreFocus &&
        previousActiveElement &&
        typeof previousActiveElement.focus === "function" &&
        document.contains(previousActiveElement)
      ) {
        previousActiveElement.focus();
      }
    };
  }, [open, containerRef, initialFocusRef, restoreFocus]);

  useEffect(() => {
    if (!open) return;
    const container = containerRef.current;
    if (!container) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeTrapStack[activeTrapStack.length - 1] !== container) return;
      if (e.defaultPrevented) return;

      if (e.key === "Escape") {
        if (onCloseRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (e.key !== "Tab") return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (!active || !focusables.includes(active) || active === first) {
          e.preventDefault();
          last.focus();
        }
      } else {
        if (!active || !focusables.includes(active) || active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, containerRef]);
}
