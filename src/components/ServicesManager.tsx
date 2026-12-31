import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { api } from "../api";
import { useToast } from "./ToastProvider";
import { open } from "@tauri-apps/plugin-shell";
import { useAdmin } from "./Layout";
import { useNavigationIntent } from "../hooks/useNavigationIntent";
import { useVirtualList, getRovingVirtualIndex } from "../hooks/useVirtualList";
import ConfirmDialog from "./ConfirmDialog";
import {
  Search,
  Play,
  Square,
  RefreshCw,
  RotateCw,
  XCircle,
  X,
  ChevronRight,
  FileText,
  Info,
  Cog,
  Activity,
  Hash,
  Star,
  ExternalLink,
  FolderOpen,
  Settings,
  Lock,
} from "lucide-react";
import type { ServiceInfo, ServiceInsightResult, FavoriteItem } from "../types";

type FilterTab = "all" | "running" | "stopped";


export default function ServicesManager() {
  const [services, setServices] = useState<ServiceInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const hasLoadedRef = useRef(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filter, setFilter] = useState<FilterTab>("all");
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [startTypeLoading, setStartTypeLoading] = useState(false);
  const { showToast } = useToast();
  const { intent, navigateWithIntent } = useNavigationIntent();
  const lastIntentNonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!intent || intent.nonce === lastIntentNonceRef.current) return;
    if (intent.targetPage && intent.targetPage !== "services") return;
    if (intent.tab && intent.tab !== "services") return;
    lastIntentNonceRef.current = intent.nonce;
    if (intent.query !== undefined) {
      setFilter("all");
      setSearch(intent.query);
      setDebouncedSearch(intent.query);
    }
  }, [intent]);

  /* ─── Service Insight state ─── */
  const [selectedService, setSelectedService] = useState<string | null>(null);
  const [insightData, setInsightData] = useState<ServiceInsightResult | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);
  const insightSeqRef = useRef(0);

  /* ─── Favorites state ─── */
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);

  const fetchFavorites = useCallback(async () => {
    try {
      const favs = await api.services.getFavorites();
      setFavorites(favs.filter((f) => f.item_type === "service"));
    } catch (err) {
      showToast("Failed to load favorites", "error");
    }
  }, []);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 150);
    return () => clearTimeout(timer);
  }, [search]);

  const isFavorite = (name: string) => favorites.some((f) => f.name === name);

  const handleToggleFavorite = async (svc: ServiceInfo) => {
    try {
      if (isFavorite(svc.name)) {
        await api.services.removeFavorite("service", svc.name);
      } else {
        await api.services.addFavorite({
          itemType: "service",
          name: svc.name,
          displayName: svc.display_name,
          path: null,
        });
      }
      await fetchFavorites();
    } catch (err) {
      showToast("Failed to update favorite", "error");
    }
  };

  const handleWhatIsThis = async () => {
    if (!selectedSvc) return;
    // Use service name (internal name) as it's more searchable on Microsoft docs & forums
    const serviceName = selectedSvc.name;
    const displayName = selectedSvc.display_name || selectedSvc.name;
    // Build a search query that targets Windows service documentation
    const query = encodeURIComponent(`"${serviceName}" Windows service site:learn.microsoft.com OR site:superuser.com OR site:stackoverflow.com OR "${displayName}" Windows service`);
    try {
      await open(`https://www.google.com/search?q=${query}`);
    } catch (err) {
      showToast("Failed to open browser", "error");
    }
  };

  const fetchServices = useCallback(async () => {
    if (!hasLoadedRef.current) {
      setLoading(true);
    } else {
      setRefreshing(true);
    }
    try {
      const data = await api.services.getServices();
      setServices(data);
      hasLoadedRef.current = true;
    } catch (err) {
      showToast("Failed to load services", "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchServices();
    fetchFavorites();
  }, [fetchServices, fetchFavorites]);

  /* ─── Fetch insight when service is selected ─── */
  const fetchInsight = useCallback(async (serviceName: string) => {
    const seq = ++insightSeqRef.current;
    setInsightLoading(true);
    setInsightError(null);
    setInsightData(null);
    try {
      const data = await api.services.getServiceInsights(serviceName);
      if (seq !== insightSeqRef.current) return;
      setInsightData(data);
    } catch (err) {
      if (seq !== insightSeqRef.current) return;
      setInsightError(String(err));
    } finally {
      if (seq === insightSeqRef.current) {
        setInsightLoading(false);
      }
    }
  }, []);

  const handleRowClick = (svc: ServiceInfo) => {
    if (selectedService === svc.name) {
      // Toggle off
      insightSeqRef.current++;
      setSelectedService(null);
      setInsightData(null);
      setInsightError(null);
      setInsightLoading(false);
    } else {
      setSelectedService(svc.name);
      fetchInsight(svc.name);
    }
  };

  const { isAdmin, promptAdmin } = useAdmin();
  const [confirmAction, setConfirmAction] = useState<
    | { type: "stop"; service: ServiceInfo }
    | { type: "disable_running"; service: ServiceInfo }
    | null
  >(null);

  const executeAction = async (service: ServiceInfo, action: "start" | "stop" | "restart") => {
    setActionLoading(service.name);
    try {
      const result = action === "start"
        ? await api.services.startService(service.name)
        : action === "stop"
        ? await api.services.stopService(service.name)
        : await api.services.restartService(service.name);
      showToast(result, "success");
      await fetchServices();
      // Refresh insight if the actioned service is currently selected
      if (selectedService === service.name) {
        fetchInsight(service.name);
      }
    } catch (err) {
      showToast(`Failed to ${action} ${service.display_name}`, "error");
    } finally {
      setActionLoading(null);
    }
  };

  const handleAction = async (service: ServiceInfo, action: "start" | "stop" | "restart") => {
    if (!isAdmin) {
      promptAdmin();
      return;
    }
    if (action === "stop" && service.status.toLowerCase().includes("running")) {
      setConfirmAction({ type: "stop", service });
      return;
    }
    await executeAction(service, action);
  };

  const executeSetStartType = async (
    service: ServiceInfo,
    startType: "Automatic" | "Manual" | "Disabled"
  ) => {
    setStartTypeLoading(true);
    try {
      const result = await api.services.setServiceStartType(service.name, startType);
      showToast(result, "success");
      await fetchServices();
      if (selectedService === service.name) {
        fetchInsight(service.name);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(msg || `Failed to set ${service.display_name} to ${startType}`, "error");
    } finally {
      setStartTypeLoading(false);
    }
  };

  const handleSetStartType = async (
    service: ServiceInfo,
    startType: "Automatic" | "Manual" | "Disabled"
  ) => {
    if (!isAdmin) {
      promptAdmin();
      return;
    }
    if (startType === "Disabled" && service.status.toLowerCase().includes("running")) {
      setConfirmAction({ type: "disable_running", service });
      return;
    }
    await executeSetStartType(service, startType);
  };

  const filtered = useMemo(() => services
    .filter((s) => {
      if (filter === "running") return s.status.toLowerCase().includes("running");
      if (filter === "stopped") return s.status.toLowerCase().includes("stopped");
      return true;
    })
    .filter(
      (s) =>
        s.name.toLowerCase().includes(debouncedSearch.toLowerCase()) ||
        s.display_name.toLowerCase().includes(debouncedSearch.toLowerCase())
    ), [services, filter, debouncedSearch]);

  const tabs = useMemo((): { key: FilterTab; label: string; count: number }[] => [
    { key: "all",     label: "All",     count: services.length },
    { key: "running", label: "Running", count: services.filter((s) => s.status.toLowerCase().includes("running")).length },
    { key: "stopped", label: "Stopped", count: services.filter((s) => s.status.toLowerCase().includes("stopped")).length },
  ], [services]);

  const { containerRef, virtualItems, paddingTop, paddingBottom, scrollToIndex } = useVirtualList({
    count: filtered.length,
    estimateSize: 40,
    overscan: 10,
  });

  const [focusedRowIndex, setFocusedRowIndex] = useState(0);
  const pendingFocusIndexRef = useRef<number | null>(null);

  useEffect(() => {
    setFocusedRowIndex((prev) => {
      if (filtered.length === 0) return 0;
      return Math.min(prev, filtered.length - 1);
    });
  }, [filtered.length]);

  const activeFocusedIndex =
    filtered.length > 0 ? Math.min(focusedRowIndex, filtered.length - 1) : 0;
  const isFocusedRowMounted = virtualItems.some((v) => v.index === activeFocusedIndex);
  const tabStopIndex = isFocusedRowMounted
    ? activeFocusedIndex
    : virtualItems.length > 0
      ? virtualItems[0].index
      : 0;

  const focusRowByIndex = useCallback(
    (nextIndex: number) => {
      if (filtered.length === 0) return;
      const clamped = Math.max(0, Math.min(filtered.length - 1, nextIndex));
      const existing = containerRef.current?.querySelector<HTMLElement>(
        `[data-row-index="${clamped}"]`,
      );
      if (existing && clamped === focusedRowIndex) {
        existing.focus();
        return;
      }
      pendingFocusIndexRef.current = clamped;
      setFocusedRowIndex(clamped);
      scrollToIndex(clamped, "auto");
    },
    [filtered.length, containerRef, focusedRowIndex, scrollToIndex],
  );

  useEffect(() => {
    if (pendingFocusIndexRef.current === null) return;
    const targetIdx = pendingFocusIndexRef.current;
    if (targetIdx < 0 || targetIdx >= filtered.length) {
      pendingFocusIndexRef.current = null;
      return;
    }
    const el = containerRef.current?.querySelector<HTMLElement>(
      `[data-row-index="${targetIdx}"]`,
    );
    if (el) {
      pendingFocusIndexRef.current = null;
      el.focus();
    }
  }, [focusedRowIndex, virtualItems, filtered.length, containerRef]);

  /* ─── Selected service object ─── */
  const selectedSvc = selectedService ? services.find((s) => s.name === selectedService) : null;

  return (
    <div className="flex flex-col gap-4 h-full animate-fade-in">
      {/* Toolbar */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-tertiary" />
          <input
            id="service-search"
            type="text"
            placeholder="Search services..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="glass-input w-full h-9 pl-9 pr-3 text-[13px]"
          />
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center gap-1 bg-surface rounded-lg p-0.5 border border-border">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              id={`service-filter-${tab.key}`}
              onClick={() => setFilter(tab.key)}
              className={`h-7 px-3 rounded-md text-[12px] font-medium transition-all duration-200
                ${filter === tab.key
                  ? "bg-surface-hover text-text-primary"
                  : "text-text-tertiary hover:text-text-secondary"
                }`}
            >
              {tab.label}
              <span className="ml-1.5 text-[10px] text-text-tertiary font-mono">{tab.count}</span>
            </button>
          ))}
        </div>

        <button
          id="service-refresh"
          type="button"
          aria-label="Refresh services"
          onClick={fetchServices}
          disabled={loading || refreshing}
          className="flex items-center justify-center w-9 h-9 rounded-lg
                     bg-surface border border-border text-text-secondary
                     hover:bg-surface-hover hover:text-text-primary disabled:opacity-50 transition-all duration-200"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading || refreshing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Main content area: table + insight panel */}
      <div className="flex flex-1 gap-4 min-h-0">
        {/* Table */}
        <div className={`glass-panel flex flex-col overflow-hidden transition-all duration-300 ${
          selectedService ? "flex-1 min-w-0" : "w-full"
        }`}>
          {/* Header */}
          <div className="flex items-center px-4 h-10 border-b border-border bg-surface shrink-0
                          text-[11px] font-semibold text-text-tertiary uppercase tracking-wider">
            <span className="w-[200px]">Name</span>
            <span className="flex-1">Display Name</span>
            <span className="w-[100px]">Status</span>
            <span className="w-[120px]">Startup</span>
            <span className="w-[130px] text-right">Actions</span>
          </div>

          {/* Body */}
          <div
            ref={containerRef}
            role="grid"
            aria-label="Windows services"
            aria-rowcount={filtered.length}
            className="flex-1 overflow-y-auto"
          >
            {loading ? (
              Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="flex items-center px-4 h-[40px] gap-3">
                  <div className="w-[180px] h-3 shimmer" />
                  <div className="flex-1 h-3 shimmer" />
                  <div className="w-[80px] h-5 shimmer rounded-full" />
                  <div className="w-[100px] h-3 shimmer" />
                  <div className="w-[60px] h-7 shimmer rounded-md" />
                </div>
              ))
            ) : filtered.length === 0 ? (
              <div className="flex items-center justify-center h-32 text-text-tertiary text-[13px]">
                No services found
              </div>
            ) : (
              <>
                {paddingTop > 0 && <div style={{ height: paddingTop }} aria-hidden="true" />}
                {virtualItems.map((virtualRow) => {
                  const idx = virtualRow.index;
                  const svc = filtered[idx];
                  const isRunning = svc.status.toLowerCase().includes("running");
                  const isActioning = actionLoading === svc.name;
                  const isSelected = selectedService === svc.name;
                  return (
                    <div
                      key={svc.name}
                      id={`service-row-${svc.name}`}
                      role="row"
                      aria-rowindex={virtualRow.index + 1}
                      aria-selected={isSelected}
                      data-row-index={virtualRow.index}
                      tabIndex={virtualRow.index === tabStopIndex ? 0 : -1}
                      onFocus={() => setFocusedRowIndex(virtualRow.index)}
                      onClick={() => {
                        setFocusedRowIndex(virtualRow.index);
                        handleRowClick(svc);
                      }}
                      onKeyDown={(e) => {
                        const nextIdx = getRovingVirtualIndex(
                          virtualRow.index,
                          e.key,
                          filtered.length,
                        );
                        if (nextIdx !== null) {
                          e.preventDefault();
                          focusRowByIndex(nextIdx);
                          return;
                        }
                        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          handleRowClick(svc);
                        }
                      }}
                      className={`flex items-center px-4 h-[40px] text-[13px] cursor-pointer
                                 transition-all duration-200 border-b border-border
                                 ${isSelected
                                   ? "bg-accent/[0.08] border-l-2 border-l-accent"
                                   : idx % 2 === 0
                                     ? "bg-transparent hover:bg-surface"
                                     : "bg-surface hover:bg-surface"
                                 }`}
                    >
                      <span role="gridcell" className="w-[200px] text-text-secondary truncate font-mono text-[12px]">
                        {svc.name}
                      </span>
                      <span role="gridcell" className="flex-1 text-text-primary truncate pr-2 flex items-center gap-1.5">
                        {isFavorite(svc.name) && <Star className="w-3 h-3 text-warning fill-warning shrink-0" />}
                        {svc.display_name}
                      </span>
                      <span role="gridcell" className="w-[100px]">
                        <span
                          className={`inline-flex items-center h-5 px-2.5 rounded-full text-[10px] font-semibold
                            ${isRunning
                              ? "bg-success/15 text-success"
                              : "bg-danger/15 text-danger"
                            }`}
                        >
                          {svc.status}
                        </span>
                      </span>
                      <span role="gridcell" className="w-[120px] text-text-tertiary text-[12px] truncate">
                        {svc.start_type}
                      </span>
                      <div role="gridcell" className="w-[130px] flex justify-end gap-1">
                        {isRunning ? (
                          <>
                            <button
                              id={`restart-${svc.name}`}
                              type="button"
                              aria-label={`Restart ${svc.display_name}`}
                              onClick={(e) => { e.stopPropagation(); handleAction(svc, "restart"); }}
                              disabled={isActioning}
                              className="flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium
                                         bg-accent/10 text-accent hover:bg-accent/20
                                         disabled:opacity-40 transition-all duration-200 border border-accent/20"
                              title={!isAdmin ? "Restart service (Requires Admin)" : "Restart service"}
                            >
                              {isActioning ? (
                                <RefreshCw className="w-3 h-3 animate-spin" />
                              ) : (
                                <RotateCw className="w-3 h-3" />
                              )}
                              {!isAdmin && <Lock className="w-2.5 h-2.5 opacity-75 shrink-0" aria-hidden="true" />}
                            </button>
                            <button
                              id={`stop-${svc.name}`}
                              type="button"
                              aria-label={`Stop ${svc.display_name}`}
                              onClick={(e) => { e.stopPropagation(); handleAction(svc, "stop"); }}
                              disabled={isActioning}
                              className="flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-medium
                                         bg-danger/10 text-danger hover:bg-danger/20
                                         disabled:opacity-40 transition-all duration-200 border border-danger/20"
                              title={!isAdmin ? "Stop service (Requires Admin)" : "Stop service"}
                            >
                              {isActioning ? (
                                <RefreshCw className="w-3 h-3 animate-spin" />
                              ) : (
                                <Square className="w-3 h-3" />
                              )}
                              {!isAdmin && <Lock className="w-2.5 h-2.5 opacity-75 shrink-0" aria-hidden="true" />}
                            </button>
                          </>
                        ) : (
                          <button
                            id={`start-${svc.name}`}
                            type="button"
                            aria-label={`Start ${svc.display_name}`}
                            onClick={(e) => { e.stopPropagation(); handleAction(svc, "start"); }}
                            disabled={isActioning}
                            className="flex items-center gap-1 h-7 px-2.5 rounded-md text-[11px] font-medium
                                       bg-success/10 text-success hover:bg-success/20
                                       disabled:opacity-40 transition-all duration-200 border border-success/20"
                            title={!isAdmin ? "Start service (Requires Admin)" : "Start service"}
                          >
                            {isActioning ? (
                              <RefreshCw className="w-3 h-3 animate-spin" />
                            ) : (
                              <Play className="w-3 h-3" />
                            )}
                            Start
                            {!isAdmin && <Lock className="w-2.5 h-2.5 opacity-75 shrink-0" aria-hidden="true" />}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
                {paddingBottom > 0 && <div style={{ height: paddingBottom }} aria-hidden="true" />}
              </>
            )}
          </div>
        </div>

        {/* ─── Service Insight Panel ─── */}
        {selectedService && (
          <div
            id="service-insight-panel"
            className="w-[340px] min-w-[340px] glass-panel-strong flex flex-col overflow-hidden animate-slide-in"
          >
            {/* Panel Header */}
            <div className="flex items-center justify-between px-4 h-11 border-b border-border shrink-0">
              <div className="flex items-center gap-2">
                <Info className="w-4 h-4 text-accent" />
                <span className="text-[13px] font-semibold text-text-primary">Service Insight</span>
              </div>
              <button
                id="close-insight-panel"
                type="button"
                aria-label="Close service insight panel"
                onClick={() => {
                  setSelectedService(null);
                  setInsightData(null);
                  setInsightError(null);
                }}
                className="flex items-center justify-center w-7 h-7 rounded-md
                           text-text-tertiary hover:text-text-primary hover:bg-surface-hover
                           transition-all duration-200"
                title="Close panel"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Panel Content */}
            <div className="flex-1 overflow-y-auto p-4">
              {/* Service Identity */}
              {selectedSvc && (
                <div className="mb-4">
                  <h3 className="text-[14px] font-semibold text-text-primary mb-1 leading-tight">
                    {selectedSvc.display_name}
                  </h3>
                  <span className="inline-block text-[11px] font-mono text-accent/70 bg-accent/10 px-2 py-0.5 rounded mb-3">
                    {selectedSvc.name}
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      onClick={handleWhatIsThis}
                      className="flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                                 bg-accent/10 text-accent/80 hover:bg-accent/20 hover:text-accent
                                 transition-all duration-200 border border-accent/20"
                    >
                      <ExternalLink className="w-3 h-3" />
                      What is this?
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          await api.system.openServicesMsc();
                        } catch (err) {
                          showToast("Failed to open Service Properties", "error");
                        }
                      }}
                      className="flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                                 bg-surface text-text-secondary border border-border
                                 hover:text-text-primary hover:bg-surface-hover
                                 transition-all duration-200"
                    >
                      <Settings className="w-3 h-3" />
                      Properties
                    </button>
                    <button
                      onClick={() => handleToggleFavorite(selectedSvc)}
                      className={`flex items-center gap-1.5 h-7 px-3 rounded-md text-[11px] font-medium
                                 transition-all duration-200 border
                                 ${isFavorite(selectedSvc.name)
                                   ? "bg-warning/10 text-warning border-warning/20"
                                   : "bg-surface text-text-secondary border-border hover:text-warning hover:border-warning/20"
                                 }`}
                    >
                      <Star className={`w-3 h-3 ${isFavorite(selectedSvc.name) ? "fill-warning" : ""}`} />
                      {isFavorite(selectedSvc.name) ? "Favorited" : "Favorite"}
                    </button>
                  </div>

                  {/* Startup Type Control */}
                  <div className="mt-3 pt-3 border-t border-border">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-text-tertiary">
                        Startup Type
                      </span>
                      {(selectedSvc.start_type === "Boot" || selectedSvc.start_type === "System") ? (
                        <span className="text-[10px] text-text-tertiary font-mono">
                          {selectedSvc.start_type} (Kernel)
                        </span>
                      ) : !isAdmin ? (
                        <span className="inline-flex items-center gap-1 text-[10px] text-warning font-medium">
                          <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                          Admin
                        </span>
                      ) : null}
                    </div>
                    {selectedSvc.start_type === "Boot" || selectedSvc.start_type === "System" ? (
                      <p className="text-[11px] text-text-tertiary">
                        Managed by the Windows boot loader and cannot be changed here.
                      </p>
                    ) : (
                      <div
                        role="group"
                        aria-label="Service startup type"
                        className="grid grid-cols-3 gap-1 bg-surface p-0.5 rounded-lg border border-border"
                      >
                        {(["Automatic", "Manual", "Disabled"] as const).map((mode) => {
                          const normalizedCurrent =
                            selectedSvc.start_type === "Auto" ? "Automatic" : selectedSvc.start_type;
                          const isCurrent = normalizedCurrent === mode;
                          return (
                            <button
                              key={mode}
                              type="button"
                              disabled={startTypeLoading || isCurrent}
                              onClick={() => handleSetStartType(selectedSvc, mode)}
                              className={`h-7 px-2 rounded-md text-[11px] font-medium transition-all duration-150
                                ${isCurrent
                                  ? mode === "Disabled"
                                    ? "bg-danger/15 text-danger border border-danger/25 shadow-sm"
                                    : "bg-accent/15 text-accent border border-accent/25 shadow-sm"
                                  : "text-text-secondary hover:text-text-primary hover:bg-surface-hover disabled:opacity-50"
                                }`}
                            >
                              {mode}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Loading State */}
              {insightLoading && (
                <div className="flex flex-col gap-3 mt-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="flex flex-col gap-1.5">
                      <div className="w-20 h-2.5 shimmer" />
                      <div className="w-full h-4 shimmer" />
                    </div>
                  ))}
                </div>
              )}

              {/* Error State */}
              {insightError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-danger/10 border border-danger/20 mt-2">
                  <XCircle className="w-4 h-4 text-danger shrink-0" />
                  <span className="text-[12px] text-danger/80">{insightError}</span>
                </div>
              )}

              {/* Insight Data */}
              {insightData && !insightLoading && (
                <div className="flex flex-col gap-4 mt-1">
                  {/* Description */}
                  {insightData.description && (
                    <InsightField
                      icon={<FileText className="w-3.5 h-3.5" />}
                      label="Description"
                      value={insightData.description}
                      multiline
                    />
                  )}

                  {/* Executable Path */}
                  {insightData.executable_path && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-1.5 text-text-tertiary">
                        <ChevronRight className="w-3.5 h-3.5" />
                        <span className="text-[10px] font-semibold uppercase tracking-wider">Executable Path</span>
                        <button
                          onClick={async () => {
                            try {
                              // Strip any arguments/quotes from the path for explorer
                              let cleanPath = insightData.executable_path!;
                              // Remove surrounding quotes
                              cleanPath = cleanPath.replace(/^"|"$/g, "");
                              // Take only the exe path (before any arguments)
                              const exeMatch = cleanPath.match(/^([a-zA-Z]:\\[^"]*?\.exe)/i)
                                || cleanPath.match(/^(\\\\[^"]*?\.exe)/i)
                                || cleanPath.match(/^"?([^"]+)"/)
                                || [null, cleanPath.split(" -")[0].split(" /")[0]];
                              const exePath = exeMatch[1] || cleanPath;
                              await api.system.openPathInExplorer(exePath);
                            } catch {
                              showToast("Could not open file location", "error");
                            }
                          }}
                          className="flex items-center justify-center w-5 h-5 rounded text-text-tertiary hover:text-accent hover:bg-surface-hover transition-all ml-auto"
                          title="Open containing folder"
                        >
                          <FolderOpen className="w-3 h-3" />
                        </button>
                      </div>
                      <span className="font-mono text-[11.5px] text-accent/70 bg-surface px-2.5 py-1.5 rounded-md border border-border break-all">
                        {insightData.executable_path}
                      </span>
                    </div>
                  )}

                  {/* Start Mode */}
                  {insightData.start_mode && (
                    <InsightField
                      icon={<Cog className="w-3.5 h-3.5" />}
                      label="Start Mode"
                      value={insightData.start_mode}
                    />
                  )}

                  {/* State */}
                  {insightData.state && (
                    <InsightField
                      icon={<Activity className="w-3.5 h-3.5" />}
                      label="State"
                      value={insightData.state}
                      badge={
                        insightData.state.toLowerCase() === "running"
                          ? "success"
                          : insightData.state.toLowerCase() === "stopped"
                            ? "danger"
                            : "neutral"
                      }
                    />
                  )}

                  {/* Process ID */}
                  {insightData.process_id != null && insightData.process_id > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center justify-between text-text-tertiary">
                        <div className="flex items-center gap-1.5">
                          <Hash className="w-3.5 h-3.5" />
                          <span className="text-[10px] font-semibold uppercase tracking-wider">Process ID</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            navigateWithIntent("processes", {
                              pid: insightData.process_id!,
                              query: String(insightData.process_id),
                            })
                          }
                          className="text-[11px] font-medium text-accent hover:underline"
                        >
                          View Process →
                        </button>
                      </div>
                      <span className="font-mono text-[11.5px] text-accent/70 bg-surface px-2.5 py-1.5 rounded-md border border-border">
                        {insightData.process_id}
                      </span>
                    </div>
                  )}

                  {/* No data placeholder */}
                  {!insightData.description &&
                    !insightData.executable_path &&
                    !insightData.start_mode &&
                    !insightData.state &&
                    insightData.process_id == null && (
                      <div className="text-center text-[12px] text-text-tertiary py-6">
                        No insight data available for this service.
                      </div>
                    )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Confirmation Dialog for stopping or disabling running services */}
      <ConfirmDialog
        open={confirmAction !== null}
        title={
          confirmAction?.type === "stop"
            ? "Stop Running Service"
            : "Disable Running Service"
        }
        message={
          confirmAction?.type === "stop"
            ? `Are you sure you want to stop "${confirmAction.service.display_name}" (${confirmAction.service.name})? Stopping a running Windows service may interrupt dependent system features or active applications.`
            : confirmAction
              ? `"${confirmAction.service.display_name}" (${confirmAction.service.name}) is currently running. Setting its startup type to Disabled may affect dependent Windows features and prevent it from starting on reboot.`
              : ""
        }
        confirmLabel={confirmAction?.type === "stop" ? "Stop Service" : "Disable Startup"}
        variant="warning"
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          if (!confirmAction) return;
          const pending = confirmAction;
          setConfirmAction(null);
          if (pending.type === "stop") {
            void executeAction(pending.service, "stop");
          } else {
            void executeSetStartType(pending.service, "Disabled");
          }
        }}
      />
    </div>
  );
}

/* ─── Insight Field Component ─── */
interface InsightFieldProps {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
  multiline?: boolean;
  badge?: "success" | "danger" | "neutral";
}

function InsightField({ icon, label, value, mono, multiline, badge }: InsightFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center gap-1.5 text-text-tertiary">
        {icon}
        <span className="text-[10px] font-semibold uppercase tracking-wider">{label}</span>
      </div>
      {badge ? (
        <span
          className={`inline-flex items-center self-start h-5 px-2.5 rounded-full text-[11px] font-semibold
            ${badge === "success"
              ? "bg-success/15 text-success"
              : badge === "danger"
                ? "bg-danger/15 text-danger"
                : "bg-surface-hover text-text-secondary"
            }`}
        >
          {value}
        </span>
      ) : (
        <span
          className={`text-[12.5px] leading-relaxed break-all
            ${mono
              ? "font-mono text-[11.5px] text-accent/70 bg-surface px-2.5 py-1.5 rounded-md border border-border"
              : "text-text-secondary"
            }
            ${multiline ? "whitespace-pre-wrap" : ""}
          `}
        >
          {value}
        </span>
      )}
    </div>
  );
}
