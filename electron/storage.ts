import * as fs from "node:fs";
import * as path from "node:path";
import { backupsRootDir, clearSessionBackups, isValidSessionId } from "./backups";
import { t } from "./i18n";

export type StorageItemId = "logs" | "file-backups" | "model-backups" | "crash-dumps";

export const STORAGE_ITEM_IDS: readonly StorageItemId[] = ["logs", "file-backups", "model-backups", "crash-dumps"];
export const LOG_MAX_AGE_DAYS = 7;
export const MODEL_BACKUP_KEEP = 3;

const DAY_MS = 86400000;

function selectOldLogs(dir: string, nowMs: number): StorageEntry[] {
  return selectOldFiles(listDirectoryEntries(dir), nowMs, LOG_MAX_AGE_DAYS).filter(
    (entry) => entry.name !== "kernel.log",
  );
}

export interface StoragePaths {
  userDataDir: string;
  logsDir: string;
  ompRoot: string;
  modelBackupsDir: string;
}

export interface StorageEntry {
  name: string;
  path: string;
  mtimeMs: number;
  size: number;
  isFile: boolean;
}

export interface ModelBackupEntry {
  name: string;
  mtimeMs?: number;
  savedAt?: string | number;
}

export interface StorageItem {
  id: StorageItemId;
  label: string;
  description: string;
  path: string;
  bytes: number;
  files: number;
  sessions?: number;
  oldestMs?: number;
  confirm: boolean;
}

export interface StorageUsage {
  items: StorageItem[];
  totalBytes: number;
}

export interface StorageClearResult {
  id: StorageItemId;
  removedFiles: number;
  freedBytes: number;
  errors?: string[];
}

export function storagePaths(userDataDir: string): StoragePaths {
  const root = path.resolve(userDataDir);
  return {
    userDataDir: root,
    logsDir: path.join(root, "logs"),
    ompRoot: path.join(root, "omp"),
    modelBackupsDir: path.join(root, "backups", "models"),
  };
}

export function isStorageItemId(value: unknown): value is StorageItemId {
  return typeof value === "string" && (STORAGE_ITEM_IDS as readonly string[]).includes(value);
}

/** Files strictly older than `days` days; directories are always skipped. */
export function selectOldFiles<T extends { mtimeMs: number; isFile: boolean }>(
  entries: readonly T[],
  nowMs: number,
  days: number,
): T[] {
  const cutoff = nowMs - days * DAY_MS;
  return entries.filter((entry) => entry.isFile && Number.isFinite(entry.mtimeMs) && entry.mtimeMs < cutoff);
}

function modelBackupName(entry: string | ModelBackupEntry): string {
  return typeof entry === "string" ? entry : entry.name;
}

function modelBackupTime(entry: string | ModelBackupEntry): number {
  if (typeof entry === "string") return Number.NaN;
  if (typeof entry.mtimeMs === "number" && Number.isFinite(entry.mtimeMs)) return entry.mtimeMs;
  if (typeof entry.savedAt === "number" && Number.isFinite(entry.savedAt)) return entry.savedAt;
  if (typeof entry.savedAt === "string") {
    const parsed = Date.parse(entry.savedAt);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Number.NaN;
}

/** Everything except `last-good.json` and the newest `keep` snapshots (by mtime/savedAt, then name). */
export function selectStaleModelBackups<T extends string | ModelBackupEntry>(
  entries: readonly T[],
  keep = MODEL_BACKUP_KEEP,
): T[] {
  const keepCount = Math.max(0, Math.floor(keep));
  const ranked = entries
    .filter((entry) => modelBackupName(entry as string | ModelBackupEntry) !== "last-good.json")
    .map((entry, index) => {
      const value = entry as string | ModelBackupEntry;
      return {
        entry,
        index,
        name: modelBackupName(value),
        time: modelBackupTime(value),
      };
    });
  ranked.sort((a, b) => {
    const aHasTime = Number.isFinite(a.time);
    const bHasTime = Number.isFinite(b.time);
    if (aHasTime && bHasTime && a.time !== b.time) return b.time - a.time;
    if (a.name !== b.name) return a.name < b.name ? 1 : -1;
    return a.index - b.index;
  });
  return ranked.slice(keepCount).map((item) => item.entry);
}

export function summarizeUsage(items: readonly Pick<StorageItem, "files" | "bytes">[]): { files: number; bytes: number } {
  let files = 0;
  let bytes = 0;
  for (const item of items) {
    if (Number.isFinite(item.files)) files += item.files;
    if (Number.isFinite(item.bytes)) bytes += item.bytes;
  }
  return { files, bytes };
}

/** Mirrors renderer `formatBackupBytes` (plus GB) so main and UI report identical sizes. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

/** Regular files in `dir` (symlinks and directories are listed as non-files so callers can skip them). */
export function listDirectoryEntries(dir: string): StorageEntry[] {
  if (!dir) return [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: StorageEntry[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    try {
      const stat = fs.lstatSync(full);
      out.push({
        name: entry.name,
        path: full,
        mtimeMs: stat.mtimeMs,
        size: stat.isFile() ? stat.size : 0,
        isFile: stat.isFile(),
      });
    } catch {
      /* entry vanished between readdir and lstat */
    }
  }
  return out;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function deleteFiles(entries: readonly StorageEntry[], errors: string[]): { removedFiles: number; freedBytes: number } {
  let removedFiles = 0;
  let freedBytes = 0;
  for (const entry of entries) {
    try {
      fs.unlinkSync(entry.path);
      removedFiles += 1;
      freedBytes += entry.size;
    } catch (err) {
      const code = !!err && typeof err === "object" && "code" in err ? (err as NodeJS.ErrnoException).code : undefined;
      if (code === "ENOENT") continue;
      errors.push(`${entry.path}: ${errorMessage(err)}`);
    }
  }
  return { removedFiles, freedBytes };
}

function buildFileItem(
  id: StorageItemId,
  label: string,
  description: string,
  targetPath: string,
  entries: readonly StorageEntry[],
  confirm: boolean,
): StorageItem {
  let bytes = 0;
  let oldest = Number.POSITIVE_INFINITY;
  for (const entry of entries) {
    bytes += entry.size;
    if (entry.mtimeMs < oldest) oldest = entry.mtimeMs;
  }
  return {
    id,
    label,
    description,
    path: targetPath,
    bytes,
    files: entries.length,
    ...(Number.isFinite(oldest) ? { oldestMs: oldest } : {}),
    confirm,
  };
}

interface BackupRootScan {
  sessions: number;
  files: number;
  bytes: number;
  oldestMs?: number;
}

/** Counts every regular file under the R2 backups root except config.json. */
function scanBackupRoot(root: string): BackupRootScan {
  let sessions = 0;
  let files = 0;
  let bytes = 0;
  let oldest = Number.POSITIVE_INFINITY;
  let top: fs.Dirent[];
  try {
    top = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return { sessions: 0, files: 0, bytes: 0 };
  }
  const countFile = (full: string): void => {
    try {
      const stat = fs.lstatSync(full);
      if (!stat.isFile()) return;
      files += 1;
      bytes += stat.size;
      if (stat.mtimeMs < oldest) oldest = stat.mtimeMs;
    } catch {
      /* file vanished while scanning */
    }
  };
  const stack: string[] = [];
  for (const entry of top) {
    if (entry.name === "config.json" || entry.isSymbolicLink()) continue;
    const full = path.join(root, entry.name);
    if (entry.isDirectory()) {
      if (isValidSessionId(entry.name)) sessions += 1;
      stack.push(full);
    } else if (entry.isFile()) {
      countFile(full);
    }
  }
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let children: fs.Dirent[];
    try {
      children = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const child of children) {
      if (child.isSymbolicLink()) continue;
      const full = path.join(dir, child.name);
      if (child.isDirectory()) stack.push(full);
      else if (child.isFile()) countFile(full);
    }
  }
  return {
    sessions,
    files,
    bytes,
    ...(Number.isFinite(oldest) ? { oldestMs: oldest } : {}),
  };
}

/** Best-effort recursive byte size of `dir`; symlinks and unreadable entries are skipped. */
function treeBytes(dir: string): number {
  if (!dir) return 0;
  let total = 0;
  const stack = [dir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          total += fs.lstatSync(full).size;
        } catch {
          /* file vanished while scanning */
        }
      }
    }
  }
  return total;
}

export function collectStorageUsage(paths: StoragePaths, crashDumpsDir: string): StorageUsage {
  const now = Date.now();

  const oldLogs = selectOldLogs(paths.logsDir, now);
  const logsItem = buildFileItem(
    "logs",
    t("旧日志"),
    t("logs 目录中修改时间早于 7 天的日志文件；正在写入的日志不会被清理。"),
    paths.logsDir,
    oldLogs,
    false,
  );

  const backupRoot = backupsRootDir(paths.ompRoot);
  const backups = scanBackupRoot(backupRoot);
  const fileBackupsItem: StorageItem = {
    id: "file-backups",
    label: t("文件备份"),
    description: t("全部会话的文件备份（omp/backups）；清空后无法恢复，保留备份配置。"),
    path: backupRoot,
    bytes: backups.bytes,
    files: backups.files,
    sessions: backups.sessions,
    ...(backups.oldestMs !== undefined ? { oldestMs: backups.oldestMs } : {}),
    confirm: true,
  };

  const modelEntries = listDirectoryEntries(paths.modelBackupsDir).filter(
    (entry) => entry.isFile && entry.name.endsWith(".json"),
  );
  const staleModels = selectStaleModelBackups(modelEntries, MODEL_BACKUP_KEEP);
  const modelBackupsItem = buildFileItem(
    "model-backups",
    t("模型配置备份"),
    t("保留最新 3 份模型配置快照与 last-good.json，仅清理更早的备份。"),
    paths.modelBackupsDir,
    staleModels,
    false,
  );

  const dumps = listDirectoryEntries(crashDumpsDir).filter(
    (entry) => entry.isFile && entry.name.toLowerCase().endsWith(".dmp"),
  );
  const oldDumps = selectOldFiles(dumps, now, LOG_MAX_AGE_DAYS);
  const crashDumpsItem = buildFileItem(
    "crash-dumps",
    t("崩溃转储"),
    t("崩溃转储目录中修改时间早于 7 天的 .dmp 文件。"),
    crashDumpsDir,
    oldDumps,
    false,
  );

  const items = [logsItem, fileBackupsItem, modelBackupsItem, crashDumpsItem];
  const summary = summarizeUsage(items);
  const dirBytes = treeBytes(paths.userDataDir);
  return { items, totalBytes: Math.max(dirBytes, summary.bytes) };
}

export function clearStorageItem(
  id: StorageItemId,
  paths: StoragePaths,
  crashDumpsDir: string,
): StorageClearResult {
  if (!isStorageItemId(id)) throw new Error(t("无效的存储清理项"));
  const errors: string[] = [];
  const now = Date.now();
  let result = { removedFiles: 0, freedBytes: 0 };

  if (id === "logs") {
    const oldLogs = selectOldLogs(paths.logsDir, now);
    result = deleteFiles(oldLogs, errors);
  } else if (id === "model-backups") {
    const entries = listDirectoryEntries(paths.modelBackupsDir).filter(
      (entry) => entry.isFile && entry.name.endsWith(".json"),
    );
    const stale = selectStaleModelBackups(entries, MODEL_BACKUP_KEEP);
    result = deleteFiles(stale, errors);
  } else if (id === "file-backups") {
    const root = backupsRootDir(paths.ompRoot);
    const before = scanBackupRoot(root);
    if (before.files > 0 || before.sessions > 0) {
      try {
        errors.push(...clearSessionBackups(paths.ompRoot));
      } catch (err) {
        errors.push(errorMessage(err));
      }
      const after = scanBackupRoot(root);
      result = {
        removedFiles: Math.max(0, before.files - after.files),
        freedBytes: Math.max(0, before.bytes - after.bytes),
      };
    }
  } else if (id === "crash-dumps") {
    const dumps = listDirectoryEntries(crashDumpsDir).filter(
      (entry) => entry.isFile && entry.name.toLowerCase().endsWith(".dmp"),
    );
    const oldDumps = selectOldFiles(dumps, now, LOG_MAX_AGE_DAYS);
    result = deleteFiles(oldDumps, errors);
  }

  return { id, removedFiles: result.removedFiles, freedBytes: result.freedBytes, errors };
}
