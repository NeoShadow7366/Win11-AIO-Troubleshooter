import { useEffect, useId, useState, useRef, useCallback } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { usePageVisible, useNavigate } from "./Layout";
import { useSettings } from "../hooks/useSettings";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import SymptomTroubleshooter from "./SymptomTroubleshooter";
import {
  Monitor, Cpu, HardDrive, Server, Clock, Globe, Wifi, Copy, Check,
  Heart, Shield, AlertTriangle, RefreshCw, MemoryStick, Rocket, ChevronRight,
  ChevronDown, ChevronUp, Maximize2, X, ArrowRight, CheckCircle2,
} from "lucide-react";
import type { SystemStats, SystemSpecs, DiskInfo, SystemHealthScore } from "../types";

/* ─── Icon Mapper ─── */
const ICON_MAP: Record<string, React.ReactNode> = {
  HardDrive: <HardDrive className="w-3.5 h-3.5" />,
  MemoryStick: <MemoryStick className="w-3.5 h-3.5" />,
  RefreshCw: <RefreshCw className="w-3.5 h-3.5" />,
  Rocket: <Rocket className="w-3.5 h-3.5" />,
  Clock: <Clock className="w-3.5 h-3.5" />,
  AlertTriangle: <AlertTriangle className="w-3.5 h-3.5" />,
  Shield: <Shield className="w-3.5 h-3.5" />,
};

function getIcon(name: string) {
  return ICON_MAP[name] || <Heart className="w-3.5 h-3.5" />;
}

/* ─── Sparkline Component ─── */
function Sparkline({ data, color, max, label, unit, formatValue, onExpand }: {
  data: number[];
  color: string;
  max: number;
  label: string;
  unit: string;
  formatValue?: (v: number) => string;
  onExpand?: () => void;
}) {
  const width = 280;
  const height = 48;
  const latest = data.length > 0 ? data[data.length - 1] : 0;
  const effectiveMax = max > 0 ? max : 100;
  const displayValue = formatValue ? formatValue(latest) : `${latest.toFixed(1)}${unit}`;

  const points = data.length === 1
    ? (() => {
        const y = height - (Math.min(data[0] / effectiveMax, 1) * (height - 4)) - 2;
        return `0,${y} ${width},${y}`;
      })()
    : data.map((v, i) => {
        const x = (i / Math.max(data.length - 1, 1)) * width;
        const y = height - (Math.min(v / effectiveMax, 1) * (height - 4)) - 2;
        return `${x},${y}`;
      }).join(" ");

  const fillPoints = data.length > 0
    ? `0,${height} ${points} ${width},${height}`
    : "";

  return (
    <div
      role={onExpand ? "button" : undefined}
      tabIndex={onExpand ? 0 : undefined}
      aria-label={onExpand ? `Expand ${label} chart` : undefined}
      className="glass-panel p-3 hover:bg-surface-hover transition-all duration-300 group cursor-pointer"
      onClick={onExpand}
      onKeyDown={onExpand ? (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onExpand();
        }
      } : undefined}
    >
      <div className="flex items-center justify-between mb-1.5">
        <span className="text-[11px] text-text-tertiary font-medium flex items-center gap-1.5">
          {label}
          {onExpand && <Maximize2 className="w-3 h-3 text-text-tertiary group-hover:text-accent transition-colors" />}
        </span>
        <span className="text-[13px] font-bold tabular-nums" style={{ color }}>
          {displayValue}
        </span>
      </div>
      <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none">
        {fillPoints && (
          <polygon points={fillPoints} fill={color} fillOpacity="0.1" />
        )}
        {data.length >= 1 && (
          <polyline
            points={points}
            fill="none"
            stroke={color}
            strokeWidth="1.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            style={{ filter: `drop-shadow(0 0 4px color-mix(in srgb, ${color} 25%, transparent))` }}
          />
        )}
      </svg>
    </div>
  );
}

/* ─── Expanded Sparkline Modal ─── */
function ExpandedSparkline({ data, color, max, label, unit, formatValue, onClose }: {
  data: number[];
  color: string;
  max: number;
  label: string;
  unit: string;
  formatValue?: (v: number) => string;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialogFocusTrap(dialogRef, true, { onClose });

  const width = 800;
  const height = 200;
  const effectiveMax = max > 0 ? max : 100;
  const latest = data.length > 0 ? data[data.length - 1] : 0;
  const avg = data.length > 0 ? data.reduce((a, b) => a + b, 0) / data.length : 0;
  const peak = data.length > 0 ? Math.max(...data) : 0;
  const displayValue = formatValue ? formatValue(latest) : `${latest.toFixed(1)}${unit}`;
  const displayAvg = formatValue ? formatValue(avg) : `${avg.toFixed(1)}${unit}`;
  const displayPeak = formatValue ? formatValue(peak) : `${peak.toFixed(1)}${unit}`;

  const points = data.length === 1
    ? (() => {
        const y = height - (Math.min(data[0] / effectiveMax, 1) * (height - 8)) - 4;
        return `0,${y} ${width},${y}`;
      })()
    : data.map((v, i) => {
        const x = (i / Math.max(data.length - 1, 1)) * width;
        const y = height - (Math.min(v / effectiveMax, 1) * (height - 8)) - 4;
        return `${x},${y}`;
      }).join(" ");

  const fillPoints = data.length > 0
    ? `0,${height} ${points} ${width},${height}`
    : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
         onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="glass-panel-strong w-[880px] max-w-[92vw] p-6 animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <span id={titleId} className="text-[15px] font-semibold text-text-primary">{label}</span>
            <span className="text-[18px] font-bold tabular-nums" style={{ color }}>{displayValue}</span>
          </div>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-4 text-[11px] text-text-tertiary">
              <span>Avg: <span className="font-bold text-text-secondary">{displayAvg}</span></span>
              <span>Peak: <span className="font-bold text-text-secondary">{displayPeak}</span></span>
              <span>Points: <span className="font-bold text-text-secondary">{data.length}</span></span>
            </div>
            <button
              type="button"
              aria-label="Close chart"
              onClick={onClose}
              className="flex items-center justify-center w-7 h-7 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-all"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"
             className="rounded-lg overflow-hidden bg-surface">
          {/* Grid lines */}
          {[0.25, 0.5, 0.75].map((pct) => (
            <line key={pct} x1="0" y1={height * (1 - pct)} x2={width} y2={height * (1 - pct)}
                  stroke="var(--color-track)" strokeDasharray="4" />
          ))}
          {fillPoints && (
            <polygon points={fillPoints} fill={color} fillOpacity="0.08" />
          )}
          {data.length > 1 && (
            <polyline
              points={points} fill="none" stroke={color} strokeWidth="2"
              strokeLinejoin="round" strokeLinecap="round"
              style={{ filter: `drop-shadow(0 0 6px color-mix(in srgb, ${color} 30%, transparent))` }}
            />
          )}
          {/* Average line */}
          {data.length > 1 && (
            <line x1="0" y1={height - (Math.min(avg / effectiveMax, 1) * (height - 8)) - 4}
                  x2={width} y2={height - (Math.min(avg / effectiveMax, 1) * (height - 8)) - 4}
                  stroke={color} strokeWidth="1" strokeDasharray="6 4" opacity="0.3" />
          )}
        </svg>
      </div>
    </div>
  );
}

/* ─── Health Score Triage Helper ─── */
function getTriageRoute(categoryName: string): { page: string; label: string } {
  const lower = categoryName.toLowerCase();
  if (lower.includes("disk space") || lower.includes("storage")) {
    return { page: "diskanalyzer", label: "Open Disk Analyzer" };
  }
  if (lower.includes("startup")) {
    return { page: "startup", label: "Manage Startup Apps" };
  }
  if (lower.includes("update")) {
    return { page: "windowsupdate", label: "Check Windows Updates" };
  }
  if (lower.includes("memory") || lower.includes("ram")) {
    return { page: "processes", label: "Inspect Processes" };
  }
  if (lower.includes("error") || lower.includes("event") || lower.includes("log")) {
    return { page: "eventviewer", label: "View Event Logs" };
  }
  if (lower.includes("disk health") || lower.includes("smart") || lower.includes("hardware")) {
    return { page: "hardware", label: "Hardware Health" };
  }
  if (lower.includes("security") || lower.includes("defender") || lower.includes("antivirus")) {
    return { page: "security", label: "Security Dashboard" };
  }
  if (lower.includes("uptime") || lower.includes("reboot")) {
    return { page: "quicktools", label: "Open Quick Tools" };
  }
  return { page: "quicktools", label: "Troubleshoot" };
}

/* ─── Health Score Card (1-Click Triage Assistant) ─── */
interface HealthScoreCardProps {
  score: SystemHealthScore | null;
  isLoading: boolean;
  onRescan: () => void;
  lastScannedAt: Date | null;
}

function HealthScoreCard({ score, isLoading, onRescan, lastScannedAt }: HealthScoreCardProps) {
  const navigate = useNavigate();

  if (!score && isLoading) {
    return (
      <div className="glass-panel p-5 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-[72px] h-[72px] rounded-full shimmer" />
          <div className="flex flex-col gap-2">
            <div className="h-4 w-44 shimmer" />
            <div className="h-3 w-64 shimmer" />
          </div>
        </div>
        <div className="flex items-center gap-2 text-text-tertiary text-xs">
          <RefreshCw className="w-4 h-4 animate-spin text-accent" />
          <span>Analyzing system health...</span>
        </div>
      </div>
    );
  }

  if (!score) {
    return (
      <div className="glass-panel p-5 flex items-center justify-between">
        <div className="flex items-center gap-3 text-text-secondary text-sm">
          <AlertTriangle className="w-5 h-5 text-warning" />
          <span>System health diagnostic data is not yet loaded.</span>
        </div>
        <button
          onClick={onRescan}
          disabled={isLoading}
          className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent/15 text-accent hover:bg-accent/25 transition-colors"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin" : ""}`} />
          Run Health Scan
        </button>
      </div>
    );
  }

  const scoreColor =
    score.overall_score >= 80 ? "var(--color-success)" :
    score.overall_score >= 60 ? "var(--color-warning)" : "var(--color-danger)";

  const scoreBg =
    score.overall_score >= 80 ? "var(--color-success-dim)" :
    score.overall_score >= 60 ? "var(--color-warning-dim)" : "var(--color-danger-dim)";

  const radius = 30;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score.overall_score / 100) * circumference;

  const attentionCategories = score.categories.filter((c) => c.status !== "good");
  const hasIssues = attentionCategories.length > 0;

  return (
    <div className="glass-panel p-5 hover:bg-surface-hover/50 transition-all duration-300">
      {/* Top Bar: Score + Summary + Rescan */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-5">
          {/* Circular Score Ring */}
          <div className="relative w-[72px] h-[72px] shrink-0">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 72 72">
              <circle cx="36" cy="36" r={radius} fill="none" stroke="var(--color-track)" strokeWidth="5" />
              <circle
                cx="36" cy="36" r={radius}
                fill="none" stroke={scoreColor} strokeWidth="5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={offset}
                style={{
                  transition: "stroke-dashoffset 1s cubic-bezier(0.4,0,0.2,1), stroke 0.5s ease",
                  filter: `drop-shadow(0 0 6px color-mix(in srgb, ${scoreColor} 25%, transparent))`,
                }}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[18px] font-bold tabular-nums" style={{ color: scoreColor }}>
                {score.overall_score}
              </span>
            </div>
          </div>

          {/* Headline + Status */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1.5">
              <Heart className="w-4 h-4" style={{ color: scoreColor }} />
              <span className="text-[14px] font-semibold text-text-primary">System Health Rating</span>
              <span
                className="text-[11px] px-2 py-0.5 rounded-full font-medium capitalize"
                style={{ backgroundColor: scoreBg, color: scoreColor }}
              >
                {score.overall_status}
              </span>
            </div>

            <p className="text-[12px] text-text-secondary">
              {hasIssues
                ? `${attentionCategories.length} category${attentionCategories.length > 1 ? "ies" : ""} recommend${attentionCategories.length === 1 ? "s" : ""} optimization or attention.`
                : "All diagnosed subsystems are operating in peak health with zero critical alerts."}
            </p>
          </div>
        </div>

        {/* Scan Actions & Timestamp */}
        <div className="flex items-center gap-3 shrink-0 self-start md:self-center">
          {lastScannedAt && (
            <span className="text-[11px] text-text-tertiary hidden sm:inline">
              Last scan: {lastScannedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
          )}
          <button
            onClick={onRescan}
            disabled={isLoading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium bg-surface-hover hover:bg-border text-text-primary border border-border transition-all hover:border-text-tertiary/40 active:scale-95 disabled:opacity-50"
            title="Perform fresh diagnostic triage scan"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? "animate-spin text-accent" : "text-text-tertiary"}`} />
            <span>{isLoading ? "Scanning..." : "Rescan System"}</span>
          </button>
        </div>
      </div>

      {/* Category Pills Matrix */}
      <div className="mt-4 pt-3 border-t border-border flex flex-wrap gap-x-4 gap-y-2">
        {score.categories.map((cat) => {
          const catColor = cat.status === "good" ? "var(--color-success)" :
                           cat.status === "warning" ? "var(--color-warning)" : "var(--color-danger)";
          return (
            <div key={cat.name} className="flex items-center gap-1.5 bg-surface/40 px-2 py-1 rounded-md border border-border/40">
              <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: catColor }} />
              <span className="text-[11px] text-text-tertiary">{cat.name}</span>
              <span className="text-[11px] font-bold tabular-nums" style={{ color: catColor }}>
                {cat.score}
              </span>
            </div>
          );
        })}
      </div>

      {/* Actionable Triage Section */}
      {hasIssues ? (
        <div className="mt-4 pt-3 border-t border-border">
          <div className="flex items-center gap-2 mb-2.5">
            <AlertTriangle className="w-3.5 h-3.5 text-warning" />
            <span className="text-[12px] font-semibold text-text-primary uppercase tracking-wide">
              1-Click Triage Recommendations
            </span>
          </div>

          <div className="flex flex-col gap-2">
            {attentionCategories.map((cat) => {
              const routeInfo = getTriageRoute(cat.name);
              const isCrit = cat.status === "critical";

              return (
                <div
                  key={cat.name}
                  className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-2.5 rounded-lg border transition-all ${
                    isCrit
                      ? "bg-danger/5 border-danger/20 hover:border-danger/40"
                      : "bg-warning/5 border-warning/20 hover:border-warning/40"
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className={`mt-0.5 shrink-0 ${isCrit ? "text-danger" : "text-warning"}`}>
                      {getIcon(cat.icon)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[12.5px] font-medium text-text-primary">
                          {cat.name}
                        </span>
                        <span
                          className={`text-[10px] px-1.5 py-0.5 rounded font-semibold uppercase ${
                            isCrit ? "bg-danger/20 text-danger" : "bg-warning/20 text-warning"
                          }`}
                        >
                          {cat.status}
                        </span>
                      </div>
                      <p className="text-[11.5px] text-text-secondary mt-0.5">
                        {cat.detail}
                      </p>
                      {cat.action && (
                        <p className="text-[11px] text-text-tertiary mt-0.5 italic">
                          Action: {cat.action}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    onClick={() => navigate(routeInfo.page)}
                    className="shrink-0 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-accent text-on-accent hover:bg-accent/90 transition-all active:scale-95 shadow-sm"
                  >
                    <span>{routeInfo.label}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-xs text-text-tertiary">
          <div className="flex items-center gap-2 text-success">
            <CheckCircle2 className="w-4 h-4" />
            <span className="font-medium text-text-secondary">No critical issues detected. System is running at optimal health.</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate("quicktools")}
              className="text-accent/80 hover:text-accent hover:underline text-xs flex items-center gap-1"
            >
              <span>Quick Tools</span>
              <ChevronRight className="w-3 h-3" />
            </button>
            <span className="text-border">|</span>
            <button
              onClick={() => navigate("diskanalyzer")}
              className="text-accent/80 hover:text-accent hover:underline text-xs flex items-center gap-1"
            >
              <span>Disk Analyzer</span>
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Circular Gauge ─── */
interface GaugeProps {
  value: number;
  max: number;
  label: string;
  unit?: string;
  icon: React.ReactNode;
}

function CircularGauge({ value, max, label, unit = "%", icon, subLabel }: GaugeProps & { subLabel?: string }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (pct / 100) * circumference;

  const color =
    pct > 80 ? "text-danger" : pct > 50 ? "text-warning" : "text-success";
  const strokeColor =
    pct > 80 ? "var(--color-danger)" : pct > 50 ? "var(--color-warning)" : "var(--color-success)";
  const glowColor =
    pct > 80
      ? "var(--color-danger-dim)"
      : pct > 50
      ? "var(--color-warning-dim)"
      : "var(--color-success-dim)";

  return (
    <div className="glass-panel flex flex-col items-center justify-center gap-3 p-6
                    hover:bg-surface-hover transition-all duration-300 group">
      <div className="relative w-[130px] h-[130px]">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
          {/* Track */}
          <circle
            cx="60" cy="60" r={radius}
            fill="none"
            stroke="var(--color-track)"
            strokeWidth="8"
          />
          {/* Value arc */}
          <circle
            cx="60" cy="60" r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{
              transition: "stroke-dashoffset 0.8s cubic-bezier(0.4,0,0.2,1), stroke 0.5s ease",
              filter: `drop-shadow(0 0 8px ${glowColor})`,
            }}
          />
        </svg>

        {/* Center content */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`text-2xl font-bold tabular-nums tracking-tight ${color}`}>
            {pct.toFixed(0)}
          </span>
          <span className="text-[11px] text-text-tertiary font-medium">{unit}</span>
        </div>
      </div>

      <div className="flex flex-col items-center gap-0.5">
        <div className="flex items-center gap-2">
          <span className="text-text-tertiary group-hover:text-text-secondary transition-colors">{icon}</span>
          <span className="text-[13px] font-medium text-text-secondary group-hover:text-text-primary transition-colors">
            {label}
          </span>
        </div>
        {subLabel && (
          <span className="text-[10px] text-text-tertiary font-mono tabular-nums">{subLabel}</span>
        )}
      </div>

      {/* Usage detail */}
      {max > 1 && (
        <span className="text-[11px] text-text-tertiary font-mono">
          {value.toFixed(1)} / {max.toFixed(1)} GB
        </span>
      )}
    </div>
  );
}

/* ─── Spec Card ─── */
interface SpecCardProps {
  icon: React.ReactNode;
  title: string;
  value: string;
  sub?: string;
}

function SpecCard({ icon, title, value, sub }: SpecCardProps) {
  return (
    <div className="glass-panel flex items-start gap-3.5 p-4
                    hover:bg-surface-hover transition-all duration-300 group">
      <div className="flex items-center justify-center w-9 h-9 rounded-lg
                      bg-accent/10 text-accent shrink-0 group-hover:bg-accent/15
                      transition-colors duration-300">
        {icon}
      </div>
      <div className="flex flex-col min-w-0">
        <span className="text-[11px] font-medium text-text-tertiary uppercase tracking-wider mb-0.5">
          {title}
        </span>
        <span className="text-[13.5px] font-semibold text-text-primary truncate leading-snug">
          {value}
        </span>
        {sub && (
          <span className="text-[11px] text-text-tertiary mt-0.5 truncate">{sub}</span>
        )}
      </div>
    </div>
  );
}

/* ─── Disk Card ─── */
function DiskCard({ disk, onOpenDrive }: { disk: DiskInfo; onOpenDrive?: (mountPoint: string) => void }) {
  const total = disk.total;
  const used = disk.used;
  const free = total - used;
  const pct = total > 0 ? (used / total) * 100 : 0;
  const color = pct > 90 ? "var(--color-danger)" : pct > 70 ? "var(--color-warning)" : "var(--color-success)";
  const glow = pct > 90 ? "var(--color-danger-dim)" : pct > 70 ? "var(--color-warning-dim)" : "var(--color-success-dim)";

  return (
    <div
      role={onOpenDrive ? "button" : undefined}
      tabIndex={onOpenDrive ? 0 : undefined}
      aria-label={onOpenDrive ? `Inspect drive ${disk.mount_point} in Storage & Disks` : undefined}
      onClick={onOpenDrive ? () => onOpenDrive(disk.mount_point) : undefined}
      onKeyDown={
        onOpenDrive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onOpenDrive(disk.mount_point);
              }
            }
          : undefined
      }
      className={`glass-panel p-4 hover:bg-surface-hover transition-all duration-300 group ${
        onOpenDrive ? "cursor-pointer hover:border-accent/30" : ""
      }`}
    >
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-accent/10">
            <HardDrive className="w-4 h-4 text-accent" />
          </div>
          <div className="flex flex-col">
            <span className="text-[13px] font-semibold text-text-primary leading-tight">{disk.name}</span>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-surface-hover text-text-tertiary font-medium">
                {disk.disk_type}
              </span>
              <span className="text-[10px] text-text-tertiary font-mono">{disk.file_system}</span>
            </div>
          </div>
        </div>
        <span className="text-[12px] font-mono tabular-nums text-text-tertiary">
          {pct.toFixed(0)}%
        </span>
      </div>

      {/* Usage bar */}
      <div className="w-full h-2 rounded-full bg-surface-hover overflow-hidden mb-2">
        <div
          className="h-full rounded-full transition-all duration-700 ease-out"
          style={{
            width: `${pct}%`,
            background: color,
            boxShadow: `0 0 8px ${glow}`,
          }}
        />
      </div>

      {/* Stats */}
      <div className="flex justify-between text-[11px] text-text-tertiary font-mono tabular-nums">
        <span>Used: {bytesToGB(used).toFixed(1)} GB</span>
        <span>Free: {bytesToGB(free).toFixed(1)} GB</span>
        <span>Total: {bytesToGB(total).toFixed(1)} GB</span>
      </div>
    </div>
  );
}

/* ─── IP Card ─── */
function IPCard({ internalIp, externalIp }: { internalIp: string; externalIp: string }) {
  const [copied, setCopied] = useState<string | null>(null);

  const copyToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    } catch { /* clipboard may fail */ }
  };

  return (
    <div className="glass-panel p-4 hover:bg-surface-hover transition-all duration-300 col-span-full">
      <div className="flex items-center gap-2.5 mb-3">
        <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-accent/10">
          <Globe className="w-4 h-4 text-accent" />
        </div>
        <span className="text-[13px] font-semibold text-text-primary">Network</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex items-center justify-between gap-2 bg-surface rounded-lg px-3 py-2.5 border border-border">
          <div className="flex items-center gap-2 min-w-0">
            <Wifi className="w-3.5 h-3.5 text-success/60 shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] text-text-tertiary uppercase font-semibold">Internal IP</span>
              <span className="text-[12.5px] text-text-secondary font-mono truncate">{internalIp}</span>
            </div>
          </div>
          <button
            type="button"
            aria-label="Copy internal IP"
            onClick={() => copyToClipboard(internalIp, "internal")}
            className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary hover:text-text-secondary
                       hover:bg-surface-hover transition-all duration-200 shrink-0"
            title="Copy to clipboard"
          >
            {copied === "internal" ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 bg-surface rounded-lg px-3 py-2.5 border border-border">
          <div className="flex items-center gap-2 min-w-0">
            <Globe className="w-3.5 h-3.5 text-accent/60 shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] text-text-tertiary uppercase font-semibold">External IP</span>
              <span className="text-[12.5px] text-text-secondary font-mono truncate">{externalIp}</span>
            </div>
          </div>
          <button
            type="button"
            aria-label="Copy external IP"
            onClick={() => copyToClipboard(externalIp, "external")}
            className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary hover:text-text-secondary
                       hover:bg-surface-hover transition-all duration-200 shrink-0"
            title="Copy to clipboard"
          >
            {copied === "external" ? <Check className="w-3 h-3 text-success" /> : <Copy className="w-3 h-3" />}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ─── Skeleton ─── */
function SkeletonGauge() {
  return (
    <div className="glass-panel flex flex-col items-center justify-center gap-3 p-6">
      <div className="w-[130px] h-[130px] rounded-full shimmer" />
      <div className="h-4 w-16 shimmer" />
    </div>
  );
}

function SkeletonSpec() {
  return (
    <div className="glass-panel flex items-start gap-3.5 p-4">
      <div className="w-9 h-9 rounded-lg shimmer shrink-0" />
      <div className="flex flex-col gap-1.5 flex-1">
        <div className="h-3 w-16 shimmer" />
        <div className="h-4 w-32 shimmer" />
      </div>
    </div>
  );
}

/* ─── Helper: format bytes to GB ─── */
function bytesToGB(bytes: number): number {
  return bytes / (1024 * 1024 * 1024);
}

/* ─── Helper: format network speed ─── */
function formatNetSpeed(kbps: number): string {
  if (kbps >= 1024) return `${(kbps / 1024).toFixed(1)} MB/s`;
  return `${kbps.toFixed(0)} KB/s`;
}

/* ─── Helper: format disk I/O speed ─── */
function formatDiskSpeed(bytesPerSec: number): string {
  if (bytesPerSec >= 1024 * 1024 * 1024) return `${(bytesPerSec / (1024 * 1024 * 1024)).toFixed(1)} GB/s`;
  if (bytesPerSec >= 1024 * 1024) return `${(bytesPerSec / (1024 * 1024)).toFixed(1)} MB/s`;
  if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
  return `${bytesPerSec.toFixed(0)} B/s`;
}

/* ─── Dashboard ─── */
export default function Dashboard() {
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [specs, setSpecs] = useState<SystemSpecs | null>(null);
  const [loading, setLoading] = useState(true);
  const [healthScore, setHealthScore] = useState<SystemHealthScore | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [lastScannedAt, setLastScannedAt] = useState<Date | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { showToast } = useToast();
  const errorShownRef = useRef(false);
  const isVisible = usePageVisible('dashboard');
  const navigate = useNavigate();
  const { dashboardRefreshMs } = useSettings();

  // Performance history (120-second rolling window — extended)
  const MAX_POINTS = 60;
  const [cpuHistory, setCpuHistory] = useState<number[]>([]);
  const [ramHistory, setRamHistory] = useState<number[]>([]);
  const [netDownHistory, setNetDownHistory] = useState<number[]>([]);
  const [netUpHistory, setNetUpHistory] = useState<number[]>([]);
  const prevNetRef = useRef<{ rx: number; tx: number; time: number } | null>(null);

  // GPU history
  const [gpuHistory, setGpuHistory] = useState<number[]>([]);
  const [gpuMemUsed, setGpuMemUsed] = useState<number | null>(null);
  const [gpuMemTotal, setGpuMemTotal] = useState<number | null>(null);

  // Disk I/O history
  const [diskReadHistory, setDiskReadHistory] = useState<number[]>([]);
  const [diskWriteHistory, setDiskWriteHistory] = useState<number[]>([]);

  // CPU speed
  const [cpuSpeedMhz, setCpuSpeedMhz] = useState<number | null>(null);

  // Per-core CPU
  const [perCoreUsage, setPerCoreUsage] = useState<number[]>([]);
  const [showPerCore, setShowPerCore] = useState(false);

  // Expanded sparkline view (stores metric key so modal updates live every tick)
  const [expandedGraph, setExpandedGraph] = useState<
    "cpu" | "ram" | "gpu" | "netDown" | "netUp" | "diskRead" | "diskWrite" | null
  >(null);
  const inFlightRef = useRef(false);

  // Fetch only stats (called every 2s)
  const fetchStats = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    try {
      const s = await api.system.getSystemStats();
      setStats(s);

      // Update history
      setCpuHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), s.cpu_usage]);
      setRamHistory((prev) => {
        const pct = s.ram_total > 0 ? (s.ram_used / s.ram_total) * 100 : 0;
        return [...prev.slice(-(MAX_POINTS - 1)), pct];
      });

      // Network speed calculation (bytes/sec -> KB/s)
      const now = Date.now();
      if (prevNetRef.current) {
        const dtSec = (now - prevNetRef.current.time) / 1000;
        if (dtSec > 0) {
          const downSpeed = (s.net_rx_bytes - prevNetRef.current.rx) / dtSec / 1024; // KB/s
          const upSpeed = (s.net_tx_bytes - prevNetRef.current.tx) / dtSec / 1024;
          setNetDownHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), Math.max(0, downSpeed)]);
          setNetUpHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), Math.max(0, upSpeed)]);
        }
      } else {
        setNetDownHistory((prev) => (prev.length === 0 ? [0] : prev));
        setNetUpHistory((prev) => (prev.length === 0 ? [0] : prev));
      }
      prevNetRef.current = { rx: s.net_rx_bytes, tx: s.net_tx_bytes, time: now };

      // Per-core CPU
      if (s.per_core_usage) setPerCoreUsage(s.per_core_usage);

      // GPU
      if (s.gpu_usage != null) {
        setGpuHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), s.gpu_usage!]);
      }
      if (s.gpu_memory_used != null) setGpuMemUsed(s.gpu_memory_used);
      if (s.gpu_memory_total != null) setGpuMemTotal(s.gpu_memory_total);

      // Disk I/O
      setDiskReadHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), s.disk_read_bytes || 0]);
      setDiskWriteHistory((prev) => [...prev.slice(-(MAX_POINTS - 1)), s.disk_write_bytes || 0]);

      // CPU speed
      if (s.cpu_speed_mhz != null) setCpuSpeedMhz(s.cpu_speed_mhz);
    } catch (err) {
      if (!errorShownRef.current) {
        showToast("Failed to fetch system stats", "error");
        errorShownRef.current = true;
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  // Fetch specs once on mount (expensive, rarely changes)
  useEffect(() => {
    api.system.getSystemSpecs()
      .then(setSpecs)
      .catch(() => showToast("Failed to load system specs", "error"));
  }, []);

  // Fetch health score on mount or on demand
  const scanHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const res = await api.system.getHealthScore();
      setHealthScore(res);
      setLastScannedAt(new Date());
    } catch {
      showToast("Failed to load health score", "error");
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    scanHealth();
  }, [scanHealth]);

  useEffect(() => {
    fetchStats();
    if (isVisible) {
      intervalRef.current = setInterval(fetchStats, dashboardRefreshMs);
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchStats, isVisible, dashboardRefreshMs]);

  return (
    <div className="flex flex-col gap-6 animate-fade-in">
      {/* Symptom-Based Guided Troubleshooter */}
      <SymptomTroubleshooter />

      {/* Health Score */}
      <section>
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
          System Health
        </h2>
        <HealthScoreCard
          score={healthScore}
          isLoading={healthLoading}
          onRescan={scanHealth}
          lastScannedAt={lastScannedAt}
        />
      </section>

      {/* System Specs */}
      <section>
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
          System Information
        </h2>
        <div className="grid grid-cols-2 xl:grid-cols-3 gap-3">
          {loading || !specs ? (
            Array.from({ length: 5 }).map((_, i) => <SkeletonSpec key={i} />)
          ) : (
            <>
              <SpecCard
                icon={<Monitor className="w-4 h-4" />}
                title="Operating System"
                value={specs.os_version}
              />
              <SpecCard
                icon={<Cpu className="w-4 h-4" />}
                title="Processor"
                value={specs.cpu_name}
              />
              <SpecCard
                icon={<Monitor className="w-4 h-4" />}
                title="Graphics"
                value={specs.gpu_name}
              />
              <SpecCard
                icon={<Globe className="w-4 h-4" />}
                title="Hostname"
                value={specs.hostname}
              />
              <SpecCard
                icon={<Clock className="w-4 h-4" />}
                title="Uptime"
                value={specs.uptime}
              />
            </>
          )}
        </div>
      </section>

      {/* System Gauges */}
      <section>
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
          System Resources
        </h2>
        <div className={`grid gap-4 ${loading || !stats || stats.gpu_usage != null ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-3'}`}>
          {loading || !stats ? (
            <>
              <SkeletonGauge />
              <SkeletonGauge />
              <SkeletonGauge />
              <SkeletonGauge />
            </>
          ) : (
            <>
              <CircularGauge
                value={stats.cpu_usage}
                max={100}
                label="CPU"
                icon={<Cpu className="w-4 h-4" />}
                subLabel={cpuSpeedMhz ? `${(cpuSpeedMhz / 1000).toFixed(2)} GHz` : undefined}
              />
              <CircularGauge
                value={bytesToGB(stats.ram_used)}
                max={bytesToGB(stats.ram_total)}
                label="Memory"
                icon={<Server className="w-4 h-4" />}
              />
              <CircularGauge
                value={bytesToGB(stats.disk_used)}
                max={bytesToGB(stats.disk_total)}
                label="Total Disk"
                icon={<HardDrive className="w-4 h-4" />}
              />
              {stats.gpu_usage != null && (
                <CircularGauge
                  value={stats.gpu_usage}
                  max={100}
                  label="GPU"
                  icon={<Monitor className="w-4 h-4" />}
                  subLabel={gpuMemUsed != null && gpuMemTotal != null
                    ? `${gpuMemUsed} / ${gpuMemTotal} MB`
                    : undefined
                  }
                />
              )}
            </>
          )}
      </div>
      </section>

      {/* Memory Composition */}
      {stats && stats.ram_cached != null && (
        <section>
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
            Memory Composition
          </h2>
          <div className="glass-panel p-4">
            {(() => {
              const totalBytes = stats.ram_total;
              const usedBytes = stats.ram_used;
              const cachedBytes = stats.ram_cached || 0;
              const pagedPool = stats.ram_paged_pool || 0;
              const availableBytes = stats.ram_available;
              const otherUsed = Math.max(0, usedBytes - cachedBytes - pagedPool);

              const toGB = (b: number) => (b / (1024 * 1024 * 1024)).toFixed(1);
              const pct = (b: number) => totalBytes > 0 ? ((b / totalBytes) * 100) : 0;

              const segments = [
                { label: "In Use", bytes: otherUsed, color: "var(--color-accent)" },
                { label: "Cached", bytes: cachedBytes, color: "var(--color-success)" },
                { label: "Paged Pool", bytes: pagedPool, color: "#a855f7" },
                { label: "Available", bytes: availableBytes, color: "var(--color-track)" },
              ];

              return (
                <>
                  {/* Stacked bar */}
                  <div className="flex w-full h-5 rounded-full overflow-hidden bg-surface mb-3">
                    {segments.map((seg) => (
                      seg.bytes > 0 && (
                        <div
                          key={seg.label}
                          className="h-full transition-all duration-700 first:rounded-l-full last:rounded-r-full"
                          style={{
                            width: `${pct(seg.bytes)}%`,
                            backgroundColor: seg.color,
                            opacity: seg.label === "Available" ? 1 : 0.8,
                          }}
                          title={`${seg.label}: ${toGB(seg.bytes)} GB (${pct(seg.bytes).toFixed(0)}%)`}
                        />
                      )
                    ))}
                  </div>

                  {/* Legend */}
                  <div className="flex items-center gap-5 flex-wrap">
                    {segments.filter(s => s.bytes > 0).map((seg) => (
                      <div key={seg.label} className="flex items-center gap-1.5">
                        <div className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: seg.color, opacity: seg.label === "Available" ? 1 : 0.8 }} />
                        <span className="text-[11px] text-text-tertiary">{seg.label}</span>
                        <span className="text-[11px] text-text-secondary font-mono tabular-nums">{toGB(seg.bytes)} GB</span>
                      </div>
                    ))}
                  </div>

                  {/* Secondary stats */}
                  <div className="flex items-center gap-6 mt-3 pt-3 border-t border-border">
                    {stats.ram_committed != null && stats.ram_commit_limit != null && (
                      <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary">
                        <span>Committed:</span>
                        <span className="text-text-secondary font-mono tabular-nums">{toGB(stats.ram_committed)} / {toGB(stats.ram_commit_limit)} GB</span>
                      </div>
                    )}
                    {stats.swap_total > 0 && (
                      <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary">
                        <span>Swap:</span>
                        <span className="text-text-secondary font-mono tabular-nums">{toGB(stats.swap_used)} / {toGB(stats.swap_total)} GB</span>
                      </div>
                    )}
                    {stats.ram_non_paged_pool != null && (
                      <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary">
                        <span>Non-Paged Pool:</span>
                        <span className="text-text-secondary font-mono tabular-nums">{toGB(stats.ram_non_paged_pool)} GB</span>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}
          </div>
        </section>
      )}

      {/* Performance Sparklines — rendered immediately at t=0s to prevent Cumulative Layout Shift */}
      {stats && (
        <section>
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
            Performance History
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <Sparkline data={cpuHistory} color="var(--color-accent)" max={100} label="CPU Usage" unit="%"
              onExpand={() => setExpandedGraph("cpu")} />
            <Sparkline data={ramHistory} color="var(--color-success)" max={100} label="Memory Usage" unit="%"
              onExpand={() => setExpandedGraph("ram")} />
            {stats.gpu_usage != null && (
              <Sparkline data={gpuHistory} color="#a855f7" max={100} label="GPU Usage" unit="%"
                onExpand={() => setExpandedGraph("gpu")} />
            )}
            <Sparkline
              data={netDownHistory} color="var(--color-success)"
              max={Math.max(...netDownHistory, 100)}
              label="↓ Download" unit=" KB/s" formatValue={formatNetSpeed}
              onExpand={() => setExpandedGraph("netDown")}
            />
            <Sparkline
              data={netUpHistory} color="var(--color-warning)"
              max={Math.max(...netUpHistory, 100)}
              label="↑ Upload" unit=" KB/s" formatValue={formatNetSpeed}
              onExpand={() => setExpandedGraph("netUp")}
            />
            <Sparkline
              data={diskReadHistory} color="var(--color-info)"
              max={Math.max(...diskReadHistory, 1024)}
              label="Disk Read" unit=" B/s" formatValue={formatDiskSpeed}
              onExpand={() => setExpandedGraph("diskRead")}
            />
            <Sparkline
              data={diskWriteHistory} color="var(--color-warning)"
              max={Math.max(...diskWriteHistory, 1024)}
              label="Disk Write" unit=" B/s" formatValue={formatDiskSpeed}
              onExpand={() => setExpandedGraph("diskWrite")}
            />
          </div>
        </section>
      )}

      {/* Per-Core CPU */}
      {perCoreUsage.length > 0 && (
        <section>
          <button
            onClick={() => setShowPerCore(!showPerCore)}
            className="flex items-center gap-2 mb-3 px-1 group cursor-pointer"
          >
            <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]
                           group-hover:text-text-secondary transition-colors">
              Per-Core CPU ({perCoreUsage.length} cores)
            </h2>
            {showPerCore
              ? <ChevronUp className="w-3 h-3 text-text-tertiary" />
              : <ChevronDown className="w-3 h-3 text-text-tertiary" />
            }
          </button>
          {showPerCore && (
            <div className="glass-panel p-4 animate-fade-in">
              <div className={`grid gap-1.5 ${
                perCoreUsage.length <= 8 ? "grid-cols-1" :
                perCoreUsage.length <= 16 ? "grid-cols-2" : "grid-cols-3"
              }`}>
                {perCoreUsage.map((usage, i) => {
                  const barColor =
                    usage > 80 ? "bg-danger" : usage > 50 ? "bg-warning" : "bg-success";
                  const glowColor =
                    usage > 80 ? "shadow-danger/20" : usage > 50 ? "shadow-warning/20" : "shadow-success/20";
                  return (
                    <div key={i} className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-text-tertiary w-6 text-right shrink-0">
                        {i}
                      </span>
                      <div className="flex-1 h-3 bg-surface rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 shadow-sm ${barColor} ${glowColor}`}
                          style={{ width: `${Math.min(usage, 100)}%` }}
                        />
                      </div>
                      <span className={`text-[10px] font-mono tabular-nums w-10 text-right ${
                        usage > 80 ? "text-danger" : usage > 50 ? "text-warning" : "text-text-tertiary"
                      }`}>
                        {usage.toFixed(0)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Network IPs */}
      {stats && (
        <section>
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
            Network
          </h2>
          <IPCard internalIp={stats.internal_ip} externalIp={stats.external_ip} />
        </section>
      )}

      {/* Per-Disk Storage */}
      {stats && stats.disks && stats.disks.length > 0 && (
        <section>
          <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-3 px-1">
            Disk Drives
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {stats.disks.map((disk, i) => (
              <DiskCard
                key={`${disk.mount_point}-${i}`}
                disk={disk}
                onOpenDrive={(mountPoint) => navigate("diskanalyzer", { drive: mountPoint })}
              />
            ))}
          </div>
        </section>
      )}

      {/* Expanded Sparkline Modal */}
      {expandedGraph && (() => {
        const graphConfig = {
          cpu: { data: cpuHistory, color: "var(--color-accent)", max: 100, label: "CPU Usage", unit: "%", formatValue: undefined },
          ram: { data: ramHistory, color: "var(--color-success)", max: 100, label: "Memory Usage", unit: "%", formatValue: undefined },
          gpu: { data: gpuHistory, color: "#a855f7", max: 100, label: "GPU Usage", unit: "%", formatValue: undefined },
          netDown: { data: netDownHistory, color: "var(--color-success)", max: Math.max(...netDownHistory, 100), label: "↓ Download", unit: " KB/s", formatValue: formatNetSpeed },
          netUp: { data: netUpHistory, color: "var(--color-warning)", max: Math.max(...netUpHistory, 100), label: "↑ Upload", unit: " KB/s", formatValue: formatNetSpeed },
          diskRead: { data: diskReadHistory, color: "var(--color-info)", max: Math.max(...diskReadHistory, 1024), label: "Disk Read", unit: " B/s", formatValue: formatDiskSpeed },
          diskWrite: { data: diskWriteHistory, color: "var(--color-warning)", max: Math.max(...diskWriteHistory, 1024), label: "Disk Write", unit: " B/s", formatValue: formatDiskSpeed },
        }[expandedGraph];
        return (
          <ExpandedSparkline
            data={graphConfig.data}
            color={graphConfig.color}
            max={graphConfig.max}
            label={graphConfig.label}
            unit={graphConfig.unit}
            formatValue={graphConfig.formatValue}
            onClose={() => setExpandedGraph(null)}
          />
        );
      })()}
    </div>
  );
}
