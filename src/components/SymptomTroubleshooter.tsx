import React, { useState } from "react";
import {
  Thermometer,
  Skull,
  Wifi,
  HardDrive,
  ChevronDown,
  ChevronUp,
  ArrowRight,
  Compass,
} from "lucide-react";
import { useNavigate } from "./Layout";
import type { NavigationIntentInput } from "../hooks/useNavigationIntent";

interface GuidedStep {
  label: string;
  detail: string;
  page: string;
  intent?: NavigationIntentInput;
}

export interface SymptomWorkflow {
  id: string;
  title: string;
  subtitle: string;
  accentClass: string;
  iconBgClass: string;
  icon: React.ReactNode;
  steps: GuidedStep[];
}

export const SYMPTOM_WORKFLOWS: SymptomWorkflow[] = [
  {
    id: "slow-pc",
    title: "PC is Slow or Hot",
    subtitle: "High CPU/RAM load, thermal throttling, or heavy boot apps",
    accentClass: "text-warning",
    iconBgClass: "bg-warning/15 text-warning",
    icon: <Thermometer className="w-4 h-4" />,
    steps: [
      {
        label: "Inspect High-CPU / Memory Processes",
        detail: "Identify runaway background tasks or memory leaks",
        page: "processes",
      },
      {
        label: "Check CPU/GPU Thermals & S.M.A.R.T.",
        detail: "Verify temperatures and SSD/HDD wear indicators",
        page: "hardware",
      },
      {
        label: "Audit High-Impact Startup Apps",
        detail: "Disable non-essential autorun apps slowing boot",
        page: "startup",
      },
      {
        label: "Review Active Power Plan",
        detail: "Switch from Power Saver to Balanced or High Performance",
        page: "powerplans",
      },
    ],
  },
  {
    id: "crashed-bsod",
    title: "PC Crashed or Blue Screen",
    subtitle: "BSOD stop codes, Kernel-Power 41 reboots, or driver faults",
    accentClass: "text-danger",
    iconBgClass: "bg-danger/15 text-danger",
    icon: <Skull className="w-4 h-4" />,
    steps: [
      {
        label: "Run Root-Cause Hypothesis Engine",
        detail: "Analyze WER reports, dump config, and recent driver changes",
        page: "bsod",
        intent: { tab: "investigation" },
      },
      {
        label: "Open ±5m Correlated Crash Timeline",
        detail: "See critical events right before unexpected reboots",
        page: "crashtimeline",
      },
      {
        label: "Audit Problem or Unsigned Drivers",
        detail: "Filter kernel/device drivers by error status",
        page: "drivers",
      },
      {
        label: "Run DISM & SFC System File Repair",
        detail: "Verify and repair corrupted Windows system binaries",
        page: "quicktools",
        intent: { query: "SFC" },
      },
    ],
  },
  {
    id: "network-issues",
    title: "Internet or Wi-Fi Issues",
    subtitle: "DNS lookup failures, high latency, or dropped connections",
    accentClass: "text-accent",
    iconBgClass: "bg-accent/15 text-accent",
    icon: <Wifi className="w-4 h-4" />,
    steps: [
      {
        label: "Test Ping, Traceroute & Wi-Fi Signal",
        detail: "Isolate router vs. ISP vs. DNS latency",
        page: "network",
      },
      {
        label: "Flush Stale DNS Resolver Cache",
        detail: "Safe 2-second fix when sites fail to resolve",
        page: "quicktools",
        intent: { query: "Flush DNS", toolId: "flush_dns" },
      },
      {
        label: "Inspect Hosts File Overrides",
        detail: "Check for stale domain redirects or blocklists",
        page: "hostsfile",
      },
      {
        label: "Escalate to TCP/IP or Winsock Reset",
        detail: "Reset corrupted network stack (requires reboot)",
        page: "quicktools",
        intent: { query: "Reset" },
      },
    ],
  },
  {
    id: "disk-full",
    title: "Disk Almost Full",
    subtitle: "Low C: free space, bloated temp folders, or large files",
    accentClass: "text-success",
    iconBgClass: "bg-success/15 text-success",
    icon: <HardDrive className="w-4 h-4" />,
    steps: [
      {
        label: "Find Largest Files on Disk",
        detail: "Locate multi-gigabyte installers, ISOs, or logs",
        page: "diskanalyzer",
        intent: { tab: "largest" },
      },
      {
        label: "Run Quick Temp & Cache Tune-Up",
        detail: "Safely clear %TEMP% and Windows caches in ~60s",
        page: "quicktools",
        intent: { tab: "quicktools", query: "Clear Temp" },
      },
      {
        label: "Uninstall Unused Large Applications",
        detail: "Sort installed programs by disk footprint",
        page: "programs",
      },
    ],
  },
];

const COLLAPSED_STORAGE_KEY = "aio-symptom-strip-collapsed";

export default function SymptomTroubleshooter() {
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSED_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const [selectedSymptomId, setSelectedSymptomId] = useState<string | null>(null);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSED_STORAGE_KEY, String(next));
      } catch {}
      if (next) setSelectedSymptomId(null);
      return next;
    });
  };

  const activeWorkflow = SYMPTOM_WORKFLOWS.find((w) => w.id === selectedSymptomId) ?? null;

  const handleStepClick = (step: GuidedStep) => {
    if (step.intent) {
      navigate(step.page, step.intent);
    } else {
      navigate(step.page);
    }
  };

  return (
    <section aria-label="Guided troubleshooting workflows" className="glass-panel p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center w-7 h-7 rounded-lg bg-accent/15 text-accent shrink-0">
            <Compass className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-[13px] font-semibold text-text-primary">
              What issue are you solving?
            </h2>
            <p className="text-[11px] text-text-tertiary">
              Choose a symptom for a guided step-by-step diagnostic workflow
            </p>
          </div>
        </div>
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand guided troubleshooter" : "Collapse guided troubleshooter"}
          onClick={toggleCollapsed}
          className="flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-medium
                     text-text-tertiary hover:text-text-primary hover:bg-surface-hover
                     border border-transparent hover:border-border transition-all"
        >
          <span>{collapsed ? "Show Workflows" : "Hide"}</span>
          {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
        </button>
      </div>

      {!collapsed && (
        <div className="mt-3.5 flex flex-col gap-3 animate-fade-in">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2.5">
            {SYMPTOM_WORKFLOWS.map((workflow) => {
              const isSelected = selectedSymptomId === workflow.id;
              return (
                <button
                  key={workflow.id}
                  type="button"
                  aria-expanded={isSelected}
                  onClick={() =>
                    setSelectedSymptomId((prev) => (prev === workflow.id ? null : workflow.id))
                  }
                  className={`flex items-start gap-3 p-3 rounded-xl text-left border transition-all duration-150
                    ${
                      isSelected
                        ? "bg-surface-hover border-accent/40 ring-1 ring-accent/20"
                        : "bg-surface/60 border-border hover:bg-surface-hover hover:border-border-hover"
                    }`}
                >
                  <div
                    className={`flex items-center justify-center w-8 h-8 rounded-lg shrink-0 mt-0.5 ${workflow.iconBgClass}`}
                  >
                    {workflow.icon}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12.5px] font-semibold text-text-primary truncate">
                        {workflow.title}
                      </span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 text-text-tertiary shrink-0 transition-transform duration-150 ${
                          isSelected ? "rotate-180 text-accent" : ""
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-text-tertiary leading-snug mt-0.5 line-clamp-2">
                      {workflow.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {activeWorkflow && (
            <div className="rounded-xl bg-surface border border-border p-3.5 animate-fade-in">
              <div className="flex items-center justify-between mb-2.5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.1em] text-text-tertiary">
                  Recommended Diagnostic Sequence — {activeWorkflow.title}
                </span>
                <span className="text-[10.5px] text-text-tertiary">
                   Ordered least disruptive → deepest fix
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {activeWorkflow.steps.map((step, idx) => (
                  <button
                    key={step.label}
                    type="button"
                    onClick={() => handleStepClick(step)}
                    className="flex items-center gap-3 p-2.5 rounded-lg bg-bg-base/60 border border-border
                               hover:border-accent/30 hover:bg-surface-hover text-left group transition-all"
                  >
                    <span className="flex items-center justify-center w-5 h-5 rounded-full bg-accent/15 text-accent text-[10.5px] font-bold shrink-0">
                      {idx + 1}
                    </span>
                    <div className="flex-1 min-w-0">
                      <span className="text-[12px] font-medium text-text-primary group-hover:text-accent transition-colors block truncate">
                        {step.label}
                      </span>
                      <span className="text-[10.5px] text-text-tertiary block truncate">
                        {step.detail}
                      </span>
                    </div>
                    <ArrowRight className="w-3.5 h-3.5 text-text-tertiary group-hover:text-accent group-hover:translate-x-0.5 transition-all shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
