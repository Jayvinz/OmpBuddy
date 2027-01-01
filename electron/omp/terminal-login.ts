import * as pty from "node-pty";
import { buildTuiEnv, type KernelPaths } from "./kernel";

export interface TerminalLoginOptions {
  workspace: string;
  providerId: string;
  ompRoot: string;
  agentDir: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  onData: (chunk: string) => void;
  onExit: (exitCode: number) => void;
}

export interface TerminalLoginSession {
  write: (data: string) => void;
  resize: (cols: number, rows: number) => void;
  stop: () => void;
}

/** Short-lived isolated PTY for the CLI login command; never reuses OmpCli's session terminal. */
export function startTerminalLogin(options: TerminalLoginOptions): TerminalLoginSession {
  const id = String(options.providerId ?? "").trim();
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(id)) throw new Error("invalid login provider");
  const childEnv = buildTuiEnv({ ompRoot: options.ompRoot, agentDir: options.agentDir, env: options.env });
  const base = {
    name: "xterm-256color",
    cols: 100,
    rows: 30,
    cwd: options.workspace,
    env: childEnv as Record<string, string>,
  };
  let proc: pty.IPty;
  try {
    proc = pty.spawn(options.paths.bun, [options.paths.cli, "login", id], { ...base, useConpty: true });
  } catch {
    proc = pty.spawn(options.paths.bun, [options.paths.cli, "login", id], { ...base, useConpty: false });
  }
  let stopped = false;
  proc.onData((data) => {
    if (!stopped) options.onData(data);
  });
  proc.onExit(({ exitCode }) => {
    if (!stopped) {
      stopped = true;
      options.onExit(exitCode);
    }
  });
  return {
    write: (data) => { if (!stopped) proc.write(data); },
    resize: (cols, rows) => { if (!stopped) proc.resize(Math.max(20, cols), Math.max(5, rows)); },
    stop: () => {
      if (stopped) return;
      stopped = true;
      try {
        proc.kill();
      } catch {
        /* already exited */
      }
    },
  };
}
