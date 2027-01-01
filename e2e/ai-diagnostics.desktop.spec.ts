import fs from "node:fs";
import path from "node:path";
import { test, expect } from "./fixtures/tauriDesktop";
import { startMockOllamaServer } from "./fixtures/mockOllamaServer";

function getSensitiveEnvValues(): string[] {
  return [process.env.COMPUTERNAME, process.env.USERNAME]
    .filter((v): v is string => typeof v === "string" && v.trim().length >= 3)
    .map((v) => v.trim());
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertNoRawPii(text: string, label: string): void {
  for (const secret of getSensitiveEnvValues()) {
    const re = new RegExp(`\\b${escapeRegExp(secret)}\\b`, "i");
    expect(re.test(text), `${label} must not leak raw identifier "${secret}"`).toBe(false);
  }
}

test.describe("Local AI Diagnostics Hub — Real Desktop WebView2 E2E", () => {
  test("real desktop launch, opt-in consent gate, deterministic scan & PII-scrubbed dossier drawer", async ({
    desktopApp,
  }) => {
    const { page, pageErrors } = desktopApp;

    const hasTauri = await page.evaluate(() => "__TAURI_INTERNALS__" in window);
    expect(hasTauri).toBe(true);

    // Navigate to AI Diagnostics via Sidebar
    await page.getByRole("button", { name: /^AI Diagnostics$/i }).first().click();

    // Opt-in gate is enforced by default
    await expect(page.getByText("Local AI Diagnostics Setup")).toBeVisible();
    await expect(
      page.getByRole("button", { name: /Continue to Local AI Setup/i })
    ).toBeDisabled();

    // Zero-dead-end deterministic scan works before enabling AI
    await page.getByRole("button", { name: /Run Deterministic Scan Now/i }).first().click();

    await expect(page.getByText("Deterministic System Statistics")).toBeVisible({
      timeout: 90_000,
    });
    await expect(page.getByText(/Overall Assessment/i).first()).toBeVisible();

    // Inspect Evidence Dossier drawer
    await page.getByRole("button", { name: /Inspect Evidence Dossier/i }).click();
    const drawer = page.getByRole("dialog", { name: /Inspect Evidence Dossier/i });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByText("Estimated Prompt Tokens")).toBeVisible();
    await expect(drawer.getByText(/Total Redactions:/i)).toBeVisible();

    const tokensText = await drawer
      .locator("text=Estimated Prompt Tokens")
      .locator("..")
      .innerText();
    const tokenMatch = tokensText.replace(/,/g, "").match(/\b(\d+)\b/);
    expect(tokenMatch, `Expected numeric token estimate in "${tokensText}"`).not.toBeNull();
    const tokenCount = Number(tokenMatch![1]);
    expect(tokenCount).toBeGreaterThan(0);
    expect(tokenCount).toBeLessThanOrEqual(3800);

    const xmlPreview = await drawer.locator("pre").innerText();
    expect(xmlPreview).toContain("<evidence_dossier");
    expect(xmlPreview).toContain("</evidence_dossier>");
    assertNoRawPii(xmlPreview, "Evidence Dossier XML preview");

    // Escape closes the modal drawer cleanly (WCAG focus trap behavior)
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();

    expect(pageErrors).toEqual([]);
  });

  test("3-step setup wizard, loopback guardrail, real Rust->HTTP AI scan, validator blocking, playbook pin, follow-up Q&A, Smart Alerts mirroring, mute & history cleanup", async ({
    desktopApp,
  }) => {
    test.setTimeout(180_000);
    const { page, aiDataDir, pageErrors } = desktopApp;
    const mockOllama = await startMockOllamaServer();

    try {
      // Navigate to AI Diagnostics
      await page.getByRole("button", { name: /^AI Diagnostics$/i }).first().click();
      await expect(page.getByText("Local AI Diagnostics Setup")).toBeVisible();

      // Step 1: Opt in to strictly local-only AI processing
      await page
        .getByLabel("Enable Local AI Diagnostics and accept local-only processing")
        .check();
      await page.getByRole("button", { name: /Continue to Local AI Setup/i }).click();

      // Step 2: Loopback guardrail blocks remote endpoints
      const endpointInput = page.locator("#ai-endpoint-input");
      await expect(endpointInput).toBeVisible();
      await endpointInput.fill("https://evil.example.com");
      await expect(
        page.getByText(/v1 AI Diagnostics only allows loopback endpoints/i)
      ).toBeVisible();

      // Switch to real local loopback mock Ollama server
      await endpointInput.fill(mockOllama.url);
      await page.getByRole("button", { name: /Test \/ Refresh/i }).click();
      await expect(
        page.getByText(/Local AI Ready \(1 model available\)/i)
      ).toBeVisible({ timeout: 20_000 });

      // Step 3: Enable Smart Alerts mirroring & run Quick Check
      await page.getByRole("button", { name: /Continue to Scan Mode/i }).click();
      const mirrorSwitch = page.getByRole("switch", {
        name: "Mirror Findings to Smart Alerts",
      });
      if ((await mirrorSwitch.getAttribute("aria-checked")) !== "true") {
        await mirrorSwitch.click();
      }
      await expect(mirrorSwitch).toHaveAttribute("aria-checked", "true");

      await page.getByRole("button", { name: /Finish & Run Quick Check/i }).click();

      // Wait for real Rust collector + Rust reqwest -> mockOllama /api/chat -> validator.rs
      await expect(page.getByText("Deterministic System Statistics")).toBeVisible({
        timeout: 90_000,
      });
      await expect(page.getByText("E2E Grounded Critical Signal")).toBeVisible({
        timeout: 90_000,
      });

      // Verify Rust actually sent the scrubbed <evidence_dossier> over loopback HTTP
      expect(mockOllama.chatRequests.length).toBeGreaterThanOrEqual(1);
      const scanReq = mockOllama.chatRequests[0];
      expect(scanReq.rawPrompt).toContain("<evidence_dossier");
      assertNoRawPii(scanReq.rawPrompt, "HTTP /api/chat prompt");

      // Verify validator.rs blocked unsafe Defender-disabling advice & dropped hallucinated E999 finding
      await expect(page.getByText(/1 unsafe finding\(s\) blocked/i)).toBeVisible();
      await expect(page.getByText("Disable Windows Defender")).toHaveCount(0);
      await expect(page.getByText("E2E Hallucinated Signal")).toHaveCount(0);

      // Expand cited evidence chip on the valid finding
      const findingCard = page.locator("article", {
        hasText: "E2E Grounded Critical Signal",
      });
      const firstChip = findingCard.locator("button[aria-expanded]").first();
      await firstChip.click();
      await expect(firstChip).toHaveAttribute("aria-expanded", "true");

      // Pin to Playbook and close drawer so it doesn't interfere with follow-up input
      await findingCard.getByRole("button", { name: /Pin to Playbook/i }).click();
      const playbookClose = page.getByRole("button", { name: "Close playbook drawer" });
      await expect(playbookClose).toBeVisible();
      await playbookClose.click();

      // Scoped Follow-Up Q&A (grounded in saved scrubbed dossier)
      const followupInput = page.getByLabel("Follow-up question");
      await followupInput.fill("Explain this finding simply");
      await page.getByRole("button", { name: /^Send$/i }).click();
      await expect(
        page.getByText(/read-only grounded E2E follow-up explanation/i)
      ).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText("1 / 6 turns")).toBeVisible();

      // Smart Alerts mirroring + click-to-deep-link back to AI Diagnostics
      await page.getByRole("button", { name: /^Smart Alerts$/i }).first().click();
      await page.getByRole("button", { name: /^History$/i }).click();
      const mirroredAlert = page.getByRole("button", {
        name: /E2E Grounded Critical Signal/i,
      });
      await expect(mirroredAlert).toBeVisible();
      await expect(mirroredAlert.getByText("AI Diagnostics", { exact: true })).toBeVisible();
      await mirroredAlert.click();

      // Confirm deep-link navigated back to AI Diagnostics and highlighted the finding
      await expect(
        page.locator("article", { hasText: "E2E Grounded Critical Signal" })
      ).toBeVisible();

      // Mute Pattern and verify isolated %APPDATA% persistence
      await page
        .locator("article", { hasText: "E2E Grounded Critical Signal" })
        .getByRole("button", { name: /Mute Pattern/i })
        .click();
      await expect(page.getByRole("button", { name: /Muted \(1\)/i })).toBeVisible();

      const mutedJsonPath = path.join(aiDataDir, "muted_patterns.json");
      await expect
        .poll(() => fs.existsSync(mutedJsonPath), { timeout: 10_000 })
        .toBe(true);

      // History drawer -> Clear All AI History
      await page.getByRole("button", { name: /History \(/i }).click();
      await page.getByRole("button", { name: /Clear All AI History/i }).click();
      await expect(page.getByText("No saved AI diagnostic scans yet.")).toBeVisible();

      expect(pageErrors).toEqual([]);
    } finally {
      await mockOllama.close();
    }
  });

  test.describe("Live Ollama", () => {
    test.skip(
      !process.env.E2E_LIVE_OLLAMA,
      "Set E2E_LIVE_OLLAMA=1 to run against live local Ollama"
    );

    test("live Ollama gemma3:4b end-to-end scan (@live-ollama)", async ({ desktopApp }) => {
      const { page, pageErrors } = desktopApp;

    await page.getByRole("button", { name: /^AI Diagnostics$/i }).first().click();
    await page
      .getByLabel("Enable Local AI Diagnostics and accept local-only processing")
      .check();
    await page.getByRole("button", { name: /Continue to Local AI Setup/i }).click();

    await page.locator("#ai-endpoint-input").fill("http://127.0.0.1:11434");
    await page.getByRole("button", { name: /Test \/ Refresh/i }).click();

    // If Ollama is sleeping, start it from the Setup Wizard
    const startOllamaBtn = page.getByRole("button", { name: /Start Ollama/i });
    const readyBanner = page.getByText(/Local AI Ready/i);
    await expect(startOllamaBtn.or(readyBanner)).toBeVisible({ timeout: 20_000 });
    if (await startOllamaBtn.isVisible()) {
      await startOllamaBtn.click();
    }
    await expect(readyBanner).toBeVisible({ timeout: 30_000 });

    await page.getByRole("button", { name: /Continue to Scan Mode/i }).click();
    await page.getByRole("button", { name: /Finish & Run Quick Check/i }).click();

    await expect(page.getByText("Deterministic System Statistics")).toBeVisible({
      timeout: 90_000,
    });
    await expect(page.getByText(/AI analysis completed using/i)).toBeVisible({
      timeout: 90_000,
    });

    const followupInput = page.getByLabel("Follow-up question");
    await followupInput.fill("Summarize the single most important health signal.");
    await page.getByRole("button", { name: /^Send$/i }).click();
    await expect(page.getByText("1 / 6 turns")).toBeVisible({ timeout: 90_000 });

      expect(pageErrors).toEqual([]);
    });
  });
});
