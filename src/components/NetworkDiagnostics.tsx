import { useEffect, useState, useRef, useCallback, useMemo } from "react";
import { invoke, Channel } from "@tauri-apps/api/core";
import { useToast } from "./ToastProvider";
import {
  Globe,
  Search,
  RefreshCw,
  Play,
  Loader2,
  Copy,
  Check,
  X,
  Wifi,
  WifiOff,
  Network,
  Route,
  Radar,
  Cable,
  Power,
  PowerOff,
  RotateCw,
  ArrowDownUp,
  BarChart3,
  ArrowDown,
  ArrowUp,
} from "lucide-react";
import type { ProcessBandwidth, AdapterThroughput } from "../types";

// ─── Types ───

type CliOutput =
  | { type: "Stdout"; line: string }
  | { type: "Stderr"; line: string }
  | { type: "Complete"; exit_code: number }
  | { type: "Error"; message: string };

interface NetworkConnection {
  local_address: string;
  local_port: number;
  remote_address: string;
  remote_port: number;
  state: string;
  process_id: number;
  process_name: string | null;
}

interface DnsRecord {
  name: string;
  record_type: number | null;
  data: string | null;
  ttl: number | null;
}

interface DnsLookupResult {
  records: DnsRecord[];
  query: string;
}

interface WifiInfo {
  connected: boolean;
  ssid: string | null;
  signal_strength: number | null;
  channel: number | null;
  band: string | null;
  auth_type: string | null;
  bssid: string | null;
  radio_type: string | null;
  receive_rate_mbps: number | null;
  transmit_rate_mbps: number | null;
  raw_interface: string;
}

interface NetworkInterface {
  name: string;
  description: string;
  status: string;
  mac_address: string | null;
  link_speed: string | null;
  interface_type: string | null;
  ipv4_address: string | null;
  subnet_prefix: number | null;
  ipv6_address: string | null;
  gateway: string | null;
  dns_servers: string | null;
  dhcp_enabled: boolean | null;
  interface_index: number | null;
}

interface AdapterStatistics {
  bytes_sent: number;
  bytes_received: number;
  unicast_packets_sent: number;
  unicast_packets_received: number;
  outbound_discarded: number;
  inbound_discarded: number;
  outbound_errors: number;
  inbound_errors: number;
}

type Tab = "adapters" | "connections" | "ping" | "traceroute" | "dns" | "wifi" | "bandwidth";

interface OutputLine {
  type: "stdout" | "stderr" | "info";
  text: string;
}

// ─── Helpers ───

function stateColor(state: string): string {
  switch (state) {
    case "Established": return "bg-success/15 text-success border-success/30";
    case "Listen": return "bg-accent/15 text-accent border-accent/30";
    case "TimeWait": return "bg-warning/15 text-warning border-warning/30";
    case "CloseWait": return "bg-warning/15 text-warning border-warning/30";
    case "SynSent": return "bg-accent/15 text-accent border-accent/30";
    default: return "bg-surface-hover text-text-secondary border-border";
  }
}

function dnsTypeLabel(typeNum: number | null): { label: string; color: string } {
  switch (typeNum) {
    case 1: return { label: "A", color: "bg-accent/15 text-accent border-accent/30" };
    case 28: return { label: "AAAA", color: "bg-success/15 text-success border-success/30" };
    case 5: return { label: "CNAME", color: "bg-warning/15 text-warning border-warning/30" };
    case 15: return { label: "MX", color: "bg-danger/15 text-danger border-danger/30" };
    case 16: return { label: "TXT", color: "bg-surface-hover text-text-secondary border-border" };
    case 6: return { label: "SOA", color: "bg-surface-hover text-text-secondary border-border" };
    case 2: return { label: "NS", color: "bg-accent/15 text-accent border-accent/30" };
    default: return { label: String(typeNum || "?"), color: "bg-surface-hover text-text-secondary border-border" };
  }
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

// ─── Tab Definitions ───

const TABS: { key: Tab; label: string; icon: React.ReactNode }[] = [
  { key: "adapters", label: "Adapters", icon: <Cable className="w-3.5 h-3.5" /> },
  { key: "wifi", label: "WiFi", icon: <Wifi className="w-3.5 h-3.5" /> },
  { key: "connections", label: "Connections", icon: <Network className="w-3.5 h-3.5" /> },
  { key: "ping", label: "Ping", icon: <Radar className="w-3.5 h-3.5" /> },
  { key: "traceroute", label: "Traceroute", icon: <Route className="w-3.5 h-3.5" /> },
  { key: "dns", label: "DNS Lookup", icon: <Globe className="w-3.5 h-3.5" /> },
  { key: "bandwidth", label: "Bandwidth", icon: <BarChart3 className="w-3.5 h-3.5" /> },
];

// ─── Signal Bars ───

function SignalBars({ strength }: { strength: number }) {
  const bars = strength > 75 ? 4 : strength > 50 ? 3 : strength > 25 ? 2 : 1;
  return (
    <div className="flex items-end gap-0.5 h-5">
      {[1, 2, 3, 4].map((i) => (
        <div
          key={i}
          className={`w-1.5 rounded-sm transition-all duration-300
                       ${i <= bars ? "bg-success" : "bg-border"}`}
          style={{ height: `${(i / 4) * 100}%` }}
        />
      ))}
    </div>
  );
}

// ─── Component ───

export default function NetworkDiagnostics() {
  const [activeTab, setActiveTab] = useState<Tab>("adapters");
  const { showToast } = useToast();

  // Connections state
  const [connections, setConnections] = useState<NetworkConnection[]>([]);
  const [connLoading, setConnLoading] = useState(true);
  const [connSearch, setConnSearch] = useState("");

  // Adapters state
  const [interfaces, setInterfaces] = useState<NetworkInterface[]>([]);
  const [ifLoading, setIfLoading] = useState(true);
  const [selectedAdapter, setSelectedAdapter] = useState<NetworkInterface | null>(null);
  const [adapterStats, setAdapterStats] = useState<AdapterStatistics | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [adapterActionLoading, setAdapterActionLoading] = useState(false);

  // Ping/Traceroute state
  const [host, setHost] = useState("8.8.8.8");
  const [pingCount, setPingCount] = useState(4);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<OutputLine[]>([]);
  const [copied, setCopied] = useState(false);
  const terminalRef = useRef<HTMLDivElement>(null);

  // DNS state
  const [dnsDomain, setDnsDomain] = useState("");
  const [dnsResult, setDnsResult] = useState<DnsLookupResult | null>(null);
  const [dnsLoading, setDnsLoading] = useState(false);

  // WiFi state
  const [wifiInfo, setWifiInfo] = useState<WifiInfo | null>(null);
  const [wifiLoading, setWifiLoading] = useState(true);

  // Bandwidth state
  const [processBw, setProcessBw] = useState<ProcessBandwidth[]>([]);
  const [bwLoading, setBwLoading] = useState(true);
  const [adapterThroughput, setAdapterThroughput] = useState<AdapterThroughput[]>([]);
  const [dlRate, setDlRate] = useState(0);
  const [ulRate, setUlRate] = useState(0);
  const [dlHistory, setDlHistory] = useState<number[]>([]);
  const [ulHistory, setUlHistory] = useState<number[]>([]);

  // Auto-scroll terminal
  useEffect(() => {
    if (terminalRef.current) {
      terminalRef.current.scrollTop = terminalRef.current.scrollHeight;
    }
  }, [output]);

  // Load connections
  const loadConnections = useCallback(async () => {
    setConnLoading(true);
    try {
      const result = await invoke<NetworkConnection[]>("get_active_connections");
      setConnections(result);
    } catch (err) {
      showToast("Failed to load network connections", "error");
    } finally {
      setConnLoading(false);
    }
  }, []);

  // Load network interfaces
  const loadInterfaces = useCallback(async () => {
    setIfLoading(true);
    try {
      const result = await invoke<NetworkInterface[]>("get_network_interfaces");
      setInterfaces(result);
    } catch (err) {
      showToast("Failed to load network interfaces", "error");
    } finally {
      setIfLoading(false);
    }
  }, []);

  // Load adapter statistics
  const loadAdapterStats = useCallback(async (ifIndex: number) => {
    setStatsLoading(true);
    try {
      const stats = await invoke<AdapterStatistics>("get_adapter_statistics", { interfaceIndex: ifIndex });
      setAdapterStats(stats);
    } catch {
      setAdapterStats(null);
    } finally {
      setStatsLoading(false);
    }
  }, []);

  const handleSelectAdapter = (iface: NetworkInterface) => {
    if (selectedAdapter?.interface_index === iface.interface_index) {
      setSelectedAdapter(null);
      setAdapterStats(null);
    } else {
      setSelectedAdapter(iface);
      if (iface.interface_index != null && iface.status === "Up") {
        loadAdapterStats(iface.interface_index);
      } else {
        setAdapterStats(null);
      }
    }
  };

  const handleAdapterAction = async (action: string) => {
    if (!selectedAdapter?.interface_index) return;
    setAdapterActionLoading(true);
    try {
      if (action === "enable") {
        await invoke("enable_adapter", { interfaceIndex: selectedAdapter.interface_index });
        showToast(`Enabled ${selectedAdapter.name}`, "success");
      } else if (action === "disable") {
        await invoke("disable_adapter", { interfaceIndex: selectedAdapter.interface_index });
        showToast(`Disabled ${selectedAdapter.name}`, "success");
      } else if (action === "restart") {
        await invoke("restart_adapter", { interfaceIndex: selectedAdapter.interface_index });
        showToast(`Restarted ${selectedAdapter.name}`, "success");
      } else if (action === "renew") {
        await invoke("renew_adapter_dhcp", { adapterName: selectedAdapter.name });
        showToast(`DHCP renewed for ${selectedAdapter.name}`, "success");
      }
      // Refresh interfaces after action
      await loadInterfaces();
      // Deselect since the adapter state changed
      setSelectedAdapter(null);
      setAdapterStats(null);
    } catch (err) {
      showToast(`Failed to ${action} adapter: ${err}`, "error");
    } finally {
      setAdapterActionLoading(false);
    }
  };

  // Load WiFi
  const loadWifi = useCallback(async () => {
    setWifiLoading(true);
    try {
      const result = await invoke<WifiInfo>("get_wifi_info");
      setWifiInfo(result);
    } catch (err) {
      showToast("Failed to load WiFi information", "error");
    } finally {
      setWifiLoading(false);
    }
  }, []);

  // Load data on tab change
  useEffect(() => {
    if (activeTab === "adapters") loadInterfaces();
    if (activeTab === "connections") loadConnections();
    if (activeTab === "wifi") loadWifi();
    if (activeTab === "bandwidth") {
      setBwLoading(true);
      Promise.all([
        invoke<ProcessBandwidth[]>("get_process_bandwidth").catch(() => []),
        invoke<AdapterThroughput[]>("get_adapter_throughput").catch(() => []),
      ]).then(([procs, adapters]) => {
        setProcessBw(procs);
        setAdapterThroughput(adapters);
        setBwLoading(false);
      });
    }
  }, [activeTab, loadConnections, loadWifi, loadInterfaces]);

  // Bandwidth polling
  useEffect(() => {
    if (activeTab !== "bandwidth") return;
    const interval = setInterval(async () => {
      try {
        const [procs, adapters] = await Promise.all([
          invoke<ProcessBandwidth[]>("get_process_bandwidth").catch(() => []),
          invoke<AdapterThroughput[]>("get_adapter_throughput").catch(() => []),
        ]);
        setProcessBw(procs);

        // Calculate rates from delta
        if (adapterThroughput.length > 0 && adapters.length > 0) {
          let totalDl = 0, totalUl = 0;
          for (const curr of adapters) {
            const prev = adapterThroughput.find(a => a.adapter_name === curr.adapter_name);
            if (prev) {
              totalDl += Math.max(0, curr.received_bytes - prev.received_bytes);
              totalUl += Math.max(0, curr.sent_bytes - prev.sent_bytes);
            }
          }
          const dlPerSec = totalDl / 3;
          const ulPerSec = totalUl / 3;
          setDlRate(dlPerSec);
          setUlRate(ulPerSec);
          setDlHistory(h => [...h.slice(-29), dlPerSec]);
          setUlHistory(h => [...h.slice(-29), ulPerSec]);
        }
        setAdapterThroughput(adapters);
      } catch { /* ignore */ }
    }, 3000);
    return () => clearInterval(interval);
  }, [activeTab, adapterThroughput]);

  const runPing = async () => {
    if (running || !host.trim()) return;
    setRunning(true);
    setOutput((prev) => {
      const next = [...prev, { type: "info" as const, text: `\n▸ Pinging ${host} (${pingCount} packets)...` }];
      return next.length > 1000 ? next.slice(-1000) : next;
    });

    try {
      const onOutput = new Channel<CliOutput>();
      onOutput.onmessage = (msg) => {
        switch (msg.type) {
          case "Stdout":
            setOutput((prev) => {
              const next = [...prev, { type: "stdout" as const, text: msg.line }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            break;
          case "Stderr":
            setOutput((prev) => {
              const next = [...prev, { type: "stderr" as const, text: msg.line }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            break;
          case "Complete":
            setOutput((prev) => {
              const next = [...prev, { type: "info" as const, text: `✓ Ping complete (exit code ${msg.exit_code})` }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            setRunning(false);
            break;
          case "Error":
            setOutput((prev) => {
              const next = [...prev, { type: "stderr" as const, text: `Error: ${msg.message}` }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            setRunning(false);
            break;
        }
      };
      await invoke("ping_host", { host: host.trim(), count: pingCount, onOutput });
    } catch (err) {
      setOutput((prev) => {
        const next = [...prev, { type: "stderr" as const, text: `Failed: ${err}` }];
        return next.length > 1000 ? next.slice(-1000) : next;
      });
      setRunning(false);
    }
  };

  const runTraceroute = async () => {
    if (running || !host.trim()) return;
    setRunning(true);
    setOutput((prev) => {
      const next = [...prev, { type: "info" as const, text: `\n▸ Tracing route to ${host}...` }];
      return next.length > 1000 ? next.slice(-1000) : next;
    });

    try {
      const onOutput = new Channel<CliOutput>();
      onOutput.onmessage = (msg) => {
        switch (msg.type) {
          case "Stdout":
            setOutput((prev) => {
              const next = [...prev, { type: "stdout" as const, text: msg.line }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            break;
          case "Stderr":
            setOutput((prev) => {
              const next = [...prev, { type: "stderr" as const, text: msg.line }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            break;
          case "Complete":
            setOutput((prev) => {
              const next = [...prev, { type: "info" as const, text: `✓ Traceroute complete (exit code ${msg.exit_code})` }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            setRunning(false);
            break;
          case "Error":
            setOutput((prev) => {
              const next = [...prev, { type: "stderr" as const, text: `Error: ${msg.message}` }];
              return next.length > 1000 ? next.slice(-1000) : next;
            });
            setRunning(false);
            break;
        }
      };
      await invoke("traceroute_host", { host: host.trim(), onOutput });
    } catch (err) {
      setOutput((prev) => {
        const next = [...prev, { type: "stderr" as const, text: `Failed: ${err}` }];
        return next.length > 1000 ? next.slice(-1000) : next;
      });
      setRunning(false);
    }
  };

  // DNS lookup
  const runDnsLookup = async () => {
    if (!dnsDomain.trim()) return;
    setDnsLoading(true);
    try {
      const result = await invoke<DnsLookupResult>("dns_lookup", { domain: dnsDomain.trim() });
      setDnsResult(result);
    } catch (err) {
      showToast("DNS lookup failed", "error");
      setDnsResult({ records: [], query: dnsDomain });
    } finally {
      setDnsLoading(false);
    }
  };

  // Terminal helpers
  const copyOutput = async () => {
    const text = output.map((l) => l.text).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  const clearTerminal = () => setOutput([]);

  // Filtered connections
  const filteredConns = useMemo(() => connections.filter((c) => {
    if (!connSearch) return true;
    const term = connSearch.toLowerCase();
    return (
      c.process_name?.toLowerCase().includes(term) ||
      c.remote_address.includes(term) ||
      c.local_address.includes(term) ||
      c.state.toLowerCase().includes(term)
    );
  }), [connections, connSearch]);

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Tabs */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {TABS.map(({ key, label, icon }) => (
          <button
            key={key}
            onClick={() => setActiveTab(key)}
            className={`flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                         transition-all duration-200 border
                         ${activeTab === key
                           ? "border-accent/30 bg-accent/15 text-accent"
                           : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                         }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {/* ── Adapters Tab ── */}
      {activeTab === "adapters" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          {/* Controls */}
          <div className="flex items-center gap-3">
            <span className="text-[12px] text-text-tertiary font-medium">
              {interfaces.filter(i => i.status === "Up").length} of {interfaces.length} adapter{interfaces.length !== 1 ? "s" : ""} active
            </span>
            <div className="flex-1" />
            <button
              onClick={loadInterfaces}
              disabled={ifLoading}
              className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                         border border-border bg-surface text-text-secondary
                         hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ifLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {/* Content: Cards + Detail Panel */}
          <div className="flex gap-4 flex-1 min-h-0">
            {/* Adapter Cards */}
            <div className="flex-1 overflow-y-auto space-y-3 pr-1 min-w-0">
              {ifLoading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="glass-panel p-5">
                    <div className="flex items-center gap-4 mb-4">
                      <div className="w-11 h-11 rounded-xl shimmer" />
                      <div className="flex-1 space-y-2">
                        <div className="w-32 h-4 shimmer" />
                        <div className="w-48 h-3 shimmer" />
                      </div>
                      <div className="w-20 h-6 shimmer rounded-full" />
                    </div>
                    <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
                      {Array.from({ length: 6 }).map((_, j) => (
                        <div key={j} className="h-14 shimmer rounded-lg" />
                      ))}
                    </div>
                  </div>
                ))
              ) : interfaces.length === 0 ? (
                <div className="glass-panel p-8 flex flex-col items-center gap-3">
                  <WifiOff className="w-8 h-8 text-text-tertiary" />
                  <span className="text-[13px] text-text-tertiary">No network adapters found</span>
                </div>
              ) : (
                interfaces.map((iface) => {
                  const isUp = iface.status === "Up";
                  const isWifi = iface.interface_type?.toLowerCase().includes("wireless") ||
                                 iface.interface_type?.toLowerCase().includes("native 802.11") ||
                                 iface.name.toLowerCase().includes("wi-fi") ||
                                 iface.name.toLowerCase().includes("wifi");
                  const isSelected = selectedAdapter?.interface_index === iface.interface_index;
                  return (
                    <div
                      key={iface.interface_index ?? iface.name}
                      onClick={() => handleSelectAdapter(iface)}
                      className={`glass-panel p-5 transition-all duration-300 cursor-pointer
                                  ${isSelected
                                    ? "ring-1 ring-accent/40 bg-accent/[0.04]"
                                    : !isUp ? "opacity-50" : "hover:bg-surface"}`}
                    >
                      {/* Header */}
                      <div className="flex items-center gap-4 mb-4">
                        <div className={`flex items-center justify-center w-11 h-11 rounded-xl
                                         ${isUp
                                           ? isWifi ? "bg-accent/10" : "bg-success/10"
                                           : "bg-surface"}`}>
                          {isWifi
                            ? <Wifi className={`w-5 h-5 ${isUp ? "text-accent" : "text-text-tertiary"}`} />
                            : <Cable className={`w-5 h-5 ${isUp ? "text-success" : "text-text-tertiary"}`} />}
                        </div>
                        <div className="flex-1 min-w-0">
                          <span className="text-[14px] font-bold text-text-primary block truncate">
                            {iface.name}
                          </span>
                          <span className="text-[11px] text-text-tertiary block truncate">
                            {iface.description}
                          </span>
                        </div>
                        <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border
                                          ${isUp
                                            ? "bg-success/15 text-success border-success/30"
                                            : "bg-surface-hover text-text-tertiary border-border"}`}>
                          {isUp ? "Connected" : "Disconnected"}
                        </span>
                      </div>

                      {/* Properties Grid */}
                      {isUp && (
                        <div className="grid grid-cols-2 xl:grid-cols-3 gap-2.5">
                          {iface.ipv4_address && <AdapterField label="IPv4 Address" value={iface.ipv4_address} highlight />}
                          {iface.subnet_prefix != null && <AdapterField label="Subnet Prefix" value={`/${iface.subnet_prefix}`} />}
                          {iface.gateway && <AdapterField label="Default Gateway" value={iface.gateway} />}
                          {iface.dns_servers && iface.dns_servers.length > 0 && <AdapterField label="DNS Servers" value={iface.dns_servers} />}
                          {iface.link_speed && <AdapterField label="Link Speed" value={iface.link_speed} />}
                          {iface.mac_address && <AdapterField label="MAC Address" value={iface.mac_address} />}
                        </div>
                      )}

                      {/* Disconnected hint */}
                      {!isUp && (
                        <div className="flex items-center gap-2 text-[11px] text-text-tertiary mt-1">
                          {iface.mac_address && <span className="font-mono">{iface.mac_address}</span>}
                          {iface.interface_type && (
                            <>
                              <span>·</span>
                              <span>{iface.interface_type}</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* ── Adapter Detail Panel ── */}
            {selectedAdapter && (() => {
              const isSelectedWifi = selectedAdapter.interface_type?.toLowerCase().includes("wireless") ||
                                     selectedAdapter.interface_type?.toLowerCase().includes("native 802.11") ||
                                     selectedAdapter.name.toLowerCase().includes("wi-fi") ||
                                     selectedAdapter.name.toLowerCase().includes("wifi");
              return (
                <div className="w-[340px] shrink-0 glass-panel flex flex-col overflow-hidden animate-fade-in">
                  {/* Panel Header */}
                  <div className="flex items-center justify-between px-4 h-11 border-b border-border shrink-0">
                    <div className="flex items-center gap-2 min-w-0">
                      {isSelectedWifi
                        ? <Wifi className="w-4 h-4 text-accent" />
                        : <Cable className="w-4 h-4 text-success" />}
                      <span className="text-[13px] font-semibold text-text-primary truncate">{selectedAdapter.name}</span>
                    </div>
                    <button
                      onClick={() => { setSelectedAdapter(null); setAdapterStats(null); }}
                      className="flex items-center justify-center w-7 h-7 rounded-md
                                 text-text-tertiary hover:text-text-primary hover:bg-surface-hover
                                 transition-all duration-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto p-4 space-y-4">
                    {/* Adapter Info */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-text-tertiary uppercase font-semibold tracking-wider">Description</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border
                                          ${selectedAdapter.status === "Up"
                                            ? "bg-success/15 text-success border-success/30"
                                            : "bg-surface-hover text-text-tertiary border-border"}`}>
                          {selectedAdapter.status === "Up" ? "Connected" : "Disconnected"}
                        </span>
                      </div>
                      <span className="text-[12px] text-text-secondary block">{selectedAdapter.description}</span>
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-2 flex-wrap">
                      {selectedAdapter.status === "Up" ? (
                        <>
                          <button
                            onClick={() => handleAdapterAction("disable")}
                            disabled={adapterActionLoading}
                            className="flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                                       bg-danger/10 text-danger/80 hover:bg-danger/20 hover:text-danger
                                       disabled:opacity-40 transition-all duration-200 border border-danger/20"
                          >
                            {adapterActionLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <PowerOff className="w-3 h-3" />}
                            Disable
                          </button>
                          <button
                            onClick={() => handleAdapterAction("restart")}
                            disabled={adapterActionLoading}
                            className="flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                                       bg-accent/10 text-accent/80 hover:bg-accent/20 hover:text-accent
                                       disabled:opacity-40 transition-all duration-200 border border-accent/20"
                          >
                            {adapterActionLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <RotateCw className="w-3 h-3" />}
                            Restart
                          </button>
                          {selectedAdapter.dhcp_enabled && (
                            <button
                              onClick={() => handleAdapterAction("renew")}
                              disabled={adapterActionLoading}
                              className="flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                                         bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover
                                         disabled:opacity-40 transition-all duration-200 border border-border"
                            >
                              {adapterActionLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <ArrowDownUp className="w-3 h-3" />}
                              Renew DHCP
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          onClick={() => handleAdapterAction("enable")}
                          disabled={adapterActionLoading}
                          className="flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                                     bg-success/10 text-success/80 hover:bg-success/20 hover:text-success
                                     disabled:opacity-40 transition-all duration-200 border border-success/20"
                        >
                          {adapterActionLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <Power className="w-3 h-3" />}
                          Enable
                        </button>
                      )}
                    </div>

                    {/* Properties */}
                    {selectedAdapter.status === "Up" && (
                      <div className="space-y-2">
                        <span className="text-[10px] text-text-tertiary uppercase font-semibold tracking-wider block">Configuration</span>
                        <div className="grid grid-cols-1 gap-2">
                          {selectedAdapter.ipv4_address && <AdapterField label="IPv4 Address" value={selectedAdapter.ipv4_address} highlight />}
                          {selectedAdapter.subnet_prefix != null && <AdapterField label="Subnet Prefix" value={`/${selectedAdapter.subnet_prefix}`} />}
                          {selectedAdapter.gateway && <AdapterField label="Default Gateway" value={selectedAdapter.gateway} />}
                          {selectedAdapter.dns_servers && <AdapterField label="DNS Servers" value={selectedAdapter.dns_servers} />}
                          {selectedAdapter.ipv6_address && <AdapterField label="IPv6 Address" value={selectedAdapter.ipv6_address} small />}
                          {selectedAdapter.link_speed && <AdapterField label="Link Speed" value={selectedAdapter.link_speed} />}
                          {selectedAdapter.mac_address && <AdapterField label="MAC Address" value={selectedAdapter.mac_address} />}
                          {selectedAdapter.dhcp_enabled != null && <AdapterField label="DHCP" value={selectedAdapter.dhcp_enabled ? "Enabled" : "Disabled"} />}
                          {selectedAdapter.interface_type && <AdapterField label="Media Type" value={selectedAdapter.interface_type} />}
                        </div>
                      </div>
                    )}

                    {/* Traffic Statistics */}
                    {selectedAdapter.status === "Up" && (
                      <div className="space-y-2">
                        <span className="text-[10px] text-text-tertiary uppercase font-semibold tracking-wider block">Traffic Statistics</span>
                        {statsLoading ? (
                          <div className="flex items-center gap-2 py-3 justify-center">
                            <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                            <span className="text-[11px] text-text-tertiary">Loading statistics...</span>
                          </div>
                        ) : adapterStats ? (
                          <div className="grid grid-cols-2 gap-2">
                            <div className="bg-surface rounded-lg px-3 py-2.5 border border-border">
                              <span className="text-[10px] text-text-tertiary uppercase font-semibold tracking-wider block mb-1">Sent</span>
                              <span className="text-[13px] font-mono font-bold text-accent block">{formatBytes(adapterStats.bytes_sent)}</span>
                              <span className="text-[10px] text-text-tertiary font-mono">{adapterStats.unicast_packets_sent.toLocaleString()} pkts</span>
                            </div>
                            <div className="bg-surface rounded-lg px-3 py-2.5 border border-border">
                              <span className="text-[10px] text-text-tertiary uppercase font-semibold tracking-wider block mb-1">Received</span>
                              <span className="text-[13px] font-mono font-bold text-success block">{formatBytes(adapterStats.bytes_received)}</span>
                              <span className="text-[10px] text-text-tertiary font-mono">{adapterStats.unicast_packets_received.toLocaleString()} pkts</span>
                            </div>
                            {(adapterStats.outbound_errors > 0 || adapterStats.inbound_errors > 0) && (
                              <div className="col-span-2 bg-danger/5 rounded-lg px-3 py-2 border border-danger/10">
                                <span className="text-[10px] text-danger/60 font-medium">
                                  Errors: {adapterStats.outbound_errors + adapterStats.inbound_errors} | Discarded: {adapterStats.outbound_discarded + adapterStats.inbound_discarded}
                                </span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-text-tertiary">No statistics available</span>
                        )}
                      </div>
                    )}

                    {/* Disconnected info */}
                    {selectedAdapter.status !== "Up" && (
                      <div className="space-y-2">
                        <span className="text-[10px] text-text-tertiary uppercase font-semibold tracking-wider block">Details</span>
                        <div className="grid grid-cols-1 gap-2">
                          {selectedAdapter.mac_address && <AdapterField label="MAC Address" value={selectedAdapter.mac_address} />}
                          {selectedAdapter.interface_type && <AdapterField label="Media Type" value={selectedAdapter.interface_type} />}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ── Connections Tab ── */}
      {activeTab === "connections" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          {/* Controls */}
          <div className="flex items-center gap-3">
            <span className="text-[12px] text-text-tertiary font-medium">
              {filteredConns.length} active connection{filteredConns.length !== 1 ? "s" : ""}
            </span>
            <div className="flex-1" />
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
              <input
                type="text"
                value={connSearch}
                onChange={(e) => setConnSearch(e.target.value)}
                placeholder="Filter by process or address..."
                className="glass-input h-8 pl-8 pr-3 text-[12px] w-56"
              />
            </div>
            <button
              onClick={loadConnections}
              disabled={connLoading}
              className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                         border border-border bg-surface text-text-secondary
                         hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${connLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {/* Table */}
          <div className="glass-panel flex-1 overflow-hidden flex flex-col min-h-0">
            <div className="flex items-center gap-3 px-4 h-9 border-b border-border
                             bg-surface text-[10px] font-semibold text-text-tertiary uppercase tracking-wider shrink-0">
              <div className="w-28">Process</div>
              <div className="w-12">PID</div>
              <div className="flex-1">Local</div>
              <div className="flex-1">Remote</div>
              <div className="w-24">State</div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {connLoading ? (
                Array.from({ length: 10 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="w-28 h-3 shimmer" />
                    <div className="w-12 h-3 shimmer" />
                    <div className="flex-1 h-3 shimmer" />
                    <div className="flex-1 h-3 shimmer" />
                    <div className="w-24 h-3 shimmer" />
                  </div>
                ))
              ) : filteredConns.length === 0 ? (
                <div className="flex items-center justify-center h-32">
                  <span className="text-[13px] text-text-tertiary">No connections found</span>
                </div>
              ) : (
                filteredConns.map((conn, i) => (
                  <div
                    key={`${conn.local_port}-${conn.remote_port}-${conn.process_id}-${i}`}
                    className="flex items-center gap-3 px-4 py-2 border-b border-border
                               hover:bg-surface transition-colors"
                  >
                    <div className="w-28 shrink-0">
                      <span className="text-[12px] text-text-secondary font-medium truncate block">
                        {conn.process_name || "—"}
                      </span>
                    </div>
                    <div className="w-12 shrink-0">
                      <span className="text-[11px] text-text-tertiary font-mono">{conn.process_id}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="text-[11px] text-text-secondary font-mono truncate block">
                        {conn.local_address}:{conn.local_port}
                      </span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="text-[11px] text-text-secondary font-mono truncate block">
                        {conn.remote_address}:{conn.remote_port}
                      </span>
                    </div>
                    <div className="w-24 shrink-0">
                      <span className={`inline-block text-[10px] font-semibold px-2 py-0.5 rounded-md border
                                        ${stateColor(conn.state)}`}>
                        {conn.state}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Ping Tab ── */}
      {activeTab === "ping" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <Globe className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="Host or IP address..."
                className="glass-input h-8 pl-8 pr-3 text-[12px] w-full"
                onKeyDown={(e) => e.key === "Enter" && runPing()}
              />
            </div>
            <div className="flex items-center gap-1">
              {[4, 10, 20].map((n) => (
                <button
                  key={n}
                  onClick={() => setPingCount(n)}
                  className={`h-8 px-3 rounded-lg text-[12px] font-medium border transition-all
                              ${pingCount === n
                                ? "border-accent/30 bg-accent/15 text-accent"
                                : "border-border bg-surface text-text-secondary hover:text-text-primary"
                              }`}
                >
                  {n}×
                </button>
              ))}
            </div>
            <button
              onClick={runPing}
              disabled={running || !host.trim()}
              className="flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] font-semibold
                         bg-accent/90 text-black hover:bg-accent disabled:opacity-40
                         transition-all duration-200"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Ping
            </button>
          </div>

          {/* Terminal */}
          <TerminalPanel output={output} terminalRef={terminalRef} copied={copied}
                          onCopy={copyOutput} onClear={clearTerminal} />
        </div>
      )}

      {/* ── Traceroute Tab ── */}
      {activeTab === "traceroute" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <Route className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
              <input
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="Host or IP address..."
                className="glass-input h-8 pl-8 pr-3 text-[12px] w-full"
                onKeyDown={(e) => e.key === "Enter" && runTraceroute()}
              />
            </div>
            <button
              onClick={runTraceroute}
              disabled={running || !host.trim()}
              className="flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] font-semibold
                         bg-accent/90 text-black hover:bg-accent disabled:opacity-40
                         transition-all duration-200"
            >
              {running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              Trace
            </button>
          </div>

          <TerminalPanel output={output} terminalRef={terminalRef} copied={copied}
                          onCopy={copyOutput} onClear={clearTerminal} />
        </div>
      )}

      {/* ── DNS Tab ── */}
      {activeTab === "dns" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          <div className="flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
              <input
                type="text"
                value={dnsDomain}
                onChange={(e) => setDnsDomain(e.target.value)}
                placeholder="Domain name (e.g. google.com)..."
                className="glass-input h-8 pl-8 pr-3 text-[12px] w-full"
                onKeyDown={(e) => e.key === "Enter" && runDnsLookup()}
              />
            </div>
            <button
              onClick={runDnsLookup}
              disabled={dnsLoading || !dnsDomain.trim()}
              className="flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] font-semibold
                         bg-accent/90 text-black hover:bg-accent disabled:opacity-40
                         transition-all duration-200"
            >
              {dnsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Lookup
            </button>
          </div>

          {/* DNS Results */}
          {dnsResult && (
            <div className="glass-panel p-4 flex-1 overflow-y-auto animate-fade-in">
              <div className="flex items-center gap-2 mb-4">
                <Globe className="w-4 h-4 text-accent" />
                <span className="text-[13px] font-semibold text-text-primary">
                  Results for <span className="text-accent font-mono">{dnsResult.query}</span>
                </span>
                <span className="text-[11px] text-text-tertiary ml-auto">{dnsResult.records.length} records</span>
              </div>
              {dnsResult.records.length === 0 ? (
                <span className="text-[12px] text-text-tertiary">No records found</span>
              ) : (
                <div className="flex flex-col gap-2">
                  {dnsResult.records.map((record, i) => {
                    const typeInfo = dnsTypeLabel(record.record_type);
                    return (
                      <div key={i} className="flex items-center gap-3 bg-surface rounded-lg px-3 py-2.5
                                               border border-border">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${typeInfo.color} shrink-0 w-12 text-center`}>
                          {typeInfo.label}
                        </span>
                        <span className="text-[12px] text-text-secondary font-mono truncate flex-1">{record.name}</span>
                        <span className="text-[12px] text-text-secondary font-mono font-semibold truncate flex-1">
                          {record.data || "—"}
                        </span>
                        {record.ttl !== null && (
                          <span className="text-[10px] text-text-tertiary font-mono shrink-0">TTL {record.ttl}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── WiFi Tab ── */}
      {activeTab === "wifi" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          <div className="flex items-center justify-end">
            <button
              onClick={loadWifi}
              disabled={wifiLoading}
              className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                         border border-border bg-surface text-text-secondary
                         hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${wifiLoading ? "animate-spin" : ""}`} />
              Refresh
            </button>
          </div>

          {wifiLoading ? (
            <div className="glass-panel p-6 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-accent animate-spin" />
            </div>
          ) : wifiInfo && wifiInfo.connected ? (
            <div className="glass-panel p-5 animate-fade-in">
              <div className="flex items-center gap-4 mb-5">
                <div className="flex items-center justify-center w-12 h-12 rounded-xl bg-success/10">
                  <Wifi className="w-6 h-6 text-success" />
                </div>
                <div className="flex-1">
                  <span className="text-[16px] font-bold text-text-primary block">{wifiInfo.ssid || "Connected"}</span>
                  <span className="text-[12px] text-success/60 font-medium">Connected</span>
                </div>
                {wifiInfo.signal_strength !== null && (
                  <div className="flex items-center gap-3">
                    <SignalBars strength={wifiInfo.signal_strength} />
                    <span className="text-[18px] font-bold text-text-primary tabular-nums">
                      {wifiInfo.signal_strength}%
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                {wifiInfo.channel !== null && (
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Channel</span>
                    <span className="text-[14px] font-bold text-text-secondary">{wifiInfo.channel}</span>
                  </div>
                )}
                {wifiInfo.band && (
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Band</span>
                    <span className="text-[14px] font-bold text-text-secondary">{wifiInfo.band}</span>
                  </div>
                )}
                {wifiInfo.radio_type && (
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Radio</span>
                    <span className="text-[14px] font-bold text-text-secondary">{wifiInfo.radio_type}</span>
                  </div>
                )}
                {wifiInfo.auth_type && (
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Security</span>
                    <span className="text-[14px] font-bold text-text-secondary">{wifiInfo.auth_type}</span>
                  </div>
                )}
                {wifiInfo.receive_rate_mbps !== null && (
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Download</span>
                    <span className="text-[14px] font-bold text-accent">{wifiInfo.receive_rate_mbps} Mbps</span>
                  </div>
                )}
                {wifiInfo.transmit_rate_mbps !== null && (
                  <div className="bg-surface rounded-lg p-3 border border-border">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">Upload</span>
                    <span className="text-[14px] font-bold text-accent">{wifiInfo.transmit_rate_mbps} Mbps</span>
                  </div>
                )}
                {wifiInfo.bssid && (
                  <div className="bg-surface rounded-lg p-3 border border-border col-span-2">
                    <span className="text-[10px] text-text-tertiary uppercase font-semibold block mb-1">BSSID</span>
                    <span className="text-[13px] font-mono text-text-secondary">{wifiInfo.bssid}</span>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="glass-panel p-6 flex flex-col items-center gap-3 animate-fade-in">
              <WifiOff className="w-8 h-8 text-text-tertiary" />
              <span className="text-[13px] text-text-tertiary">Not connected to WiFi</span>
              <span className="text-[11px] text-text-tertiary">WiFi adapter may be disabled or not present</span>
            </div>
          )}
        </div>
      )}

      {/* ── Bandwidth Tab ── */}
      {activeTab === "bandwidth" && (
        <div className="flex flex-col gap-3 flex-1 min-h-0">
          {/* Throughput Cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="glass-panel p-4">
              <div className="flex items-center gap-2 mb-2">
                <ArrowDown className="w-4 h-4 text-success" />
                <span className="text-[11px] text-text-tertiary uppercase font-semibold tracking-wider">Download</span>
              </div>
              <span className="text-[20px] font-bold text-success font-mono">{formatBytes(dlRate)}/s</span>
              {dlHistory.length > 1 && (
                <svg viewBox={`0 0 ${dlHistory.length - 1} 30`} className="w-full h-8 mt-2" preserveAspectRatio="none">
                  <polyline
                    fill="none"
                    stroke="#2ed573"
                    strokeWidth="1.5"
                    points={dlHistory.map((v, i) => {
                      const max = Math.max(...dlHistory, 1);
                      return `${i},${30 - (v / max) * 28}`;
                    }).join(" ")}
                  />
                </svg>
              )}
            </div>
            <div className="glass-panel p-4">
              <div className="flex items-center gap-2 mb-2">
                <ArrowUp className="w-4 h-4 text-warning" />
                <span className="text-[11px] text-text-tertiary uppercase font-semibold tracking-wider">Upload</span>
              </div>
              <span className="text-[20px] font-bold text-warning font-mono">{formatBytes(ulRate)}/s</span>
              {ulHistory.length > 1 && (
                <svg viewBox={`0 0 ${ulHistory.length - 1} 30`} className="w-full h-8 mt-2" preserveAspectRatio="none">
                  <polyline
                    fill="none"
                    stroke="#ffa502"
                    strokeWidth="1.5"
                    points={ulHistory.map((v, i) => {
                      const max = Math.max(...ulHistory, 1);
                      return `${i},${30 - (v / max) * 28}`;
                    }).join(" ")}
                  />
                </svg>
              )}
            </div>
          </div>

          {/* Per-process table */}
          <div className="glass-panel flex-1 overflow-hidden flex flex-col min-h-0">
            <div className="flex items-center gap-3 px-4 h-9 border-b border-border
                             bg-surface text-[10px] font-semibold text-text-tertiary uppercase tracking-wider shrink-0">
              <div className="flex-1">Process</div>
              <div className="w-16 text-right">PID</div>
              <div className="w-24 text-right">Connections</div>
            </div>
            <div className="flex-1 overflow-y-auto">
              {bwLoading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="flex-1 h-3 shimmer" />
                    <div className="w-16 h-3 shimmer" />
                    <div className="w-24 h-3 shimmer" />
                  </div>
                ))
              ) : processBw.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 gap-2">
                  <Network className="w-6 h-6 text-text-tertiary" />
                  <span className="text-[12px] text-text-tertiary">No processes with active connections</span>
                </div>
              ) : (
                processBw.map((p, i) => (
                  <div
                    key={`${p.pid}-${i}`}
                    className="flex items-center gap-3 px-4 py-2.5 border-b border-border/50
                               hover:bg-surface-hover transition-colors duration-100"
                  >
                    <div className="flex-1 min-w-0">
                      <span className={`text-[12px] font-medium truncate block ${i < 3 ? "text-accent" : "text-text-primary"}`}>
                        {p.name}
                      </span>
                    </div>
                    <div className="w-16 text-right">
                      <span className="text-[11px] text-text-tertiary font-mono">{p.pid}</span>
                    </div>
                    <div className="w-24 text-right">
                      <span className={`text-[11px] font-mono font-medium
                                        ${p.connections > 10 ? "text-warning" : p.connections > 5 ? "text-accent" : "text-text-secondary"}`}>
                        {p.connections}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Shared Terminal Panel ───

function TerminalPanel({
  output,
  terminalRef,
  copied,
  onCopy,
  onClear,
}: {
  output: OutputLine[];
  terminalRef: React.RefObject<HTMLDivElement | null>;
  copied: boolean;
  onCopy: () => void;
  onClear: () => void;
}) {
  return (
    <div className="flex flex-col flex-1 glass-panel overflow-hidden min-h-[180px]">
      <div className="flex items-center justify-between px-4 h-9 border-b border-border
                       bg-surface shrink-0">
        <div className="flex items-center gap-2">
          <div className="flex gap-1.5">
            <div className="w-2.5 h-2.5 rounded-full bg-danger/60" />
            <div className="w-2.5 h-2.5 rounded-full bg-warning/60" />
            <div className="w-2.5 h-2.5 rounded-full bg-success/60" />
          </div>
          <span className="text-[11px] text-text-tertiary font-mono ml-2">Output</span>
        </div>
        <div className="flex items-center gap-1">
          <button onClick={onCopy}
            className="flex items-center gap-1 h-6 px-2 rounded text-[10px] font-medium
                       text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all">
            {copied ? <><Check className="w-3 h-3 text-success" /><span className="text-success">Copied</span></> : <><Copy className="w-3 h-3" />Copy</>}
          </button>
          <button onClick={onClear}
            className="flex items-center gap-1 h-6 px-2 rounded text-[10px] font-medium
                       text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all">
            <X className="w-3 h-3" />Clear
          </button>
        </div>
      </div>

      <div ref={terminalRef as React.RefObject<HTMLDivElement>} className="flex-1 overflow-y-auto p-4 bg-[var(--color-terminal-bg)]">
        {output.length === 0 ? (
          <div className="flex items-center justify-center h-full">
            <span className="text-[12px] text-text-tertiary font-mono">
              Enter a host and click Run to begin...
            </span>
          </div>
        ) : (
          <pre className="terminal-output whitespace-pre-wrap break-words">
            {output.map((line, i) => (
              <div key={i} className={line.type === "stderr" ? "stderr" : line.type === "info" ? "info" : "stdout"}>
                {line.text}
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}

// ─── Adapter Field ───

function AdapterField({ label, value, highlight, small }: {
  label: string;
  value: string;
  highlight?: boolean;
  small?: boolean;
}) {
  return (
    <div className="bg-surface rounded-lg px-3 py-2.5 border border-border">
      <span className="text-[10px] text-text-tertiary uppercase font-semibold tracking-wider block mb-1">
        {label}
      </span>
      <span className={`font-mono block truncate
                        ${highlight ? "text-accent font-bold text-[13px]" : small ? "text-[10px] text-text-secondary" : "text-[12px] text-text-secondary"}`}
             title={value}>
        {value}
      </span>
    </div>
  );
}
