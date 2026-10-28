import React, { useMemo } from "react";
import { Network, FileEdit } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const NetworkDiagnostics = React.lazy(() => import("../NetworkDiagnostics"));
const HostsFileEditor = React.lazy(() => import("../HostsFileEditor"));

export default function NetworkHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "network",
        label: "Network Diagnostics",
        icon: <Network className="w-3.5 h-3.5" />,
        subtitle: "Adapters, TCP connections, ping, traceroute, DNS & Wi-Fi",
        render: () => <NetworkDiagnostics />,
      },
      {
        id: "hostsfile",
        label: "Hosts File Editor",
        icon: <FileEdit className="w-3.5 h-3.5" />,
        subtitle: "Local domain overrides & curated DNS blocklists",
        render: () => <HostsFileEditor />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="network"
      ariaLabel="Network and Hosts views"
      tabs={tabs}
      defaultTabId="network"
    />
  );
}
