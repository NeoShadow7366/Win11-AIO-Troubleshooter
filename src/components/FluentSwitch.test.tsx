import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import FluentSwitch from "./FluentSwitch";

describe("FluentSwitch", () => {
  it("renders role=switch with aria-checked and toggles state on click", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <FluentSwitch checked={false} onChange={onChange} ariaLabel="Enable telemetry" />,
    );

    const toggle = screen.getByRole("switch", { name: "Enable telemetry" });
    expect(toggle).toHaveAttribute("aria-checked", "false");

    fireEvent.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);

    rerender(<FluentSwitch checked={true} onChange={onChange} ariaLabel="Enable telemetry" />);
    expect(toggle).toHaveAttribute("aria-checked", "true");
  });

  it("respects disabled and stopPropagation", () => {
    const onChange = vi.fn();
    const onRowClick = vi.fn();

    render(
      <div onClick={onRowClick}>
        <FluentSwitch
          checked={true}
          onChange={onChange}
          disabled
          stopPropagation
          ariaLabel="Locked switch"
        />
      </div>,
    );

    const toggle = screen.getByRole("switch", { name: "Locked switch" });
    fireEvent.click(toggle);

    expect(onChange).not.toHaveBeenCalled();
    expect(onRowClick).not.toHaveBeenCalled();
  });
});
