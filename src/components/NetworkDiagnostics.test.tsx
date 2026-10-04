import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import NetworkDiagnostics from "./NetworkDiagnostics";
import { api } from "../api";
import type {
  NetworkInterface,
  NetworkConnection,
  DnsLookupResult,
  AdapterStatistics,
} from "../types";

vi.mock("../api", () => ({
  api: {
    network: {
      getNetworkInterfaces: vi.fn(),
      getActiveConnections: vi.fn(),
      getAdapterStatistics: vi.fn(),
      enableAdapter: vi.fn(),
      disableAdapter: vi.fn(),
      restartAdapter: vi.fn(),
      renewAdapterDhcp: vi.fn(),
      getWifiInfo: vi.fn(),
      getProcessBandwidth: vi.fn(),
      getAdapterThroughput: vi.fn(),
      pingHost: vi.fn(),
      tracerouteHost: vi.fn(),
      dnsLookup: vi.fn(),
    },
  },
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
}));

describe("NetworkDiagnostics component", () => {
  const sampleInterfaces: NetworkInterface[] = [
    {
      name: "Ethernet 1",
      description: "Intel(R) Ethernet Controller I225-V",
      status: "Up",
      mac_address: "00:11:22:33:44:55",
      link_speed: "2.5 Gbps",
      interface_type: "Ethernet 802.3",
      ipv4_address: "192.168.1.100",
      subnet_prefix: 24,
      ipv6_address: "fe80::1",
      gateway: "192.168.1.1",
      dns_servers: "1.1.1.1, 8.8.8.8",
      dhcp_enabled: true,
      interface_index: 12,
    },
    {
      name: "Wi-Fi",
      description: "Intel(R) Wi-Fi 6E AX211",
      status: "Down",
      mac_address: "AA:BB:CC:DD:EE:FF",
      link_speed: null,
      interface_type: "Native 802.11",
      ipv4_address: null,
      subnet_prefix: null,
      ipv6_address: null,
      gateway: null,
      dns_servers: null,
      dhcp_enabled: true,
      interface_index: 15,
    },
  ];

  const sampleConnections: NetworkConnection[] = [
    {
      local_address: "192.168.1.100",
      local_port: 54321,
      remote_address: "142.250.190.46",
      remote_port: 443,
      state: "Established",
      process_id: 1234,
      process_name: "chrome",
    },
  ];

  const sampleStats: AdapterStatistics = {
    bytes_sent: 10485760,
    bytes_received: 52428800,
    unicast_packets_sent: 15000,
    unicast_packets_received: 35000,
    outbound_discarded: 0,
    inbound_discarded: 0,
    outbound_errors: 0,
    inbound_errors: 0,
  };

  const sampleDns: DnsLookupResult = {
    query: "google.com",
    records: [
      { name: "google.com", record_type: 1, data: "142.250.190.46", ttl: 300 },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.network.getNetworkInterfaces).mockResolvedValue(sampleInterfaces);
    vi.mocked(api.network.getActiveConnections).mockResolvedValue(sampleConnections);
    vi.mocked(api.network.getAdapterStatistics).mockResolvedValue(sampleStats);
    vi.mocked(api.network.dnsLookup).mockResolvedValue(sampleDns);
  });

  it("loads and displays network interfaces on mount", async () => {
    render(<NetworkDiagnostics />);

    expect(await screen.findByText("Ethernet 1")).toBeInTheDocument();
    expect(screen.getByText("Intel(R) Ethernet Controller I225-V")).toBeInTheDocument();
    expect(screen.getByText("192.168.1.100")).toBeInTheDocument();
    expect(screen.getByText("Wi-Fi")).toBeInTheDocument();
  });

  it("switches to connections tab and renders active TCP sockets", async () => {
    render(<NetworkDiagnostics />);

    const connsTab = screen.getByRole("button", { name: /Connections/i });
    fireEvent.click(connsTab);

    expect(await screen.findByText("chrome")).toBeInTheDocument();
    expect(screen.getByText("142.250.190.46:443")).toBeInTheDocument();
    expect(screen.getByText("Established")).toBeInTheDocument();
  });

  it("performs DNS lookup when submitted", async () => {
    render(<NetworkDiagnostics />);

    const dnsTab = screen.getByRole("button", { name: /DNS Lookup/i });
    fireEvent.click(dnsTab);

    const input = await screen.findByPlaceholderText(/Domain name/i);
    fireEvent.change(input, { target: { value: "google.com" } });

    const lookupBtn = screen.getByRole("button", { name: /^Lookup$/i });
    fireEvent.click(lookupBtn);

    await waitFor(() => {
      expect(api.network.dnsLookup).toHaveBeenCalledWith("google.com");
    });
    expect(await screen.findByText("142.250.190.46")).toBeInTheDocument();
  });
});
