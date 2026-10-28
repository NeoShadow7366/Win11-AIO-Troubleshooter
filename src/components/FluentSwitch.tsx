import type { MouseEvent } from "react";

export interface FluentSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  title?: string;
  size?: "sm" | "md";
  stopPropagation?: boolean;
  className?: string;
}

/**
 * Standardized Windows 11 Fluent Design toggle switch (`role="switch"`).
 * Uses semantic theme tokens for crisp visibility in both Dark and Light modes.
 */
export default function FluentSwitch({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  ariaLabelledBy,
  title,
  size = "md",
  stopPropagation = false,
  className = "",
}: FluentSwitchProps) {
  const isSmall = size === "sm";

  const handleClick = (e: MouseEvent<HTMLButtonElement>) => {
    if (stopPropagation) {
      e.stopPropagation();
    }
    if (!disabled) {
      onChange(!checked);
    }
  };

  const buttonEl = (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledBy}
      title={title}
      disabled={disabled}
      onClick={handleClick}
      className={`relative inline-flex items-center shrink-0 rounded-full border transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
        isSmall ? "w-8 h-[18px]" : "w-10 h-5"
      } ${
        checked
          ? "bg-accent border-accent"
          : "bg-track border-border-hover hover:border-text-secondary"
      } ${disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer"} ${className}`}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none inline-block rounded-full shadow-sm transition-transform duration-150 ${
          isSmall ? "w-3 h-3" : "w-3.5 h-3.5"
        } ${
          checked
            ? `${isSmall ? "translate-x-[15px]" : "translate-x-[20px]"} bg-on-accent`
            : "translate-x-[2px] bg-text-secondary"
        }`}
      />
    </button>
  );

  if (stopPropagation) {
    return (
      <span className="inline-flex shrink-0" onClick={(e) => e.stopPropagation()}>
        {buttonEl}
      </span>
    );
  }

  return buttonEl;
}
