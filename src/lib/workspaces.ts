import type { Settings } from "../types";
import { t } from "./i18n";

const GROUP_NAME_MAX = 255;
const INVALID_GROUP_CHARS = /[\\/:*?"<>|]/;
const RESERVED_GROUP_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

export function normalizePath(p: string | undefined): string {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

export function samePath(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && normalizePath(a) === normalizePath(b);
}

export function baseName(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || p;
}

/** The default workspace is implicit: never listed as a group; the new-task picker shows it as a separate 默认工作区 option. */
export function isDefaultWorkspace(
  settings: Pick<Settings, "defaultWorkspace"> | null | undefined,
  workspace: string | null | undefined,
): boolean {
  return samePath(workspace ?? undefined, settings?.defaultWorkspace);
}

/** Groups shown in the sidebar and pickers: every workspace except the implicit default. */
export function groupWorkspaces(
  settings: Pick<Settings, "workspaces" | "defaultWorkspace"> | null | undefined,
): string[] {
  return (settings?.workspaces ?? []).filter((ws) => !isDefaultWorkspace(settings, ws));
}

/** Per-task folders apply only to the implicit default workspace and never when a worktree is requested. */
export function shouldGenerateTaskDir(
  settings: Pick<Settings, "defaultWorkspace"> | null | undefined,
  workspace: string | null | undefined,
  useWorktree: boolean,
): boolean {
  return !useWorktree && isDefaultWorkspace(settings, workspace);
}

/** Root-relative mention paths need one parent step when the kernel runs in a generated task folder. */
export function mentionPathForTaskDir(relativePath: string, usesTaskDir: boolean): string {
  return usesTaskDir ? `../${relativePath}` : relativePath;
}

export function groupLabel(
  settings: Pick<Settings, "workspaceNames"> | null | undefined,
  workspace: string,
): string {
  const names = settings?.workspaceNames;
  if (names) {
    const direct = names[workspace]?.trim();
    if (direct) return direct;
    const key = normalizePath(workspace);
    for (const [path, value] of Object.entries(names)) {
      if (value.trim() && normalizePath(path) === key) return value.trim();
    }
  }
  return baseName(workspace);
}

/** Labels of all groups, optionally excluding one workspace (for rename validation). */
export function groupLabels(
  settings: Pick<Settings, "workspaces" | "workspaceNames"> | null | undefined,
  excludeWorkspace?: string,
): string[] {
  return (settings?.workspaces ?? [])
    .filter((ws) => !excludeWorkspace || !samePath(ws, excludeWorkspace))
    .map((ws) => groupLabel(settings, ws));
}

/** Returns a user-facing error, or null when the group name is valid. */
export function validateGroupName(name: string, existingNames: string[]): string | null {
  const trimmed = name.trim();
  if (!trimmed) return t("分组名称不能为空");
  if (INVALID_GROUP_CHARS.test(trimmed)) return t("名称不能包含 \\ / : * ? \" < > |");
  if ([...trimmed].length > GROUP_NAME_MAX) return t("名称不能超过 255 个字符");
  if (trimmed === "." || trimmed === ".." || RESERVED_GROUP_NAMES.test(trimmed)) return t("该名称为系统保留名，请换一个");
  const lower = trimmed.toLowerCase();
  if (existingNames.some((existing) => existing.trim().toLowerCase() === lower)) return t("同级分组不能重名");
  return null;
}
