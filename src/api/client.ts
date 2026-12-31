import { invoke } from "@tauri-apps/api/core";

export class AppError extends Error {
  constructor(
    message: string,
    public readonly command: string,
    public readonly originalError?: unknown,
  ) {
    super(message);
    this.name = "AppError";
  }
}

export interface RequestOptions {
  timeoutMs?: number;
}

export const TIMEOUT_FAST_MS = 10_000;
export const TIMEOUT_DEFAULT_MS = 30_000;
export const TIMEOUT_HEAVY_MS = 120_000;
export const TIMEOUT_EXTENDED_MS = 300_000;
export const TIMEOUT_UNBOUNDED_MS = 0;

/**
 * Execute a Tauri command with type safety, timeout protection,
 * and normalized error reporting.
 */
export async function invokeTyped<T>(
  cmd: string,
  args?: Record<string, any>,
  options: RequestOptions = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? TIMEOUT_DEFAULT_MS;

  const invokePromise = invoke<T>(cmd, args);

  if (timeoutMs <= 0) {
    try {
      return await invokePromise;
    } catch (err: unknown) {
      throw normalizeError(cmd, err);
    }
  }

  // Prevent unhandledrejection if timeoutPromise rejects first and invokePromise rejects later
  invokePromise.catch(() => {});

  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new AppError(`Command "${cmd}" timed out after ${timeoutMs / 1000}s`, cmd));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([invokePromise, timeoutPromise]);
    return result;
  } catch (err: unknown) {
    throw normalizeError(cmd, err);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeError(cmd: string, err: unknown): AppError {
  if (err instanceof AppError) {
    return err;
  }
  let message: string;
  if (typeof err === "string") {
    message = err;
  } else if (err instanceof Error) {
    message = err.message;
  } else if (typeof err === "object" && err !== null) {
    if ("message" in err && err.message) {
      message = String((err as { message: unknown }).message);
    } else {
      try {
        message = JSON.stringify(err);
      } catch {
        message = `Failed to execute command "${cmd}"`;
      }
    }
  } else {
    message = `Failed to execute command "${cmd}"`;
  }

  return new AppError(message, cmd, err);
}
