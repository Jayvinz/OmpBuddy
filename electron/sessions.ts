import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";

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

export interface SessionMetaEntry {
  sessionId: string;
  groupCwd?: string;
  worktree?: SessionWorktreeInfo;
  createdAt: number;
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
}

interface SessionHeader {
  type: "session";
  id: string;
  title?: string;
  timestamp?: string;
  cwd?: string;
}

const HEAD_BYTES = 64 * 1024;
const TITLE_SLOT_BYTES = 256;
const SESSION_META_FILE = "sessions-meta.json";
const LEGACY_WORKTREE_META_FILE = "session-worktrees.json";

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

function sessionFilePath(agentDir: string, file: string): string {
  const root = path.resolve(agentDir, "sessions");
  const resolved = path.resolve(String(file ?? ""));
  const rel = path.relative(root, resolved);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel) || !resolved.toLowerCase().endsWith(".jsonl")) {
    throw new Error("无效的会话文件");
  }
  return resolved;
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

function normalizeMetaEntry(raw: unknown): SessionMetaEntry | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const sessionId = typeof rec.sessionId === "string" ? rec.sessionId.trim() : "";
  if (!sessionId) return null;
  const worktree = normalizeWorktreeInfo(rec.worktree) ?? normalizeWorktreeInfo(rec);
  const rawGroupCwd = rec.groupCwd;
  const hasGroup = typeof rawGroupCwd === "string";
  if (!worktree && !hasGroup) return null;
  const groupCwd = typeof rawGroupCwd === "string" ? (rawGroupCwd.trim() ? path.resolve(rawGroupCwd) : "") : undefined;
  return {
    sessionId,
    ...(hasGroup ? { groupCwd } : {}),
    ...(worktree ? { worktree } : {}),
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
  if (!worktree) return Promise.reject(new Error("无效的 Worktree 元数据"));
  return withMetaLock(async () => {
    const map = await readSessionMeta(userDataDir);
    map[meta.sessionId] = {
      sessionId: meta.sessionId,
      groupCwd: meta.groupCwd.trim() ? path.resolve(meta.groupCwd) : "",
      worktree,
      createdAt: Number.isFinite(meta.createdAt) ? meta.createdAt : Date.now(),
    };
    await writeMetaMap(userDataDir, map);
  });
}

export function setSessionGroup(
  userDataDir: string,
  sessionId: string,
  groupCwd: string | null,
): Promise<void> {
  const id = sessionId.trim();
  if (!id) return Promise.reject(new Error("无效的会话 ID"));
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

function removeSessionMeta(userDataDir: string, sessionId: string): Promise<void> {
  return withMetaLock(async () => {
    const map = await readSessionMeta(userDataDir);
    if (!(sessionId in map)) return;
    delete map[sessionId];
    await writeMetaMap(userDataDir, map);
  });
}

/** List file-backed omp sessions stored under the embedded agent dir. */
export async function listSessions(agentDir: string, userDataDir?: string): Promise<SessionInfo[]> {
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
        if (!parsed) return;
        const stat = await fsp.stat(file);
        // Empty sessions created by switching/resetting are noise; hide files with no messages.
        if (stat.size < 64 * 1024 && !head.includes('"type":"message"')) return;
        const cwd = parsed.header.cwd ? path.resolve(parsed.header.cwd) : "";
        if (!cwd) return;
        const createdAt = parsed.header.timestamp ? Date.parse(parsed.header.timestamp) : stat.birthtimeMs;
        const meta = metaMap[parsed.header.id];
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
  if (Buffer.byteLength(line, "utf8") !== TITLE_SLOT_BYTES) throw new Error("会话标题序列化失败");
  return line;
}

/** Rename a session file in place, preserving the omp title slot and header metadata. */
export async function renameSession(agentDir: string, file: string, rawTitle: string): Promise<string> {
  const resolved = sessionFilePath(agentDir, file);
  const title = String(rawTitle ?? "").replace(/[\r\n]+/g, " ").trim();
  if (!title) throw new Error("会话名称不能为空");
  if ([...title].length > 200) throw new Error("会话名称不能超过 200 个字符");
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
  if (!slot && !headerUpdated) throw new Error("无法识别会话文件格式");

  const rest = Buffer.from(lines.join("\n"), "utf8");
  const output = slot ? Buffer.concat([slot, rest]) : rest;
  await fsp.writeFile(resolved, output);
  await fsp.utimes(resolved, stat.atime, stat.mtime);
  return title;
}

/** Permanently delete a session file and its worktree metadata. */
export async function deleteSession(agentDir: string, file: string, userDataDir?: string): Promise<void> {
  const resolved = sessionFilePath(agentDir, file);
  let sessionId: string | undefined;
  try {
    const parsed = parseSessionHead(await readHead(resolved));
    sessionId = parsed?.header.id;
  } catch {
    /* missing/unreadable file still gets removed below */
  }
  await fsp.rm(resolved, { force: true });
  if (sessionId && userDataDir) await removeSessionMeta(userDataDir, sessionId);
}
