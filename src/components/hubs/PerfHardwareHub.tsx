import React, { useMemo } from "react";
import { Activity, Thermometer, Battery } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const PerformanceMonitor = React.lazy(() => import("../PerformanceMonitor"));
const HardwareHealth = React.lazy(() => import("../HardwareHealth"));
const PowerPlanManager = React.lazy(() => import("../PowerPlanManager"));

export default function PerfHardwareHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "perfmon",
        label: "Live Performance",
        icon: <Activity className="w-3.5 h-3.5" />,
        subtitle: "Multi-window CPU, RAM, GPU, Disk I/O & Network telemetry",
        render: () => <PerformanceMonitor />,
      },
      {
        id: "hardware",
        label: "Hardware & Sensors",
        icon: <Thermometer className="w-3.5 h-3.5" />,
        subtitle: "CPU/GPU thermals, memory DIMMs & S.M.A.R.T. drive health",
        render: () => <HardwareHealth />,
      },
      {
        id: "powerplans",
        label: "Power Plans",
        icon: <Battery className="w-3.5 h-3.5" />,
        subtitle: "Active power profile, sleep timeouts & energy tuning",
        render: () => <PowerPlanManager />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="perfmon"
      ariaLabel="Performance and Hardware views"
      tabs={tabs}
      defaultTabId="perfmon"
    />
  );
}
