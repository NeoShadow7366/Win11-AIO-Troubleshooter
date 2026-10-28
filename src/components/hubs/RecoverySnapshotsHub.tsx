import React, { useMemo } from "react";
import { Camera, History } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const SystemSnapshots = React.lazy(() => import("../SystemSnapshots"));
const RestorePoints = React.lazy(() => import("../RestorePoints"));

export default function RecoverySnapshotsHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "snapshots",
        label: "System Snapshots",
        icon: <Camera className="w-3.5 h-3.5" />,
        subtitle: "Point-in-time software, driver & service configuration diffs",
        render: () => <SystemSnapshots />,
      },
      {
        id: "restorepoints",
        label: "Restore Points",
        icon: <History className="w-3.5 h-3.5" />,
        subtitle: "Windows System Protection checkpoints & rollback",
        render: () => <RestorePoints />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="snapshots"
      ariaLabel="Recovery and Snapshots views"
      tabs={tabs}
      defaultTabId="snapshots"
    />
  );
}
