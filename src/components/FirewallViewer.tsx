import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { api } from "../api";
import {
  Search,
  RefreshCw,
  Shield,
  ShieldOff,
  ArrowDownToLine,
  ArrowUpFromLine,
  X,
  ShieldPlus,
  Trash2,
  ToggleLeft,
  ToggleRight,
  Plus,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import type { FirewallRule } from "../types";
import { useToast } from "./ToastProvider";
import { usePageVisible } from "./Layout";
import { useVirtualList } from "../hooks/useVirtualList";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";

/* ─── Preset Data ─── */
interface PresetRule {
  name: string;
  description: string;
  direction: "Inbound" | "Outbound";
  action: "Allow" | "Block";
  protocol: string;
  port: string;
  program: string;
  profile: string;
}

interface PresetCategory {
  emoji: string;
  label: string;
  presets: PresetRule[];
}

const PRESET_CATEGORIES: PresetCategory[] = [
  {
    emoji: "🎮",
    label: "Gaming",
    presets: [
      { name: "Steam (TCP)", description: "TCP 27014-27050 for Steam client & downloads", direction: "Outbound", action: "Allow", protocol: "TCP", port: "27014-27050", program: "", profile: "Any" },
      { name: "Steam (UDP)", description: "UDP 27015-27050 for Steam game servers", direction: "Outbound", action: "Allow", protocol: "UDP", port: "27015-27050", program: "", profile: "Any" },
      { name: "Epic / Fortnite (TCP)", description: "TCP 80,443,5222 for Epic Games", direction: "Outbound", action: "Allow", protocol: "TCP", port: "80,443,5222", program: "", profile: "Any" },
      { name: "Epic / Fortnite (UDP)", description: "UDP 3478-3479,5060,5062,6250,12000-65000", direction: "Outbound", action: "Allow", protocol: "UDP", port: "3478-3479,5060,5062,6250,12000-65000", program: "", profile: "Any" },
      { name: "Minecraft Server", description: "TCP 25565 for Minecraft dedicated server", direction: "Inbound", action: "Allow", protocol: "TCP", port: "25565", program: "", profile: "Any" },
      { name: "Valorant (TCP)", description: "TCP 80,443,2099,5222-5223 for Valorant", direction: "Outbound", action: "Allow", protocol: "TCP", port: "80,443,2099,5222-5223", program: "", profile: "Any" },
      { name: "Valorant (UDP)", description: "UDP 7000-8000 for Valorant game traffic", direction: "Outbound", action: "Allow", protocol: "UDP", port: "7000-8000", program: "", profile: "Any" },
    ],
  },
  {
    emoji: "💬",
    label: "Communication",
    presets: [
      { name: "Discord (TCP)", description: "TCP 443 for Discord messaging & API", direction: "Outbound", action: "Allow", protocol: "TCP", port: "443", program: "", profile: "Any" },
      { name: "Discord (UDP)", description: "UDP 50000-65535 for Discord voice", direction: "Outbound", action: "Allow", protocol: "UDP", port: "50000-65535", program: "", profile: "Any" },
      { name: "Spotify", description: "TCP 80,443,4070 for Spotify streaming", direction: "Outbound", action: "Allow", protocol: "TCP", port: "80,443,4070", program: "", profile: "Any" },
    ],
  },
  {
    emoji: "🌐",
    label: "Services",
    presets: [
      { name: "HTTP Server", description: "TCP 80 Inbound for web server", direction: "Inbound", action: "Allow", protocol: "TCP", port: "80", program: "", profile: "Any" },
      { name: "HTTPS Server", description: "TCP 443 Inbound for secure web server", direction: "Inbound", action: "Allow", protocol: "TCP", port: "443", program: "", profile: "Any" },
      { name: "SSH Server", description: "TCP 22 Inbound for SSH access", direction: "Inbound", action: "Allow", protocol: "TCP", port: "22", program: "", profile: "Any" },
      { name: "RDP", description: "TCP/UDP 3389 Inbound for Remote Desktop", direction: "Inbound", action: "Allow", protocol: "TCP", port: "3389", program: "", profile: "Any" },
      { name: "FTP Server", description: "TCP 21 Inbound for FTP access", direction: "Inbound", action: "Allow", protocol: "TCP", port: "21", program: "", profile: "Any" },
    ],
  },
  {
    emoji: "🛠️",
    label: "Development",
    presets: [
      { name: "Node.js Dev", description: "TCP 3000 Inbound for Node.js dev server", direction: "Inbound", action: "Allow", protocol: "TCP", port: "3000", program: "", profile: "Any" },
      { name: "Vite / React Dev", description: "TCP 5173 Inbound for Vite dev server", direction: "Inbound", action: "Allow", protocol: "TCP", port: "5173", program: "", profile: "Any" },
      { name: "Docker", description: "TCP 2375-2376 Inbound for Docker daemon", direction: "Inbound", action: "Allow", protocol: "TCP", port: "2375-2376", program: "", profile: "Any" },
      { name: "MySQL", description: "TCP 3306 Inbound for MySQL database", direction: "Inbound", action: "Allow", protocol: "TCP", port: "3306", program: "", profile: "Any" },
      { name: "PostgreSQL", description: "TCP 5432 Inbound for PostgreSQL database", direction: "Inbound", action: "Allow", protocol: "TCP", port: "5432", program: "", profile: "Any" },
    ],
  },
];

/* ─── Direction Badge ─── */
function DirectionBadge({ dir }: { dir: string }) {
  const isIn = dir === "Inbound" || dir === "1";
  return (
    <span className={`flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded-md border
      ${isIn
        ? "bg-accent/10 text-accent border-accent/20"
        : "bg-warning/10 text-warning border-warning/20"
      }`}>
      {isIn ? <ArrowDownToLine className="w-3 h-3" /> : <ArrowUpFromLine className="w-3 h-3" />}
      {isIn ? "Inbound" : "Outbound"}
    </span>
  );
}

/* ─── Action Badge ─── */
function ActionBadge({ action }: { action: string }) {
  const isAllow = action === "Allow" || action === "2";
  return (
    <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md border
      ${isAllow
        ? "bg-success/10 text-success border-success/20"
        : "bg-danger/10 text-danger border-danger/20"
      }`}>
      {isAllow ? "Allow" : "Block"}
    </span>
  );
}

/* ─── Toggle Button (inline) ─── */
function ToggleBtn({
  enabled,
  loading,
  onClick,
}: {
  enabled: boolean;
  loading: boolean;
  onClick: (e: React.MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      aria-label={enabled ? "Disable rule" : "Enable rule"}
      className={`flex items-center justify-center w-7 h-7 rounded-md transition-all duration-200
        ${enabled
          ? "text-success hover:bg-success/10"
          : "text-text-tertiary hover:bg-surface-hover"
        } disabled:opacity-40`}
      title={enabled ? "Disable rule" : "Enable rule"}
    >
      {loading ? (
        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
      ) : enabled ? (
        <ToggleRight className="w-4 h-4" />
      ) : (
        <ToggleLeft className="w-4 h-4" />
      )}
    </button>
  );
}

/* ─── Form state type ─── */
interface RuleForm {
  displayName: string;
  direction: "Inbound" | "Outbound";
  action: "Allow" | "Block";
  protocol: string;
  port: string;
  program: string;
  profile: string;
}

const EMPTY_FORM: RuleForm = {
  displayName: "",
  direction: "Inbound",
  action: "Allow",
  protocol: "Any",
  port: "",
  program: "",
  profile: "Any",
};

/* ─── Component ─── */
export default function FirewallViewer() {
  const [rules, setRules] = useState<FirewallRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [search, setSearch] = useState("");
  const [filterDirection, setFilterDirection] = useState<string>("all");
  const [filterAction, setFilterAction] = useState<string>("all");
  const [filterEnabled, setFilterEnabled] = useState<string>("enabled");
  const [selectedRule, setSelectedRule] = useState<FirewallRule | null>(null);
  const isVisible = usePageVisible("firewall");
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  // Add-rule panel
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [addTab, setAddTab] = useState<"custom" | "presets">("custom");
  const [form, setForm] = useState<RuleForm>({ ...EMPTY_FORM });
  const [creating, setCreating] = useState(false);

  // Delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<FirewallRule | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Per-rule loading states
  const [togglingRules, setTogglingRules] = useState<Set<string>>(new Set());
  const [deletingRules, setDeletingRules] = useState<Set<string>>(new Set());

  // Refs for dialog focus trapping
  const addPanelTrapRef = useRef<HTMLDivElement>(null);
  const deleteDialogTrapRef = useRef<HTMLDivElement>(null);
  const addNameInputRef = useRef<HTMLInputElement>(null);
  const deleteCancelRef = useRef<HTMLButtonElement>(null);
  useDialogFocusTrap(addPanelTrapRef, showAddPanel, {
    onClose: () => setShowAddPanel(false),
    initialFocusRef: addNameInputRef,
  });
  useDialogFocusTrap(deleteDialogTrapRef, Boolean(deleteTarget), {
    onClose: () => { if (!deleting) setDeleteTarget(null); },
    initialFocusRef: deleteCancelRef,
  });

  const fetchRules = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    try {
      const data = await api.maintenance.getFirewallRules();
      setRules(data);
      hasLoadedRef.current = true;
    } catch (err) {
      showToastRef.current(`Failed to load firewall rules: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchRules();
  }, [isVisible, fetchRules]);

  /* ─── Actions ─── */
  const handleToggle = useCallback(async (rule: FirewallRule, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const newEnabled = !rule.enabled;
    setTogglingRules((s) => new Set(s).add(rule.name));
    try {
      await api.maintenance.toggleFirewallRule(rule.name, newEnabled);
      setRules((prev) =>
        prev.map((r) => (r.name === rule.name ? { ...r, enabled: newEnabled } : r))
      );
      if (selectedRule?.name === rule.name) {
        setSelectedRule((prev) => prev ? { ...prev, enabled: newEnabled } : prev);
      }
      showToastRef.current(`Rule "${rule.display_name}" ${newEnabled ? "enabled" : "disabled"}`, "success");
    } catch (err) {
      showToastRef.current(`Failed to toggle rule: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setTogglingRules((s) => { const n = new Set(s); n.delete(rule.name); return n; });
    }
  }, [selectedRule]);

  const handleDelete = useCallback(async (rule: FirewallRule) => {
    setDeleting(true);
    setDeletingRules((s) => new Set(s).add(rule.name));
    try {
      await api.maintenance.removeFirewallRule(rule.name);
      setRules((prev) => prev.filter((r) => r.name !== rule.name));
      if (selectedRule?.name === rule.name) setSelectedRule(null);
      setDeleteTarget(null);
      showToastRef.current(`Rule "${rule.display_name}" deleted`, "success");
    } catch (err) {
      showToastRef.current(`Failed to delete rule: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setDeleting(false);
      setDeletingRules((s) => { const n = new Set(s); n.delete(rule.name); return n; });
    }
  }, [selectedRule]);

  const handleCreate = useCallback(async () => {
    if (!form.displayName.trim()) {
      showToastRef.current("Display name is required", "error");
      return;
    }
    setCreating(true);
    try {
      await api.maintenance.createFirewallRule({
        displayName: form.displayName.trim(),
        direction: form.direction,
        action: form.action,
        protocol: form.protocol === "Any" ? undefined : form.protocol,
        localPort: form.port.trim() || undefined,
        program: form.program.trim() || undefined,
        profile: form.profile === "Any" ? undefined : form.profile,
      });
      showToastRef.current(`Rule "${form.displayName}" created`, "success");
      setForm({ ...EMPTY_FORM });
      setShowAddPanel(false);
      await fetchRules();
    } catch (err) {
      showToastRef.current(`Failed to create rule: ${err instanceof Error ? err.message : String(err)}`, "error");
    } finally {
      setCreating(false);
    }
  }, [form, fetchRules]);

  const applyPreset = useCallback((preset: PresetRule) => {
    setForm({
      displayName: preset.name,
      direction: preset.direction,
      action: preset.action,
      protocol: preset.protocol,
      port: preset.port,
      program: preset.program,
      profile: preset.profile,
    });
    setAddTab("custom");
  }, []);

  /* ─── Filtering ─── */
  const filtered = useMemo(() => {
    return rules.filter((r) => {
      if (search) {
        const q = search.toLowerCase();
        if (
          !r.display_name.toLowerCase().includes(q) &&
          !r.program.toLowerCase().includes(q) &&
          !r.local_port.toLowerCase().includes(q) &&
          !r.protocol.toLowerCase().includes(q)
        ) return false;
      }
      if (filterDirection !== "all") {
        const isIn = r.direction === "Inbound" || r.direction === "1";
        if (filterDirection === "inbound" && !isIn) return false;
        if (filterDirection === "outbound" && isIn) return false;
      }
      if (filterAction !== "all") {
        const isAllow = r.action === "Allow" || r.action === "2";
        if (filterAction === "allow" && !isAllow) return false;
        if (filterAction === "block" && isAllow) return false;
      }
      if (filterEnabled === "enabled" && !r.enabled) return false;
      if (filterEnabled === "disabled" && r.enabled) return false;
      return true;
    });
  }, [rules, search, filterDirection, filterAction, filterEnabled]);

  const inboundCount = rules.filter((r) => r.direction === "Inbound" || r.direction === "1").length;
  const outboundCount = rules.length - inboundCount;
  const blockCount = rules.filter((r) => r.action === "Block" || r.action === "4").length;

  const { containerRef, virtualItems, paddingTop, paddingBottom } = useVirtualList({
    count: filtered.length,
    estimateSize: 41,
    overscan: 10,
  });

  /* ─── Form helpers ─── */
  const updateForm = <K extends keyof RuleForm>(key: K, value: RuleForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Toolbar */}
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
          <input
            type="text"
            placeholder="Search rules, ports, programs..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input w-full h-9 pl-9 pr-3 text-[13px]"
          />
        </div>

        {/* Direction filter */}
        <div className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border">
          {[
            { key: "all", label: "All" },
            { key: "inbound", label: `In (${inboundCount})` },
            { key: "outbound", label: `Out (${outboundCount})` },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilterDirection(tab.key)}
              className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all
                ${filterDirection === tab.key ? "bg-accent/15 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Action filter */}
        <div className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border">
          {[
            { key: "all", label: "All" },
            { key: "allow", label: "Allow" },
            { key: "block", label: `Block (${blockCount})` },
          ].map((tab) => (
            <button
              key={tab.key}
              onClick={() => setFilterAction(tab.key)}
              className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all
                ${filterAction === tab.key ? "bg-accent/15 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Enabled filter */}
        <select
          value={filterEnabled}
          onChange={(e) => setFilterEnabled(e.target.value)}
          aria-label="Filter by rule state"
          className="h-9 px-3 rounded-lg text-[12px] bg-surface border border-border text-text-secondary cursor-pointer"
        >
          <option value="all">All States</option>
          <option value="enabled">Enabled Only</option>
          <option value="disabled">Disabled Only</option>
        </select>

        <button
          type="button"
          onClick={fetchRules}
          disabled={loading || refreshing}
          aria-label="Refresh firewall rules"
          title="Refresh firewall rules"
          className="flex items-center justify-center w-9 h-9 rounded-lg
                     border border-border bg-surface text-text-tertiary
                     hover:bg-surface-hover disabled:opacity-50 transition-all"
        >
          <RefreshCw className={`w-4 h-4 ${loading || refreshing ? "animate-spin" : ""}`} />
        </button>

        {/* Add Rule Button */}
        <button
          type="button"
          onClick={() => { setShowAddPanel(true); setAddTab("custom"); setForm({ ...EMPTY_FORM }); }}
          className="flex items-center gap-1.5 h-9 px-4 rounded-lg text-[12px] font-semibold
                     bg-accent text-on-accent hover:bg-accent-hover transition-all duration-200"
        >
          <ShieldPlus className="w-4 h-4" />
          Add Rule
        </button>
      </div>

      {/* Stats */}
      {!loading && (
        <div className="flex items-center gap-3 text-[12px] text-text-tertiary">
          <span>{filtered.length} of {rules.length} rules</span>
        </div>
      )}

      {/* Content */}
      <div className="flex flex-1 gap-4 min-h-0">
        <div className={`glass-panel flex flex-col overflow-hidden transition-all duration-300 ${
          selectedRule ? "flex-1 min-w-0" : "w-full"
        }`}>
          <div className="grid grid-cols-[1fr_80px_60px_80px_90px_72px] gap-2 px-4 py-2.5 text-[11px]
                          font-semibold text-text-tertiary uppercase tracking-wider border-b border-border">
            <span>Rule</span>
            <span>Direction</span>
            <span>Action</span>
            <span>Protocol</span>
            <span>Port</span>
            <span className="text-center">Actions</span>
          </div>

          {loading ? (
            <div className="flex-1 flex items-center justify-center">
              <RefreshCw className="w-5 h-5 text-text-tertiary animate-spin" />
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-[13px] text-text-tertiary">
              No rules match your filters
            </div>
          ) : (
            <div ref={containerRef} role="grid" aria-label="Firewall rules" className="flex-1 overflow-y-auto">
              {paddingTop > 0 && <div style={{ height: paddingTop }} aria-hidden="true" />}
              {virtualItems.map(({ index: i }) => {
                const rule = filtered[i];
                const isSelected = selectedRule?.name === rule.name;
                const isToggling = togglingRules.has(rule.name);
                const isDeleting = deletingRules.has(rule.name);
                return (
                  <div
                    key={`${rule.name}-${i}`}
                    role="row"
                    aria-selected={isSelected}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        setSelectedRule(isSelected ? null : rule);
                      }
                    }}
                    onClick={() => setSelectedRule(isSelected ? null : rule)}
                    className={`w-full grid grid-cols-[1fr_80px_60px_80px_90px_72px] gap-2 px-4 py-2
                               text-left text-[12.5px] border-b border-border transition-all duration-150 cursor-pointer
                               ${isSelected ? "bg-accent/[0.06]" : "hover:bg-surface-hover"}
                               ${!rule.enabled ? "opacity-50" : ""}`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {rule.enabled
                        ? <Shield className="w-3.5 h-3.5 text-success shrink-0" />
                        : <ShieldOff className="w-3.5 h-3.5 text-text-tertiary shrink-0" />
                      }
                      <span className="truncate text-text-primary/85 font-medium">{rule.display_name}</span>
                    </div>
                    <span className="self-center"><DirectionBadge dir={rule.direction} /></span>
                    <span className="self-center"><ActionBadge action={rule.action} /></span>
                    <span className="text-[11px] text-text-tertiary self-center">{rule.protocol}</span>
                    <span className="text-[11px] text-text-tertiary font-mono self-center truncate">
                      {rule.local_port || "Any"}
                    </span>
                    {/* Inline actions */}
                    <div className="flex items-center justify-center gap-0.5 self-center">
                      <ToggleBtn
                        enabled={rule.enabled}
                        loading={isToggling}
                        onClick={(e) => handleToggle(rule, e)}
                      />
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); setDeleteTarget(rule); }}
                        disabled={isDeleting}
                        aria-label={`Delete rule ${rule.display_name}`}
                        className="flex items-center justify-center w-7 h-7 rounded-md
                                   text-text-tertiary hover:text-danger hover:bg-danger/10
                                   transition-all duration-200 disabled:opacity-40"
                        title="Delete rule"
                      >
                        {isDeleting ? (
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
              {paddingBottom > 0 && <div style={{ height: paddingBottom }} aria-hidden="true" />}
            </div>
          )}
        </div>

        {/* Detail Panel */}
        {selectedRule && (
          <div className="w-[340px] shrink-0 glass-panel flex flex-col overflow-hidden animate-fade-in">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <div className="flex items-center gap-2 min-w-0">
                <Shield className="w-4 h-4 text-accent shrink-0" />
                <h3 className="text-[14px] font-semibold text-text-primary/90 truncate">{selectedRule.display_name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRule(null)}
                aria-label="Close rule details"
                className="flex items-center justify-center w-6 h-6 rounded
                           text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-4 flex flex-col gap-3 overflow-y-auto flex-1">
              <DetailRow label="Internal Name" value={selectedRule.name} mono />
              <DetailRow label="Direction" value={selectedRule.direction === "1" ? "Inbound" : selectedRule.direction === "2" ? "Outbound" : selectedRule.direction} />
              <DetailRow label="Action" value={selectedRule.action === "2" ? "Allow" : selectedRule.action === "4" ? "Block" : selectedRule.action} />
              <DetailRow label="Enabled" value={selectedRule.enabled ? "Yes" : "No"} />
              <DetailRow label="Profile" value={selectedRule.profile || "Any"} />
              <DetailRow label="Protocol" value={selectedRule.protocol} />
              <DetailRow label="Local Port" value={selectedRule.local_port || "Any"} />
              <DetailRow label="Remote Port" value={selectedRule.remote_port || "Any"} />
              <DetailRow label="Remote Address" value={selectedRule.remote_address || "Any"} />
              {selectedRule.program && (
                <DetailRow label="Program" value={selectedRule.program} mono />
              )}
            </div>
            {/* Detail panel actions */}
            <div className="p-4 border-t border-border flex items-center gap-2">
              <button
                onClick={() => handleToggle(selectedRule)}
                disabled={togglingRules.has(selectedRule.name)}
                className={`flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                  transition-all duration-200 border
                  ${selectedRule.enabled
                    ? "bg-warning/10 text-warning border-warning/20 hover:bg-warning/15"
                    : "bg-success/10 text-success border-success/20 hover:bg-success/15"
                  } disabled:opacity-50`}
              >
                {togglingRules.has(selectedRule.name) ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : selectedRule.enabled ? (
                  <ToggleLeft className="w-3.5 h-3.5" />
                ) : (
                  <ToggleRight className="w-3.5 h-3.5" />
                )}
                {selectedRule.enabled ? "Disable" : "Enable"}
              </button>
              <button
                onClick={() => setDeleteTarget(selectedRule)}
                disabled={deletingRules.has(selectedRule.name)}
                className="flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                  bg-danger/10 text-danger border border-danger/20 hover:bg-danger/15
                  transition-all duration-200 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ─── Add Rule Side Panel ─── */}
      {showAddPanel && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] animate-fade-in"
            onClick={() => setShowAddPanel(false)}
          />
          {/* Panel */}
          <div
            ref={addPanelTrapRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="firewall-add-rule-title"
            className="fixed top-0 right-0 z-50 h-full w-[420px] glass-panel-strong
                       border-l border-border flex flex-col overflow-hidden
                       animate-slide-in-right"
          >
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b border-border shrink-0">
              <div className="flex items-center gap-2">
                <ShieldPlus className="w-4 h-4 text-accent" />
                <h3 id="firewall-add-rule-title" className="text-[14px] font-semibold text-text-primary/90">Add Firewall Rule</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAddPanel(false)}
                aria-label="Close add rule panel"
                className="flex items-center justify-center w-7 h-7 rounded-md
                           text-text-tertiary hover:text-text-secondary hover:bg-surface-hover transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Tabs */}
            <div className="flex items-center gap-1 px-4 pt-3 pb-1 shrink-0">
              <button
                type="button"
                onClick={() => setAddTab("custom")}
                className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all
                  ${addTab === "custom" ? "bg-accent/15 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
              >
                Custom Rule
              </button>
              <button
                type="button"
                onClick={() => setAddTab("presets")}
                className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all
                  ${addTab === "presets" ? "bg-accent/15 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
              >
                Presets
              </button>
            </div>

            {/* Tab Content */}
            <div className="flex-1 overflow-y-auto p-4">
              {addTab === "custom" ? (
                <div className="flex flex-col gap-4">
                  {/* Display Name */}
                  <FormField label="Display Name" required>
                    <input
                      ref={addNameInputRef}
                      type="text"
                      value={form.displayName}
                      onChange={(e) => updateForm("displayName", e.target.value)}
                      placeholder="My Custom Rule"
                      className="glass-input w-full h-9 px-3 text-[13px]"
                    />
                  </FormField>

                  {/* Direction */}
                  <FormField label="Direction">
                    <div className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border w-fit">
                      {(["Inbound", "Outbound"] as const).map((d) => (
                        <button
                          key={d}
                          onClick={() => updateForm("direction", d)}
                          className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all flex items-center gap-1.5
                            ${form.direction === d ? "bg-accent/15 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
                        >
                          {d === "Inbound" ? <ArrowDownToLine className="w-3 h-3" /> : <ArrowUpFromLine className="w-3 h-3" />}
                          {d}
                        </button>
                      ))}
                    </div>
                  </FormField>

                  {/* Action */}
                  <FormField label="Action">
                    <div className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border w-fit">
                      {(["Allow", "Block"] as const).map((a) => (
                        <button
                          key={a}
                          onClick={() => updateForm("action", a)}
                          className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all
                            ${form.action === a
                              ? a === "Allow"
                                ? "bg-success/15 text-success"
                                : "bg-danger/15 text-danger"
                              : "text-text-tertiary hover:text-text-secondary"
                            }`}
                        >
                          {a}
                        </button>
                      ))}
                    </div>
                  </FormField>

                  {/* Protocol */}
                  <FormField label="Protocol">
                    <div className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border w-fit">
                      {["TCP", "UDP", "Any"].map((p) => (
                        <button
                          key={p}
                          onClick={() => updateForm("protocol", p)}
                          className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all
                            ${form.protocol === p ? "bg-accent/15 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </FormField>

                  {/* Port */}
                  <FormField label="Port">
                    <input
                      type="text"
                      value={form.port}
                      onChange={(e) => updateForm("port", e.target.value)}
                      placeholder="80, 443, 3000-3100"
                      className="glass-input w-full h-9 px-3 text-[13px] font-mono"
                    />
                  </FormField>

                  {/* Program */}
                  <FormField label="Program Path">
                    <input
                      type="text"
                      value={form.program}
                      onChange={(e) => updateForm("program", e.target.value)}
                      placeholder="C:\Path\to\app.exe"
                      className="glass-input w-full h-9 px-3 text-[13px] font-mono"
                    />
                  </FormField>

                  {/* Profile */}
                  <FormField label="Profile">
                    <div className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border w-fit flex-wrap">
                      {["Domain", "Private", "Public", "Any"].map((p) => (
                        <button
                          key={p}
                          onClick={() => updateForm("profile", p)}
                          className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all
                            ${form.profile === p ? "bg-accent/15 text-accent" : "text-text-tertiary hover:text-text-secondary"}`}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </FormField>
                </div>
              ) : (
                /* ─── Presets Tab ─── */
                <div className="flex flex-col gap-5">
                  {PRESET_CATEGORIES.map((cat) => (
                    <div key={cat.label}>
                      <div className="flex items-center gap-2 mb-2.5">
                        <span className="text-[12px] px-2 py-0.5 rounded-md bg-surface border border-border">
                          {cat.emoji}
                        </span>
                        <span className="text-[12px] font-semibold text-text-primary/70 uppercase tracking-wider">
                          {cat.label}
                        </span>
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {cat.presets.map((preset) => (
                          <button
                            key={preset.name}
                            onClick={() => applyPreset(preset)}
                            className="group flex items-center justify-between w-full px-3 py-2.5
                                       rounded-lg border border-border bg-surface/50
                                       hover:bg-surface-hover hover:border-accent/20
                                       transition-all duration-200 text-left"
                          >
                            <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                              <span className="text-[12.5px] font-medium text-text-primary/85 truncate">
                                {preset.name}
                              </span>
                              <span className="text-[11px] text-text-tertiary truncate">
                                {preset.description}
                              </span>
                            </div>
                            <ChevronRight className="w-3.5 h-3.5 text-text-tertiary group-hover:text-accent
                                                      transition-all duration-200 shrink-0 ml-2" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer — Create button (only on custom tab) */}
            {addTab === "custom" && (
              <div className="p-4 border-t border-border shrink-0">
                <button
                  type="button"
                  onClick={handleCreate}
                  disabled={creating || !form.displayName.trim()}
                  className="flex items-center justify-center gap-2 w-full h-9 rounded-lg text-[13px] font-semibold
                             bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-50
                             transition-all duration-200"
                >
                  {creating ? (
                    <RefreshCw className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4" />
                  )}
                  {creating ? "Creating..." : "Create Rule"}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ─── Delete Confirmation Dialog ─── */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget && !deleting) setDeleteTarget(null);
          }}
        >
          <div
            ref={deleteDialogTrapRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="firewall-delete-rule-title"
            className="glass-panel-strong w-[380px] p-5 flex flex-col gap-4 animate-slide-up"
          >
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-danger/15">
                <AlertTriangle className="w-5 h-5 text-danger" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="firewall-delete-rule-title" className="text-[14px] font-semibold text-text-primary/90">Delete Firewall Rule</h3>
                <p className="text-[12px] text-text-tertiary truncate">
                  {deleteTarget.display_name}
                </p>
              </div>
            </div>
            <p className="text-[13px] text-text-secondary leading-relaxed">
              Are you sure you want to permanently delete this firewall rule? This action cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                ref={deleteCancelRef}
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium
                           bg-surface text-text-secondary border border-border
                           hover:bg-surface-hover transition-colors duration-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleDelete(deleteTarget)}
                disabled={deleting}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium
                           bg-danger/90 text-white hover:bg-danger disabled:opacity-50
                           transition-colors duration-200 flex items-center gap-2"
              >
                {deleting ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ─── Helper Components ─── */

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <span className="text-[11.5px] text-text-tertiary shrink-0">{label}</span>
      <span className={`text-[12px] text-text-primary/80 font-medium text-right break-all
                        ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span>
    </div>
  );
}

function FormField({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-[11.5px] font-medium text-text-tertiary uppercase tracking-wider flex items-center gap-1">
        {label}
        {required && <span className="text-danger text-[10px]">*</span>}
      </label>
      {children}
    </div>
  );
}
