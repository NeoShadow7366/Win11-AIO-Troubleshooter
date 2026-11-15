import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  invokeTyped,
  AppError,
  TIMEOUT_FAST_MS,
  TIMEOUT_DEFAULT_MS,
  TIMEOUT_HEAVY_MS,
  TIMEOUT_EXTENDED_MS,
  TIMEOUT_UNBOUNDED_MS,
} from "./client";
import { processesApi } from "./processes";
import { eventsApi } from "./events";
import { systemApi } from "./system";
import { diagnosticsApi } from "./diagnostics";
import { maintenanceApi } from "./maintenance";
import { Channel, invoke } from "@tauri-apps/api/core";
import type { CliOutput } from "../types";

vi.mock("@tauri-apps/api/core", () => ({
  Channel: class MockChannel {
    id = 1;
    onmessage = () => {};
  },
  invoke: vi.fn(),
}));

describe("invokeTyped client", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("exports tiered timeout constants", () => {
    expect(TIMEOUT_FAST_MS).toBe(10_000);
    expect(TIMEOUT_DEFAULT_MS).toBe(30_000);
    expect(TIMEOUT_HEAVY_MS).toBe(120_000);
    expect(TIMEOUT_EXTENDED_MS).toBe(300_000);
    expect(TIMEOUT_UNBOUNDED_MS).toBe(0);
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

  it("normalizes Error instances, AppError instances, plain objects, circular objects, and primitives", async () => {
    // 1. Standard Error instance
    vi.mocked(invoke).mockRejectedValueOnce(new Error("Native Win32 failure"));
    await expect(invokeTyped("err_cmd")).rejects.toMatchObject({
      name: "AppError",
      message: "Native Win32 failure",
      command: "err_cmd",
    });

    // 2. Existing AppError instance is returned unchanged
    const preWrapped = new AppError("Already normalized", "pre_cmd");
    vi.mocked(invoke).mockRejectedValueOnce(preWrapped);
    await expect(invokeTyped("pre_cmd")).rejects.toBe(preWrapped);

    // 3. Object with message field
    vi.mocked(invoke).mockRejectedValueOnce({ message: "IPC channel closed" });
    await expect(invokeTyped("obj_msg_cmd")).rejects.toMatchObject({
      message: "IPC channel closed",
      command: "obj_msg_cmd",
    });

    // 4. Plain JSON-serializable object without message field
    vi.mocked(invoke).mockRejectedValueOnce({ code: 5, reason: "EACCES" });
    await expect(invokeTyped("json_obj_cmd")).rejects.toMatchObject({
      message: JSON.stringify({ code: 5, reason: "EACCES" }),
      command: "json_obj_cmd",
    });

    // 5. Circular object falls back to generic command failure message
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    vi.mocked(invoke).mockRejectedValueOnce(circular);
    await expect(invokeTyped("circular_cmd")).rejects.toMatchObject({
      message: 'Failed to execute command "circular_cmd"',
      command: "circular_cmd",
    });

    // 6. Null / primitive non-string error falls back to generic command failure message
    vi.mocked(invoke).mockRejectedValueOnce(null);
    await expect(invokeTyped("null_cmd")).rejects.toMatchObject({
      message: 'Failed to execute command "null_cmd"',
      command: "null_cmd",
    });
  });

  it("times out if command takes longer than timeoutMs", async () => {
    vi.mocked(invoke).mockImplementationOnce(
      () => new Promise((resolve) => setTimeout(() => resolve("done"), 100))
    );

    await expect(invokeTyped("slow_cmd", undefined, { timeoutMs: 20 })).rejects.toThrowError(
      'Command "slow_cmd" timed out after 0.02s'
    );
  });

  it("never times out when timeoutMs is 0 (unbounded) and still normalizes rejections", async () => {
    vi.useFakeTimers();

    let resolveCmd!: (val: string) => void;
    vi.mocked(invoke).mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          resolveCmd = resolve;
        })
    );

    const pending = invokeTyped<string>("streaming_cmd", undefined, {
      timeoutMs: TIMEOUT_UNBOUNDED_MS,
    });

    // Advance well past default 30s and extended 300s timeouts
    await vi.advanceTimersByTimeAsync(600_000);
    resolveCmd("completed-after-10m");

    await expect(pending).resolves.toBe("completed-after-10m");

    // Verify unbounded rejection still normalizes errors
    vi.mocked(invoke).mockRejectedValueOnce("Cancelled by user");
    await expect(
      invokeTyped("streaming_cmd", undefined, { timeoutMs: 0 })
    ).rejects.toMatchObject({
      name: "AppError",
      message: "Cancelled by user",
      command: "streaming_cmd",
    });
  });

  describe("IPC contract alignment (command names & camelCase payloads)", () => {
    it("sends { exePath } for processesApi.getProcessIcon", async () => {
      vi.mocked(invoke).mockResolvedValueOnce("base64png");
      await processesApi.getProcessIcon("C:\\Windows\\notepad.exe");
      expect(invoke).toHaveBeenCalledWith("get_process_icon", {
        exePath: "C:\\Windows\\notepad.exe",
      });
    });

    it("sends { dumpFile } for eventsApi.analyzeDump", async () => {
      vi.mocked(invoke).mockResolvedValueOnce({});
      await eventsApi.analyzeDump("C:\\Windows\\Minidump\\010126.dmp");
      expect(invoke).toHaveBeenCalledWith("analyze_dump", {
        dumpFile: "C:\\Windows\\Minidump\\010126.dmp",
      });
    });

    it("sends camelCase favorite keys for systemApi.addFavorite and removeFavorite", async () => {
      vi.mocked(invoke).mockResolvedValueOnce("Added");
      await systemApi.addFavorite({
        itemType: "process",
        name: "explorer.exe",
        displayName: "Windows Explorer",
      });
      expect(invoke).toHaveBeenCalledWith("add_favorite", {
        itemType: "process",
        name: "explorer.exe",
        displayName: "Windows Explorer",
        path: null,
      });

      vi.mocked(invoke).mockResolvedValueOnce("Removed");
      await systemApi.removeFavorite("process", "explorer.exe");
      expect(invoke).toHaveBeenCalledWith("remove_favorite", {
        itemType: "process",
        name: "explorer.exe",
      });
    });

    it("defaults days to 30 for diagnosticsApi.getCrashTimeline()", async () => {
      vi.mocked(invoke).mockResolvedValueOnce({
        events: [],
        crash_timestamps: [],
        total_crashes: 0,
        total_app_crashes: 0,
        date_range_days: 30,
      });
      await diagnosticsApi.getCrashTimeline();
      expect(invoke).toHaveBeenCalledWith("get_crash_timeline", { days: 30 });
    });

    it("uses unbounded timeout (timeoutMs: 0) by default for maintenanceApi.runCliTool", async () => {
      vi.useFakeTimers();

      let finishCli!: () => void;
      vi.mocked(invoke).mockImplementationOnce(
        () =>
          new Promise<void>((resolve) => {
            finishCli = resolve;
          })
      );

      const channel = new Channel<CliOutput>();
      const cliPromise = maintenanceApi.runCliTool("dism", channel);

      expect(invoke).toHaveBeenCalledWith("run_cli_tool", {
        toolId: "dism",
        onOutput: channel,
      });

      // DISM can run > 10 minutes; ensure default timeoutMs: 0 does not abort it
      await vi.advanceTimersByTimeAsync(900_000);
      finishCli();

      await expect(cliPromise).resolves.toBeUndefined();
    });
  });
});
