import { useState, useCallback, useEffect, useRef } from "react";
import { api } from "../api";
import { usePageVisible } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import {
  Shield,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Lock,
  Unlock,
  Wifi,
  Eye,
  ChevronDown,
  ChevronUp,
  Network,
  Download,
  Info,
} from "lucide-react";
import { useToast } from "./ToastProvider";

// ─── Types ───

interface DefenderStatus {
  enabled: boolean;
  real_time_protection: boolean;
  last_scan_time: string;
  signature_age_days: number;
  threats_found: number;
  quick_scan_age_days: number;
}

interface FirewallProfile {
  name: string;
  enabled: boolean;
  default_inbound_action: string;
  default_outbound_action: string;
}

interface BitLockerVolume {
  drive_letter: string;
  protection_status: string;
  encryption_percentage: number;
  encryption_method: string;
}

interface UacInfo {
  level: number;
  description: string;
}

interface OpenPort {
  port: number;
  protocol: string;
  process_name: string;
  process_id: number;
  state: string;
  suspicious: boolean;
  reason: string;
}

interface SecurityUpdate {
  title: string;
  kb_article: string;
  severity: string;
  published: string;
}

interface SecurityDashboardData {
  defender: DefenderStatus | null;
  firewall_profiles: FirewallProfile[];
  bitlocker_volumes: BitLockerVolume[];
  uac: UacInfo | null;
  open_ports: OpenPort[];
  security_updates: SecurityUpdate[];
  overall_score: number;
  overall_status: string;
  issues: string[];
  last_checked: string;
}

// ─── Helpers ───

function statusColor(status: string) {
  switch (status) {
    case "secure": return "text-success";
    case "warning": return "text-warning";
    case "critical": return "text-danger";
    default: return "text-text-secondary";
  }
}

function statusBg(status: string) {
  switch (status) {
    case "secure": return "bg-success/10 text-success border-success/20";
    case "warning": return "bg-warning/10 text-warning border-warning/20";
    case "critical": return "bg-danger/10 text-danger border-danger/20";
    default: return "bg-surface text-text-secondary border-border";
  }
}

function scoreColor(score: number) {
  if (score >= 80) return "#22c55e";
  if (score >= 50) return "#f59e0b";
  return "#ef4444";
}

function severityColor(severity: string) {
  switch (severity.toLowerCase()) {
    case "critical": return "bg-danger/15 text-danger border-danger/20";
    case "important": return "bg-warning/15 text-warning border-warning/20";
    case "moderate": return "bg-accent/15 text-accent border-accent/20";
    default: return "bg-surface text-text-tertiary border-border";
  }
}

// ─── Score Ring Component ───

function ScoreRing({ score, status }: { score: number; status: string }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const strokeDash = (score / 100) * circumference;
  const color = scoreColor(score);

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative w-28 h-28">
        <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
          <circle cx="50" cy="50" r={radius} fill="none" stroke="currentColor"
            strokeWidth="8" className="text-border" />
          <circle cx="50" cy="50" r={radius} fill="none"
            stroke={color} strokeWidth="8" strokeLinecap="round"
            strokeDasharray={`${strokeDash} ${circumference}`}
            style={{ transition: "stroke-dasharray 1s ease" }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-2xl font-bold text-text-primary">{score}</span>
          <span className="text-[10px] text-text-tertiary uppercase tracking-wider">Score</span>
        </div>
      </div>
      <span className={`text-xs font-semibold uppercase tracking-widest ${statusColor(status)}`}>
        {status === "secure" ? "Secure" : status === "warning" ? "Warning" : "Critical"}
      </span>
    </div>
  );
}

// ─── Section Card ───

function SecurityCard({
  icon,
  title,
  status,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  status: "secure" | "warning" | "critical" | "unknown";
  children: React.ReactNode;
}) {
  const statusLabel = status === "secure" ? "Secure" : status === "warning" ? "Warning" : status === "critical" ? "Critical" : "Unknown";
  const dot = status === "secure" ? "bg-success" : status === "warning" ? "bg-warning" : status === "critical" ? "bg-danger" : "bg-text-tertiary";

  return (
    <div className="glass-panel p-4 flex flex-col gap-3 hover:border-border-hover transition-all duration-200">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-text-primary">
          <span className="text-accent">{icon}</span>
          <span className="text-sm font-semibold">{title}</span>
        </div>
        <div className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${statusBg(status)}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
          {statusLabel}
        </div>
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}

// ─── Skeleton ───

function Skeleton() {
  return (
    <div className="flex flex-col gap-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div className="h-8 w-56 shimmer rounded-lg" />
        <div className="h-9 w-24 shimmer rounded-lg" />
      </div>
      <div className="h-28 shimmer rounded-xl" />
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[...Array(6)].map((_, i) => (
          <div key={i} className="h-40 shimmer rounded-xl" style={{ animationDelay: `${i * 80}ms` }} />
        ))}
      </div>
    </div>
  );
}

// ─── Main Component ───

export default function SecurityDashboard() {
  const [data, setData] = useState<SecurityDashboardData | null>(null);
  const [loading, setLoading] = useState(false);
  const [issuesOpen, setIssuesOpen] = useState(true);
  const [portsOpen, setPortsOpen] = useState(false);
  const [updatesOpen, setUpdatesOpen] = useState(false);
  const isVisible = usePageVisible("security");
  const { navigateWithIntent } = useNavigationIntent();
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const fetchData = useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const result = await api.diagnostics.getSecurityDashboard(refresh);
      setData(result);
    } catch (e) {
      showToastRef.current(`Failed to load security data: ${e instanceof Error ? e.message : String(e)}`, "error");
    } finally {
      setLoading(false);
    }
  }, []);

  // Load on mount
  useEffect(() => {
    if (!isVisible) return;
    fetchData();
  }, [isVisible, fetchData]);

  if (!data && !loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-4 animate-fade-in">
        <Shield className="w-12 h-12 text-text-tertiary" />
        <p className="text-text-tertiary text-sm">Click to load security status</p>
        <button onClick={() => fetchData()} className="px-4 py-2 rounded-lg bg-accent text-on-accent text-sm font-medium hover:bg-accent/90 transition-colors">
          Load Security Status
        </button>
      </div>
    );
  }

  if (loading && !data) return <Skeleton />;

  if (!data) return null;

  // Compute card statuses
  type CardStatus = "secure" | "warning" | "critical" | "unknown";

  const defenderStatus: CardStatus =
    !data.defender ? "unknown" :
    !data.defender.enabled || !data.defender.real_time_protection ? "critical" :
    data.defender.signature_age_days > 7 || data.defender.threats_found > 0 ? "warning" : "secure";

  const fwStatus: CardStatus =
    data.firewall_profiles.some(p => !p.enabled) ? "warning" :
    data.firewall_profiles.length === 0 ? "unknown" : "secure";

  const blStatus: CardStatus =
    data.bitlocker_volumes.length === 0 ? "unknown" :
    data.bitlocker_volumes.every(v => v.protection_status === "On") ? "secure" : "warning";

  const uacStatus: CardStatus =
    !data.uac ? "unknown" :
    data.uac.level === 0 ? "critical" : "secure";

  const portStatus: "secure" | "warning" | "critical" =
    data.open_ports.some(p => p.suspicious) ? "warning" : "secure";

  const updateStatus: "secure" | "warning" | "critical" =
    data.security_updates.some(u => u.severity === "Critical") ? "critical" :
    data.security_updates.length > 0 ? "warning" : "secure";

  const suspiciousPorts = data.open_ports.filter(p => p.suspicious);

  return (
    <div className="flex flex-col gap-5 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div className="flex items-center gap-4">
          <ScoreRing score={data.overall_score} status={data.overall_status} />
          <div>
            <h2 className="sr-only">Security Dashboard</h2>
            <p className="text-xs font-medium text-text-secondary">Last checked: {data.last_checked}</p>
            {data.issues.length === 0 && (
              <div className="flex items-center gap-1.5 mt-1.5 text-success text-xs font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                No issues found
              </div>
            )}
          </div>
        </div>
        <button
          onClick={() => fetchData(true)}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-surface border border-border
                     text-text-secondary hover:bg-surface-hover hover:text-text-primary
                     text-xs font-medium transition-all duration-200"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Issues Alert */}
      {data.issues.length > 0 && (
        <div className={`rounded-xl border p-4 ${data.overall_status === "critical" ? "bg-danger/5 border-danger/20" : "bg-warning/5 border-warning/20"}`}>
          <button
            className="w-full flex items-center justify-between"
            onClick={() => setIssuesOpen(o => !o)}
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className={`w-4 h-4 ${data.overall_status === "critical" ? "text-danger" : "text-warning"}`} />
              <span className="text-sm font-semibold text-text-primary">
                {data.issues.length} security issue{data.issues.length !== 1 ? "s" : ""} found
              </span>
            </div>
            {issuesOpen ? <ChevronUp className="w-4 h-4 text-text-tertiary" /> : <ChevronDown className="w-4 h-4 text-text-tertiary" />}
          </button>
          {issuesOpen && (
            <ul className="mt-3 flex flex-col gap-1.5">
              {data.issues.map((issue, i) => (
                <li key={i} className="flex items-start gap-2 text-xs text-text-secondary">
                  <XCircle className="w-3.5 h-3.5 text-danger mt-0.5 shrink-0" />
                  {issue}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Cards Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">

        {/* Defender */}
        <SecurityCard icon={<Shield className="w-4 h-4" />} title="Windows Defender" status={defenderStatus}>
          {data.defender ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-tertiary">Antivirus</span>
                <span className={data.defender.enabled ? "text-success font-medium" : "text-danger font-medium"}>
                  {data.defender.enabled ? "Enabled" : "Disabled"}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-tertiary">Real-Time Protection</span>
                <span className={data.defender.real_time_protection ? "text-success font-medium" : "text-danger font-medium"}>
                  {data.defender.real_time_protection ? "On" : "Off"}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-tertiary">Signature Age</span>
                <span className={data.defender.signature_age_days > 7 ? "text-warning" : "text-text-secondary"}>
                  {data.defender.signature_age_days >= 0 ? `${data.defender.signature_age_days} day${data.defender.signature_age_days !== 1 ? "s" : ""}` : "Unknown"}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-tertiary">Last Quick Scan</span>
                <span className={data.defender.quick_scan_age_days > 30 ? "text-warning" : "text-text-secondary"}>
                  {data.defender.quick_scan_age_days >= 0 ? `${data.defender.quick_scan_age_days} day${data.defender.quick_scan_age_days !== 1 ? "s" : ""} ago` : "Never"}
                </span>
              </div>
              {data.defender.threats_found > 0 && (
                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-danger/10 border border-danger/20 text-danger text-xs font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {data.defender.threats_found} active threat{data.defender.threats_found !== 1 ? "s" : ""} detected
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-text-tertiary">Could not read Defender status</p>
          )}
        </SecurityCard>

        {/* Firewall */}
        <SecurityCard icon={<Network className="w-4 h-4" />} title="Windows Firewall" status={fwStatus}>
          {data.firewall_profiles.length > 0 ? data.firewall_profiles.map(profile => (
            <div key={profile.name} className="flex items-center justify-between text-xs">
              <span className="text-text-tertiary">{profile.name} Profile</span>
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full ${profile.enabled ? "bg-success" : "bg-danger"}`} />
                <span className={profile.enabled ? "text-success font-medium" : "text-danger font-medium"}>
                  {profile.enabled ? "Enabled" : "Disabled"}
                </span>
              </div>
            </div>
          )) : (
            <p className="text-xs text-text-tertiary">Could not read firewall profiles</p>
          )}
          <button
            type="button"
            onClick={() => navigateWithIntent("firewall")}
            className="text-xs text-accent hover:underline text-left mt-1"
          >
            View Firewall Rules →
          </button>
        </SecurityCard>

        {/* BitLocker */}
        <SecurityCard icon={<Lock className="w-4 h-4" />} title="BitLocker Encryption" status={blStatus}>
          {data.bitlocker_volumes.length > 0 ? data.bitlocker_volumes.map(vol => (
            <div key={vol.drive_letter} className="flex flex-col gap-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-secondary font-medium">{vol.drive_letter}</span>
                <div className="flex items-center gap-1.5">
                  {vol.protection_status === "On"
                    ? <Lock className="w-3 h-3 text-success" />
                    : <Unlock className="w-3 h-3 text-warning" />}
                  <span className={vol.protection_status === "On" ? "text-success font-medium" : "text-warning font-medium"}>
                    {vol.protection_status}
                  </span>
                </div>
              </div>
              {vol.encryption_percentage > 0 && vol.encryption_percentage < 100 && (
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 rounded-full bg-surface overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent transition-all duration-500"
                      style={{ width: `${vol.encryption_percentage}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-text-tertiary">{vol.encryption_percentage.toFixed(0)}%</span>
                </div>
              )}
            </div>
          )) : (
            <div className="flex items-center gap-1.5 text-xs text-text-tertiary">
              <Info className="w-3.5 h-3.5" />
              BitLocker not configured or unavailable
            </div>
          )}
        </SecurityCard>

        {/* UAC */}
        <SecurityCard icon={<Eye className="w-4 h-4" />} title="User Account Control" status={uacStatus}>
          {data.uac ? (
            <>
              <div className="flex items-center gap-1 mt-1">
                {[0, 1, 2, 3].map(i => (
                  <div
                    key={i}
                    className={`h-2 flex-1 rounded-full transition-all duration-300 ${
                      i <= data.uac!.level
                        ? data.uac!.level === 0 ? "bg-danger" : "bg-success"
                        : "bg-surface"
                    }`}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-tertiary">Level {data.uac.level}</span>
              </div>
              <p className="text-xs text-text-secondary">{data.uac.description}</p>
            </>
          ) : (
            <p className="text-xs text-text-tertiary">Could not read UAC settings</p>
          )}
        </SecurityCard>

        {/* Open Ports */}
        <SecurityCard icon={<Wifi className="w-4 h-4" />} title="Open Listening Ports" status={portStatus}>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-text-tertiary">Total listening ports</span>
            <span className="text-text-secondary font-medium">{data.open_ports.length}</span>
          </div>
          {suspiciousPorts.length > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-warning/10 border border-warning/20 text-warning text-xs font-medium">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {suspiciousPorts.length} suspicious port{suspiciousPorts.length !== 1 ? "s" : ""}
            </div>
          )}
          <button
            onClick={() => setPortsOpen(o => !o)}
            className="text-xs text-accent hover:underline text-left"
          >
            {portsOpen ? "Hide ports" : `Show all ${data.open_ports.length} port${data.open_ports.length !== 1 ? "s" : ""}`}
          </button>
          {portsOpen && (
            <div className="flex flex-col gap-1 max-h-40 overflow-y-auto">
              {data.open_ports.map(port => (
                <div
                  key={`${port.port}-${port.protocol}`}
                  className={`flex items-center justify-between text-xs px-2 py-1 rounded-md ${
                    port.suspicious ? "bg-warning/5 border border-warning/20" : "bg-surface"
                  }`}
                >
                  <span className={`font-mono font-medium ${port.suspicious ? "text-warning" : "text-text-secondary"}`}>
                    :{port.port} {port.protocol}
                  </span>
                  {port.process_name ? (
                    <button
                      type="button"
                      onClick={() =>
                        navigateWithIntent("processes", {
                          query: port.process_name,
                          ...(port.process_id > 0 ? { pid: port.process_id } : {}),
                        })
                      }
                      title={`Inspect ${port.process_name} in Processes`}
                      className="text-accent hover:underline truncate max-w-[150px] text-right font-medium"
                    >
                      {port.process_name}
                    </button>
                  ) : (
                    <span className="text-text-tertiary truncate max-w-[120px]">Unknown</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </SecurityCard>

        {/* Security Updates */}
        <SecurityCard icon={<Download className="w-4 h-4" />} title="Security Updates" status={updateStatus}>
          <div className="flex items-center justify-between text-xs mb-1">
            <span className="text-text-tertiary">Pending security updates</span>
            <span className="text-text-secondary font-medium">{data.security_updates.length}</span>
          </div>
          {data.security_updates.length > 0 ? (
            <>
              <div className="flex gap-1.5 flex-wrap">
                {["Critical", "Important", "Moderate"].map(sev => {
                  const count = data.security_updates.filter(u => u.severity === sev).length;
                  if (!count) return null;
                  return (
                    <span key={sev} className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${severityColor(sev)}`}>
                      {count} {sev}
                    </span>
                  );
                })}
              </div>
              <button
                onClick={() => setUpdatesOpen(o => !o)}
                className="text-xs text-accent hover:underline text-left"
              >
                {updatesOpen ? "Hide updates" : "Show details"}
              </button>
              {updatesOpen && (
                <div className="flex flex-col gap-1.5 max-h-40 overflow-y-auto">
                  {data.security_updates.map((upd, i) => (
                    <div key={i} className="flex flex-col gap-0.5 text-xs px-2 py-1.5 rounded-md bg-surface border border-border">
                      <span className="text-text-secondary font-medium truncate">{upd.title}</span>
                      <div className="flex items-center gap-2">
                        {upd.kb_article && <span className="text-text-tertiary font-mono">{upd.kb_article}</span>}
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${severityColor(upd.severity)}`}>
                          {upd.severity}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="flex items-center gap-1.5 text-success text-xs font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Up to date
            </div>
          )}
          <button
            type="button"
            onClick={() => navigateWithIntent("windowsupdate")}
            className="text-xs text-accent hover:underline text-left mt-1"
          >
            Open Windows Update →
          </button>
        </SecurityCard>
      </div>
    </div>
  );
}
