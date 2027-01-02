import * as fs from "node:fs";
import * as path from "node:path";

export const WORKSPACE_TRUST_VALUES = ["trusted", "restricted"] as const;
export const RESTRICTED_OVERLAY_YAML = "bash:\n  enabled: false\n";

export type WorkspaceTrust = (typeof WORKSPACE_TRUST_VALUES)[number];

export interface WorkspaceTrustSettings {
  workspaceTrust?: Record<string, WorkspaceTrust>;
}

export function isWorkspaceTrust(value: unknown): value is WorkspaceTrust {
  return value === "trusted" || value === "restricted";
}

export function workspacePathKey(value: string): string {
  const normalized = path.resolve(value).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

export function sameWorkspacePath(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && workspacePathKey(a) === workspacePathKey(b);
}

/** Missing or invalid entries default to trusted; matching is case/separator-insensitive on Windows. */
export function trustForWorkspace(
  settings: WorkspaceTrustSettings | null | undefined,
  workspace: string | undefined,
): WorkspaceTrust {
  if (!workspace) return "trusted";
  const map = settings?.workspaceTrust;
  if (!map) return "trusted";
  const direct = map[workspace];
  if (isWorkspaceTrust(direct)) return direct;
  const key = workspacePathKey(workspace);
  for (const [candidate, trust] of Object.entries(map)) {
    if (isWorkspaceTrust(trust) && workspacePathKey(candidate) === key) return trust;
  }
  return "trusted";
}

export function isRestricted(
  settings: WorkspaceTrustSettings | null | undefined,
  workspace: string | undefined,
): boolean {
  return trustForWorkspace(settings, workspace) === "restricted";
}

/** Returns a new map; setting trusted removes every key matching the workspace (any casing/separators). */
export function setTrustMap(
  map: Record<string, WorkspaceTrust> | undefined,
  workspace: string,
  trust: WorkspaceTrust,
): Record<string, WorkspaceTrust> {
  const next: Record<string, WorkspaceTrust> = {};
  const key = workspacePathKey(workspace);
  for (const [candidate, value] of Object.entries(map ?? {})) {
    if (!isWorkspaceTrust(value) || workspacePathKey(candidate) === key) continue;
    next[candidate] = value;
  }
  if (trust === "restricted") next[path.resolve(workspace)] = "restricted";
  return next;
}

export function restrictedOverlayPath(userDataDir: string): string {
  return path.join(userDataDir, "restricted-overlay.yml");
}

/** Writes the restricted-mode omp config overlay atomically and only when its content differs. */
export function ensureRestrictedOverlay(userDataDir: string): string {
  const file = restrictedOverlayPath(userDataDir);
  let existing: string | null = null;
  try {
    existing = fs.readFileSync(file, "utf8");
  } catch {
    existing = null;
  }
  if (existing === RESTRICTED_OVERLAY_YAML) return file;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(temp, RESTRICTED_OVERLAY_YAML, "utf8");
  try {
    fs.renameSync(temp, file);
  } catch {
    fs.writeFileSync(file, RESTRICTED_OVERLAY_YAML, "utf8");
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* temp cleanup is best-effort */
    }
  }
  return file;
}

/** Extra omp launch flags for restricted workspaces; trusted workspaces keep the existing launch. */
export function buildKernelTrustArgs(workspace: string, untrusted: boolean, overlayPath: string): string[] {
  if (!untrusted) return [];
  if (!workspace || !overlayPath) throw new Error("restricted workspace launch requires workspace and overlay paths");
  return ["--untrusted-project", "--cwd", workspace, "--config", overlayPath];
}
