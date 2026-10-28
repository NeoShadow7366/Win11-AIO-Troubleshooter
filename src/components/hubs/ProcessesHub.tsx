import React, { useMemo } from "react";
import { Cpu, Search, BarChart3, Users } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const ProcessManager = React.lazy(() => import("../ProcessManager"));
const AppInsights = React.lazy(() => import("../AppInsights"));
const AppHistory = React.lazy(() => import("../AppHistory"));
const UsersPage = React.lazy(() => import("../UsersPage"));

export default function ProcessesHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "processes",
        label: "Live Processes",
        icon: <Cpu className="w-3.5 h-3.5" />,
        subtitle: "Real-time CPU, memory, affinity, DLLs & network inspection",
        render: () => <ProcessManager />,
      },
      {
        id: "appinsights",
        label: "App Insights",
        icon: <Search className="w-3.5 h-3.5" />,
        subtitle: "Grouped applications with correlated event logs & paths",
        render: () => <AppInsights />,
      },
      {
        id: "apphistory",
        label: "Resource History",
        icon: <BarChart3 className="w-3.5 h-3.5" />,
        subtitle: "Aggregated CPU, memory & disk I/O consumption per app",
        render: () => <AppHistory />,
      },
      {
        id: "users",
        label: "User Sessions",
        icon: <Users className="w-3.5 h-3.5" />,
        subtitle: "Logged-in Windows user sessions & account resource usage",
        render: () => <UsersPage />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="processes"
      ariaLabel="Processes and Applications views"
      tabs={tabs}
      defaultTabId="processes"
    />
  );
}
