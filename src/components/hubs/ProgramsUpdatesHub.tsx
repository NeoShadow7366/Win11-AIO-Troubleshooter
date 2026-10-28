import React, { useMemo } from "react";
import { Package, CloudDownload } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const InstalledPrograms = React.lazy(() => import("../InstalledPrograms"));
const WindowsUpdate = React.lazy(() => import("../WindowsUpdate"));

export default function ProgramsUpdatesHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "programs",
        label: "Installed Programs",
        icon: <Package className="w-3.5 h-3.5" />,
        subtitle: "Installed Win32/Store software, versions, sizes & uninstall",
        render: () => <InstalledPrograms />,
      },
      {
        id: "windowsupdate",
        label: "Windows Update",
        icon: <CloudDownload className="w-3.5 h-3.5" />,
        subtitle: "Installed KB history & pending OS/driver updates",
        render: () => <WindowsUpdate />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="programs"
      ariaLabel="Programs and Windows Update views"
      tabs={tabs}
      defaultTabId="programs"
    />
  );
}
