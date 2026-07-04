import { useState, useEffect, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  HardDrive,
  Database,
  RefreshCw,
  ChevronDown,
  ChevronUp,
  Shield,
  Info,
} from "lucide-react";
import type { PhysicalDiskLayout, PartitionInfo } from "../types";
import { useToast } from "./ToastProvider";

/* ─── Format Helpers ─── */
function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const exp = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, exp);
  return `${value.toFixed(exp > 1 ? 1 : 0)} ${units[exp]}`;
}

function formatOffset(bytes: number): string {
  return `0x${bytes.toString(16).toUpperCase()}`;
}

/* ─── Partition Color Logic ─── */
function getPartitionColor(partition: PartitionInfo): string {
  const tn = partition.type_name.toLowerCase();
  const gpt = partition.gpt_type.toLowerCase();

  if (tn.includes("recovery")) return "#ffa502";
  if (tn.includes("system") || partition.is_system) return "#2ed573";
  if (tn.includes("reserved") || gpt.includes("efi") || gpt.includes("de94")) return "#a29bfe";
  if (tn.includes("unknown") || partition.is_hidden) return "#636e72";
  if (tn.includes("basic") || partition.drive_letter) return "#60CDFF";
  return "#60CDFF";
}

function getPartitionLabel(partition: PartitionInfo): string {
  const tn = partition.type_name.toLowerCase();
  const gpt = partition.gpt_type.toLowerCase();
  if (tn.includes("recovery")) return "Recovery";
  if (tn.includes("system") || partition.is_system) return "System";
  if (tn.includes("reserved") || gpt.includes("efi") || gpt.includes("de94")) return "EFI / Reserved";
  if (tn.includes("unknown")) return "Unknown";
  if (partition.drive_letter) return partition.drive_letter + ":";
  return partition.type_name || "Partition";
}

/* ─── Media Type Badge ─── */
function mediaTypeColor(mediaType: string): string {
  const mt = mediaType.toLowerCase();
  if (mt.includes("ssd") || mt.includes("solid")) return "#2ed573";
  if (mt.includes("hdd") || mt.includes("hard") || mt.includes("fixed")) return "#60CDFF";
  if (mt.includes("usb") || mt.includes("removable")) return "#ffa502";
  return "#636e72";
}

function mediaTypeLabel(mediaType: string): string {
  const mt = mediaType.toLowerCase();
  if (mt.includes("ssd") || mt.includes("solid")) return "SSD";
  if (mt.includes("hdd") || mt.includes("hard") || mt.includes("fixed")) return "HDD";
  if (mt.includes("usb") || mt.includes("removable")) return "USB";
  return mediaType || "Unknown";
}

/* ─── Health Badge ─── */
function healthColor(status: string): string {
  const s = status.toLowerCase();
  if (s.includes("healthy") || s === "0") return "#2ed573";
  if (s.includes("warning")) return "#ffa502";
  if (s.includes("unhealthy") || s.includes("fail")) return "#ff4757";
  return "#636e72";
}

/* ─── Shimmer Rows ─── */
function ShimmerRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-3 p-4">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-24 rounded-lg"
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

/* ─── Hatched SVG Pattern for Unallocated Space ─── */
const HATCHED_PATTERN_ID = "unallocated-hatch";

function HatchPatternDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }}>
      <defs>
        <pattern
          id={HATCHED_PATTERN_ID}
          patternUnits="userSpaceOnUse"
          width="6"
          height="6"
          patternTransform="rotate(45)"
        >
          <rect width="6" height="6" fill="#2a2a2e" />
          <line x1="0" y1="0" x2="0" y2="6" stroke="#3a3a3e" strokeWidth="2" />
        </pattern>
      </defs>
    </svg>
  );
}

/* ─── Props ─── */
interface DiskPartitionsTabProps {
  isAdmin: boolean;
  onAdminRequired: () => void;
}

/* ─── Main Component ─── */
export default function DiskPartitionsTab({ isAdmin, onAdminRequired }: DiskPartitionsTabProps) {
  const [disks, setDisks] = useState<PhysicalDiskLayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [rescanning, setRescanning] = useState(false);
  const [selectedPartition, setSelectedPartition] = useState<string | null>(null); // "diskNum-partNum"
  const [expandedDisks, setExpandedDisks] = useState<Set<number>>(new Set());
  const { showToast } = useToast();

  const fetchDisks = useCallback(async () => {
    setLoading(true);
    try {
      const data = await invoke<PhysicalDiskLayout[]>("get_physical_disks");
      setDisks(data);
      // Expand all disks by default
      setExpandedDisks(new Set(data.map((d) => d.disk_number)));
    } catch (err) {
      showToast(`Failed to load physical disks: ${err}`, "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    fetchDisks();
  }, [fetchDisks]);

  const handleRescan = async () => {
    if (!isAdmin) {
      onAdminRequired();
      return;
    }
    setRescanning(true);
    try {
      await invoke("rescan_disks");
      showToast("Disk rescan complete", "success");
      await fetchDisks();
    } catch (err) {
      showToast(`Rescan failed: ${err}`, "error");
    } finally {
      setRescanning(false);
    }
  };

  const toggleDisk = (diskNumber: number) => {
    setExpandedDisks((prev) => {
      const next = new Set(prev);
      if (next.has(diskNumber)) {
        next.delete(diskNumber);
      } else {
        next.add(diskNumber);
      }
      return next;
    });
  };

  const togglePartition = (key: string) => {
    setSelectedPartition((prev) => (prev === key ? null : key));
  };

  if (loading) {
    return (
      <div className="flex flex-col gap-4 flex-1 overflow-y-auto animate-fade-in">
        <ShimmerRows rows={3} />
      </div>
    );
  }

  if (disks.length === 0) {
    return (
      <div className="flex flex-col gap-4 flex-1 items-center justify-center animate-fade-in">
        <HardDrive className="w-10 h-10 text-text-tertiary/50" />
        <span className="text-[13px] text-text-tertiary">No physical disks found</span>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 flex-1 overflow-y-auto animate-fade-in">
      <HatchPatternDefs />

      {/* Top bar with rescan */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-accent" />
          <span className="text-[13px] font-semibold text-text-primary/90">
            Physical Disks
          </span>
          <span className="text-[11px] text-text-tertiary">
            {disks.length} disk{disks.length !== 1 ? "s" : ""} detected
          </span>
        </div>
        <button
          onClick={handleRescan}
          disabled={rescanning}
          className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                     border border-border bg-surface text-text-tertiary
                     hover:bg-surface-hover transition-all disabled:opacity-50"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${rescanning ? "animate-spin" : ""}`}
          />
          Rescan
          {!isAdmin && <Shield className="w-3 h-3 text-text-tertiary/50 ml-0.5" />}
        </button>
      </div>

      {/* Disk list */}
      {disks.map((disk) => {
        const isExpanded = expandedDisks.has(disk.disk_number);
        const partitionedBytes = disk.partitions.reduce((s, p) => s + p.size_bytes, 0);
        const unallocatedBytes = Math.max(0, disk.size_bytes - partitionedBytes);
        const mtColor = mediaTypeColor(disk.media_type);
        const mtLabel = mediaTypeLabel(disk.media_type);
        const hColor = healthColor(disk.health_status);

        return (
          <div key={disk.disk_number} className="flex flex-col gap-2">
            {/* ── Disk Header Card ── */}
            <button
              onClick={() => toggleDisk(disk.disk_number)}
              className="glass-panel p-4 flex items-center gap-4 w-full text-left
                         hover:border-border transition-all group"
            >
              {/* Icon */}
              <div className="w-11 h-11 rounded-xl bg-accent/10 flex items-center justify-center shrink-0">
                <HardDrive className="w-5 h-5 text-accent" />
              </div>

              {/* Info */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <span className="text-[13px] font-semibold text-text-primary/90">
                    Disk {disk.disk_number}
                  </span>
                  <span className="text-[12px] text-text-secondary truncate">
                    {disk.friendly_name}
                  </span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Media type badge */}
                  <span
                    className="px-2 py-0.5 rounded text-[10px] font-medium"
                    style={{ backgroundColor: `${mtColor}20`, color: mtColor }}
                  >
                    {mtLabel}
                  </span>

                  {/* Partition style badge */}
                  <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-accent/10 text-accent">
                    {disk.partition_style}
                  </span>

                  {/* Health badge */}
                  <span
                    className="px-2 py-0.5 rounded text-[10px] font-medium"
                    style={{ backgroundColor: `${hColor}20`, color: hColor }}
                  >
                    {disk.health_status || "Unknown"}
                  </span>

                  <span className="text-[10.5px] text-text-tertiary">
                    {disk.bus_type}
                  </span>
                </div>
              </div>

              {/* Right side info */}
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="text-[14px] font-bold text-text-primary/85 tabular-nums">
                  {formatBytes(disk.size_bytes)}
                </span>
                <div className="flex items-center gap-3 text-[10px] text-text-tertiary">
                  {disk.serial_number && (
                    <span className="font-mono" title="Serial Number">
                      S/N: {disk.serial_number}
                    </span>
                  )}
                  {disk.firmware_version && (
                    <span className="font-mono" title="Firmware">
                      FW: {disk.firmware_version}
                    </span>
                  )}
                </div>
              </div>

              {/* Expand chevron */}
              <div className="shrink-0 text-text-tertiary group-hover:text-text-secondary transition-colors">
                {isExpanded ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </div>
            </button>

            {/* ── Partition Layout (expanded) ── */}
            {isExpanded && (
              <div className="flex flex-col gap-2 animate-fade-in">
                {/* Partition bar */}
                <div className="glass-panel p-3">
                  <div className="h-14 rounded-lg overflow-hidden flex">
                    {disk.partitions.map((part) => {
                      const pct =
                        disk.size_bytes > 0
                          ? (part.size_bytes / disk.size_bytes) * 100
                          : 0;
                      if (pct < 0.3) return null;
                      const color = getPartitionColor(part);
                      const key = `${disk.disk_number}-${part.partition_number}`;
                      const isSelected = selectedPartition === key;
                      const label = getPartitionLabel(part);

                      return (
                        <button
                          key={key}
                          onClick={() => togglePartition(key)}
                          className={`h-full relative transition-all duration-200 group/seg
                                     border-r border-black/20 last:border-r-0
                                     ${isSelected ? "ring-2 ring-white/30 ring-inset z-10" : "hover:brightness-110"}`}
                          style={{
                            width: `${pct}%`,
                            backgroundColor: color,
                            minWidth: pct > 1 ? undefined : "8px",
                          }}
                          title={`${label} — ${formatBytes(part.size_bytes)} (${pct.toFixed(1)}%)`}
                        >
                          {/* Segment content */}
                          {pct > 5 && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center px-1 overflow-hidden">
                              <span className="text-[11px] font-bold text-white/95 truncate leading-tight">
                                {part.drive_letter ? `${part.drive_letter}:` : label}
                              </span>
                              <span className="text-[9px] text-white/70 truncate leading-tight">
                                {formatBytes(part.size_bytes)}
                              </span>
                            </div>
                          )}

                          {/* Tooltip on hover */}
                          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2
                                          pointer-events-none opacity-0 group-hover/seg:opacity-100
                                          transition-opacity duration-150 z-50">
                            <div className="glass-panel p-2 rounded-lg shadow-xl border border-border
                                            text-[10px] text-text-secondary whitespace-nowrap">
                              <div className="font-semibold text-text-primary/90 text-[11px] mb-1">
                                {label}
                              </div>
                              <div>Size: <span className="font-mono text-text-primary/80">{formatBytes(part.size_bytes)}</span></div>
                              {part.type_name && <div>Type: {part.type_name}</div>}
                              {part.drive_letter && <div>Drive: {part.drive_letter}:</div>}
                              <div>Offset: <span className="font-mono">{formatOffset(part.offset_bytes)}</span></div>
                            </div>
                          </div>
                        </button>
                      );
                    })}

                    {/* Unallocated space */}
                    {unallocatedBytes > 0 && (
                      <div
                        className="h-full relative flex flex-col items-center justify-center"
                        style={{
                          width: `${(unallocatedBytes / disk.size_bytes) * 100}%`,
                          minWidth: "8px",
                        }}
                        title={`Unallocated — ${formatBytes(unallocatedBytes)}`}
                      >
                        <svg className="absolute inset-0 w-full h-full">
                          <rect
                            width="100%"
                            height="100%"
                            fill={`url(#${HATCHED_PATTERN_ID})`}
                          />
                        </svg>
                        {(unallocatedBytes / disk.size_bytes) * 100 > 5 && (
                          <div className="relative z-10 flex flex-col items-center">
                            <span className="text-[10px] font-medium text-text-tertiary">
                              Unallocated
                            </span>
                            <span className="text-[9px] text-text-tertiary/60">
                              {formatBytes(unallocatedBytes)}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Legend */}
                  <div className="flex items-center gap-3 mt-2.5 flex-wrap">
                    {disk.partitions.map((part) => {
                      const color = getPartitionColor(part);
                      const label = getPartitionLabel(part);
                      return (
                        <div
                          key={part.partition_number}
                          className="flex items-center gap-1.5 text-[10px] text-text-tertiary"
                        >
                          <div
                            className="w-2.5 h-2.5 rounded-sm shrink-0"
                            style={{ backgroundColor: color }}
                          />
                          <span>{label}</span>
                          <span className="font-mono text-text-tertiary/60 tabular-nums">
                            {formatBytes(part.size_bytes)}
                          </span>
                        </div>
                      );
                    })}
                    {unallocatedBytes > 0 && (
                      <div className="flex items-center gap-1.5 text-[10px] text-text-tertiary">
                        <div className="w-2.5 h-2.5 rounded-sm shrink-0 border border-border"
                             style={{ backgroundColor: "#2a2a2e" }} />
                        <span>Unallocated</span>
                        <span className="font-mono text-text-tertiary/60 tabular-nums">
                          {formatBytes(unallocatedBytes)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* ── Selected Partition Detail Card ── */}
                {selectedPartition?.startsWith(`${disk.disk_number}-`) && (
                  <PartitionDetailCard
                    partition={disk.partitions.find(
                      (p) =>
                        `${disk.disk_number}-${p.partition_number}` ===
                        selectedPartition
                    )!}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ─── Partition Detail Card ─── */
function PartitionDetailCard({ partition }: { partition: PartitionInfo }) {
  if (!partition) return null;

  const color = getPartitionColor(partition);

  const properties = [
    { label: "Partition #", value: String(partition.partition_number) },
    { label: "Drive Letter", value: partition.drive_letter ? `${partition.drive_letter}:` : "—" },
    { label: "Size", value: formatBytes(partition.size_bytes) },
    { label: "Offset", value: formatOffset(partition.offset_bytes) },
    { label: "Type", value: partition.type_name || "—" },
    { label: "GPT Type", value: partition.gpt_type || "—" },
  ];

  const flags = [
    { label: "Active", active: partition.is_active, color: "#60CDFF" },
    { label: "Boot", active: partition.is_boot, color: "#2ed573" },
    { label: "System", active: partition.is_system, color: "#2ed573" },
    { label: "Hidden", active: partition.is_hidden, color: "#636e72" },
  ];

  return (
    <div className="glass-panel p-4 animate-fade-in">
      {/* Header */}
      <div className="flex items-center gap-2 mb-3">
        <div
          className="w-3 h-3 rounded-sm"
          style={{ backgroundColor: color }}
        />
        <span className="text-[13px] font-semibold text-text-primary/90">
          Partition {partition.partition_number}
          {partition.drive_letter && ` (${partition.drive_letter}:)`}
        </span>
        <Info className="w-3.5 h-3.5 text-text-tertiary/50" />
      </div>

      {/* Properties grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mb-3">
        {properties.map((prop) => (
          <div key={prop.label} className="flex flex-col gap-0.5">
            <span className="text-[10px] text-text-tertiary uppercase tracking-wider font-medium">
              {prop.label}
            </span>
            <span className="text-[12px] text-text-primary/85 font-mono text-[11px] truncate" title={prop.value}>
              {prop.value}
            </span>
          </div>
        ))}
      </div>

      {/* Flags */}
      <div className="flex items-center gap-2 mb-3">
        <span className="text-[10px] text-text-tertiary uppercase tracking-wider font-medium mr-1">
          Flags
        </span>
        {flags.map((flag) => (
          <span
            key={flag.label}
            className="px-2 py-0.5 rounded text-[10px] font-medium"
            style={{
              backgroundColor: flag.active ? `${flag.color}20` : "rgba(255,255,255,0.03)",
              color: flag.active ? flag.color : "rgba(255,255,255,0.2)",
            }}
          >
            {flag.label}
          </span>
        ))}
      </div>

      {/* Access paths */}
      {partition.access_paths && partition.access_paths.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-text-tertiary uppercase tracking-wider font-medium">
            Access Paths
          </span>
          <div className="flex flex-wrap gap-1.5">
            {partition.access_paths.map((path, i) => (
              <span
                key={i}
                className="px-2 py-0.5 rounded text-[10.5px] font-mono bg-surface text-text-secondary
                           border border-border truncate max-w-[300px]"
                title={path}
              >
                {path}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
