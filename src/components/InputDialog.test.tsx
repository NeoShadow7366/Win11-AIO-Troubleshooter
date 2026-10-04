import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import InputDialog from "./InputDialog";

describe("InputDialog component", () => {
  it("does not render when open is false", () => {
    const { container } = render(
      <InputDialog
        open={false}
        title="Edit Host"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders with title, default value, and action buttons when open is true", () => {
    render(
      <InputDialog
        open={true}
        title="Edit Variable"
        message="Enter the new environment variable value:"
        placeholder="test-placeholder"
        defaultValue="test-value"
        confirmLabel="Save"
        cancelLabel="Discard"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText("Edit Variable")).toBeInTheDocument();
    expect(screen.getByText("Enter the new environment variable value:")).toBeInTheDocument();
    const input = screen.getByRole("textbox") as HTMLInputElement;
    expect(input.value).toBe("test-value");
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Discard" })).toBeInTheDocument();
  });

  it("submits typed value when confirm button is clicked", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <InputDialog
        open={true}
        title="Rename Item"
        defaultValue="Original"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Updated Name" } });
    fireEvent.click(screen.getByRole("button", { name: "OK" }));

    expect(onConfirm).toHaveBeenCalledWith("Updated Name");
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("submits on Enter keypress and cancels on Escape keypress", () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();

    render(
      <InputDialog
        open={true}
        title="Quick Input"
        defaultValue="Value"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    );

    const input = screen.getByRole("textbox");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onConfirm).toHaveBeenCalledWith("Value");

    fireEvent.keyDown(input, { key: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
