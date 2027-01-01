import { useId, useRef, useState } from "react";
import { Check, Copy, FileCode2, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import type { EvidenceDossier } from "../types";

interface AiDiagnosticsDossierDrawerProps {
  open: boolean;
  dossier: EvidenceDossier | null;
  onClose: () => void;
}

export default function AiDiagnosticsDossierDrawer({
  open,
  dossier,
  onClose,
}: AiDiagnosticsDossierDrawerProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const [copied, setCopied] = useState(false);

  useDialogFocusTrap(dialogRef, open && dossier !== null, { onClose });

  if (!open || !dossier) return null;

  const { redaction_report: redactions, security_summary: sec } = dossier;

  const handleCopyXml = async () => {
    try {
      await navigator.clipboard.writeText(dossier.prompt_xml);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* ignore clipboard error in restricted test environments */
    }
  };

  const redactionItems = [
    { label: "User Paths", count: redactions.user_paths_redacted },
    { label: "Domain Users", count: redactions.domain_users_redacted },
    { label: "SIDs", count: redactions.sids_redacted },
    { label: "IP Addresses", count: redactions.ips_redacted },
    { label: "Hostnames", count: redactions.hostnames_redacted },
    { label: "Emails", count: redactions.emails_redacted },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-[680px] h-full bg-bg-base/95 border-l border-border shadow-2xl flex flex-col animate-slide-in-right"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-border shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center justify-center w-8 h-8 rounded-lg bg-accent/15 text-accent shrink-0">
              <FileCode2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 id={titleId} className="text-[14px] font-semibold text-text-primary truncate">
                Inspect Evidence Dossier
              </h2>
              <p className="text-[11.5px] text-text-tertiary truncate">
                Scan {dossier.scan_id} · Mode: {dossier.scan_mode}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Evidence Dossier drawer"
            className="flex items-center justify-center w-8 h-8 rounded-lg text-text-tertiary hover:text-text-primary hover:bg-surface-hover transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-4">
          {/* Token Budget & Admin Status */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="glass-panel p-3.5 flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
                Estimated Prompt Tokens
              </span>
              <div className="flex items-baseline gap-2">
                <span className="text-[20px] font-bold font-mono text-accent">
                  {dossier.estimated_tokens.toLocaleString()}
                </span>
                <span className="text-[11.5px] text-text-tertiary">
                  (2,000–3,800 token budget)
                </span>
              </div>
              <span className="text-[11px] text-text-secondary">
                {dossier.evidence_items.length} tagged evidence item
                {dossier.evidence_items.length === 1 ? "" : "s"} (E01–E
                {String(dossier.evidence_items.length).padStart(2, "0")})
              </span>
            </div>

            <div className="glass-panel p-3.5 flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-text-tertiary">
                Security Telemetry Privilege
              </span>
              <div className="flex items-center gap-2 mt-0.5">
                {sec.security_admin_collected ? (
                  <>
                    <ShieldCheck className="w-4 h-4 text-success shrink-0" />
                    <span className="text-[13px] font-semibold text-success">
                      Admin Counters Collected
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldAlert className="w-4 h-4 text-warning shrink-0" />
                    <span className="text-[13px] font-semibold text-warning">
                      {sec.skipped_reason || "Skipped (requires Admin)"}
                    </span>
                  </>
                )}
              </div>
              <span className="text-[11px] text-text-tertiary">
                Numeric Security counters only; raw Security log text is never collected.
              </span>
            </div>
          </div>

          {/* Redaction Counts */}
          <div className="glass-panel p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[12.5px] font-semibold text-text-primary">
                  PII Redaction Report
                </h3>
                <p className="text-[11px] text-text-tertiary">
                  Applied before local AI prompt construction and disk persistence
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full text-[11.5px] font-mono font-semibold bg-accent/15 text-accent border border-accent/25">
                Total Redactions: {redactions.total_redactions}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {redactionItems.map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between px-3 py-2 rounded-lg bg-surface border border-border"
                >
                  <span className="text-[11.5px] text-text-secondary">{item.label}</span>
                  <span className="text-[12px] font-mono font-semibold text-text-primary">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Scrubbed XML Preview */}
          <div className="glass-panel p-4 flex flex-col gap-2.5 flex-1 min-h-[260px]">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-[12.5px] font-semibold text-text-primary">
                  Scrubbed &lt;evidence_dossier&gt; XML Preview
                </h3>
                <p className="text-[11px] text-text-tertiary">
                  Exact untrusted-data payload passed to the local model
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyXml}
                className="flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-medium bg-surface border border-border text-text-secondary hover:text-text-primary hover:bg-surface-hover transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-success" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy XML</span>
                  </>
                )}
              </button>
            </div>

            <pre className="flex-1 overflow-auto p-3 rounded-lg bg-terminal-bg border border-border text-[11px] font-mono text-text-secondary whitespace-pre-wrap break-words max-h-[380px]">
              {dossier.prompt_xml}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
