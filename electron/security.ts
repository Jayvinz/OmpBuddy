import { spawn, type ChildProcess } from "node:child_process";
import * as path from "node:path";
import { buildKernelEnv } from "./omp/kernel";
import type { OmpSettingsOptions } from "./omp/settings";
import { detachedProcessOption, killProcessTree } from "./process-tree";
import { t } from "./i18n";

const HELPER_FILE = path.join(__dirname, "omp", "approval-helper.js");
const HELPER_MARKER = "__OB_APPROVAL__";
const HELPER_TIMEOUT_MS = 60_000;

export interface GrantRow {
  key: string;
  tool: string;
  approvedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function parseHelperOutput(stdout: string): Record<string, unknown> {
  const line = stdout
    .split(/\r?\n/)
    .reverse()
    .find((candidate) => candidate.startsWith(HELPER_MARKER));
  if (!line) throw new Error(t("授权 helper 未返回结果"));
  let parsed: unknown;
  try {
    parsed = JSON.parse(line.slice(HELPER_MARKER.length));
  } catch {
    throw new Error(t("授权 helper 返回了非法 JSON"));
  }
  if (!isRecord(parsed)) throw new Error(t("授权 helper 返回了无效数据"));
  if (parsed.ok !== true) {
    throw new Error(typeof parsed.error === "string" && parsed.error.trim() ? parsed.error : t("授权 helper 返回了无效数据"));
  }
  return parsed;
}

function runHelper(options: OmpSettingsOptions, request: Record<string, unknown>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let child: ChildProcess;
    try {
      const env = buildKernelEnv({ ompRoot: options.ompRoot, agentDir: options.agentDir, env: options.env });
      if (options.untrusted) env.OMP_UNTRUSTED_PROJECT = "1";
      child = spawn(options.paths.bun, [HELPER_FILE], {
        cwd: options.untrusted ? options.agentDir : options.cwd,
        env,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        ...detachedProcessOption,
      });
    } catch (err) {
      reject(new Error(t("无法启动授权 helper：{value}", { value: errorMessage(err) })));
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
      finish(() => reject(new Error(t("授权 helper 超时"))));
    }, HELPER_TIMEOUT_MS);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < 4 * 1024 * 1024) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-16 * 1024);
    });
    child.on("error", (err) => finish(() => reject(new Error(t("无法启动授权 helper：{value}", { value: err.message })))));
    child.on("close", () => {
      finish(() => {
        try {
          resolve(parseHelperOutput(stdout));
        } catch (err) {
          const detail = errorMessage(err);
          reject(new Error(stderr.trim() ? `${detail}: ${stderr.trim()}` : detail));
        }
      });
    });
    child.stdin?.on("error", () => {
      /* EPIPE after an early helper exit is handled by close/error listeners */
    });
    try {
      child.stdin?.end(JSON.stringify(request));
    } catch (err) {
      finish(() => reject(new Error(t("无法启动授权 helper：{value}", { value: errorMessage(err) }))));
    }
  });
}

let queue: Promise<unknown> = Promise.resolve();

/** List and clear share one SQLite file; run one helper at a time. */
function serialize<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

export function listApprovalGrants(options: OmpSettingsOptions): Promise<{ grants: GrantRow[] }> {
  return serialize(async () => {
    const parsed = await runHelper(options, { action: "list", agentDir: options.agentDir });
    if (!Array.isArray(parsed.grants)) throw new Error(t("授权 helper 返回了无效数据"));
    const grants: GrantRow[] = [];
    for (const row of parsed.grants) {
      if (!isRecord(row)) continue;
      const key = typeof row.key === "string" ? row.key : "";
      if (!key) continue;
      grants.push({
        key,
        tool: typeof row.tool === "string" ? row.tool : "",
        approvedAt: typeof row.approvedAt === "string" ? row.approvedAt : "",
      });
    }
    return { grants };
  });
}

export function clearApprovalGrants(options: OmpSettingsOptions): Promise<{ cleared: number }> {
  return serialize(async () => {
    const parsed = await runHelper(options, { action: "clear", agentDir: options.agentDir });
    const cleared = Number(parsed.cleared);
    if (!Number.isFinite(cleared) || cleared < 0) throw new Error(t("授权 helper 返回了无效数据"));
    return { cleared };
  });
}
