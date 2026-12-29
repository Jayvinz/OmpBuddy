import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";

export interface SessionInfo {
  id: string;
  file: string;
  dir: string;
  cwd: string;
  title: string;
  createdAt: number;
  updatedAt: number;
}

interface SessionHeader {
  type: "session";
  id: string;
  title?: string;
  timestamp?: string;
  cwd?: string;
}

const HEAD_BYTES = 64 * 1024;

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

function parseSessionHead(text: string): { header: SessionHeader; title?: string } | null {
  let header: SessionHeader | null = null;
  let title: string | undefined;
  for (const line of text.split("\n").slice(0, 12)) {
    if (!line.trim()) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) continue;
    const entry = parsed as Record<string, unknown>;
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

/** List file-backed omp sessions stored under the embedded agent dir. */
export async function listSessions(agentDir: string): Promise<SessionInfo[]> {
  const sessionsRoot = path.join(agentDir, "sessions");
  const files: string[] = [];
  await walkJsonl(sessionsRoot, 3, files);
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
        sessions.push({
          id: parsed.header.id,
          file,
          dir: path.dirname(file),
          cwd,
          title: parsed.title || "",
          createdAt: Number.isFinite(createdAt) ? createdAt : stat.birthtimeMs,
          updatedAt: stat.mtimeMs,
        });
      } catch {
        /* unreadable file: skip */
      }
    }),
  );
  sessions.sort((a, b) => b.updatedAt - a.updatedAt);
  return sessions;
}
