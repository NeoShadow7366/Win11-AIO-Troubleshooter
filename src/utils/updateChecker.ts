import { getVersion } from "@tauri-apps/api/app";
import { APP_FALLBACK_VERSION } from "../config/version";

const GITHUB_REPO = "NeoShadow7366/Win11-AIO-Troubleshooter";
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours
const STORAGE_KEY = "aio-update-last-check";
const CACHED_INFO_KEY = "aio-update-cached-info";

export interface UpdateInfo {
  latestVersion: string;
  downloadUrl: string;
  releaseNotes: string;
  isNewer: boolean;
}

interface ParsedSemver {
  core: number[];
  prerelease: string | null;
}

function parseSemver(version: string): ParsedSemver {
  const cleaned = version.trim().replace(/^v/i, "");
  const [withoutBuild = ""] = cleaned.split("+");
  const hyphenIdx = withoutBuild.indexOf("-");
  const corePart = hyphenIdx === -1 ? withoutBuild : withoutBuild.slice(0, hyphenIdx);
  const prerelease = hyphenIdx === -1 ? null : withoutBuild.slice(hyphenIdx + 1) || null;

  const core = corePart.split(".").map((seg) => {
    const parsed = Number.parseInt(seg, 10);
    return Number.isFinite(parsed) ? parsed : 0;
  });

  return { core, prerelease };
}

function comparePrerelease(remotePre: string, currentPre: string): number {
  const rParts = remotePre.split(".");
  const cParts = currentPre.split(".");
  const numericRe = /^\d+$/;

  for (let i = 0; i < Math.min(rParts.length, cParts.length); i++) {
    const rId = rParts[i];
    const cId = cParts[i];
    if (rId === cId) continue;

    const rNum = numericRe.test(rId);
    const cNum = numericRe.test(cId);
    if (rNum && cNum) {
      return Number.parseInt(rId, 10) - Number.parseInt(cId, 10);
    }
    // Numeric identifiers always have lower precedence than non-numeric identifiers
    if (rNum !== cNum) {
      return rNum ? -1 : 1;
    }
    return rId < cId ? -1 : 1;
  }

  return rParts.length - cParts.length;
}

/**
 * Compare semver strings (e.g. "2.5.0" vs "2.6.0-rc.1" or "2.5.0+build1").
 * Returns true if remote > current without ever producing NaN.
 */
export function isNewerVersion(remote: string, current: string): boolean {
  const r = parseSemver(remote);
  const c = parseSemver(current);

  const len = Math.max(r.core.length, c.core.length, 3);
  for (let i = 0; i < len; i++) {
    const rv = r.core[i] ?? 0;
    const cv = c.core[i] ?? 0;
    if (rv > cv) return true;
    if (rv < cv) return false;
  }

  // Equal core X.Y.Z: stable release > pre-release of the same core version
  if (!r.prerelease && !c.prerelease) return false;
  if (!r.prerelease && c.prerelease) return true;
  if (r.prerelease && !c.prerelease) return false;

  return comparePrerelease(r.prerelease!, c.prerelease!) > 0;
}

async function resolveCurrentVersion(): Promise<string> {
  try {
    const version = await getVersion();
    if (typeof version === "string" && version.trim().length > 0) {
      return version.trim();
    }
  } catch {
    // Running outside Tauri or in unit tests
  }
  return APP_FALLBACK_VERSION;
}

/**
 * Check GitHub for the latest release. Throttled to once per 24 hours
 * using localStorage timestamp. Replays cached UpdateInfo within the 24h
 * throttle window when still newer than the current app version.
 */
export async function checkForUpdates(force = false): Promise<UpdateInfo | null> {
  const currentVer = await resolveCurrentVersion();

  // Throttle checks and replay cached UpdateInfo if still newer
  if (!force) {
    try {
      const last = localStorage.getItem(STORAGE_KEY);
      if (last && Date.now() - Number.parseInt(last, 10) < CHECK_INTERVAL_MS) {
        const cachedRaw = localStorage.getItem(CACHED_INFO_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as UpdateInfo;
          if (cached?.latestVersion && isNewerVersion(cached.latestVersion, currentVer)) {
            return { ...cached, isNewer: true };
          }
          localStorage.removeItem(CACHED_INFO_KEY);
        }
        return null; // Checked recently and no newer cached update
      }
    } catch {
      /* ignore localStorage / JSON parse errors */
    }
  }

  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 10_000) : null;

  try {
    const res = await fetch(
      `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`,
      {
        headers: { Accept: "application/vnd.github.v3+json" },
        ...(controller ? { signal: controller.signal } : {}),
      }
    );

    if (!res.ok) return null;

    const data = await res.json();
    const latestVersion = (data.tag_name || "").replace(/^v/i, "");
    const downloadUrl = data.html_url || `https://github.com/${GITHUB_REPO}/releases/latest`;
    const releaseNotes = data.body || "";

    // Update last-check timestamp
    try {
      localStorage.setItem(STORAGE_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }

    if (isNewerVersion(latestVersion, currentVer)) {
      const info: UpdateInfo = {
        latestVersion,
        downloadUrl,
        releaseNotes,
        isNewer: true,
      };
      try {
        localStorage.setItem(CACHED_INFO_KEY, JSON.stringify(info));
      } catch {
        /* ignore */
      }
      return info;
    }

    try {
      localStorage.removeItem(CACHED_INFO_KEY);
    } catch {
      /* ignore */
    }

    return null;
  } catch {
    // Network error or timeout — fail silently
    return null;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}
