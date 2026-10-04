import { describe, it, expect, vi, beforeEach } from "vitest";
import { invokeTyped, AppError } from "./client";
import { invoke } from "@tauri-apps/api/core";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

describe("invokeTyped client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("resolves successfully when command succeeds", async () => {
    vi.mocked(invoke).mockResolvedValueOnce({ status: "ok", data: 42 });

    const result = await invokeTyped<{ status: string; data: number }>("test_cmd", { foo: "bar" });
    expect(result).toEqual({ status: "ok", data: 42 });
    expect(invoke).toHaveBeenCalledWith("test_cmd", { foo: "bar" });
  });

  it("wraps string errors into AppError", async () => {
    vi.mocked(invoke).mockRejectedValueOnce("Access denied to registry");

    try {
      await invokeTyped("test_cmd");
      expect.unreachable("Should have thrown");
    } catch (err: unknown) {
      expect(err).toBeInstanceOf(AppError);
      const appErr = err as AppError;
      expect(appErr.message).toBe("Access denied to registry");
      expect(appErr.command).toBe("test_cmd");
    }
  });

  it("times out if command takes longer than timeoutMs", async () => {
    vi.mocked(invoke).mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve("done"), 100))
    );

    await expect(invokeTyped("slow_cmd", undefined, { timeoutMs: 20 })).rejects.toThrowError(
      'Command "slow_cmd" timed out after 0.02s'
    );
  });
});
