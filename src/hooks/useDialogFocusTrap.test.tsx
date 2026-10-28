import { useRef, useState } from "react";
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useDialogFocusTrap } from "./useDialogFocusTrap";

function TrapHarness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  const [nestedOpen, setNestedOpen] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nestedRef = useRef<HTMLDivElement>(null);
  const preferredRef = useRef<HTMLButtonElement>(null);

  useDialogFocusTrap(dialogRef, open, {
    onClose: () => {
      onClose?.();
      setOpen(false);
    },
    initialFocusRef: preferredRef,
  });

  useDialogFocusTrap(nestedRef, nestedOpen, {
    onClose: () => setNestedOpen(false),
  });

  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>
        Open Modal
      </button>

      {open && (
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Primary Dialog">
          <button type="button">First Action</button>
          <button ref={preferredRef} type="button">
            Preferred Cancel
          </button>
          <button type="button" onClick={() => setNestedOpen(true)}>
            Last Action
          </button>
        </div>
      )}

      {nestedOpen && (
        <div ref={nestedRef} role="dialog" aria-modal="true" aria-label="Nested Dialog">
          <button type="button">Nested Action</button>
        </div>
      )}
    </div>
  );
}

describe("useDialogFocusTrap", () => {
  it("focuses initialFocusRef on open, wraps Tab/Shift+Tab, and restores trigger focus on Escape", () => {
    const onClose = vi.fn();
    render(<TrapHarness onClose={onClose} />);

    const trigger = screen.getByRole("button", { name: "Open Modal" });
    trigger.focus();
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);

    const first = screen.getByRole("button", { name: "First Action" });
    const preferred = screen.getByRole("button", { name: "Preferred Cancel" });
    const last = screen.getByRole("button", { name: "Last Action" });

    expect(preferred).toHaveFocus();

    // Tab from last wraps to first
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(first).toHaveFocus();

    // Shift+Tab from first wraps to last
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();

    // Escape closes and restores focus to trigger
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("dialog", { name: "Primary Dialog" })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("isolates Escape to the topmost stacked modal without closing parent dialog", () => {
    render(<TrapHarness />);

    fireEvent.click(screen.getByRole("button", { name: "Open Modal" }));
    fireEvent.click(screen.getByRole("button", { name: "Last Action" }));

    expect(screen.getByRole("dialog", { name: "Nested Dialog" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nested Action" })).toHaveFocus();

    // First Escape closes only Nested Dialog
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Nested Dialog" })).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Primary Dialog" })).toBeInTheDocument();

    // Second Escape closes Primary Dialog
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Primary Dialog" })).not.toBeInTheDocument();
  });

  it("wraps Tab inside dialog when the focused button becomes disabled mid-action", () => {
    function DisablingHarness() {
      const [submitting, setSubmitting] = useState(false);
      const dialogRef = useRef<HTMLDivElement>(null);
      useDialogFocusTrap(dialogRef, true);
      return (
        <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Submitting Dialog">
          <button type="button">Cancel</button>
          <button type="button" disabled={submitting} onClick={() => setSubmitting(true)}>
            Submit
          </button>
        </div>
      );
    }

    render(<DisablingHarness />);
    const submitBtn = screen.getByRole("button", { name: "Submit" });
    submitBtn.focus();
    fireEvent.click(submitBtn);
    expect(submitBtn).toBeDisabled();

    fireEvent.keyDown(document, { key: "Tab" });
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });
});
