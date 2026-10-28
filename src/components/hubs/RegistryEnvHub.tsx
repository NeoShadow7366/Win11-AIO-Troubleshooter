import React, { useMemo } from "react";
import { BookKey, Terminal } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const RegistryBrowser = React.lazy(() => import("../RegistryBrowser"));
const EnvironmentVars = React.lazy(() => import("../EnvironmentVars"));

export default function RegistryEnvHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "registry",
        label: "Registry Browser",
        icon: <BookKey className="w-3.5 h-3.5" />,
        subtitle: "HKCU/HKLM inspector, reversible presets & backup history",
        render: () => <RegistryBrowser />,
      },
      {
        id: "envvars",
        label: "Environment Variables",
        icon: <Terminal className="w-3.5 h-3.5" />,
        subtitle: "User/System variables & structured PATH editor",
        render: () => <EnvironmentVars />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="registry"
      ariaLabel="Registry and Environment views"
      tabs={tabs}
      defaultTabId="registry"
    />
  );
}
