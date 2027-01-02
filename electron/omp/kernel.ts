import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import { ensureUnixPath } from "../platform-env";
import { detachedProcessOption, killProcessTree } from "../process-tree";
import { buildKernelTrustArgs } from "../workspace-trust";

export interface KernelPaths {
  bun: string;
  cli: string;
}

export interface KernelConfig {
  workspace: string;
  ompRoot: string;
  agentDir: string;
  approvalMode?: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  logDir?: string;
  untrustedProject?: boolean;
  configOverlayPath?: string;
}

export interface KernelEnvConfig {
  ompRoot: string;
  agentDir: string;
  env?: Record<string, string>;
}

/**
 * omp vars that pick its config/profile layout. They belong to the kernel host only; letting the
 * host env or settings.env set them either escapes OmpBuddy's root or desyncs the agent dir.
 * Keys are compared upper-case because Windows env names are case-insensitive.
 */
export const RESERVED_KERNEL_ENV: Record<string, true> = {
  PI_CONFIG_ROOT: true,
  PI_CODING_AGENT_DIR: true,
  PI_CONFIG_DIR: true,
  PI_PROFILE: true,
  OMP_PROFILE: true,
  PI_NO_PTY: true,
  NODE_OPTIONS: true,
  ELECTRON_RUN_AS_NODE: true,
};

// Host-side third-party AI credentials/CLI markers that must not leak into the kernel.
// OmpBuddy injects its own settings.env after this filter, so app-managed keys still work.
const HOST_THIRD_PARTY_ENV_PREFIXES = [
  "ANTHROPIC_",
  "CLAUDE",
  "OPENAI_",
  "GEMINI_",
  "GOOGLE_API_KEY",
  "GOOGLE_GENERATIVE_AI",
  "DEEPSEEK_",
  "XAI_",
  "GROQ_",
  "MISTRAL_",
  "OPENROUTER_",
  "AZURE_OPENAI_",
  "CEREBRAS_",
  "TOGETHER_",
  "FIREWORKS_",
  "COHERE_",
  "PERPLEXITY_",
  "DASHSCOPE_",
  "MOONSHOT_",
  "KIMI_",
  "MINIMAX_",
  "HUGGINGFACE_",
  "HF_TOKEN",
  "OLLAMA_API_KEY",
  "VERTEX_",
];

function buildIsolatedOmpEnv(config: KernelEnvConfig): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    const upper = key.toUpperCase();
    // Strip host OB_* (OmpBuddy control), PI_* and OMP_* (host omp profile) so none leak into the kernel.
    if (upper.startsWith("OB_") || upper.startsWith("PI_") || upper.startsWith("OMP_")) continue;
    if (upper === "ELECTRON_RUN_AS_NODE" || upper === "NODE_OPTIONS") continue;
    if (HOST_THIRD_PARTY_ENV_PREFIXES.some((prefix) => upper.startsWith(prefix))) continue;
    env[key] = value;
  }
  for (const [key, value] of Object.entries(config.env ?? {})) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    const upper = key.toUpperCase();
    if (upper.startsWith("OB_") || RESERVED_KERNEL_ENV[upper]) continue;
    env[key] = value;
  }
  env.PI_CONFIG_ROOT = config.ompRoot;
  env.PI_CODING_AGENT_DIR = config.agentDir;
  ensureUnixPath(env);
  return env;
}

/** Environment shared by the omp kernel and the settings helper, keeping config state inside OmpBuddy. */
export function buildKernelEnv(config: KernelEnvConfig): NodeJS.ProcessEnv {
  const env = buildIsolatedOmpEnv(config);
  env.NO_COLOR = "1";
  env.FORCE_COLOR = "0";
  env.PI_NO_PTY = "1";
  return env;
}

/** Environment for the interactive TUI: same isolation, but colors and bash PTY overlays stay enabled. */
export function buildTuiEnv(config: KernelEnvConfig): NodeJS.ProcessEnv {
  const env = buildIsolatedOmpEnv(config);
  for (const key of Object.keys(env)) {
    const upper = key.toUpperCase();
    if (upper === "NO_COLOR" || upper === "FORCE_COLOR") delete env[key];
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  env.FORCE_COLOR = "1";
  return env;
}

function isFrame(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
  command: string;
}

interface ChunkState {
  count: number;
  byteLength: number;
  nextIndex: number;
  parts: Buffer[];
  receivedBytes: number;
}

interface ReadyFrame {
  type: "ready";
  protocolVersion: number;
  supportedProtocolVersions?: number[];
  maxFrameBytes?: number;
  maxReassembledFrameBytes?: number;
}

function errorMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (typeof rec.message === "string") return rec.message;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

/**
 * Owns one `omp --mode rpc-ui` child process (vendored source, bundled Bun runtime)
 * and speaks omp's newline-delimited JSON RPC protocol with v2 frame reassembly.
 */
export class OmpKernel extends EventEmitter {
  readonly workspace: string;
  private child: ChildProcessWithoutNullStreams | null = null;
  private stdoutBuf = "";
  private stderrTail = "";
  private pending = new Map<string, Pending>();
  private seq = 0;
  private chunks = new Map<string, ChunkState>();
  private maxReassembledBytes = 64 * 1024 * 1024;
  private ready: Promise<void> | null = null;
  private readyResolve: (() => void) | null = null;
  private readyReject: ((err: Error) => void) | null = null;
  private exited = false;
  private logStream: fs.WriteStream | null = null;

  constructor(private readonly config: KernelConfig) {
    super();
    this.workspace = config.workspace;
  }

  get isAlive(): boolean {
    return !!this.child && !this.exited;
  }

  async start(): Promise<void> {
    if (this.ready) return this.ready;
    this.ready = new Promise<void>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    this.spawnChild();
    const timeout = setTimeout(() => {
      this.failReady(new Error("omp kernel startup timed out after 90s"));
    }, 90_000);
    try {
      await this.ready;
    } finally {
      clearTimeout(timeout);
    }
  }

  private spawnChild(): void {
    const { paths, workspace, ompRoot, agentDir, approvalMode, untrustedProject } = this.config;
    const args = [paths.cli, "--mode", "rpc-ui"];
    if (approvalMode) args.push("--approval-mode", approvalMode);
    args.push(...buildKernelTrustArgs(workspace, untrustedProject === true, this.config.configOverlayPath ?? ""));

    const env = buildKernelEnv(this.config);
    // Must stay after buildKernelEnv so a user-level settings.env entry cannot override trust.
    if (untrustedProject) env.OMP_UNTRUSTED_PROJECT = "1";

    if (this.config.logDir) {
      try {
        fs.mkdirSync(this.config.logDir, { recursive: true });
        this.logStream = fs.createWriteStream(path.join(this.config.logDir, "kernel.log"), { flags: "a" });
      } catch {
        this.logStream = null;
      }
    }

    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(paths.bun, args, {
        cwd: untrustedProject ? agentDir : workspace,
        env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        ...detachedProcessOption,
      });
    } catch (err) {
      this.failReady(new Error(`failed to spawn omp kernel: ${errorMessage(err)}`));
      return;
    }
    this.child = child;
    this.exited = false;

    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => this.onStdout(chunk));
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-8192);
      this.logStream?.write(chunk);
    });
    child.stdin.on("error", () => {
      /* EPIPE after abort/exit is expected; exit handler cleans up */
    });
    child.on("error", (err) => {
      this.exited = true;
      this.child = null;
      this.failReady(new Error(`omp kernel process error: ${err.message}`));
      this.logStream?.end();
      this.logStream = null;
    });
    child.on("exit", (code, signal) => {
      this.exited = true;
      this.child = null;
      const tail = this.stderrTail.trim();
      this.failReady(new Error(tail ? `omp kernel exited (${code ?? signal}): ${tail}` : `omp kernel exited (${code ?? signal})`));
      for (const [id, p] of this.pending) {
        clearTimeout(p.timer);
        p.reject(new Error(`omp kernel exited while ${p.command} was pending`));
        this.pending.delete(id);
      }
      this.logStream?.end();
      this.logStream = null;
      this.emit("exit", code, signal);
    });
  }

  private failReady(err: Error): void {
    if (this.readyReject) {
      const reject = this.readyReject;
      this.readyReject = null;
      this.readyResolve = null;
      reject(err);
    }
  }

  private onStdout(chunk: string): void {
    const lines = (this.stdoutBuf + chunk).split("\n");
    this.stdoutBuf = lines.pop() ?? "";
    for (const raw of lines) {
      const line = raw.replace(/\r$/, "");
      if (line.trim()) this.onLine(line);
    }
  }

  private onLine(line: string): void {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return;
    }
    if (isFrame(parsed)) this.onFrame(parsed);
  }

  private onFrame(frame: Record<string, unknown>): void {
    if (frame.type === "ready") {
      const ready = frame as unknown as ReadyFrame;
      if (typeof ready.maxReassembledFrameBytes === "number") this.maxReassembledBytes = ready.maxReassembledFrameBytes;
      if (ready.supportedProtocolVersions?.includes(2)) {
        void this.send({ type: "negotiate_protocol", protocolVersion: 2 }, 10_000).catch(() => {});
      }
      // Enable structured ask dialogs for extensions; older kernels reject it harmlessly.
      void this.send({ type: "set_ask_dialog", enabled: true }, 10_000).catch(() => {});
      this.readyResolve?.();
      this.readyResolve = null;
      this.readyReject = null;
      return;
    }

    if (frame.type === "rpc_chunk") {
      this.onChunk(frame);
      return;
    }

    if (frame.type === "response") {
      const responseId = typeof frame.id === "string" ? frame.id : "";
      const pending = responseId ? this.pending.get(responseId) : undefined;
      if (pending) {
        clearTimeout(pending.timer);
        this.pending.delete(responseId);
        if (frame.success) pending.resolve(frame.data);
        else {
          const err = new Error(errorMessage(frame.error ?? "command failed")) as Error & { code?: string };
          if (typeof frame.code === "string") err.code = frame.code;
          pending.reject(err);
        }
        return;
      }
      // Late response after admission (e.g. prompt failure) or unsolicited response: surface to UI.
      this.emit("frame", frame);
      return;
    }

    this.emit("frame", frame);
  }

  private onChunk(frame: Record<string, unknown>): void {
    const chunkId = typeof frame.chunkId === "string" ? frame.chunkId : "";
    const index = typeof frame.index === "number" ? frame.index : NaN;
    const count = typeof frame.count === "number" ? frame.count : 0;
    const byteLength = typeof frame.byteLength === "number" ? frame.byteLength : 0;
    const data = typeof frame.data === "string" ? frame.data : "";
    if (!chunkId || !Number.isInteger(index) || !Number.isInteger(count) || count <= 0) return;
    if (index < 0 || index >= count) return;
    let state = this.chunks.get(chunkId);
    if (!state) {
      if (index !== 0) return;
      state = { count, byteLength, nextIndex: 0, parts: [], receivedBytes: 0 };
      this.chunks.set(chunkId, state);
    }
    if (!state) return;
    if (state.count !== count || index !== state.nextIndex) {
      this.chunks.delete(chunkId);
      return;
    }
    const part = Buffer.from(data, "base64");
    state.receivedBytes += part.length;
    if (state.receivedBytes > this.maxReassembledBytes) {
      this.chunks.delete(chunkId);
      return;
    }
    state.parts.push(part);
    state.nextIndex++;
    if (state.nextIndex === state.count) {
      this.chunks.delete(chunkId);
      const full = Buffer.concat(state.parts);
      if (state.byteLength && full.length !== state.byteLength) return;
      try {
        const parsed: unknown = JSON.parse(full.toString("utf8"));
        if (isFrame(parsed)) this.onFrame(parsed);
      } catch {
        /* malformed chunked frame */
      }
    }
  }

  sendRaw(frame: Record<string, unknown>): void {
    if (!this.child || this.exited) throw new Error("omp kernel is not running");
    this.child.stdin.write(`${JSON.stringify(frame)}\n`);
  }

  send<T = unknown>(command: Record<string, unknown>, timeoutMs = 60_000): Promise<T> {
    const id = typeof command.id === "string" ? command.id : `k-${++this.seq}`;
    return new Promise<T>((resolve, reject) => {
      if (!this.child || this.exited) {
        reject(new Error("omp kernel is not running"));
        return;
      }
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`omp command timeout: ${String(command.type)}`));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
        command: String(command.type),
      });
      try {
        this.child.stdin.write(`${JSON.stringify({ ...command, id })}\n`);
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(new Error(errorMessage(err)));
      }
    });
  }

  respondUi(response: Record<string, unknown>): void {
    this.sendRaw({ ...response, type: "extension_ui_response" });
  }

  /** Close stdin and wait for the kernel's graceful dispose (which releases the session lease); force-kill on timeout. */
  async dispose(graceMs = 3000): Promise<void> {
    const child = this.child;
    if (!child) return;
    const gracefulWait = new Promise<void>((resolve) => {
      let resolved = false;
      const finishGraceful = () => {
        if (resolved) return;
        resolved = true;
        resolve();
      };
      if (this.exited) finishGraceful();
      else this.once("exit", finishGraceful);
      setTimeout(finishGraceful, graceMs);
    });
    try {
      child.stdin.end();
    } catch {
      /* ignore */
    }
    await gracefulWait;
    if (this.exited) return;
    const killWait = new Promise<void>((resolve) => {
      let killed = false;
      const finishKill = () => {
        if (killed) return;
        killed = true;
        resolve();
      };
      this.once("exit", finishKill);
      setTimeout(finishKill, 1500);
      this.kill();
    });
    await killWait;
  }

  kill(): void {
    const child = this.child;
    if (!child) return;
    try {
      child.stdin.end();
    } catch {
      /* ignore */
    }
    killProcessTree(child);
    this.child = null;
    this.exited = true;
    this.logStream?.end();
    this.logStream = null;
  }
}
