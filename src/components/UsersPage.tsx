import { useEffect, useId, useState, useRef, useCallback } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { usePageVisible } from "./Layout";
import { useDialogFocusTrap } from "../hooks/useDialogFocusTrap";
import {
  LogOut, RefreshCw, Cpu, MemoryStick, Box,
  AlertTriangle, ChevronDown, ChevronUp, Shield, Search, Users, UserCheck,
} from "lucide-react";
import type { UserSession, LocalUserAccount } from "../types";

type Tab = "sessions" | "accounts";
type UserSortKey = "username" | "memory_mb" | "cpu_total" | "process_count";

function UserSortIcon({
  column,
  sortKey,
  sortDir,
}: {
  column: UserSortKey;
  sortKey: UserSortKey;
  sortDir: "asc" | "desc";
}) {
  if (sortKey !== column) return null;
  return sortDir === "asc"
    ? <ChevronUp className="w-3 h-3 text-accent" />
    : <ChevronDown className="w-3 h-3 text-accent" />;
}

/* ─── Users Page ─── */
export default function UsersPage() {
  const [activeTab, setActiveTab] = useState<Tab>("sessions");
  const [users, setUsers] = useState<UserSession[]>([]);
  const [allAccounts, setAllAccounts] = useState<LocalUserAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [accountsLoading, setAccountsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [accountsError, setAccountsError] = useState<string | null>(null);
  const [signOutTarget, setSignOutTarget] = useState<UserSession | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const signOutDialogRef = useRef<HTMLDivElement>(null);
  const signOutTitleId = useId();
  useDialogFocusTrap(signOutDialogRef, signOutTarget !== null, {
    onClose: () => {
      if (!signingOut) setSignOutTarget(null);
    },
  });
  const [sortKey, setSortKey] = useState<UserSortKey>("memory_mb");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [accountSearch, setAccountSearch] = useState("");
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const { showToast } = useToast();
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const isVisible = usePageVisible("users");

  const fetchUsers = useCallback(async () => {
    try {
      const result = await api.system.getLoggedInUsers();
      setUsers(result);
      setError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchAccounts = useCallback(async () => {
    try {
      const result = await api.system.getAllLocalUsers();
      setAllAccounts(result);
      setAccountsError(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setAccountsError(msg);
    } finally {
      setAccountsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isVisible) return;
    fetchUsers();
    fetchAccounts();
    intervalRef.current = setInterval(fetchUsers, 5000);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [fetchUsers, fetchAccounts, isVisible]);

  const handleSignOut = async () => {
    if (!signOutTarget) return;
    setSigningOut(true);
    try {
      const result = await api.system.signOutUser(signOutTarget.session_id);
      showToastRef.current(result, "success");
      fetchUsers();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      showToastRef.current(msg, "error");
    } finally {
      setSigningOut(false);
      setSignOutTarget(null);
    }
  };

  const handleSort = (key: typeof sortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const sorted = [...users].sort((a, b) => {
    const aVal = a[sortKey];
    const bVal = b[sortKey];
    const cmp = typeof aVal === "string"
      ? (aVal as string).localeCompare(bVal as string)
      : (aVal as number) - (bVal as number);
    return sortDir === "asc" ? cmp : -cmp;
  });

  // Totals
  const totalCpu = users.reduce((sum, u) => sum + u.cpu_total, 0);
  const totalMem = users.reduce((sum, u) => sum + u.memory_mb, 0);
  const totalProcs = users.reduce((sum, u) => sum + u.process_count, 0);

  // Filter accounts by search
  const filteredAccounts = allAccounts.filter((a) => {
    if (!accountSearch) return true;
    const q = accountSearch.toLowerCase();
    return (
      a.name.toLowerCase().includes(q) ||
      a.full_name.toLowerCase().includes(q) ||
      a.description.toLowerCase().includes(q) ||
      a.account_source.toLowerCase().includes(q)
    );
  });

  const handleRefresh = () => {
    if (activeTab === "sessions") {
      fetchUsers();
    } else {
      setAccountsLoading(true);
      fetchAccounts();
    }
  };

  return (
    <div className="flex flex-col gap-4 animate-fade-in h-full">
      {/* Toolbar */}
      <div className="flex items-center justify-between">
        {/* Tabs */}
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-surface border border-border">
          <button
            onClick={() => setActiveTab("sessions")}
            className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-[12px] font-medium transition-all duration-200
              ${activeTab === "sessions"
                ? "bg-surface-hover text-text-primary shadow-sm"
                : "text-text-tertiary hover:text-text-secondary"
              }`}
          >
            <UserCheck className="w-3.5 h-3.5" />
            Active Sessions
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ml-0.5 tabular-nums
              ${activeTab === "sessions" ? "bg-accent/20 text-accent" : "bg-border text-text-tertiary"}`}>
              {users.length}
            </span>
          </button>
          <button
            onClick={() => setActiveTab("accounts")}
            className={`flex items-center gap-1.5 h-8 px-3 rounded-md text-[12px] font-medium transition-all duration-200
              ${activeTab === "accounts"
                ? "bg-surface-hover text-text-primary shadow-sm"
                : "text-text-tertiary hover:text-text-secondary"
              }`}
          >
            <Users className="w-3.5 h-3.5" />
            All Accounts
            <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold ml-0.5 tabular-nums
              ${activeTab === "accounts" ? "bg-accent/20 text-accent" : "bg-border text-text-tertiary"}`}>
              {allAccounts.length}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {activeTab === "accounts" && (
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-text-tertiary" />
              <input
                type="text"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                placeholder="Search accounts..."
                className="h-9 pl-8 pr-3 w-[200px] rounded-lg text-[12px] font-medium
                           bg-surface border border-border text-text-primary placeholder:text-text-tertiary
                           focus:outline-none focus:border-accent/40 focus:bg-surface-hover
                           transition-all duration-200"
              />
            </div>
          )}
          <button
            onClick={handleRefresh}
            className="flex items-center gap-1.5 h-9 px-3 rounded-lg text-[12px] font-medium
                       border border-border bg-surface text-text-secondary hover:text-text-primary
                       transition-all duration-200"
            title="Refresh"
          >
            <RefreshCw className="w-4 h-4" />
            Refresh
          </button>
        </div>
      </div>

      {/* ─── ACTIVE SESSIONS TAB ─── */}
      {activeTab === "sessions" && (
        <>
          {/* Summary Cards */}
          {!loading && users.length > 0 && (
            <div className="grid grid-cols-3 gap-3">
              <div className="glass-panel p-4 flex items-center gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#60CDFF]/10">
                  <Cpu className="w-4 h-4 text-[#60CDFF]" />
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-text-tertiary font-semibold uppercase tracking-wider">Total CPU</span>
                  <span className="text-[15px] font-bold text-text-primary tabular-nums">{totalCpu.toFixed(1)}s</span>
                </div>
              </div>
              <div className="glass-panel p-4 flex items-center gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#2ed573]/10">
                  <MemoryStick className="w-4 h-4 text-[#2ed573]" />
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-text-tertiary font-semibold uppercase tracking-wider">Total Memory</span>
                  <span className="text-[15px] font-bold text-text-primary tabular-nums">
                    {totalMem >= 1024 ? `${(totalMem / 1024).toFixed(1)} GB` : `${totalMem.toFixed(0)} MB`}
                  </span>
                </div>
              </div>
              <div className="glass-panel p-4 flex items-center gap-3">
                <div className="flex items-center justify-center w-9 h-9 rounded-lg bg-[#a855f7]/10">
                  <Box className="w-4 h-4 text-[#a855f7]" />
                </div>
                <div className="flex flex-col">
                  <span className="text-[10px] text-text-tertiary font-semibold uppercase tracking-wider">Total Processes</span>
                  <span className="text-[15px] font-bold text-text-primary tabular-nums">{totalProcs}</span>
                </div>
              </div>
            </div>
          )}

          {/* Users Table */}
          <div className="glass-panel flex-1 flex flex-col overflow-hidden">
            {/* Header */}
            <div className="flex items-center px-4 h-[40px] text-[11px] font-semibold text-text-tertiary uppercase
                            tracking-wider border-b border-border bg-surface shrink-0">
              <div className="w-[36px]" />
              <button className="flex-1 flex items-center gap-1 text-left hover:text-text-secondary transition-colors"
                      onClick={() => handleSort("username")}>
                User <UserSortIcon column="username" sortKey={sortKey} sortDir={sortDir} />
              </button>
              <span className="w-[90px] text-center">Status</span>
              <span className="w-[140px] text-right">Logon Time</span>
              <button className="w-[100px] flex items-center justify-end gap-1 hover:text-text-secondary transition-colors"
                      onClick={() => handleSort("cpu_total")}>
                CPU (s) <UserSortIcon column="cpu_total" sortKey={sortKey} sortDir={sortDir} />
              </button>
              <button className="w-[100px] flex items-center justify-end gap-1 hover:text-text-secondary transition-colors"
                      onClick={() => handleSort("memory_mb")}>
                Memory <UserSortIcon column="memory_mb" sortKey={sortKey} sortDir={sortDir} />
              </button>
              <button className="w-[80px] flex items-center justify-end gap-1 hover:text-text-secondary transition-colors"
                      onClick={() => handleSort("process_count")}>
                Procs <UserSortIcon column="process_count" sortKey={sortKey} sortDir={sortDir} />
              </button>
              <div className="w-[60px]" />
            </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto">
              {loading ? (
                <div className="flex flex-col gap-0">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="flex items-center px-4 h-[52px] gap-4">
                      <div className="w-8 h-8 shimmer rounded-full" />
                      <div className="flex-1 h-3 shimmer" />
                      <div className="w-16 h-3 shimmer" />
                      <div className="w-24 h-3 shimmer" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="flex flex-col items-center justify-center h-32 gap-2">
                  <AlertTriangle className="w-5 h-5 text-danger/60" />
                  <span className="text-[13px] text-text-tertiary">{error}</span>
                  <button onClick={fetchUsers} className="text-[11px] text-accent hover:text-accent/80 transition-colors">
                    Try again
                  </button>
                </div>
              ) : sorted.length === 0 ? (
                <div className="flex items-center justify-center h-32 text-text-tertiary text-[13px]">
                  No active user sessions found
                </div>
              ) : (
                sorted.map((user, idx) => {
                  const isActive = user.status === "Active";
                  return (
                    <div
                      key={`${user.username}-${user.session_id}`}
                      className={`flex items-center px-4 h-[52px] text-[13px]
                                 transition-colors duration-150 border-b border-border
                                 ${idx % 2 === 0
                                   ? "bg-transparent hover:bg-surface-hover"
                                   : "bg-surface hover:bg-surface-hover"
                                 }`}
                    >
                      {/* Avatar */}
                      <div className="w-[36px] flex items-center justify-center shrink-0">
                        <div className={`relative w-8 h-8 rounded-full flex items-center justify-center text-[12px] font-bold
                                        ${isActive
                                          ? "bg-accent/15 text-accent"
                                          : "bg-surface-hover text-text-tertiary"
                                        }`}>
                          {user.username.charAt(0).toUpperCase()}
                          {user.is_admin && (
                            <div className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-surface flex items-center justify-center">
                              <Shield className="w-2.5 h-2.5 text-amber-400" />
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Username */}
                      <span className="flex-1 text-text-primary font-medium truncate flex items-center gap-2">
                        {user.username}
                        {user.is_admin && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-amber-400/10 text-amber-400 font-semibold border border-amber-400/20">
                            Admin
                          </span>
                        )}
                        {!user.is_admin && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-surface-hover text-text-tertiary font-semibold">
                            Standard
                          </span>
                        )}
                        {isActive && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-success/15 text-success font-semibold">
                            Active
                          </span>
                        )}
                      </span>

                      {/* Status */}
                      <span className="w-[90px] text-center">
                        <span className={`inline-flex items-center h-5 px-2 rounded-full text-[10px] font-semibold
                          ${isActive
                            ? "bg-success/15 text-success"
                            : "bg-border text-text-tertiary"
                          }`}>
                          {user.status}
                        </span>
                      </span>

                      {/* Logon Time */}
                      <span className="w-[140px] text-right text-[11px] text-text-tertiary font-mono tabular-nums">
                        {user.logon_time || "—"}
                      </span>

                      {/* CPU */}
                      <span className={`w-[100px] text-right font-mono text-[12px] tabular-nums
                        ${user.cpu_total > 100 ? "text-danger" : user.cpu_total > 30 ? "text-warning" : "text-text-secondary"}`}>
                        {user.cpu_total.toFixed(1)}
                      </span>

                      {/* Memory */}
                      <span className="w-[100px] text-right font-mono text-[12px] tabular-nums text-text-secondary">
                        {user.memory_mb >= 1024
                          ? `${(user.memory_mb / 1024).toFixed(1)} GB`
                          : `${user.memory_mb.toFixed(0)} MB`
                        }
                      </span>

                      {/* Process Count */}
                      <span className="w-[80px] text-right font-mono text-[12px] tabular-nums text-text-tertiary">
                        {user.process_count}
                      </span>

                      {/* Actions */}
                      <div className="w-[60px] flex justify-end">
                        <button
                          onClick={() => setSignOutTarget(user)}
                          className="flex items-center justify-center w-8 h-8 rounded-md
                                     text-text-tertiary hover:text-danger hover:bg-danger/10
                                     transition-all duration-200"
                          title={`Sign out ${user.username}`}
                        >
                          <LogOut className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}

      {/* ─── ALL ACCOUNTS TAB ─── */}
      {activeTab === "accounts" && (
        <div className="glass-panel flex-1 flex flex-col overflow-hidden">
          {/* Header */}
          <div className="flex items-center px-4 h-[40px] text-[11px] font-semibold text-text-tertiary uppercase
                          tracking-wider border-b border-border bg-surface shrink-0">
            <div className="w-[36px]" />
            <span className="flex-1">User</span>
            <span className="w-[150px]">Full Name</span>
            <span className="w-[100px] text-center">Type</span>
            <span className="w-[90px] text-center">Status</span>
            <span className="w-[130px] text-right">Last Logon</span>
            <span className="w-[130px] text-right">Password Set</span>
            <span className="w-[90px] text-right">Source</span>
          </div>

          {/* Body */}
          <div className="flex-1 overflow-y-auto">
            {accountsLoading ? (
              <div className="flex flex-col gap-0">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="flex items-center px-4 h-[48px] gap-4">
                    <div className="w-7 h-7 shimmer rounded-full" />
                    <div className="flex-1 h-3 shimmer" />
                    <div className="w-20 h-3 shimmer" />
                    <div className="w-16 h-3 shimmer" />
                    <div className="w-24 h-3 shimmer" />
                  </div>
                ))}
              </div>
            ) : accountsError ? (
              <div className="flex flex-col items-center justify-center h-32 gap-2">
                <AlertTriangle className="w-5 h-5 text-danger/60" />
                <span className="text-[13px] text-text-tertiary">{accountsError}</span>
                <button onClick={() => { setAccountsLoading(true); fetchAccounts(); }}
                        className="text-[11px] text-accent hover:text-accent/80 transition-colors">
                  Try again
                </button>
              </div>
            ) : filteredAccounts.length === 0 ? (
              <div className="flex items-center justify-center h-32 text-text-tertiary text-[13px]">
                {accountSearch ? "No accounts match your search" : "No local accounts found"}
              </div>
            ) : (
              filteredAccounts.map((account, idx) => (
                <div
                  key={account.name}
                  className={`flex items-center px-4 h-[48px] text-[13px]
                             transition-colors duration-150 border-b border-border
                             ${idx % 2 === 0
                               ? "bg-transparent hover:bg-surface-hover"
                               : "bg-surface hover:bg-surface-hover"
                             }`}
                >
                  {/* Avatar */}
                  <div className="w-[36px] flex items-center justify-center shrink-0">
                    <div className={`relative w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold
                                    ${account.enabled
                                      ? account.is_admin
                                        ? "bg-amber-400/15 text-amber-400"
                                        : "bg-accent/15 text-accent"
                                      : "bg-surface-hover text-text-tertiary"
                                    }`}>
                      {account.name.charAt(0).toUpperCase()}
                      {account.is_admin && (
                        <div className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#1a1a2e] flex items-center justify-center">
                          <Shield className="w-2 h-2 text-amber-400" />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Username */}
                  <span className="flex-1 text-text-primary font-medium truncate">
                    {account.name}
                  </span>

                  {/* Full Name */}
                  <span className="w-[150px] text-text-secondary text-[12px] truncate">
                    {account.full_name || "—"}
                  </span>

                  {/* Type */}
                  <span className="w-[100px] flex justify-center">
                    {account.is_admin ? (
                      <span className="inline-flex items-center gap-1 h-5 px-2 rounded-full text-[10px] font-semibold
                                       bg-amber-400/10 text-amber-400 border border-amber-400/20">
                        <Shield className="w-2.5 h-2.5" />
                        Admin
                      </span>
                    ) : (
                      <span className="inline-flex items-center h-5 px-2 rounded-full text-[10px] font-semibold
                                       bg-surface-hover text-text-tertiary">
                        Standard
                      </span>
                    )}
                  </span>

                  {/* Status */}
                  <span className="w-[90px] flex justify-center">
                    <span className={`inline-flex items-center h-5 px-2 rounded-full text-[10px] font-semibold
                      ${account.enabled
                        ? "bg-success/15 text-success"
                        : "bg-danger/15 text-danger"
                      }`}>
                      {account.enabled ? "Enabled" : "Disabled"}
                    </span>
                  </span>

                  {/* Last Logon */}
                  <span className="w-[130px] text-right text-[11px] text-text-tertiary font-mono tabular-nums">
                    {account.last_logon || "—"}
                  </span>

                  {/* Password Set */}
                  <span className="w-[130px] text-right text-[11px] text-text-tertiary font-mono tabular-nums">
                    {account.password_last_set || "—"}
                  </span>

                  {/* Source */}
                  <span className="w-[90px] text-right text-[11px] text-text-tertiary">
                    {account.account_source || "—"}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Sign Out Confirmation Modal */}
      {signOutTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget && !signingOut) {
              setSignOutTarget(null);
            }
          }}
        >
          <div
            ref={signOutDialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={signOutTitleId}
            className="glass-panel-strong w-[380px] max-w-[92vw] p-6 flex flex-col gap-4 animate-slide-up"
          >
            <div className="flex items-center gap-3">
              <div className="flex items-center justify-center w-10 h-10 rounded-full bg-danger/15">
                <LogOut className="w-5 h-5 text-danger" />
              </div>
              <div>
                <h3 id={signOutTitleId} className="text-[14px] font-semibold text-text-primary">Sign Out User</h3>
                <p className="text-[12px] text-text-secondary">This will end their session</p>
              </div>
            </div>

            <p className="text-[13px] text-text-secondary leading-relaxed">
              Are you sure you want to sign out{" "}
              <span className="font-semibold text-text-primary">{signOutTarget.username}</span>?
              Any unsaved work in their session will be lost.
            </p>

            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-warning/10 border border-warning/20">
              <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0" />
              <span className="text-[11px] text-warning/80">
                {signOutTarget.process_count} running process{signOutTarget.process_count !== 1 ? "es" : ""} will be terminated
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSignOutTarget(null)}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium
                           bg-surface-hover text-text-secondary hover:bg-surface-hover
                           transition-colors duration-200 border border-border"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="h-8 px-4 rounded-lg text-[12.5px] font-medium
                           bg-danger/90 text-white hover:bg-danger
                           disabled:opacity-50 transition-colors duration-200"
              >
                {signingOut ? "Signing out..." : "Sign Out"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
