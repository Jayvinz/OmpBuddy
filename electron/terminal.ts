import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as pty from "node-pty";
import { t } from "./i18n";
import { ensureUnixPath } from "./platform-env";

export interface TerminalCreateResult {
  id: string;
  shell: string;
  cwd: string;
  title: string;
}

export interface TerminalExitPayload {
  id: string;
  exitCode: number;
  signal?: number;
}

interface PtySession {
  id: string;
  pty: pty.IPty;
  shell: string;
  cwd: string;
  title: string;
  buffer: string;
  output: string;
  flushTimer: NodeJS.Timeout | null;
  disposed: boolean;
}

const MAX_TERMINALS = 8;
const OUTPUT_FLUSH_MS = 8;

interface ShellChoice {
  file: string;
  args: string[];
}

let cachedShell: ShellChoice | undefined;

function resolveTerminalShell(): ShellChoice {
  if (cachedShell) return cachedShell;
  if (process.platform !== "win32") {
    const candidates = [
      process.env.SHELL,
      process.platform === "darwin" ? "/bin/zsh" : undefined,
      "/bin/bash",
      "/bin/sh",
    ];
    const shell = candidates.find((candidate) => !!candidate && fs.existsSync(candidate));
    cachedShell = { file: shell || "/bin/sh", args: [] };
    return cachedShell;
  }
  for (const candidate of [
    { file: "pwsh.exe", args: ["-NoLogo"] },
    { file: "powershell.exe", args: ["-NoLogo"] },
  ]) {
    try {
      const found = execFileSync("where", [candidate.file], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 3000,
      })
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line && fs.existsSync(line));
      if (found) {
        cachedShell = { file: found, args: candidate.args };
        return cachedShell;
      }
    } catch {
      /* try next shell */
    }
  }
  cachedShell = { file: process.env.ComSpec || "cmd.exe", args: [] };
  return cachedShell;
}

function buildTerminalEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key === "ELECTRON_RUN_AS_NODE") continue;
    env[key] = value;
  }
  env.TERM = "xterm-256color";
  env.COLORTERM = "truecolor";
  ensureUnixPath(env);
  return env;
}

export class PtyManager {
  private readonly sessions = new Map<string, PtySession>();

  constructor(
    private readonly onData: (id: string, data: string) => void,
    private readonly onExit: (payload: TerminalExitPayload) => void,
  ) {}

  create(workspace: string, cols: number, rows: number): TerminalCreateResult {
    const cwd = path.resolve(workspace);
    if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) throw new Error(t("工作区目录不存在"));
    if (this.sessions.size >= MAX_TERMINALS) throw new Error(t("最多同时打开 {MAX_TERMINALS} 个终端", { MAX_TERMINALS: MAX_TERMINALS }));
    const shell = resolveTerminalShell();
    const id = randomUUID();
    const size = { cols: Math.max(2, Math.min(500, Math.floor(cols) || 80)), rows: Math.max(1, Math.min(300, Math.floor(rows) || 24)) };
    const options: pty.IWindowsPtyForkOptions = {
      name: "xterm-256color",
      cols: size.cols,
      rows: size.rows,
      cwd,
      env: buildTerminalEnv(),
      useConpty: true,
    };
    let proc: pty.IPty;
    try {
      proc = pty.spawn(shell.file, shell.args, options);
    } catch {
      proc = pty.spawn(shell.file, shell.args, { ...options, useConpty: false });
    }
    const title = path.basename(shell.file).replace(/\.exe$/i, "") || t("终端");
    const session: PtySession = {
      id,
      pty: proc,
      shell: shell.file,
      cwd,
      title,
      buffer: "",
      output: "",
      flushTimer: null,
      disposed: false,
    };
    this.sessions.set(id, session);
    proc.onData((data) => {
      if (session.disposed) return;
      session.buffer += data;
      if (session.flushTimer) return;
      session.flushTimer = setTimeout(() => {
        session.flushTimer = null;
        const chunk = session.buffer;
        session.buffer = "";
        if (!chunk) return;
        session.output = `${session.output}${chunk}`.slice(-262144);
        this.onData(id, chunk);
      }, OUTPUT_FLUSH_MS);
    });
    proc.onExit(({ exitCode, signal }) => {
      if (session.flushTimer) {
        clearTimeout(session.flushTimer);
        session.flushTimer = null;
      }
      if (session.buffer) {
        const chunk = session.buffer;
        session.buffer = "";
        session.output = `${session.output}${chunk}`.slice(-262144);
        this.onData(id, chunk);
      }
      if (session.disposed) return;
      session.disposed = true;
      this.sessions.delete(id);
      this.onExit({ id, exitCode, ...(signal !== undefined ? { signal } : {}) });
    });
    return { id, shell: shell.file, cwd, title };
  }

  write(id: string, data: string): void {
    const session = this.sessions.get(id);
    if (!session || session.disposed) return;
    session.pty.write(String(data ?? ""));
  }

  resize(id: string, cols: number, rows: number): void {
    const session = this.sessions.get(id);
    if (!session || session.disposed) return;
    const nextCols = Math.max(2, Math.min(500, Math.floor(cols) || 80));
    const nextRows = Math.max(1, Math.min(300, Math.floor(rows) || 24));
    try {
      session.pty.resize(nextCols, nextRows);
    } catch {
      /* process may have exited */
    }
  }

  kill(id: string): void {
    const session = this.sessions.get(id);
    if (!session) return;
    session.disposed = true;
    if (session.flushTimer) {
      clearTimeout(session.flushTimer);
      session.flushTimer = null;
    }
    this.sessions.delete(id);
    try {
      // node-pty's forkpty child is a session leader; signal its group so descendants exit too.
      if (process.platform !== "win32" && session.pty.pid) process.kill(-session.pty.pid, "SIGHUP");
      else session.pty.kill();
    } catch {
      try {
        session.pty.kill();
      } catch {
        /* already exited */
      }
    }
  }

  has(id: string): boolean {
    return this.sessions.has(id);
  }

  getBuffer(id: string): string {
    return this.sessions.get(id)?.output ?? "";
  }

  disposeAll(): void {
    for (const id of [...this.sessions.keys()]) this.kill(id);
  }
}
