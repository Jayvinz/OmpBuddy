import * as crypto from "node:crypto";
import WebSocket from "ws";
import { REMOTE_PROTO } from "./protocol";

export type RelayStatus = "connecting" | "registered" | "disconnected" | "error";

export interface RelayClientOptions {
  url: string;
  room: string;
  registrationKey?: string;
  WebSocketImpl?: typeof WebSocket;
  onText(msg: string): void;
  onBinary(data: Buffer): void;
  onOpen?(): void;
  onClose?(info: { code: number; reason: string; willReconnect: boolean }): void;
  onStatus?(status: RelayStatus, error?: string): void;
  now?: () => number;
}

const MIN_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
const REGISTER_TIMEOUT_MS = 8000;

function normalizeBaseUrl(value: string): string {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) throw new Error("relay url is empty");
  const url = new URL(trimmed);
  if (url.protocol === "http:") url.protocol = "ws:";
  else if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol !== "ws:" && url.protocol !== "wss:") throw new Error("relay url must be ws(s)://");
  return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
}

function rawDataToBuffer(data: unknown): Buffer {
  if (Buffer.isBuffer(data)) return data;
  if (Array.isArray(data)) return Buffer.concat(data as Buffer[]);
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  return Buffer.from(String(data), "utf8");
}

export class RelayClient {
  private opts: RelayClientOptions;
  private socket: WebSocket | null = null;
  private stopped = true;
  private registered = false;
  private fatal = false;
  private attempt = 0;
  private lastCloseCode: number | null = null;
  private reconnectTimer: NodeJS.Timeout | undefined;
  private registerTimer: NodeJS.Timeout | undefined;
  private generation = 0;

  constructor(options: RelayClientOptions) {
    this.opts = { ...options };
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.fatal = false;
    this.attempt = 0;
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    this.generation += 1;
    this.clearTimers();
    this.registered = false;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        socket.close(1000, "stopped");
      } catch {
        /* socket already closed */
      }
    }
    this.emitStatus("disconnected");
  }

  reconfigure(patch: Partial<RelayClientOptions>): void {
    const wasStarted = !this.stopped;
    this.opts = { ...this.opts, ...patch };
    this.fatal = false;
    this.attempt = 0;
    this.lastCloseCode = null;
    if (!wasStarted) return;
    this.generation += 1;
    this.clearTimers();
    this.registered = false;
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      try {
        socket.close(1000, "reconfigure");
      } catch {
        /* socket already closed */
      }
    }
    this.connect();
  }

  get connected(): boolean {
    return this.registered && !!this.socket && this.socket.readyState === WebSocket.OPEN;
  }

  sendText(msg: string): boolean {
    return this.sendRaw(msg);
  }

  sendBinary(data: Buffer): boolean {
    return this.sendRaw(data);
  }

  private sendRaw(payload: string | Buffer): boolean {
    const socket = this.socket;
    if (!socket || !this.registered || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  private clearTimers(): void {
    clearTimeout(this.reconnectTimer);
    clearTimeout(this.registerTimer);
    this.reconnectTimer = undefined;
    this.registerTimer = undefined;
  }

  private emitStatus(status: RelayStatus, error?: string): void {
    this.opts.onStatus?.(status, error);
  }

  private connect(): void {
    if (this.stopped || this.fatal) return;
    const gen = ++this.generation;
    let agentUrl: string;
    try {
      const base = normalizeBaseUrl(this.opts.url);
      const th = crypto.createHash("sha256").update(this.opts.room).digest("hex");
      agentUrl = `${base}/v1/agent?th=${th}`;
    } catch (err) {
      this.emitStatus("error", err instanceof Error ? err.message : String(err));
      return;
    }
    this.emitStatus("connecting");
    const Impl = this.opts.WebSocketImpl ?? WebSocket;
    let socket: WebSocket;
    try {
      socket = new Impl(agentUrl, { perMessageDeflate: false });
    } catch (err) {
      this.emitStatus("error", err instanceof Error ? err.message : String(err));
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    const isCurrent = () => gen === this.generation && this.socket === socket;

    socket.on("open", () => {
      if (!isCurrent()) return;
      this.opts.onOpen?.();
      const register: Record<string, unknown> = { t: "register", proto: REMOTE_PROTO };
      if (this.opts.registrationKey) register.key = this.opts.registrationKey;
      try {
        socket.send(JSON.stringify(register));
      } catch {
        try {
          socket.close();
        } catch {
          /* already closed */
        }
        return;
      }
      this.registerTimer = setTimeout(() => {
        if (!isCurrent() || this.registered) return;
        this.emitStatus("error", "注册超时");
        try {
          socket.close(4000, "register_timeout");
        } catch {
          /* already closed */
        }
      }, REGISTER_TIMEOUT_MS);
      this.registerTimer.unref?.();
    });

    socket.on("message", (data: WebSocket.RawData, isBinary: boolean) => {
      if (!isCurrent()) return;
      if (isBinary) {
        this.opts.onBinary(rawDataToBuffer(data));
        return;
      }
      const text = rawDataToBuffer(data).toString("utf8");
      if (!this.registered) {
        try {
          const parsed = JSON.parse(text) as { t?: unknown };
          if (parsed && parsed.t === "registered") {
            this.registered = true;
            this.attempt = 0;
            this.lastCloseCode = null;
            clearTimeout(this.registerTimer);
            this.registerTimer = undefined;
            this.emitStatus("registered");
            return;
          }
        } catch {
          /* fall through to protocol handling */
        }
        if (!this.registered) {
          try {
            socket.close(1002, "unexpected_frame");
          } catch {
            /* already closed */
          }
          return;
        }
      }
      this.opts.onText(text);
    });

    socket.on("error", (err: Error) => {
      if (!isCurrent()) return;
      this.emitStatus("error", err && err.message ? err.message : "relay error");
    });

    socket.on("close", (code: number, reason: Buffer | string) => {
      if (!isCurrent()) return;
      this.socket = null;
      clearTimeout(this.registerTimer);
      this.registerTimer = undefined;
      const wasRegistered = this.registered;
      this.registered = false;
      const reasonText = Buffer.isBuffer(reason) ? reason.toString("utf8") : String(reason ?? "");
      this.lastCloseCode = code;
      this.emitStatus("disconnected");
      if (this.stopped) return;
      if (code === 4003) {
        this.fatal = true;
        this.emitStatus("error", "注册密钥无效");
        this.opts.onClose?.({ code, reason: reasonText, willReconnect: false });
        return;
      }
      if (wasRegistered) this.attempt = 0;
      this.scheduleReconnect(code);
      this.opts.onClose?.({ code, reason: reasonText, willReconnect: true });
    });
  }

  private scheduleReconnect(closeCode: number | null = this.lastCloseCode): void {
    if (this.stopped || this.fatal) return;
    const base = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** Math.min(this.attempt, 5));
    const jitter = 0.8 + Math.random() * 0.4;
    let delay = Math.round(base * jitter);
    if (closeCode === 4000 || this.lastCloseCode === 4000) delay = Math.max(5000, delay);
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      this.connect();
    }, delay);
    this.reconnectTimer.unref?.();
  }
}
