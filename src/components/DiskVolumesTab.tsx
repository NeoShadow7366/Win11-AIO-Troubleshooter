import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Lock,
  Unlock,
  Shield,
  ShieldAlert,
  HardDrive,
  Settings,
  Users,
  Clock,
  AlertTriangle,
  CheckCircle,
  Database,
  RefreshCw,
  Trash2,
  Type,
} from "lucide-react";
import type {
  BitLockerStatus,
  StorageSenseConfig,
  DiskQuotaEntry,
  ShadowCopy,
  PhysicalDiskLayout,
  PartitionInfo,
} from "../types";
import { useToast } from "./ToastProvider";

/* ─── Props ─── */
interface DiskVolumesTabProps {
  selectedDrive: string;
  isAdmin: boolean;
  onAdminRequired: () => void;
}

/* ─── Helpers ─── */
function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exp = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    units.length - 1
  );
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

/* ─── Section IDs ─── */
type SectionId =
  | "bitlocker"
  | "driveletter"
  | "format"
  | "storagesense"
  | "quotas"
  | "shadows";

const SECTIONS: {
  id: SectionId;
  label: string;
  icon: React.ElementType;
  admin?: boolean;
}[] = [
  { id: "bitlocker", label: "BitLocker", icon: Lock },
  { id: "driveletter", label: "Drive Letter", icon: Type, admin: true },
  { id: "format", label: "Format", icon: HardDrive, admin: true },
  { id: "storagesense", label: "Storage Sense", icon: Settings },
  { id: "quotas", label: "Quotas", icon: Users },
  { id: "shadows", label: "Shadow Copies", icon: Clock },
];

/* ═══════════════════════════════════════════════════════
   MAIN COMPONENT
   ═══════════════════════════════════════════════════════ */
export default function DiskVolumesTab({
  selectedDrive,
  isAdmin,
  onAdminRequired,
}: DiskVolumesTabProps) {
  const [activeSection, setActiveSection] = useState<SectionId>("bitlocker");

  /* Track which sections have been visited so we lazy-load once */
  const [visited, setVisited] = useState<Set<SectionId>>(
    new Set(["bitlocker"])
  );

  const handleSectionChange = (id: SectionId) => {
    setActiveSection(id);
    setVisited((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  };

  /* Reset to bitlocker when drive changes */
  useEffect(() => {
    setActiveSection("bitlocker");
    setVisited(new Set(["bitlocker"]));
  }, [selectedDrive]);

  return (
    <div className="flex flex-col gap-4 flex-1 overflow-y-auto animate-fade-in">
      {/* ─── Pill Navigation ─── */}
      <div className="flex items-center gap-1 flex-wrap">
        {SECTIONS.map((sec) => {
          const Icon = sec.icon;
          const active = activeSection === sec.id;
          return (
            <button
              key={sec.id}
              onClick={() => handleSectionChange(sec.id)}
              className={`flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-medium
                transition-all duration-200
                ${
                  active
                    ? "bg-accent/10 text-accent"
                    : "text-text-tertiary hover:text-text-secondary hover:bg-surface"
                }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {sec.label}
              {sec.admin && !isAdmin && (
                <Shield className="w-3 h-3 ml-0.5 opacity-50" />
              )}
            </button>
          );
        })}
      </div>

      {/* ─── Section Content (lazy) ─── */}
      {activeSection === "bitlocker" && visited.has("bitlocker") && (
        <BitLockerSection selectedDrive={selectedDrive} />
      )}

      {activeSection === "driveletter" && visited.has("driveletter") && (
        <DriveLetterSection
          isAdmin={isAdmin}
          onAdminRequired={onAdminRequired}
        />
      )}

      {activeSection === "format" && visited.has("format") && (
        <FormatVolumeSection
          selectedDrive={selectedDrive}
          isAdmin={isAdmin}
          onAdminRequired={onAdminRequired}
        />
      )}

      {activeSection === "storagesense" && visited.has("storagesense") && (
        <StorageSenseSection />
      )}

      {activeSection === "quotas" && visited.has("quotas") && (
        <QuotasSection selectedDrive={selectedDrive} />
      )}

      {activeSection === "shadows" && visited.has("shadows") && (
        <ShadowCopiesSection selectedDrive={selectedDrive} />
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   1. BITLOCKER STATUS
   ═══════════════════════════════════════════════════════ */
function BitLockerSection({ selectedDrive }: { selectedDrive: string }) {
  const [data, setData] = useState<BitLockerStatus[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { showToast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke<BitLockerStatus[]>("get_bitlocker_status", {
        drive: selectedDrive,
      });
      setData(result);
    } catch (err) {
      const msg = String(err);
      if (
        msg.toLowerCase().includes("not available") ||
        msg.toLowerCase().includes("not recognized") ||
        msg.toLowerCase().includes("not supported") ||
        msg.toLowerCase().includes("home")
      ) {
        setError("home");
      } else {
        setError(msg);
        showToast(`BitLocker query failed: ${msg}`, "error");
      }
    } finally {
      setLoading(false);
    }
  }, [selectedDrive, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={4} />
      </div>
    );
  }

  if (error === "home") {
    return (
      <div className="glass-panel flex-1 flex flex-col items-center justify-center gap-3 animate-fade-in p-8">
        <ShieldAlert className="w-10 h-10 text-text-tertiary/50" />
        <span className="text-[13px] text-text-tertiary text-center max-w-sm">
          BitLocker is not available on this edition of Windows.
        </span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-panel flex-1 flex flex-col items-center justify-center gap-3 animate-fade-in p-8">
        <AlertTriangle className="w-8 h-8 text-yellow-400/70" />
        <span className="text-[13px] text-text-tertiary text-center max-w-md">
          {error}
        </span>
        <button
          onClick={load}
          className="h-8 px-3 rounded-lg text-[12px] font-medium border border-border bg-surface text-text-tertiary hover:bg-surface-hover transition-all flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      </div>
    );
  }

  if (!data || data.length === 0) {
    return (
      <div className="glass-panel flex-1 flex items-center justify-center text-[13px] text-text-tertiary animate-fade-in">
        No BitLocker volumes found.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 animate-fade-in">
      {data.map((vol) => {
        const isProtected =
          vol.protection_status.toLowerCase() === "on" ||
          vol.protection_status.toLowerCase() === "enabled";
        return (
          <div key={vol.drive_letter} className="glass-panel p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center">
                  <span className="text-[16px] font-bold text-accent tabular-nums">
                    {vol.drive_letter}
                  </span>
                </div>
                <div>
                  <div className="text-[13px] font-semibold text-text-primary/90">
                    Volume {vol.drive_letter}
                  </div>
                  <div className="text-[10.5px] text-text-tertiary">
                    {vol.volume_status}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {/* Protection badge */}
                <span
                  className={`flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-medium border
                    ${
                      isProtected
                        ? "bg-[#2ed573]/10 text-[#2ed573] border-[#2ed573]/20"
                        : "bg-surface text-text-tertiary border-border"
                    }`}
                >
                  {isProtected ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <Unlock className="w-3 h-3" />
                  )}
                  Protection {vol.protection_status}
                </span>
                {/* Lock status */}
                <span className="text-[10.5px] text-text-tertiary px-2 py-1 rounded bg-surface border border-border">
                  {vol.lock_status}
                </span>
              </div>
            </div>

            {/* Info row */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">
                  Encryption Method
                </div>
                <div className="text-[12px] text-text-secondary font-mono">
                  {vol.encryption_method || "None"}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">
                  Volume Status
                </div>
                <div className="text-[12px] text-text-secondary font-mono">
                  {vol.volume_status}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">
                  Encrypted
                </div>
                <div className="text-[12px] text-text-secondary font-mono tabular-nums">
                  {vol.encryption_percentage}%
                </div>
              </div>
            </div>

            {/* Encryption progress bar */}
            <div>
              <div className="h-2 bg-surface rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${vol.encryption_percentage}%`,
                    background:
                      vol.encryption_percentage === 100
                        ? "#2ed573"
                        : vol.encryption_percentage > 0
                        ? "#ffa502"
                        : "#636e72",
                  }}
                />
              </div>
            </div>

            {/* Key protectors */}
            {vol.key_protectors.length > 0 && (
              <div>
                <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-1.5">
                  Key Protectors
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {vol.key_protectors.map((kp, i) => (
                    <span
                      key={i}
                      className="h-6 px-2 rounded-md bg-accent/10 text-accent text-[10.5px] font-medium
                                 flex items-center gap-1 border border-accent/15"
                    >
                      <Shield className="w-3 h-3" />
                      {kp}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   2. CHANGE DRIVE LETTER
   ═══════════════════════════════════════════════════════ */
function DriveLetterSection({
  isAdmin,
  onAdminRequired,
}: {
  isAdmin: boolean;
  onAdminRequired: () => void;
}) {
  const [disks, setDisks] = useState<PhysicalDiskLayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLetters, setSelectedLetters] = useState<
    Record<string, string>
  >({});
  const [changingKey, setChangingKey] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const { showToast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<PhysicalDiskLayout[]>("get_physical_disks");
      setDisks(data);
    } catch (err) {
      showToast(`Failed to load disks: ${err}`, "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  /* Collect all taken drive letters */
  const takenLetters = new Set<string>();
  disks.forEach((d) =>
    d.partitions.forEach((p) => {
      if (p.drive_letter) takenLetters.add(p.drive_letter.toUpperCase());
    })
  );

  const availableLetters = Array.from({ length: 26 }, (_, i) =>
    String.fromCharCode(65 + i)
  ).filter((l) => !takenLetters.has(l));

  /* All partitions with drive letters across all disks */
  const allPartitions: (PartitionInfo & { _diskFriendly: string })[] = [];
  disks.forEach((d) =>
    d.partitions.forEach((p) => {
      if (p.drive_letter) {
        allPartitions.push({ ...p, _diskFriendly: d.friendly_name });
      }
    })
  );

  const handleChange = async (part: PartitionInfo, newLetter: string) => {
    if (!isAdmin) {
      onAdminRequired();
      return;
    }
    const key = `${part.disk_number}-${part.partition_number}`;
    setChangingKey(key);
    try {
      await invoke("change_drive_letter", {
        diskNumber: part.disk_number,
        partitionNumber: part.partition_number,
        newLetter,
      });
      showToast(
        `Drive letter changed to ${newLetter}: successfully`,
        "success"
      );
      setConfirmKey(null);
      load(); // refresh
    } catch (err) {
      showToast(`Failed to change drive letter: ${err}`, "error");
    } finally {
      setChangingKey(null);
    }
  };

  if (loading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={5} />
      </div>
    );
  }

  return (
    <div className="glass-panel flex flex-col flex-1 overflow-hidden animate-fade-in">
      {/* Header */}
      <div className="grid grid-cols-[60px_1fr_1fr_100px_120px] gap-2 px-4 py-2.5 text-[11px]
                      font-semibold text-text-tertiary uppercase tracking-wider border-b border-border">
        <span>Letter</span>
        <span>Disk</span>
        <span>Partition</span>
        <span>Size</span>
        <span className="text-right">Action</span>
      </div>

      {allPartitions.length === 0 ? (
        <div className="flex-1 flex items-center justify-center text-[13px] text-text-tertiary">
          No volumes with drive letters found.
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto">
          {allPartitions.map((part) => {
            const key = `${part.disk_number}-${part.partition_number}`;
            const isConfirming = confirmKey === key;
            const isChanging = changingKey === key;
            const chosenLetter =
              selectedLetters[key] ||
              (availableLetters.length > 0 ? availableLetters[0] : "");
            return (
              <div
                key={key}
                className="grid grid-cols-[60px_1fr_1fr_100px_120px] gap-2 px-4 py-2.5
                           text-[12px] border-b border-border hover:bg-surface-hover/50 transition-colors items-center"
              >
                <span className="text-[14px] font-bold text-accent tabular-nums">
                  {part.drive_letter}:
                </span>
                <span className="text-text-secondary text-[11.5px] truncate">
                  {part._diskFriendly}
                </span>
                <span className="text-text-tertiary text-[11px] truncate">
                  Partition {part.partition_number} · {part.type_name}
                </span>
                <span className="text-text-secondary font-mono text-[11px] tabular-nums">
                  {formatBytes(part.size_bytes)}
                </span>
                <div className="flex items-center gap-1.5 justify-end">
                  {isConfirming ? (
                    <>
                      <select
                        className="h-7 px-1.5 rounded bg-surface border border-border text-text-primary text-[11px]"
                        value={chosenLetter}
                        onChange={(e) =>
                          setSelectedLetters((prev) => ({
                            ...prev,
                            [key]: e.target.value,
                          }))
                        }
                      >
                        {availableLetters.map((l) => (
                          <option key={l} value={l}>
                            {l}:
                          </option>
                        ))}
                      </select>
                      <button
                        onClick={() => handleChange(part, chosenLetter)}
                        disabled={isChanging || !chosenLetter}
                        className="h-7 px-2 rounded-lg text-[10.5px] font-medium bg-accent/10 text-accent
                                   border border-accent/20 hover:bg-accent/20 transition-all disabled:opacity-40"
                      >
                        {isChanging ? "..." : "OK"}
                      </button>
                      <button
                        onClick={() => setConfirmKey(null)}
                        className="h-7 px-2 rounded-lg text-[10.5px] font-medium text-text-tertiary
                                   border border-border hover:bg-surface-hover transition-all"
                      >
                        ✕
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={() => {
                        if (!isAdmin) {
                          onAdminRequired();
                          return;
                        }
                        setConfirmKey(key);
                      }}
                      className="h-7 px-2.5 rounded-lg text-[10.5px] font-medium border border-border
                                 bg-surface text-text-tertiary hover:bg-surface-hover transition-all
                                 flex items-center gap-1"
                    >
                      {!isAdmin && <Shield className="w-3 h-3" />}
                      Change
                    </button>
                  )}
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
   3. FORMAT VOLUME
   ═══════════════════════════════════════════════════════ */
function FormatVolumeSection({
  selectedDrive: _selectedDrive,
  isAdmin,
  onAdminRequired,
}: {
  selectedDrive: string;
  isAdmin: boolean;
  onAdminRequired: () => void;
}) {
  const [disks, setDisks] = useState<PhysicalDiskLayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [formatTarget, setFormatTarget] = useState<PartitionInfo | null>(null);
  const [fileSystem, setFileSystem] = useState("NTFS");
  const [label, setLabel] = useState("");
  const [quick, setQuick] = useState(true);
  const [confirmText, setConfirmText] = useState("");
  const [formatting, setFormatting] = useState(false);
  const { showToast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<PhysicalDiskLayout[]>("get_physical_disks");
      setDisks(data);
    } catch (err) {
      showToast(`Failed to load disks: ${err}`, "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  /* Flatten non-system partitions */
  const formattable: (PartitionInfo & { _diskFriendly: string })[] = [];
  disks.forEach((d) =>
    d.partitions.forEach((p) => {
      if (
        p.drive_letter &&
        p.drive_letter.toUpperCase() !== "C" &&
        !p.is_system &&
        !p.is_boot
      ) {
        formattable.push({ ...p, _diskFriendly: d.friendly_name });
      }
    })
  );

  const doFormat = async () => {
    if (!formatTarget || !formatTarget.drive_letter) return;
    if (!isAdmin) {
      onAdminRequired();
      return;
    }
    if (
      confirmText.toUpperCase() !== formatTarget.drive_letter.toUpperCase()
    ) {
      showToast("Drive letter confirmation does not match", "warning");
      return;
    }
    setFormatting(true);
    try {
      await invoke("format_volume", {
        driveLetter: formatTarget.drive_letter,
        fileSystem,
        label,
        quick,
      });
      showToast(
        `Volume ${formatTarget.drive_letter}: formatted successfully`,
        "success"
      );
      setFormatTarget(null);
      setConfirmText("");
      setLabel("");
      load();
    } catch (err) {
      showToast(`Format failed: ${err}`, "error");
    } finally {
      setFormatting(false);
    }
  };

  const FS_OPTIONS = ["NTFS", "exFAT", "FAT32", "ReFS"];

  if (loading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={4} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 animate-fade-in">
      {/* Warning banner */}
      <div className="glass-panel p-3 flex items-center gap-3 border-[#ff4757]/20 bg-[#ff4757]/5">
        <AlertTriangle className="w-5 h-5 text-[#ff4757] shrink-0" />
        <span className="text-[12px] text-[#ff4757]/90 leading-relaxed">
          <strong>Warning:</strong> Formatting a volume will permanently erase
          all data on it. This action cannot be undone. The system drive (C:) is
          never shown here.
        </span>
      </div>

      {/* Volume list */}
      <div className="glass-panel flex flex-col overflow-hidden">
        <div className="grid grid-cols-[60px_1fr_100px_100px_100px] gap-2 px-4 py-2.5 text-[11px]
                        font-semibold text-text-tertiary uppercase tracking-wider border-b border-border">
          <span>Letter</span>
          <span>Disk</span>
          <span>Type</span>
          <span>Size</span>
          <span className="text-right">Action</span>
        </div>

        {formattable.length === 0 ? (
          <div className="flex items-center justify-center py-10 text-[13px] text-text-tertiary">
            No formattable volumes found (system & boot partitions are excluded).
          </div>
        ) : (
          <div className="overflow-y-auto">
            {formattable.map((p) => {
              const isSelected =
                formatTarget?.disk_number === p.disk_number &&
                formatTarget?.partition_number === p.partition_number;
              return (
                <div
                  key={`${p.disk_number}-${p.partition_number}`}
                  className={`grid grid-cols-[60px_1fr_100px_100px_100px] gap-2 px-4 py-2.5
                    text-[12px] border-b border-border transition-colors items-center
                    ${isSelected ? "bg-[#ff4757]/5" : "hover:bg-surface-hover/50"}`}
                >
                  <span className="text-[14px] font-bold text-accent tabular-nums">
                    {p.drive_letter}:
                  </span>
                  <span className="text-text-secondary text-[11.5px] truncate">
                    {p._diskFriendly}
                  </span>
                  <span className="text-text-tertiary text-[11px]">
                    {p.type_name}
                  </span>
                  <span className="text-text-secondary font-mono text-[11px] tabular-nums">
                    {formatBytes(p.size_bytes)}
                  </span>
                  <div className="flex justify-end">
                    <button
                      onClick={() => {
                        if (!isAdmin) {
                          onAdminRequired();
                          return;
                        }
                        setFormatTarget(isSelected ? null : p);
                        setConfirmText("");
                        setLabel("");
                        setFileSystem("NTFS");
                        setQuick(true);
                      }}
                      className={`h-7 px-2.5 rounded-lg text-[10.5px] font-medium border transition-all
                        flex items-center gap-1
                        ${
                          isSelected
                            ? "bg-[#ff4757]/10 text-[#ff4757] border-[#ff4757]/20"
                            : "bg-surface text-text-tertiary border-border hover:bg-surface-hover"
                        }`}
                    >
                      {!isAdmin && <Shield className="w-3 h-3" />}
                      <Trash2 className="w-3 h-3" />
                      {isSelected ? "Cancel" : "Format"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Format configuration inline panel */}
      {formatTarget && formatTarget.drive_letter && (
        <div className="glass-panel p-4 flex flex-col gap-4 border-[#ff4757]/15 animate-fade-in">
          <div className="text-[13px] font-semibold text-text-primary/90 flex items-center gap-2">
            <Database className="w-4 h-4 text-[#ff4757]" />
            Format {formatTarget.drive_letter}:
          </div>

          {/* File system selector */}
          <div>
            <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-2">
              File System
            </div>
            <div className="flex items-center gap-2">
              {FS_OPTIONS.map((fs) => (
                <button
                  key={fs}
                  onClick={() => setFileSystem(fs)}
                  className={`h-8 px-3 rounded-lg text-[11.5px] font-medium border transition-all
                    ${
                      fileSystem === fs
                        ? "bg-accent/10 text-accent border-accent/20"
                        : "bg-surface text-text-tertiary border-border hover:bg-surface-hover"
                    }`}
                >
                  {fs}
                </button>
              ))}
            </div>
          </div>

          {/* Volume label */}
          <div>
            <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-2">
              Volume Label
            </div>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="New Volume"
              className="h-8 px-3 rounded-lg bg-surface border border-border text-text-primary
                         text-[12px] w-full max-w-xs focus:outline-none focus:border-accent/40 transition-colors"
            />
          </div>

          {/* Quick format */}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={quick}
              onChange={(e) => setQuick(e.target.checked)}
              className="accent-[#60CDFF]"
            />
            <span className="text-[12px] text-text-secondary">
              Quick format
            </span>
          </label>

          {/* Confirmation */}
          <div className="border-t border-border pt-4">
            <div className="text-[11px] text-[#ff4757] font-medium mb-2 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5" />
              Type the drive letter "{formatTarget.drive_letter}" to confirm
            </div>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={formatTarget.drive_letter}
                className="h-8 px-3 rounded-lg bg-surface border border-border text-text-primary
                           text-[12px] w-20 font-mono text-center focus:outline-none focus:border-[#ff4757]/40 transition-colors"
              />
              <button
                onClick={doFormat}
                disabled={
                  formatting ||
                  confirmText.toUpperCase() !==
                    formatTarget.drive_letter.toUpperCase()
                }
                className="h-8 px-4 rounded-lg text-[12px] font-medium
                           bg-[#ff4757] text-white border border-[#ff4757]/60
                           hover:bg-[#ff4757]/90 transition-all disabled:opacity-30
                           disabled:cursor-not-allowed flex items-center gap-1.5"
              >
                {formatting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {formatting ? "Formatting..." : "Format Volume"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   4. STORAGE SENSE
   ═══════════════════════════════════════════════════════ */
function StorageSenseSection() {
  const [config, setConfig] = useState<StorageSenseConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const { showToast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<StorageSenseConfig>("get_storage_sense_config");
      setConfig(data);
    } catch (err) {
      showToast(`Failed to load Storage Sense config: ${err}`, "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleEnabled = async () => {
    if (!config) return;
    setToggling(true);
    try {
      await invoke("set_storage_sense_enabled", { enabled: !config.enabled });
      setConfig({ ...config, enabled: !config.enabled });
      showToast(
        `Storage Sense ${!config.enabled ? "enabled" : "disabled"}`,
        "success"
      );
    } catch (err) {
      showToast(`Failed to toggle Storage Sense: ${err}`, "error");
    } finally {
      setToggling(false);
    }
  };

  if (loading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={4} />
      </div>
    );
  }

  if (!config) {
    return (
      <div className="glass-panel flex-1 flex items-center justify-center text-[13px] text-text-tertiary animate-fade-in">
        Storage Sense configuration unavailable.
      </div>
    );
  }

  const formatDays = (d: number) =>
    d === 0 ? "Never" : d === 1 ? "1 day" : `${d} days`;

  return (
    <div className="flex flex-col gap-3 animate-fade-in">
      {/* Toggle card */}
      <div className="glass-panel p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center ${
              config.enabled ? "bg-[#2ed573]/10" : "bg-surface"
            }`}
          >
            <Settings
              className={`w-5 h-5 ${
                config.enabled ? "text-[#2ed573]" : "text-text-tertiary"
              }`}
            />
          </div>
          <div>
            <div className="text-[13px] font-semibold text-text-primary/90">
              Storage Sense
            </div>
            <div className="text-[10.5px] text-text-tertiary">
              Automatically free up disk space
            </div>
          </div>
        </div>
        <button
          onClick={toggleEnabled}
          disabled={toggling}
          className={`relative w-11 h-6 rounded-full transition-all duration-200 border
            ${
              config.enabled
                ? "bg-[#2ed573] border-[#2ed573]/40"
                : "bg-surface border-border"
            }`}
        >
          <div
            className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all duration-200
              ${config.enabled ? "left-[22px]" : "left-0.5"}`}
          />
        </button>
      </div>

      {/* Config details */}
      <div className="grid grid-cols-2 gap-3">
        <div className="glass-panel p-4 flex flex-col gap-1">
          <div className="text-[10px] text-text-tertiary uppercase tracking-wider">
            Run Frequency
          </div>
          <div className="text-[14px] font-semibold text-text-primary/85 tabular-nums">
            {formatDays(config.run_frequency_days)}
          </div>
        </div>
        <div className="glass-panel p-4 flex flex-col gap-1">
          <div className="text-[10px] text-text-tertiary uppercase tracking-wider">
            Delete Temp Files
          </div>
          <div className="flex items-center gap-1.5">
            {config.delete_temp_files ? (
              <CheckCircle className="w-4 h-4 text-[#2ed573]" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-text-tertiary" />
            )}
            <span className="text-[14px] font-semibold text-text-primary/85">
              {config.delete_temp_files ? "Yes" : "No"}
            </span>
          </div>
        </div>
        <div className="glass-panel p-4 flex flex-col gap-1">
          <div className="text-[10px] text-text-tertiary uppercase tracking-wider">
            Recycle Bin Cleanup
          </div>
          <div className="text-[14px] font-semibold text-text-primary/85 tabular-nums">
            {config.delete_recycle_bin_days === 0
              ? "Never"
              : `After ${formatDays(config.delete_recycle_bin_days)}`}
          </div>
        </div>
        <div className="glass-panel p-4 flex flex-col gap-1">
          <div className="text-[10px] text-text-tertiary uppercase tracking-wider">
            Downloads Cleanup
          </div>
          <div className="text-[14px] font-semibold text-text-primary/85 tabular-nums">
            {config.delete_downloads_days === 0
              ? "Never"
              : `After ${formatDays(config.delete_downloads_days)}`}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   5. DISK QUOTAS
   ═══════════════════════════════════════════════════════ */
function QuotasSection({ selectedDrive }: { selectedDrive: string }) {
  const [quotas, setQuotas] = useState<DiskQuotaEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<DiskQuotaEntry[]>("get_disk_quotas", {
        drive: selectedDrive,
      });
      setQuotas(data);
    } catch (err) {
      showToast(`Failed to load quotas: ${err}`, "error");
    } finally {
      setLoading(false);
    }
  }, [selectedDrive, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={5} />
      </div>
    );
  }

  if (!quotas || quotas.length === 0) {
    return (
      <div className="glass-panel flex-1 flex flex-col items-center justify-center gap-3 animate-fade-in p-8">
        <Users className="w-8 h-8 text-text-tertiary/40" />
        <span className="text-[13px] text-text-tertiary">
          No quotas configured on this volume.
        </span>
      </div>
    );
  }

  return (
    <div className="glass-panel flex flex-col flex-1 overflow-hidden animate-fade-in">
      {/* Header */}
      <div className="grid grid-cols-[1fr_100px_100px_100px_90px] gap-2 px-4 py-2.5 text-[11px]
                      font-semibold text-text-tertiary uppercase tracking-wider border-b border-border">
        <span>User</span>
        <span className="text-right">Used</span>
        <span className="text-right">Limit</span>
        <span className="text-right">Warning</span>
        <span className="text-right">Status</span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {quotas.map((q, i) => {
          const usedPct =
            q.limit_bytes > 0
              ? Math.min((q.used_bytes / q.limit_bytes) * 100, 100)
              : 0;
          const isWarning = q.warning_bytes > 0 && q.used_bytes >= q.warning_bytes;
          const isOver = q.limit_bytes > 0 && q.used_bytes >= q.limit_bytes;
          return (
            <div
              key={i}
              className="grid grid-cols-[1fr_100px_100px_100px_90px] gap-2 px-4 py-2.5
                         text-[12px] border-b border-border hover:bg-surface-hover/50 transition-colors items-center"
            >
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                <span className="truncate text-text-primary/85 font-medium">
                  {q.user}
                </span>
              </div>
              <div className="text-right">
                <span className="font-mono text-[11px] text-text-secondary tabular-nums">
                  {formatBytes(q.used_bytes)}
                </span>
                {q.limit_bytes > 0 && (
                  <div className="mt-0.5 h-1 bg-surface rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${usedPct}%`,
                        background: isOver
                          ? "#ff4757"
                          : isWarning
                          ? "#ffa502"
                          : "#60CDFF",
                      }}
                    />
                  </div>
                )}
              </div>
              <span className="text-right font-mono text-[11px] text-text-secondary tabular-nums">
                {q.limit_bytes > 0 ? formatBytes(q.limit_bytes) : "No limit"}
              </span>
              <span className="text-right font-mono text-[11px] text-text-tertiary tabular-nums">
                {q.warning_bytes > 0
                  ? formatBytes(q.warning_bytes)
                  : "—"}
              </span>
              <span
                className={`text-right text-[10.5px] font-medium ${
                  q.status.toLowerCase() === "ok" ||
                  q.status.toLowerCase() === "normal"
                    ? "text-[#2ed573]"
                    : q.status.toLowerCase().includes("warning")
                    ? "text-[#ffa502]"
                    : q.status.toLowerCase().includes("exceeded") ||
                      q.status.toLowerCase().includes("limit")
                    ? "text-[#ff4757]"
                    : "text-text-tertiary"
                }`}
              >
                {q.status}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════
   6. SHADOW COPIES
   ═══════════════════════════════════════════════════════ */
function ShadowCopiesSection({ selectedDrive }: { selectedDrive: string }) {
  const [copies, setCopies] = useState<ShadowCopy[] | null>(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<ShadowCopy[]>("get_shadow_copies", {
        drive: selectedDrive,
      });
      setCopies(data);
    } catch (err) {
      showToast(`Failed to load shadow copies: ${err}`, "error");
    } finally {
      setLoading(false);
    }
  }, [selectedDrive, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="glass-panel flex-1 overflow-hidden animate-fade-in">
        <ShimmerRows rows={4} />
      </div>
    );
  }

  if (!copies || copies.length === 0) {
    return (
      <div className="glass-panel flex-1 flex flex-col items-center justify-center gap-3 animate-fade-in p-8">
        <Clock className="w-8 h-8 text-text-tertiary/40" />
        <span className="text-[13px] text-text-tertiary">
          No shadow copies found for this volume.
        </span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 animate-fade-in">
      {copies.map((sc) => (
        <div key={sc.id} className="glass-panel p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-accent/10 flex items-center justify-center">
                <Clock className="w-5 h-5 text-accent" />
              </div>
              <div>
                <div className="text-[13px] font-semibold text-text-primary/90">
                  {sc.creation_time}
                </div>
                <div className="text-[10.5px] text-text-tertiary font-mono">
                  {sc.id}
                </div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">
                Volume
              </div>
              <div className="text-[12px] text-text-secondary font-mono">
                {sc.volume}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">
                Size
              </div>
              <div className="text-[12px] text-text-secondary font-mono tabular-nums">
                {formatBytes(sc.size_bytes)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-text-tertiary uppercase tracking-wider mb-0.5">
                Provider
              </div>
              <div className="text-[12px] text-text-secondary font-mono">
                {sc.provider}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
