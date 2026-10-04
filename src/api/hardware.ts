import { invokeTyped, type RequestOptions } from "./client";
import type { HardwareHealth } from "../types";

export const hardwareApi = {
  getHardwareHealth: (opts?: RequestOptions) =>
    invokeTyped<HardwareHealth>("get_hardware_health", undefined, opts),

  startLhm: (opts?: RequestOptions) =>
    invokeTyped<void>("start_lhm", undefined, opts),

  stopLhm: (opts?: RequestOptions) =>
    invokeTyped<void>("stop_lhm", undefined, opts),
};
