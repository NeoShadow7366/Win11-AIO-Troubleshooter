import React, { useMemo } from "react";
import { Search, Layers, Skull, HeartPulse } from "lucide-react";
import { FluentPivotHub, type PivotTabDefinition } from "../FluentPivotBar";

const CrashInvestigation = React.lazy(() => import("../CrashInvestigation"));
const CrashTimeline = React.lazy(() => import("../CrashTimeline"));
const BsodAnalyzer = React.lazy(() => import("../BsodAnalyzer"));
const ReliabilityHistory = React.lazy(() => import("../ReliabilityHistory"));

export default function StabilityCenterHub() {
  const tabs = useMemo<PivotTabDefinition[]>(
    () => [
      {
        id: "investigation",
        label: "Root-Cause Hypotheses",
        icon: <Search className="w-3.5 h-3.5" />,
        subtitle: "Automated crash hypothesis engine, WER reports & dump config",
        render: () => <CrashInvestigation />,
      },
      {
        id: "crashtimeline",
        label: "Crash Timeline",
        icon: <Layers className="w-3.5 h-3.5" />,
        subtitle: "±5m correlated timeline of BSODs, Kernel-Power 41 & errors",
        render: () => <CrashTimeline />,
      },
      {
        id: "bsod",
        label: "BSOD & Minidumps",
        icon: <Skull className="w-3.5 h-3.5" />,
        subtitle: "Minidump stack/module inspection & bugcheck history",
        render: () => <BsodAnalyzer embeddedInHub />,
      },
      {
        id: "reliability",
        label: "Reliability Monitor",
        icon: <HeartPulse className="w-3.5 h-3.5" />,
        subtitle: "Daily 1–10 stability index & failure breakdown",
        render: () => <ReliabilityHistory />,
      },
    ],
    []
  );

  return (
    <FluentPivotHub
      hubId="bsod"
      ariaLabel="Stability and Crash Center views"
      tabs={tabs}
      defaultTabId="investigation"
    />
  );
}
