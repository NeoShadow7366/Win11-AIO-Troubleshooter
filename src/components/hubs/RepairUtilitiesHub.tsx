import React, { useMemo } from "react";
import { Wrench, MonitorCheck } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const QuickTools = React.lazy(() => import("../QuickTools"));
const OsTools = React.lazy(() => import("../OsTools"));

export default function RepairUtilitiesHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "quicktools",
        label: "Repair & Tune-Up",
        icon: <Wrench className="w-3.5 h-3.5" />,
        subtitle: "Guided Quick Tune-Up, Deep OS Repair & streaming CLI tools",
        render: () => <QuickTools />,
      },
      {
        id: "ostools",
        label: "Windows Snap-ins",
        icon: <MonitorCheck className="w-3.5 h-3.5" />,
        subtitle: "Catalog of native Windows 11 administrative & diagnostic tools",
        render: () => <OsTools />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="quicktools"
      ariaLabel="Repair and System Utilities views"
      tabs={tabs}
      defaultTabId="quicktools"
    />
  );
}
