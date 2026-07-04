import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Trash2,
  Zap,
  Shield,
  HardDrive,
  CheckCircle,
  AlertTriangle,
  XCircle,
  Loader2,
  Disc,
  Upload,
  ShieldAlert,
} from "lucide-react";
import type { CleanupTarget, OptimizeStatus, ErrorCheckResult } from "../types";
import { useToast } from "./ToastProvider";

/* ─── Format Helpers ─── */
function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value.toFixed(exp > 1 ? 1 : 0)} ${units[exp]}`;
}

/* ─── Shimmer Rows ─── */
function ShimmerRows({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-1 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 rounded-lg"
          style={{
            background:
              "linear-gradient(90deg, rgba(255,255,255,0.03) 25%, rgba(255,255,255,0.06) 50%, rgba(255,255,255,0.03) 75%)",
            backgroundSize: "200% 100%",
            animation: `shimmer 1.5s ease-in-out infinite`,
            animationDelay: `${i * 0.08}s`,
          }}
        />
      ))}
    </div>
  );
}

/* ─── Section Header ─── */
function SectionHeader({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: React.ElementType;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="flex items-center gap-2 mb-3">
      <div className="w-8 h-8 rounded-lg bg-accent/10 flex items-center justify-center">
        <Icon className="w-4 h-4 text-accent" />
      </div>
      <div>
        <div className="text-[13px] font-semibold text-text-primary/90">{title}</div>
        <div className="text-[10.5px] text-text-tertiary">{subtitle}</div>
      </div>
    </div>
  );
}

/* ─── Admin Badge ─── */
function AdminBadge() {
  return (
    <span title="Requires administrator privileges">
      <ShieldAlert className="w-3.5 h-3.5 text-[#ffa502]" />
    </span>
  );
}

/* ─── Props ─── */
interface DiskMaintenanceTabProps {
  selectedDrive: string;
  isAdmin: boolean;
  onAdminRequired: () => void;
}

/* ═══════════════════════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════════════════════ */
export default function DiskMaintenanceTab({
  selectedDrive,
  isAdmin,
  onAdminRequired,
}: DiskMaintenanceTabProps) {
  return (
    <div className="flex flex-col gap-4 flex-1 overflow-y-auto animate-fade-in">
      <CleanupSection selectedDrive={selectedDrive} isAdmin={isAdmin} onAdminRequired={onAdminRequired} />
      <OptimizeSection selectedDrive={selectedDrive} isAdmin={isAdmin} onAdminRequired={onAdminRequired} />
      <ErrorCheckSection selectedDrive={selectedDrive} isAdmin={isAdmin} onAdminRequired={onAdminRequired} />
      <MountImageSection isAdmin={isAdmin} onAdminRequired={onAdminRequired} />
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   SECTION 1 — DISK CLEANUP
   ═══════════════════════════════════════════════════════ */
function CleanupSection({
  selectedDrive,
  isAdmin: _isAdmin,
  onAdminRequired: _onAdminRequired,
}: {
  selectedDrive: string;
  isAdmin: boolean;
  onAdminRequired: () => void;
}) {
  const { showToast } = useToast();
  const [targets, setTargets] = useState<CleanupTarget[]>([]);
  const [checkedIds, setCheckedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [cleaning, setCleaning] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const fetchTargets = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<CleanupTarget[]>("get_cleanup_targets", { drive: selectedDrive });
      setTargets(data);
      setCheckedIds(new Set(data.map((t) => t.id)));
    } catch (err) {
      showToast(`Failed to load cleanup targets: ${err}`, "error");
      setTargets([]);
      setCheckedIds(new Set());
    } finally {
      setLoading(false);
    }
  }, [selectedDrive, showToast]);

  useEffect(() => {
    fetchTargets();
  }, [fetchTargets]);

  const toggleCheck = (id: string) => {
    setCheckedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const totalReclaimable = targets
    .filter((t) => checkedIds.has(t.id))
    .reduce((sum, t) => sum + t.size_bytes, 0);

  const handleCleanup = async () => {
    setConfirmOpen(false);
    setCleaning(true);
    try {
      const ids = Array.from(checkedIds);
      const result = await invoke<string>("run_cleanup", { drive: selectedDrive, targets: ids });
      showToast(result || "Cleanup completed successfully", "success");
      fetchTargets();
    } catch (err) {
      showToast(`Cleanup failed: ${err}`, "error");
    } finally {
      setCleaning(false);
    }
  };

  return (
    <div className="glass-panel p-4 flex flex-col gap-3">
      <SectionHeader
        icon={Trash2}
        title="Disk Cleanup"
        subtitle={`Remove temporary and unnecessary files from ${selectedDrive}`}
      />

      {loading ? (
        <ShimmerRows rows={5} />
      ) : targets.length === 0 ? (
        <div className="text-[12px] text-text-tertiary text-center py-4">
          No cleanup targets found for this drive.
        </div>
      ) : (
        <>
          {/* Summary bar */}
          <div className="flex items-center justify-between px-2 py-2 bg-surface rounded-lg">
            <span className="text-[12px] text-text-secondary">
              Total reclaimable space:{" "}
              <span className="font-semibold text-accent tabular-nums">
                {formatBytes(totalReclaimable)}
              </span>
            </span>
            <span className="text-[10.5px] text-text-tertiary">
              {checkedIds.size} of {targets.length} selected
            </span>
          </div>

          {/* Checkbox list */}
          <div className="flex flex-col gap-1 max-h-[240px] overflow-y-auto">
            {targets.map((target) => (
              <label
                key={target.id}
                className="flex items-start gap-3 px-3 py-2.5 rounded-lg hover:bg-surface-hover
                           transition-colors cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={checkedIds.has(target.id)}
                  onChange={() => toggleCheck(target.id)}
                  className="mt-0.5 accent-[#60CDFF] w-3.5 h-3.5 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-[12px] font-medium text-text-primary/85">{target.name}</span>
                    <span className="text-[10.5px] text-text-tertiary font-mono tabular-nums">
                      {formatBytes(target.size_bytes)}
                    </span>
                  </div>
                  <div className="text-[10.5px] text-text-tertiary mt-0.5 leading-snug">
                    {target.description}
                  </div>
                </div>
              </label>
            ))}
          </div>

          {/* Inline confirm dialog */}
          {confirmOpen && (
            <div className="flex items-center gap-3 px-3 py-2.5 bg-[#ff4757]/10 border border-[#ff4757]/20 rounded-lg animate-fade-in">
              <AlertTriangle className="w-4 h-4 text-[#ff4757] shrink-0" />
              <span className="text-[12px] text-text-primary/85 flex-1">
                Delete <span className="font-semibold">{formatBytes(totalReclaimable)}</span> of files?
                This action cannot be undone.
              </span>
              <button
                onClick={handleCleanup}
                className="h-7 px-3 rounded-lg text-[11px] font-medium bg-[#ff4757] text-white
                           hover:bg-[#ff4757]/80 transition-all"
              >
                Confirm
              </button>
              <button
                onClick={() => setConfirmOpen(false)}
                className="h-7 px-3 rounded-lg text-[11px] font-medium border border-border
                           bg-surface text-text-tertiary hover:bg-surface-hover transition-all"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Clean Up button */}
          {!confirmOpen && (
            <div className="flex justify-end">
              <button
                onClick={() => {
                  if (checkedIds.size === 0) return;
                  setConfirmOpen(true);
                }}
                disabled={cleaning || checkedIds.size === 0}
                className="flex items-center gap-2 h-8 px-3 rounded-lg text-[12px] font-medium
                           border border-border bg-surface text-text-tertiary
                           hover:bg-surface-hover transition-all disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {cleaning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {cleaning ? "Cleaning…" : "Clean Up"}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   SECTION 2 — OPTIMIZE DRIVES
   ═══════════════════════════════════════════════════════ */
function OptimizeSection({
  selectedDrive,
  isAdmin,
  onAdminRequired,
}: {
  selectedDrive: string;
  isAdmin: boolean;
  onAdminRequired: () => void;
}) {
  const { showToast } = useToast();
  const [statuses, setStatuses] = useState<OptimizeStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [optimizingDrive, setOptimizingDrive] = useState<string | null>(null);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<OptimizeStatus[]>("get_optimize_status", { drive: selectedDrive });
      setStatuses(data);
    } catch (err) {
      showToast(`Failed to load optimize status: ${err}`, "error");
      setStatuses([]);
    } finally {
      setLoading(false);
    }
  }, [selectedDrive, showToast]);

  useEffect(() => {
    fetchStatus();
  }, [fetchStatus]);

  const handleOptimize = async (drive: string) => {
    if (!isAdmin) {
      onAdminRequired();
      return;
    }
    setOptimizingDrive(drive);
    try {
      const result = await invoke<string>("run_optimize", { drive });
      showToast(result || `Optimization of ${drive} completed`, "success");
      fetchStatus();
    } catch (err) {
      showToast(`Optimize failed: ${err}`, "error");
    } finally {
      setOptimizingDrive(null);
    }
  };

  const isSSD = (mediaType: string) =>
    mediaType.toLowerCase().includes("ssd") || mediaType.toLowerCase().includes("solid");

  return (
    <div className="glass-panel p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <SectionHeader
          icon={Zap}
          title="Optimize Drives"
          subtitle="Defragment HDDs or retrim SSDs to maintain performance"
        />
        {!isAdmin && (
          <div className="ml-auto">
            <AdminBadge />
          </div>
        )}
      </div>

      {loading ? (
        <ShimmerRows rows={3} />
      ) : statuses.length === 0 ? (
        <div className="text-[12px] text-text-tertiary text-center py-4">
          No drive optimization data available.
        </div>
      ) : (
        <div className="flex flex-col overflow-hidden">
          {/* Table header */}
          <div
            className="grid grid-cols-[60px_70px_1fr_80px_120px_100px] gap-2 px-4 py-2.5 text-[11px]
                        font-semibold text-text-tertiary uppercase tracking-wider border-b border-border"
          >
            <span>Drive</span>
            <span>Type</span>
            <span>Status</span>
            <span className="text-right">Fragment</span>
            <span className="text-right">Last Optimized</span>
            <span className="text-right">Action</span>
          </div>

          {/* Rows */}
          {statuses.map((s) => {
            const ssd = isSSD(s.media_type);
            const isOptimizing = optimizingDrive === s.drive_letter;
            return (
              <div
                key={s.drive_letter}
                className="grid grid-cols-[60px_70px_1fr_80px_120px_100px] gap-2 px-4 py-2.5
                           text-[12px] border-b border-border hover:bg-surface-hover transition-colors items-center"
              >
                {/* Drive letter */}
                <div className="flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5 text-text-tertiary" />
                  <span className="font-medium text-text-primary/85">{s.drive_letter}</span>
                </div>

                {/* Media type badge */}
                <span
                  className={`inline-flex items-center justify-center h-5 px-2 rounded text-[10px]
                              font-semibold uppercase tracking-wide
                              ${ssd ? "bg-[#2ed573]/10 text-[#2ed573]" : "bg-[#60CDFF]/10 text-[#60CDFF]"}`}
                >
                  {ssd ? "SSD" : "HDD"}
                </span>

                {/* Current status */}
                <span className="text-[11px] text-text-secondary truncate">{s.current_status}</span>

                {/* Fragment % */}
                <span className="text-right font-mono text-[11px] text-text-tertiary tabular-nums">
                  {s.fragment_percent !== null && !ssd ? `${s.fragment_percent}%` : "—"}
                </span>

                {/* Last optimized */}
                <span className="text-right text-[10.5px] text-text-tertiary truncate">
                  {s.last_optimized || "Never"}
                </span>

                {/* Action button */}
                <div className="flex justify-end">
                  <button
                    onClick={() => handleOptimize(s.drive_letter)}
                    disabled={isOptimizing}
                    className="flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium
                               border border-border bg-surface text-text-tertiary
                               hover:bg-surface-hover transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    {isOptimizing ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : !isAdmin ? (
                      <ShieldAlert className="w-3 h-3 text-[#ffa502]" />
                    ) : (
                      <Zap className="w-3 h-3" />
                    )}
                    {ssd ? "Retrim" : "Defragment"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   SECTION 3 — ERROR CHECKING
   ═══════════════════════════════════════════════════════ */
function ErrorCheckSection({
  selectedDrive,
  isAdmin,
  onAdminRequired,
}: {
  selectedDrive: string;
  isAdmin: boolean;
  onAdminRequired: () => void;
}) {
  const { showToast } = useToast();
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<ErrorCheckResult | null>(null);

  const driveLetter = selectedDrive.replace(/[:\\\/]/g, "");

  const handleCheck = async (fix: boolean) => {
    if (fix && !isAdmin) {
      onAdminRequired();
      return;
    }
    setChecking(true);
    setResult(null);
    try {
      const data = await invoke<ErrorCheckResult>("run_error_check", {
        drive: selectedDrive,
        fix,
      });
      setResult(data);
      showToast(
        fix ? "Error check with repair completed" : "Quick scan completed",
        "success"
      );
    } catch (err) {
      showToast(`Error check failed: ${err}`, "error");
    } finally {
      setChecking(false);
    }
  };

  const getStatusBadge = (status: string) => {
    const s = status.toLowerCase();
    if (s.includes("fixed") || s.includes("repaired")) {
      return {
        color: "bg-[#60CDFF]/10 text-[#60CDFF]",
        icon: <CheckCircle className="w-3.5 h-3.5" />,
        label: "Errors Fixed",
      };
    }
    if (s.includes("found") || s.includes("error")) {
      return {
        color: "bg-[#ffa502]/10 text-[#ffa502]",
        icon: <AlertTriangle className="w-3.5 h-3.5" />,
        label: "Errors Found",
      };
    }
    return {
      color: "bg-[#2ed573]/10 text-[#2ed573]",
      icon: <CheckCircle className="w-3.5 h-3.5" />,
      label: "No Errors Found",
    };
  };

  return (
    <div className="glass-panel p-4 flex flex-col gap-3">
      <SectionHeader
        icon={Shield}
        title="Error Checking"
        subtitle="Scan the drive for file system errors"
      />

      <div className="flex items-center gap-4">
        {/* Drive display */}
        <div className="flex items-center justify-center w-16 h-16 rounded-xl bg-accent/10">
          <span className="text-[22px] font-bold text-accent">{driveLetter}:</span>
        </div>

        {/* Buttons */}
        <div className="flex flex-col gap-2">
          <button
            onClick={() => handleCheck(false)}
            disabled={checking}
            className="flex items-center gap-2 h-8 px-3 rounded-lg text-[12px] font-medium
                       border border-border bg-surface text-text-tertiary
                       hover:bg-surface-hover transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {checking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <HardDrive className="w-3.5 h-3.5" />
            )}
            Quick Scan
          </button>
          <button
            onClick={() => handleCheck(true)}
            disabled={checking}
            className="flex items-center gap-2 h-8 px-3 rounded-lg text-[12px] font-medium
                       border border-border bg-surface text-text-tertiary
                       hover:bg-surface-hover transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {checking ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : !isAdmin ? (
              <ShieldAlert className="w-3.5 h-3.5 text-[#ffa502]" />
            ) : (
              <Shield className="w-3.5 h-3.5" />
            )}
            Scan & Fix
            {!isAdmin && (
              <span className="text-[9px] text-[#ffa502] font-normal ml-1">Admin</span>
            )}
          </button>
        </div>

        {/* Result */}
        {checking && (
          <div className="flex items-center gap-2 ml-4">
            <Loader2 className="w-4 h-4 text-accent animate-spin" />
            <span className="text-[12px] text-text-secondary">Scanning drive…</span>
          </div>
        )}

        {result && !checking && (() => {
          const badge = getStatusBadge(result.status);
          return (
            <div className="flex items-center gap-3 ml-4 animate-fade-in">
              <div
                className={`flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px]
                            font-semibold ${badge.color}`}
              >
                {badge.icon}
                {badge.label}
              </div>
              <span className="text-[11px] text-text-tertiary max-w-[300px] truncate">
                {result.details}
              </span>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   SECTION 4 — MOUNT IMAGE
   ═══════════════════════════════════════════════════════ */
function MountImageSection({
  isAdmin,
  onAdminRequired,
}: {
  isAdmin: boolean;
  onAdminRequired: () => void;
}) {
  const { showToast } = useToast();
  const [mountPath, setMountPath] = useState("");
  const [ejectPath, setEjectPath] = useState("");
  const [mounting, setMounting] = useState(false);
  const [ejecting, setEjecting] = useState(false);

  const handleMount = async () => {
    if (!isAdmin) {
      onAdminRequired();
      return;
    }
    const trimmed = mountPath.trim();
    if (!trimmed) {
      showToast("Please enter a file path", "error");
      return;
    }
    const ext = trimmed.toLowerCase();
    if (!ext.endsWith(".iso") && !ext.endsWith(".vhd") && !ext.endsWith(".vhdx")) {
      showToast("Supported formats: .iso, .vhd, .vhdx", "error");
      return;
    }
    setMounting(true);
    try {
      await invoke("mount_disk_image", { path: trimmed });
      showToast(`Mounted ${trimmed.split("\\").pop() || trimmed}`, "success");
      setMountPath("");
    } catch (err) {
      showToast(`Mount failed: ${err}`, "error");
    } finally {
      setMounting(false);
    }
  };

  const handleEject = async () => {
    if (!isAdmin) {
      onAdminRequired();
      return;
    }
    const trimmed = ejectPath.trim();
    if (!trimmed) {
      showToast("Please enter the path of the mounted image", "error");
      return;
    }
    setEjecting(true);
    try {
      await invoke("dismount_disk_image", { path: trimmed });
      showToast(`Ejected ${trimmed.split("\\").pop() || trimmed}`, "success");
      setEjectPath("");
    } catch (err) {
      showToast(`Eject failed: ${err}`, "error");
    } finally {
      setEjecting(false);
    }
  };

  return (
    <div className="glass-panel p-4 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <SectionHeader
          icon={Disc}
          title="Mount Image"
          subtitle="Mount or eject ISO, VHD, and VHDX disk images"
        />
        {!isAdmin && (
          <div className="ml-auto">
            <AdminBadge />
          </div>
        )}
      </div>

      {/* Mount row */}
      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider">
          Mount Image
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 flex-1 h-8 px-3 rounded-lg bg-surface border border-border
                          focus-within:border-accent/40 transition-colors">
            <Upload className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
            <input
              type="text"
              value={mountPath}
              onChange={(e) => setMountPath(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleMount()}
              placeholder="C:\path\to\image.iso"
              className="flex-1 bg-transparent text-[12px] text-text-primary/85 placeholder:text-text-tertiary/50
                         outline-none font-mono"
            />
          </div>
          <button
            onClick={handleMount}
            disabled={mounting || !mountPath.trim()}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                       border border-border bg-surface text-text-tertiary
                       hover:bg-surface-hover transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {mounting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : !isAdmin ? (
              <ShieldAlert className="w-3.5 h-3.5 text-[#ffa502]" />
            ) : (
              <Disc className="w-3.5 h-3.5" />
            )}
            Mount
          </button>
        </div>
      </div>

      {/* Eject row */}
      <div className="flex flex-col gap-2">
        <div className="text-[11px] font-semibold text-text-tertiary uppercase tracking-wider">
          Eject Image
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 flex-1 h-8 px-3 rounded-lg bg-surface border border-border
                          focus-within:border-accent/40 transition-colors">
            <Disc className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
            <input
              type="text"
              value={ejectPath}
              onChange={(e) => setEjectPath(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleEject()}
              placeholder="C:\path\to\mounted-image.iso"
              className="flex-1 bg-transparent text-[12px] text-text-primary/85 placeholder:text-text-tertiary/50
                         outline-none font-mono"
            />
          </div>
          <button
            onClick={handleEject}
            disabled={ejecting || !ejectPath.trim()}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                       border border-[#ff4757]/20 bg-[#ff4757]/5 text-[#ff4757]
                       hover:bg-[#ff4757]/10 transition-all disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {ejecting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : !isAdmin ? (
              <ShieldAlert className="w-3.5 h-3.5 text-[#ffa502]" />
            ) : (
              <XCircle className="w-3.5 h-3.5" />
            )}
            Eject
          </button>
        </div>
      </div>

      {/* Supported formats hint */}
      <div className="text-[10px] text-text-tertiary/60 px-1">
        Supported formats: .iso, .vhd, .vhdx
      </div>
    </div>
  );
}
