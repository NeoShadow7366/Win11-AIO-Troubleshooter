import React, { useMemo } from "react";
import { Settings, Zap, CircuitBoard } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const ServicesManager = React.lazy(() => import("../ServicesManager"));
const ServiceInsights = React.lazy(() => import("../ServiceInsights"));
const DriverManager = React.lazy(() => import("../DriverManager"));

export default function ServicesDriversHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "services",
        label: "Services",
        icon: <Settings className="w-3.5 h-3.5" />,
        subtitle: "Start, stop, restart & configure service startup type",
        render: () => <ServicesManager />,
      },
      {
        id: "serviceinsights",
        label: "Service Event Logs",
        icon: <Zap className="w-3.5 h-3.5" />,
        subtitle: "Service dependencies, binaries & correlated Windows events",
        render: () => <ServiceInsights />,
      },
      {
        id: "drivers",
        label: "Device Drivers",
        icon: <CircuitBoard className="w-3.5 h-3.5" />,
        subtitle: "Installed kernel/hardware drivers, signing status & problem codes",
        render: () => <DriverManager />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="services"
      ariaLabel="Services and Drivers views"
      tabs={tabs}
      defaultTabId="services"
    />
  );
}
