import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import AiDiagnostics, {
  buildHtmlReport,
  escapeHtml,
  toDiagnosedIssue,
} from "./AiDiagnostics";
import SmartAlerts from "./SmartAlerts";
import {
  AiDiagnosticsProvider,
  mirrorFindingsToSmartAlerts,
  SMART_ALERT_HISTORY_KEY,
} from "../contexts/AiDiagnosticsContext";
import { DEFAULT_SETTINGS, STORAGE_KEY } from "../hooks/useSettings";
import { api } from "../api";
import type {
  AiDiagnosticReport,
  AiFinding,
  AiProgressEvent,
  LocalAiStatus,
  PullProgressEvent,
} from "../types";

const mockNavigate = vi.fn();
const mockPinIssue = vi.fn();
const mockShowToast = vi.fn();
const mockClearIntent = vi.fn();
let mockIntent: { targetPage?: string; query?: string; toolId?: string; nonce: number } | null =
  null;

vi.mock("@tauri-apps/plugin-shell", () => ({
  open: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../contexts/AppContexts", () => ({
  useNavigate: () => mockNavigate,
  usePageVisible: () => true,
  useAdmin: () => ({ isAdmin: false, promptAdmin: vi.fn() }),
  useTheme: () => ({ theme: "dark", toggleTheme: vi.fn() }),
}));

vi.mock("./Layout", () => ({
  usePageVisible: () => true,
  useNavigate: () => mockNavigate,
}));

vi.mock("../hooks/useNavigationIntent", () => ({
  useNavigationIntent: () => ({
    intent: mockIntent,
    navigateWithIntent: mockNavigate,
    clearIntent: mockClearIntent,
  }),
}));

vi.mock("./PlaybookDrawer", () => ({
  usePlaybook: () => ({
    pinIssue: mockPinIssue,
  }),
}));

vi.mock("./ToastProvider", () => ({
  useToast: () => ({
    showToast: mockShowToast,
  }),
}));

vi.mock("../api", () => ({
  api: {
    aiDiagnostics: {
      detectLocalAi: vi.fn(),
      installOllama: vi.fn(),
      startOllamaService: vi.fn(),
      pullOllamaModel: vi.fn(),
      cancelOllamaPull: vi.fn().mockResolvedValue(undefined),
      runAiDiagnosticScan: vi.fn(),
      cancelAiDiagnosticScan: vi.fn().mockResolvedValue(undefined),
      askAiFollowup: vi.fn(),
      getAiScanHistory: vi.fn().mockResolvedValue([]),
      getAiScanReport: vi.fn(),
      clearAiHistory: vi.fn().mockResolvedValue(undefined),
      getMutedPatterns: vi.fn().mockResolvedValue([]),
      muteAiPattern: vi.fn().mockResolvedValue([]),
      unmuteAiPattern: vi.fn().mockResolvedValue([]),
    },
    maintenance: {
      getDefaultAlertRules: vi.fn().mockResolvedValue([]),
      checkAlerts: vi.fn().mockResolvedValue({ fired: [], cpu_pct: 12, ram_pct: 40, checked_at: 1000 }),
    },
  },
}));

function makeLocalStatus(
  state: LocalAiStatus["state"],
  overrides: Partial<LocalAiStatus> = {}
): LocalAiStatus {
  return {
    state,
    provider_kind: "ollama",
    endpoint: "http://127.0.0.1:11434",
    ollama_installed: state !== "ollama_missing",
    ollama_path: state === "ollama_missing" ? null : "C:\\Users\\Test\\Ollama\\ollama.exe",
    provider_reachable: state === "no_models" || state === "ready",
    installed_models:
      state === "ready"
        ? [
            {
              name: "gemma3:4b",
              size_bytes: 3_300_000_000,
              modified_at: "2027-01-01T00:00:00Z",
              parameter_size: "4B",
              quantization_level: "Q4_K_M",
            },
            {
              name: "qwen2.5:14b",
              size_bytes: 9_000_000_000,
              modified_at: "2027-01-01T00:00:00Z",
              parameter_size: "14B",
              quantization_level: "Q4_K_M",
            },
          ]
        : [],
    hardware: {
      tier: "high",
      total_ram_gb: 31.8,
      available_ram_gb: 21.4,
      gpu_name: "NVIDIA GeForce RTX 3090 Ti",
      gpu_vram_gb: 24.0,
      gpu_vram_wmi_capped: false,
      free_disk_gb: 512.0,
      recommended_models: [
        {
          name: "gemma3:12b",
          label: "Gemma 3 12B",
          size_gb: 8.1,
          tier: "high",
          description: "High-accuracy local reasoning",
          recommended_for_hardware: true,
        },
        {
          name: "gemma3:4b",
          label: "Gemma 3 4B",
          size_gb: 3.3,
          tier: "compact",
          description: "Fast lightweight diagnostics",
          recommended_for_hardware: false,
        },
      ],
    },
    message: `Status: ${state}`,
    ...overrides,
  };
}

function makeReport(overrides: Partial<AiDiagnosticReport> = {}): AiDiagnosticReport {
  const finding: AiFinding = {
    id: "finding-1",
    pattern_key: "nvme_wear_warning",
    severity: "critical",
    confidence: "High",
    title: "NVMe Drive Wear & Read Errors Detected",
    explanation: "Correlated NVMe controller timeout and SMART read errors.",
    evidence_ids: ["E01", "E02"],
    cited_evidence: [
      {
        id: "E01",
        source: "Hardware",
        category: "disk_smart",
        severity: "critical",
        summary: "NVMe wear 92%, read_errors=14",
        count: 1,
      },
      {
        id: "E02",
        source: "System",
        category: "event_log",
        severity: "warning",
        summary: "stornvme Event 153 reset",
        count: 4,
      },
    ],
    target_page: "hardware",
    recommended_solution_id: "systeminfo",
    resolved_solution: {
      id: "systeminfo",
      title: "Inspect System Info",
      description: "Read-only system configuration summary",
      risk_level: "safe",
      requires_admin: false,
      estimated_time: "5s",
      creates_backup: false,
      action: { kind: "run_cli_tool", tool_id: "systeminfo" },
    },
    source: "ai",
  };

  return {
    scan_id: "scan-2027-01-01-01",
    scanned_at: "2027-01-01T00:15:00Z",
    scan_mode: "quick",
    provider_kind: "ollama",
    model_used: "gemma3:4b",
    ai_status: "completed",
    fallback_reason: null,
    duration_ms: 4200,
    overall_assessment: "1 critical storage correlation requires attention.",
    deterministic_stats: {
      health_score: 72,
      health_grade: "C",
      cpu_usage_pct: 18,
      ram_usage_pct: 42,
      available_ram_gb: 18.4,
      total_ram_gb: 31.8,
      critical_events_count: 1,
      error_events_count: 3,
      warning_events_count: 6,
      benign_noise_filtered: 28,
      minidump_count: 0,
      reliability_failures_count: 1,
      probes_passed: 5,
      probes_warning: 1,
      probes_critical: 0,
      stopped_auto_services: 0,
    },
    findings: [finding],
    muted_count: 0,
    blocked_findings_count: 0,
    dossier: {
      scan_id: "scan-2027-01-01-01",
      scan_mode: "quick",
      generated_at: "2027-01-01T00:15:00Z",
      is_admin: false,
      deterministic_stats: {
        health_score: 72,
        health_grade: "C",
        cpu_usage_pct: 18,
        ram_usage_pct: 42,
        available_ram_gb: 18.4,
        total_ram_gb: 31.8,
        critical_events_count: 1,
        error_events_count: 3,
        warning_events_count: 6,
        benign_noise_filtered: 28,
        minidump_count: 0,
        reliability_failures_count: 1,
        probes_passed: 5,
        probes_warning: 1,
        probes_critical: 0,
        stopped_auto_services: 0,
      },
      security_summary: {
        is_admin: false,
        security_admin_collected: false,
        skipped_reason: "Skipped (requires Admin)",
        defender_enabled: true,
        rtp_enabled: true,
        firewall_enabled: true,
        uac_enabled: true,
        open_ports_count: 4,
        failed_logons_24h: null,
        account_lockouts_7d: null,
        admin_account_changes_7d: null,
        audit_log_cleared_7d: null,
        defender_threat_events_7d: 0,
        path_anomaly_flag: false,
        encoded_powershell_flag: false,
      },
      evidence_items: finding.cited_evidence,
      redaction_report: {
        user_paths_redacted: 3,
        domain_users_redacted: 2,
        sids_redacted: 4,
        ips_redacted: 1,
        hostnames_redacted: 1,
        emails_redacted: 0,
        total_redactions: 11,
      },
      estimated_tokens: 2450,
      prompt_xml: "<evidence_dossier><item id=\"E01\">NVMe wear 92%</item></evidence_dossier>",
    },
    trend_diff: {
      previous_scan_id: "scan-2027-01-01-00",
      previous_scanned_at: "2027-01-01T00:00:00Z",
      health_score_delta: -8,
      critical_delta: 1,
      warning_delta: 0,
      new_finding_titles: ["NVMe Drive Wear & Read Errors Detected"],
      resolved_finding_titles: [],
    },
    ...overrides,
  };
}

function renderHub() {
  return render(
    <AiDiagnosticsProvider>
      <AiDiagnostics />
    </AiDiagnosticsProvider>
  );
}

describe("AiDiagnostics Hub & Components", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    mockIntent = null;
  });

  it("renders consent gate by default (disabled) and supports zero-dead-end Deterministic Scan Now", async () => {
    const detReport = makeReport({
      ai_status: "fallback_deterministic",
      model_used: "",
      fallback_reason: "Deterministic mode requested",
    });
    vi.mocked(api.aiDiagnostics.runAiDiagnosticScan).mockResolvedValueOnce(detReport);

    renderHub();

    expect(screen.getByText("Local AI Diagnostics Setup")).toBeInTheDocument();
    expect(screen.getByText(/Strictly Local-Only Processing/i)).toBeInTheDocument();
    expect(screen.getByText("Hostname")).toBeInTheDocument();
    expect(screen.getByText("Raw Security log text")).toBeInTheDocument();

    const continueBtn = screen.getByRole("button", { name: /Continue to Local AI Setup/i });
    expect(continueBtn).toBeDisabled();

    // Zero-dead-end deterministic fallback works immediately without opt-in
    const detBtn = screen.getAllByRole("button", { name: /Run Deterministic Scan Now/i })[0];
    fireEvent.click(detBtn);

    await waitFor(() => {
      expect(api.aiDiagnostics.runAiDiagnosticScan).toHaveBeenCalledWith(
        expect.objectContaining({ deterministic_only: true }),
        expect.any(Function)
      );
    });

    expect(await screen.findByText("NVMe Drive Wear & Read Errors Detected")).toBeInTheDocument();
    expect(screen.getByText("Skipped (requires Admin)")).toBeInTheDocument();
  });

  it("renders 4-state detectLocalAi cards and hardware tier badges across ollama_missing, ollama_stopped, no_models, ready", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        aiDiagnosticsEnabled: true,
        aiConsentAccepted: true,
      })
    );

    // 1. ollama_missing
    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValueOnce(
      makeLocalStatus("ollama_missing")
    );
    const { unmount } = renderHub();
    fireEvent.click(screen.getByRole("button", { name: /Setup \/ Settings/i }));
    fireEvent.click(screen.getByRole("tab", { name: /2\. Local AI Provider/i }));

    expect(await screen.findByText("Ollama Not Found on This PC")).toBeInTheDocument();
    expect(screen.getByText("High Tier")).toBeInTheDocument();
    expect(screen.getByText(/24\.0 GB \(NVIDIA GeForce RTX 3090 Ti\)/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Install Ollama \(winget\)/i })).toBeInTheDocument();
    unmount();

    // 2. ollama_stopped
    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValueOnce(
      makeLocalStatus("ollama_stopped")
    );
    const r2 = renderHub();
    fireEvent.click(screen.getByRole("button", { name: /Setup \/ Settings/i }));
    fireEvent.click(screen.getByRole("tab", { name: /2\. Local AI Provider/i }));
    expect(await screen.findByText("Ollama Is Installed but Stopped")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start Ollama" })).toBeInTheDocument();
    r2.unmount();

    // 3. no_models with pull progress + cancel
    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValueOnce(
      makeLocalStatus("no_models")
    );
    vi.mocked(api.aiDiagnostics.pullOllamaModel).mockImplementation(
      (_endpoint, _model, onProgress) =>
        new Promise<void>((resolve) => {
          onProgress({
            model: "gemma3:12b",
            status: "downloading layers",
            completed: 500_000_000,
            total: 1_000_000_000,
            percent: 50,
            done: false,
            error: null,
          } satisfies PullProgressEvent);
          setTimeout(resolve, 20);
        })
    );
    const r3 = renderHub();
    fireEvent.click(screen.getByRole("button", { name: /Setup \/ Settings/i }));
    fireEvent.click(screen.getByRole("tab", { name: /2\. Local AI Provider/i }));
    expect(await screen.findByText("No Models Installed Yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Pull gemma3:12b/i }));
    expect(await screen.findByText("downloading layers")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    r3.unmount();

    // 4. ready
    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValueOnce(makeLocalStatus("ready"));
    renderHub();
    fireEvent.click(screen.getByRole("button", { name: /Setup \/ Settings/i }));
    fireEvent.click(screen.getByRole("tab", { name: /2\. Local AI Provider/i }));
    expect(await screen.findByText(/Local AI Ready/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Active Model:")).toHaveValue("gemma3:4b");
  });

  it("renders live 8-step progress feed and allows cancelling active scan", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        aiDiagnosticsEnabled: true,
        aiConsentAccepted: true,
      })
    );

    let resolveScan!: (r: AiDiagnosticReport) => void;
    vi.mocked(api.aiDiagnostics.runAiDiagnosticScan).mockImplementation(
      (_cfg, onProgress) =>
        new Promise<AiDiagnosticReport>((resolve) => {
          resolveScan = resolve;
          onProgress({
            step_index: 1,
            total_steps: 8,
            step_id: "hardware_resources",
            title: "Hardware, RAM, GPU & Disk Health",
            detail: "Collected 2 disks",
            status: "done",
            elapsed_ms: 120,
            counts: { disks: 2 },
          } satisfies AiProgressEvent);
          onProgress({
            step_index: 7,
            total_steps: 8,
            step_id: "llm_inference",
            title: "Local AI Reasoning",
            detail: "Running gemma3:4b...",
            status: "running",
            elapsed_ms: 1850,
            counts: null,
          } satisfies AiProgressEvent);
        })
    );

    renderHub();

    fireEvent.click(screen.getAllByRole("button", { name: /Run Quick Check/i })[0]);

    expect(await screen.findByText("1/8")).toBeInTheDocument();
    expect(screen.getByText("Hardware, RAM, GPU & Disk Health")).toBeInTheDocument();
    expect(screen.getByText("disks: 2")).toBeInTheDocument();
    expect(screen.getByText("7/8")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Cancel$/i }));
    await waitFor(() => {
      expect(api.aiDiagnostics.cancelAiDiagnosticScan).toHaveBeenCalledTimes(1);
    });

    resolveScan(makeReport());
    expect(await screen.findByText("NVMe Drive Wear & Read Errors Detected")).toBeInTheDocument();
  });

  it("supports cited evidence chips, Pin to Playbook adapter, Mute pattern, Dossier Drawer, and Follow-Up Q&A", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        aiDiagnosticsEnabled: true,
        aiConsentAccepted: true,
        aiSelectedModel: "gemma3:4b",
      })
    );

    const report = makeReport();
    vi.mocked(api.aiDiagnostics.runAiDiagnosticScan).mockResolvedValueOnce(report);
    vi.mocked(api.aiDiagnostics.muteAiPattern).mockResolvedValueOnce([
      {
        pattern_key: "nvme_wear_warning",
        title: report.findings[0].title,
        category: "hardware",
        muted_at: "2027-01-01",
      },
    ]);
    vi.mocked(api.aiDiagnostics.askAiFollowup).mockResolvedValueOnce({
      answer: "Blocked unsafe reply.",
      cited_evidence_ids: ["E01"],
      blocked_by_guardrail: true,
    });

    // Verify explicit adapter contract
    const adapted = toDiagnosedIssue(report.findings[0]);
    expect(adapted.category).toBe("AI Diagnostics");
    expect(adapted.evidence).toEqual([
      "[E01] NVMe wear 92%, read_errors=14",
      "[E02] stornvme Event 153 reset",
    ]);
    expect(adapted.solutions).toHaveLength(1);

    renderHub();
    fireEvent.click(screen.getAllByRole("button", { name: /Run Quick Check/i })[0]);

    expect(await screen.findByText("NVMe Drive Wear & Read Errors Detected")).toBeInTheDocument();
    expect(screen.getByText(/Trend vs\. scan-2027-01-01-00/)).toBeInTheDocument();

    // Expand cited evidence chips
    fireEvent.click(screen.getByRole("button", { name: "E01" }));
    expect(screen.getByText(/NVMe wear 92%, read_errors=14/)).toBeInTheDocument();

    // Pin to Playbook
    fireEvent.click(screen.getByRole("button", { name: /Pin to Playbook/i }));
    expect(mockPinIssue).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "finding-1",
        category: "AI Diagnostics",
        title: "NVMe Drive Wear & Read Errors Detected",
      })
    );

    // Open Inspect Evidence Dossier drawer
    fireEvent.click(screen.getByRole("button", { name: /Inspect Evidence Dossier/i }));
    expect(await screen.findByText("PII Redaction Report")).toBeInTheDocument();
    expect(screen.getByText("Total Redactions: 11")).toBeInTheDocument();
    expect(screen.getByText(/2,000–3,800 token budget/i)).toBeInTheDocument();
    expect(screen.getByText(/<evidence_dossier><item id="E01">/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Close Evidence Dossier drawer/i }));

    // Follow-Up Q&A with guardrail notice
    const input = screen.getByLabelText("Follow-up question");
    fireEvent.change(input, { target: { value: "Should I disable Defender?" } });
    fireEvent.click(screen.getByRole("button", { name: /Send/i }));

    expect(await screen.findByText(/Guardrail notice:/i)).toBeInTheDocument();
    expect(screen.getByText("1 / 6 turns")).toBeInTheDocument();

    // Mute pattern
    fireEvent.click(screen.getByRole("button", { name: /Mute Pattern/i }));
    await waitFor(() => {
      expect(api.aiDiagnostics.muteAiPattern).toHaveBeenCalledWith(
        "nvme_wear_warning",
        "NVMe Drive Wear & Read Errors Detected"
      );
    });
    expect(screen.queryByText("NVMe Drive Wear & Read Errors Detected")).not.toBeInTheDocument();
  });

  it("escapes HTML special characters in exported HTML reports to prevent XSS", () => {
    const xss = `<script>alert("xss")</script> & 'quoted'`;
    expect(escapeHtml(xss)).toBe(
      "&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;quoted&#39;"
    );

    const dirtyReport = makeReport({
      overall_assessment: `Assessment <img src=x onerror=alert(1)>`,
      findings: [
        {
          ...makeReport().findings[0],
          title: `Bad <b>Title</b> & "Quote"`,
          explanation: `<script>evil()</script>`,
          cited_evidence: [
            {
              id: "E01",
              source: "System<svg>",
              category: "log",
              severity: "critical",
              summary: `User 'bob' <script>alert(2)</script>`,
              count: 1,
            },
          ],
        },
      ],
    });

    const html = buildHtmlReport(dirtyReport);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("<svg>");
    expect(html).toContain("&lt;script&gt;evil()&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).toContain("&#39;bob&#39;");
  });

  it("mirrors qualifying Critical and High-confidence Warning findings to Smart Alerts with 30-min dedup and deep-links on click", async () => {
    const baseReport = makeReport({
      findings: [
        makeReport().findings[0], // critical + High
        {
          ...makeReport().findings[0],
          id: "finding-2",
          pattern_key: "warn_high",
          severity: "warning",
          confidence: "High",
          title: "High-Confidence Warning",
        },
        {
          ...makeReport().findings[0],
          id: "finding-3",
          pattern_key: "warn_medium",
          severity: "warning",
          confidence: "Medium",
          title: "Medium-Confidence Warning Should Skip",
        },
      ],
    });

    const nowMs = Date.UTC(2027, 0, 1, 0, 30, 0);
    const firstBatch = mirrorFindingsToSmartAlerts(baseReport, true, nowMs);
    expect(firstBatch).toHaveLength(2);
    expect(firstBatch.map((a) => a.title)).toEqual([
      "NVMe Drive Wear & Read Errors Detected",
      "High-Confidence Warning",
    ]);

    // Same pattern within 30 minutes is deduplicated
    const dupBatch = mirrorFindingsToSmartAlerts(baseReport, true, nowMs + 10 * 60 * 1000);
    expect(dupBatch).toHaveLength(0);

    // After 30 minutes, it can mirror again
    const laterBatch = mirrorFindingsToSmartAlerts(baseReport, true, nowMs + 31 * 60 * 1000);
    expect(laterBatch).toHaveLength(2);

    // Verify SmartAlerts displays AI Diagnostics badge and navigates on click
    const stored = JSON.parse(localStorage.getItem(SMART_ALERT_HISTORY_KEY) || "[]");
    expect(stored.length).toBeGreaterThanOrEqual(2);

    render(<SmartAlerts />);
    fireEvent.click(await screen.findByRole("button", { name: /History/i }));

    const badges = await screen.findAllByText("AI Diagnostics");
    expect(badges.length).toBeGreaterThanOrEqual(2);

    const firstRow = badges[0].closest("[role='button']") as HTMLElement;
    fireEvent.click(firstRow);

    expect(mockNavigate).toHaveBeenCalledWith("aidiagnostics", {
      query: "scan-2027-01-01-01",
      toolId: "finding-1",
    });
  });

  it("keeps Setup Wizard mounted after checking consent in Step 1 so user can advance to Step 2", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        aiDiagnosticsEnabled: false,
        aiConsentAccepted: false,
      })
    );

    render(
      <AiDiagnosticsProvider>
        <AiDiagnostics />
      </AiDiagnosticsProvider>
    );

    expect(screen.getByText("Local AI Diagnostics Setup")).toBeInTheDocument();
    const continueBtn = screen.getByRole("button", { name: /Continue to Local AI Setup/i });
    expect(continueBtn).toBeDisabled();

    fireEvent.click(
      screen.getByLabelText("Enable Local AI Diagnostics and accept local-only processing")
    );

    // Wizard must remain mounted with Continue enabled, not jump straight to empty hub
    expect(screen.getByText("Local AI Diagnostics Setup")).toBeInTheDocument();
    expect(continueBtn).toBeEnabled();

    fireEvent.click(continueBtn);
    await waitFor(() => {
      expect(screen.getByText(/Local AI Provider \(Loopback-Only\)/i)).toBeInTheDocument();
    });
  });

  it("shows readiness pill and actionable Setup Needed banners for ollama_stopped and ollama_missing", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        aiDiagnosticsEnabled: true,
        aiConsentAccepted: true,
        aiAutoStartOllama: false,
      })
    );
    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValueOnce(
      makeLocalStatus("ollama_stopped")
    );
    vi.mocked(api.aiDiagnostics.startOllamaService).mockResolvedValueOnce(
      makeLocalStatus("ready")
    );

    const { unmount } = render(
      <AiDiagnosticsProvider>
        <AiDiagnostics />
      </AiDiagnosticsProvider>
    );

    expect(await screen.findByText(/Action Needed · Ollama Stopped/i)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Setup Required" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Start Ollama Now/i }));
    await waitFor(() => {
      expect(api.aiDiagnostics.startOllamaService).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText(/AI Ready ·/i)).toBeInTheDocument();
    unmount();

    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValueOnce(
      makeLocalStatus("ollama_missing")
    );

    render(
      <AiDiagnosticsProvider>
        <AiDiagnostics />
      </AiDiagnosticsProvider>
    );

    expect(await screen.findByText(/Action Needed · Ollama Missing/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Install Ollama \(winget\)/i })
    ).toBeInTheDocument();
  });

  it("pre-populates all 8 canonical scan steps, progress bar, and Happening Now banner while scanning", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        aiDiagnosticsEnabled: true,
        aiConsentAccepted: true,
        aiSelectedModel: "gemma3:4b",
      })
    );
    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValue(makeLocalStatus("ready"));

    let resolveScan!: (report: AiDiagnosticReport) => void;
    vi.mocked(api.aiDiagnostics.runAiDiagnosticScan).mockImplementation(async (_cfg, onProgress) => {
      onProgress?.({
        step_index: 1,
        total_steps: 8,
        step_id: "hardware_resources",
        title: "Hardware, RAM, GPU & Disk Health",
        detail: "Sampling CPU, RAM, GPU VRAM, and SMART health...",
        status: "running",
        elapsed_ms: 120,
        counts: null,
      });
      return new Promise<AiDiagnosticReport>((resolve) => {
        resolveScan = resolve;
      });
    });

    render(
      <AiDiagnosticsProvider>
        <AiDiagnostics />
      </AiDiagnosticsProvider>
    );

    fireEvent.click(screen.getAllByRole("button", { name: /Run Quick Check/i })[0]);

    expect(
      await screen.findByRole("progressbar", { name: "Diagnostic scan progress" })
    ).toBeInTheDocument();
    expect(screen.getByText(/Happening Now:/i)).toBeInTheDocument();
    // All 8 canonical steps visible even though only step 1 was emitted so far
    expect(screen.getByText("1/8")).toBeInTheDocument();
    expect(screen.getByText("8/8")).toBeInTheDocument();
    expect(screen.getAllByText(/Waiting for earlier steps/i).length).toBeGreaterThanOrEqual(7);

    resolveScan(makeReport());
    expect(await screen.findByText("Deterministic System Statistics")).toBeInTheDocument();
  });

  it("shows live thinking bubble while a scoped follow-up question is pending", async () => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        aiDiagnosticsEnabled: true,
        aiConsentAccepted: true,
        aiSelectedModel: "gemma3:4b",
      })
    );
    vi.mocked(api.aiDiagnostics.detectLocalAi).mockResolvedValue(makeLocalStatus("ready"));
    vi.mocked(api.aiDiagnostics.runAiDiagnosticScan).mockResolvedValue(makeReport());

    let resolveFollowup!: (resp: {
      answer: string;
      cited_evidence_ids: string[];
      blocked_by_guardrail: boolean;
    }) => void;
    vi.mocked(api.aiDiagnostics.askAiFollowup).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFollowup = resolve;
        })
    );

    render(
      <AiDiagnosticsProvider>
        <AiDiagnostics />
      </AiDiagnosticsProvider>
    );

    fireEvent.click(screen.getAllByRole("button", { name: /Run Quick Check/i })[0]);
    expect(await screen.findByText("Deterministic System Statistics")).toBeInTheDocument();

    const input = screen.getByLabelText("Follow-up question");
    fireEvent.change(input, { target: { value: "Is my NVMe drive failing?" } });
    fireEvent.click(screen.getByRole("button", { name: /^Send$/i }));

    expect(await screen.findByText("Is my NVMe drive failing?")).toBeInTheDocument();
    expect(
      screen.getByText(/Local AI is reading your scrubbed Evidence Dossier/i)
    ).toBeInTheDocument();

    resolveFollowup({
      answer: "Yes, E01 indicates rising NVMe read errors.",
      cited_evidence_ids: ["E01"],
      blocked_by_guardrail: false,
    });

    expect(
      await screen.findByText("Yes, E01 indicates rising NVMe read errors.")
    ).toBeInTheDocument();
  });
});
