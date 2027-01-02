import { spawn } from "node:child_process";
import * as path from "node:path";
import { buildKernelEnv, type KernelPaths } from "./kernel";
import { detachedProcessOption, killProcessTree } from "../process-tree";

export interface OmpSettingOption {
  value: string;
  label: string;
  description?: string;
  /** Runtime value (theme name, audio device); excluded from the translated source manifest. */
  dynamic?: boolean;
}

export interface OmpSettingEntry {
  id: string;
  tab: string;
  group?: string;
  label: string;
  description: string;
  warning?: string;
  valueType: string;
  control: "boolean" | "select" | "text" | "number" | "json" | "multiselect";
  options?: OmpSettingOption[];
  ordered?: boolean;
  secret: boolean;
  defaultValue: unknown;
  value: unknown;
  effective: unknown;
  isSet: boolean;
  hasGlobal: boolean;
  globalValue: unknown;
  provenance: string;
  envName?: string;
  /** Not shown in the settings panel: internal key without ui.tab, or its ui.condition is false. */
  hidden?: boolean;
}

export interface OmpSettingsSnapshot {
  configPath: string;
  tabs: string[];
  entries: OmpSettingEntry[];
}

export interface OmpSettingChange {
  key: string;
  reset?: boolean;
  text?: string;
  value?: unknown;
}

export interface OmpSettingsOptions {
  cwd: string;
  ompRoot: string;
  agentDir: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  untrusted?: boolean;
}

const MARKER = "__OB_OMP_SETTINGS__";
const HELPER = path.join(__dirname, "settings-helper.js");

let queue: Promise<unknown> = Promise.resolve();

/** Helper writes share config.yml with the kernel watcher and each other; run one at a time. */
function serialize<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function runHelper(
  opts: OmpSettingsOptions,
  request: Record<string, unknown>,
  requireSnapshot: boolean,
): Promise<OmpSettingsSnapshot | null> {
  return new Promise((resolve, reject) => {
    const env = buildKernelEnv(opts);
    // Must stay after buildKernelEnv so a user-level settings.env entry cannot override trust.
    if (opts.untrusted) env.OMP_UNTRUSTED_PROJECT = "1";
    const payload = opts.untrusted ? { ...request, untrusted: true } : request;
    const child = spawn(opts.paths.bun, [HELPER, opts.paths.cli], {
      cwd: opts.untrusted ? opts.agentDir : opts.cwd,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      ...detachedProcessOption,
    });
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
      finish(() => reject(new Error("omp settings helper timed out after 60s")));
    }, 60_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on("error", (err) => finish(() => reject(new Error(`failed to run omp settings helper: ${err.message}`))));
    child.on("close", (code) => {
      finish(() => {
        const line = stdout
          .split(/\r?\n/)
          .reverse()
          .find((candidate) => candidate.startsWith(MARKER));
        if (!line) {
          reject(new Error(stderr.trim() || `omp settings helper exited (${code ?? "null"})`));
          return;
        }
        try {
          const payload = JSON.parse(line.slice(MARKER.length)) as {
            ok?: boolean;
            error?: string;
            key?: string;
            snapshot?: OmpSettingsSnapshot;
          };
          if (!payload.ok) {
            reject(new Error(payload.key ? `${payload.key}: ${payload.error ?? "invalid value"}` : (payload.error ?? "omp settings helper failed")));
            return;
          }
          if (requireSnapshot && !payload.snapshot) {
            reject(new Error("omp settings helper returned no snapshot"));
            return;
          }
          resolve(payload.snapshot ?? null);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
    child.stdin.on("error", () => {
      /* EPIPE after an early helper exit is handled by close/error listeners */
    });
    try {
      child.stdin.end(JSON.stringify(payload));
    } catch (err) {
      finish(() =>
        reject(new Error(`failed to send request to omp settings helper: ${err instanceof Error ? err.message : String(err)}`)),
      );
    }
  });
}

function requiredSnapshot(run: Promise<OmpSettingsSnapshot | null>): Promise<OmpSettingsSnapshot> {
  return run.then((snapshot) => {
    if (!snapshot) throw new Error("omp settings helper returned no snapshot");
    return snapshot;
  });
}

export function listOmpSettings(opts: OmpSettingsOptions): Promise<OmpSettingsSnapshot> {
  return requiredSnapshot(
    serialize(() => runHelper(opts, { action: "list", cwd: opts.cwd, agentDir: opts.agentDir }, true)),
  );
}

export function applyOmpSettings(opts: OmpSettingsOptions, changes: OmpSettingChange[]): Promise<OmpSettingsSnapshot> {
  return requiredSnapshot(
    serialize(() => runHelper(opts, { action: "apply", cwd: opts.cwd, agentDir: opts.agentDir, changes }, true)),
  );
}

export function validateOmpSettings(opts: OmpSettingsOptions, changes: OmpSettingChange[]): Promise<void> {
  return serialize(() =>
    runHelper(opts, { action: "validate", cwd: opts.cwd, agentDir: opts.agentDir, changes }, false),
  ).then(() => undefined);
}

export function setOmpModelRole(
  opts: OmpSettingsOptions,
  role: string,
  value: string | null,
): Promise<OmpSettingsSnapshot> {
  return requiredSnapshot(
    serialize(() => runHelper(opts, { action: "model-role", cwd: opts.cwd, agentDir: opts.agentDir, role, value }, true)),
  );
}
