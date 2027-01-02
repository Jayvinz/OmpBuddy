import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as path from "node:path";
import * as pty from "node-pty";
import { findSessionFileById } from "../sessions";
import { buildKernelTrustArgs } from "../workspace-trust";
import { buildTuiEnv, type KernelPaths } from "./kernel";

export interface CliArgsOptions {
  sessionId: string;
  sessionFile?: string;
  prompt?: string;
  approvalMode?: string;
  thinkingLevel?: string;
  workspace?: string;
  untrustedProject?: boolean;
  configOverlayPath?: string;
}

/** Args for the interactive omp TUI (no `--mode`; TTY stdin/stdout selects interactive mode). */
export function buildCliArgs(cli: string, options: CliArgsOptions): string[] {
  const args = [cli];
  const sessionFile = options.sessionFile?.trim();
  if (sessionFile) args.push("--session", sessionFile);
  else args.push("--session-id", options.sessionId);
  if (options.approvalMode) args.push("--approval-mode", options.approvalMode);
  const thinking = options.thinkingLevel?.trim();
  if (thinking && thinking !== "auto") args.push("--thinking", thinking);
  args.push(...buildKernelTrustArgs(options.workspace ?? "", options.untrustedProject === true, options.configOverlayPath ?? ""));
  const prompt = options.prompt?.trim();
  if (prompt) args.push("--", prompt);
  return args;
}

export interface CliConfig {
  workspace: string;
  sessionId: string;
  sessionFile?: string;
  prompt?: string;
  ompRoot: string;
  agentDir: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  approvalMode?: string;
  thinkingLevel?: string;
  cols: number;
  rows: number;
  untrustedProject?: boolean;
  configOverlayPath?: string;
}

export interface CliExitEvent {
  id: string;
  workspace: string;
  sessionId: string;
  exitCode: number;
  signal?: number;
}

const OUTPUT_FLUSH_MS = 8;
const BUFFER_LIMIT = 2 * 1024 * 1024;

export interface CliDataChunk {
  data: string;
  seq: number;
}

export interface CliBufferSnapshot {
  data: string;
  seq: number;
}
const FILE_EVENT_DEBOUNCE_MS = 250;
const FILE_FALLBACK_POLL_MS = 2000;
const FILE_FALLBACK_MAX_MS = 30_000;
const FILE_POLL_LIMIT_MS = 60_000;

function clampSize(value: number, fallback: number, max: number): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(2, Math.min(max, n));
}

function waitDelay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Owns one interactive omp TUI inside a PTY for a single session. */
export class OmpCli extends EventEmitter {
  readonly id = randomUUID();
  readonly workspace: string;
  readonly sessionId: string;
  private sessionFile?: string;
  private proc: pty.IPty | null = null;
  private pending = "";
  private flushTimer: NodeJS.Timeout | null = null;
  private buffer = "";
  private seq = 0;
  private exited = false;
  private exitInfo: { exitCode: number; signal?: number } | null = null;
  private stopPromise: Promise<void> | null = null;
  private filePollTimer: NodeJS.Timeout | null = null;
  private fileWatcher: fs.FSWatcher | null = null;
  private filePollDeadline = 0;
  private filePollDelay = FILE_FALLBACK_POLL_MS;
  private fileDiscoveryPromise: Promise<void> | null = null;
  private sessionWatcher: fs.FSWatcher | null = null;
  private sessionPollTimer: NodeJS.Timeout | null = null;
  private sessionChangeTimer: NodeJS.Timeout | null = null;
  private sessionStat: { mtimeMs: number; size: number } | null = null;
  private killFallbackTimer: NodeJS.Timeout | null = null;

  constructor(private readonly config: CliConfig) {
    super();
    this.workspace = config.workspace;
    this.sessionId = config.sessionId;
    this.sessionFile = config.sessionFile;
  }

  start(): void {
    const { paths, workspace, ompRoot, agentDir, env, approvalMode, thinkingLevel, sessionId, prompt } = this.config;
    const untrustedProject = this.config.untrustedProject === true;
    const args = buildCliArgs(paths.cli, {
      sessionId,
      sessionFile: this.sessionFile,
      prompt,
      approvalMode,
      thinkingLevel,
      workspace,
      untrustedProject,
      configOverlayPath: this.config.configOverlayPath,
    });
    const childEnv = buildTuiEnv({ ompRoot, agentDir, env });
    // Must stay after buildTuiEnv so a user-level settings.env entry cannot override trust.
    if (untrustedProject) childEnv.OMP_UNTRUSTED_PROJECT = "1";
    const size = {
      cols: clampSize(this.config.cols, 120, 500),
      rows: clampSize(this.config.rows, 36, 300),
    };
    const options: pty.IWindowsPtyForkOptions = {
      name: "xterm-256color",
      cols: size.cols,
      rows: size.rows,
      cwd: untrustedProject ? agentDir : workspace,
      env: childEnv as Record<string, string>,
      useConpty: true,
    };
    let proc: pty.IPty;
    try {
      proc = pty.spawn(paths.bun, args, options);
    } catch {
      proc = pty.spawn(paths.bun, args, { ...options, useConpty: false });
    }
    this.proc = proc;
    this.exited = false;
    proc.onData((data) => this.onData(data));
    proc.onExit(({ exitCode, signal }) => {
      this.finishExit(exitCode, typeof signal === "number" ? signal : undefined);
    });
    if (!this.sessionFile) this.startFilePolling();
    else this.startSessionWatch();
  }

  private onData(data: string): void {
    if (this.exited) return;
    this.pending += data;
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      this.flushPending();
    }, OUTPUT_FLUSH_MS);
  }

  private flushPending(): void {
    const chunk = this.pending;
    this.pending = "";
    if (!chunk) return;
    this.buffer = `${this.buffer}${chunk}`.slice(-BUFFER_LIMIT);
    this.seq += 1;
    this.emit("data", { data: chunk, seq: this.seq } satisfies CliDataChunk);
  }

  private stopFileWatching(): void {
    if (this.filePollTimer) {
      clearTimeout(this.filePollTimer);
      this.filePollTimer = null;
    }
    if (this.fileWatcher) {
      try {
        this.fileWatcher.close();
      } catch {
        /* watcher is already closed */
      }
      this.fileWatcher = null;
    }
    if (this.sessionChangeTimer) {
      clearTimeout(this.sessionChangeTimer);
      this.sessionChangeTimer = null;
    }
    if (this.sessionPollTimer) {
      clearInterval(this.sessionPollTimer);
      this.sessionPollTimer = null;
    }
    if (this.sessionWatcher) {
      try {
        this.sessionWatcher.close();
      } catch {
        /* watcher is already closed */
      }
      this.sessionWatcher = null;
    }
  }

  private scheduleSessionFileChanged(): void {
    if (this.exited || !this.sessionFile || this.sessionChangeTimer) return;
    this.sessionChangeTimer = setTimeout(() => {
      this.sessionChangeTimer = null;
      if (!this.exited && this.sessionFile) this.emit("file", this.sessionFile);
    }, FILE_EVENT_DEBOUNCE_MS);
  }

  private startSessionPoll(): void {
    if (this.sessionPollTimer || this.exited || !this.sessionFile) return;
    const poll = () => {
      const file = this.sessionFile;
      if (this.exited || !file) return;
      try {
        const stat = fs.statSync(file);
        const previous = this.sessionStat;
        this.sessionStat = { mtimeMs: stat.mtimeMs, size: stat.size };
        if (previous && (previous.mtimeMs !== stat.mtimeMs || previous.size !== stat.size)) {
          this.scheduleSessionFileChanged();
        }
      } catch {
        /* file may be mid-rewrite */
      }
    };
    poll();
    this.sessionPollTimer = setInterval(poll, 1000);
    this.sessionPollTimer.unref?.();
  }

  /** Notify the renderer when the live session file changes (messages, title slot). */
  private startSessionWatch(): void {
    if (this.exited || !this.sessionFile || this.sessionWatcher || this.sessionPollTimer) return;
    const dir = path.dirname(this.sessionFile);
    const name = path.basename(this.sessionFile).toLowerCase();
    try {
      const watcher = fs.watch(dir, (_event, filename) => {
        if (this.exited) return;
        if (typeof filename === "string" && filename.toLowerCase() !== name) return;
        this.scheduleSessionFileChanged();
      });
      watcher.on("error", () => {
        if (this.sessionWatcher !== watcher) return;
        try {
          watcher.close();
        } catch {
          /* ignore */
        }
        this.sessionWatcher = null;
        this.startSessionPoll();
      });
      this.sessionWatcher = watcher;
    } catch {
      this.startSessionPoll();
    }
  }

  private scheduleDiscovery(delayMs: number): void {
    if (this.filePollTimer || this.exited || this.sessionFile) return;
    this.filePollTimer = setTimeout(() => {
      this.filePollTimer = null;
      if (this.exited || this.sessionFile) return;
      void this.discoverFile().finally(() => {
        if (this.exited || this.sessionFile || this.filePollDeadline === 0) return;
        if (Date.now() >= this.filePollDeadline) return;
        const delay = Math.min(this.filePollDelay, FILE_FALLBACK_MAX_MS);
        this.filePollDelay = Math.min(delay * 2, FILE_FALLBACK_MAX_MS);
        this.scheduleDiscovery(delay);
      });
    }, delayMs);
  }

  private startFilePollingFallback(): void {
    this.stopFileWatching();
    this.filePollDeadline = Date.now() + FILE_POLL_LIMIT_MS;
    this.filePollDelay = FILE_FALLBACK_POLL_MS;
    this.scheduleDiscovery(FILE_FALLBACK_POLL_MS);
  }

  private startFilePolling(): void {
    if (this.fileWatcher || this.filePollTimer || this.sessionFile) return;
    const root = path.join(this.config.agentDir, "sessions");
    const suffix = `_${this.sessionId.toLowerCase()}.jsonl`;
    try {
      fs.mkdirSync(root, { recursive: true });
      const watcher = fs.watch(root, { recursive: true }, (_event, filename) => {
        if (this.exited || this.sessionFile) return;
        const name = typeof filename === "string" ? filename.toLowerCase() : "";
        if (name && !name.endsWith(suffix)) return;
        this.scheduleDiscovery(FILE_EVENT_DEBOUNCE_MS);
      });
      watcher.on("error", () => {
        if (this.fileWatcher !== watcher) return;
        this.startFilePollingFallback();
      });
      this.fileWatcher = watcher;
      this.scheduleDiscovery(FILE_EVENT_DEBOUNCE_MS);
    } catch {
      this.startFilePollingFallback();
    }
  }

  private async discoverFile(): Promise<void> {
    if (this.sessionFile) return;
    if (this.fileDiscoveryPromise) {
      await this.fileDiscoveryPromise;
      return;
    }
    const task = (async () => {
      try {
        const file = await findSessionFileById(this.config.agentDir, this.sessionId);
        if (!file || this.sessionFile) return;
        this.sessionFile = path.resolve(file);
        this.stopFileWatching();
        this.emit("session", this.sessionFile);
        this.startSessionWatch();
      } catch {
        /* session file discovery is best-effort */
      }
    })();
    this.fileDiscoveryPromise = task;
    try {
      await task;
    } finally {
      if (this.fileDiscoveryPromise === task) this.fileDiscoveryPromise = null;
    }
  }

  private async finishExit(exitCode: number, signal?: number): Promise<void> {
    if (this.exited) return;
    this.exited = true;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    if (this.killFallbackTimer) {
      clearTimeout(this.killFallbackTimer);
      this.killFallbackTimer = null;
    }
    this.stopFileWatching();
    this.flushPending();
    if (!this.sessionFile) await this.discoverFile();
    this.exitInfo = signal !== undefined ? { exitCode, signal } : { exitCode };
    this.emit("exit", {
      id: this.id,
      workspace: this.workspace,
      sessionId: this.sessionId,
      exitCode,
      ...(signal !== undefined ? { signal } : {}),
    } satisfies CliExitEvent);
  }

  get isExited(): boolean {
    return this.exited;
  }

  getSessionFile(): string | undefined {
    return this.sessionFile;
  }

  write(data: string): void {
    if (this.exited || !this.proc) return;
    this.proc.write(String(data ?? ""));
  }

  resize(cols: number, rows: number): void {
    if (this.exited || !this.proc) return;
    try {
      this.proc.resize(clampSize(cols, 120, 500), clampSize(rows, 36, 300));
    } catch {
      /* process may have exited */
    }
  }

  getBuffer(): CliBufferSnapshot {
    return { data: this.buffer, seq: this.seq };
  }

  clearBuffer(): void {
    this.buffer = "";
  }

  /** Ask the TUI to quit (double Ctrl+C), wait for its clean dispose, then force-kill on timeout. */
  stop(): Promise<void> {
    if (this.exitInfo || !this.proc) return Promise.resolve();
    if (this.stopPromise) return this.stopPromise;
    const proc = this.proc;
    this.stopPromise = (async () => {
      let exitedResolve: () => void = () => undefined;
      const exitWait = new Promise<void>((resolve) => {
        exitedResolve = resolve;
      });
      const onExit = () => {
        this.off("exit", onExit);
        exitedResolve();
      };
      this.on("exit", onExit);
      try {
        if (!this.exited) {
          try {
            proc.write("\x03");
          } catch {
            /* ignore */
          }
          await waitDelay(160);
          if (!this.exited) {
            try {
              proc.write("\x03");
            } catch {
              /* ignore */
            }
          }
        }
        let graceTimer: NodeJS.Timeout | null = null;
        const graceTimeout = new Promise<boolean>((resolve) => {
          graceTimer = setTimeout(() => resolve(false), 2500);
        });
        const graceful = await Promise.race([exitWait.then(() => true), graceTimeout]);
        if (graceTimer) {
          clearTimeout(graceTimer);
          graceTimer = null;
        }
        if (!graceful) {
          if (!this.exited) this.kill();
          await exitWait;
        }
      } finally {
        this.off("exit", onExit);
      }
    })();
    return this.stopPromise;
  }

  kill(): void {
    if (this.exited) return;
    const proc = this.proc;
    if (!proc) {
      this.finishExit(-1);
      return;
    }
    let killed = false;
    const pid = proc.pid;
    if (process.platform === "win32" && pid) {
      try {
        const result = spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
          windowsHide: true,
          timeout: 5000,
        });
        killed = result.status === 0;
      } catch {
        killed = false;
      }
    } else if (pid) {
      try {
        // node-pty's forkpty child is a session leader; signal its group so omp descendants exit too.
        process.kill(-pid, "SIGHUP");
        killed = true;
      } catch {
        killed = false;
      }
    }
    if (!killed) {
      try {
        proc.kill();
      } catch {
        /* ignore */
      }
    }
    this.killFallbackTimer = setTimeout(() => {
      this.killFallbackTimer = null;
      void this.finishExit(-1);
    }, 1500);
  }
}
