import { test as base, chromium, type Browser, type Page } from "@playwright/test";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "../..");
const VITE_DEV_URL = "http://localhost:1420";

export interface DesktopAppFixture {
  page: Page;
  appDataDir: string;
  aiDataDir: string;
  pageErrors: string[];
  binaryPath: string;
}

function getFreeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close(() => reject(new Error("Failed to allocate free loopback port")));
        return;
      }
      const { port } = address;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function httpGetOk(url: string, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      res.resume();
      resolve((res.statusCode ?? 500) >= 200 && (res.statusCode ?? 500) < 400);
    });
    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });
    req.on("error", () => resolve(false));
  });
}

async function waitForHttp(url: string, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await httpGetOk(url)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${label} at ${url}`);
}

function killProcessTree(pid: number | undefined): void {
  if (!pid || !Number.isInteger(pid)) return;
  try {
    spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {
    /* ignore if already exited */
  }
}

async function removeDirBestEffort(dirPath: string): Promise<void> {
  for (let attempt = 0; attempt < 6; attempt++) {
    try {
      fs.rmSync(dirPath, { recursive: true, force: true });
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 300));
    }
  }
}

function resolveDesktopBinary(): string {
  const envBin = process.env.E2E_TAURI_BIN?.trim();
  const binaryPath = envBin
    ? path.resolve(envBin)
    : path.resolve(REPO_ROOT, "src-tauri/target/debug/aio-troubleshooter.exe");
  if (!fs.existsSync(binaryPath)) {
    throw new Error(
      `Compiled Tauri desktop binary not found at "${binaryPath}". Build it first (e.g. cargo build --manifest-path src-tauri/Cargo.toml) or set E2E_TAURI_BIN.`
    );
  }
  return binaryPath;
}

async function findTauriPage(browser: Browser, timeoutMs = 25_000): Promise<Page> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const ctx of browser.contexts()) {
      for (const candidate of ctx.pages()) {
        const url = candidate.url();
        if (
          url.includes("localhost:1420") ||
          url.includes("127.0.0.1:1420") ||
          url.includes("tauri.localhost")
        ) {
          return candidate;
        }
      }
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  const existing = browser.contexts().flatMap((c) => c.pages());
  if (existing.length > 0) return existing[0];
  throw new Error("Could not locate main Tauri WebView2 page over CDP.");
}

export const test = base.extend<{ desktopApp: DesktopAppFixture }>({
  desktopApp: async ({}, use) => {
    const binaryPath = resolveDesktopBinary();
    let viteProc: ChildProcess | undefined;
    let appProc: ChildProcess | undefined;
    let browser: Browser | undefined;

    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "aio-e2e-"));
    const webview2Dir = path.join(tempRoot, "webview2");
    const appDataDir = path.join(tempRoot, "appdata");
    const aiDiagnosticsDir = path.join(tempRoot, "ai_diagnostics");
    fs.mkdirSync(webview2Dir, { recursive: true });
    fs.mkdirSync(appDataDir, { recursive: true });
    fs.mkdirSync(aiDiagnosticsDir, { recursive: true });

    try {
      const isDebugBin = binaryPath.toLowerCase().includes(`${path.sep}debug${path.sep}`);
      if (isDebugBin && !(await httpGetOk(VITE_DEV_URL))) {
        const viteBin = path.join(REPO_ROOT, "node_modules", "vite", "bin", "vite.js");
        viteProc = spawn(process.execPath, [viteBin, "--port", "1420", "--strictPort"], {
          cwd: REPO_ROOT,
          shell: false,
          stdio: "ignore",
          windowsHide: true,
        });
        await waitForHttp(VITE_DEV_URL, 30_000, "Vite dev server");
      }

      const cdpPort = await getFreeLoopbackPort();
      appProc = spawn(binaryPath, [], {
        cwd: REPO_ROOT,
        stdio: "ignore",
        windowsHide: false,
        env: {
          ...process.env,
          WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${cdpPort}`,
          WEBVIEW2_USER_DATA_FOLDER: webview2Dir,
          APPDATA: appDataDir,
          AIO_DIAGNOSTICS_DATA_DIR: aiDiagnosticsDir,
        },
      });

      const cdpUrl = `http://127.0.0.1:${cdpPort}`;
      await waitForHttp(`${cdpUrl}/json/version`, 30_000, "WebView2 CDP endpoint");

      browser = await chromium.connectOverCDP(cdpUrl);
      const page = await findTauriPage(browser);

      const pageErrors: string[] = [];
      page.on("pageerror", (err) => {
        pageErrors.push(err.message || String(err));
      });

      await page.waitForFunction(
        () => "__TAURI_INTERNALS__" in window,
        undefined,
        { timeout: 25_000 }
      );
      await page.getByRole("button", { name: /AI Diagnostics/i }).first().waitFor({
        state: "visible",
        timeout: 25_000,
      });

      await use({ page, appDataDir, aiDataDir: aiDiagnosticsDir, pageErrors, binaryPath });
    } finally {
      if (browser) {
        try {
          await browser.close();
        } catch {
          /* ignore */
        }
      }
      if (appProc?.pid) {
        killProcessTree(appProc.pid);
      }
      if (viteProc?.pid) {
        killProcessTree(viteProc.pid);
      }
      await removeDirBestEffort(tempRoot);
    }
  },
});

export { expect } from "@playwright/test";
