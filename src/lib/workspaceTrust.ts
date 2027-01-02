import type { Settings, WorkspaceTrust } from "../types";
import { samePath } from "./workspaces";
import { t } from "./i18n";

export type WorkspaceTrustMap = Record<string, WorkspaceTrust>;

export function isWorkspaceTrust(value: unknown): value is WorkspaceTrust {
  return value === "trusted" || value === "restricted";
}

/** Missing or invalid entries default to trusted; matching ignores path casing/separators. */
export function trustForWorkspace(
  settings: Pick<Settings, "workspaceTrust"> | null | undefined,
  workspace: string | undefined,
): WorkspaceTrust {
  if (!workspace) return "trusted";
  const map = settings?.workspaceTrust;
  if (!map) return "trusted";
  const direct = map[workspace];
  if (isWorkspaceTrust(direct)) return direct;
  for (const [candidate, trust] of Object.entries(map)) {
    if (isWorkspaceTrust(trust) && samePath(candidate, workspace)) return trust;
  }
  return "trusted";
}

export function isRestricted(
  settings: Pick<Settings, "workspaceTrust"> | null | undefined,
  workspace: string | undefined,
): boolean {
  return trustForWorkspace(settings, workspace) === "restricted";
}

/** Returns a new map; setting trusted removes any matching key and keeps other workspaces intact. */
export function setTrustMap(
  map: WorkspaceTrustMap | undefined,
  workspace: string,
  trust: WorkspaceTrust,
): WorkspaceTrustMap {
  const next: WorkspaceTrustMap = {};
  for (const [candidate, value] of Object.entries(map ?? {})) {
    if (!isWorkspaceTrust(value) || samePath(candidate, workspace)) continue;
    next[candidate] = value;
  }
  if (trust === "restricted") next[workspace] = "restricted";
  return next;
}

export function trustLabel(trust: WorkspaceTrust): string {
  return trust === "restricted" ? t("受限模式") : t("正常打开");
}
