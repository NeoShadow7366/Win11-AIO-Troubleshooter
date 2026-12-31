import {
  invokeTyped,
  TIMEOUT_HEAVY_MS,
  TIMEOUT_EXTENDED_MS,
  TIMEOUT_UNBOUNDED_MS,
  type RequestOptions,
} from "./client";
import type {
  DiskSpaceEntry,
  LargeFileEntry,
  FileTypeCategoryBreakdown,
  DiskHealthInfo,
  PhysicalDiskLayout,
  CleanupTarget,
  OptimizeStatus,
  ErrorCheckResult,
  BitLockerStatus,
  StorageSenseConfig,
  DiskQuotaEntry,
  ShadowCopy,
  StorageBreakdownCategory,
} from "../types";

export const disksApi = {
  // Analyzer
  scanDirectorySizes: (path: string, depth: number, opts?: RequestOptions) =>
    invokeTyped<DiskSpaceEntry[]>(
      "scan_directory_sizes",
      { path, depth },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  getDiskOverview: (drive: string, opts?: RequestOptions) =>
    invokeTyped<DiskSpaceEntry[]>(
      "get_disk_overview",
      { drive },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  getLargestFiles: (drive: string, count?: number, opts?: RequestOptions) =>
    invokeTyped<LargeFileEntry[]>(
      "get_largest_files",
      { drive, count },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  getFileTypeBreakdown: (drive: string, opts?: RequestOptions) =>
    invokeTyped<FileTypeCategoryBreakdown[]>(
      "get_file_type_breakdown",
      { drive },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  getDiskHealth: (driveLetter: string, opts?: RequestOptions) =>
    invokeTyped<DiskHealthInfo>("get_disk_health", { driveLetter }, opts),

  getFullStorageBreakdown: (drive: string, opts?: RequestOptions) =>
    invokeTyped<StorageBreakdownCategory[]>(
      "get_full_storage_breakdown",
      { drive },
      { timeoutMs: TIMEOUT_HEAVY_MS, ...opts }
    ),

  // Management & Maintenance
  getPhysicalDisks: (opts?: RequestOptions) =>
    invokeTyped<PhysicalDiskLayout[]>("get_physical_disks", undefined, opts),

  rescanDisks: (opts?: RequestOptions) =>
    invokeTyped<string>("rescan_disks", undefined, opts),

  getCleanupTargets: (drive: string, opts?: RequestOptions) =>
    invokeTyped<CleanupTarget[]>("get_cleanup_targets", { drive }, opts),

  runCleanup: (drive: string, targets: string[], opts?: RequestOptions) =>
    invokeTyped<string>(
      "run_cleanup",
      { drive, targets },
      { timeoutMs: TIMEOUT_EXTENDED_MS, ...opts }
    ),

  getOptimizeStatus: (drive: string, opts?: RequestOptions) =>
    invokeTyped<OptimizeStatus[]>("get_optimize_status", { drive }, opts),

  runOptimize: (drive: string, opts?: RequestOptions) =>
    invokeTyped<string>(
      "run_optimize",
      { drive },
      { timeoutMs: TIMEOUT_EXTENDED_MS, ...opts }
    ),

  runErrorCheck: (drive: string, fix: boolean, opts?: RequestOptions) =>
    invokeTyped<ErrorCheckResult>(
      "run_error_check",
      { drive, fix },
      { timeoutMs: TIMEOUT_EXTENDED_MS, ...opts }
    ),

  mountDiskImage: (path: string, opts?: RequestOptions) =>
    invokeTyped<string>("mount_disk_image", { path }, opts),

  dismountDiskImage: (path: string, opts?: RequestOptions) =>
    invokeTyped<string>("dismount_disk_image", { path }, opts),

  changeDriveLetter: (diskNumber: number, partitionNumber: number, newLetter: string, opts?: RequestOptions) =>
    invokeTyped<string>("change_drive_letter", { diskNumber, partitionNumber, newLetter }, opts),

  formatVolume: (driveLetter: string, fileSystem: string, label: string, quick: boolean, opts?: RequestOptions) =>
    invokeTyped<string>(
      "format_volume",
      { driveLetter, fileSystem, label, quick },
      { timeoutMs: TIMEOUT_UNBOUNDED_MS, ...opts }
    ),

  getBitLockerStatus: (drive: string, opts?: RequestOptions) =>
    invokeTyped<BitLockerStatus[]>("get_bitlocker_status", { drive }, opts),

  getStorageSenseConfig: (opts?: RequestOptions) =>
    invokeTyped<StorageSenseConfig>("get_storage_sense_config", undefined, opts),

  setStorageSenseEnabled: (enabled: boolean, opts?: RequestOptions) =>
    invokeTyped<string>("set_storage_sense_enabled", { enabled }, opts),

  getDiskQuotas: (drive: string, opts?: RequestOptions) =>
    invokeTyped<DiskQuotaEntry[]>("get_disk_quotas", { drive }, opts),

  getShadowCopies: (drive: string, opts?: RequestOptions) =>
    invokeTyped<ShadowCopy[]>("get_shadow_copies", { drive }, opts),
};
