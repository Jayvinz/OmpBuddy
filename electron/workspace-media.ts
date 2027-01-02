import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { t } from "./i18n";
import {
  assertRealPathInside,
  mediaKindForExt,
  mediaMimeForExt,
  resolveWorkspacePath,
  type MediaKind,
} from "./workspace-fs-core";

export const MEDIA_TOKEN_TTL_MS = 30 * 60 * 1000;

interface MediaTokenEntry {
  abs: string;
  workspace: string;
  mime: string;
  expiresAt: number;
}

const tokens = new Map<string, MediaTokenEntry>();

export interface RegisteredMediaToken {
  token: string;
  media: MediaKind;
  mime: string;
}

function pruneExpired(now: number): void {
  for (const [token, entry] of tokens) {
    if (entry.expiresAt <= now) tokens.delete(token);
  }
}

export function registerMediaToken(workspace: string, rel: string): RegisteredMediaToken {
  const root = path.resolve(workspace);
  const abs = resolveWorkspacePath(root, rel);
  assertRealPathInside(root, abs);
  const stat = fs.statSync(abs);
  if (!stat.isFile()) throw new Error(t("不是文件"));
  const ext = path.extname(abs).toLowerCase();
  const media = mediaKindForExt(ext);
  const mime = mediaMimeForExt(ext);
  if (!media || !mime) throw new Error(t("不支持的文件类型"));
  const now = Date.now();
  pruneExpired(now);
  const token = crypto.randomBytes(16).toString("hex");
  tokens.set(token, { abs, workspace: root, mime, expiresAt: now + MEDIA_TOKEN_TTL_MS });
  return { token, media, mime };
}

/** Resolve a token and slide its 30-minute TTL forward; expired or unknown tokens return null. */
export function lookupMediaToken(token: string): MediaTokenEntry | null {
  const entry = tokens.get(token);
  if (!entry) return null;
  const now = Date.now();
  if (entry.expiresAt <= now) {
    tokens.delete(token);
    return null;
  }
  entry.expiresAt = now + MEDIA_TOKEN_TTL_MS;
  return entry;
}

export interface ByteRange {
  start: number;
  end: number;
}

function parseIndex(value: string): number | null {
  if (!/^\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Parse a single `bytes=` range against a file size. Returns inclusive bounds clamped to the file,
 * or null when the header is malformed, multi-range, or unsatisfiable.
 */
export function parseRangeHeader(header: string | null | undefined, size: number): ByteRange | null {
  if (typeof header !== "string" || size <= 0) return null;
  const match = /^\s*bytes=(\d*)-(\d*)\s*$/i.exec(header);
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return null;
  if (!rawStart) {
    const suffix = parseIndex(rawEnd);
    if (suffix === null || suffix <= 0) return null;
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = parseIndex(rawStart);
  if (start === null || start >= size) return null;
  if (!rawEnd) return { start, end: size - 1 };
  const end = parseIndex(rawEnd);
  if (end === null || end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}

function tokenFromUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "ompbuddy-file:" || url.hostname !== "media") return null;
    const match = /^\/([0-9a-f]+)$/i.exec(url.pathname);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

function toWebStream(nodeStream: fs.ReadStream): ReadableStream<Uint8Array> {
  let closed = false;
  return new ReadableStream<Uint8Array>({
    start(controller) {
      nodeStream.on("data", (chunk: Buffer | string) => {
        if (closed) return;
        controller.enqueue(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
        if ((controller.desiredSize ?? 0) <= 0) nodeStream.pause();
      });
      nodeStream.on("end", () => {
        if (closed) return;
        closed = true;
        controller.close();
      });
      nodeStream.on("error", (err) => {
        if (closed) return;
        closed = true;
        try {
          controller.error(err);
        } catch {
          /* stream already closed */
        }
      });
    },
    pull() {
      if (!closed) nodeStream.resume();
    },
    cancel() {
      closed = true;
      nodeStream.destroy();
    },
  });
}

function fileStream(abs: string, range?: ByteRange): ReadableStream<Uint8Array> {
  return toWebStream(fs.createReadStream(abs, range ? { start: range.start, end: range.end } : undefined));
}

const notFound = () => new Response("Not Found", { status: 404 });

export async function handleMediaRequest(request: Request): Promise<Response> {
  const token = tokenFromUrl(request.url);
  const entry = token ? lookupMediaToken(token) : null;
  if (!entry) return notFound();

  let stat: fs.Stats;
  try {
    assertRealPathInside(entry.workspace, entry.abs);
    stat = fs.statSync(entry.abs);
  } catch {
    return notFound();
  }
  if (!stat.isFile()) return notFound();

  const size = stat.size;
  const baseHeaders: Record<string, string> = {
    "Content-Type": entry.mime,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
  };
  const rangeHeader = request.headers.get("range");
  if (rangeHeader === null) {
    const headers = { ...baseHeaders, "Content-Length": String(size) };
    if (request.method === "HEAD") return new Response(null, { status: 200, headers });
    return new Response(fileStream(entry.abs), { status: 200, headers });
  }

  const range = parseRangeHeader(rangeHeader, size);
  if (!range) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${size}`, "Accept-Ranges": "bytes" },
    });
  }
  const length = range.end - range.start + 1;
  const headers = {
    ...baseHeaders,
    "Content-Length": String(length),
    "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
  };
  if (request.method === "HEAD") return new Response(null, { status: 206, headers });
  return new Response(fileStream(entry.abs, range), { status: 206, headers });
}
