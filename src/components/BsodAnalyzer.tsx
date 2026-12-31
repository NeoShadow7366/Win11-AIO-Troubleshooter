import { useEffect, useRef, useState, useCallback, lazy, Suspense } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { open } from "@tauri-apps/plugin-shell";
import {
  RefreshCw,
  CheckCircle2,
  FileArchive,
  AlertOctagon,
  ExternalLink,
  FolderOpen,
  FileText,
  Loader2,
  ChevronRight,
  Hash,
  Clock,
  Cpu,
  Info,
  X,
  Shield,
} from "lucide-react";
import type { MinidumpInfo, BsodRecord, DumpAnalysis } from "../types";
import { useAdmin } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import { matchBugCheckInsight } from "../utils/errorSignatures";
import ErrorInsightCard from "./ErrorInsightCard";

const CrashInvestigation = lazy(() => import("./CrashInvestigation"));

type BsodTab = "analysis" | "investigation";

export default function BsodAnalyzer({ embeddedInHub = false }: { embeddedInHub?: boolean } = {}) {
  const [dumps, setDumps] = useState<MinidumpInfo[]>([]);
  const [bsods, setBsods] = useState<BsodRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const { isAdmin, promptAdmin } = useAdmin();
  const { navigateWithIntent } = useNavigationIntent();
  const { showToast } = useToast();
  const [activeTab, setActiveTab] = useState<BsodTab>("analysis");
  const effectiveTab: BsodTab = embeddedInHub ? "analysis" : activeTab;

  // Selected dump analysis
  const [selectedDump, setSelectedDump] = useState<MinidumpInfo | null>(null);
  const [analysis, setAnalysis] = useState<DumpAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [selectedBsod, setSelectedBsod] = useState<number | null>(null);
  const dumpSeqRef = useRef(0);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [d, b] = await Promise.all([
        api.events.getMinidumps(),
        api.events.getBsodHistory(),
      ]);
      setDumps(d);
      setBsods(b);
    } catch (err) {
      showToast("Failed to load BSOD data", "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSelectDump = async (dump: MinidumpInfo) => {
    if (selectedDump?.filename === dump.filename) {
      dumpSeqRef.current++;
      setSelectedDump(null);
      setAnalysis(null);
      setAnalyzing(false);
      return;
    }
    const seq = ++dumpSeqRef.current;
    setSelectedDump(dump);
    setSelectedBsod(null);
    setAnalyzing(true);
    setAnalysis(null);
    try {
      const result = await api.events.analyzeDump(dump.full_path);
      if (seq !== dumpSeqRef.current) return;
      setAnalysis(result);
    } catch (err) {
      if (seq !== dumpSeqRef.current) return;
      showToast("Failed to analyze dump file", "error");
    } finally {
      if (seq === dumpSeqRef.current) {
        setAnalyzing(false);
      }
    }
  };

  const handleSearchWeb = () => {
    if (!analysis) return;
    const parts = [analysis.bug_check_code];
    if (analysis.faulting_module) parts.push(analysis.faulting_module);
    parts.push("BSOD Windows");
    const query = encodeURIComponent(parts.join(" "));
    open(`https://www.google.com/search?q=${query}`);
  };

  const handleSelectBsod = (idx: number) => {
    dumpSeqRef.current++;
    setAnalyzing(false);
    if (selectedBsod === idx && !selectedDump) {
      setSelectedBsod(null);
      return;
    }
    setSelectedBsod(idx);
    setSelectedDump(null);
    setAnalysis(null);
  };

  const handleSearchBsodWeb = (bsod: BsodRecord) => {
    const parts = [bsod.bugcheck_code];
    if (bsod.description) parts.push(bsod.description.substring(0, 60));
    parts.push("BSOD Windows fix");
    const query = encodeURIComponent(parts.join(" "));
    open(`https://www.google.com/search?q=${query}`);
  };

  const handleOpenFile = () => {
    if (!selectedDump) return;
    api.events.openDumpFile(selectedDump.full_path);
  };

  const handleOpenFolder = () => {
    if (!selectedDump) return;
    api.events.openDumpFolder(selectedDump.full_path);
  };

  const formatKB = (kb: number): string => {
    if (kb < 1024) return `${kb} KB`;
    return `${(kb / 1024).toFixed(1)} MB`;
  };

  const hasData = dumps.length > 0 || bsods.length > 0;

  return (
    <div className="flex flex-col gap-5 h-full animate-fade-in">
      {/* Tab Navigation (hidden when embedded inside StabilityCenterHub) */}
      {!embeddedInHub && (
        <div className="flex items-center gap-1 bg-surface rounded-lg p-1 border border-border w-fit">
          <button
            onClick={() => setActiveTab("analysis")}
            className={`px-4 py-2 rounded-md text-xs font-medium transition-all duration-200 ${
              activeTab === "analysis"
                ? "bg-accent/10 text-accent shadow-sm"
                : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
            }`}
          >
            BSOD Analysis
          </button>
          <button
            onClick={() => setActiveTab("investigation")}
            className={`px-4 py-2 rounded-md text-xs font-medium transition-all duration-200 ${
              activeTab === "investigation"
                ? "bg-accent/10 text-accent shadow-sm"
                : "text-text-secondary hover:text-text-primary hover:bg-surface-hover"
            }`}
          >
            🔍 Crash Investigation
          </button>
        </div>
      )}

      {/* Crash Investigation Tab */}
      {effectiveTab === "investigation" && (
        <Suspense fallback={<div className="h-48 shimmer" />}>
          <CrashInvestigation />
        </Suspense>
      )}

      {/* BSOD Analysis Tab */}
      {effectiveTab === "analysis" && <>
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-text-tertiary">
          {loading ? "Loading..." : <>{""}<span className="font-bold text-accent">{dumps.length}</span>{` dump file${dumps.length !== 1 ? "s" : ""}, `}<span className="font-bold text-accent">{bsods.length}</span>{` BSOD record${bsods.length !== 1 ? "s" : ""}`}</>}
        </span>
        <button
          id="bsod-refresh"
          onClick={fetchData}
          className="flex items-center justify-center w-9 h-9 rounded-lg
                     bg-surface border border-border text-text-secondary
                     hover:bg-surface-hover hover:text-text-primary transition-all duration-200"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* BSOD Crash Timeline */}
      {!loading && bsods.length > 1 && (() => {
        // Group by month
        const monthMap = new Map<string, number>();
        bsods.forEach((b) => {
          const d = new Date(b.date);
          const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
          monthMap.set(key, (monthMap.get(key) || 0) + 1);
        });
        const months = Array.from(monthMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));
        const maxCount = Math.max(...months.map(([, c]) => c));

        return (
          <div className="glass-panel p-4">
            <h3 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-3">
              Crash Frequency
            </h3>
            <div className="flex items-end gap-1 h-16">
              {months.map(([month, count]) => {
                const pct = maxCount > 0 ? (count / maxCount) * 100 : 0;
                const color = count >= 3 ? "#ff4757" : count >= 2 ? "#ffa502" : "#60CDFF";
                return (
                  <div key={month} className="flex-1 flex flex-col items-center gap-1 group" title={`${month}: ${count} crash${count !== 1 ? "es" : ""}`}>
                    <span className="text-[10.5px] text-white/0 group-hover:text-text-secondary transition-colors tabular-nums">
                      {count}
                    </span>
                    <div className="w-full flex flex-col justify-end" style={{ height: "40px" }}>
                      <div
                        className="w-full rounded-t transition-all duration-200 hover:opacity-90 hover:scale-y-105 origin-bottom"
                        style={{
                          height: `${Math.max(pct, 8)}%`,
                          backgroundColor: color,
                          opacity: 0.8,
                        }}
                      />
                    </div>
                    <span className="text-[10.5px] text-text-tertiary tabular-nums">
                      {month.slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {loading ? (
        <div className="flex flex-col gap-4 flex-1">
          <div className="glass-panel p-4 flex flex-col gap-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="h-10 shimmer rounded-lg" />
            ))}
          </div>
        </div>
      ) : !hasData ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 text-center">
          {!isAdmin ? (
            /* Non-admin: show admin required message */
            <>
              <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-warning/10">
                <Shield className="w-8 h-8 text-warning" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-text-primary mb-1">
                  Administrator Required
                </h3>
                <p className="text-[13px] text-text-tertiary max-w-md leading-relaxed">
                  BSOD crash dumps and event logs require administrator privileges
                  to access. Relaunch the app as admin to view crash history.
                </p>
                <button
                  type="button"
                  onClick={promptAdmin}
                  className="mt-3 inline-flex items-center gap-2 h-9 px-4 rounded-lg text-[12.5px] font-medium
                             bg-accent/90 text-on-accent hover:bg-accent transition-all duration-200"
                >
                  <Shield className="w-3.5 h-3.5" />
                  Relaunch as Admin
                </button>
              </div>
            </>
          ) : (
            /* Admin but no data: system is stable */
            <>
              <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-success/10">
                <CheckCircle2 className="w-8 h-8 text-success" />
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-text-primary mb-1">
                  No BSOD Records Found
                </h3>
                <p className="text-[13px] text-text-tertiary max-w-md leading-relaxed">
                  Your system appears stable! No blue screen crash dumps or
                  BSOD history entries were detected. Keep up the good work! 🎉
                </p>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex flex-1 gap-4 min-h-0">
          {/* Left: Dump List + BSOD History */}
          <div className={`flex flex-col gap-4 overflow-y-auto transition-all duration-300 ${
            selectedDump || selectedBsod !== null ? "w-[350px] min-w-[350px]" : "w-full"
          }`}>
            {/* Minidump Files */}
            {dumps.length > 0 && (
              <section>
                <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1 flex items-center gap-2">
                  <FileArchive className="w-3.5 h-3.5" />
                  Minidump Files
                </h2>
                <div className="glass-panel overflow-hidden">
                  {dumps.map((dump, idx) => (
                    <div
                      key={dump.filename}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleSelectDump(dump)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectDump(dump);
                        }
                      }}
                      className={`flex items-center px-4 h-[42px] text-[13px] cursor-pointer
                                 border-b border-border transition-all duration-200
                                 ${selectedDump?.filename === dump.filename
                                   ? "bg-accent/[0.08] border-l-2 border-l-accent"
                                   : idx % 2 === 0
                                     ? "bg-transparent hover:bg-surface border-l-2 border-l-accent/40"
                                     : "bg-surface/50 hover:bg-surface border-l-2 border-l-accent/40"
                                 }`}
                    >
                      <FileArchive className="w-4 h-4 text-accent/50 shrink-0 mr-3" />
                      <div className="flex-1 min-w-0">
                        <span className="text-text-primary font-mono text-[12px] truncate block">
                          {dump.filename}
                        </span>
                        <div className="flex items-center gap-3 text-[10px] text-text-tertiary">
                          <span className="font-mono tabular-nums">{dump.date_created}</span>
                          <span>{formatKB(dump.size_kb)}</span>
                        </div>
                      </div>
                      <ChevronRight className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* BSOD History */}
            {bsods.length > 0 && (
              <section>
                <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1 flex items-center gap-2">
                  <AlertOctagon className="w-3.5 h-3.5" />
                  BSOD History
                </h2>
                <div className="flex flex-col gap-3">
                  {bsods.map((bsod, idx) => {
                    const isSelected = !selectedDump && selectedBsod === idx;
                    return (
                      <div
                        key={idx}
                        role="button"
                        tabIndex={0}
                        onClick={() => handleSelectBsod(idx)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            handleSelectBsod(idx);
                          }
                        }}
                        className={`glass-panel p-4 cursor-pointer transition-all duration-300
                                   border-l-2 ${isSelected
                                     ? "border-l-accent bg-accent/[0.04]"
                                     : "border-l-danger/40 hover:bg-surface-hover shadow-[0_0_12px_rgba(255,71,87,0.15)] hover:shadow-[0_0_16px_rgba(255,71,87,0.25)]"}`}
                      >
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-3">
                            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-danger/15">
                              <AlertOctagon className="w-4 h-4 text-danger" />
                            </div>
                            <div>
                              <span className="text-base font-bold font-mono text-danger/90 tracking-wider">
                                {bsod.bugcheck_code}
                              </span>
                              <p className="text-[12px] text-text-secondary mt-0.5 line-clamp-2">
                                {bsod.description}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 ml-4">
                            <span className="text-[11px] text-text-tertiary font-mono tabular-nums">
                              {bsod.date}
                            </span>
                            <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
                          </div>
                        </div>

                        {bsod.parameters && (
                          <div className="bg-surface rounded-md px-2.5 py-1.5 mt-1">
                            <span className="text-[10.5px] text-text-tertiary uppercase tracking-wider font-semibold">
                              Parameters
                            </span>
                            <p className="text-[11px] text-text-secondary font-mono truncate mt-0.5">
                              {bsod.parameters}
                            </p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          {/* Right: Dump Analysis Panel */}
          {selectedDump && (
            <div className="flex-1 glass-panel-strong flex flex-col overflow-hidden animate-slide-in min-w-0">
              {/* Panel Header */}
              <div className="flex items-center justify-between px-4 h-11 border-b border-border shrink-0">
                <div className="flex items-center gap-2">
                  <Info className="w-4 h-4 text-accent" />
                  <span className="text-[13px] font-semibold text-text-primary">Dump Analysis</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-text-tertiary font-mono truncate max-w-[200px]">{selectedDump.filename}</span>
                  <button
                    type="button"
                    aria-label="Close dump analysis"
                    onClick={() => {
                      setSelectedDump(null);
                      setAnalysis(null);
                    }}
                    className="flex items-center justify-center w-7 h-7 rounded-md
                               text-text-tertiary hover:text-text-secondary hover:bg-surface-hover
                               transition-all duration-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 px-4 py-3 border-b border-border shrink-0">
                <button
                  onClick={handleSearchWeb}
                  disabled={!analysis}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                             bg-accent/10 text-accent/80 hover:bg-accent/20 hover:text-accent
                             disabled:opacity-40 transition-all duration-200 border border-accent/20"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Search Web
                </button>
                <button
                  onClick={handleOpenFile}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                             bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary
                             transition-all duration-200 border border-border"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Open File
                </button>
                <button
                  onClick={handleOpenFolder}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                             bg-surface text-text-secondary hover:bg-surface-hover hover:text-text-primary
                             transition-all duration-200 border border-border"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  Open Folder
                </button>
              </div>

              {/* Analysis Content */}
              <div className="flex-1 overflow-y-auto p-4">
                {analyzing ? (
                  <div className="flex flex-col items-center justify-center h-full gap-3">
                    <Loader2 className="w-8 h-8 text-accent animate-spin" />
                    <span className="text-[13px] text-text-tertiary">Analyzing dump file...</span>
                  </div>
                ) : analysis ? (() => {
                  const resolvedInsight = analysis.insight ?? matchBugCheckInsight(analysis.bug_check_code);
                  const resolvedBugCheckName = analysis.bug_check_name || resolvedInsight?.name || null;
                  const stackModules = analysis.stack_modules ?? [];
                  const unloadedModules = analysis.unloaded_modules ?? [];

                  return (
                  <div className="flex flex-col gap-5">
                    {/* Bug Check Code - Prominent */}
                    <div className="glass-panel p-5 border-l-2 border-l-danger/50">
                      <div className="flex items-center gap-3 mb-3">
                        <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-danger/15 shrink-0">
                          <AlertOctagon className="w-5 h-5 text-danger" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-[18px] font-bold font-mono text-danger tracking-wider">
                              {analysis.bug_check_code || "Unknown"}
                            </span>
                            {resolvedBugCheckName && (
                              <span className="text-[12.5px] font-semibold font-mono px-2 py-0.5 rounded-md bg-danger/10 text-danger border border-danger/25">
                                {resolvedBugCheckName}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5">
                            {analysis.dump_type && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-hover text-text-tertiary font-medium">
                                {analysis.dump_type}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {analysis.bug_check_description && (
                        <p className="text-[12.5px] text-text-secondary leading-relaxed line-clamp-4">
                          {analysis.bug_check_description}
                        </p>
                      )}
                    </div>

                    {/* Guided Error Insight & Actionable Fixes */}
                    {resolvedInsight && (
                      <ErrorInsightCard insight={resolvedInsight} />
                    )}

                    {/* Details Grid */}
                    <div className="grid grid-cols-2 gap-3">
                      <AnalysisField
                        icon={<Clock className="w-3.5 h-3.5" />}
                        label="Timestamp"
                        value={analysis.timestamp}
                      />
                      {analysis.faulting_module && (() => {
                        const modName = analysis.faulting_module;
                        return (
                          <AnalysisField
                            icon={<Cpu className="w-3.5 h-3.5" />}
                            label="Faulting Module"
                            value={modName}
                            highlight
                            action={{
                              label: "Inspect in Drivers →",
                              onClick: () =>
                                navigateWithIntent("drivers", {
                                  query: modName.replace(/\.(sys|dll|exe)$/i, ""),
                                }),
                            }}
                          />
                        );
                      })()}
                      {analysis.process_at_crash && (() => {
                        const crashProc = analysis.process_at_crash;
                        return (
                          <AnalysisField
                            icon={<Cpu className="w-3.5 h-3.5" />}
                            label="Process at Crash"
                            value={crashProc}
                            action={
                              crashProc.toLowerCase() !== "system"
                                ? {
                                    label: "Inspect Process →",
                                    onClick: () =>
                                      navigateWithIntent("processes", {
                                        query: crashProc,
                                      }),
                                  }
                                : undefined
                            }
                          />
                        );
                      })()}
                      {analysis.os_version && (
                        <AnalysisField
                          icon={<Info className="w-3.5 h-3.5" />}
                          label="OS Version"
                          value={analysis.os_version}
                        />
                      )}
                      {analysis.system_uptime && (
                        <AnalysisField
                          icon={<Clock className="w-3.5 h-3.5" />}
                          label="System Uptime"
                          value={analysis.system_uptime}
                        />
                      )}
                    </div>

                    {/* Kernel Stack Modules */}
                    {stackModules.length > 0 && (
                      <div>
                        <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2 flex items-center gap-2">
                          <Cpu className="w-3.5 h-3.5" />
                          Kernel Stack Modules
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {stackModules.map((mod, i) => {
                            const isSys = /\.sys$/i.test(mod);
                            return isSys ? (
                              <button
                                key={`${mod}-${i}`}
                                type="button"
                                onClick={() =>
                                  navigateWithIntent("drivers", {
                                    query: mod.replace(/\.sys$/i, ""),
                                  })
                                }
                                title={`Inspect ${mod} in Driver Manager`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-mono
                                           bg-accent/10 text-accent border border-accent/25 hover:bg-accent/20 transition-colors cursor-pointer"
                              >
                                <span>{mod}</span>
                                <ChevronRight className="w-3 h-3 opacity-75" />
                              </button>
                            ) : (
                              <span
                                key={`${mod}-${i}`}
                                className="inline-flex items-center px-2.5 py-1 rounded-md text-[11.5px] font-mono
                                           bg-surface text-text-secondary border border-border"
                              >
                                {mod}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Recently Unloaded Modules */}
                    {unloadedModules.length > 0 && (
                      <div>
                        <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2 flex items-center gap-2">
                          <Cpu className="w-3.5 h-3.5" />
                          Recently Unloaded Modules
                        </h4>
                        <div className="flex flex-wrap gap-1.5">
                          {unloadedModules.map((mod, i) => {
                            const isSys = /\.sys$/i.test(mod);
                            return isSys ? (
                              <button
                                key={`${mod}-${i}`}
                                type="button"
                                onClick={() =>
                                  navigateWithIntent("drivers", {
                                    query: mod.replace(/\.sys$/i, ""),
                                  })
                                }
                                title={`Inspect ${mod} in Driver Manager`}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-mono
                                           bg-warning/10 text-warning border border-warning/25 hover:bg-warning/20 transition-colors cursor-pointer"
                              >
                                <span>{mod}</span>
                                <ChevronRight className="w-3 h-3 opacity-75" />
                              </button>
                            ) : (
                              <span
                                key={`${mod}-${i}`}
                                className="inline-flex items-center px-2.5 py-1 rounded-md text-[11.5px] font-mono
                                           bg-surface text-text-secondary border border-border"
                              >
                                {mod}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Bug Check Parameters */}
                    {analysis.parameters.length > 0 && (
                      <div>
                        <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2 flex items-center gap-2">
                          <Hash className="w-3.5 h-3.5" />
                          Bug Check Parameters
                        </h4>
                        <div className="grid grid-cols-2 gap-2">
                          {analysis.parameters.map((param, i) => (
                            <div
                              key={i}
                              className="bg-surface rounded-md px-3 py-2 border border-border"
                            >
                              <span className="text-[10.5px] text-text-tertiary uppercase font-semibold">
                                Param {i + 1}
                              </span>
                              <p className="text-[12px] text-accent/70 font-mono mt-0.5">
                                {param}
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* File Info */}
                    <div>
                      <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2">
                        File Information
                      </h4>
                      <div className="bg-surface rounded-lg px-3 py-2.5 border border-border">
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-text-tertiary">Filename</span>
                          <span className="text-text-secondary font-mono">{selectedDump.filename}</span>
                        </div>
                        <div className="flex items-center justify-between text-[12px] mt-1.5">
                          <span className="text-text-tertiary">Date Created</span>
                          <span className="text-text-secondary font-mono">{selectedDump.date_created}</span>
                        </div>
                        <div className="flex items-center justify-between text-[12px] mt-1.5">
                          <span className="text-text-tertiary">Size</span>
                          <span className="text-text-secondary font-mono">{formatKB(selectedDump.size_kb)}</span>
                        </div>
                        <div className="flex items-center justify-between text-[12px] mt-1.5">
                          <span className="text-text-tertiary">Path</span>
                          <span className="text-text-secondary font-mono text-[11px] truncate max-w-[300px]">
                            {selectedDump.full_path}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                  );
                })() : (
                  <div className="flex items-center justify-center h-full text-text-tertiary text-[13px]">
                    Analysis unavailable
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Right: BSOD History Detail Panel */}
          {selectedBsod !== null && !selectedDump && bsods[selectedBsod] && (
            <div className="flex-1 glass-panel-strong flex flex-col overflow-hidden animate-slide-in min-w-0">
              {/* Panel Header */}
              <div className="flex items-center justify-between px-4 h-11 border-b border-border shrink-0">
                <div className="flex items-center gap-2">
                  <AlertOctagon className="w-4 h-4 text-danger" />
                  <span className="text-[13px] font-semibold text-text-primary">BSOD Details</span>
                </div>
                <button
                  type="button"
                  aria-label="Close BSOD details"
                  onClick={() => setSelectedBsod(null)}
                  className="flex items-center justify-center w-7 h-7 rounded-md
                             text-text-tertiary hover:text-text-secondary hover:bg-surface-hover
                             transition-all duration-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 px-4 py-3 border-b border-border shrink-0">
                <button
                  onClick={() => handleSearchBsodWeb(bsods[selectedBsod!])}
                  className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                             bg-accent/10 text-accent/80 hover:bg-accent/20 hover:text-accent
                             transition-all duration-200 border border-accent/20"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Search Web for Fix
                </button>
              </div>

              {/* BSOD Content */}
              <div className="flex-1 overflow-y-auto p-4">
                {(() => {
                  const selectedRecord = bsods[selectedBsod!];
                  const bsodInsight = matchBugCheckInsight(selectedRecord.bugcheck_code);
                  return (
                    <div className="flex flex-col gap-5">
                      {/* Bug Check Code */}
                      <div className="glass-panel p-5 border-l-2 border-l-danger/50">
                        <div className="flex items-center gap-3 mb-3 flex-wrap">
                          <div className="flex items-center justify-center w-10 h-10 rounded-xl bg-danger/15 shrink-0">
                            <AlertOctagon className="w-5 h-5 text-danger" />
                          </div>
                          <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="text-[18px] font-bold font-mono text-danger tracking-wider">
                              {selectedRecord.bugcheck_code}
                            </span>
                            {bsodInsight?.name && (
                              <span className="text-[12.5px] font-semibold font-mono px-2 py-0.5 rounded-md bg-danger/10 text-danger border border-danger/25">
                                {bsodInsight.name}
                              </span>
                            )}
                          </div>
                        </div>
                        {selectedRecord.description && (
                          <p className="text-[12.5px] text-text-secondary leading-relaxed">
                            {selectedRecord.description}
                          </p>
                        )}
                      </div>

                      {bsodInsight && (
                        <ErrorInsightCard insight={bsodInsight} />
                      )}

                      {/* Details Grid */}
                      <div className="grid grid-cols-2 gap-3">
                        <AnalysisField
                          icon={<Clock className="w-3.5 h-3.5" />}
                          label="Date"
                          value={selectedRecord.date}
                        />
                        <AnalysisField
                          icon={<Hash className="w-3.5 h-3.5" />}
                          label="Bug Check Code"
                          value={selectedRecord.bugcheck_code}
                          highlight
                        />
                      </div>

                      {/* Parameters */}
                      {selectedRecord.parameters && (
                        <div>
                          <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2 flex items-center gap-2">
                            <Hash className="w-3.5 h-3.5" />
                            Parameters
                          </h4>
                          <div className="bg-surface rounded-lg px-3 py-2.5 border border-border">
                            <p className="text-[12px] text-accent/70 font-mono break-all">
                              {selectedRecord.parameters}
                            </p>
                          </div>
                        </div>
                      )}

                      {/* Troubleshooting Tips */}
                      <div>
                        <h4 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider mb-2">
                          Troubleshooting
                        </h4>
                        <div className="glass-panel p-3.5 flex flex-col gap-2">
                          <p className="text-[12px] text-text-secondary leading-relaxed">
                            Click <strong className="text-accent/80">"Search Web for Fix"</strong> above to find community solutions and Microsoft documentation for this specific error.
                          </p>
                          <p className="text-[12px] text-text-tertiary leading-relaxed">
                            Common causes include driver issues, hardware failures, overheating, or corrupted system files. Running SFC and DISM from Quick Tools can help resolve system file corruption.
                          </p>
                        </div>
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </div>
      )}
      </>}
    </div>
  );
}

/* ─── Analysis Field ─── */
function AnalysisField({
  icon,
  label,
  value,
  highlight,
  action,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  highlight?: boolean;
  action?: { label: string; onClick: () => void };
}) {
  return (
    <div className="glass-panel p-3 flex flex-col gap-1">
      <div className="flex items-center justify-between gap-1.5 text-text-tertiary">
        <div className="flex items-center gap-1.5">
          {icon}
          <span className="text-[10px] font-semibold uppercase tracking-wider">{label}</span>
        </div>
        {action && (
          <button
            type="button"
            onClick={action.onClick}
            className="text-[10px] font-medium text-accent hover:underline shrink-0"
          >
            {action.label}
          </button>
        )}
      </div>
      <span className={`text-[12.5px] font-mono break-all ${
        highlight ? "text-danger/80" : "text-text-secondary"
      }`}>
        {value}
      </span>
    </div>
  );
}
