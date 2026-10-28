import React, { useMemo } from "react";
import { Power, CalendarClock } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const StartupManager = React.lazy(() => import("../StartupManager"));
const TaskScheduler = React.lazy(() => import("../TaskScheduler"));

export default function StartupTasksHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "startup",
        label: "Startup Apps",
        icon: <Power className="w-3.5 h-3.5" />,
        subtitle: "Boot impact ratings, BIOS time & autorun toggles",
        render: () => <StartupManager />,
      },
      {
        id: "taskscheduler",
        label: "Scheduled Tasks",
        icon: <CalendarClock className="w-3.5 h-3.5" />,
        subtitle: "Background Windows tasks, triggers & on-demand execution",
        render: () => <TaskScheduler />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="startup"
      ariaLabel="Startup and Scheduled Tasks views"
      tabs={tabs}
      defaultTabId="startup"
    />
  );
}
