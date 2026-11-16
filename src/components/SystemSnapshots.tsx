import { useState, useEffect, useCallback, useRef } from "react";
import { api } from "../api";
import {
  Camera,
  RefreshCw,
  Trash2,
  GitCompareArrows,
  Plus,
  Minus,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Clock,
  Package,
  Cog,
  Cpu,
  Terminal,
  Variable,
  Loader2,
  X,
  Check,
  Layers,
  Sparkles,
  BarChart3,
  ArrowLeftRight,
} from "lucide-react";
import type {
  SnapshotSummary,
  SnapshotDiff,
} from "../types";
import { useToast } from "./ToastProvider";
import { usePageVisible } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import ConfirmDialog from "./ConfirmDialog";

/* ─── Helpers ─── */

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

function timeAgo(iso: string): string {
  try {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return "Yesterday";
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    return months === 1 ? "1 month ago" : `${months} months ago`;
  } catch {
    return "";
  }
}

/* ─── Count Badge ─── */

const CATEGORY_META: Record<string, { icon: React.ReactNode; label: string; color: string }> = {
  programs:      { icon: <Package className="w-3 h-3" />,  label: "Programs",     color: "text-accent" },
  services:      { icon: <Cog className="w-3 h-3" />,      label: "Services",     color: "text-purple-400" },
  startup_items: { icon: <Terminal className="w-3 h-3" />,  label: "Startup",      color: "text-amber-400" },
  drivers:       { icon: <Cpu className="w-3 h-3" />,      label: "Drivers",      color: "text-emerald-400" },
  env_vars:      { icon: <Variable className="w-3 h-3" />, label: "Env Vars",     color: "text-sky-400" },
};

function CountBadge({ category, count }: { category: string; count: number }) {
  const meta = CATEGORY_META[category];
  if (!meta) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5
                   rounded-md bg-surface border border-border ${meta.color}`}
    >
      {meta.icon}
      {count}
    </span>
  );
}

/* ─── Diff Category Helpers ─── */

type DiffCategory = "programs" | "services" | "startup" | "drivers" | "env_vars";

interface CategoryDiffInfo {
  key: DiffCategory;
  label: string;
  icon: React.ReactNode;
  color: string;
  added: number;
  removed: number;
  changed: number;
}

function getDiffCategories(diff: SnapshotDiff): CategoryDiffInfo[] {
  return [
    {
      key: "programs",
      label: "Programs",
      icon: <Package className="w-4 h-4" />,
      color: "text-accent",
      added: diff.programs_added.length,
      removed: diff.programs_removed.length,
      changed: diff.programs_changed.length,
    },
    {
      key: "services",
      label: "Services",
      icon: <Cog className="w-4 h-4" />,
      color: "text-purple-400",
      added: diff.services_added.length,
      removed: diff.services_removed.length,
      changed: diff.services_changed.length,
    },
    {
      key: "startup",
      label: "Startup Items",
      icon: <Terminal className="w-4 h-4" />,
      color: "text-amber-400",
      added: diff.startup_added.length,
      removed: diff.startup_removed.length,
      changed: diff.startup_changed.length,
    },
    {
      key: "drivers",
      label: "Drivers",
      icon: <Cpu className="w-4 h-4" />,
      color: "text-emerald-400",
      added: diff.drivers_added.length,
      removed: diff.drivers_removed.length,
      changed: diff.drivers_changed.length,
    },
    {
      key: "env_vars",
      label: "Environment Variables",
      icon: <Variable className="w-4 h-4" />,
      color: "text-sky-400",
      added: diff.env_vars_added.length,
      removed: diff.env_vars_removed.length,
      changed: diff.env_vars_changed.length,
    },
  ];
}

/* ─── Diff Section Sub-Components ─── */

function DiffBadge({
  type,
  count,
}: {
  type: "added" | "removed" | "changed";
  count: number;
}) {
  if (count === 0) return null;
  const styles = {
    added:   "bg-success/10 text-success border-success/20",
    removed: "bg-danger/10 text-danger border-danger/20",
    changed: "bg-warning/10 text-warning border-warning/20",
  };
  const icons = {
    added:   <Plus className="w-2.5 h-2.5" />,
    removed: <Minus className="w-2.5 h-2.5" />,
    changed: <ArrowLeftRight className="w-2.5 h-2.5" />,
  };
  const labels = { added: "added", removed: "removed", changed: "changed" };
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5
                   rounded-md border ${styles[type]}`}
    >
      {icons[type]} {count} {labels[type]}
    </span>
  );
}

/* Generic row renderers */

function InspectDiffButton({ onClick, label = "Inspect →" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-[11px] font-medium text-accent hover:underline shrink-0 self-center ml-2"
    >
      {label}
    </button>
  );
}

function AddedRow({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-success/5 border border-success/10">
      <Plus className="w-3.5 h-3.5 text-success mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">{children}</div>
      {action}
    </div>
  );
}

function RemovedRow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-danger/5 border border-danger/10">
      <Minus className="w-3.5 h-3.5 text-danger mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  );
}

function ChangedRow({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2 px-3 py-2 rounded-lg bg-warning/5 border border-warning/10">
      <ArrowLeftRight className="w-3.5 h-3.5 text-warning mt-0.5 shrink-0" />
      <div className="flex-1 min-w-0">{children}</div>
      {action}
    </div>
  );
}

function FieldChange({ label, before, after }: { label: string; before: string; after: string }) {
  if (before === after) return null;
  return (
    <div className="flex items-center gap-1.5 text-[11px] mt-0.5 flex-wrap">
      <span className="text-text-tertiary">{label}:</span>
      <span className="text-danger/80 line-through">{before || "(empty)"}</span>
      <ArrowRight className="w-2.5 h-2.5 text-text-tertiary" />
      <span className="text-success/80">{after || "(empty)"}</span>
    </div>
  );
}

/* ─── Programs Diff ─── */

function ProgramsDiffSection({ diff }: { diff: SnapshotDiff }) {
  const { navigateWithIntent } = useNavigationIntent();
  return (
    <div className="flex flex-col gap-1.5">
      {diff.programs_added.map((p, i) => (
        <AddedRow
          key={`a-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("programs", { query: p.name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{p.name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">{p.version}</span>
          {p.publisher && <span className="text-[11px] text-text-tertiary ml-1">· {p.publisher}</span>}
        </AddedRow>
      ))}
      {diff.programs_removed.map((p, i) => (
        <RemovedRow key={`r-${i}`}>
          <span className="text-[12px] font-medium text-text-primary">{p.name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">{p.version}</span>
          {p.publisher && <span className="text-[11px] text-text-tertiary ml-1">· {p.publisher}</span>}
        </RemovedRow>
      ))}
      {diff.programs_changed.map((c, i) => (
        <ChangedRow
          key={`c-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("programs", { query: c.after.name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{c.after.name}</span>
          <FieldChange label="Version" before={c.before.version} after={c.after.version} />
          <FieldChange label="Publisher" before={c.before.publisher} after={c.after.publisher} />
        </ChangedRow>
      ))}
    </div>
  );
}

/* ─── Services Diff ─── */

function ServicesDiffSection({ diff }: { diff: SnapshotDiff }) {
  const { navigateWithIntent } = useNavigationIntent();
  return (
    <div className="flex flex-col gap-1.5">
      {diff.services_added.map((s, i) => (
        <AddedRow
          key={`a-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("services", { query: s.display_name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{s.display_name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">{s.status} · {s.start_type}</span>
        </AddedRow>
      ))}
      {diff.services_removed.map((s, i) => (
        <RemovedRow key={`r-${i}`}>
          <span className="text-[12px] font-medium text-text-primary">{s.display_name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">{s.status} · {s.start_type}</span>
        </RemovedRow>
      ))}
      {diff.services_changed.map((c, i) => (
        <ChangedRow
          key={`c-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("services", { query: c.after.display_name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{c.after.display_name}</span>
          <FieldChange label="Status" before={c.before.status} after={c.after.status} />
          <FieldChange label="Start Type" before={c.before.start_type} after={c.after.start_type} />
        </ChangedRow>
      ))}
    </div>
  );
}

/* ─── Startup Diff ─── */

function StartupDiffSection({ diff }: { diff: SnapshotDiff }) {
  const { navigateWithIntent } = useNavigationIntent();
  return (
    <div className="flex flex-col gap-1.5">
      {diff.startup_added.map((s, i) => (
        <AddedRow
          key={`a-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("startup", { query: s.name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{s.name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">{s.enabled ? "Enabled" : "Disabled"}</span>
        </AddedRow>
      ))}
      {diff.startup_removed.map((s, i) => (
        <RemovedRow key={`r-${i}`}>
          <span className="text-[12px] font-medium text-text-primary">{s.name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">{s.location}</span>
        </RemovedRow>
      ))}
      {diff.startup_changed.map((c, i) => (
        <ChangedRow
          key={`c-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("startup", { query: c.after.name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{c.after.name}</span>
          <FieldChange label="Command" before={c.before.command} after={c.after.command} />
          <FieldChange
            label="Enabled"
            before={c.before.enabled ? "Yes" : "No"}
            after={c.after.enabled ? "Yes" : "No"}
          />
        </ChangedRow>
      ))}
    </div>
  );
}

/* ─── Drivers Diff ─── */

function DriversDiffSection({ diff }: { diff: SnapshotDiff }) {
  const { navigateWithIntent } = useNavigationIntent();
  return (
    <div className="flex flex-col gap-1.5">
      {diff.drivers_added.map((d, i) => (
        <AddedRow
          key={`a-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("drivers", { query: d.name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{d.name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">v{d.version}</span>
          {d.provider && <span className="text-[11px] text-text-tertiary ml-1">· {d.provider}</span>}
        </AddedRow>
      ))}
      {diff.drivers_removed.map((d, i) => (
        <RemovedRow key={`r-${i}`}>
          <span className="text-[12px] font-medium text-text-primary">{d.name}</span>
          <span className="text-[11px] text-text-tertiary ml-2">v{d.version}</span>
        </RemovedRow>
      ))}
      {diff.drivers_changed.map((c, i) => (
        <ChangedRow
          key={`c-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("drivers", { query: c.after.name })} />}
        >
          <span className="text-[12px] font-medium text-text-primary">{c.after.name}</span>
          <FieldChange label="Version" before={c.before.version} after={c.after.version} />
          <FieldChange label="Provider" before={c.before.provider} after={c.after.provider} />
        </ChangedRow>
      ))}
    </div>
  );
}

/* ─── Env Vars Diff ─── */

function EnvVarsDiffSection({ diff }: { diff: SnapshotDiff }) {
  const { navigateWithIntent } = useNavigationIntent();
  return (
    <div className="flex flex-col gap-1.5">
      {diff.env_vars_added.map((e, i) => (
        <AddedRow
          key={`a-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("envvars", { query: e.name })} />}
        >
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-medium text-text-primary">{e.name}</span>
            <span className="text-[10px] text-text-tertiary px-1 py-0.5 rounded bg-surface border border-border">
              {e.scope}
            </span>
          </div>
          <div className="text-[11px] text-text-tertiary mt-0.5 truncate max-w-[600px]">{e.value}</div>
        </AddedRow>
      ))}
      {diff.env_vars_removed.map((e, i) => (
        <RemovedRow key={`r-${i}`}>
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-medium text-text-primary">{e.name}</span>
            <span className="text-[10px] text-text-tertiary px-1 py-0.5 rounded bg-surface border border-border">
              {e.scope}
            </span>
          </div>
        </RemovedRow>
      ))}
      {diff.env_vars_changed.map((c, i) => (
        <ChangedRow
          key={`c-${i}`}
          action={<InspectDiffButton onClick={() => navigateWithIntent("envvars", { query: c.after.name })} />}
        >
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-medium text-text-primary">{c.after.name}</span>
            <span className="text-[10px] text-text-tertiary px-1 py-0.5 rounded bg-surface border border-border">
              {c.after.scope}
            </span>
          </div>
          <FieldChange label="Value" before={c.before.value} after={c.after.value} />
        </ChangedRow>
      ))}
    </div>
  );
}

/* ─── Collapsible Diff Section ─── */

function DiffSection({
  info,
  diff,
}: {
  info: CategoryDiffInfo;
  diff: SnapshotDiff;
}) {
  const total = info.added + info.removed + info.changed;
  const [open, setOpen] = useState(total > 0);

  if (total === 0) return null;

  const SectionRenderer: Record<DiffCategory, React.FC<{ diff: SnapshotDiff }>> = {
    programs: ProgramsDiffSection,
    services: ServicesDiffSection,
    startup:  StartupDiffSection,
    drivers:  DriversDiffSection,
    env_vars: EnvVarsDiffSection,
  };

  const Renderer = SectionRenderer[info.key];

  return (
    <div className="glass-panel overflow-hidden transition-all duration-300">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-surface-hover/50 transition-colors duration-200"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-text-tertiary transition-transform duration-200" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-text-tertiary transition-transform duration-200" />
        )}
        <span className={`${info.color}`}>{info.icon}</span>
        <span className="text-[13px] font-semibold text-text-primary flex-1 text-left">
          {info.label}
        </span>
        <div className="flex items-center gap-1.5">
          <DiffBadge type="added" count={info.added} />
          <DiffBadge type="removed" count={info.removed} />
          <DiffBadge type="changed" count={info.changed} />
        </div>
      </button>
      {open && (
        <div className="px-4 pb-3 animate-fade-in">
          <Renderer diff={diff} />
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════
   ═══  Main Component
   ═══════════════════════════════════════════════ */

export default function SystemSnapshots() {
  /* ─── State ─── */
  const [snapshots, setSnapshots] = useState<SnapshotSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [snapshotLabel, setSnapshotLabel] = useState("");
  const [showNewForm, setShowNewForm] = useState(false);
  const [taking, setTaking] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [deleteConfirm, setDeleteConfirm] = useState<SnapshotSummary | null>(null);
  const [diff, setDiff] = useState<SnapshotDiff | null>(null);
  const [comparing, setComparing] = useState(false);

  const isVisible = usePageVisible("snapshots");
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  /* ─── Fetch ─── */
  const fetchSnapshots = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.snapshots.listSnapshots();
      data.sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
      );
      setSnapshots(data);
    } catch (err) {
      showToastRef.current(`Failed to load snapshots: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchSnapshots();
  }, [isVisible, fetchSnapshots]);

  /* ─── Take Snapshot ─── */
  const handleTake = async () => {
    const label = snapshotLabel.trim();
    if (!label) {
      showToastRef.current("Please enter a snapshot label", "warning");
      return;
    }
    setTaking(true);
    try {
      await api.snapshots.takeSnapshot(label);
      showToastRef.current("Snapshot captured successfully", "success");
      setSnapshotLabel("");
      setShowNewForm(false);
      fetchSnapshots();
    } catch (err) {
      showToastRef.current(`Failed to take snapshot: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setTaking(false);
    }
  };

  /* ─── Delete ─── */
  const handleDelete = async (snap: SnapshotSummary) => {
    try {
      await api.snapshots.deleteSnapshot(snap.id);
      showToastRef.current(`Snapshot "${snap.label}" deleted`, "success");
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(snap.id);
        return next;
      });
      if (diff && (diff.before_id === snap.id || diff.after_id === snap.id)) {
        setDiff(null);
      }
      fetchSnapshots();
    } catch (err) {
      showToastRef.current(`Failed to delete snapshot: ${err instanceof Error ? err.message : String(err)}`, "error");
    }
    setDeleteConfirm(null);
  };

  /* ─── Select / Toggle ─── */
  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        if (next.size >= 2) {
          // Replace oldest selection
          const oldest = [...next][0];
          next.delete(oldest);
        }
        next.add(id);
      }
      return next;
    });
  };

  /* ─── Compare ─── */
  const handleCompare = async () => {
    const ids = [...selected];
    if (ids.length !== 2) return;

    // Sort so the earlier snapshot is "before"
    const snapA = snapshots.find((s) => s.id === ids[0]);
    const snapB = snapshots.find((s) => s.id === ids[1]);
    if (!snapA || !snapB) return;

    const [beforeId, afterId] =
      new Date(snapA.timestamp).getTime() <= new Date(snapB.timestamp).getTime()
        ? [snapA.id, snapB.id]
        : [snapB.id, snapA.id];

    setComparing(true);
    try {
      const result = await api.snapshots.compareSnapshots(beforeId, afterId);
      setDiff(result);
    } catch (err) {
      showToastRef.current(`Failed to compare snapshots: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setComparing(false);
    }
  };

  /* ─── Derived ─── */
  const canCompare = selected.size === 2;
  const totalCountForSnap = (s: SnapshotSummary) =>
    s.counts.programs + s.counts.services + s.counts.startup_items + s.counts.drivers + s.counts.env_vars;

  /* ─── Render ─── */
  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* ═══ Header Bar ═══ */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-[13px] text-text-tertiary">
            {snapshots.length} snapshot{snapshots.length !== 1 ? "s" : ""} saved
          </span>
          {canCompare && (
            <button
              onClick={handleCompare}
              disabled={comparing}
              className="flex items-center gap-2 h-8 px-3.5 rounded-lg text-[12px] font-semibold
                         bg-accent/10 text-accent border border-accent/20
                         hover:bg-accent/20 disabled:opacity-50 transition-all duration-200 ml-2"
            >
              {comparing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <GitCompareArrows className="w-3.5 h-3.5" />
              )}
              Compare Selected
            </button>
          )}
        </div>
        <div className="flex items-center gap-2">
          {!showNewForm && (
            <button
              onClick={() => setShowNewForm(true)}
              className="flex items-center gap-2 h-8 px-3.5 rounded-lg text-[12px] font-semibold
                         bg-accent/10 text-accent border border-accent/20
                         hover:bg-accent/20 transition-all duration-200"
            >
              <Camera className="w-3.5 h-3.5" />
              New Snapshot
            </button>
          )}
          <button
            type="button"
            aria-label="Refresh snapshots"
            onClick={fetchSnapshots}
            disabled={loading}
            className="flex items-center justify-center w-8 h-8 rounded-lg text-text-tertiary
                       hover:text-text-secondary hover:bg-surface-hover border border-border
                       transition-all duration-200 disabled:opacity-50"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
      </div>

      {/* ═══ New Snapshot Form ═══ */}
      {showNewForm && (
        <div className="glass-panel p-4 animate-fade-in">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-accent" />
            <span className="text-[13px] font-semibold text-text-primary">Capture System Snapshot</span>
          </div>
          <p className="text-[11.5px] text-text-tertiary mb-3 leading-relaxed">
            Give your snapshot a descriptive label so you can easily identify it later.
            For example: "Before driver update", "Clean install baseline", or "Post cleanup".
          </p>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={snapshotLabel}
              onChange={(e) => setSnapshotLabel(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleTake()}
              placeholder="e.g. Before driver update..."
              className="flex-1 h-9 px-3 rounded-lg text-[12.5px] bg-surface text-text-primary
                         border border-border placeholder:text-text-tertiary/50
                         focus:outline-none focus:border-accent/40 focus:ring-1 focus:ring-accent/20
                         transition-all duration-200"
              autoFocus
              disabled={taking}
            />
            <button
              type="button"
              onClick={handleTake}
              disabled={taking || !snapshotLabel.trim()}
              className="flex items-center gap-2 h-9 px-4 rounded-lg text-[12.5px] font-semibold
                         bg-accent text-on-accent hover:bg-accent/90
                         disabled:opacity-40 disabled:cursor-not-allowed transition-all duration-200"
            >
              {taking ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Capturing...
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" />
                  Take Snapshot
                </>
              )}
            </button>
            <button
              type="button"
              aria-label="Close"
              onClick={() => {
                setShowNewForm(false);
                setSnapshotLabel("");
              }}
              disabled={taking}
              className="flex items-center justify-center w-9 h-9 rounded-lg text-text-tertiary
                         hover:text-text-secondary hover:bg-surface-hover border border-border
                         transition-all duration-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* ═══ Loading State ═══ */}
      {loading && snapshots.length === 0 && (
        <div className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <Loader2 className="w-8 h-8 text-accent animate-spin" />
            <span className="text-[13px] text-text-tertiary">Loading snapshots...</span>
          </div>
        </div>
      )}

      {/* ═══ Empty State ═══ */}
      {!loading && snapshots.length === 0 && (
        <div className="flex-1 flex items-center justify-center">
          <div className="glass-panel p-8 max-w-md text-center animate-fade-in">
            <div className="flex items-center justify-center w-16 h-16 rounded-2xl bg-accent/10 mx-auto mb-4">
              <Layers className="w-8 h-8 text-accent" />
            </div>
            <h3 className="text-[16px] font-semibold text-text-primary mb-2">
              No Snapshots Yet
            </h3>
            <p className="text-[13px] text-text-secondary leading-relaxed mb-4">
              System snapshots capture your computer's software state — installed programs, services,
              startup items, drivers, and environment variables. Take a snapshot before making changes,
              then compare later to see exactly what changed.
            </p>
            <div className="flex flex-wrap justify-center gap-2 mb-5">
              {Object.values(CATEGORY_META).map((m) => (
                <span
                  key={m.label}
                  className={`inline-flex items-center gap-1.5 text-[11px] font-medium px-2.5 py-1
                               rounded-lg bg-surface border border-border ${m.color}`}
                >
                  {m.icon} {m.label}
                </span>
              ))}
            </div>
            {!showNewForm && (
              <button
                type="button"
                onClick={() => setShowNewForm(true)}
                className="inline-flex items-center gap-2 h-9 px-5 rounded-lg text-[12.5px] font-semibold
                           bg-accent text-on-accent hover:bg-accent/90 transition-all duration-200"
              >
                <Camera className="w-4 h-4" />
                Take Your First Snapshot
              </button>
            )}
          </div>
        </div>
      )}

      {/* ═══ Snapshot List ═══ */}
      {snapshots.length > 0 && (
        <div className="flex flex-col gap-2 flex-1 overflow-y-auto pr-1 custom-scrollbar">
          {snapshots.map((snap, idx) => {
            const isSelected = selected.has(snap.id);
            return (
              <div
                key={snap.id}
                role="checkbox"
                aria-checked={isSelected}
                aria-label={`Select snapshot ${snap.label}`}
                tabIndex={0}
                className={`glass-panel p-3.5 transition-all duration-200 cursor-pointer group
                           ${isSelected ? "ring-1 ring-accent/40 bg-accent/5" : "hover:bg-surface-hover/40"}`}
                style={{ animationDelay: `${idx * 40}ms` }}
                onClick={() => toggleSelect(snap.id)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggleSelect(snap.id);
                  }
                }}
              >
                <div className="flex items-start gap-3">
                  {/* Checkbox */}
                  <div
                    aria-hidden="true"
                    className={`flex items-center justify-center w-5 h-5 rounded-md border-2 mt-0.5
                               transition-all duration-200 shrink-0
                               ${isSelected
                                 ? "bg-accent border-accent"
                                 : "border-border group-hover:border-text-tertiary"}`}
                  >
                    {isSelected && <Check className="w-3 h-3 text-on-accent" />}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-[13px] font-semibold text-text-primary truncate">
                        {snap.label}
                      </span>
                      <span className="text-[10px] text-text-tertiary font-medium px-1.5 py-0.5 rounded bg-surface border border-border shrink-0">
                        {totalCountForSnap(snap).toLocaleString()} items
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-text-tertiary mb-2">
                      <Clock className="w-3 h-3" />
                      <span>{formatDate(snap.timestamp)} at {formatTime(snap.timestamp)}</span>
                      <span className="text-text-tertiary/60">·</span>
                      <span>{timeAgo(snap.timestamp)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <CountBadge category="programs" count={snap.counts.programs} />
                      <CountBadge category="services" count={snap.counts.services} />
                      <CountBadge category="startup_items" count={snap.counts.startup_items} />
                      <CountBadge category="drivers" count={snap.counts.drivers} />
                      <CountBadge category="env_vars" count={snap.counts.env_vars} />
                    </div>
                  </div>

                  {/* Delete */}
                  <button
                    type="button"
                    aria-label={`Delete snapshot ${snap.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeleteConfirm(snap);
                    }}
                    className="flex items-center justify-center w-7 h-7 rounded-lg
                               text-text-tertiary/60 hover:text-danger hover:bg-danger/10
                               opacity-0 group-hover:opacity-100 focus-visible:opacity-100
                               transition-all duration-200"
                    title="Delete snapshot"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ═══ Diff View ═══ */}
      {diff && (
        <div className="flex flex-col gap-3 animate-fade-in">
          {/* Diff Header */}
          <div className="glass-panel p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <GitCompareArrows className="w-4 h-4 text-accent" />
                <span className="text-[14px] font-semibold text-text-primary">Comparison Results</span>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setDiff(null)}
                className="flex items-center justify-center w-6 h-6 rounded text-text-tertiary
                           hover:text-text-secondary hover:bg-surface-hover transition-all"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Before → After labels */}
            <div className="flex items-center gap-3 mb-4 text-[12px]">
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border">
                <span className="text-text-tertiary">Before:</span>
                <span className="font-medium text-text-primary">{diff.before_label}</span>
                <span className="text-[10px] text-text-tertiary">
                  {formatDate(diff.before_timestamp)}
                </span>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-text-tertiary" />
              <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-surface border border-border">
                <span className="text-text-tertiary">After:</span>
                <span className="font-medium text-text-primary">{diff.after_label}</span>
                <span className="text-[10px] text-text-tertiary">
                  {formatDate(diff.after_timestamp)}
                </span>
              </div>
            </div>

            {/* Summary bar */}
            <div className="flex items-center gap-2 flex-wrap">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-text-primary">
                <BarChart3 className="w-3.5 h-3.5 text-accent" />
                {diff.total_changes} total change{diff.total_changes !== 1 ? "s" : ""}
              </div>
              <span className="text-text-tertiary/40">|</span>
              {getDiffCategories(diff).map((cat) => {
                const total = cat.added + cat.removed + cat.changed;
                if (total === 0) return null;
                return (
                  <span key={cat.key} className={`text-[11px] ${cat.color}`}>
                    {cat.label}: {cat.added > 0 && `+${cat.added}`}
                    {cat.removed > 0 && ` -${cat.removed}`}
                    {cat.changed > 0 && ` ~${cat.changed}`}
                  </span>
                );
              })}
            </div>
          </div>

          {/* No changes */}
          {diff.total_changes === 0 && (
            <div className="glass-panel p-6 text-center">
              <Check className="w-8 h-8 text-success mx-auto mb-2" />
              <span className="text-[14px] font-semibold text-text-primary block mb-1">
                No Changes Detected
              </span>
              <span className="text-[12px] text-text-tertiary">
                Both snapshots contain identical system state.
              </span>
            </div>
          )}

          {/* Category sections */}
          {getDiffCategories(diff).map((cat) => (
            <DiffSection key={cat.key} info={cat} diff={diff} />
          ))}
        </div>
      )}

      {/* ═══ Confirm Delete Dialog ═══ */}
      <ConfirmDialog
        open={!!deleteConfirm}
        title="Delete Snapshot"
        message={`Are you sure you want to delete "${deleteConfirm?.label}"? This action cannot be undone.`}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => deleteConfirm && handleDelete(deleteConfirm)}
        onCancel={() => setDeleteConfirm(null)}
      />
    </div>
  );
}
