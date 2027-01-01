import { useState } from "react";
import { api } from "../api";
import { FileDown, Loader2, Shield, ShieldCheck } from "lucide-react";
import { useToast } from "./ToastProvider";

const REDACT_STORAGE_KEY = "aio-export-redact-pii";

function isValidIpv4(candidate: string): boolean {
  const parts = candidate.split(".");
  if (parts.length !== 4) return false;
  return parts.every((p) => {
    const n = Number(p);
    return /^\d{1,3}$/.test(p) && n >= 0 && n <= 255;
  });
}

/**
 * Redacts personally identifiable machine/network details (Hostname, Windows User
 * profile paths, and non-loopback IPv4 addresses) from an HTML diagnostic report.
 */
export function redactHtmlReportPii(html: string): string {
  let out = html;

  // 1. Detect hostname from the Hostname card or <title> tag and redact all occurrences
  const hostMatch =
    out.match(/<div class="card-label">Hostname<\/div><div class="card-value">([^<]+)<\/div>/i) ||
    out.match(/<title>System Report\s*[—-]\s*([^<]+)<\/title>/i);
  const detectedHost = hostMatch?.[1]?.trim();
  if (
    detectedHost &&
    detectedHost.length >= 2 &&
    detectedHost.toLowerCase() !== "unknown" &&
    detectedHost.toLowerCase() !== "localhost"
  ) {
    const escaped = detectedHost.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(escaped, "gi"), "[REDACTED-HOST]");
  }

  // 2. Redact Windows user profile folder names (C:\Users\<Username> -> C:\Users\[REDACTED-USER])
  out = out.replace(
    /([A-Za-z]:\\Users\\)(?!Public\b|Default\b|All Users\b)([^\\/"'<&\s]+)/gi,
    "$1[REDACTED-USER]"
  );

  // 3. Redact IPv4 addresses (preserving loopback 127.0.0.1 and unspecified 0.0.0.0)
  out = out.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (match) => {
    if (!isValidIpv4(match)) return match;
    if (match === "127.0.0.1" || match === "0.0.0.0") return match;
    return "[REDACTED-IP]";
  });

  // 4. Add redaction badge in subtitle if present
  out = out.replace(
    /(<p class="subtitle">[^<]*)(<\/p>)/i,
    "$1 · Privacy Mode: PII Redacted$2"
  );

  return out;
}

export default function ExportButton() {
  const [generating, setGenerating] = useState(false);
  const [redactPii, setRedactPii] = useState<boolean>(() => {
    try {
      return localStorage.getItem(REDACT_STORAGE_KEY) === "true";
    } catch {
      return false;
    }
  });
  const { showToast } = useToast();

  const toggleRedact = () => {
    setRedactPii((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(REDACT_STORAGE_KEY, String(next));
      } catch {}
      return next;
    });
  };

  const handleExport = async () => {
    setGenerating(true);
    try {
      const rawHtml = await api.system.generateSystemReport();
      const html = redactPii ? redactHtmlReportPii(rawHtml) : rawHtml;

      // Create a Blob and trigger download
      const blob = new Blob([html], { type: "text/html" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const timestamp = new Date().toISOString().slice(0, 10);
      a.download = redactPii
        ? `System-Report-Redacted-${timestamp}.html`
        : `System-Report-${timestamp}.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      showToast(
        redactPii
          ? "PII-redacted system report exported successfully"
          : "System report exported successfully",
        "success"
      );
    } catch (err: unknown) {
      const msg =
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "Failed to generate report";
      showToast(msg, "error");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="inline-flex items-center">
      <button
        id="export-report-btn"
        type="button"
        onClick={handleExport}
        disabled={generating}
        className="flex items-center gap-1.5 h-7 px-2.5 rounded-l-lg text-[11.5px] font-medium whitespace-nowrap shrink-0
                   bg-accent/10 text-accent/90 hover:bg-accent/20 hover:text-accent
                   disabled:opacity-50 transition-all duration-200 border border-accent/20"
        title={
          redactPii
            ? "Export System Report as HTML (PII Redaction ON)"
            : "Export System Report as HTML"
        }
      >
        {generating ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
        ) : (
          <FileDown className="w-3.5 h-3.5" />
        )}
        <span>{generating ? "Generating..." : "Export Report"}</span>
      </button>
      <button
        type="button"
        aria-label="Redact PII in exported report"
        aria-pressed={redactPii}
        onClick={toggleRedact}
        disabled={generating}
        title={
          redactPii
            ? "PII Redaction ON: Hostname, user paths & IPs are masked"
            : "PII Redaction OFF: Click to mask Hostname, user paths & IPs"
        }
        className={`flex items-center justify-center h-7 px-2 rounded-r-lg border-y border-r transition-all duration-200 disabled:opacity-50 ${
          redactPii
            ? "bg-success/15 text-success border-success/30 hover:bg-success/25"
            : "bg-surface text-text-tertiary border-accent/20 hover:text-text-primary hover:bg-surface-hover"
        }`}
      >
        {redactPii ? (
          <ShieldCheck className="w-3.5 h-3.5" />
        ) : (
          <Shield className="w-3.5 h-3.5" />
        )}
      </button>
    </div>
  );
}
