import { invokeTyped, type RequestOptions } from "./client";
import type { StartupItem } from "../types";

export interface ToggleStartupParams {
  name: string;
  source: string;
  location: string;
  enabled: boolean;
}

export const startupApi = {
  getStartupItems: (opts?: RequestOptions) =>
    invokeTyped<StartupItem[]>("get_startup_items", undefined, opts),

  toggleStartupItem: (params: ToggleStartupParams, opts?: RequestOptions) =>
    invokeTyped<void>("toggle_startup_item", params, opts),
};
