import type { BackupEntry, ChangeScope, GitChangeFile } from "../types";

export type BackupPathScope = Exclude<ChangeScope, "all">;

export const CHANGE_FILTER_SCOPES: readonly { value: ChangeScope; filterable: boolean }[] = [
  { value: "all", filterable: false },
  { value: "session", filterable: true },
  { value: "lastTurn", filterable: true },
];

function isFiniteRound(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function pathsFromBackupEntries(
  entries: ReadonlyArray<Pick<BackupEntry, "relPath" | "round">>,
  scope: BackupPathScope,
): string[] {
  let selected: ReadonlyArray<Pick<BackupEntry, "relPath" | "round">> = entries;
  if (scope === "lastTurn") {
    let maxRound: number | undefined;
    for (const entry of entries) {
      if (isFiniteRound(entry.round) && (maxRound === undefined || entry.round > maxRound)) maxRound = entry.round;
    }
    if (maxRound === undefined) return [];
    selected = entries.filter((entry) => entry.round === maxRound);
  }
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const entry of selected) {
    if (typeof entry.relPath !== "string" || !entry.relPath || seen.has(entry.relPath)) continue;
    seen.add(entry.relPath);
    paths.push(entry.relPath);
  }
  return paths;
}

function normalizeForCompare(filePath: string, caseInsensitive: boolean): string {
  const normalized = filePath.replace(/\\/g, "/");
  return caseInsensitive ? normalized.toLowerCase() : normalized;
}

function defaultPlatform(): string {
  if (typeof navigator !== "undefined" && typeof navigator.platform === "string" && navigator.platform) {
    if (/win/i.test(navigator.platform)) return "win32";
    if (/mac/i.test(navigator.platform)) return "darwin";
    return "linux";
  }
  if (typeof process !== "undefined" && process.platform) return process.platform;
  return "";
}

export function filterGitChanges<T extends Pick<GitChangeFile, "path">>(
  files: ReadonlyArray<T>,
  paths: ReadonlyArray<string>,
  platform: string = defaultPlatform(),
): T[] {
  if (paths.length === 0) return [];
  const caseInsensitive = platform === "win32";
  const wanted = new Set(paths.map((path) => normalizeForCompare(path, caseInsensitive)));
  return files.filter((file) => wanted.has(normalizeForCompare(file.path, caseInsensitive)));
}
