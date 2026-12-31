import { useEffect, useId, useRef, useState } from "react";
import { Edit3, X } from "lucide-react";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";

interface InputDialogProps {
  open: boolean;
  title: string;
  message?: string;
  placeholder?: string;
  defaultValue?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** If true, the input is optional — confirm is always enabled */
  optional?: boolean;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}

/**
 * A native-feeling modal input dialog for desktop apps.
 * Replaces browser `prompt()` calls for in-app text input.
 */
export default function InputDialog({
  open,
  title,
  message,
  placeholder = "",
  defaultValue = "",
  confirmLabel = "OK",
  cancelLabel = "Cancel",
  optional = false,
  onConfirm,
  onCancel,
}: InputDialogProps) {
  const [value, setValue] = useState(defaultValue);
  const dialogRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const messageId = useId();

  useDialogFocusTrap(dialogRef, open, {
    onClose: onCancel,
    initialFocusRef: inputRef,
  });

  // Reset value when dialog opens
  useEffect(() => {
    if (open) {
      setValue(defaultValue);
    }
  }, [open, defaultValue]);

  if (!open) return null;

  const canConfirm = optional || value.trim().length > 0;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && canConfirm) {
      e.preventDefault();
      onConfirm(value.trim());
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={message ? messageId : undefined}
        className="glass-panel-strong w-[420px] max-w-[92vw] p-5 flex flex-col gap-4 animate-slide-up"
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-9 h-9 rounded-full bg-accent/15">
              <Edit3 className="w-4.5 h-4.5 text-accent" />
            </div>
            <h3 id={titleId} className="text-[14px] font-semibold text-text-primary/90">{title}</h3>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onCancel}
            className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Message */}
        {message && (
          <p id={messageId} className="text-[13px] text-text-secondary leading-relaxed -mt-1">{message}</p>
        )}

        {/* Input */}
        <input
          ref={inputRef}
          type="text"
          aria-labelledby={titleId}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          className="w-full h-9 px-3 rounded-lg bg-surface border border-border text-[13px]
                     text-text-primary placeholder-text-tertiary
                     focus:outline-none focus:border-accent/50 focus:ring-1 focus:ring-accent/20
                     transition-all duration-150"
        />

        {/* Actions */}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-surface text-text-secondary
                       hover:bg-surface-hover transition-colors duration-200 border border-border"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={() => onConfirm(value.trim())}
            disabled={!canConfirm}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium
                       bg-accent/90 hover:bg-accent text-on-accent
                       transition-colors duration-200 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
