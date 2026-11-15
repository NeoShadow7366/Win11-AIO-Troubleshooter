import { invokeTyped, TIMEOUT_HEAVY_MS, type RequestOptions } from "./client";
import type { SnapshotSummary, SnapshotDiff } from "../types";

export const snapshotsApi = {
  listSnapshots: (opts?: RequestOptions) =>
    invokeTyped<SnapshotSummary[]>("list_snapshots", undefined, opts),

  takeSnapshot: (label: string, opts?: RequestOptions) =>
    invokeTyped<SnapshotSummary>("take_snapshot", { label }, {
      timeoutMs: TIMEOUT_HEAVY_MS,
      ...opts,
    }),

  deleteSnapshot: (snapshotId: string, opts?: RequestOptions) =>
    invokeTyped<void>("delete_snapshot", { snapshotId }, opts),

  compareSnapshots: (
    beforeId: string,
    afterId: string,
    opts?: RequestOptions
  ) =>
    invokeTyped<SnapshotDiff>(
      "compare_snapshots",
      { beforeId, afterId },
      opts
    ),
};
