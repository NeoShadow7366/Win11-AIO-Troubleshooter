/**
 * Format a byte count into a human-readable string.
 * Safely handles 0, negative values, and non-numeric inputs.
 * @example formatBytes(1536) => "1.5 KB"
 * @example formatBytes(1073741824) => "1.0 GB"
 */
export function formatBytes(bytes: number, decimals = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB", "TB", "PB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  return `${(bytes / Math.pow(k, i)).toFixed(decimals)} ${sizes[i]}`;
}
