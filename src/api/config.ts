import { invokeTyped, TIMEOUT_HEAVY_MS, type RequestOptions } from "./client";
import type {
  HostsEntry,
  HostsFileData,
  EnvVarsData,
  RegistryKey,
  RegistryValue,
  RegistrySearchResult,
} from "../types";

export const configApi = {
  // Hosts File
  getHostsEntries: (opts?: RequestOptions) =>
    invokeTyped<HostsFileData>("get_hosts_entries", undefined, opts),

  saveHostsFile: (entries: HostsEntry[], opts?: RequestOptions) =>
    invokeTyped<string>("save_hosts_file", { entries }, opts),

  importHostsBlocklist: (url: string, opts?: RequestOptions) =>
    invokeTyped<HostsEntry[]>(
      "import_hosts_blocklist",
      { url },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  // Environment Variables
  getEnvVars: (opts?: RequestOptions) =>
    invokeTyped<EnvVarsData>("get_env_vars", undefined, opts),

  setEnvVar: (
    scope: string,
    name: string,
    value: string,
    varType: string,
    opts?: RequestOptions
  ) =>
    invokeTyped<string>("set_env_var", { scope, name, value, varType }, opts),

  deleteEnvVar: (scope: string, name: string, opts?: RequestOptions) =>
    invokeTyped<string>("delete_env_var", { scope, name }, opts),

  exportEnvVars: (scope: string, opts?: RequestOptions) =>
    invokeTyped<string>("export_env_vars", { scope }, opts),

  // Windows Registry
  getRegistryChildren: (path: string, opts?: RequestOptions) =>
    invokeTyped<RegistryKey[]>("get_registry_children", { path }, opts),

  getRegistryValues: (path: string, opts?: RequestOptions) =>
    invokeTyped<RegistryValue[]>("get_registry_values", { path }, opts),

  setRegistryValue: (
    path: string,
    name: string,
    value: string,
    regType: string,
    opts?: RequestOptions
  ) =>
    invokeTyped<string>("set_registry_value", { path, name, value, regType }, opts),

  deleteRegistryValue: (path: string, name: string, opts?: RequestOptions) =>
    invokeTyped<string>("delete_registry_value", { path, name }, opts),

  searchRegistry: (
    root: string,
    query: string,
    maxResults?: number,
    opts?: RequestOptions
  ) =>
    invokeTyped<RegistrySearchResult[]>(
      "search_registry",
      { root, query, maxResults },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),
};
