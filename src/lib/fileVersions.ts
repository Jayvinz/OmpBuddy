import type { BackupEntry } from "../types";
import type { DiffFile, DiffLine } from "./diff";

export const DEFAULT_BACKUP_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_BACKUP_MAX_SESSION_BYTES = 50 * 1024 * 1024;
export const DEFAULT_BACKUP_EXCLUDES = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/*.lock",
  "**/package-lock.json",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
];

export function formatBackupBytes(size: number): string {
  if (!Number.isFinite(size) || size < 0) return "0 B";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function formatBackupTime(ts: number): string {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "--:--:--";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function workspaceFilePath(workspace: string, relPath: string): string {
  const root = workspace.replace(/[\\/]+$/, "");
  const sep = workspace.includes("\\") ? "\\" : "/";
  return `${root}${sep}${relPath.replace(/\//g, sep)}`;
}

export function filterBackupEntries(entries: BackupEntry[], path: string): BackupEntry[] {
  const target = path.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  if (!target) return entries;
  return entries.filter((entry) => entry.relPath === target);
}

function splitLines(text: string): string[] {
  if (!text) return [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function buildLines(oldText: string, newText: string): DiffLine[] {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix += 1;
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }
  const oldMid = oldLines.slice(prefix, oldLines.length - suffix);
  const newMid = newLines.slice(prefix, newLines.length - suffix);
  const lines: DiffLine[] = [];
  for (let i = 0; i < prefix; i += 1) {
    lines.push({ type: "context", text: oldLines[i], oldLine: i + 1, newLine: i + 1 });
  }
  let oldNo = prefix + 1;
  let newNo = prefix + 1;
  if (oldMid.length * newMid.length > 1_000_000) {
    for (const text of oldMid) lines.push({ type: "del", text, oldLine: oldNo++ });
    for (const text of newMid) lines.push({ type: "add", text, newLine: newNo++ });
  } else if (oldMid.length > 0 || newMid.length > 0) {
    const n = oldMid.length;
    const m = newMid.length;
    const cols = m + 1;
    const dp = new Uint32Array((n + 1) * cols);
    for (let i = n - 1; i >= 0; i -= 1) {
      for (let j = m - 1; j >= 0; j -= 1) {
        dp[i * cols + j] =
          oldMid[i] === newMid[j]
            ? dp[(i + 1) * cols + j + 1] + 1
            : Math.max(dp[(i + 1) * cols + j], dp[i * cols + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (oldMid[i] === newMid[j]) {
        lines.push({ type: "context", text: oldMid[i], oldLine: oldNo++, newLine: newNo++ });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + j + 1]) {
        lines.push({ type: "del", text: oldMid[i], oldLine: oldNo++ });
        i += 1;
      } else {
        lines.push({ type: "add", text: newMid[j], newLine: newNo++ });
        j += 1;
      }
    }
    while (i < n) lines.push({ type: "del", text: oldMid[i], oldLine: oldNo++ }), (i += 1);
    while (j < m) lines.push({ type: "add", text: newMid[j], newLine: newNo++ }), (j += 1);
  }
  for (let k = 0; k < suffix; k += 1) {
    const oldIndex = oldLines.length - suffix + k;
    const newIndex = newLines.length - suffix + k;
    lines.push({ type: "context", text: oldLines[oldIndex], oldLine: oldIndex + 1, newLine: newIndex + 1 });
  }
  return lines;
}

/** Build a DiffView-compatible line diff: left = backup content, right = current content. */
export function buildBackupDiff(relPath: string, backupText: string, currentText: string): DiffFile[] {
  const lines = buildLines(backupText, currentText);
  const oldCount = splitLines(backupText).length;
  const newCount = splitLines(currentText).length;
  const changed = lines.some((line) => line.type !== "context");
  return [
    {
      oldPath: relPath,
      newPath: relPath,
      hunks: changed
        ? [
            {
              header: `@@ -${oldCount > 0 ? 1 : 0},${oldCount} +${newCount > 0 ? 1 : 0},${newCount} @@`,
              oldStart: oldCount > 0 ? 1 : 0,
              oldLines: oldCount,
              newStart: newCount > 0 ? 1 : 0,
              newLines: newCount,
              lines,
            },
          ]
        : [],
    },
  ];
}
