import { invokeTyped, TIMEOUT_UNBOUNDED_MS, type RequestOptions } from "./client";
import type { Channel } from "@tauri-apps/api/core";
import type {
  NetworkInterface,
  NetworkConnection,
  DnsLookupResult,
  WifiInfo,
  AdapterStatistics,
  ProcessBandwidth,
  AdapterThroughput,
  CliOutput,
} from "../types";

export const networkApi = {
  getNetworkInterfaces: (opts?: RequestOptions) =>
    invokeTyped<NetworkInterface[]>("get_network_interfaces", undefined, opts),

  enableAdapter: (interfaceIndex: number, opts?: RequestOptions) =>
    invokeTyped<string>("enable_adapter", { interfaceIndex }, opts),

  disableAdapter: (interfaceIndex: number, opts?: RequestOptions) =>
    invokeTyped<string>("disable_adapter", { interfaceIndex }, opts),

  restartAdapter: (interfaceIndex: number, opts?: RequestOptions) =>
    invokeTyped<string>("restart_adapter", { interfaceIndex }, opts),

  renewAdapterDhcp: (adapterName: string, opts?: RequestOptions) =>
    invokeTyped<string>("renew_adapter_dhcp", { adapterName }, opts),

  getAdapterStatistics: (interfaceIndex: number, opts?: RequestOptions) =>
    invokeTyped<AdapterStatistics>("get_adapter_statistics", { interfaceIndex }, opts),

  getActiveConnections: (opts?: RequestOptions) =>
    invokeTyped<NetworkConnection[]>("get_active_connections", undefined, opts),

  pingHost: (host: string, count: number, onOutput: Channel<CliOutput>, opts?: RequestOptions) =>
    invokeTyped<void>(
      "ping_host",
      { host, count, onOutput },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    ),

  tracerouteHost: (
    host: string,
    onOutput: Channel<CliOutput>,
    maxHops?: number,
    opts?: RequestOptions
  ) =>
    invokeTyped<void>(
      "traceroute_host",
      { host, maxHops, onOutput },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    ),

  dnsLookup: (domain: string, opts?: RequestOptions) =>
    invokeTyped<DnsLookupResult>("dns_lookup", { domain }, opts),

  getWifiInfo: (opts?: RequestOptions) =>
    invokeTyped<WifiInfo>("get_wifi_info", undefined, opts),

  getProcessBandwidth: (opts?: RequestOptions) =>
    invokeTyped<ProcessBandwidth[]>("get_process_bandwidth", undefined, opts),

  getAdapterThroughput: (opts?: RequestOptions) =>
    invokeTyped<AdapterThroughput[]>("get_adapter_throughput", undefined, opts),
};
