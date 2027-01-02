import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { MAX_IMAGE_BYTES } from "./workspace-fs-core";
import { t } from "./i18n";

export interface SessionWorktreeInfo {
  path: string;
  branch: string;
  baseBranch: string;
  repoCwd: string;
  baseRef?: string;
}

export interface SessionWorktreeMeta extends SessionWorktreeInfo {
  sessionId: string;
  groupCwd: string;
  createdAt: number;
}

export type SessionMode = "chat" | "cli";

export interface SessionMetaEntry {
  sessionId: string;
  groupCwd?: string;
  worktree?: SessionWorktreeInfo;
  mode?: SessionMode;
  archivedAt?: number;
  createdAt: number;
}
export type SessionStatus = "working" | "completed" | "failed" | "pending" | "planning";

export function isSessionMode(value: unknown): value is SessionMode {
  return value === "chat" || value === "cli";
}

export type SubagentTranscriptStatus = "running" | "completed" | "failed" | "aborted";

export type VibeTier = "fast" | "good";
export type VibeWorkerState = "running" | "idle" | "stopped";

export interface VibeLifecycleRecord {
  id: string;
  cli: VibeTier;
  childSessionFile: string;
  createdAt: number;
  state: VibeWorkerState;
  turns: number;
}

export interface SessionSubagentTranscript {
  id: string;
  sessionFile: string;
  agent: string;
  task?: string;
  parentToolCallId?: string;
  status: SubagentTranscriptStatus;
  timestamp?: number;
  updatedAt: number;
  durationMs?: number;
  vibeTier?: VibeTier;
  vibeState?: VibeWorkerState;
}

export interface SessionDeleteResult {
  orphanArtifacts?: string;
}

export interface SessionInfo {
  id: string;
  file: string;
  dir: string;
  cwd: string;
  groupCwd: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  worktree?: SessionWorktreeInfo;
  archivedAt?: number;
  status: SessionStatus;
  mode: SessionMode;
}

interface SessionHeader {
  type: "session";
  id: string;
  title?: string;
  timestamp?: string;
  cwd?: string;
  forkTrigger?: string;
  parentSession?: string;
}

const HEAD_BYTES = 64 * 1024;
const TITLE_SLOT_BYTES = 256;
const SESSION_META_FILE = "sessions-meta.json";
const LEGACY_WORKTREE_META_FILE = "session-worktrees.json";
const TAIL_BYTES = 64 * 1024;

async function readHead(file: string): Promise<string> {
  const handle = await fsp.open(file, "r");
  try {
    const stat = await handle.stat();
    const length = Math.min(stat.size, HEAD_BYTES);
    const buf = Buffer.alloc(length);
    await handle.read(buf, 0, length, 0);
    return buf.toString("utf8");
  } finally {
    await handle.close();
  }
}

function parseJsonLine(line: string): Record<string, unknown> | null {
  if (!line.trim()) return null;
  try {
    const parsed = JSON.parse(line) as unknown;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function readTail(file: string, size: number): Promise<string> {
  const length = Math.min(size, TAIL_BYTES);
  const buf = Buffer.alloc(length);
  const handle = await fsp.open(file, "r");
  try {
    await handle.read(buf, 0, length, Math.max(0, size - length));
    return buf.toString("utf8");
  } finally {
    await handle.close();
  }
}

/** Fallback for sessions with no runtime record: infer from the persisted tail. */
function parseSessionStatus(text: string): SessionStatus {
  let lastRole = "";
  let lastAssistantStop = "";
  let planMode = false;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
    const entry = parsed as Record<string, unknown>;
    if (entry.type === "mode_change") {
      const mode = typeof entry.mode === "string" ? entry.mode : "";
      if (mode) planMode = mode === "plan";
      continue;
    }
    if (entry.type !== "message" || typeof entry.message !== "object" || entry.message === null) continue;
    const msg = entry.message as Record<string, unknown>;
    const role = typeof msg.role === "string" ? msg.role.toLowerCase() : "";
    if (!role) continue;
    lastRole = role;
    if (role === "assistant") {
      lastAssistantStop = typeof msg.stopReason === "string" ? msg.stopReason : "";
    }
  }
  if (lastRole === "assistant") {
    if (lastAssistantStop === "error" || lastAssistantStop === "aborted") return "failed";
    if (lastAssistantStop === "toolUse") return planMode ? "planning" : "working";
    return "completed";
  }
  if (lastRole === "toolresult" || lastRole === "tool") return planMode ? "planning" : "working";
  if (lastRole === "user") return "pending";
  return "completed";
}

const SESSION_STATUSES: readonly SessionStatus[] = ["working", "completed", "failed", "pending", "planning"];

export function isSessionStatus(value: unknown): value is SessionStatus {
  return typeof value === "string" && (SESSION_STATUSES as readonly string[]).includes(value);
}

interface StoredSessionStatus {
  status: SessionStatus;
  updatedAt: number;
  reason?: string;
}

interface SessionStatusFile {
  version: 1;
  sessions: Record<string, StoredSessionStatus>;
}

/** OmpBuddy-owned task status records, updated from live kernel lifecycle events. */
export class SessionStatusStore {
  private readonly file: string;
  private records: Record<string, StoredSessionStatus> = {};

  constructor(userDataDir: string) {
    this.file = path.join(userDataDir, "session-status.json");
    this.load();
    this.reconcileInterrupted();
  }

  private load(): void {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as unknown;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const sessions = (raw as Record<string, unknown>).sessions;
      if (!sessions || typeof sessions !== "object" || Array.isArray(sessions)) return;
      for (const [sessionId, value] of Object.entries(sessions as Record<string, unknown>)) {
        if (!sessionId || !value || typeof value !== "object" || Array.isArray(value)) continue;
        const record = value as Record<string, unknown>;
        if (!isSessionStatus(record.status)) continue;
        this.records[sessionId] = {
          status: record.status,
          updatedAt: typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) ? record.updatedAt : Date.now(),
          ...(typeof record.reason === "string" && record.reason ? { reason: record.reason } : {}),
        };
      }
    } catch {
      /* missing or corrupt status file starts empty */
    }
  }

  private save(): void {
    const payload: SessionStatusFile = { version: 1, sessions: this.records };
    const serialized = `${JSON.stringify(payload, null, 2)}\n`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, serialized, "utf8");
    try {
      fs.renameSync(tmp, this.file);
    } catch {
      fs.writeFileSync(this.file, serialized, "utf8");
      fs.rmSync(tmp, { force: true });
    }
  }

  /** Active statuses left in the file cannot survive an app restart; record them as interrupted failures. */
  private reconcileInterrupted(): void {
    let changed = false;
    for (const [sessionId, record] of Object.entries(this.records)) {
      if (record.status === "working" || record.status === "pending" || record.status === "planning") {
        this.records[sessionId] = { status: "failed", updatedAt: Date.now(), reason: "interrupted" };
        changed = true;
      }
    }
    if (changed) this.save();
  }

  get(sessionId: string): SessionStatus | undefined {
    return this.records[sessionId]?.status;
  }

  set(sessionId: string, status: SessionStatus, reason?: string): void {
    this.records[sessionId] = {
      status,
      updatedAt: Date.now(),
      ...(reason ? { reason } : {}),
    };
    this.save();
  }

  /** Drop the live record so listSessions falls back to the transcript tail. */
  clear(sessionId: string): void {
    if (!(sessionId in this.records)) return;
    delete this.records[sessionId];
    this.save();
  }
}

function parseSessionHead(text: string): { header: SessionHeader; title?: string } | null {
  let header: SessionHeader | null = null;
  let title: string | undefined;
  for (const line of text.split("\n").slice(0, 12)) {
    const entry = parseJsonLine(line);
    if (!entry) continue;
    if (entry.type === "title" && typeof entry.title === "string" && entry.title.trim() && !title) {
      title = entry.title.trim();
    }
    if (entry.type === "session" && typeof entry.id === "string") {
      header = entry as unknown as SessionHeader;
      if (!title && typeof entry.title === "string" && entry.title.trim()) title = entry.title.trim();
      break;
    }
  }
  if (!header) return null;
  return { header, title };
}

async function walkJsonl(dir: string, depth: number, out: string[]): Promise<void> {
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth > 0) await walkJsonl(full, depth - 1, out);
    } else if (entry.isFile() && entry.name.endsWith(".jsonl")) {
      out.push(full);
    }
  }
}

export function sessionFilePath(agentDir: string, file: string): string {
  const root = path.resolve(agentDir, "sessions");
  const resolved = path.resolve(String(file ?? ""));
  const rel = path.relative(root, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !resolved.toLowerCase().endsWith(".jsonl")) {
    throw new Error(t("无效的会话文件"));
  }
  return resolved;
}

/** Locate a persisted session file by its session id (omp names files `<timestamp>_<id>.jsonl`). */
export async function findSessionFileById(agentDir: string, sessionId: string): Promise<string | undefined> {
  const id = String(sessionId ?? "").trim();
  if (!id) return undefined;
  const files: string[] = [];
  await walkJsonl(path.join(agentDir, "sessions"), 3, files);
  const suffix = `_${id}.jsonl`;
  const lowered = suffix.toLowerCase();
  const match = files.find((file) => file.toLowerCase().endsWith(lowered));
  return match ? path.resolve(match) : undefined;
}

function metaFile(userDataDir: string): string {
  return path.join(userDataDir, SESSION_META_FILE);
}

function normalizeWorktreeInfo(raw: unknown): SessionWorktreeInfo | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const pathValue = typeof rec.path === "string" ? rec.path : "";
  const branch = typeof rec.branch === "string" ? rec.branch : "";
  const baseBranch = typeof rec.baseBranch === "string" ? rec.baseBranch : "";
  const repoCwd = typeof rec.repoCwd === "string" ? rec.repoCwd : "";
  if (!pathValue || !branch || !repoCwd) return null;
  return {
    path: path.resolve(pathValue),
    branch,
    baseBranch,
    repoCwd: path.resolve(repoCwd),
    ...(typeof rec.baseRef === "string" && rec.baseRef.trim() ? { baseRef: rec.baseRef.trim() } : {}),
  };
}

export function normalizeMetaEntry(raw: unknown): SessionMetaEntry | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const sessionId = typeof rec.sessionId === "string" ? rec.sessionId.trim() : "";
  if (!sessionId) return null;
  const worktree = normalizeWorktreeInfo(rec.worktree) ?? normalizeWorktreeInfo(rec);
  const rawGroupCwd = rec.groupCwd;
  const hasGroup = typeof rawGroupCwd === "string";
  const mode = isSessionMode(rec.mode) ? rec.mode : undefined;
  const archivedAt =
    typeof rec.archivedAt === "number" && Number.isInteger(rec.archivedAt) && rec.archivedAt > 0
      ? rec.archivedAt
      : undefined;
  if (!worktree && !hasGroup && !mode && archivedAt === undefined) return null;
  const groupCwd = typeof rawGroupCwd === "string" ? (rawGroupCwd.trim() ? path.resolve(rawGroupCwd) : "") : undefined;
  return {
    sessionId,
    ...(hasGroup ? { groupCwd } : {}),
    ...(worktree ? { worktree } : {}),
    ...(mode ? { mode } : {}),
    ...(archivedAt !== undefined ? { archivedAt } : {}),
    createdAt: typeof rec.createdAt === "number" && Number.isFinite(rec.createdAt) ? rec.createdAt : Date.now(),
  };
}

export async function readSessionMeta(userDataDir: string): Promise<Record<string, SessionMetaEntry>> {
  const candidates = [metaFile(userDataDir), path.join(userDataDir, LEGACY_WORKTREE_META_FILE)];
  for (const candidate of candidates) {
    try {
      const raw = JSON.parse(await fsp.readFile(candidate, "utf8")) as unknown;
      if (typeof raw !== "object" || raw === null || Array.isArray(raw)) continue;
      const out: Record<string, SessionMetaEntry> = {};
      for (const value of Object.values(raw as Record<string, unknown>)) {
        const meta = normalizeMetaEntry(value);
        if (meta) out[meta.sessionId] = meta;
      }
      return out;
    } catch {
      /* try the next metadata file */
    }
  }
  return {};
}

let metaQueue: Promise<unknown> = Promise.resolve();

function withMetaLock<T>(task: () => Promise<T>): Promise<T> {
  const run = metaQueue.then(task, task);
  metaQueue = run.catch(() => undefined);
  return run;
}

async function writeMetaMap(userDataDir: string, map: Record<string, SessionMetaEntry>): Promise<void> {
  await fsp.mkdir(userDataDir, { recursive: true });
  const target = metaFile(userDataDir);
  const temp = `${target}.tmp`;
  await fsp.writeFile(temp, `${JSON.stringify(map, null, 2)}\n`, "utf8");
  await fsp.rename(temp, target);
}

export function setSessionWorktree(userDataDir: string, meta: SessionWorktreeMeta): Promise<void> {
  const worktree = normalizeWorktreeInfo(meta);
  if (!worktree) return Promise.reject(new Error(t("无效的 Worktree 元数据")));
  return withMetaLock(async () => {
    const map = await readSessionMeta(userDataDir);
    const existing = map[meta.sessionId];
    map[meta.sessionId] = {
      ...existing,
      sessionId: meta.sessionId,
      groupCwd: meta.groupCwd.trim() ? path.resolve(meta.groupCwd) : "",
      worktree,
      createdAt: Number.isFinite(meta.createdAt) ? meta.createdAt : existing?.createdAt ?? Date.now(),
    };
    await writeMetaMap(userDataDir, map);
  });
}

export function setSessionMode(
  userDataDir: string,
  sessionId: string,
  mode: SessionMode,
): Promise<void> {
  const id = sessionId.trim();
  if (!id) return Promise.reject(new Error(t("无效的会话 ID")));
  if (!isSessionMode(mode)) return Promise.reject(new Error(t("无效的会话模式")));
  return withMetaLock(async () => {
    const map = await readSessionMeta(userDataDir);
    const existing = map[id] ?? { sessionId: id, createdAt: Date.now() };
    map[id] = { ...existing, mode };
    await writeMetaMap(userDataDir, map);
  });
}

export function setSessionGroup(
  userDataDir: string,
  sessionId: string,
  groupCwd: string | null,
): Promise<void> {
  const id = sessionId.trim();
  if (!id) return Promise.reject(new Error(t("无效的会话 ID")));
  return withMetaLock(async () => {
    const map = await readSessionMeta(userDataDir);
    const existing = map[id] ?? { sessionId: id, createdAt: Date.now() };
    map[id] = {
      ...existing,
      groupCwd: groupCwd && groupCwd.trim() ? path.resolve(groupCwd) : "",
    };
    await writeMetaMap(userDataDir, map);
  });
}

export function setSessionArchived(
  userDataDir: string,
  sessionId: string,
  archived: boolean,
): Promise<void> {
  const id = sessionId.trim();
  if (!id) return Promise.reject(new Error(t("无效的会话 ID")));
  return withMetaLock(async () => {
    const map = await readSessionMeta(userDataDir);
    const existing = map[id];
    if (archived) {
      map[id] = {
        ...(existing ?? { sessionId: id, createdAt: Date.now() }),
        sessionId: id,
        archivedAt: existing?.archivedAt ?? Date.now(),
      };
    } else {
      if (!existing) return;
      const next: SessionMetaEntry = { ...existing };
      delete next.archivedAt;
      if (typeof next.groupCwd === "string" || next.worktree || next.mode) map[id] = next;
      else delete map[id];
    }
    await writeMetaMap(userDataDir, map);
  });
}

function removeSessionMeta(userDataDir: string, sessionId: string): Promise<void> {
  return withMetaLock(async () => {
    const map = await readSessionMeta(userDataDir);
    if (!(sessionId in map)) return;
    delete map[sessionId];
    await writeMetaMap(userDataDir, map);
  });
}

/** List file-backed omp sessions stored under the embedded agent dir. */
export async function listSessions(
  agentDir: string,
  userDataDir?: string,
  getPersistedStatus?: (sessionId: string) => SessionStatus | undefined,
): Promise<SessionInfo[]> {
  const sessionsRoot = path.join(agentDir, "sessions");
  const files: string[] = [];
  await walkJsonl(sessionsRoot, 3, files);
  const metaMap = userDataDir ? await readSessionMeta(userDataDir) : {};
  const sessions: SessionInfo[] = [];
  await Promise.all(
    files.map(async (file) => {
      try {
        const head = await readHead(file);
        const parsed = parseSessionHead(head);
        if (!parsed || parsed.header.forkTrigger === "task") return;
        const stat = await fsp.stat(file);
        // Empty sessions created by switching/resetting are noise; hide files with no messages.
        if (stat.size < 64 * 1024 && !head.includes('"type":"message"')) return;
        const cwd = parsed.header.cwd ? path.resolve(parsed.header.cwd) : "";
        if (!cwd) return;
        const createdAt = parsed.header.timestamp ? Date.parse(parsed.header.timestamp) : stat.birthtimeMs;
        const meta = metaMap[parsed.header.id];
        const status =
          getPersistedStatus?.(parsed.header.id) ?? parseSessionStatus(await readTail(file, stat.size));
        sessions.push({
          id: parsed.header.id,
          file,
          dir: path.dirname(file),
          cwd,
          groupCwd: meta && meta.groupCwd !== undefined ? meta.groupCwd : cwd,
          title: parsed.title || "",
          createdAt: Number.isFinite(createdAt) ? createdAt : stat.birthtimeMs,
          updatedAt: stat.mtimeMs,
          ...(meta?.worktree ? { worktree: meta.worktree } : {}),
          ...(meta?.archivedAt !== undefined ? { archivedAt: meta.archivedAt } : {}),
          status,
          mode: meta?.mode ?? "chat",
        });
      } catch {
        /* unreadable file: skip */
      }
    }),
  );
  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  return sessions;
}

/** Serialize the fixed-width first-line title slot written by omp (256 UTF-8 bytes incl. newline). */
function serializeTitleSlot(title: string, updatedAt: string): string {
  const source = "user";
  const makeLine = (value: string, pad: string) =>
    `${JSON.stringify({ type: "title", v: 1, title: value, source, updatedAt, pad })}\n`;
  const byteLength = (value: string) => Buffer.byteLength(makeLine(value, ""), "utf8");
  const codePoints = [...title];
  let low = 0;
  let high = codePoints.length;
  let best = "";
  while (low <= high) {
    const mid = (low + high) >>> 1;
    const candidate = codePoints.slice(0, mid).join("");
    if (byteLength(candidate) <= TITLE_SLOT_BYTES) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const padLength = TITLE_SLOT_BYTES - byteLength(best);
  const line = makeLine(best, " ".repeat(padLength));
  if (Buffer.byteLength(line, "utf8") !== TITLE_SLOT_BYTES) throw new Error(t("会话标题序列化失败"));
  return line;
}

function normalizeSessionTitle(rawTitle: string): string {
  const title = String(rawTitle ?? "").replace(/[\r\n]+/g, " ").trim();
  if (!title) throw new Error(t("会话名称不能为空"));
  if ([...title].length > 200) throw new Error(t("会话名称不能超过 200 个字符"));
  return title;
}

/** Rename a session file in place, preserving the omp title slot and header metadata. */
export async function renameSession(agentDir: string, file: string, rawTitle: string): Promise<string> {
  const resolved = sessionFilePath(agentDir, file);
  const title = normalizeSessionTitle(rawTitle);
  const stat = await fsp.stat(resolved);
  const buf = await fsp.readFile(resolved);

  const firstNl = buf.indexOf(0x0a);
  let slot: Buffer | null = null;
  let restBuf = buf;
  if (firstNl > 0) {
    const first = parseJsonLine(buf.subarray(0, firstNl).toString("utf8"));
    if (first?.type === "title") {
      slot = Buffer.from(serializeTitleSlot(title, new Date().toISOString()), "utf8");
      restBuf = buf.subarray(firstNl + 1);
    }
  }

  const lines = restBuf.toString("utf8").split("\n");
  let headerUpdated = false;
  for (let i = 0; i < lines.length; i++) {
    const entry = parseJsonLine(lines[i]);
    if (entry?.type === "session" && typeof entry.id === "string") {
      lines[i] = JSON.stringify({ ...entry, title, titleSource: "user" });
      headerUpdated = true;
      break;
    }
  }
  if (!slot && !headerUpdated) throw new Error(t("无法识别会话文件格式"));

  const rest = Buffer.from(lines.join("\n"), "utf8");
  const output = slot ? Buffer.concat([slot, rest]) : rest;
  const temp = `${resolved}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsp.writeFile(temp, output);
    const latest = await fsp.stat(resolved);
    if (latest.size > buf.length) {
      const handle = await fsp.open(resolved, "r");
      try {
        const tail = Buffer.alloc(latest.size - buf.length);
        await handle.read(tail, 0, tail.length, buf.length);
        await fsp.appendFile(temp, tail);
      } finally {
        await handle.close();
      }
    }
    await fsp.rename(temp, resolved);
  } catch (err) {
    await fsp.rm(temp, { force: true }).catch(() => undefined);
    throw err;
  }
  await fsp.utimes(resolved, stat.atime, stat.mtime);
  return title;
}

/**
 * Fill the fixed-width title slot in place when it is empty. Unlike renameSession this never
 * replaces the file, so it is safe while the interactive CLI TUI keeps the session open.
 * A title already in the slot (for example omp's auto title) is returned and left untouched.
 */
export async function updateSessionTitleSlot(agentDir: string, file: string, rawTitle: string): Promise<string> {
  const resolved = sessionFilePath(agentDir, file);
  const title = normalizeSessionTitle(rawTitle);
  const handle = await fsp.open(resolved, "r+");
  try {
    const head = Buffer.alloc(TITLE_SLOT_BYTES);
    const { bytesRead } = await handle.read(head, 0, TITLE_SLOT_BYTES, 0);
    const nl = bytesRead === TITLE_SLOT_BYTES ? head.indexOf(0x0a) : -1;
    const first = nl > 0 ? parseJsonLine(head.subarray(0, nl).toString("utf8")) : null;
    if (first?.type !== "title") throw new Error(t("无法识别会话文件格式"));
    const existing = typeof first.title === "string" ? first.title.trim() : "";
    if (existing) return existing;
    const slot = Buffer.from(serializeTitleSlot(title, new Date().toISOString()), "utf8");
    await handle.write(slot, 0, TITLE_SLOT_BYTES, 0);
  } finally {
    await handle.close();
  }
  return title;
}

function artifactsDirForSession(sessionFile: string): string | null {
  const dir = sessionFile.replace(/\.jsonl$/i, "");
  return path.dirname(dir) === path.dirname(sessionFile) ? dir : null;
}

/** Fold persisted `vibe-session-lifecycle` entries into per-worker read-only state. */
export function parseVibeLifecycleEvents(text: string): VibeLifecycleRecord[] {
  const records = new Map<string, VibeLifecycleRecord>();
  for (const line of text.split("\n")) {
    const entry = parseJsonLine(line);
    if (!entry || entry.type !== "custom" || entry.customType !== "vibe-session-lifecycle") continue;
    const data = entry.data;
    if (!data || typeof data !== "object" || Array.isArray(data)) continue;
    const payload = data as Record<string, unknown>;
    const id = typeof payload.id === "string" ? payload.id.trim() : "";
    if (!id) continue;
    const action = typeof payload.action === "string" ? payload.action : "";
    if (action === "spawn") {
      const cli = payload.cli === "fast" || payload.cli === "good" ? payload.cli : null;
      if (!cli) continue;
      const rawCreated = typeof payload.createdAt === "number" && Number.isFinite(payload.createdAt) ? payload.createdAt : 0;
      const entryTs = typeof entry.timestamp === "string" ? Date.parse(entry.timestamp) : NaN;
      const childSessionFile =
        typeof payload.childSessionFile === "string" && payload.childSessionFile.trim()
          ? payload.childSessionFile.trim()
          : `${id}.jsonl`;
      records.set(id, {
        id,
        cli,
        childSessionFile,
        createdAt: rawCreated || (Number.isFinite(entryTs) ? entryTs : 0),
        state: "idle",
        turns: 0,
      });
      continue;
    }
    const record = records.get(id);
    if (!record) continue;
    if (action === "turn-started") {
      record.state = "running";
      record.turns += 1;
    } else if (action === "turn-settled") {
      if (record.state !== "stopped") record.state = "idle";
    } else if (action === "tombstone") {
      record.state = "stopped";
    } else if (action === "tombstone-revoked") {
      record.state = "idle";
    }
  }
  return [...records.values()];
}

function stringField(value: Record<string, unknown> | null, key: string): string | undefined {
  const raw = value?.[key];
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

function messageTimestamp(value: unknown): number | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const timestamp = (value as Record<string, unknown>).timestamp;
  return typeof timestamp === "number" && Number.isFinite(timestamp) ? timestamp : undefined;
}

function messageText(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const content = (value as Record<string, unknown>).content;
  if (typeof content === "string") return content.trim() || undefined;
  if (!Array.isArray(content)) return undefined;
  const text = content
    .filter(
      (block): block is { type: "text"; text: string } =>
        typeof block === "object" &&
        block !== null &&
        !Array.isArray(block) &&
        (block as Record<string, unknown>).type === "text" &&
        typeof (block as Record<string, unknown>).text === "string",
    )
    .map((block) => block.text)
    .join("\n")
    .trim();
  return text || undefined;
}

async function collectTranscriptFiles(dir: string, out: string[] = [], depth = 0): Promise<string[]> {
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth < 8) await collectTranscriptFiles(full, out, depth + 1);
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".jsonl")) {
      out.push(full);
    }
  }
  return out;
}

interface ScannedSubagentTranscript {
  header: Record<string, unknown> | null;
  init: Record<string, unknown> | null;
  firstUserText?: string;
  lastAssistant: Record<string, unknown> | null;
  tail: Record<string, unknown>[];
  firstTs?: number;
  lastTs?: number;
}

function scanSubagentTranscript(text: string): ScannedSubagentTranscript {
  let header: Record<string, unknown> | null = null;
  let init: Record<string, unknown> | null = null;
  let firstUserText: string | undefined;
  let lastAssistant: Record<string, unknown> | null = null;
  let tail: Record<string, unknown>[] = [];
  let firstTs: number | undefined;
  let lastTs: number | undefined;
  for (const line of text.split("\n")) {
    const entry = parseJsonLine(line);
    if (!entry) continue;
    if (entry.type === "session" && !header) {
      header = entry;
      continue;
    }
    if (entry.type === "session_init" && !init) {
      init = entry;
      continue;
    }
    if (entry.type !== "message") continue;
    if (typeof entry.message !== "object" || entry.message === null || Array.isArray(entry.message)) continue;
    const msg = entry.message as Record<string, unknown>;
    const ts = messageTimestamp(msg);
    if (ts !== undefined) {
      if (firstTs === undefined) firstTs = ts;
      lastTs = ts;
    }
    if (msg.role === "assistant") {
      lastAssistant = msg;
      tail = [];
      continue;
    }
    if (msg.role === "user" && firstUserText === undefined) firstUserText = messageText(msg);
    if (lastAssistant) tail.push(msg);
  }
  return { header, init, firstUserText, lastAssistant, tail, firstTs, lastTs };
}

function inferSubagentStatus(
  last: Record<string, unknown> | null,
  tail: Record<string, unknown>[],
): SubagentTranscriptStatus {
  if (!last) return "aborted";
  // A new user turn started after the last reply and was never answered.
  if (tail.some((msg) => msg.role === "user")) return "aborted";
  const stopReason = typeof last.stopReason === "string" ? last.stopReason : "";
  if (stopReason === "error") return "failed";
  if (stopReason === "aborted") return "aborted";
  if (stopReason === "length") return "failed";
  const resultById = new Map<string, Record<string, unknown>>();
  for (const msg of tail) {
    if (msg.role !== "toolResult" || typeof msg.toolCallId !== "string") continue;
    resultById.set(msg.toolCallId, msg);
  }
  const content = Array.isArray(last.content) ? last.content : [];
  let yieldSucceeded = false;
  for (const block of content) {
    if (typeof block !== "object" || block === null || Array.isArray(block)) continue;
    const call = block as Record<string, unknown>;
    if (call.type !== "toolCall" || typeof call.id !== "string") continue;
    const result = resultById.get(call.id);
    if (!result) return "aborted";
    if (call.name === "yield" || result.toolName === "yield") {
      if (result.isError === true) return "failed";
      yieldSucceeded = true;
    }
  }
  if (stopReason === "stop") return "completed";
  if (stopReason === "toolUse") return yieldSucceeded ? "completed" : "aborted";
  return yieldSucceeded ? "completed" : "aborted";
}

/** Read saved task-subagent metadata from a session's artifacts directory. */
export async function readSessionSubagents(agentDir: string, sessionFile: string): Promise<SessionSubagentTranscript[]> {
  const resolved = sessionFilePath(agentDir, sessionFile);
  const artifactsDir = artifactsDirForSession(resolved);
  if (!artifactsDir) return [];
  let parentText = "";
  try {
    parentText = await fsp.readFile(resolved, "utf8");
  } catch {
    /* missing parent session: no vibe records */
  }
  const vibeRecords = parseVibeLifecycleEvents(parentText);
  const vibeByFile = new Map<string, VibeLifecycleRecord>();
  for (const record of vibeRecords) {
    vibeByFile.set(path.basename(record.childSessionFile), record);
    vibeByFile.set(`${record.id}.jsonl`, record);
  }
  const files = await collectTranscriptFiles(artifactsDir);
  const out: SessionSubagentTranscript[] = [];
  for (const file of files) {
    let text: string;
    let stat: fs.Stats;
    try {
      stat = await fsp.stat(file);
      text = await fsp.readFile(file, "utf8");
    } catch {
      continue;
    }
    const scanned = scanSubagentTranscript(text);
    if (!scanned.header || scanned.header.forkTrigger !== "task") continue;
    const task = stringField(scanned.init, "task") ?? scanned.firstUserText;
    const headerTimestamp =
      typeof scanned.header.timestamp === "string" ? Date.parse(scanned.header.timestamp) : NaN;
    const parentToolCallId = stringField(scanned.init, "parentToolCallId");
    const timestamp =
      scanned.firstTs ?? (Number.isFinite(headerTimestamp) ? headerTimestamp : stat.birthtimeMs);
    const vibe = vibeByFile.get(path.basename(file));
    out.push({
      id: path.basename(file).replace(/\.jsonl$/i, ""),
      sessionFile: file,
      agent: stringField(scanned.init, "agent") ?? "task",
      ...(task ? { task } : {}),
      ...(parentToolCallId ? { parentToolCallId } : {}),
      status: inferSubagentStatus(scanned.lastAssistant, scanned.tail),
      timestamp,
      updatedAt: stat.mtimeMs,
      ...(scanned.firstTs !== undefined &&
      scanned.lastTs !== undefined &&
      scanned.lastTs > scanned.firstTs
        ? { durationMs: scanned.lastTs - scanned.firstTs }
        : {}),
      ...(vibe ? { vibeTier: vibe.cli, vibeState: vibe.state } : {}),
    });
  }
  const seen = new Set(out.map((item) => item.id));
  for (const record of vibeRecords) {
    if (seen.has(record.id)) continue;
    const status: SubagentTranscriptStatus =
      record.state === "stopped" ? "aborted" : record.state === "running" ? "running" : "completed";
    out.push({
      id: record.id,
      sessionFile: path.resolve(artifactsDir, record.childSessionFile || `${record.id}.jsonl`),
      agent: record.cli === "fast" ? "sonic" : "task",
      task: `vibe ${record.cli} session`,
      status,
      timestamp: record.createdAt,
      updatedAt: record.createdAt,
      vibeTier: record.cli,
      vibeState: record.state,
    });
  }
  out.sort((a, b) => (a.timestamp ?? 0) - (b.timestamp ?? 0) || a.id.localeCompare(b.id));
  return out;
}

const SUBAGENT_BLOB_PREFIX = "blob:sha256:";
const SUBAGENT_BLOB_HASH_RE = /^[a-f0-9]{64}$/;

async function resolveSubagentBlob(
  blobsDir: string,
  data: string,
  cache: Map<string, Promise<string | null>>,
): Promise<string | null> {
  if (!data.startsWith(SUBAGENT_BLOB_PREFIX)) return null;
  const hash = data.slice(SUBAGENT_BLOB_PREFIX.length);
  if (!SUBAGENT_BLOB_HASH_RE.test(hash)) return null;
  let pending = cache.get(hash);
  if (!pending) {
    pending = (async () => {
      try {
        const blobFile = path.join(blobsDir, hash);
        const stat = await fsp.stat(blobFile);
        if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) return null;
        const buffer = await fsp.readFile(blobFile);
        return buffer.byteLength > MAX_IMAGE_BYTES ? null : buffer.toString("base64");
      } catch {
        return null;
      }
    })();
    cache.set(hash, pending);
  }
  return pending;
}

/** Read the message list of one saved task-subagent transcript. */
export async function readSessionSubagentMessages(agentDir: string, file: string): Promise<unknown[]> {
  const resolved = sessionFilePath(agentDir, file);
  let text: string;
  try {
    text = await fsp.readFile(resolved, "utf8");
  } catch {
    return [];
  }
  const messages: unknown[] = [];
  const blobsDir = path.join(agentDir, "blobs");
  const blobCache = new Map<string, Promise<string | null>>();
  for (const line of text.split("\n")) {
    const entry = parseJsonLine(line);
    if (
      entry?.type !== "message" ||
      typeof entry.message !== "object" ||
      entry.message === null ||
      Array.isArray(entry.message)
    ) {
      continue;
    }
    const message = entry.message as Record<string, unknown>;
    if (!Array.isArray(message.content)) {
      messages.push(entry.message);
      continue;
    }
    const content = await Promise.all(
      message.content.map(async (block) => {
        if (typeof block !== "object" || block === null || Array.isArray(block)) return block;
        const record = block as Record<string, unknown>;
        if (record.type !== "image" || typeof record.data !== "string") return block;
        const data = await resolveSubagentBlob(blobsDir, record.data, blobCache);
        return data === null ? block : { ...record, data };
      }),
    );
    messages.push({ ...message, content });
  }
  return messages;
}

/** Permanently delete a session file, its subagent transcripts, and its worktree metadata. */
export async function deleteSession(agentDir: string, file: string, userDataDir?: string): Promise<SessionDeleteResult> {
  const resolved = sessionFilePath(agentDir, file);
  const artifactsDir = artifactsDirForSession(resolved);
  let sessionId: string | undefined;
  try {
    const parsed = parseSessionHead(await readHead(resolved));
    sessionId = parsed?.header.id;
  } catch {
    /* missing/unreadable file still gets removed below */
  }
  await fsp.rm(resolved, { force: true });
  let orphanArtifacts: string | undefined;
  if (artifactsDir) {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await fsp.rm(artifactsDir, { recursive: true, force: true });
        orphanArtifacts = undefined;
        break;
      } catch (err) {
        orphanArtifacts = artifactsDir;
        if (attempt === 2) {
          console.error("[ompbuddy] failed to remove subagent transcripts", artifactsDir, err);
        } else {
          await delay(150 * (attempt + 1));
        }
      }
    }
  }
  if (sessionId && userDataDir) await removeSessionMeta(userDataDir, sessionId);
  return orphanArtifacts ? { orphanArtifacts } : {};
}
