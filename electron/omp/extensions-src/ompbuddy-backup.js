// ob-ext-version: 1
import * as fs from "node:fs";
import * as path from "node:path";
import { createHash } from "node:crypto";

const DEFAULT_MAX_FILE_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_SESSION_BYTES = 50 * 1024 * 1024;
const DEFAULT_EXCLUDES = [
  "**/node_modules/**",
  "**/.git/**",
  "**/dist/**",
  "**/build/**",
  "**/*.lock",
  "**/package-lock.json",
  "**/pnpm-lock.yaml",
  "**/yarn.lock",
];
const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

export default function ompbuddyBackupExtension(pi) {
  const configRoot = process.env.PI_CONFIG_ROOT;
  if (!configRoot) return;
  const root = path.join(configRoot, "backups");
  const turns = new Map();
  const rounds = new Map();
  let seq = 0;

  function readSessionId(ctx) {
    try {
      const id = ctx && ctx.sessionManager && ctx.sessionManager.getSessionId
        ? ctx.sessionManager.getSessionId()
        : "";
      return typeof id === "string" && SESSION_ID_PATTERN.test(id) ? id : "";
    } catch {
      return "";
    }
  }

  function readConfig() {
    let raw = {};
    try {
      raw = JSON.parse(fs.readFileSync(path.join(root, "config.json"), "utf8"));
    } catch {
      raw = {};
    }
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const maxFileBytes = typeof src.maxFileBytes === "number" && Number.isFinite(src.maxFileBytes) && src.maxFileBytes > 0
      ? Math.floor(src.maxFileBytes)
      : DEFAULT_MAX_FILE_BYTES;
    const maxSessionBytes = typeof src.maxSessionBytes === "number" && Number.isFinite(src.maxSessionBytes) && src.maxSessionBytes > 0
      ? Math.floor(src.maxSessionBytes)
      : DEFAULT_MAX_SESSION_BYTES;
    const excludes = Array.isArray(src.excludes)
      ? src.excludes.filter((item) => typeof item === "string" && item.trim())
      : DEFAULT_EXCLUDES;
    return { maxFileBytes, maxSessionBytes, excludes };
  }

  function sessionPaths(sessionId) {
    const dir = path.join(root, sessionId);
    return { dir, filesDir: path.join(dir, "files"), manifest: path.join(dir, "manifest.jsonl") };
  }

  function appendRecord(manifest, record) {
    fs.mkdirSync(path.dirname(manifest), { recursive: true });
    fs.appendFileSync(manifest, `${JSON.stringify(record)}\n`, "utf8");
  }

  function readBackupEntries(manifest) {
    let text = "";
    try {
      text = fs.readFileSync(manifest, "utf8");
    } catch {
      return { entries: [], prunedIds: new Set() };
    }
    const entries = [];
    const prunedIds = new Set();
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let rec;
      try {
        rec = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (!rec || typeof rec !== "object") continue;
      if (rec.type === "prune" && Array.isArray(rec.ids)) {
        for (const id of rec.ids) if (typeof id === "string") prunedIds.add(id);
        continue;
      }
      if (rec.type !== "backup" || typeof rec.id !== "string" || typeof rec.relPath !== "string") continue;
      entries.push(rec);
    }
    return { entries, prunedIds };
  }

  function latestEntryForPath(manifest, relPath) {
    const { entries, prunedIds } = readBackupEntries(manifest);
    for (let i = entries.length - 1; i >= 0; i -= 1) {
      if (entries[i].relPath === relPath && !prunedIds.has(entries[i].id)) return entries[i];
    }
    return null;
  }

  function nextId(filesDir) {
    for (;;) {
      seq += 1;
      const ts = Date.now();
      const id = `${ts}-${seq}`;
      if (!fs.existsSync(path.join(filesDir, id))) return { id, ts };
    }
  }

  function isExcluded(relPath, excludes) {
    for (const pattern of excludes) {
      try {
        if (typeof Bun !== "undefined" && Bun.Glob) {
          if (new Bun.Glob(pattern).match(relPath)) return true;
        }
      } catch {
        /* invalid glob patterns are ignored */
      }
    }
    return false;
  }

  const HASHLINE_HEADER_RE = /^\[(?:([^]+)#[0-9A-Fa-f]{4}|([^#]+))\]$/;

  function unwrapHashlineTarget(value) {
    const text = String(value ?? "").trim();
    const match = HASHLINE_HEADER_RE.exec(text);
    return match ? (match[1] ?? match[2] ?? "").trim() : text;
  }

  function stripMatchingQuotes(value) {
    const text = value.trim();
    if (text.length >= 2 && (text[0] === '"' || text[0] === "'") && text[0] === text[text.length - 1]) {
      return text.slice(1, -1);
    }
    return text;
  }

  function parseSloppyTarget(value) {
    const raw = String(value ?? "").trim();
    if (!raw) return "";
    if (raw.startsWith('"')) {
      try {
        const parsed = JSON.parse(raw);
        return typeof parsed === "string" ? parsed : "";
      } catch {
        return "";
      }
    }
    if (/(?:^|\s)all$/i.test(raw)) return "";
    return raw;
  }

  function parsePatchTargets(input) {
    const text = typeof input === "string" ? input : "";
    if (!text) return [];
    const found = [];
    const push = (value) => {
      const cleaned = String(value ?? "").trim();
      if (cleaned && !found.includes(cleaned)) found.push(cleaned);
    };
    for (const line of text.split(/\r?\n/)) {
      const trimmedEnd = line.trimEnd();
      let match = /^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$/.exec(trimmedEnd);
      if (match) {
        push(match[1]);
        continue;
      }
      match = /^\*\*\* Move to:\s*(.+)$/.exec(trimmedEnd);
      if (match) {
        push(match[1]);
        continue;
      }
      match = /^@@:open\s+(.+)$/.exec(trimmedEnd);
      if (match) {
        const target = parseSloppyTarget(match[1]);
        if (target) push(target);
        continue;
      }
      const hashline = /^\[(.+)#(?:[0-9A-Fa-f]{4}|[A-Za-z0-9?_]{1,16})\]$/.exec(trimmedEnd);
      if (hashline) {
        const target = stripMatchingQuotes(hashline[1]);
        if (target) push(target);
      }
    }
    return found;
  }

  function extractTargets(input) {
    if (!input || typeof input !== "object") return null;
    const found = [];
    const push = (value, unwrap) => {
      const cleaned = unwrap ? unwrapHashlineTarget(value) : String(value ?? "").trim();
      if (cleaned && !found.includes(cleaned)) found.push(cleaned);
    };
    if (Array.isArray(input.paths)) {
      for (const value of input.paths) if (typeof value === "string") push(value, false);
    }
    if (typeof input.path === "string") push(input.path, true);
    if (typeof input._path === "string") push(input._path, true);
    if (Array.isArray(input.edits)) {
      for (const edit of input.edits) {
        if (edit && typeof edit === "object" && typeof edit.rename === "string") push(edit.rename, false);
      }
    }
    if (found.length === 0) {
      for (const key of ["input", "_input"]) {
        if (typeof input[key] === "string") {
          for (const target of parsePatchTargets(input[key])) push(target, false);
        }
      }
    }
    return found.length > 0 ? found : null;
  }

  function toWorkspaceRelPath(cwd, rawTarget) {
    const cwdResolved = path.resolve(cwd);
    const target = path.resolve(cwdResolved, rawTarget);
    const relative = path.relative(cwdResolved, target);
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) return { relPath: null, target };
    const relPath = relative.split(path.sep).join("/");
    if (!relPath || relPath.split("/").some((part) => part === "..")) return { relPath: null, target };
    try {
      if (fs.existsSync(target) && fs.existsSync(cwdResolved)) {
        const cwdReal = fs.realpathSync(cwdResolved);
        const targetReal = fs.realpathSync(target);
        const realRel = path.relative(cwdReal, targetReal);
        if (!realRel || realRel.startsWith("..") || path.isAbsolute(realRel)) return { relPath: null, target };
      }
    } catch {
      /* fall back to lexical containment */
    }
    return { relPath, target };
  }

  function pruneSession(paths, manifest, maxSessionBytes) {
    if (!(maxSessionBytes > 0)) return;
    const { entries, prunedIds } = readBackupEntries(manifest);
    const candidates = [];
    let total = 0;
    for (const entry of entries) {
      if (entry.existed !== true || !entry.file || prunedIds.has(entry.id)) continue;
      if (!/^files\/[A-Za-z0-9_-]+$/.test(entry.file)) continue;
      const filePath = path.join(paths.dir, entry.file);
      let size = 0;
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) continue;
        size = stat.size;
      } catch {
        continue;
      }
      candidates.push({ entry, filePath, size });
      total += size;
    }
    if (total <= maxSessionBytes) return;
    candidates.sort((a, b) => (Number(a.entry.ts) || 0) - (Number(b.entry.ts) || 0) || String(a.entry.id).localeCompare(String(b.entry.id)));
    const removedIds = [];
    for (const item of candidates) {
      if (total <= maxSessionBytes) break;
      try {
        fs.rmSync(item.filePath, { force: true });
        total -= item.size;
        removedIds.push(item.entry.id);
      } catch (err) {
        console.warn("[ompbuddy-backup] prune remove failed:", err && err.message ? err.message : String(err));
      }
    }
    if (removedIds.length > 0) appendRecord(manifest, { type: "prune", ids: removedIds, ts: Date.now() });
  }

  async function backupTarget(ctx, event, config, relPath, target, turn, round) {
    const sessionId = readSessionId(ctx);
    if (!sessionId) return;
    const paths = sessionPaths(sessionId);
    const base = {
      turn,
      round,
      ...(typeof event.toolCallId === "string" ? { toolCallId: event.toolCallId } : {}),
      toolName: event.toolName,
      relPath,
    };
    try {
      if (isExcluded(relPath, config.excludes)) {
        appendRecord(paths.manifest, { type: "skip", reason: "excluded", ts: Date.now(), ...base });
        return;
      }
      if (!fs.existsSync(target)) {
        const { id, ts } = nextId(paths.filesDir);
        appendRecord(paths.manifest, { type: "backup", id, ts, ...base, existed: false, size: 0 });
        return;
      }
      const stat = fs.statSync(target);
      if (!stat.isFile()) {
        appendRecord(paths.manifest, { type: "skip", reason: "not-file", ts: Date.now(), ...base });
        return;
      }
      if (stat.size > config.maxFileBytes) {
        appendRecord(paths.manifest, { type: "skip", reason: "too-large", ts: Date.now(), ...base });
        return;
      }
      const buffer = fs.readFileSync(target);
      if (buffer.length > config.maxFileBytes) {
        appendRecord(paths.manifest, { type: "skip", reason: "too-large", ts: Date.now(), ...base });
        return;
      }
      const sha256 = createHash("sha256").update(buffer).digest("hex");
      const latest = latestEntryForPath(paths.manifest, relPath);
      if (latest && latest.sha256 === sha256) return;
      fs.mkdirSync(paths.filesDir, { recursive: true });
      const { id, ts } = nextId(paths.filesDir);
      const file = `files/${id}`;
      fs.writeFileSync(path.join(paths.dir, file), buffer);
      appendRecord(paths.manifest, {
        type: "backup",
        id,
        ts,
        ...base,
        existed: true,
        size: buffer.length,
        sha256,
        file,
      });
      pruneSession(paths, paths.manifest, config.maxSessionBytes);
    } catch (err) {
      console.warn("[ompbuddy-backup] backup failed:", err && err.message ? err.message : String(err));
    }
  }

  function readMaxCounters(manifest) {
    let maxTurn = 0;
    let maxRound = 0;
    let text = "";
    try {
      text = fs.readFileSync(manifest, "utf8");
    } catch {
      return { turn: 0, round: 0 };
    }
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        continue;
      }
      if (!record || typeof record !== "object") continue;
      if (typeof record.turn === "number" && Number.isFinite(record.turn) && record.turn > maxTurn) {
        maxTurn = record.turn;
      }
      if (typeof record.round === "number" && Number.isFinite(record.round) && record.round > maxRound) {
        maxRound = record.round;
      }
    }
    return { turn: maxTurn, round: maxRound };
  }

  pi.on("session_start", async (_event, ctx) => {
    try {
      const sessionId = readSessionId(ctx);
      if (!sessionId) return;
      // Seed from the persisted manifest so rounds stay monotonic across kernel/app restarts.
      const counters = readMaxCounters(sessionPaths(sessionId).manifest);
      turns.set(sessionId, counters.turn);
      rounds.set(sessionId, counters.round);
    } catch (err) {
      console.warn("[ompbuddy-backup] session_start failed:", err && err.message ? err.message : String(err));
    }
  });

  pi.on("turn_start", async (_event, ctx) => {
    try {
      const sessionId = readSessionId(ctx);
      if (!sessionId) return;
      turns.set(sessionId, (turns.get(sessionId) || 0) + 1);
    } catch (err) {
      console.warn("[ompbuddy-backup] turn_start failed:", err && err.message ? err.message : String(err));
    }
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    try {
      const sessionId = readSessionId(ctx);
      if (!sessionId) return;
      rounds.set(sessionId, (rounds.get(sessionId) || 0) + 1);
    } catch (err) {
      console.warn("[ompbuddy-backup] before_agent_start failed:", err && err.message ? err.message : String(err));
    }
  });

  pi.on("tool_call", async (event, ctx) => {
    try {
      if (!event || (event.toolName !== "write" && event.toolName !== "edit")) return;
      const sessionId = readSessionId(ctx);
      if (!sessionId) return;
      const config = readConfig();
      const turn = turns.get(sessionId) || 0;
      const round = rounds.get(sessionId) || 0;
      const cwd = ctx && typeof ctx.cwd === "string" && ctx.cwd ? ctx.cwd : "";
      if (!cwd) return;
      const targets = extractTargets(event.input);
      if (targets === null || targets.length === 0) {
        appendRecord(sessionPaths(sessionId).manifest, {
          type: "skip",
          reason: "unparsed-edit",
          ts: Date.now(),
          turn,
          round,
          ...(typeof event.toolCallId === "string" ? { toolCallId: event.toolCallId } : {}),
          toolName: event.toolName,
        });
        return;
      }
      for (const rawTarget of targets) {
        try {
          const { relPath, target } = toWorkspaceRelPath(cwd, rawTarget);
          if (!relPath || !target) {
            appendRecord(sessionPaths(sessionId).manifest, {
              type: "skip",
              reason: "outside-workspace",
              ts: Date.now(),
              turn,
              round,
              ...(typeof event.toolCallId === "string" ? { toolCallId: event.toolCallId } : {}),
              toolName: event.toolName,
            });
            continue;
          }
          await backupTarget(ctx, event, config, relPath, target, turn, round);
        } catch (err) {
          console.warn("[ompbuddy-backup] target failed:", err && err.message ? err.message : String(err));
        }
      }
    } catch (err) {
      console.warn("[ompbuddy-backup] tool_call failed:", err && err.message ? err.message : String(err));
    }
  });
}
