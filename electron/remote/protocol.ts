import * as crypto from "node:crypto";
import * as path from "node:path";

export const REMOTE_PROTO = 1;
export const DEFAULT_REMOTE_RELAY_URL = "wss://ompbdc.atoken.tech";
export const PAIRING_TTL_MS = 5 * 60 * 1000;
export const MAX_NOISE_PLAINTEXT = 65535;
export const CHUNK_THRESHOLD = 48 * 1024;
export const CHUNK_SIZE = 40 * 1024;
export const MAX_CHUNK_TOTAL_BYTES = 2 * 1024 * 1024;
export const MAX_CHUNK_COUNT = 128;
export const CHUNK_TIMEOUT_MS = 30_000;

export const REMOTE_ERROR_CODES = [
  "BAD_REQUEST",
  "NOT_FOUND",
  "BUSY",
  "UNSUPPORTED_SESSION",
  "UNAUTHORIZED",
  "RATE_LIMITED",
  "TOO_LARGE",
  "INTERNAL",
] as const;
export type RemoteErrorCode = (typeof REMOTE_ERROR_CODES)[number];

export const REMOTE_METHODS = [
  "ping",
  "workspaces.list",
  "sessions.list",
  "session.open",
  "session.history",
  "session.new",
  "session.send",
  "session.abort",
  "session.queue.remove",
  "session.queue.promote",
  "session.presentation.dismiss",
  "ui.respond",
  "session.resume",
  "automations.list",
  "automations.runs",
  "automations.setStatus",
  "automations.runNow",
  "automations.cancelRun",
  "automations.ui.respond",
] as const;
export type RemoteMethod = (typeof REMOTE_METHODS)[number];

export const UI_RESPONSE_KEYS = ["value", "confirmed", "cancelled", "answers", "data"] as const;

export interface PairingOffer {
  v: 1;
  relay: string;
  room: string;
  desktopKey: string;
  pairSecret: string;
  expiresAt: number;
  name: string;
  proto: 1;
}

export interface RemoteRequestEnvelope {
  v: 1;
  kind: "req";
  id: string;
  method: string;
  params: Record<string, unknown>;
}

export interface RemoteError {
  code: RemoteErrorCode;
  message: string;
}

export interface RemoteResponseEnvelope {
  v: 1;
  kind: "res";
  id: string;
  result?: unknown;
  error?: RemoteError;
}

export interface RemoteEventEnvelope {
  v: 1;
  kind: "evt";
  event: string;
  seq?: number;
  data?: unknown;
}

export interface RemoteChunkEnvelope {
  v: 1;
  kind: "chunk";
  chunkId: string;
  index: number;
  count: number;
  data: string;
}

export type RemoteEnvelope = RemoteRequestEnvelope | RemoteResponseEnvelope | RemoteEventEnvelope | RemoteChunkEnvelope;

export class RemoteProtocolError extends Error {
  constructor(readonly code: RemoteErrorCode, message: string) {
    super(message);
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function base64urlEncode(data: Buffer): string {
  return data.toString("base64url");
}

export function base64urlDecodeStrict(value: string): Buffer {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("invalid base64url");
  const decoded = Buffer.from(value, "base64url");
  if (base64urlEncode(decoded) !== value) throw new Error("non-canonical base64url");
  return decoded;
}

export function isBase64UrlToken(value: unknown, bytes: number): value is string {
  if (typeof value !== "string" || value.length !== Math.ceil((bytes * 4) / 3)) return false;
  try {
    return base64urlDecodeStrict(value).length === bytes;
  } catch {
    return false;
  }
}

export function decodeStandardBase64(value: unknown, bytes: number): Buffer | null {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  try {
    const buf = Buffer.from(value, "base64");
    return buf.length === bytes && buf.toString("base64") === value ? buf : null;
  } catch {
    return null;
  }
}

export function workspacePathKey(value: string): string {
  const normalized = path.resolve(value).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

export function workspaceIdFor(workspace: string): string {
  return base64urlEncode(crypto.createHash("sha256").update(workspacePathKey(workspace)).digest().subarray(0, 12));
}

export function deviceIdFor(publicKey: Buffer): string {
  return base64urlEncode(crypto.createHash("sha256").update(publicKey).digest().subarray(0, 16));
}

export function sessionKey(workspaceId: string, sessionId: string): string {
  return `${workspaceId}:${sessionId}`;
}

function parseRelayUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "wss:" && url.protocol !== "ws:") return null;
    if (!url.hostname) return null;
    if (url.protocol === "ws:") {
      const allowed = ["localhost", "127.0.0.1", "10.0.2.2"];
      if (!allowed.includes(url.hostname)) return null;
    }
    return trimmed.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function validatePairingOffer(value: unknown, now = Date.now()): PairingOffer {
  if (!isRecord(value)) throw new RemoteProtocolError("BAD_REQUEST", "offer must be an object");
  if (value.v !== 1) throw new RemoteProtocolError("BAD_REQUEST", "unsupported offer version");
  if (value.proto !== 1) throw new RemoteProtocolError("BAD_REQUEST", "unsupported proto");
  const relay = parseRelayUrl(value.relay);
  if (!relay) throw new RemoteProtocolError("BAD_REQUEST", "invalid relay url");
  const room = value.room;
  if (!isBase64UrlToken(room, 32)) throw new RemoteProtocolError("BAD_REQUEST", "invalid room");
  const pairSecret = value.pairSecret;
  if (!isBase64UrlToken(pairSecret, 32)) throw new RemoteProtocolError("BAD_REQUEST", "invalid pairSecret");
  const desktopKey = value.desktopKey;
  if (typeof desktopKey !== "string" || !decodeStandardBase64(desktopKey, 32)) {
    throw new RemoteProtocolError("BAD_REQUEST", "invalid desktopKey");
  }
  if (typeof value.name !== "string") throw new RemoteProtocolError("BAD_REQUEST", "invalid name");
  const name = value.name.trim();
  if (name.length < 1 || name.length > 64) throw new RemoteProtocolError("BAD_REQUEST", "invalid name");
  const expiresAt = value.expiresAt;
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) {
    throw new RemoteProtocolError("BAD_REQUEST", "invalid expiresAt");
  }
  if (expiresAt <= now) throw new RemoteProtocolError("BAD_REQUEST", "offer expired");
  if (expiresAt > now + PAIRING_TTL_MS + 30_000) throw new RemoteProtocolError("BAD_REQUEST", "offer expiry too far");
  return {
    v: 1,
    relay,
    room,
    desktopKey,
    pairSecret,
    expiresAt,
    name,
    proto: 1,
  };
}

export function encodePairingUrl(offer: PairingOffer): string {
  const code = base64urlEncode(Buffer.from(JSON.stringify(offer), "utf8"));
  return `ompbuddy://pair?code=${code}`;
}

export function parsePairingUrl(url: string, now = Date.now()): PairingOffer {
  if (typeof url !== "string") throw new RemoteProtocolError("BAD_REQUEST", "invalid pairing url");
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new RemoteProtocolError("BAD_REQUEST", "invalid pairing url");
  }
  if (parsed.protocol !== "ompbuddy:" || parsed.hostname !== "pair") {
    throw new RemoteProtocolError("BAD_REQUEST", "invalid pairing url");
  }
  const code = parsed.searchParams.get("code");
  if (!code) throw new RemoteProtocolError("BAD_REQUEST", "missing pairing code");
  let raw: unknown;
  try {
    raw = JSON.parse(base64urlDecodeStrict(code).toString("utf8"));
  } catch {
    throw new RemoteProtocolError("BAD_REQUEST", "invalid pairing code");
  }
  const offer = validatePairingOffer(raw, now);
  if (parsed.searchParams.get("code") !== base64urlEncode(Buffer.from(JSON.stringify(raw), "utf8"))) {
    throw new RemoteProtocolError("BAD_REQUEST", "invalid pairing code");
  }
  return offer;
}

export interface CreatePairingOfferInput {
  relay: string;
  room: string;
  desktopKey: Buffer | string;
  pairSecret?: Buffer | string;
  name: string;
  expiresAt?: number;
  now?: number;
}

export interface CreatedPairingOffer {
  url: string;
  code: string;
  offer: PairingOffer;
}

export function createPairingOffer(input: CreatePairingOfferInput): CreatedPairingOffer {
  const now = input.now ?? Date.now();
  const desktopKey =
    typeof input.desktopKey === "string" ? input.desktopKey : input.desktopKey.toString("base64");
  const pairSecret =
    input.pairSecret === undefined
      ? base64urlEncode(crypto.randomBytes(32))
      : typeof input.pairSecret === "string"
        ? input.pairSecret
        : base64urlEncode(input.pairSecret);
  const offer = validatePairingOffer(
    {
      v: 1,
      relay: input.relay,
      room: input.room,
      desktopKey,
      pairSecret,
      expiresAt: input.expiresAt ?? now + PAIRING_TTL_MS,
      name: input.name,
      proto: 1,
    },
    now,
  );
  const url = encodePairingUrl(offer);
  const code = url.slice("ompbuddy://pair?code=".length);
  return { url, code, offer };
}

function invalid(message: string): never {
  throw new RemoteProtocolError("BAD_REQUEST", message);
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== "string" || !value.trim()) invalid(`invalid ${field}`);
  return value;
}

function requireBoundedId(value: unknown, field: string, max = 200): string {
  if (typeof value !== "string") invalid(`invalid ${field}`);
  const trimmed = value.trim();
  if (trimmed.length < 1 || trimmed.length > max) invalid(`invalid ${field}`);
  return trimmed;
}

function optionalInteger(value: unknown, field: string, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) invalid(`invalid ${field}`);
  return value;
}

export function parseEnvelope(raw: Buffer | string): RemoteEnvelope {
  let value: unknown;
  try {
    value = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf8"));
  } catch {
    invalid("invalid JSON");
  }
  if (!isRecord(value)) invalid("envelope must be an object");
  if (value.v !== 1) invalid("unsupported version");
  const kind = value.kind;
  if (kind === "req") {
    const id = requireString(value.id, "id");
    const method = requireString(value.method, "method");
    const params = value.params === undefined ? {} : value.params;
    if (!isRecord(params)) invalid("invalid params");
    return { v: 1, kind: "req", id, method, params };
  }
  if (kind === "res") {
    const id = requireString(value.id, "id");
    const out: RemoteResponseEnvelope = { v: 1, kind: "res", id };
    if (value.error !== undefined) {
      if (!isRecord(value.error)) invalid("invalid error");
      const code = value.error.code;
      if (typeof code !== "string" || !(REMOTE_ERROR_CODES as readonly string[]).includes(code)) invalid("invalid error code");
      if (typeof value.error.message !== "string") invalid("invalid error message");
      out.error = { code: code as RemoteErrorCode, message: value.error.message };
    } else if (value.result !== undefined) {
      out.result = value.result;
    }
    return out;
  }
  if (kind === "evt") {
    const event = requireString(value.event, "event");
    const out: RemoteEventEnvelope = { v: 1, kind: "evt", event };
    if (value.seq !== undefined) {
      if (typeof value.seq !== "number" || !Number.isInteger(value.seq) || value.seq < 0) invalid("invalid seq");
      out.seq = value.seq;
    }
    if (value.data !== undefined) out.data = value.data;
    return out;
  }
  if (kind === "chunk") {
    const chunkId = requireString(value.chunkId, "chunkId");
    if (typeof value.count !== "number" || !Number.isInteger(value.count) || value.count < 1 || value.count > MAX_CHUNK_COUNT) {
      invalid("invalid chunk count");
    }
    if (typeof value.index !== "number" || !Number.isInteger(value.index) || value.index < 0 || value.index >= value.count) {
      invalid("invalid chunk index");
    }
    if (typeof value.data !== "string") invalid("invalid chunk data");
    const data = Buffer.from(value.data, "base64");
    if (data.toString("base64") !== value.data) invalid("invalid chunk data");
    return { v: 1, kind: "chunk", chunkId, index: value.index, count: value.count, data: value.data };
  }
  invalid("unknown kind");
}

export function encodeEnvelope(envelope: RemoteEnvelope): string {
  parseEnvelope(JSON.stringify(envelope));
  return JSON.stringify(envelope);
}

export function validateRequestMethod(
  method: string,
  params: unknown,
): { method: RemoteMethod; params: Record<string, unknown> } {
  if (!(REMOTE_METHODS as readonly string[]).includes(method)) invalid("unknown method");
  if (!isRecord(params)) invalid("invalid params");
  const clean: Record<string, unknown> = {};
  switch (method as RemoteMethod) {
    case "ping":
    case "workspaces.list":
    case "sessions.list":
    case "automations.list":
      return { method: method as RemoteMethod, params: clean };
    case "session.open":
    case "session.abort":
      clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      return { method: method as RemoteMethod, params: clean };
    case "session.history": {
      clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      const beforeIndex = optionalInteger(params.beforeIndex, "beforeIndex", 0, Number.MAX_SAFE_INTEGER);
      if (beforeIndex !== undefined) clean.beforeIndex = beforeIndex;
      const limit = optionalInteger(params.limit, "limit", 1, 50);
      if (limit !== undefined) clean.limit = limit;
      return { method: "session.history", params: clean };
    }
    case "session.new": {
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      if (params.title !== undefined) {
        if (typeof params.title !== "string" || params.title.trim().length > 200) invalid("invalid title");
        if (params.title.trim()) clean.title = params.title.trim();
      }
      return { method: "session.new", params: clean };
    }
    case "session.send": {
      clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      if (typeof params.text !== "string") invalid("invalid text");
      const text = params.text.trim();
      if (text.length < 1 || text.length > 20000) invalid("invalid text");
      clean.text = text;
      const mode = params.mode === undefined ? "prompt" : params.mode;
      if (mode !== "prompt" && mode !== "followUp" && mode !== "steer") invalid("invalid mode");
      clean.mode = mode;
      return { method: "session.send", params: clean };
    }
    case "session.queue.remove": {
      clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      if (params.queue !== "steering" && params.queue !== "followUp") invalid("invalid queue");
      clean.queue = params.queue;
      if (typeof params.message !== "string") invalid("invalid message");
      const message = params.message.trim();
      if (message.length < 1 || message.length > 20000) invalid("invalid message");
      clean.message = message;
      return { method: "session.queue.remove", params: clean };
    }
    case "session.queue.promote": {
      clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      if (typeof params.message !== "string") invalid("invalid message");
      const message = params.message.trim();
      if (message.length < 1 || message.length > 20000) invalid("invalid message");
      clean.message = message;
      return { method: "session.queue.promote", params: clean };
    }
    case "session.presentation.dismiss": {
      clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      if (params.kind !== "openUrl" && params.kind !== "editorText") invalid("invalid kind");
      clean.kind = params.kind;
      if (typeof params.id !== "string") invalid("invalid id");
      const id = params.id.trim();
      if (id.length < 1 || id.length > 200) invalid("invalid id");
      clean.id = id;
      return { method: "session.presentation.dismiss", params: clean };
    }
    case "ui.respond": {
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      if (params.sessionId !== undefined) clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.requestId = requireString(params.requestId, "requestId");
      if (!isRecord(params.response)) invalid("invalid response");
      const response: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(params.response)) {
        if (!(UI_RESPONSE_KEYS as readonly string[]).includes(key)) invalid("invalid response field");
        response[key] = value;
      }
      clean.response = response;
      return { method: "ui.respond", params: clean };
    }
    case "session.resume": {
      clean.sessionId = requireString(params.sessionId, "sessionId");
      clean.workspaceId = requireString(params.workspaceId, "workspaceId");
      if (typeof params.lastSeq !== "number" || !Number.isInteger(params.lastSeq) || params.lastSeq < 0) {
        invalid("invalid lastSeq");
      }
      clean.lastSeq = params.lastSeq;
      return { method: "session.resume", params: clean };
    }
    case "automations.runs": {
      clean.automationId = requireBoundedId(params.automationId, "automationId");
      const before = optionalInteger(params.before, "before", 0, Number.MAX_SAFE_INTEGER);
      if (before !== undefined) clean.before = before;
      const limit = optionalInteger(params.limit, "limit", 1, 50);
      if (limit !== undefined) clean.limit = limit;
      return { method: "automations.runs", params: clean };
    }
    case "automations.setStatus": {
      clean.id = requireBoundedId(params.id, "id");
      if (params.status !== "active" && params.status !== "paused") invalid("invalid status");
      clean.status = params.status;
      return { method: "automations.setStatus", params: clean };
    }
    case "automations.runNow": {
      clean.id = requireBoundedId(params.id, "id");
      return { method: "automations.runNow", params: clean };
    }
    case "automations.cancelRun": {
      clean.runId = requireBoundedId(params.runId, "runId");
      return { method: "automations.cancelRun", params: clean };
    }
    case "automations.ui.respond": {
      clean.runId = requireBoundedId(params.runId, "runId");
      clean.requestId = requireBoundedId(params.requestId, "requestId");
      if (!isRecord(params.response)) invalid("invalid response");
      const response: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(params.response)) {
        if (!(UI_RESPONSE_KEYS as readonly string[]).includes(key)) invalid("invalid response field");
        response[key] = value;
      }
      clean.response = response;
      return { method: "automations.ui.respond", params: clean };
    }
  }
  invalid("unknown method");
}

export function encodeApplicationMessage(obj: unknown): Buffer[] {
  const plaintext = Buffer.from(JSON.stringify(obj), "utf8");
  if (plaintext.length <= CHUNK_THRESHOLD) return [plaintext];
  if (plaintext.length > MAX_CHUNK_TOTAL_BYTES) throw new RemoteProtocolError("TOO_LARGE", "message too large");
  const count = Math.ceil(plaintext.length / CHUNK_SIZE);
  if (count > MAX_CHUNK_COUNT) throw new RemoteProtocolError("TOO_LARGE", "message too large");
  const chunkId = base64urlEncode(crypto.randomBytes(12));
  const chunks: Buffer[] = [];
  for (let index = 0; index < count; index += 1) {
    const slice = plaintext.subarray(index * CHUNK_SIZE, Math.min(plaintext.length, (index + 1) * CHUNK_SIZE));
    const envelope: RemoteChunkEnvelope = {
      v: 1,
      kind: "chunk",
      chunkId,
      index,
      count,
      data: slice.toString("base64"),
    };
    chunks.push(Buffer.from(JSON.stringify(envelope), "utf8"));
  }
  return chunks;
}

interface PartialChunk {
  count: number;
  parts: Map<number, Buffer>;
  totalBytes: number;
  updatedAt: number;
}

export class ChunkAssembler {
  private pending = new Map<string, PartialChunk>();

  constructor(private readonly now: () => number = Date.now) {}

  push(chunk: RemoteChunkEnvelope): Buffer | null {
    const now = this.now();
    for (const [id, entry] of this.pending) {
      if (now - entry.updatedAt <= CHUNK_TIMEOUT_MS) continue;
      this.pending.delete(id);
      if (id === chunk.chunkId) throw new RemoteProtocolError("BAD_REQUEST", "chunk timed out");
    }
    let entry = this.pending.get(chunk.chunkId);
    if (!entry) {
      if (chunk.count < 1 || chunk.count > MAX_CHUNK_COUNT) {
        throw new RemoteProtocolError("TOO_LARGE", "too many chunks");
      }
      entry = { count: chunk.count, parts: new Map(), totalBytes: 0, updatedAt: now };
      this.pending.set(chunk.chunkId, entry);
    }
    if (entry.count !== chunk.count) {
      this.pending.delete(chunk.chunkId);
      throw new RemoteProtocolError("BAD_REQUEST", "chunk count mismatch");
    }
    if (entry.parts.has(chunk.index)) {
      this.pending.delete(chunk.chunkId);
      throw new RemoteProtocolError("BAD_REQUEST", "duplicate chunk");
    }
    const data = Buffer.from(chunk.data, "base64");
    entry.totalBytes += data.length;
    entry.updatedAt = now;
    if (entry.totalBytes > MAX_CHUNK_TOTAL_BYTES || entry.parts.size + 1 > MAX_CHUNK_COUNT) {
      this.pending.delete(chunk.chunkId);
      throw new RemoteProtocolError("TOO_LARGE", "chunked message too large");
    }
    entry.parts.set(chunk.index, data);
    if (entry.parts.size < entry.count) return null;
    const ordered: Buffer[] = [];
    for (let i = 0; i < entry.count; i += 1) {
      const part = entry.parts.get(i);
      if (!part) {
        this.pending.delete(chunk.chunkId);
        throw new RemoteProtocolError("BAD_REQUEST", "missing chunk");
      }
      ordered.push(part);
    }
    this.pending.delete(chunk.chunkId);
    return Buffer.concat(ordered);
  }

  clear(): void {
    this.pending.clear();
  }
}
