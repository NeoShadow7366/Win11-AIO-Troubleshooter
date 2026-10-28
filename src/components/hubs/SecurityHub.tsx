import React, { useMemo } from "react";
import { ShieldCheck, Shield } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const SecurityDashboard = React.lazy(() => import("../SecurityDashboard"));
const FirewallViewer = React.lazy(() => import("../FirewallViewer"));

export default function SecurityHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "security",
        label: "Security Posture",
        icon: <ShieldCheck className="w-3.5 h-3.5" />,
        subtitle: "Defender, BitLocker, UAC, listening ports & security updates",
        render: () => <SecurityDashboard />,
      },
      {
        id: "firewall",
        label: "Firewall Rules",
        icon: <Shield className="w-3.5 h-3.5" />,
        subtitle: "Inbound/outbound Windows Firewall rules & presets",
        render: () => <FirewallViewer />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="security"
      ariaLabel="Security and Firewall views"
      tabs={tabs}
      defaultTabId="security"
    />
  );
}
