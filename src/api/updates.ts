import { invokeTyped, TIMEOUT_HEAVY_MS, type RequestOptions } from "./client";
import type { WindowsUpdateInfo, PendingUpdate } from "../types";

export const updatesApi = {
  getUpdateHistory: (opts?: RequestOptions) =>
    invokeTyped<WindowsUpdateInfo[]>("get_update_history", undefined, opts),

  checkPendingUpdates: (opts?: RequestOptions) =>
    invokeTyped<PendingUpdate[]>("check_pending_updates", undefined, {
      timeoutMs: TIMEOUT_HEAVY_MS,
      ...opts,
    }),
};
