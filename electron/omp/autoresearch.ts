import { spawn, type ChildProcess } from "node:child_process";
import * as path from "node:path";
import { buildKernelEnv } from "./kernel";
import type { PluginsOptions } from "./plugins";
import { t } from "../i18n";
import { detachedProcessOption, killProcessTree } from "../process-tree";

const HELPER_FILE = path.join(__dirname, "autoresearch-helper.js");
const HELPER_MARKER = "__OB_OMP_AUTORESEARCH__";
const HELPER_TIMEOUT_MS = 30_000;

export type AutoresearchDirection = "lower" | "higher";
export type AutoresearchControlMode = "on" | "off" | "clear";

export interface AutoresearchSession {
  id: number;
  name: string;
  goal: string | null;
  primaryMetric: string;
  metricUnit: string;
  direction: AutoresearchDirection;
  preferredCommand: string | null;
  branch: string | null;
  baselineCommit: string | null;
  currentSegment: number;
  maxIterations: number | null;
  scopePaths: string[];
  offLimits: string[];
  constraints: string[];
  secondaryMetrics: string[];
  notes: string;
  createdAt: number;
  closedAt: number | null;
}

export interface AutoresearchRun {
  id: number;
  sessionId: number;
  segment: number;
  command: string;
  startedAt: number;
  completedAt: number | null;
  durationMs: number | null;
  exitCode: number | null;
  timedOut: boolean;
  parsedPrimary: number | null;
  parsedMetrics: Record<string, number> | null;
  logPath: string;
  status: string | null;
  description: string | null;
  metric: number | null;
  metrics: Record<string, number> | null;
  commitHash: string | null;
  confidence: number | null;
  flagged: boolean;
  flaggedReason: string | null;
  loggedAt: number | null;
  abandonedAt: number | null;
}

export interface AutoresearchSnapshot {
  dbPath: string | null;
  controlMode: AutoresearchControlMode | null;
  session: AutoresearchSession | null;
  runs: AutoresearchRun[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Parse the helper's marker-prefixed JSON line; throws on missing/malformed payloads. */
export function parseAutoresearchHelperOutput(stdout: string): AutoresearchSnapshot {
  const line = stdout
    .split(/\r?\n/)
    .reverse()
    .find((candidate) => candidate.startsWith(HELPER_MARKER));
  if (!line) throw new Error(t("autoresearch helper 未返回结果"));
  let parsed: unknown;
  try {
    parsed = JSON.parse(line.slice(HELPER_MARKER.length));
  } catch {
    throw new Error(t("autoresearch helper 返回了非法 JSON"));
  }
  if (!isRecord(parsed)) throw new Error(t("autoresearch helper 返回了无效数据"));
  if (typeof parsed.error === "string" && parsed.error.trim()) throw new Error(parsed.error);
  const controlMode =
    parsed.controlMode === "on" || parsed.controlMode === "off" || parsed.controlMode === "clear"
      ? parsed.controlMode
      : null;
  const session = isRecord(parsed.session) ? (parsed.session as unknown as AutoresearchSession) : null;
  const runs = Array.isArray(parsed.runs)
    ? parsed.runs.filter(isRecord).map((run) => run as unknown as AutoresearchRun)
    : [];
  return {
    dbPath: typeof parsed.dbPath === "string" ? parsed.dbPath : null,
    controlMode,
    session,
    runs,
  };
}

/** Read the current project's Autoresearch SQLite store through the embedded Bun helper. */
export function getAutoresearchSnapshot(options: PluginsOptions, sessionFile?: string): Promise<AutoresearchSnapshot> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      const env = buildKernelEnv({ ompRoot: options.ompRoot, agentDir: options.agentDir, env: options.env });
      if (options.untrusted) env.OMP_UNTRUSTED_PROJECT = "1";
      const cwd = options.untrusted ? options.agentDir : options.cwd;
      child = spawn(options.paths.bun, [HELPER_FILE, options.paths.cli], {
        cwd,
        env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        ...detachedProcessOption,
      });
    } catch (err) {
      reject(new Error(t("无法启动 autoresearch helper：{value}", { value: errorMessage(err) })));
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(() => reject(new Error(t("autoresearch helper 超时"))));
    }, HELPER_TIMEOUT_MS);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < 4 * 1024 * 1024) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-16 * 1024);
    });
    child.on("error", (err) => finish(() => reject(new Error(t("无法启动 autoresearch helper：{message}", { message: err.message })))));
    child.on("close", (code) => {
      finish(() => {
        try {
          resolve(parseAutoresearchHelperOutput(stdout));
        } catch (err) {
          reject(new Error(stderr.trim() || t("{value}（退出码 {value2}）", { value: errorMessage(err), value2: code ?? "null" })));
        }
      });
    });
    child.stdin?.on("error", () => {
      /* EPIPE after an early helper exit is handled by close/error listeners */
    });
    child.stdin?.end(
      JSON.stringify({ cwd: options.untrusted ? options.agentDir : options.cwd, sessionFile: sessionFile ?? undefined }),
    );
  });
}
