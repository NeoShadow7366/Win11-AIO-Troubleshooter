/**
 * EventViewerModals.tsx
 *
 * All 11 overlay/modal panels for EventViewer, extracted to reduce the parent
 * component from ~2,600 lines. The parent remains the state owner; this
 * component is purely presentational, receiving state and setters as props.
 */

import React from "react";
import {
  X,
  Loader2,
  Copy,
  Play,
  Database,
  Layers,
  Code,
  Info,
  Terminal,
  Trash2,
  BarChart3,
  GitCompare,
  Monitor,
  Zap as ZapIcon,
  Group,
  FolderOpen as FolderOpenIcon,
  Bookmark,
  EyeOff,
  Minus,
  BookOpen,
} from "lucide-react";
import type { CrashLogResult, EventLogEntry } from "../types";

// ─── Re-used helpers (duplicated from parent to avoid circular imports) ───

function levelBadge(level: string): string {
  switch (level) {
    case "Critical": return "bg-red-500/20 text-red-400";
    case "Error":    return "bg-orange-500/20 text-orange-400";
    case "Warning":  return "bg-yellow-500/20 text-yellow-400";
    case "Information":
    case "Info":     return "bg-blue-500/20 text-blue-400";
    default:         return "bg-surface text-text-tertiary";
  }
}

// ─── Types ───

interface LogChannelInfo {
  name: string;
  record_count: number;
  max_size: number;
  log_type: string;
}

interface LogProperties {
  log_name: string;
  record_count: number;
  max_size_mb: number;
  current_size_mb: number;
  log_mode: string;
  is_enabled: boolean;
  log_file_path: string;
}

interface DashboardData {
  byLevel: Record<string, number>;
  topSources: [string, number][];
  hourly: [string, number][];
  maxHourly: number;
  total: number;
}

interface CorrelatedGroup {
  key: string;
  events: EventLogEntry[];
  timeSpan: string;
}

export interface EventViewerModalsProps {
  // Browse All Logs
  showBrowseLogs: boolean;
  setShowBrowseLogs: (v: boolean) => void;
  logChannels: LogChannelInfo[];
  loadingChannels: boolean;
  channelSearch: string;
  setChannelSearch: (v: string) => void;
  selectChannel: (name: string) => void;

  // XPath Editor
  showXPathEditor: boolean;
  setShowXPathEditor: (v: boolean) => void;
  xpathQuery: string;
  setXpathQuery: (v: string) => void;
  xpathLogName: string;
  setXpathLogName: (v: string) => void;
  xpathMaxEvents: number;
  setXpathMaxEvents: (v: number) => void;
  executeXPath: () => void;

  // Log Properties
  showLogProps: boolean;
  setShowLogProps: (v: boolean) => void;
  logPropsName: string;
  setLogPropsName: (v: string) => void;
  logProps: LogProperties | null;
  loadingProps: boolean;
  fetchLogProperties: () => void;
  handleClearLog: (name: string) => void;

  // PowerShell Command
  showPSModal: boolean;
  setShowPSModal: (v: boolean) => void;
  psCommand: string;
  showToast: (msg: string, type?: "success" | "error" | "warning" | "info") => void;

  // Saved Views
  showSavedViews: boolean;
  setShowSavedViews: (v: boolean) => void;
  savedViews: Array<{ name: string; filters: Record<string, unknown> }>;
  loadView: (view: { name: string; filters: Record<string, unknown> }) => void;
  deleteView: (name: string) => void;

  // Bookmarks
  showBookmarks: boolean;
  setShowBookmarks: (v: boolean) => void;
  bookmarks: Array<{ eventKey: string; note: string; entry: EventLogEntry }>;
  setBookmarks: (v: Array<{ eventKey: string; note: string; entry: EventLogEntry }>) => void;

  // Noise Suppression
  showSuppression: boolean;
  setShowSuppression: (v: boolean) => void;
  suppressionRules: Array<{ source: string; eventId: number }>;
  removeSuppression: (index: number) => void;

  // Dashboard
  showDashboard: boolean;
  setShowDashboard: (v: boolean) => void;
  dashboardData: DashboardData | null;

  // Diff
  showDiff: boolean;
  setShowDiff: (v: boolean) => void;
  result: CrashLogResult | null;
  diffA: number;
  setDiffA: (v: number) => void;
  diffB: number;
  setDiffB: (v: number) => void;

  // Remote Computer
  showRemote: boolean;
  setShowRemote: (v: boolean) => void;
  remoteComputer: string;
  setRemoteComputer: (v: string) => void;
  remoteLog: string;
  setRemoteLog: (v: string) => void;
  remoteLevel: string;
  setRemoteLevel: (v: string) => void;
  loadingRemote: boolean;
  queryRemote: () => void;

  // Attach Task
  showAttachTask: boolean;
  setShowAttachTask: (v: boolean) => void;
  taskName: string;
  setTaskName: (v: string) => void;
  taskSource: string;
  setTaskSource: (v: string) => void;
  taskEventId: number;
  setTaskEventId: (v: number) => void;
  taskLogName: string;
  setTaskLogName: (v: string) => void;
  taskActionType: string;
  setTaskActionType: (v: string) => void;
  taskActionValue: string;
  setTaskActionValue: (v: string) => void;
  handleAttachTask: () => void;

  // Event Correlation
  showCorrelation: boolean;
  setShowCorrelation: (v: boolean) => void;
  correlatedGroups: CorrelatedGroup[];
}

// ─── Component ───

export default function EventViewerModals(p: EventViewerModalsProps) {
  return (
    <>
      {/* ── Browse All Logs ── */}
      {p.showBrowseLogs && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowBrowseLogs(false)}>
          <div className="w-[600px] max-h-[70vh] glass-panel p-0 flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <Database className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">Browse All Log Channels</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowBrowseLogs(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="px-5 py-3 border-b border-border">
              <input type="text" placeholder="Search channels..." value={p.channelSearch}
                onChange={e => p.setChannelSearch(e.target.value)}
                className="glass-input w-full h-8 px-3 text-[12px]" autoFocus />
            </div>
            <div className="flex-1 overflow-y-auto px-2 py-2" style={{ maxHeight: "50vh" }}>
              {p.loadingChannels ? (
                <div className="flex items-center justify-center py-12"><Loader2 className="w-5 h-5 text-accent animate-spin" /></div>
              ) : p.logChannels.filter(c => !p.channelSearch || c.name.toLowerCase().includes(p.channelSearch.toLowerCase())).length === 0 ? (
                <div className="text-center text-text-tertiary py-8 text-[12px]">No matching channels</div>
              ) : (
                p.logChannels.filter(c => !p.channelSearch || c.name.toLowerCase().includes(p.channelSearch.toLowerCase())).map(ch => (
                  <button key={ch.name} onClick={() => p.selectChannel(ch.name)}
                    className="w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-surface-hover transition-all group">
                    <Layers className="w-3.5 h-3.5 text-text-tertiary group-hover:text-accent shrink-0" />
                    <span className="text-[12px] text-text-secondary group-hover:text-text-primary flex-1 truncate font-mono">{ch.name}</span>
                    <span className="text-[10px] text-text-tertiary tabular-nums shrink-0">{ch.record_count.toLocaleString()} events</span>
                    <span className="text-[10px] text-text-tertiary shrink-0">{ch.max_size} MB</span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── XPath Query Editor ── */}
      {p.showXPathEditor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowXPathEditor(false)}>
          <div className="w-[550px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <Code className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">XPath Query Editor</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowXPathEditor(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="text-[11px] text-text-tertiary uppercase tracking-wider font-semibold">Log Channel</label>
                <input type="text" value={p.xpathLogName} onChange={e => p.setXpathLogName(e.target.value)}
                  className="glass-input w-full h-8 px-3 text-[12px] mt-1 font-mono" placeholder="System" />
              </div>
              <div>
                <label className="text-[11px] text-text-tertiary uppercase tracking-wider font-semibold">XPath Query</label>
                <textarea value={p.xpathQuery} onChange={e => p.setXpathQuery(e.target.value)}
                  className="glass-input w-full h-24 px-3 py-2 text-[12px] mt-1 font-mono resize-none"
                  placeholder="*[System[Level=2]]" />
              </div>
              <div>
                <label className="text-[11px] text-text-tertiary uppercase tracking-wider font-semibold">Max Events</label>
                <input type="number" value={p.xpathMaxEvents} onChange={e => p.setXpathMaxEvents(Number(e.target.value))}
                  className="glass-input w-32 h-8 px-3 text-[12px] mt-1 font-mono" min={1} max={5000} />
              </div>
              <div className="flex items-center gap-2 text-[10px] text-text-tertiary">
                <BookOpen className="w-3 h-3" />
                <span>Examples: <code className="text-text-tertiary">*[System[Level=1 or Level=2]]</code> · <code className="text-text-tertiary">*[System[EventID=4625]]</code></span>
              </div>
              <button onClick={p.executeXPath}
                className="flex items-center gap-2 h-9 px-5 rounded-lg text-[12.5px] font-medium bg-accent/20 text-accent border border-accent/20 hover:bg-accent/30 transition-all">
                <Play className="w-3.5 h-3.5" /> Execute Query
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Log Properties ── */}
      {p.showLogProps && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowLogProps(false)}>
          <div className="w-[450px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <Info className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">Log Properties</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowLogProps(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex items-center gap-2">
                <select value={p.logPropsName} onChange={e => p.setLogPropsName(e.target.value)} className="glass-input h-8 px-2 text-[12px] flex-1">
                  <option value="System">System</option>
                  <option value="Application">Application</option>
                  <option value="Security">Security</option>
                  <option value="Setup">Setup</option>
                </select>
                <button onClick={p.fetchLogProperties}
                  className="h-8 px-3 rounded-lg text-[12px] bg-surface-hover text-text-secondary hover:bg-surface-hover border border-border transition-all">
                  Refresh
                </button>
              </div>
              {p.loadingProps ? (
                <div className="flex justify-center py-6"><Loader2 className="w-5 h-5 text-accent animate-spin" /></div>
              ) : p.logProps ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-y-2 gap-x-4 text-[12px]">
                    <span className="text-text-tertiary">Log Name</span><span className="text-text-primary font-mono">{p.logProps.log_name}</span>
                    <span className="text-text-tertiary">Record Count</span><span className="text-text-primary font-mono">{p.logProps.record_count.toLocaleString()}</span>
                    <span className="text-text-tertiary">Max Size</span><span className="text-text-primary font-mono">{p.logProps.max_size_mb} MB</span>
                    <span className="text-text-tertiary">Current Size</span><span className="text-text-primary font-mono">{p.logProps.current_size_mb} MB</span>
                    <span className="text-text-tertiary">Log Mode</span><span className="text-text-primary font-mono">{p.logProps.log_mode}</span>
                    <span className="text-text-tertiary">Enabled</span>
                    <span className={`font-mono ${p.logProps.is_enabled ? "text-emerald-400" : "text-text-tertiary"}`}>{p.logProps.is_enabled ? "Yes" : "No"}</span>
                    <span className="text-text-tertiary">File Path</span>
                    <span className="text-text-secondary font-mono text-[10px] truncate" title={p.logProps.log_file_path}>{p.logProps.log_file_path}</span>
                  </div>
                  <div className="pt-3 border-t border-border">
                    <button onClick={() => p.handleClearLog(p.logProps!.log_name)}
                      className="flex items-center gap-2 h-8 px-4 rounded-lg text-[12px] font-medium bg-danger/10 text-danger border border-danger/20 hover:bg-danger/20 transition-all">
                      <Trash2 className="w-3.5 h-3.5" /> Clear This Log
                    </button>
                    <p className="text-[10px] text-text-tertiary mt-2">⚠ Requires administrator privileges</p>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* ── PowerShell Command ── */}
      {p.showPSModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowPSModal(false)}>
          <div className="w-[550px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <Terminal className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">PowerShell Command</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowPSModal(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[11px] text-text-tertiary">Equivalent PowerShell command for current filters:</p>
              <pre className="p-4 rounded-lg bg-black/40 border border-white/5 text-[11px] text-emerald-300/80 font-mono overflow-x-auto whitespace-pre-wrap">{p.psCommand}</pre>
              <button
                onClick={() => { navigator.clipboard.writeText(p.psCommand); p.showToast("Copied to clipboard", "success"); }}
                className="flex items-center gap-2 h-8 px-4 rounded-lg text-[12px] font-medium bg-accent/15 text-accent border border-accent/20 hover:bg-accent/25 transition-all">
                <Copy className="w-3.5 h-3.5" /> Copy Command
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Saved Views ── */}
      {p.showSavedViews && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowSavedViews(false)}>
          <div className="w-[450px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <FolderOpenIcon className="w-4 h-4 text-violet-400" />
              <h3 className="text-[14px] font-semibold text-text-primary">Saved Views</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowSavedViews(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-3 max-h-[50vh] overflow-y-auto">
              {p.savedViews.length === 0 ? (
                <div className="text-center text-text-tertiary py-8 text-[12px]">No saved views yet. Use the 💾 button to save your current filters.</div>
              ) : p.savedViews.map((v, i) => (
                <div key={i} className="flex items-center gap-3 px-3 py-2.5 rounded-lg hover:bg-surface-hover group">
                  <button onClick={() => p.loadView(v)} className="flex-1 text-left text-[12px] text-text-secondary group-hover:text-text-primary font-medium">{v.name}</button>
                  <button onClick={() => p.deleteView(v.name)} className="text-text-tertiary hover:text-danger transition-all"><Trash2 className="w-3 h-3" /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Bookmarks ── */}
      {p.showBookmarks && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowBookmarks(false)}>
          <div className="w-[550px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <Bookmark className="w-4 h-4 text-amber-400" />
              <h3 className="text-[14px] font-semibold text-text-primary">Bookmarked Events</h3>
              <span className="text-[10px] text-text-tertiary">{p.bookmarks.length}</span>
              <div className="flex-1" />
              <button onClick={() => p.setShowBookmarks(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-3 max-h-[60vh] overflow-y-auto">
              {p.bookmarks.length === 0 ? (
                <div className="text-center text-text-tertiary py-8 text-[12px]">No bookmarks yet. Click the ★ icon on any event row to bookmark it.</div>
              ) : p.bookmarks.map((bm, i) => (
                <div key={i} className="px-3 py-2.5 rounded-lg hover:bg-surface-hover group border-b border-border last:border-0">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center h-4 px-1.5 rounded text-[9px] font-bold ${levelBadge(bm.entry.level)}`}>{bm.entry.level}</span>
                    <span className="text-[11px] text-text-secondary font-mono">{bm.entry.time_created}</span>
                    <span className="text-[11px] text-text-tertiary">{bm.entry.source}</span>
                    <span className="text-[10px] text-text-tertiary font-mono">#{bm.entry.event_id}</span>
                    <div className="flex-1" />
                    <button onClick={() => {
                      const updated = p.bookmarks.filter((_, j) => j !== i);
                      p.setBookmarks(updated);
                      localStorage.setItem("ev_bookmarks", JSON.stringify(updated));
                    }} className="text-text-tertiary hover:text-danger"><Trash2 className="w-3 h-3" /></button>
                  </div>
                  <p className="text-[11px] text-text-secondary mt-1 truncate">{bm.entry.message}</p>
                  {bm.note && <p className="text-[10px] text-amber-300/50 mt-1 italic">📝 {bm.note}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Noise Suppression ── */}
      {p.showSuppression && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowSuppression(false)}>
          <div className="w-[450px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <EyeOff className="w-4 h-4 text-rose-400" />
              <h3 className="text-[14px] font-semibold text-text-primary">Noise Suppression</h3>
              <span className="text-[10px] text-text-tertiary">{p.suppressionRules.length} rules</span>
              <div className="flex-1" />
              <button onClick={() => p.setShowSuppression(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-2 max-h-[50vh] overflow-y-auto">
              {p.suppressionRules.length === 0 ? (
                <div className="text-center text-text-tertiary py-8 text-[12px]">No suppression rules. Click the 👁‍🗨 icon on any event row to suppress that Source + Event ID combination.</div>
              ) : p.suppressionRules.map((rule, i) => (
                <div key={i} className="flex items-center gap-3 px-3 py-2 rounded-lg bg-surface border border-border">
                  <EyeOff className="w-3 h-3 text-rose-400/50 shrink-0" />
                  <span className="text-[12px] text-text-secondary flex-1 font-mono">{rule.source}</span>
                  <span className="text-[10px] text-text-tertiary font-mono">#{rule.eventId}</span>
                  <button onClick={() => p.removeSuppression(i)} className="text-text-tertiary hover:text-danger"><Minus className="w-3 h-3" /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ── Event Dashboard ── */}
      {p.showDashboard && p.dashboardData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowDashboard(false)}>
          <div className="w-[650px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <BarChart3 className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">Event Dashboard</h3>
              <span className="text-[10px] text-text-tertiary">{p.dashboardData.total} events</span>
              <div className="flex-1" />
              <button onClick={() => p.setShowDashboard(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-5">
              {/* Level Breakdown */}
              <div>
                <h4 className="text-[11px] text-text-tertiary uppercase tracking-wider font-semibold mb-2">By Level</h4>
                <div className="flex gap-3 flex-wrap">
                  {Object.entries(p.dashboardData.byLevel).map(([lvl, count]) => (
                    <div key={lvl} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-surface border border-border">
                      <span className={`inline-flex items-center h-4 px-1.5 rounded text-[9px] font-bold ${levelBadge(lvl)}`}>{lvl}</span>
                      <span className="text-[14px] font-bold text-text-primary tabular-nums">{count.toLocaleString()}</span>
                      <span className="text-[10px] text-text-tertiary">({((count / p.dashboardData!.total) * 100).toFixed(1)}%)</span>
                    </div>
                  ))}
                </div>
              </div>
              {/* Timeline Chart */}
              <div>
                <h4 className="text-[11px] text-text-tertiary uppercase tracking-wider font-semibold mb-2">Timeline</h4>
                <div className="h-20 rounded-lg bg-black/20 border border-border overflow-hidden px-1">
                  <svg viewBox={`0 0 ${Math.max(p.dashboardData.hourly.length, 1)} 100`} className="w-full h-full" preserveAspectRatio="none">
                    {p.dashboardData.hourly.map(([, count], i) => {
                      const h = (count / p.dashboardData!.maxHourly) * 90;
                      return <rect key={i} x={i} y={100 - h} width={0.8} height={h} fill="rgba(99, 102, 241, 0.6)" rx={0.2} />;
                    })}
                  </svg>
                </div>
                <div className="flex justify-between mt-1">
                  <span className="text-[9px] text-text-tertiary font-mono">{p.dashboardData.hourly[0]?.[0] || ""}</span>
                  <span className="text-[9px] text-text-tertiary font-mono">{p.dashboardData.hourly[p.dashboardData.hourly.length - 1]?.[0] || ""}</span>
                </div>
              </div>
              {/* Top Sources */}
              <div>
                <h4 className="text-[11px] text-text-tertiary uppercase tracking-wider font-semibold mb-2">Top Sources</h4>
                <div className="space-y-1">
                  {p.dashboardData.topSources.map(([src, count]) => (
                    <div key={src} className="flex items-center gap-2">
                      <span className="text-[11px] text-text-secondary w-[200px] truncate font-mono">{src}</span>
                      <div className="flex-1 h-3 rounded-full bg-surface overflow-hidden">
                        <div className="h-full rounded-full bg-accent/40"
                          style={{ width: `${(count / p.dashboardData!.topSources[0][1]) * 100}%` }} />
                      </div>
                      <span className="text-[10px] text-text-tertiary tabular-nums w-10 text-right">{count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Event Diff ── */}
      {p.showDiff && p.result?.entries && p.result.entries.length >= 2 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowDiff(false)}>
          <div className="w-[800px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <GitCompare className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">Compare Events</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowDiff(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4">
              <div className="flex gap-4">
                <div className="flex-1">
                  <label className="text-[10px] text-text-tertiary uppercase">Event A</label>
                  <select value={p.diffA} onChange={e => p.setDiffA(Number(e.target.value))} className="glass-input w-full h-7 px-2 text-[11px] mt-1">
                    {p.result.entries.slice(0, 50).map((e, i) => (
                      <option key={i} value={i}>#{i} {e.source} [{e.level}] ID:{e.event_id}</option>
                    ))}
                  </select>
                </div>
                <div className="flex-1">
                  <label className="text-[10px] text-text-tertiary uppercase">Event B</label>
                  <select value={p.diffB} onChange={e => p.setDiffB(Number(e.target.value))} className="glass-input w-full h-7 px-2 text-[11px] mt-1">
                    {p.result.entries.slice(0, 50).map((e, i) => (
                      <option key={i} value={i}>#{i} {e.source} [{e.level}] ID:{e.event_id}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {(() => {
                  const a = p.result!.entries[p.diffA];
                  const b = p.result!.entries[p.diffB];
                  if (!a || !b) return null;
                  const fields: [string, string | number | undefined, string | number | undefined][] = [
                    ["Time", a.time_created, b.time_created],
                    ["Level", a.level, b.level],
                    ["Source", a.source, b.source],
                    ["Event ID", a.event_id, b.event_id],
                    ["Message", a.message, b.message],
                  ];
                  return fields.map(([label, va, vb]) => (
                    <React.Fragment key={label}>
                      <div className="space-y-1">
                        <span className="text-[10px] text-text-tertiary uppercase">{label}</span>
                        <div className={`text-[11px] font-mono p-2 rounded bg-black/20 border ${va !== vb ? "border-amber-500/30 text-amber-300/80" : "border-border text-text-secondary"} break-words max-h-32 overflow-y-auto`}>{String(va ?? "—")}</div>
                      </div>
                      <div className="space-y-1">
                        <span className="text-[10px] text-text-tertiary uppercase">{label}</span>
                        <div className={`text-[11px] font-mono p-2 rounded bg-black/20 border ${va !== vb ? "border-amber-500/30 text-amber-300/80" : "border-border text-text-secondary"} break-words max-h-32 overflow-y-auto`}>{String(vb ?? "—")}</div>
                      </div>
                    </React.Fragment>
                  ));
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Remote Computer ── */}
      {p.showRemote && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowRemote(false)}>
          <div className="w-[450px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <Monitor className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">Connect to Remote Computer</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowRemote(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-[10px] text-text-tertiary">Requires WinRM enabled on the target machine. Run <code className="text-accent/70">Enable-PSRemoting -Force</code> on the remote PC.</p>
              <div>
                <label className="text-[10px] text-text-tertiary uppercase">Computer Name / IP</label>
                <input value={p.remoteComputer} onChange={e => p.setRemoteComputer(e.target.value)}
                  placeholder="e.g. SERVER01 or 192.168.1.50" className="glass-input w-full h-8 px-3 text-[12px] mt-1" />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-[10px] text-text-tertiary uppercase">Log</label>
                  <select value={p.remoteLog} onChange={e => p.setRemoteLog(e.target.value)} className="glass-input w-full h-8 px-2 text-[12px] mt-1">
                    <option value="System">System</option><option value="Application">Application</option>
                    <option value="Security">Security</option><option value="Setup">Setup</option>
                  </select>
                </div>
                <div className="flex-1">
                  <label className="text-[10px] text-text-tertiary uppercase">Level</label>
                  <select value={p.remoteLevel} onChange={e => p.setRemoteLevel(e.target.value)} className="glass-input w-full h-8 px-2 text-[12px] mt-1">
                    <option value="All">All</option><option value="Critical">Critical</option>
                    <option value="Error">Error</option><option value="Warning">Warning</option>
                    <option value="Information">Information</option>
                  </select>
                </div>
              </div>
              <button onClick={p.queryRemote} disabled={p.loadingRemote || !p.remoteComputer}
                className="flex items-center justify-center gap-2 w-full h-9 rounded-lg text-[12px] font-medium bg-accent/15 text-accent border border-accent/20 hover:bg-accent/25 transition-all disabled:opacity-40">
                {p.loadingRemote ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Connecting...</> : <><Monitor className="w-3.5 h-3.5" /> Connect & Load Events</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Attach Task ── */}
      {p.showAttachTask && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowAttachTask(false)}>
          <div className="w-[500px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <ZapIcon className="w-4 h-4 text-amber-400" />
              <h3 className="text-[14px] font-semibold text-text-primary">Attach Scheduled Task to Event</h3>
              <div className="flex-1" />
              <button onClick={() => p.setShowAttachTask(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[10px] text-text-tertiary">Creates a Windows Scheduled Task that triggers when the specified event occurs. Requires admin privileges.</p>
              <div>
                <label className="text-[10px] text-text-tertiary uppercase">Task Name</label>
                <input value={p.taskName} onChange={e => p.setTaskName(e.target.value)} className="glass-input w-full h-8 px-3 text-[12px] mt-1" placeholder="e.g. Alert_CriticalError" />
              </div>
              <div className="flex gap-3">
                <div className="flex-1">
                  <label className="text-[10px] text-text-tertiary uppercase">Source</label>
                  <input value={p.taskSource} onChange={e => p.setTaskSource(e.target.value)} className="glass-input w-full h-8 px-3 text-[12px] mt-1" />
                </div>
                <div className="w-24">
                  <label className="text-[10px] text-text-tertiary uppercase">Event ID</label>
                  <input type="number" value={p.taskEventId} onChange={e => p.setTaskEventId(Number(e.target.value))} className="glass-input w-full h-8 px-3 text-[12px] mt-1" />
                </div>
                <div className="flex-1">
                  <label className="text-[10px] text-text-tertiary uppercase">Log</label>
                  <select value={p.taskLogName} onChange={e => p.setTaskLogName(e.target.value)} className="glass-input w-full h-8 px-2 text-[12px] mt-1">
                    <option value="System">System</option><option value="Application">Application</option><option value="Security">Security</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[10px] text-text-tertiary uppercase">Action Type</label>
                <select value={p.taskActionType} onChange={e => p.setTaskActionType(e.target.value)} className="glass-input w-full h-8 px-2 text-[12px] mt-1">
                  <option value="powershell">PowerShell Command</option>
                  <option value="program">Run Program</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] text-text-tertiary uppercase">{p.taskActionType === "program" ? "Program Path" : "PowerShell Command"}</label>
                <textarea value={p.taskActionValue} onChange={e => p.setTaskActionValue(e.target.value)}
                  className="glass-input w-full h-20 px-3 py-2 text-[11px] font-mono mt-1 resize-none"
                  placeholder={p.taskActionType === "program" ? "C:\\path\\to\\program.exe" : "Send-MailMessage -To admin@company.com ..."} />
              </div>
              <button onClick={p.handleAttachTask}
                className="flex items-center justify-center gap-2 w-full h-9 rounded-lg text-[12px] font-medium bg-amber-500/15 text-amber-400 border border-amber-500/20 hover:bg-amber-500/25 transition-all">
                <ZapIcon className="w-3.5 h-3.5" /> Create Task
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Event Correlation ── */}
      {p.showCorrelation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in" onClick={() => p.setShowCorrelation(false)}>
          <div className="w-[600px] glass-panel p-0" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-3 px-5 py-4 border-b border-border">
              <Group className="w-4 h-4 text-accent" />
              <h3 className="text-[14px] font-semibold text-text-primary">Event Correlation</h3>
              <span className="text-[10px] text-text-tertiary">{p.correlatedGroups.length} groups (60s window)</span>
              <div className="flex-1" />
              <button onClick={() => p.setShowCorrelation(false)} className="text-text-tertiary hover:text-text-secondary"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 max-h-[60vh] overflow-y-auto space-y-3">
              {p.correlatedGroups.length === 0 ? (
                <div className="text-center text-text-tertiary py-8 text-[12px]">No correlated event groups found. Events that occur within 60 seconds of each other are grouped together.</div>
              ) : p.correlatedGroups.map((group) => (
                <div key={group.key} className="rounded-lg border border-border bg-surface overflow-hidden">
                  <div className="flex items-center gap-3 px-3 py-2 bg-surface border-b border-border">
                    <span className="text-[12px] font-bold text-accent tabular-nums">{group.events.length} events</span>
                    <span className="text-[10px] text-text-tertiary font-mono">{group.timeSpan}</span>
                    <div className="flex-1" />
                    <div className="flex gap-1">
                      {Object.entries(
                        group.events.reduce<Record<string, number>>((acc, e) => { acc[e.level] = (acc[e.level] || 0) + 1; return acc; }, {})
                      ).map(([lvl, cnt]) => (
                        <span key={lvl} className={`inline-flex items-center h-4 px-1.5 rounded text-[8px] font-bold ${levelBadge(lvl)}`}>{lvl}:{cnt}</span>
                      ))}
                    </div>
                  </div>
                  <div className="divide-y divide-white/[0.03]">
                    {group.events.slice(0, 5).map((ev, j) => (
                      <div key={j} className="flex items-center gap-2 px-3 py-1.5 text-[11px]">
                        <span className="text-text-tertiary font-mono w-[130px] shrink-0">{ev.time_created}</span>
                        <span className={`inline-flex items-center h-4 px-1.5 rounded text-[8px] font-bold ${levelBadge(ev.level)}`}>{ev.level}</span>
                        <span className="text-text-tertiary w-[120px] truncate">{ev.source}</span>
                        <span className="text-text-tertiary font-mono">#{ev.event_id}</span>
                        <span className="flex-1 text-text-secondary truncate">{ev.message}</span>
                      </div>
                    ))}
                    {group.events.length > 5 && (
                      <div className="text-center text-[10px] text-text-tertiary py-1">+{group.events.length - 5} more</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
