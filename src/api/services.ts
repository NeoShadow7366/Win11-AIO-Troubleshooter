import { invokeTyped, type RequestOptions } from "./client";
import type {
  ServiceInfo,
  ServiceInsightResult,
  FavoriteItem,
} from "../types";

export const servicesApi = {
  getServices: (opts?: RequestOptions) =>
    invokeTyped<ServiceInfo[]>("get_services", undefined, opts),

  startService: (name: string, opts?: RequestOptions) =>
    invokeTyped<string>("start_service", { name }, opts),

  stopService: (name: string, opts?: RequestOptions) =>
    invokeTyped<string>("stop_service", { name }, opts),

  restartService: (name: string, opts?: RequestOptions) =>
    invokeTyped<string>("restart_service", { name }, opts),

  setServiceStartType: (name: string, startType: "Automatic" | "Manual" | "Disabled", opts?: RequestOptions) =>
    invokeTyped<string>("set_service_start_type", { name, startType }, opts),

  getServiceInsights: (serviceId: string, opts?: RequestOptions) =>
    invokeTyped<ServiceInsightResult>("get_service_insights", { serviceId }, opts),

  // Favorites
  getFavorites: (opts?: RequestOptions) =>
    invokeTyped<FavoriteItem[]>("get_favorites", undefined, opts),

  addFavorite: (
    item: { itemType: string; name: string; displayName?: string | null; path?: string | null },
    opts?: RequestOptions
  ) =>
    invokeTyped<string>(
      "add_favorite",
      {
        itemType: item.itemType,
        name: item.name,
        displayName: item.displayName ?? null,
        path: item.path ?? null,
      },
      opts
    ),

  removeFavorite: (itemType: string, name: string, opts?: RequestOptions) =>
    invokeTyped<string>("remove_favorite", { itemType, name }, opts),
};
