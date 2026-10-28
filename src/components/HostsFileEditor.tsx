import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { api } from "../api";
import {
  Search,
  RefreshCw,
  Plus,
  Save,
  Download,
  Shield,
  Globe,
  X,
  CheckCircle2,
  XCircle,
  FileText,
  Loader2,
  ChevronDown,
  Check,
  Trash2,
  Link,
  RotateCcw,
} from "lucide-react";
import type { HostsEntry } from "../types";
import { useAdmin, usePageVisible } from "./Layout";
import { useToast } from "./ToastProvider";
import ConfirmDialog from "./ConfirmDialog";
import FluentSwitch from "./FluentSwitch";
import { useVirtualList } from "../hooks/useVirtualList";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";

/* ─── Blocklist Sources ─── */
const BLOCKLIST_SOURCES = [
  { name: "StevenBlack Unified", url: "https://raw.githubusercontent.com/StevenBlack/hosts/master/hosts" },
  { name: "OISD Basic", url: "https://basic.oisd.nl" },
  { name: "OISD Full", url: "https://full.oisd.nl" },
  { name: "Energized Basic", url: "https://energized.pro/basic/formats/hosts" },
];

/* ─── Skeleton ─── */
function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="w-9 h-5 shimmer rounded-full" />
      <div className="h-3.5 w-28 shimmer" />
      <div className="h-3 w-40 shimmer" />
      <div className="h-3 w-24 shimmer ml-auto" />
    </div>
  );
}

/* ─── IP Validation ─── */
function isValidIP(ip: string): boolean {
  // IPv4
  const ipv4 = /^(\d{1,3}\.){3}\d{1,3}$/;
  if (ipv4.test(ip)) {
    return ip.split(".").every((part) => {
      const n = parseInt(part, 10);
      return n >= 0 && n <= 255;
    });
  }
  // IPv6 (simplified check)
  const ipv6 = /^([0-9a-fA-F]{0,4}:){2,7}[0-9a-fA-F]{0,4}$/;
  if (ipv6.test(ip) || ip === "::1" || ip === "::") return true;
  return false;
}

/* ─── Component ─── */
export default function HostsFileEditor() {
  const [entries, setEntries] = useState<HostsEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [hasChanges, setHasChanges] = useState(false);
  const hasChangesRef = useRef(false);
  hasChangesRef.current = hasChanges;
  const isVisible = usePageVisible("hostsfile");
  const { isAdmin, promptAdmin } = useAdmin();
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Add entry form
  const [newIp, setNewIp] = useState("0.0.0.0");
  const [newHostname, setNewHostname] = useState("");
  const [newComment, setNewComment] = useState("");
  const [ipError, setIpError] = useState(false);

  // Blocklist import
  const [showBlocklistDropdown, setShowBlocklistDropdown] = useState(false);
  const [customUrl, setCustomUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importPreview, setImportPreview] = useState<HostsEntry[] | null>(null);
  const [importSourceName, setImportSourceName] = useState("");
  const [selectedImports, setSelectedImports] = useState<Set<number>>(new Set());
  const dropdownRef = useRef<HTMLDivElement>(null);
  const importTrapRef = useRef<HTMLDivElement>(null);
  const importCancelRef = useRef<HTMLButtonElement>(null);

  const closeImportModal = useCallback(() => {
    setImportPreview(null);
    setSelectedImports(new Set());
  }, []);

  useDialogFocusTrap(importTrapRef, Boolean(importPreview), {
    onClose: closeImportModal,
    initialFocusRef: importCancelRef,
  });

  // Delete & refresh confirmations
  const [deleteConfirm, setDeleteConfirm] = useState<number | null>(null);
  const [discardRefreshConfirm, setDiscardRefreshConfirm] = useState(false);
  const [restoreDefaultConfirm, setRestoreDefaultConfirm] = useState(false);
  const savedEntriesRef = useRef<HostsEntry[]>([]);

  const fetchEntries = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    try {
      const result = await api.config.getHostsEntries();
      setEntries(result.entries);
      savedEntriesRef.current = result.entries.map((e) => ({ ...e }));
      setHasChanges(false);
      hasLoadedRef.current = true;
    } catch (err) {
      showToastRef.current(`Failed to load hosts file: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    if (!hasLoadedRef.current || !hasChangesRef.current) {
      fetchEntries();
    }
  }, [isVisible, fetchEntries]);

  // Close dropdown on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setShowBlocklistDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, []);

  const updateEntries = (newEntries: HostsEntry[]) => {
    setEntries(newEntries);
    setHasChanges(true);
  };

  const handleToggle = (index: number) => {
    const updated = entries.map((e, i) =>
      i === index ? { ...e, enabled: !e.enabled } : e
    );
    updateEntries(updated);
  };

  const handleDelete = (index: number) => {
    const updated = entries.filter((_, i) => i !== index);
    updateEntries(updated);
    setDeleteConfirm(null);
  };

  const handleAdd = () => {
    if (!newHostname.trim()) {
      showToast("Hostname is required", "error");
      return;
    }
    if (!isValidIP(newIp)) {
      setIpError(true);
      showToast("Invalid IP address", "error");
      return;
    }
    // Check for duplicate hostname
    if (entries.some((e) => e.hostname.toLowerCase() === newHostname.trim().toLowerCase())) {
      showToast("Hostname already exists", "error");
      return;
    }
    const newEntry: HostsEntry = {
      ip: newIp.trim(),
      hostname: newHostname.trim(),
      comment: newComment.trim() || null,
      enabled: true,
      line_number: 0,
    };
    updateEntries([...entries, newEntry]);
    setNewHostname("");
    setNewComment("");
    setIpError(false);
    showToast("Entry added (save to apply)", "info");
  };

  const handleSave = async () => {
    if (!isAdmin) {
      promptAdmin();
      return;
    }
    setSaving(true);
    try {
      const result = await api.config.saveHostsFile(entries);
      savedEntriesRef.current = entries.map((e) => ({ ...e }));
      showToastRef.current(result || "Hosts file saved successfully", "success");
      setHasChanges(false);
    } catch (err) {
      showToastRef.current(`Failed to save: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDiscardChanges = () => {
    setEntries(savedEntriesRef.current.map((e) => ({ ...e })));
    setHasChanges(false);
    showToast("Unsaved changes discarded", "info");
  };

  const handleRestoreDefaults = () => {
    const defaultEntries: HostsEntry[] = [
      { ip: "127.0.0.1", hostname: "localhost", comment: "IPv4 loopback", enabled: true, line_number: 1 },
      { ip: "::1", hostname: "localhost", comment: "IPv6 loopback", enabled: true, line_number: 2 },
    ];
    updateEntries(defaultEntries);
    setRestoreDefaultConfirm(false);
    showToast("Reset to default Windows hosts entries — click Save to apply", "info");
  };

  const handleImport = async (url: string, sourceName: string) => {
    setShowBlocklistDropdown(false);
    setImporting(true);
    setImportSourceName(sourceName);
    try {
      const result = await api.config.importHostsBlocklist(url);
      if (result.length === 0) {
        showToastRef.current("No entries found in blocklist", "info");
        setImporting(false);
        return;
      }
      setImportPreview(result);
      // Cap auto-selection to avoid building a massive Set for large blocklists (100k+ entries)
      const MAX_AUTO_SELECT = 5_000;
      const autoSelectCount = Math.min(result.length, MAX_AUTO_SELECT);
      setSelectedImports(new Set(Array.from({ length: autoSelectCount }, (_, i) => i)));
      if (result.length > MAX_AUTO_SELECT) {
        showToastRef.current(
          `Large blocklist (${result.length.toLocaleString()} entries). First ${MAX_AUTO_SELECT.toLocaleString()} auto-selected — use Select All to include all.`,
          "info"
        );
      }
    } catch (err) {
      showToastRef.current(`Failed to import: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setImporting(false);
    }
  };

  const handleMergeImport = () => {
    if (!importPreview) return;
    const existingHostnames = new Set(entries.map((e) => e.hostname.toLowerCase()));
    const selected = importPreview.filter((_, i) => selectedImports.has(i));
    const newEntries = selected.filter(
      (e) => !existingHostnames.has(e.hostname.toLowerCase())
    );
    const merged = [...entries, ...newEntries.map((e, i) => ({ ...e, line_number: entries.length + i + 1 }))];
    updateEntries(merged);
    showToast(`Merged ${newEntries.length} new entries (${selected.length - newEntries.length} duplicates skipped). Save to apply.`, "success");
    setImportPreview(null);
    setSelectedImports(new Set());
  };

  const searchLower = search.toLowerCase();
  const filtered = useMemo(
    () =>
      entries
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => {
          if (!searchLower) return true;
          return (
            entry.ip.toLowerCase().includes(searchLower) ||
            entry.hostname.toLowerCase().includes(searchLower) ||
            (entry.comment?.toLowerCase().includes(searchLower) ?? false)
          );
        }),
    [entries, searchLower],
  );

  const {
    containerRef: entriesContainerRef,
    virtualItems: virtualEntries,
    paddingTop: entriesPaddingTop,
    paddingBottom: entriesPaddingBottom,
  } = useVirtualList({
    count: filtered.length,
    estimateSize: 41,
    overscan: 10,
  });

  const {
    containerRef: importContainerRef,
    virtualItems: virtualImports,
    paddingTop: importPaddingTop,
    paddingBottom: importPaddingBottom,
  } = useVirtualList({
    count: importPreview?.length ?? 0,
    estimateSize: 34,
    overscan: 12,
    fallbackHeight: 400,
  });

  const enabledCount = useMemo(() => entries.filter((e) => e.enabled).length, [entries]);
  const disabledCount = entries.length - enabledCount;

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Stats bar */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-accent/60" />
          <span className="text-[12px] text-text-secondary font-medium">{entries.length} total</span>
        </div>
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-3.5 h-3.5 text-success/60" />
          <span className="text-[12px] text-text-secondary font-medium">{enabledCount} enabled</span>
        </div>
        <div className="flex items-center gap-2">
          <XCircle className="w-3.5 h-3.5 text-text-tertiary" />
          <span className="text-[12px] text-text-secondary font-medium">{disabledCount} disabled</span>
        </div>

        {hasChanges && (
          <>
            <span className="text-[12px] text-text-tertiary">•</span>
            <span className="text-[11px] text-warning font-medium animate-pulse">Unsaved changes</span>
          </>
        )}

        <div className="flex-1" />

        {!isAdmin && (
          <div className="flex items-center gap-1.5">
            <Shield className="w-3 h-3 text-warning/85" />
            <span className="text-[10.5px] text-warning/85 font-medium">Admin required to save</span>
          </div>
        )}
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search entries..."
            className="glass-input h-8 pl-8 pr-3 text-[12px] w-56"
          />
        </div>

        <div className="flex-1" />

        {/* Import blocklist dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setShowBlocklistDropdown(!showBlocklistDropdown)}
            disabled={importing}
            className="flex items-center gap-2 h-8 px-3.5 rounded-lg text-[12px] font-medium
                       border border-border bg-surface text-text-secondary
                       hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-50"
          >
            {importing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            Import Blocklist
            <ChevronDown className="w-3 h-3" />
          </button>

          {showBlocklistDropdown && (
            <div className="absolute right-0 top-full mt-1 z-50 w-80 glass-panel-strong p-2 animate-fade-in">
              <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-2 px-2">
                Curated Sources
              </h2>
              {BLOCKLIST_SOURCES.map((source) => (
                <button
                  key={source.name}
                  onClick={() => handleImport(source.url, source.name)}
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-left
                             hover:bg-surface-hover transition-all duration-150"
                >
                  <Shield className="w-3.5 h-3.5 text-accent shrink-0" />
                  <div className="min-w-0">
                    <span className="text-[12px] text-text-primary font-medium block">{source.name}</span>
                    <span className="text-[10px] text-text-tertiary truncate block">{source.url}</span>
                  </div>
                </button>
              ))}

              <div className="border-t border-border mt-2 pt-2">
                <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-2 px-2">
                  Custom URL
                </h2>
                <div className="flex gap-1.5 px-1">
                  <div className="relative flex-1">
                    <Link className="absolute left-2 top-1/2 -translate-y-1/2 w-3 h-3 text-text-tertiary" />
                    <input
                      type="text"
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                      placeholder="https://..."
                      className="glass-input h-7 pl-7 pr-2 text-[11px] w-full"
                    />
                  </div>
                  <button
                    onClick={() => {
                      if (customUrl.trim()) handleImport(customUrl.trim(), "Custom");
                    }}
                    disabled={!customUrl.trim()}
                    className="h-7 px-3 rounded-lg text-[11px] font-medium bg-accent/15 text-accent
                               border border-accent/20 hover:bg-accent/25 disabled:opacity-40 transition-all"
                  >
                    Fetch
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Restore Default Hosts */}
        <button
          type="button"
          onClick={() => setRestoreDefaultConfirm(true)}
          disabled={saving || loading}
          className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                     border border-border bg-surface text-text-secondary
                     hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-40"
          title="Reset to clean Windows default localhost entries"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restore Default
        </button>

        {/* Discard Unsaved Changes */}
        {hasChanges && (
          <button
            type="button"
            onClick={handleDiscardChanges}
            disabled={saving}
            className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                       border border-warning/30 bg-warning/10 text-warning
                       hover:bg-warning/20 transition-all disabled:opacity-40"
          >
            <X className="w-3.5 h-3.5" />
            Discard
          </button>
        )}

        {/* Save */}
        <button
          onClick={handleSave}
          disabled={saving || !hasChanges}
          className={`flex items-center gap-2 h-8 px-4 rounded-lg text-[12px] font-medium
                      transition-all duration-200 ${
                        hasChanges
                          ? "bg-accent/15 text-accent border border-accent/30 hover:bg-accent/25"
                          : "bg-surface text-text-tertiary border border-border"
                      } disabled:opacity-40`}
        >
          {saving ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Save className="w-3.5 h-3.5" />
          )}
          Save
        </button>

        {/* Refresh */}
        <button
          type="button"
          onClick={() => {
            if (hasChanges) {
              setDiscardRefreshConfirm(true);
            } else {
              fetchEntries();
            }
          }}
          disabled={loading || refreshing}
          aria-label="Refresh hosts file"
          title="Refresh hosts file"
          className="flex items-center justify-center w-8 h-8 rounded-lg
                     border border-border bg-surface text-text-tertiary
                     hover:bg-surface-hover hover:text-text-secondary
                     disabled:opacity-40 transition-all"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading || refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Add entry row */}
      <div className="glass-panel p-3">
        <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-2 px-1">
          Add Entry
        </h2>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={newIp}
            onChange={(e) => {
              setNewIp(e.target.value);
              setIpError(false);
            }}
            placeholder="IP address"
            className={`glass-input h-8 px-3 text-[12px] w-36 font-mono ${
              ipError ? "border-danger/50" : ""
            }`}
          />
          <input
            type="text"
            value={newHostname}
            onChange={(e) => setNewHostname(e.target.value)}
            placeholder="hostname (e.g. ads.example.com)"
            className="glass-input h-8 px-3 text-[12px] flex-1"
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
          />
          <input
            type="text"
            value={newComment}
            onChange={(e) => setNewComment(e.target.value)}
            placeholder="Comment (optional)"
            className="glass-input h-8 px-3 text-[12px] w-44"
            onKeyDown={(e) => e.key === "Enter" && handleAdd()}
          />
          <button
            onClick={handleAdd}
            className="flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] font-medium
                       bg-accent/10 text-accent border border-accent/20
                       hover:bg-accent/15 transition-all duration-200"
          >
            <Plus className="w-3.5 h-3.5" />
            Add
          </button>
        </div>
      </div>

      {/* Entries table */}
      <div className="glass-panel flex-1 overflow-hidden flex flex-col min-h-0">
        {/* Table header */}
        <div className="flex items-center gap-3 px-4 h-9 border-b border-border
                         bg-surface text-[10px] font-semibold text-text-tertiary uppercase tracking-wider shrink-0">
          <div className="w-10">On</div>
          <div className="w-36">IP Address</div>
          <div className="flex-1 min-w-0">Hostname</div>
          <div className="w-40">Comment</div>
          <div className="w-8" />
        </div>

        {/* Rows */}
        <div ref={entriesContainerRef} className="flex-1 overflow-y-auto">
          {loading ? (
            Array.from({ length: 10 }).map((_, i) => <SkeletonRow key={i} />)
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-40 gap-3">
              <FileText className="w-8 h-8 text-text-tertiary/30" />
              <p className="text-[13px] text-text-tertiary">
                {entries.length === 0 ? "No hosts entries found" : "No entries match your search"}
              </p>
            </div>
          ) : (
            <>
              {entriesPaddingTop > 0 && <div style={{ height: entriesPaddingTop }} aria-hidden="true" />}
              {virtualEntries.map(({ index: vIdx }) => {
                const { entry, index } = filtered[vIdx];
                return (
                  <div
                    key={`${index}-${entry.hostname}`}
                    className={`flex items-center gap-3 px-4 py-2 border-b border-border
                                hover:bg-surface transition-all duration-150
                                ${!entry.enabled ? "opacity-50" : ""}`}
                  >
                    {/* Toggle */}
                    <div className="w-10 shrink-0">
                      <FluentSwitch
                        size="sm"
                        checked={entry.enabled}
                        onChange={() => handleToggle(index)}
                        ariaLabel={`Toggle ${entry.hostname}`}
                      />
                    </div>

                    {/* IP */}
                    <div className="w-36 shrink-0">
                      <span className="text-[12px] text-accent font-mono">{entry.ip}</span>
                    </div>

                    {/* Hostname */}
                    <div className="flex-1 min-w-0">
                      <span className="text-[12px] text-text-primary font-medium truncate block">
                        {entry.hostname}
                      </span>
                    </div>

                    {/* Comment */}
                    <div className="w-40 shrink-0">
                      <span className="text-[11px] text-text-tertiary truncate block">
                        {entry.comment || "—"}
                      </span>
                    </div>

                    {/* Delete */}
                    <div className="w-8 shrink-0 flex justify-center">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirm(index)}
                        aria-label={`Remove ${entry.hostname}`}
                        className="flex items-center justify-center w-6 h-6 rounded-md
                                   text-text-tertiary/60 hover:text-danger hover:bg-danger/10
                                   transition-all duration-200"
                        title="Remove entry"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
              {entriesPaddingBottom > 0 && <div style={{ height: entriesPaddingBottom }} aria-hidden="true" />}
            </>
          )}
        </div>
      </div>

      {/* Import Preview Modal */}
      {importPreview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeImportModal();
          }}
        >
          <div
            ref={importTrapRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="hosts-import-preview-title"
            className="glass-panel-strong w-[600px] max-h-[80vh] flex flex-col animate-slide-up"
          >
            {/* Modal header */}
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div className="flex items-center gap-3">
                <div className="flex items-center justify-center w-10 h-10 rounded-full bg-accent/15">
                  <Download className="w-5 h-5 text-accent" />
                </div>
                <div>
                  <h3 id="hosts-import-preview-title" className="text-[14px] font-semibold text-text-primary/90">
                    Import Preview — {importSourceName}
                  </h3>
                  <p className="text-[11px] text-text-tertiary mt-0.5">
                    {importPreview.length.toLocaleString()} entries found
                    {" · "}
                    {selectedImports.size.toLocaleString()} selected
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeImportModal}
                aria-label="Close import preview"
                className="flex items-center justify-center w-7 h-7 rounded text-text-tertiary
                           hover:text-text-secondary hover:bg-surface-hover transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Select all / none */}
            <div className="flex items-center gap-3 px-4 py-2 border-b border-border bg-surface">
              <button
                type="button"
                onClick={() => setSelectedImports(new Set(importPreview.map((_, i) => i)))}
                className="text-[11px] text-accent hover:text-accent/80 transition-colors"
              >
                Select All
              </button>
              <span className="text-text-tertiary">·</span>
              <button
                type="button"
                onClick={() => setSelectedImports(new Set())}
                className="text-[11px] text-text-secondary hover:text-text-primary transition-colors"
              >
                Select None
              </button>
            </div>

            {/* Entries list */}
            <div ref={importContainerRef} className="flex-1 overflow-y-auto max-h-[400px]">
              {importPaddingTop > 0 && <div style={{ height: importPaddingTop }} aria-hidden="true" />}
              {virtualImports.map(({ index: i }) => {
                const entry = importPreview[i];
                const isSelected = selectedImports.has(i);
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      const next = new Set(selectedImports);
                      if (next.has(i)) next.delete(i);
                      else next.add(i);
                      setSelectedImports(next);
                    }}
                    className={`w-full flex items-center gap-3 px-4 py-1.5 text-left
                                border-b border-border transition-all duration-100
                                ${isSelected ? "bg-accent/[0.04]" : "hover:bg-surface-hover opacity-50"}`}
                  >
                    <div className={`w-4 h-4 rounded border flex items-center justify-center shrink-0
                                    ${isSelected
                                      ? "border-accent bg-accent/20"
                                      : "border-border"
                                    }`}
                    >
                      {isSelected && <Check className="w-3 h-3 text-accent" />}
                    </div>
                    <span className="text-[11px] text-accent font-mono w-24 shrink-0">{entry.ip}</span>
                    <span className="text-[11px] text-text-primary truncate">{entry.hostname}</span>
                  </button>
                );
              })}
              {importPaddingBottom > 0 && <div style={{ height: importPaddingBottom }} aria-hidden="true" />}
            </div>

            {/* Actions */}
            <div className="flex justify-end gap-2 p-4 border-t border-border">
              <button
                ref={importCancelRef}
                type="button"
                onClick={closeImportModal}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-surface text-text-secondary
                           hover:bg-surface-hover transition-colors duration-200 border border-border"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleMergeImport}
                disabled={selectedImports.size === 0}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent hover:bg-accent-hover
                           text-on-accent transition-colors duration-200 flex items-center gap-2 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5" />
                Merge {selectedImports.size.toLocaleString()} Entries
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {deleteConfirm !== null && (
        <ConfirmDialog
          open={true}
          title="Remove Entry?"
          message={`Remove "${entries[deleteConfirm]?.hostname}" (${entries[deleteConfirm]?.ip}) from the hosts file? You'll need to save for this change to take effect.`}
          confirmLabel="Remove"
          variant="danger"
          onCancel={() => setDeleteConfirm(null)}
          onConfirm={() => handleDelete(deleteConfirm)}
        />
      )}

      {/* Discard Unsaved Changes on Refresh Confirmation */}
      {discardRefreshConfirm && (
        <ConfirmDialog
          open={true}
          title="Discard Unsaved Changes?"
          message="Reloading from disk will discard your unsaved hosts file changes. Continue?"
          confirmLabel="Reload & Discard"
          variant="warning"
          onCancel={() => setDiscardRefreshConfirm(false)}
          onConfirm={() => {
            setDiscardRefreshConfirm(false);
            fetchEntries();
          }}
        />
      )}

      {/* Restore Default Hosts Confirmation */}
      {restoreDefaultConfirm && (
        <ConfirmDialog
          open={true}
          title="Restore Default Windows Hosts?"
          message="This replaces all custom hosts entries and blocklists in the editor with the clean Windows loopback defaults (127.0.0.1 localhost and ::1 localhost). You can still Discard before clicking Save."
          confirmLabel="Reset Entries"
          variant="warning"
          onCancel={() => setRestoreDefaultConfirm(false)}
          onConfirm={handleRestoreDefaults}
        />
      )}
    </div>
  );
}
