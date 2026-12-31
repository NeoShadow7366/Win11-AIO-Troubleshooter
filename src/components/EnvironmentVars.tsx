import { useEffect, useId, useState, useCallback, useRef, useMemo } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { useAdmin, usePageVisible } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import ConfirmDialog from "./ConfirmDialog";
import type { EnvVar, EnvVarsData } from "../types";
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  Download,
  Lock,
  GripVertical,
  ArrowUp,
  ArrowDown,
  X,
  Check,
  Variable,
  RefreshCw,
  Copy,
  AlertTriangle,
  ChevronDown,
} from "lucide-react";

// ─── Scope Filter Type ───

type ScopeFilter = "Both" | "User" | "System";

// ─── Skeleton ───

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="h-3.5 w-32 shimmer" />
      <div className="h-3 w-48 shimmer" />
      <div className="h-3 w-16 shimmer ml-auto" />
      <div className="h-3 w-14 shimmer" />
    </div>
  );
}

// ─── Type Badge ───

function TypeBadge({ varType }: { varType: string }) {
  const isExpand = varType === "REG_EXPAND_SZ";
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-bold border
                   ${
                     isExpand
                       ? "border-warning/30 bg-warning/10 text-warning"
                       : "border-border bg-surface-hover text-text-tertiary"
                   }`}
    >
      {isExpand ? "EXPAND" : "STRING"}
    </span>
  );
}

// ─── Add / Edit Modal ───

interface VarModalProps {
  open: boolean;
  editVar: EnvVar | null;
  isAdmin: boolean;
  onSave: (scope: string, name: string, value: string, varType: string) => void;
  onCancel: () => void;
}

function VarModal({ open, editVar, isAdmin, onSave, onCancel }: VarModalProps) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [varType, setVarType] = useState("REG_SZ");
  const [scope, setScope] = useState("User");
  const nameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (open && editVar) {
      setName(editVar.name);
      setValue(editVar.value);
      setVarType(editVar.var_type);
      setScope(editVar.scope);
    } else if (open) {
      setName("");
      setValue("");
      setVarType("REG_SZ");
      setScope("User");
    }
  }, [open, editVar]);

  useDialogFocusTrap(dialogRef, open, { onClose: onCancel, initialFocusRef: nameRef });

  if (!open) return null;

  const isEditing = editVar !== null;
  const title = isEditing ? "Edit Variable" : "New Variable";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="glass-panel-strong w-[480px] max-w-[92vw] p-5 flex flex-col gap-4 animate-slide-up"
      >
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-full bg-accent/15">
              <Variable className="w-5 h-5 text-accent" />
            </div>
            <h3 id={titleId} className="text-[14px] font-semibold text-text-primary/90">
              {title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close variable dialog"
            onClick={onCancel}
            className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Form */}
        <div className="flex flex-col gap-3">
          {/* Scope selector */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
              Scope
            </label>
            <div className="flex gap-2">
              {(["User", "System"] as const).map((s) => (
                <button
                  key={s}
                  onClick={() => !isEditing && setScope(s)}
                  disabled={isEditing || (s === "System" && !isAdmin)}
                  className={`flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                              transition-all duration-200 border
                              ${isEditing ? "opacity-60 cursor-not-allowed" : ""}
                              ${
                                scope === s
                                  ? "border-accent/30 bg-accent/15 text-accent"
                                  : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                              }`}
                >
                  {s === "System" && <Lock className="w-3 h-3" />}
                  {s}
                </button>
              ))}
            </div>
          </div>

          {/* Name */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
              Name
            </label>
            <input
              ref={nameRef}
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isEditing}
              placeholder="VARIABLE_NAME"
              className={`glass-input h-8 px-3 text-[12px] font-mono ${
                isEditing ? "opacity-60 cursor-not-allowed" : ""
              }`}
            />
          </div>

          {/* Value */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
              Value
            </label>
            <textarea
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder="Variable value"
              rows={3}
              className="glass-input px-3 py-2 text-[12px] font-mono resize-y min-h-[60px]"
            />
          </div>

          {/* Type */}
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
              Type
            </label>
            <div className="relative">
              <select
                value={varType}
                onChange={(e) => setVarType(e.target.value)}
                className="glass-input h-8 px-3 pr-8 text-[12px] appearance-none w-full cursor-pointer"
              >
                <option value="REG_SZ">REG_SZ (String)</option>
                <option value="REG_EXPAND_SZ">
                  REG_EXPAND_SZ (Expandable String)
                </option>
              </select>
              <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary pointer-events-none" />
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="flex justify-end gap-2 pt-1">
          <button
            onClick={onCancel}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-surface text-text-secondary hover:bg-surface-hover transition-colors duration-200 border border-border"
          >
            Cancel
          </button>
          <button
            onClick={() => onSave(scope, name, value, varType)}
            disabled={!name.trim()}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 hover:bg-accent text-black transition-colors duration-200 flex items-center gap-2 disabled:opacity-40"
          >
            <Check className="w-3.5 h-3.5" />
            {isEditing ? "Save Changes" : "Create Variable"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── PATH Editor Panel ───

interface PathEditorProps {
  open: boolean;
  envVar: EnvVar | null;
  onSave: (value: string) => void;
  onCancel: () => void;
}

function PathEditor({ open, envVar, onSave, onCancel }: PathEditorProps) {
  const [entries, setEntries] = useState<string[]>([]);
  const [newEntry, setNewEntry] = useState("");
  const dragItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useDialogFocusTrap(drawerRef, open && Boolean(envVar), { onClose: onCancel });

  useEffect(() => {
    if (open && envVar) {
      const parts = envVar.value
        .split(";")
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
      setEntries(parts);
      setNewEntry("");
    }
  }, [open, envVar]);

  if (!open || !envVar) return null;

  const duplicates = new Set<string>();
  const seen = new Set<string>();
  entries.forEach((e) => {
    const lower = e.toLowerCase();
    if (seen.has(lower)) duplicates.add(lower);
    seen.add(lower);
  });

  /** Basic heuristic: invalid if contains obvious env vars that aren't expanded, or has prohibited chars */
  const looksInvalid = (path: string): boolean => {
    if (path.trim().length === 0) return true;
    // If it contains unresolved %VAR% patterns, it's fine (expandable)
    // Check for obvious bad characters
    if (/[<>"|?*]/.test(path)) return true;
    // A path with no backslash or forward slash at all is suspicious (but could be relative)
    return false;
  };

  const moveEntry = (from: number, to: number) => {
    if (to < 0 || to >= entries.length) return;
    const updated = [...entries];
    const [item] = updated.splice(from, 1);
    updated.splice(to, 0, item);
    setEntries(updated);
  };

  const removeEntry = (idx: number) => {
    setEntries((prev) => prev.filter((_, i) => i !== idx));
  };

  const addEntry = () => {
    if (newEntry.trim()) {
      setEntries((prev) => [...prev, newEntry.trim()]);
      setNewEntry("");
    }
  };

  const handleDragStart = (idx: number) => {
    dragItem.current = idx;
  };

  const handleDragEnter = (idx: number) => {
    dragOverItem.current = idx;
  };

  const handleDragEnd = () => {
    if (dragItem.current !== null && dragOverItem.current !== null && dragItem.current !== dragOverItem.current) {
      moveEntry(dragItem.current, dragOverItem.current);
    }
    dragItem.current = null;
    dragOverItem.current = null;
  };

  const handleSave = () => {
    const joined = entries.filter((e) => e.trim()).join(";");
    onSave(joined);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/40 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="glass-panel-strong w-[520px] max-w-[92vw] h-full flex flex-col border-l border-border"
        style={{ animation: "slideInRight 0.3s ease-out forwards" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-8 h-8 rounded-full bg-accent/15">
              <Variable className="w-4 h-4 text-accent" />
            </div>
            <div>
              <h3 id={titleId} className="text-[14px] font-semibold text-text-primary/90">
                Edit PATH
              </h3>
              <p className="text-[11px] text-text-tertiary">
                {envVar.scope} • {entries.length} entries
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close PATH editor"
            onClick={onCancel}
            className="flex items-center justify-center w-7 h-7 rounded text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Entries list */}
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-1 min-h-0">
          {entries.map((entry, idx) => {
            const isDuplicate = duplicates.has(entry.toLowerCase());
            const isInvalid = looksInvalid(entry);

            return (
              <div
                key={`${idx}-${entry}`}
                draggable
                onDragStart={() => handleDragStart(idx)}
                onDragEnter={() => handleDragEnter(idx)}
                onDragEnd={handleDragEnd}
                onDragOver={(e) => e.preventDefault()}
                className={`group flex items-center gap-2 px-3 py-2 rounded-lg border transition-all duration-150
                            hover:bg-surface-hover cursor-grab active:cursor-grabbing
                            ${
                              isInvalid
                                ? "border-danger/30 bg-danger/5"
                                : isDuplicate
                                ? "border-warning/30 bg-warning/5"
                                : "border-border bg-surface/50"
                            }`}
              >
                {/* Drag handle */}
                <GripVertical className="w-3.5 h-3.5 text-text-tertiary/40 shrink-0" />

                {/* Index */}
                <span className="text-[10px] text-text-tertiary/50 font-mono w-5 shrink-0 text-right">
                  {idx + 1}
                </span>

                {/* Path value */}
                <span
                  className={`flex-1 text-[11.5px] font-mono truncate min-w-0
                              ${
                                isInvalid
                                  ? "text-danger"
                                  : isDuplicate
                                  ? "text-warning"
                                  : "text-text-primary"
                              }`}
                  title={entry}
                >
                  {entry}
                </span>

                {/* Warnings */}
                {isDuplicate && (
                  <span className="text-[9px] text-warning font-semibold shrink-0 flex items-center gap-0.5">
                    <AlertTriangle className="w-3 h-3" />
                    DUP
                  </span>
                )}

                {/* Move buttons */}
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                  <button
                    onClick={() => moveEntry(idx, idx - 1)}
                    disabled={idx === 0}
                    className="flex items-center justify-center w-5 h-5 rounded text-text-tertiary hover:text-accent hover:bg-accent/10 transition-all disabled:opacity-20"
                  >
                    <ArrowUp className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => moveEntry(idx, idx + 1)}
                    disabled={idx === entries.length - 1}
                    className="flex items-center justify-center w-5 h-5 rounded text-text-tertiary hover:text-accent hover:bg-accent/10 transition-all disabled:opacity-20"
                  >
                    <ArrowDown className="w-3 h-3" />
                  </button>
                  <button
                    onClick={() => removeEntry(idx)}
                    className="flex items-center justify-center w-5 h-5 rounded text-text-tertiary hover:text-danger hover:bg-danger/10 transition-all"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}

          {entries.length === 0 && (
            <div className="flex items-center justify-center h-20">
              <span className="text-[13px] text-text-tertiary">
                No path entries
              </span>
            </div>
          )}
        </div>

        {/* Add new entry */}
        <div className="p-3 border-t border-border shrink-0">
          <div className="flex gap-2">
            <input
              type="text"
              value={newEntry}
              onChange={(e) => setNewEntry(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && addEntry()}
              placeholder="Add new path entry..."
              className="glass-input h-8 px-3 text-[12px] font-mono flex-1"
            />
            <button
              onClick={addEntry}
              disabled={!newEntry.trim()}
              className="h-8 px-3 rounded-lg text-[12px] font-medium bg-accent/15 text-accent border border-accent/20
                         hover:bg-accent/25 transition-all disabled:opacity-40 flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Add
            </button>
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex justify-end gap-2 p-4 border-t border-border shrink-0">
          <button
            onClick={onCancel}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-surface text-text-secondary hover:bg-surface-hover transition-colors duration-200 border border-border"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 hover:bg-accent text-black transition-colors duration-200 flex items-center gap-2"
          >
            <Check className="w-3.5 h-3.5" />
            Save PATH
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ───

export default function EnvironmentVars() {
  const [data, setData] = useState<EnvVarsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("Both");
  const [_saving, setSaving] = useState(false);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingVar, setEditingVar] = useState<EnvVar | null>(null);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<EnvVar | null>(null);

  // PATH editor
  const [pathEditorVar, setPathEditorVar] = useState<EnvVar | null>(null);

  const isVisible = usePageVisible("envvars");
  const { isAdmin, promptAdmin } = useAdmin();
  const { intent } = useNavigationIntent();
  const lastIntentNonceRef = useRef<number | null>(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (!intent || intent.nonce === lastIntentNonceRef.current) return;
    if (intent.tab && intent.tab !== "envvars") return;
    if (intent.targetPage && intent.targetPage !== "registry" && intent.targetPage !== "envvars") return;
    lastIntentNonceRef.current = intent.nonce;
    if (intent.query !== undefined) {
      setScopeFilter("Both");
      setSearch(intent.query);
    }
  }, [intent]);
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // ─── Fetch ───

  const fetchVars = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.config.getEnvVars();
      // Sort alphabetically
      result.user_vars.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
      );
      result.system_vars.sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" })
      );
      setData(result);
    } catch (err) {
      showToastRef.current(
        `Failed to load environment variables: ${err instanceof Error ? err.message : String(err)}`,
        "error"
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchVars();
  }, [isVisible, fetchVars]);

  // ─── Filtered vars ───

  const filteredVars = useMemo(() => {
    if (!data) return { user: [], system: [] };
    const term = search.toLowerCase();

    const filterFn = (v: EnvVar) => {
      if (
        term &&
        !v.name.toLowerCase().includes(term) &&
        !v.value.toLowerCase().includes(term) &&
        !v.expanded_value.toLowerCase().includes(term)
      )
        return false;
      return true;
    };

    return {
      user:
        scopeFilter === "System" ? [] : data.user_vars.filter(filterFn),
      system:
        scopeFilter === "User" ? [] : data.system_vars.filter(filterFn),
    };
  }, [data, search, scopeFilter]);

  // ─── Save handler ───

  const handleSave = async (
    scope: string,
    name: string,
    value: string,
    varType: string
  ) => {
    if (!name.trim()) return;

    if (scope === "System" && !isAdmin) {
      promptAdmin();
      return;
    }

    setSaving(true);
    try {
      await api.config.setEnvVar(scope, name.trim(), value, varType);
      showToastRef.current(`Variable "${name}" saved successfully`, "success");
      setModalOpen(false);
      setEditingVar(null);
      await fetchVars();
    } catch (err) {
      showToastRef.current(`Failed to save variable: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  // ─── Delete handler ───

  const handleDelete = async () => {
    if (!deleteTarget) return;

    if (deleteTarget.scope === "System" && !isAdmin) {
      promptAdmin();
      setDeleteTarget(null);
      return;
    }

    try {
      await api.config.deleteEnvVar(deleteTarget.scope, deleteTarget.name);
      showToastRef.current(
        `Variable "${deleteTarget.name}" deleted`,
        "success"
      );
      setDeleteTarget(null);
      await fetchVars();
    } catch (err) {
      showToastRef.current(`Failed to delete variable: ${err instanceof Error ? err.message : String(err)}`, "error");
      setDeleteTarget(null);
    }
  };

  // ─── Edit click handler ───

  const handleEditClick = (v: EnvVar) => {
    if (v.scope === "System" && !isAdmin) {
      promptAdmin();
      return;
    }

    // If it's a PATH variable, open the PATH editor
    if (v.name.toLowerCase() === "path") {
      setPathEditorVar(v);
    } else {
      setEditingVar(v);
      setModalOpen(true);
    }
  };

  // ─── PATH save handler ───

  const handlePathSave = async (newValue: string) => {
    if (!pathEditorVar) return;

    if (pathEditorVar.scope === "System" && !isAdmin) {
      promptAdmin();
      return;
    }

    setSaving(true);
    try {
      await api.config.setEnvVar(
        pathEditorVar.scope,
        pathEditorVar.name,
        newValue,
        pathEditorVar.var_type
      );
      showToastRef.current(
        `${pathEditorVar.scope} PATH saved successfully`,
        "success"
      );
      setPathEditorVar(null);
      await fetchVars();
    } catch (err) {
      showToastRef.current(`Failed to save PATH: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setSaving(false);
    }
  };

  // ─── Export handler ───

  const handleExport = async (scope: string) => {
    try {
      const json = await api.config.exportEnvVars(scope);
      await navigator.clipboard.writeText(json);
      showToastRef.current(
        `${scope} variables copied to clipboard as JSON`,
        "info"
      );
    } catch (err) {
      showToastRef.current(`Failed to export: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
  };

  // ─── Copy value ───

  const handleCopyValue = (v: EnvVar) => {
    navigator.clipboard
      .writeText(v.value)
      .then(() => showToast(`Copied "${v.name}" value`, "info"))
      .catch(() => showToast("Failed to copy", "error"));
  };

  // ─── Stats ───

  const userCount = data?.user_vars.length ?? 0;
  const systemCount = data?.system_vars.length ?? 0;

  // ─── Render vars table section ───

  const renderVarSection = (
    title: string,
    vars: EnvVar[],
    scope: string,
    totalInScope: number
  ) => {
    const isSystem = scope === "System";

    return (
      <div className="flex flex-col">
        {/* Section header */}
        <div className="flex items-center justify-between mb-3 px-1">
          <div className="flex items-center gap-2">
            <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
              {title}
            </h2>
            <span className="text-[10px] text-text-tertiary/50">
              {vars.length}
              {vars.length !== totalInScope && ` / ${totalInScope}`}
            </span>
            {isSystem && !isAdmin && (
              <span className="inline-flex items-center gap-1 text-[10px] text-warning/60">
                <Lock className="w-3 h-3" />
                Requires Admin
              </span>
            )}
          </div>
          <button
            onClick={() => handleExport(scope)}
            className="flex items-center gap-1.5 h-6 px-2.5 rounded text-[10px] font-medium
                       text-text-tertiary hover:text-accent hover:bg-accent/10
                       border border-transparent hover:border-accent/20 transition-all"
          >
            <Download className="w-3 h-3" />
            Export
          </button>
        </div>

        {/* Table */}
        <div className="glass-panel overflow-hidden">
          {/* Table header */}
          <div
            className="flex items-center gap-3 px-4 h-9 border-b border-border
                        bg-surface text-[10px] font-semibold text-text-tertiary uppercase tracking-wider shrink-0"
          >
            <div className="w-[180px] shrink-0">Name</div>
            <div className="flex-1 min-w-0">Value</div>
            <div className="w-16 shrink-0 text-center">Type</div>
            <div className="w-[5.5rem] shrink-0" />
          </div>

          {/* Rows */}
          {vars.length === 0 ? (
            <div className="flex items-center justify-center h-16">
              <span className="text-[12px] text-text-tertiary">
                {totalInScope === 0
                  ? "No variables found"
                  : "No matches"}
              </span>
            </div>
          ) : (
            vars.map((v) => {
              const hasExpanded =
                v.expanded_value !== v.value && v.var_type === "REG_EXPAND_SZ";
              const isPath = v.name.toLowerCase() === "path";

              return (
                <div
                  key={`${v.scope}-${v.name}`}
                  className="flex items-start gap-3 px-4 py-2.5 border-b border-border
                             hover:bg-surface transition-all duration-150 group"
                >
                  {/* Name */}
                  <div className="w-[180px] shrink-0 pt-0.5">
                    <span className="text-[12px] font-semibold text-accent/80 font-mono break-all">
                      {v.name}
                    </span>
                  </div>

                  {/* Value */}
                  <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                    <span
                      className={`text-[11px] font-mono text-text-primary/90 break-all
                                  ${isPath ? "line-clamp-2" : "line-clamp-3"}`}
                      title={v.value}
                    >
                      {v.value || <span className="text-text-tertiary italic">empty</span>}
                    </span>
                    {hasExpanded && (
                      <span
                        className="text-[10px] font-mono text-text-tertiary/60 break-all line-clamp-1"
                        title={v.expanded_value}
                      >
                        → {v.expanded_value}
                      </span>
                    )}
                  </div>

                  {/* Type */}
                  <div className="w-16 shrink-0 flex justify-center pt-0.5">
                    <TypeBadge varType={v.var_type} />
                  </div>

                  {/* Actions */}
                  <div className="w-[5.5rem] shrink-0 flex justify-end gap-0.5 pt-0.5">
                    {/* Copy */}
                    <button
                      onClick={() => handleCopyValue(v)}
                      className="flex items-center justify-center w-7 h-7 rounded-md
                                 text-text-tertiary hover:text-accent hover:bg-accent/10
                                 transition-all duration-200 opacity-0 group-hover:opacity-100"
                      title="Copy value"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    {/* Edit */}
                    <button
                      onClick={() => handleEditClick(v)}
                      className="flex items-center justify-center w-7 h-7 rounded-md
                                 text-text-tertiary hover:text-accent hover:bg-accent/10
                                 transition-all duration-200"
                      title={isPath ? "Edit PATH entries" : "Edit variable"}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>

                    {/* Delete */}
                    <button
                      onClick={() => setDeleteTarget(v)}
                      className="flex items-center justify-center w-7 h-7 rounded-md
                                 text-text-tertiary hover:text-danger hover:bg-danger/10
                                 transition-all duration-200"
                      title="Delete variable"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  };

  // ─── Render ───

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Explanation banner */}
      <div className="glass-panel p-4 border-l-2 border-accent/40 bg-accent/[0.03] flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Variable className="w-4 h-4 text-accent/70 shrink-0" />
          <span className="text-[13px] font-semibold text-text-primary">Environment Variables</span>
        </div>
        <p className="text-[12px] text-text-secondary leading-relaxed">
          Environment variables are named values stored by Windows that programs and scripts can read at runtime.
          They control system behaviour, tell apps where to find tools, and let you pass configuration without editing code.
        </p>
        <div className="flex flex-wrap gap-x-6 gap-y-1 mt-0.5">
          {[
            { label: "PATH", desc: "Directories Windows searches for executable programs" },
            { label: "TEMP / TMP", desc: "Where apps store temporary files" },
            { label: "Custom vars", desc: "Used by dev tools, CI pipelines, and app configs" },
          ].map(({ label, desc }) => (
            <div key={label} className="flex items-baseline gap-1.5 text-[11px]">
              <code className="font-mono text-accent/70 bg-surface px-1 py-0.5 rounded border border-border">{label}</code>
              <span className="text-text-tertiary">{desc}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Top bar: stats + actions */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Variable className="w-3.5 h-3.5 text-accent/60" />
          <span className="text-[12px] text-text-secondary font-medium">
            {userCount} user
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 text-text-tertiary" />
          <span className="text-[12px] text-text-secondary font-medium">
            {systemCount} system
          </span>
        </div>
        <span className="text-[12px] text-text-tertiary">•</span>
        <span className="text-[12px] text-text-tertiary">
          {userCount + systemCount} total
        </span>

        <div className="flex-1" />

        {!isAdmin && (
          <div className="flex items-center gap-1.5">
            <Lock className="w-3 h-3 text-warning/50" />
            <span className="text-[10px] text-warning/40">
              System vars need admin to edit
            </span>
          </div>
        )}
      </div>

      {/* Filters bar */}
      <div className="flex items-center gap-1.5 flex-wrap">
        {/* Scope filter */}
        {(["Both", "User", "System"] as ScopeFilter[]).map((key) => (
          <button
            key={key}
            onClick={() => setScopeFilter(key)}
            className={`flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                        transition-all duration-200 border
                        ${
                          scopeFilter === key
                            ? "border-accent/30 bg-accent/15 text-accent"
                            : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                        }`}
          >
            {key === "System" && <Lock className="w-3 h-3" />}
            {key}
          </button>
        ))}

        <div className="w-px h-6 bg-surface-hover mx-1" />

        {/* Add button */}
        <button
          onClick={() => {
            setEditingVar(null);
            setModalOpen(true);
          }}
          className="flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                     border border-accent/20 bg-accent/10 text-accent
                     hover:bg-accent/20 transition-all duration-200"
        >
          <Plus className="w-3.5 h-3.5" />
          Add Variable
        </button>

        <div className="flex-1" />

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search variables..."
            className="glass-input h-8 pl-8 pr-3 text-[12px] w-56"
          />
        </div>

        {/* Refresh */}
        <button
          onClick={fetchVars}
          disabled={loading}
          className="flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                     border border-border bg-surface text-text-secondary
                     hover:text-text-primary hover:bg-surface-hover transition-all disabled:opacity-40"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
          />
          Refresh
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto flex flex-col gap-6 min-h-0 pr-1">
        {loading ? (
          <div className="glass-panel">
            {Array.from({ length: 6 }).map((_, i) => (
              <SkeletonRow key={i} />
            ))}
          </div>
        ) : (
          <>
            {(scopeFilter === "Both" || scopeFilter === "User") &&
              renderVarSection(
                "User Variables",
                filteredVars.user,
                "User",
                data?.user_vars.length ?? 0
              )}
            {(scopeFilter === "Both" || scopeFilter === "System") &&
              renderVarSection(
                "System Variables",
                filteredVars.system,
                "System",
                data?.system_vars.length ?? 0
              )}
          </>
        )}
      </div>

      {/* Modals */}
      <VarModal
        open={modalOpen}
        editVar={editingVar}
        isAdmin={isAdmin}
        onSave={handleSave}
        onCancel={() => {
          setModalOpen(false);
          setEditingVar(null);
        }}
      />

      <PathEditor
        open={pathEditorVar !== null}
        envVar={pathEditorVar}
        onSave={handlePathSave}
        onCancel={() => setPathEditorVar(null)}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Variable"
        message={`Are you sure you want to delete "${deleteTarget?.name}" from ${deleteTarget?.scope} variables? This cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Slide-in animation keyframes */}
      <style>{`
        @keyframes slideInRight {
          from { transform: translateX(100%); }
          to { transform: translateX(0); }
        }
      `}</style>
    </div>
  );
}
