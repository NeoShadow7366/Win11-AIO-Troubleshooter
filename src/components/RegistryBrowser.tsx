import { useEffect, useId, useState, useCallback, useRef } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { useAdmin } from "./Layout";
import ConfirmDialog from "./ConfirmDialog";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import type { RegistryKey, RegistryValue, RegistrySearchResult } from "../types";
import {
  Search,
  ChevronRight,
  ChevronDown,
  FolderClosed,
  FolderOpen,
  Pencil,
  Trash2,
  RefreshCw,
  X,
  Check,
  AlertTriangle,
  Loader2,

  Bookmark,
  BookmarkCheck,
  Lock,
  ToggleLeft,
  ToggleRight,
  Wrench,
  Database,
  Copy,
  RotateCcw,
  History,
  Download,
} from "lucide-react";

// ─── Constants ───

const ROOT_KEYS = [
  { name: "HKCU", path: "HKCU:", label: "HKEY_CURRENT_USER" },
  { name: "HKLM", path: "HKLM:", label: "HKEY_LOCAL_MACHINE" },
];

interface CommonTweak {
  id: string;
  label: string;
  description: string;
  path: string;
  valueName: string;
  enabledValue: string;
  disabledValue: string | null;
  regType: string;
  requiresAdmin: boolean;
}

export interface RegistryBackupEntry {
  id: string;
  timestamp: string;
  action: string;
  path: string;
  valueName: string;
  existed: boolean;
  previousData: string | null;
  previousType: string;
}

const REGISTRY_BACKUPS_KEY = "aio-registry-backups";

function normalizeRegistryEditableData(data: string, regType: string): string {
  if (regType === "DWord" || regType === "QWord") {
    const match = data.match(/\((\d+)\)/);
    if (match) return match[1];
  }
  return data;
}

function encodeUtf16LeHex(str: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    out.push((code & 0xff).toString(16).padStart(2, "0"));
    out.push(((code >> 8) & 0xff).toString(16).padStart(2, "0"));
  }
  out.push("00", "00");
  return out;
}

export function formatRegFileContent(entry: RegistryBackupEntry): string {
  const fullKey = entry.path
    .replace(/^HKCU:\\?/i, "HKEY_CURRENT_USER\\")
    .replace(/^HKLM:\\?/i, "HKEY_LOCAL_MACHINE\\")
    .replace(/^HKCR:\\?/i, "HKEY_CLASSES_ROOT\\")
    .replace(/^HKU:\\?/i, "HKEY_USERS\\")
    .replace(/^HKCC:\\?/i, "HKEY_CURRENT_CONFIG\\")
    .replace(/\\+$/, "");
  const targetName =
    entry.valueName === "(Default)"
      ? "@"
      : `"${entry.valueName.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

  let valueExpr: string;
  const regType = entry.previousType;
  if (!entry.existed) {
    valueExpr = "-";
  } else if (regType === "DWord" || regType === "REG_DWORD") {
    const num = (parseInt(entry.previousData || "0", 10) || 0) >>> 0;
    valueExpr = `dword:${num.toString(16).padStart(8, "0")}`;
  } else if (regType === "QWord" || regType === "REG_QWORD") {
    let q = 0n;
    try {
      q = BigInt.asUintN(64, BigInt((entry.previousData || "0").trim() || "0"));
    } catch {
      q = 0n;
    }
    const bytes: string[] = [];
    for (let i = 0n; i < 8n; i++) {
      bytes.push(Number((q >> (i * 8n)) & 0xffn).toString(16).padStart(2, "0"));
    }
    valueExpr = `hex(b):${bytes.join(",")}`;
  } else if (regType === "Binary" || regType === "REG_BINARY") {
    const hexBytes = (entry.previousData || "")
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((tok) => tok.replace(/^0x/i, "").padStart(2, "0").slice(-2).toLowerCase());
    valueExpr = `hex:${hexBytes.join(",")}`;
  } else if (regType === "ExpandString" || regType === "REG_EXPAND_SZ") {
    valueExpr = `hex(2):${encodeUtf16LeHex(entry.previousData || "").join(",")}`;
  } else if (regType === "MultiString" || regType === "REG_MULTI_SZ") {
    const raw = entry.previousData || "";
    const lines = raw.length > 0 ? raw.split(/\r?\n/) : [];
    const bytes: string[] = [];
    for (const line of lines) {
      bytes.push(...encodeUtf16LeHex(line));
    }
    bytes.push("00", "00");
    valueExpr = `hex(7):${bytes.join(",")}`;
  } else {
    const escaped = (entry.previousData || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    valueExpr = `"${escaped}"`;
  }

  return `Windows Registry Editor Version 5.00\r\n\r\n[${fullKey}]\r\n${targetName}=${valueExpr}\r\n`;
}

const COMMON_TWEAKS: CommonTweak[] = [
  {
    id: "disable-bing",
    label: "Disable Bing Search",
    description: "Remove Bing suggestions from Start Menu search",
    path: "HKCU:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Explorer",
    valueName: "DisableSearchBoxSuggestions",
    enabledValue: "1",
    disabledValue: null,
    regType: "DWord",
    requiresAdmin: false,
  },
  {
    id: "show-extensions",
    label: "Show File Extensions",
    description: "Show file extensions in Explorer",
    path: "HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\Advanced",
    valueName: "HideFileExt",
    enabledValue: "0",
    disabledValue: "1",
    regType: "DWord",
    requiresAdmin: false,
  },
  {
    id: "disable-telemetry",
    label: "Disable Telemetry",
    description: "Set telemetry collection to Security level",
    path: "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\DataCollection",
    valueName: "AllowTelemetry",
    enabledValue: "0",
    disabledValue: null,
    regType: "DWord",
    requiresAdmin: true,
  },
  {
    id: "classic-context",
    label: "Classic Context Menu",
    description: "Restore Windows 10-style right-click context menu",
    path: "HKCU:\\Software\\Classes\\CLSID\\{86ca1aa0-34aa-4e8b-a509-50c905bae2a2}\\InprocServer32",
    valueName: "(Default)",
    enabledValue: "",
    disabledValue: null,
    regType: "String",
    requiresAdmin: false,
  },
  {
    id: "disable-cortana",
    label: "Disable Cortana",
    description: "Prevent Cortana from running",
    path: "HKLM:\\SOFTWARE\\Policies\\Microsoft\\Windows\\Windows Search",
    valueName: "AllowCortana",
    enabledValue: "0",
    disabledValue: null,
    regType: "DWord",
    requiresAdmin: true,
  },
];

// ─── Skeleton ───

function SkeletonRow() {
  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <div className="h-3.5 w-32 shimmer" />
      <div className="h-3 w-20 shimmer" />
      <div className="h-3 w-48 shimmer" />
    </div>
  );
}

function TreeSkeleton() {
  return (
    <div className="flex flex-col gap-1 p-2">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="flex items-center gap-2 py-1.5 px-2" style={{ paddingLeft: `${(i % 3) * 16 + 8}px` }}>
          <div className="h-3 w-3 shimmer rounded" />
          <div className="h-3 shimmer rounded" style={{ width: `${60 + Math.random() * 80}px` }} />
        </div>
      ))}
    </div>
  );
}

// ─── Type Badge ───

function TypeBadge({ regType }: { regType: string }) {
  const config: Record<string, { color: string; label: string }> = {
    String: { color: "border-blue-500/30 bg-blue-500/10 text-blue-400", label: "REG_SZ" },
    DWord: { color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400", label: "DWORD" },
    QWord: { color: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400", label: "QWORD" },
    Binary: { color: "border-orange-500/30 bg-orange-500/10 text-orange-400", label: "BINARY" },
    ExpandString: { color: "border-purple-500/30 bg-purple-500/10 text-purple-400", label: "EXPAND_SZ" },
    MultiString: { color: "border-pink-500/30 bg-pink-500/10 text-pink-400", label: "MULTI_SZ" },
  };
  const c = config[regType] || { color: "border-border bg-surface-hover text-text-tertiary", label: regType };
  return (
    <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${c.color}`}>
      {c.label}
    </span>
  );
}

// ─── Tree Node ───

interface TreeNodeData {
  key: RegistryKey;
  children: TreeNodeData[] | null;
  expanded: boolean;
  loading: boolean;
}

function findTreeNode(nodes: TreeNodeData[], path: string): TreeNodeData | null {
  for (const node of nodes) {
    if (node.key.path === path) return node;
    if (node.children) {
      const found = findTreeNode(node.children, path);
      if (found) return found;
    }
  }
  return null;
}

function updateTreeNode(
  nodes: TreeNodeData[],
  path: string,
  updater: (node: TreeNodeData) => TreeNodeData
): TreeNodeData[] {
  return nodes.map((node) => {
    if (node.key.path === path) {
      return updater(node);
    }
    if (node.children) {
      return { ...node, children: updateTreeNode(node.children, path, updater) };
    }
    return node;
  });
}

interface TreeNodeProps {
  node: TreeNodeData;
  depth: number;
  selectedPath: string | null;
  bookmarks: Set<string>;
  onSelect: (path: string) => void;
  onToggle: (path: string) => void;
  onBookmark: (path: string) => void;
}

function TreeNode({ node, depth, selectedPath, bookmarks, onSelect, onToggle, onBookmark }: TreeNodeProps) {
  const isSelected = selectedPath === node.key.path;
  const hasChildren = node.key.child_count > 0;

  return (
    <div>
      <div
        role="treeitem"
        tabIndex={0}
        aria-selected={isSelected}
        aria-expanded={hasChildren ? node.expanded : undefined}
        className={`flex items-center gap-1 py-1 px-1.5 rounded-md cursor-pointer transition-all duration-150 group
                     ${isSelected ? "bg-accent/15 text-accent" : "hover:bg-surface-hover text-text-primary"}`}
        style={{ paddingLeft: `${depth * 16 + 4}px` }}
        onClick={() => {
          onSelect(node.key.path);
          if (hasChildren) onToggle(node.key.path);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect(node.key.path);
            if (hasChildren) onToggle(node.key.path);
          } else if (e.key === "ArrowRight" && hasChildren && !node.expanded) {
            e.preventDefault();
            onToggle(node.key.path);
          } else if (e.key === "ArrowLeft" && hasChildren && node.expanded) {
            e.preventDefault();
            onToggle(node.key.path);
          }
        }}
      >
        {/* Expand/Collapse Arrow */}
        <div className="w-4 h-4 flex items-center justify-center shrink-0">
          {hasChildren ? (
            node.loading ? (
              <Loader2 className="w-3 h-3 text-text-tertiary animate-spin" />
            ) : node.expanded ? (
              <ChevronDown className="w-3 h-3 text-text-tertiary" />
            ) : (
              <ChevronRight className="w-3 h-3 text-text-tertiary" />
            )
          ) : (
            <span className="w-3" />
          )}
        </div>

        {/* Folder Icon */}
        {node.expanded ? (
          <FolderOpen className={`w-3.5 h-3.5 shrink-0 ${isSelected ? "text-accent" : "text-warning/60"}`} />
        ) : (
          <FolderClosed className={`w-3.5 h-3.5 shrink-0 ${isSelected ? "text-accent" : "text-warning/60"}`} />
        )}

        {/* Name */}
        <span className={`text-[11.5px] font-medium truncate min-w-0 ${isSelected ? "text-accent" : "text-text-primary"}`}>
          {node.key.name}
        </span>

        {/* Child count */}
        {node.key.child_count > 0 && (
          <span className="text-[9px] text-text-tertiary/40 ml-auto shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
            {node.key.child_count}
          </span>
        )}

        {/* Bookmark button */}
        <button
          type="button"
          aria-label={`${bookmarks.has(node.key.path) ? "Remove bookmark" : "Bookmark"} ${node.key.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onBookmark(node.key.path);
          }}
          className={`w-4 h-4 flex items-center justify-center shrink-0 rounded transition-all
                       ${bookmarks.has(node.key.path) ? "text-accent" : "text-text-tertiary/60 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-accent"}`}
        >
          {bookmarks.has(node.key.path) ? (
            <BookmarkCheck className="w-3 h-3" />
          ) : (
            <Bookmark className="w-3 h-3" />
          )}
        </button>
      </div>

      {/* Children */}
      {node.expanded && node.children && (
        <div role="group">
          {node.children.map((child) => (
            <TreeNode
              key={child.key.path}
              node={child}
              depth={depth + 1}
              selectedPath={selectedPath}
              bookmarks={bookmarks}
              onSelect={onSelect}
              onToggle={onToggle}
              onBookmark={onBookmark}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Edit Value Modal ───

interface EditModalProps {
  open: boolean;
  regValue: RegistryValue | null;
  onSave: (name: string, value: string, regType: string) => void;
  onCancel: () => void;
}

function EditValueModal({ open, regValue, onSave, onCancel }: EditModalProps) {
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [regType, setRegType] = useState("String");
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const titleId = useId();

  useDialogFocusTrap(dialogRef, open, {
    onClose: onCancel,
    initialFocusRef: textareaRef,
  });

  useEffect(() => {
    if (open && regValue) {
      setName(regValue.name);
      // For DWORD/QWORD, extract the decimal part from "0xABCD (12345)" format
      let editValue = regValue.data;
      if (regValue.reg_type === "DWord" || regValue.reg_type === "QWord") {
        const match = regValue.data.match(/\((\d+)\)/);
        if (match) editValue = match[1];
      }
      setValue(editValue);
      setRegType(regValue.reg_type);
    }
  }, [open, regValue]);

  if (!open) return null;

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
        className="glass-panel-strong w-[460px] p-5 flex flex-col gap-4 animate-slide-up"
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center w-10 h-10 rounded-full bg-accent/15">
              <Pencil className="w-5 h-5 text-accent" />
            </div>
            <h3 id={titleId} className="text-[14px] font-semibold text-text-primary/90">Edit Value</h3>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onCancel}
            className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">Name</label>
            <input
              type="text"
              aria-label="Value name"
              value={name}
              disabled
              className="glass-input h-8 px-3 text-[12px] font-mono opacity-60 cursor-not-allowed"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">Type</label>
            <div className="glass-input h-8 px-3 text-[12px] flex items-center opacity-60 cursor-not-allowed">
              <TypeBadge regType={regType} />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">Value</label>
            <textarea
              ref={textareaRef}
              aria-label="Registry value data"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              rows={regType === "MultiString" || regType === "Binary" ? 5 : 2}
              className="glass-input px-3 py-2 text-[12px] font-mono resize-y min-h-[40px]"
              placeholder={regType === "DWord" ? "Enter decimal value" : "Enter value"}
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onCancel} className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-surface text-text-secondary hover:bg-surface-hover transition-colors duration-200 border border-border">
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onSave(name, value, regType)}
            className="h-8 px-4 rounded-lg text-[12.5px] font-medium bg-accent/90 hover:bg-accent text-on-accent transition-colors duration-200 flex items-center gap-2"
          >
            <Check className="w-3.5 h-3.5" />
            Save Changes
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ───

export default function RegistryBrowser() {
  // Tree state
  const [treeData, setTreeData] = useState<TreeNodeData[]>([]);
  const treeDataRef = useRef<TreeNodeData[]>(treeData);
  treeDataRef.current = treeData;
  const [treeLoading, setTreeLoading] = useState(true);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const selectSeqRef = useRef(0);

  // Values state
  const [values, setValues] = useState<RegistryValue[]>([]);
  const [valuesLoading, setValuesLoading] = useState(false);

  // Edit mode
  const [editMode, setEditMode] = useState(false);
  const [editingValue, setEditingValue] = useState<RegistryValue | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RegistryValue | null>(null);
  const [, setSaving] = useState(false);

  // Search
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<RegistrySearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [showSearchResults, setShowSearchResults] = useState(false);
  const searchTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchDropdownRef = useRef<HTMLDivElement>(null);

  // Bookmarks
  const [bookmarks, setBookmarks] = useState<Set<string>>(() => {
    try {
      const saved = localStorage.getItem("registry-bookmarks");
      return saved ? new Set(JSON.parse(saved)) : new Set<string>();
    } catch {
      return new Set<string>();
    }
  });
  const [showBookmarks, setShowBookmarks] = useState(false);
  const bookmarksRef = useRef<HTMLDivElement>(null);

  // Local Registry Backups (captured before every edit/delete/tweak)
  const [backups, setBackups] = useState<RegistryBackupEntry[]>(() => {
    try {
      const saved = localStorage.getItem(REGISTRY_BACKUPS_KEY);
      return saved ? (JSON.parse(saved) as RegistryBackupEntry[]) : [];
    } catch {
      return [];
    }
  });
  const [showBackups, setShowBackups] = useState(false);
  const [confirmClearBackups, setConfirmClearBackups] = useState(false);
  const backupsRef = useRef<HTMLDivElement>(null);

  // Path bar
  const [pathInput, setPathInput] = useState("");
  const [pathEditing, setPathEditing] = useState(false);

  // Common tweaks
  const [tweaksExpanded, setTweaksExpanded] = useState(false);
  const [tweakStatuses, setTweakStatuses] = useState<Record<string, "applied" | "not_applied" | "unknown">>({});
  const [tweaksLoading, setTweaksLoading] = useState(false);
  const [busyTweakId, setBusyTweakId] = useState<string | null>(null);

  const { isAdmin, promptAdmin } = useAdmin();
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // ─── Fetch children for a path ───

  const fetchChildren = useCallback(async (path: string): Promise<TreeNodeData[]> => {
    try {
      const children = await api.config.getRegistryChildren(path);
      return children.map((k) => ({
        key: k,
        children: null,
        expanded: false,
        loading: false,
      }));
    } catch (err) {
      showToastRef.current(`Failed to load registry keys: ${err instanceof Error ? err.message : String(err)}`, "error");
      return [];
    }
  }, []);

  // ─── Initialize tree ───

  useEffect(() => {
    const init = async () => {
      setTreeLoading(true);
      const rootNodes: TreeNodeData[] = ROOT_KEYS.map((rk) => ({
        key: { name: rk.name, path: rk.path, child_count: 1 },
        children: null,
        expanded: false,
        loading: false,
      }));
      setTreeData(rootNodes);
      setTreeLoading(false);
    };
    init();
  }, []);

  // ─── Toggle expand/collapse ───

  const handleToggle = useCallback(
    async (path: string) => {
      const target = findTreeNode(treeDataRef.current, path);
      if (!target) return;

      if (target.expanded) {
        setTreeData((prev) => updateTreeNode(prev, path, (n) => ({ ...n, expanded: false })));
        return;
      }

      if (target.children !== null) {
        setTreeData((prev) => updateTreeNode(prev, path, (n) => ({ ...n, expanded: true })));
        return;
      }

      if (target.loading) return;

      setTreeData((prev) => updateTreeNode(prev, path, (n) => ({ ...n, loading: true })));
      const children = await fetchChildren(path);
      setTreeData((prev) =>
        updateTreeNode(prev, path, (n) => ({ ...n, children, expanded: true, loading: false }))
      );
    },
    [fetchChildren]
  );

  // ─── Select a key ───

  const handleSelect = useCallback(
    async (path: string) => {
      const seq = ++selectSeqRef.current;
      setSelectedPath(path);
      setPathInput(path);
      setValuesLoading(true);
      try {
        const vals = await api.config.getRegistryValues(path);
        if (seq !== selectSeqRef.current) return;
        // Sort: (Default) first, then alphabetical
        vals.sort((a, b) => {
          if (a.name === "(Default)") return -1;
          if (b.name === "(Default)") return 1;
          return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
        });
        setValues(vals);
      } catch (err) {
        if (seq !== selectSeqRef.current) return;
        showToastRef.current(`Failed to load values: ${err instanceof Error ? err.message : String(err)}`, "error");
        setValues([]);
      } finally {
        if (seq === selectSeqRef.current) {
          setValuesLoading(false);
        }
      }
    },
    []
  );

  // ─── Navigate to path (expand tree to it) ───

  const navigateToPath = useCallback(
    async (targetPath: string) => {
      // Normalize the path
      let normalized = targetPath.trim();
      // Convert backslashes if needed
      normalized = normalized.replace(/\//g, "\\");

      // Select the key
      await handleSelect(normalized);

      // Expand tree to this path
      const parts = normalized.split("\\");


      const expandPath = async (nodes: TreeNodeData[], pathParts: string[], depth: number): Promise<TreeNodeData[]> => {
        if (depth >= pathParts.length) return nodes;

        const currentTarget = pathParts.slice(0, depth + 1).join("\\");
        const result: TreeNodeData[] = [];

        for (const node of nodes) {
          if (node.key.path === currentTarget || (depth === 0 && node.key.path === pathParts[0])) {
            let children = node.children;
            if (children === null) {
              children = await fetchChildren(node.key.path);
            }
            if (depth < pathParts.length - 1) {
              children = await expandPath(children, pathParts, depth + 1);
            }
            result.push({ ...node, children, expanded: true, loading: false });
          } else {
            result.push(node);
          }
        }
        return result;
      };

      const updated = await expandPath(treeData, parts, 0);
      setTreeData(updated);
    },
    [handleSelect, fetchChildren, treeData]
  );

  // ─── Bookmark ───

  const toggleBookmark = useCallback((path: string) => {
    setBookmarks((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      localStorage.setItem("registry-bookmarks", JSON.stringify([...next]));
      return next;
    });
  }, []);

  // ─── Search ───

  const performSearch = useCallback(
    async (q: string) => {
      if (q.length < 2) {
        setSearchResults([]);
        setShowSearchResults(false);
        return;
      }

      setSearching(true);
      setShowSearchResults(true);
      try {
        // Determine root based on selected path or search all common roots
        const root = selectedPath?.startsWith("HKLM:")
          ? "HKEY_LOCAL_MACHINE"
          : selectedPath?.startsWith("HKCU:")
          ? "HKEY_CURRENT_USER"
          : "HKEY_CURRENT_USER";

        const results = await api.config.searchRegistry(root, q, 50);
        setSearchResults(results);
      } catch (err) {
        showToastRef.current(`Search failed: ${err instanceof Error ? err.message : String(err)}`, "error");
        setSearchResults([]);
      } finally {
        setSearching(false);
      }
    },
    [selectedPath]
  );

  const handleSearchChange = useCallback(
    (q: string) => {
      setSearchQuery(q);
      if (searchTimeoutRef.current) clearTimeout(searchTimeoutRef.current);
      if (q.length >= 2) {
        searchTimeoutRef.current = setTimeout(() => performSearch(q), 500);
      } else {
        setSearchResults([]);
        setShowSearchResults(false);
      }
    },
    [performSearch]
  );

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClick = (e: MouseEvent) => {
      if (searchDropdownRef.current && !searchDropdownRef.current.contains(e.target as Node)) {
        setShowSearchResults(false);
      }
      if (bookmarksRef.current && !bookmarksRef.current.contains(e.target as Node)) {
        setShowBookmarks(false);
      }
      if (backupsRef.current && !backupsRef.current.contains(e.target as Node)) {
        setShowBackups(false);
      }
    };
    document.addEventListener("mousedown", handleClick);
    return () => {
      document.removeEventListener("mousedown", handleClick);
      if (searchTimeoutRef.current) {
        clearTimeout(searchTimeoutRef.current);
      }
    };
  }, []);

  // ─── Backup Snapshot Helper ───

  const recordBackupSnapshot = useCallback(
    async (path: string, valueName: string, action: string, fallbackType = "String") => {
      let existing: RegistryValue | undefined;
      try {
        const currentVals = await api.config.getRegistryValues(path);
        existing = currentVals.find((v) => v.name === valueName);
      } catch {
        existing = undefined;
      }

      const entry: RegistryBackupEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: new Date().toISOString(),
        action,
        path,
        valueName,
        existed: Boolean(existing),
        previousData: existing
          ? normalizeRegistryEditableData(existing.data, existing.reg_type)
          : null,
        previousType: existing ? existing.reg_type : fallbackType,
      };

      setBackups((prev) => {
        const next = [entry, ...prev].slice(0, 50);
        try {
          localStorage.setItem(REGISTRY_BACKUPS_KEY, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
        return next;
      });
    },
    []
  );

  // ─── Edit handlers ───

  const handleEditSave = useCallback(
    async (name: string, value: string, regType: string) => {
      if (!selectedPath) return;

      if (selectedPath.startsWith("HKLM:") && !isAdmin) {
        promptAdmin();
        return;
      }

      setSaving(true);
      try {
        await recordBackupSnapshot(selectedPath, name, `Edited ${name}`, regType);
        const result = await api.config.setRegistryValue(
          selectedPath,
          name,
          value,
          regType
        );
        showToastRef.current(result || "Value saved successfully", "success");
        setEditingValue(null);
        // Refresh values
        await handleSelect(selectedPath);
      } catch (err) {
        showToastRef.current(`Failed to set value: ${err instanceof Error ? err.message : String(err)}`, "error");
      } finally {
        setSaving(false);
      }
    },
    [selectedPath, isAdmin, promptAdmin, handleSelect, recordBackupSnapshot]
  );

  const handleDelete = useCallback(async () => {
    if (!deleteTarget || !selectedPath) return;

    if (selectedPath.startsWith("HKLM:") && !isAdmin) {
      promptAdmin();
      setDeleteTarget(null);
      return;
    }

    try {
      await recordBackupSnapshot(selectedPath, deleteTarget.name, `Deleted ${deleteTarget.name}`, deleteTarget.reg_type);
      const result = await api.config.deleteRegistryValue(
        selectedPath,
        deleteTarget.name
      );
      showToastRef.current(result || "Value deleted successfully", "success");
      setDeleteTarget(null);
      await handleSelect(selectedPath);
    } catch (err) {
      showToastRef.current(`Failed to delete value: ${err instanceof Error ? err.message : String(err)}`, "error");
      setDeleteTarget(null);
    }
  }, [deleteTarget, selectedPath, isAdmin, promptAdmin, handleSelect, recordBackupSnapshot]);

  // ─── Path bar submit ───

  const handlePathSubmit = useCallback(() => {
    if (pathInput.trim()) {
      navigateToPath(pathInput.trim());
      setPathEditing(false);
    }
  }, [pathInput, navigateToPath]);

  // ─── Copy value ───

  const handleCopyValue = (v: RegistryValue) => {
    navigator.clipboard
      .writeText(v.data)
      .then(() => showToast(`Copied "${v.name}" value`, "info"))
      .catch(() => showToast("Failed to copy", "error"));
  };

  // ─── Common Tweaks Status ───

  const checkTweakStatuses = useCallback(async (silent = false) => {
    if (!silent) {
      setTweaksLoading(true);
    }
    try {
      const statuses: Record<string, "applied" | "not_applied" | "unknown"> = {};

      for (const tweak of COMMON_TWEAKS) {
        try {
          const vals = await api.config.getRegistryValues(tweak.path);
          const target = vals.find((v) => v.name === tweak.valueName);
          if (!target) {
            statuses[tweak.id] = "not_applied";
          } else {
            // Check if the value matches "applied" state
            if (tweak.regType === "DWord" || tweak.regType === "QWord") {
              const match = target.data.match(/\((\d+)\)/);
              const currentVal = match ? match[1] : target.data;
              statuses[tweak.id] = currentVal === tweak.enabledValue ? "applied" : "not_applied";
            } else {
              statuses[tweak.id] = target.data === tweak.enabledValue ? "applied" : "not_applied";
            }
          }
        } catch {
          statuses[tweak.id] = "unknown";
        }
      }

      setTweakStatuses(statuses);
    } finally {
      if (!silent) {
        setTweaksLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (tweaksExpanded && Object.keys(tweakStatuses).length === 0) {
      checkTweakStatuses();
    }
  }, [tweaksExpanded, tweakStatuses, checkTweakStatuses]);

  const applyTweak = useCallback(
    async (tweak: CommonTweak) => {
      if (!editMode) {
        showToastRef.current("Enable Edit Mode first to apply tweaks", "error");
        return;
      }

      if (tweak.requiresAdmin && !isAdmin) {
        promptAdmin();
        return;
      }

      setBusyTweakId(tweak.id);
      try {
        await recordBackupSnapshot(tweak.path, tweak.valueName, `Applied tweak: ${tweak.label}`, tweak.regType);
        const result = await api.config.setRegistryValue(
          tweak.path,
          tweak.valueName,
          tweak.enabledValue,
          tweak.regType
        );
        showToastRef.current(`${tweak.label}: Applied! ${result}`, "success");
        // Refresh status silently so tweak rows remain mounted and keep focus
        await checkTweakStatuses(true);
        // If we're looking at the relevant key, refresh values
        if (selectedPath === tweak.path) {
          await handleSelect(tweak.path);
        }
      } catch (err) {
        showToastRef.current(`Failed to apply ${tweak.label}: ${err instanceof Error ? err.message : String(err)}`, "error");
      } finally {
        setBusyTweakId(null);
      }
    },
    [editMode, isAdmin, promptAdmin, checkTweakStatuses, selectedPath, handleSelect, recordBackupSnapshot]
  );

  const revertTweak = useCallback(
    async (tweak: CommonTweak) => {
      if (!editMode) {
        showToastRef.current("Enable Edit Mode first to revert tweaks", "error");
        return;
      }

      if (tweak.requiresAdmin && !isAdmin) {
        promptAdmin();
        return;
      }

      setBusyTweakId(tweak.id);
      try {
        await recordBackupSnapshot(tweak.path, tweak.valueName, `Reverted tweak: ${tweak.label}`, tweak.regType);
        if (tweak.disabledValue !== null) {
          await api.config.setRegistryValue(
            tweak.path,
            tweak.valueName,
            tweak.disabledValue,
            tweak.regType
          );
        } else {
          await api.config.deleteRegistryValue(tweak.path, tweak.valueName);
        }
        showToastRef.current(`${tweak.label}: Reverted to Windows default`, "success");
        await checkTweakStatuses(true);
        if (selectedPath === tweak.path) {
          await handleSelect(tweak.path);
        }
      } catch (err) {
        showToastRef.current(`Failed to revert ${tweak.label}: ${err instanceof Error ? err.message : String(err)}`, "error");
      } finally {
        setBusyTweakId(null);
      }
    },
    [editMode, isAdmin, promptAdmin, checkTweakStatuses, selectedPath, handleSelect, recordBackupSnapshot]
  );

  const restoreBackupEntry = useCallback(
    async (entry: RegistryBackupEntry) => {
      if (!editMode) {
        showToastRef.current("Enable Edit Mode first to restore a registry backup", "error");
        return;
      }
      if (entry.path.startsWith("HKLM:") && !isAdmin) {
        promptAdmin();
        return;
      }
      try {
        if (entry.existed) {
          await api.config.setRegistryValue(
            entry.path,
            entry.valueName,
            entry.previousData ?? "",
            entry.previousType
          );
        } else {
          await api.config.deleteRegistryValue(entry.path, entry.valueName);
        }
        showToastRef.current(`Restored "${entry.valueName}" in ${entry.path}`, "success");
        if (tweaksExpanded) await checkTweakStatuses(true);
        if (selectedPath === entry.path) await handleSelect(entry.path);
      } catch (err) {
        showToastRef.current(
          `Failed to restore backup: ${err instanceof Error ? err.message : String(err)}`,
          "error"
        );
      }
    },
    [editMode, isAdmin, promptAdmin, tweaksExpanded, checkTweakStatuses, selectedPath, handleSelect]
  );

  const exportBackupAsReg = useCallback(
    (entry: RegistryBackupEntry) => {
      try {
        const content = formatRegFileContent(entry);
        const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `registry-backup-${entry.valueName.replace(/[^a-zA-Z0-9_-]/g, "_")}.reg`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        showToastRef.current(`Exported .reg backup for "${entry.valueName}"`, "info");
      } catch {
        showToastRef.current("Failed to export .reg file", "error");
      }
    },
    []
  );

  // ─── Render ───

  return (
    <div className="flex flex-col gap-3 h-full animate-fade-in">
      {/* Edit Mode Warning Banner */}
      {editMode && (
        <div className="flex items-start gap-3 p-3 rounded-lg border border-danger/40 bg-danger/10 animate-fade-in">
          <AlertTriangle className="w-5 h-5 text-danger shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <p className="text-[12px] font-semibold text-danger">
              ⚠️ WARNING: Editing the Windows Registry can cause serious system problems.
            </p>
            <p className="text-[11px] text-danger/70 mt-0.5">
              Incorrect changes may prevent Windows from starting. Only modify values if you understand the consequences.
              A backup is created before each edit.
            </p>
          </div>
          <button
            onClick={() => setEditMode(false)}
            className="flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11px] font-medium
                       border border-danger/30 bg-danger/10 text-danger hover:bg-danger/20 transition-all shrink-0"
          >
            <X className="w-3 h-3" />
            Disable
          </button>
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Stats */}
        <div className="flex items-center gap-2">
          <Database className="w-3.5 h-3.5 text-accent/60" />
          <span className="text-[12px] text-text-secondary font-medium">Registry Browser</span>
        </div>

        <div className="w-px h-6 bg-surface-hover mx-1" />

        {/* Edit Mode Toggle */}
        <button
          onClick={() => setEditMode(!editMode)}
          className={`flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-medium
                      transition-all duration-200 border
                      ${editMode
                        ? "border-danger/30 bg-danger/15 text-danger"
                        : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                      }`}
        >
          {editMode ? <ToggleRight className="w-3.5 h-3.5" /> : <ToggleLeft className="w-3.5 h-3.5" />}
          {editMode ? "Edit Mode ON" : "Enable Edit Mode"}
        </button>

        {/* Bookmarks */}
        <div className="relative" ref={bookmarksRef}>
          <button
            type="button"
            aria-label="Registry bookmarks"
            aria-expanded={showBookmarks}
            onClick={() => setShowBookmarks(!showBookmarks)}
            className={`flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                        transition-all duration-200 border
                        ${showBookmarks
                          ? "border-accent/30 bg-accent/15 text-accent"
                          : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                        }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            {bookmarks.size > 0 && (
              <span className="text-[10px] text-text-tertiary">{bookmarks.size}</span>
            )}
          </button>

          {showBookmarks && bookmarks.size > 0 && (
            <div className="absolute left-0 top-full mt-1 z-50 w-80 glass-panel-strong p-2 animate-fade-in max-h-64 overflow-y-auto">
              <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em] mb-2 px-2">
                Bookmarks
              </h2>
              {[...bookmarks].map((bm) => (
                <div
                  key={bm}
                  className="w-full flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-surface-hover transition-all duration-150"
                >
                  <button
                    type="button"
                    onClick={() => {
                      navigateToPath(bm);
                      setShowBookmarks(false);
                    }}
                    className="flex-1 min-w-0 flex items-center gap-2 px-1 py-1 rounded text-left"
                  >
                    <FolderClosed className="w-3.5 h-3.5 text-warning/80 shrink-0" />
                    <span className="text-[11px] text-text-primary font-mono truncate">{bm}</span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove bookmark ${bm}`}
                    onClick={() => toggleBookmark(bm)}
                    className="shrink-0 w-5 h-5 flex items-center justify-center rounded
                               text-text-tertiary hover:text-danger hover:bg-danger/10 transition-all"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Backup History Drawer */}
        <div className="relative" ref={backupsRef}>
          <button
            type="button"
            aria-label="Registry backup history"
            aria-expanded={showBackups}
            onClick={() => setShowBackups(!showBackups)}
            className={`flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-medium
                        transition-all duration-200 border
                        ${showBackups
                          ? "border-accent/30 bg-accent/15 text-accent"
                          : "border-border bg-surface text-text-secondary hover:text-text-primary hover:bg-surface-hover"
                        }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Backups</span>
            {backups.length > 0 && (
              <span className="text-[10px] text-text-tertiary tabular-nums">{backups.length}</span>
            )}
          </button>

          {showBackups && (
            <div className="absolute left-0 top-full mt-1 z-50 w-[400px] glass-panel-strong p-3 animate-fade-in max-h-80 overflow-y-auto">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
                  Local Edit Backups
                </h2>
                {backups.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearBackups(true)}
                    className="text-[10px] text-text-tertiary hover:text-danger transition-colors"
                  >
                    Clear history
                  </button>
                )}
              </div>
              {backups.length === 0 ? (
                <p className="text-[11.5px] text-text-tertiary py-3 text-center">
                  Snapshots are recorded automatically before every registry edit, deletion, or tweak.
                </p>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {backups.map((b) => (
                    <div
                      key={b.id}
                      className="flex flex-col gap-1 p-2 rounded-lg bg-surface border border-border"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-text-primary truncate">
                          {b.action}
                        </span>
                        <span className="text-[10.5px] text-text-tertiary font-mono shrink-0">
                          {new Date(b.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                      </div>
                      <span className="text-[10px] text-text-tertiary font-mono truncate">
                        {b.path} → {b.valueName}
                      </span>
                      <div className="flex items-center justify-between gap-2 mt-1">
                        <span className="text-[10px] text-text-secondary font-mono truncate">
                          Prior: {b.existed ? `${b.previousData || "(empty)"} (${b.previousType})` : "(did not exist)"}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => exportBackupAsReg(b)}
                            className="flex items-center gap-1 h-6 px-2 rounded text-[10px] font-medium
                                       border border-border bg-surface-hover text-text-secondary hover:text-text-primary transition-all"
                            title="Export as .reg file"
                          >
                            <Download className="w-2.5 h-2.5" />
                            .reg
                          </button>
                          <button
                            type="button"
                            disabled={!editMode}
                            onClick={() => restoreBackupEntry(b)}
                            className="flex items-center gap-1 h-6 px-2 rounded text-[10px] font-medium
                                       border border-accent/25 bg-accent/10 text-accent hover:bg-accent/20
                                       disabled:opacity-40 disabled:cursor-not-allowed transition-all"
                            title={editMode ? "Restore prior value" : "Enable Edit Mode to restore"}
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Restore
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex-1" />

        {!isAdmin && (
          <div className="flex items-center gap-1.5">
            <Lock className="w-3 h-3 text-warning/80" />
            <span className="text-[11px] text-warning/85">HKLM edits need admin</span>
          </div>
        )}

        {/* Search */}
        <div className="relative" ref={searchDropdownRef}>
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
          {searching && (
            <Loader2 className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary animate-spin" />
          )}
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => handleSearchChange(e.target.value)}
            onFocus={() => searchResults.length > 0 && setShowSearchResults(true)}
            placeholder="Search registry..."
            className="glass-input h-8 pl-8 pr-8 text-[12px] w-56"
          />

          {/* Search Results Dropdown */}
          {showSearchResults && searchResults.length > 0 && (
            <div className="absolute right-0 top-full mt-1 z-50 w-[420px] glass-panel-strong max-h-72 overflow-y-auto animate-fade-in">
              <div className="p-2">
                <span className="text-[10px] text-text-tertiary px-2">
                  {searchResults.length} result{searchResults.length !== 1 ? "s" : ""}
                </span>
              </div>
              {searchResults.map((r, i) => (
                <button
                  key={i}
                  onClick={() => {
                    navigateToPath(r.path);
                    setShowSearchResults(false);
                    setSearchQuery("");
                  }}
                  className="w-full flex flex-col gap-0.5 px-3 py-2 text-left
                             hover:bg-surface-hover transition-all duration-100 border-b border-border last:border-b-0"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border
                                  ${r.match_type === "key"
                                    ? "border-warning/30 bg-warning/10 text-warning"
                                    : "border-accent/30 bg-accent/10 text-accent"
                                  }`}
                    >
                      {r.match_type === "key" ? "KEY" : "VALUE"}
                    </span>
                    <span className="text-[11px] font-medium text-text-primary truncate">{r.name}</span>
                  </div>
                  <span className="text-[10px] text-text-tertiary font-mono truncate">{r.path}</span>
                  {r.value && (
                    <span className="text-[10px] text-text-tertiary truncate">= {r.value}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Path Bar */}
      <div className="glass-panel p-2 flex items-center gap-2">
        <FolderClosed className="w-3.5 h-3.5 text-warning/60 shrink-0" />
        {pathEditing ? (
          <input
            type="text"
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handlePathSubmit();
              if (e.key === "Escape") setPathEditing(false);
            }}
            onBlur={() => setPathEditing(false)}
            autoFocus
            className="glass-input h-7 px-2 text-[11px] font-mono flex-1"
            placeholder="Enter registry path, e.g. HKCU:\Software\Microsoft"
          />
        ) : (
          <button
            onClick={() => setPathEditing(true)}
            className="flex-1 text-left text-[11px] font-mono text-text-secondary hover:text-text-primary transition-colors truncate"
          >
            {selectedPath || "Click to enter a registry path..."}
          </button>
        )}
        {selectedPath && (
          <button
            type="button"
            aria-label="Copy registry path"
            title="Copy registry path"
            onClick={() => navigator.clipboard.writeText(selectedPath).then(() => showToast("Path copied", "info"))}
            className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary hover:text-accent hover:bg-accent/10 transition-all"
          >
            <Copy className="w-3 h-3" />
          </button>
        )}
      </div>

      {/* Main Content: Split Pane */}
      <div className="flex gap-3 flex-1 min-h-0">
        {/* Left Pane: Tree */}
        <div className="w-[300px] shrink-0 glass-panel flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-3 h-8 border-b border-border bg-surface shrink-0">
            <h2 className="text-[10px] font-semibold text-text-tertiary uppercase tracking-wider">
              Keys
            </h2>
            <button
              type="button"
              aria-label="Reset registry tree"
              title="Reset registry tree"
              onClick={async () => {
                setTreeLoading(true);
                const rootNodes: TreeNodeData[] = ROOT_KEYS.map((rk) => ({
                  key: { name: rk.name, path: rk.path, child_count: 1 },
                  children: null,
                  expanded: false,
                  loading: false,
                }));
                setTreeData(rootNodes);
                setTreeLoading(false);
                setSelectedPath(null);
                setValues([]);
              }}
              className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary
                         hover:text-text-secondary hover:bg-surface-hover transition-all"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>

          <div role="tree" aria-label="Registry keys" className="flex-1 overflow-y-auto p-1.5 min-h-0">
            {treeLoading ? (
              <TreeSkeleton />
            ) : (
              treeData.map((node) => (
                <TreeNode
                  key={node.key.path}
                  node={node}
                  depth={0}
                  selectedPath={selectedPath}
                  bookmarks={bookmarks}
                  onSelect={handleSelect}
                  onToggle={handleToggle}
                  onBookmark={toggleBookmark}
                />
              ))
            )}
          </div>
        </div>

        {/* Right Pane: Values + Tweaks */}
        <div className="flex-1 flex flex-col gap-3 min-w-0 min-h-0">
          {/* Values Panel */}
          <div className="glass-panel flex-1 flex flex-col overflow-hidden min-h-0">
            <div className="flex items-center gap-3 px-4 h-9 border-b border-border bg-surface text-[10px] font-semibold text-text-tertiary uppercase tracking-wider shrink-0">
              <div className="w-[180px] shrink-0">Name</div>
              <div className="w-20 shrink-0 text-center">Type</div>
              <div className="flex-1 min-w-0">Data</div>
              {editMode && <div className="w-[4.5rem] shrink-0" />}
            </div>

            <div className="flex-1 overflow-y-auto min-h-0">
              {!selectedPath ? (
                <div className="flex flex-col items-center justify-center h-40 gap-3">
                  <Database className="w-8 h-8 text-text-tertiary/30" />
                  <p className="text-[13px] text-text-tertiary">Select a key to view its values</p>
                </div>
              ) : valuesLoading ? (
                Array.from({ length: 5 }).map((_, i) => <SkeletonRow key={i} />)
              ) : values.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-40 gap-3">
                  <Database className="w-8 h-8 text-text-tertiary/30" />
                  <p className="text-[13px] text-text-tertiary">No values in this key</p>
                </div>
              ) : (
                values.map((v) => (
                  <div
                    key={v.name}
                    className="flex items-start gap-3 px-4 py-2.5 border-b border-border
                               hover:bg-surface transition-all duration-150 group"
                  >
                    {/* Name */}
                    <div className="w-[180px] shrink-0 pt-0.5">
                      <span className={`text-[12px] font-semibold font-mono break-all ${v.name === "(Default)" ? "text-text-tertiary italic" : "text-accent/80"}`}>
                        {v.name}
                      </span>
                    </div>

                    {/* Type */}
                    <div className="w-20 shrink-0 flex justify-center pt-0.5">
                      <TypeBadge regType={v.reg_type} />
                    </div>

                    {/* Data */}
                    <div className="flex-1 min-w-0 pt-0.5">
                      <span
                        className="text-[11px] font-mono text-text-primary/90 break-all line-clamp-3"
                        title={v.data}
                      >
                        {v.data || <span className="text-text-tertiary italic">empty</span>}
                      </span>
                    </div>

                    {/* Actions */}
                    <div className={`shrink-0 flex items-center gap-0.5 pt-0.5 ${editMode ? "w-[4.5rem]" : ""}`}>
                      {/* Copy (visible on hover or keyboard focus) */}
                      <button
                        type="button"
                        aria-label={`Copy value for ${v.name}`}
                        onClick={() => handleCopyValue(v)}
                        className="flex items-center justify-center w-7 h-7 rounded-md
                                   text-text-tertiary hover:text-accent hover:bg-accent/10
                                   transition-all duration-200 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        title="Copy value"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      {/* Edit & Delete (only in edit mode) */}
                      {editMode && (
                        <>
                          <button
                            type="button"
                            aria-label={`Edit ${v.name}`}
                            onClick={() => setEditingValue(v)}
                            className="flex items-center justify-center w-7 h-7 rounded-md
                                       text-text-tertiary hover:text-accent hover:bg-accent/10
                                       transition-all duration-200"
                            title="Edit value"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${v.name}`}
                            onClick={() => setDeleteTarget(v)}
                            className="flex items-center justify-center w-7 h-7 rounded-md
                                       text-text-tertiary hover:text-danger hover:bg-danger/10
                                       transition-all duration-200"
                            title="Delete value"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Common Tweaks Section */}
          <div className="glass-panel overflow-hidden">
            <button
              onClick={() => setTweaksExpanded(!tweaksExpanded)}
              className="w-full flex items-center gap-2 px-4 py-2.5 hover:bg-surface-hover transition-all"
            >
              {tweaksExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-text-tertiary" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-text-tertiary" />
              )}
              <Wrench className="w-3.5 h-3.5 text-accent/60" />
              <h2 className="text-[11px] font-semibold text-text-tertiary uppercase tracking-[0.12em]">
                Common Tweaks
              </h2>
              <span className="text-[10px] text-text-tertiary/50 ml-1">{COMMON_TWEAKS.length}</span>
              {!editMode && tweaksExpanded && (
                <span className="text-[10px] text-warning/50 ml-auto">Enable Edit Mode to apply</span>
              )}
            </button>

            {tweaksExpanded && (
              <div className="border-t border-border">
                {tweaksLoading ? (
                  <div className="p-4 flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 text-text-tertiary animate-spin" />
                    <span className="text-[11px] text-text-tertiary">Checking statuses...</span>
                  </div>
                ) : (
                  COMMON_TWEAKS.map((tweak) => {
                    const status = tweakStatuses[tweak.id] || "unknown";
                    const isBusy = busyTweakId === tweak.id;
                    return (
                      <div
                        key={tweak.id}
                        className="flex items-center gap-3 px-4 py-2.5 border-b border-border last:border-b-0
                                   hover:bg-surface-hover transition-all"
                      >
                        {/* Info */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] font-medium text-text-primary">{tweak.label}</span>
                            {tweak.requiresAdmin && (
                              <Lock className="w-3 h-3 text-warning/50" />
                            )}
                          </div>
                          <p className="text-[11px] text-text-tertiary mt-0.5">{tweak.description}</p>
                          <p className="text-[10.5px] text-text-tertiary/60 font-mono mt-0.5 truncate">
                            {tweak.path} → {tweak.valueName}
                          </p>
                        </div>

                        {/* Status badge */}
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-bold
                                      ${status === "applied"
                                        ? "bg-success/15 text-success border border-success/30"
                                        : status === "not_applied"
                                        ? "bg-surface-hover text-text-tertiary border border-border"
                                        : "bg-surface-hover text-text-tertiary/50 border border-border"
                                      }`}
                        >
                          {status === "applied" ? "Applied" : status === "not_applied" ? "Not Applied" : "Unknown"}
                        </span>

                        {/* Apply / Revert button */}
                        {status === "applied" ? (
                          <button
                            type="button"
                            onClick={() => revertTweak(tweak)}
                            disabled={!editMode || isBusy}
                            className={`flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11px] font-medium
                                        transition-all duration-200 border disabled:opacity-50 disabled:cursor-not-allowed
                                        ${editMode && !isBusy
                                          ? "border-warning/30 bg-warning/10 text-warning hover:bg-warning/20"
                                          : "border-border bg-surface text-text-tertiary/50 cursor-not-allowed"
                                        }`}
                            title={editMode ? "Revert to Windows default" : "Enable Edit Mode to revert"}
                          >
                            <RotateCcw className="w-3 h-3" />
                            Revert
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => applyTweak(tweak)}
                            disabled={!editMode || isBusy}
                            className={`flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11px] font-medium
                                        transition-all duration-200 border disabled:opacity-50 disabled:cursor-not-allowed
                                        ${editMode && !isBusy
                                          ? "border-accent/20 bg-accent/10 text-accent hover:bg-accent/20"
                                          : "border-border bg-surface text-text-tertiary/50 cursor-not-allowed"
                                        }`}
                          >
                            <Check className="w-3 h-3" />
                            Apply
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      <EditValueModal
        open={editingValue !== null}
        regValue={editingValue}
        onSave={handleEditSave}
        onCancel={() => setEditingValue(null)}
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete Registry Value"
        message={`Are you sure you want to delete "${deleteTarget?.name}" from ${selectedPath}? A backup will be created before deletion.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Clear Backup History Confirmation */}
      <ConfirmDialog
        open={confirmClearBackups}
        title="Clear Registry Backup History"
        message={`Are you sure you want to clear all ${backups.length} saved registry backup snapshot${backups.length === 1 ? "" : "s"}? This removes your one-click rollback history.`}
        confirmLabel="Clear History"
        variant="danger"
        onConfirm={() => {
          setBackups([]);
          try {
            localStorage.removeItem(REGISTRY_BACKUPS_KEY);
          } catch {
            // Ignore storage errors
          }
          setConfirmClearBackups(false);
        }}
        onCancel={() => setConfirmClearBackups(false)}
      />
    </div>
  );
}
