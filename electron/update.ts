import { createWriteStream } from "node:fs";
import { rename, rm } from "node:fs/promises";
import * as path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const UPDATE_REPO = "Jayvinz/OmpBuddy";
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${UPDATE_REPO}/releases/latest`;

export interface ReleaseAsset {
  name: string;
  url: string;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string | null;
  hasUpdate: boolean;
  releaseUrl: string | null;
  downloadUrl: string | null;
  assetName: string | null;
}

interface ParsedVersion {
  numbers: number[];
  prerelease: string;
}

const PLATFORM_TOKENS: Record<string, string[]> = {
  win32: ["windows", "win32", "win"],
  darwin: ["macos", "darwin", "mac", "osx"],
  linux: ["linux"],
};

const ARCH_TOKENS: Record<string, string[]> = {
  x64: ["x64", "x86_64", "amd64"],
  arm64: ["arm64", "aarch64"],
};

const ALL_ARCH_TOKENS = ["x64", "x86_64", "amd64", "arm64", "aarch64", "ia32", "x86", "armv7l"];
const INSTALLER_PATTERN = /\.(exe|msi|dmg|pkg|appimage|deb|rpm)$/;
const ARCHIVE_PATTERN = /\.(zip|tar\.gz|tgz|7z)$/;

function hasToken(lower: string, tokens: string[]): boolean {
  return tokens.some((token) => new RegExp(`(^|[^a-z0-9])${token}([^a-z0-9]|$)`).test(lower));
}

function parseVersion(raw: string): ParsedVersion | null {
  const match = /^v?(\d+(?:\.\d+)*)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/i.exec(raw.trim());
  if (!match) return null;
  return {
    numbers: match[1].split(".").map((part) => Number(part)),
    prerelease: match[2] ?? "",
  };
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const prev = parseVersion(current);
  if (!next || !prev) return false;
  const length = Math.max(next.numbers.length, prev.numbers.length);
  for (let index = 0; index < length; index += 1) {
    const a = next.numbers[index] ?? 0;
    const b = prev.numbers[index] ?? 0;
    if (a !== b) return a > b;
  }
  if (next.prerelease === prev.prerelease) return false;
  if (!next.prerelease) return true;
  if (!prev.prerelease) return false;
  return next.prerelease > prev.prerelease;
}

export function pickReleaseAsset(
  assets: ReleaseAsset[],
  platform: string,
  arch: string,
): ReleaseAsset | null {
  const platformTokens = PLATFORM_TOKENS[platform];
  const archTokens = ARCH_TOKENS[arch];
  if (!platformTokens || !archTokens) return null;
  let best: ReleaseAsset | null = null;
  let bestScore = -1;
  for (const asset of assets) {
    const lower = asset.name.toLowerCase();
    if (!hasToken(lower, platformTokens)) continue;
    const archHit = hasToken(lower, archTokens);
    if (!archHit && hasToken(lower, ALL_ARCH_TOKENS)) continue;
    let score = archHit ? 2 : 0;
    if (INSTALLER_PATTERN.test(lower)) score += 2;
    else if (ARCHIVE_PATTERN.test(lower)) score += 1;
    if (score > bestScore) {
      best = asset;
      bestScore = score;
    }
  }
  return best;
}

export function parseReleaseDownload(rawUrl: unknown, rawName: unknown): { url: string; name: string } {
  let url: URL;
  try {
    url = new URL(String(rawUrl ?? ""));
  } catch {
    throw new Error("invalid download url");
  }
  const name = String(rawName ?? "");
  if (
    url.protocol !== "https:" ||
    url.hostname !== "github.com" ||
    !url.pathname.startsWith(`/${UPDATE_REPO}/releases/download/`)
  ) {
    throw new Error("invalid download url");
  }
  if (!name || name !== path.basename(name) || name.startsWith(".") || /[\\/]/.test(name)) {
    throw new Error("invalid file name");
  }
  return { url: url.toString(), name };
}

export async function downloadReleaseFile(
  url: string,
  targetPath: string,
  options: {
    signal?: AbortSignal;
    fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
    onProgress?: (received: number, total: number) => void;
  } = {},
): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(url, { headers: { "User-Agent": "OmpBuddy" }, signal: options.signal });
  if (!response.ok || !response.body) throw new Error(`GitHub download HTTP ${response.status}`);
  const total = Number(response.headers.get("content-length")) || 0;
  const partPath = `${targetPath}.part`;
  let received = 0;
  let lastSent = 0;
  const reader = response.body.getReader();
  async function* chunks(): AsyncGenerator<Uint8Array> {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      const now = Date.now();
      if (now - lastSent >= 100) {
        lastSent = now;
        options.onProgress?.(received, total);
      }
      yield value;
    }
  }
  try {
    await pipeline(Readable.from(chunks()), createWriteStream(partPath));
    if (options.signal?.aborted) throw new Error("Download aborted");
    await rename(partPath, targetPath);
  } catch (err) {
    await rm(partPath, { force: true }).catch(() => {});
    throw err;
  }
}

export async function checkForUpdates(
  currentVersion: string,
  options: { platform?: string; arch?: string; fetchImpl?: typeof fetch } = {},
): Promise<UpdateCheckResult> {
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(LATEST_RELEASE_URL, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "OmpBuddy",
    },
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 404) {
    return {
      currentVersion,
      latestVersion: null,
      hasUpdate: false,
      releaseUrl: null,
      downloadUrl: null,
      assetName: null,
    };
  }
  if (!response.ok) throw new Error(`GitHub API HTTP ${response.status}`);
  const release = (await response.json()) as Record<string, unknown>;
  const tag = typeof release.tag_name === "string" ? release.tag_name.trim() : "";
  const releaseUrl = typeof release.html_url === "string" ? release.html_url : "";
  if (!tag || !releaseUrl) throw new Error("GitHub release response is invalid");
  const assets: ReleaseAsset[] = Array.isArray(release.assets)
    ? release.assets.flatMap((raw) => {
        if (!raw || typeof raw !== "object") return [];
        const item = raw as Record<string, unknown>;
        if (typeof item.name !== "string" || typeof item.browser_download_url !== "string") return [];
        return [{ name: item.name, url: item.browser_download_url }];
      })
    : [];
  const asset = pickReleaseAsset(assets, platform, arch);
  const latestVersion = tag.replace(/^v/i, "");
  return {
    currentVersion,
    latestVersion,
    hasUpdate: isNewerVersion(latestVersion, currentVersion),
    releaseUrl,
    downloadUrl: asset?.url ?? null,
    assetName: asset?.name ?? null,
  };
}
