import * as fs from "node:fs";
import * as path from "node:path";
import { t } from "./i18n";
import { assertRealPathInside, decodeTextBuffer, resolveWorkspacePath } from "./workspace-fs-core";

export const DEFAULT_BACKUP_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const DEFAULT_BACKUP_MAX_SESSION_BYTES = 50 * 1024 * 1024;
export const MAX_BACKUP_FILE_BYTES = 100 * 1024 * 1024;
export const MAX_BACKUP_SESSION_BYTES = 500 * 1024 * 1024;
export const DEFAULT_BACKUP_EXCLUDES: string[] = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/*.lock",
  "**/package-lock.json",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
];

export interface BackupSettingsInput {
  maxFileBytes?: number;
  maxSessionBytes?: number;
  excludes?: string[];
}

export interface BackupSettings {
  maxFileBytes: number;
  maxSessionBytes: number;
  excludes: string[];
}

export interface BackupEntry {
  id: string;
  ts: number;
  turn: number;
  round?: number;
  toolCallId?: string;
  toolName: string;
  relPath: string;
  existed: boolean;
  size: number;
  sha256?: string;
  file?: string;
  pruned: boolean;
}

export interface BackupReadResult {
  entry: BackupEntry;
  backupText?: string;
  currentText?: string;
  binary?: boolean;
  tooLarge?: boolean;
}

export interface BackupRestoreResult {
  relPath: string;
  deleted: boolean;
}

export interface BackupSessionStats {
  sessionId: string;
  entries: number;
  files: number;
  bytes: number;
}

export interface BackupStats {
  sessions: BackupSessionStats[];
  totalBytes: number;
}

export interface ParsedManifest {
  entries: BackupEntry[];
  prunedIds: Set<string>;
}

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const BACKUP_ID_PATTERN = /^[A-Za-z0-9_-]{1,120}$/;

function validPositiveInt(value: unknown, max = Number.MAX_SAFE_INTEGER): number | undefined {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isSafeInteger(num) || num <= 0 || num > max) return undefined;
  return num;
}

export function normalizeBackupSettings(input: unknown): BackupSettings {
  const src = input && typeof input === "object" && !Array.isArray(input) ? (input as BackupSettingsInput) : {};
  const maxFileBytes = validPositiveInt(src.maxFileBytes, MAX_BACKUP_FILE_BYTES) ?? DEFAULT_BACKUP_MAX_FILE_BYTES;
  const maxSessionBytes = validPositiveInt(src.maxSessionBytes, MAX_BACKUP_SESSION_BYTES) ?? DEFAULT_BACKUP_MAX_SESSION_BYTES;
  let excludes = [...DEFAULT_BACKUP_EXCLUDES];
  if (Array.isArray(src.excludes)) {
    excludes = src.excludes
      .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      .map((item) => item.trim())
      .slice(0, 100);
  }
  return { maxFileBytes, maxSessionBytes, excludes };
}

export function backupsRootDir(ompRoot: string): string {
  return path.join(path.resolve(ompRoot), "backups");
}

export function backupConfigPath(ompRoot: string): string {
  return path.join(backupsRootDir(ompRoot), "config.json");
}

function sessionDir(ompRoot: string, sessionId: string): string {
  if (!isValidSessionId(sessionId)) throw new Error(t("无效的会话 ID"));
  return path.join(backupsRootDir(ompRoot), sessionId);
}

export function isValidSessionId(value: unknown): value is string {
  return typeof value === "string" && SESSION_ID_PATTERN.test(value);
}

export function isValidBackupId(value: unknown): value is string {
  return typeof value === "string" && BACKUP_ID_PATTERN.test(value);
}

/** Normalize a workspace-relative path; null for empty, absolute, drive/UNC or `..` escapes. */
export function normalizeRelPath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  let raw = value.trim();
  if (!raw) return null;
  raw = raw.replace(/\\/g, "/");
  if (raw.includes("\0")) return null;
  if (raw.startsWith("/") || raw.startsWith("//") || /^[A-Za-z]:/.test(raw)) return null;
  const parts: string[] = [];
  for (const part of raw.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") return null;
    parts.push(part);
  }
  return parts.length > 0 ? parts.join("/") : null;
}

function parseBackupEntry(raw: unknown): BackupEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.type !== undefined && rec.type !== "backup") return null;
  if (!isValidBackupId(rec.id)) return null;
  const relPath = normalizeRelPath(rec.relPath);
  if (!relPath) return null;
  if (typeof rec.ts !== "number" || !Number.isFinite(rec.ts)) return null;
  if (typeof rec.existed !== "boolean") return null;
  if (typeof rec.toolName !== "string" || !rec.toolName.trim()) return null;
  const size = typeof rec.size === "number" && Number.isFinite(rec.size) && rec.size >= 0 ? Math.floor(rec.size) : 0;
  const turn = typeof rec.turn === "number" && Number.isFinite(rec.turn) ? Math.floor(rec.turn) : 0;
  const round = typeof rec.round === "number" && Number.isFinite(rec.round) ? Math.floor(rec.round) : undefined;
  const toolCallId = typeof rec.toolCallId === "string" ? rec.toolCallId : undefined;
  const sha256 = typeof rec.sha256 === "string" && /^[a-f0-9]{64}$/i.test(rec.sha256) ? rec.sha256.toLowerCase() : undefined;
  let file: string | undefined;
  if (typeof rec.file === "string") {
    const normalized = rec.file.replace(/\\/g, "/");
    if (/^files\/[A-Za-z0-9_-]+$/.test(normalized)) file = normalized;
  }
  return {
    id: rec.id,
    ts: rec.ts,
    turn,
    ...(round !== undefined ? { round } : {}),
    ...(toolCallId !== undefined ? { toolCallId } : {}),
    toolName: rec.toolName.trim(),
    relPath,
    existed: rec.existed,
    size,
    ...(sha256 ? { sha256 } : {}),
    ...(file ? { file } : {}),
    pruned: false,
  };
}

export function parseManifest(text: string): ParsedManifest {
  const entries: BackupEntry[] = [];
  const prunedIds = new Set<string>();
  for (const line of String(text ?? "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let raw: unknown;
    try {
      raw = JSON.parse(trimmed);
    } catch {
      continue;
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    if (rec.type === "prune") {
      if (Array.isArray(rec.ids)) {
        for (const id of rec.ids) if (isValidBackupId(id)) prunedIds.add(id);
      }
      continue;
    }
    if (rec.type !== "backup") continue;
    const entry = parseBackupEntry(rec);
    if (entry) entries.push(entry);
  }
  return { entries, prunedIds };
}

export function listBackupEntries(manifest: unknown, prunedIds?: ReadonlySet<string>): BackupEntry[] {
  let rawEntries: unknown[] = [];
  let pruned: ReadonlySet<string> = prunedIds ?? new Set<string>();
  if (Array.isArray(manifest)) rawEntries = manifest;
  else if (manifest && typeof manifest === "object") {
    const rec = manifest as { entries?: unknown; prunedIds?: unknown };
    rawEntries = Array.isArray(rec.entries) ? rec.entries : [];
    if (!prunedIds && rec.prunedIds instanceof Set) pruned = rec.prunedIds as ReadonlySet<string>;
  }
  const entries: BackupEntry[] = [];
  for (const raw of rawEntries) {
    const entry = parseBackupEntry(raw);
    if (!entry) continue;
    entries.push({ ...entry, pruned: entry.pruned || pruned.has(entry.id) });
  }
  return entries.sort((a, b) => b.ts - a.ts || b.id.localeCompare(a.id));
}

function readManifest(sessionDirectory: string): ParsedManifest {
  let text = "";
  try {
    text = fs.readFileSync(path.join(sessionDirectory, "manifest.jsonl"), "utf8");
  } catch {
    return { entries: [], prunedIds: new Set() };
  }
  return parseManifest(text);
}

function backupFilePath(sessionDirectory: string, entry: Pick<BackupEntry, "id" | "file">): string {
  const rel = entry.file && /^files\/[A-Za-z0-9_-]+$/.test(entry.file) ? entry.file : `files/${entry.id}`;
  const target = path.resolve(sessionDirectory, rel);
  const filesRoot = path.resolve(sessionDirectory, "files");
  const relative = path.relative(filesRoot, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(t("非法路径"));
  }
  return target;
}

function writeFileAtomicBuffer(file: string, content: Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    const fd = fs.openSync(temp, "w");
    try {
      fs.writeFileSync(fd, content);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
    return;
  } catch {
    try {
      fs.writeFileSync(file, content);
      return;
    } finally {
      try {
        fs.rmSync(temp, { force: true });
      } catch {
        /* best-effort temp cleanup */
      }
    }
  }
}

function writeFileAtomicText(file: string, content: string): void {
  writeFileAtomicBuffer(file, Buffer.from(content, "utf8"));
}

export function readBackupConfig(ompRoot: string): BackupSettings {
  try {
    const raw = JSON.parse(fs.readFileSync(backupConfigPath(ompRoot), "utf8")) as unknown;
    return normalizeBackupSettings(raw);
  } catch {
    return normalizeBackupSettings(undefined);
  }
}

export function writeBackupConfig(ompRoot: string, backup: BackupSettingsInput | undefined): BackupSettings {
  const config = normalizeBackupSettings(backup);
  if (!ompRoot) return config;
  const file = backupConfigPath(ompRoot);
  const content = `${JSON.stringify({ version: 1, ...config }, null, 2)}\n`;
  try {
    if (fs.readFileSync(file, "utf8") === content) return config;
  } catch {
    /* config not written yet */
  }
  writeFileAtomicText(file, content);
  return config;
}

export function readSessionBackups(ompRoot: string, sessionId: string): BackupEntry[] {
  const directory = sessionDir(ompRoot, sessionId);
  const manifest = readManifest(directory);
  return listBackupEntries(manifest.entries, manifest.prunedIds);
}

export type BackupPathsScope = "session" | "lastTurn";

export function backupPathsForSession(ompRoot: string, sessionId: string, scope: BackupPathsScope): string[] {
  if (scope !== "session" && scope !== "lastTurn") throw new Error(t("无效的变更范围"));
  const entries = readManifest(sessionDir(ompRoot, sessionId)).entries;
  let selected = entries;
  if (scope === "lastTurn") {
    let maxRound: number | undefined;
    for (const entry of entries) {
      if (typeof entry.round === "number" && Number.isFinite(entry.round) && (maxRound === undefined || entry.round > maxRound)) {
        maxRound = entry.round;
      }
    }
    if (maxRound === undefined) return [];
    selected = entries.filter((entry) => entry.round === maxRound);
  }
  const paths: string[] = [];
  const seen = new Set<string>();
  for (const entry of selected) {
    if (seen.has(entry.relPath)) continue;
    seen.add(entry.relPath);
    paths.push(entry.relPath);
  }
  return paths;
}

function assertTargetInsideWorkspace(workspace: string, target: string): void {
  if (fs.existsSync(target)) {
    assertRealPathInside(workspace, target);
    return;
  }
  let current = path.dirname(target);
  while (current && current !== path.dirname(current) && !fs.existsSync(current)) {
    current = path.dirname(current);
  }
  if (current && fs.existsSync(current)) assertRealPathInside(workspace, current);
}

export function readBackupContent(
  ompRoot: string,
  sessionId: string,
  id: string,
  limitBytes?: number,
  workspace?: string,
): BackupReadResult {
  const directory = sessionDir(ompRoot, sessionId);
  if (!isValidBackupId(id)) throw new Error(t("无效的备份 ID"));
  const manifest = readManifest(directory);
  const entry = manifest.entries.find((item) => item.id === id);
  if (!entry) throw new Error(t("备份不存在"));
  if (manifest.prunedIds.has(entry.id)) throw new Error(t("备份已清理，无法查看"));
  const limit = validPositiveInt(limitBytes) ?? readBackupConfig(ompRoot).maxFileBytes;
  const result: BackupReadResult = { entry: { ...entry, pruned: false } };

  if (entry.existed) {
    const file = backupFilePath(directory, entry);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      throw new Error(t("备份文件不存在或已被清理"));
    }
    if (!stat.isFile()) throw new Error(t("备份文件不存在或已被清理"));
    if (stat.size > limit) {
      result.tooLarge = true;
    } else {
      const buffer = fs.readFileSync(file);
      const text = decodeTextBuffer(buffer);
      if (text === null) result.binary = true;
      else result.backupText = text;
    }
  } else {
    result.backupText = "";
  }

  if (typeof workspace === "string" && workspace.trim()) {
    const target = resolveWorkspacePath(workspace, entry.relPath);
    if (fs.existsSync(target)) {
      assertRealPathInside(workspace, target);
      const stat = fs.statSync(target);
      if (!stat.isFile()) throw new Error(t("不是文件"));
      if (stat.size > limit) {
        result.tooLarge = true;
      } else if (!result.tooLarge) {
        const buffer = fs.readFileSync(target);
        const text = decodeTextBuffer(buffer);
        if (text === null) result.binary = true;
        else result.currentText = text;
      }
    } else {
      result.currentText = "";
    }
  }

  return result;
}

export function restoreBackup(
  workspace: string,
  ompRoot: string,
  sessionId: string,
  id: string,
): BackupRestoreResult {
  const directory = sessionDir(ompRoot, sessionId);
  if (!isValidBackupId(id)) throw new Error(t("无效的备份 ID"));
  const manifest = readManifest(directory);
  const entry = manifest.entries.find((item) => item.id === id);
  if (!entry) throw new Error(t("备份不存在"));
  if (manifest.prunedIds.has(entry.id)) throw new Error(t("备份已清理，无法恢复"));
  const relPath = normalizeRelPath(entry.relPath);
  if (!relPath) throw new Error(t("非法路径"));
  const target = resolveWorkspacePath(workspace, relPath);

  if (!entry.existed) {
    assertTargetInsideWorkspace(workspace, target);
    if (fs.existsSync(target)) {
      const stat = fs.statSync(target);
      if (!stat.isFile()) throw new Error(t("不是文件"));
      fs.rmSync(target, { force: true });
      return { relPath, deleted: true };
    }
    return { relPath, deleted: false };
  }

  const file = backupFilePath(directory, entry);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch {
    throw new Error(t("备份文件不存在或已被清理"));
  }
  if (!stat.isFile()) throw new Error(t("备份文件不存在或已被清理"));
  const { maxFileBytes } = readBackupConfig(ompRoot);
  if (stat.size > maxFileBytes) throw new Error(t("备份文件过大，无法恢复"));
  const buffer = fs.readFileSync(file);
  assertTargetInsideWorkspace(workspace, target);
  if (fs.existsSync(target) && !fs.statSync(target).isFile()) throw new Error(t("不是文件"));
  writeFileAtomicBuffer(target, buffer);
  return { relPath, deleted: false };
}

/** Clear one session (throws on failure) or all sessions (continues past failures and returns errors). */
export function clearSessionBackups(ompRoot: string, sessionId?: string): string[] {
  const root = backupsRootDir(ompRoot);
  if (sessionId !== undefined) {
    fs.rmSync(sessionDir(ompRoot, sessionId), { recursive: true, force: true });
    return [];
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  const errors: string[] = [];
  for (const entry of entries) {
    if (entry.name === "config.json") continue;
    const target = path.join(root, entry.name);
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch (err) {
      errors.push(`${target}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return errors;
}

export function backupStats(ompRoot: string): BackupStats {
  const root = backupsRootDir(ompRoot);
  const sessions: BackupSessionStats[] = [];
  let totalBytes = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return { sessions: [], totalBytes: 0 };
  }
  for (const dirent of entries) {
    if (!dirent.isDirectory() || !isValidSessionId(dirent.name)) continue;
    const directory = path.join(root, dirent.name);
    const manifest = readManifest(directory);
    const listed = listBackupEntries(manifest.entries, manifest.prunedIds);
    let files = 0;
    let bytes = 0;
    try {
      for (const item of fs.readdirSync(path.join(directory, "files"), { withFileTypes: true })) {
        if (!item.isFile()) continue;
        files += 1;
        try {
          bytes += fs.statSync(path.join(directory, "files", item.name)).size;
        } catch {
          /* file disappeared between readdir and stat */
        }
      }
    } catch {
      /* session may have no files directory */
    }
    if (listed.length === 0 && files === 0) continue;
    sessions.push({ sessionId: dirent.name, entries: listed.length, files, bytes });
    totalBytes += bytes;
  }
  sessions.sort((a, b) => a.sessionId.localeCompare(b.sessionId));
  return { sessions, totalBytes };
}
