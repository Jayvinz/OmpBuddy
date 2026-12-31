import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { buildKernelEnv, type KernelPaths } from "./kernel";
import { t } from "../i18n";

export type PluginScope = "user" | "project";
export type PluginSource = "npm" | "marketplace";

export interface PluginInfo {
  id: string;
  name: string;
  version: string;
  source: PluginSource;
  enabled: boolean;
  scope?: PluginScope;
  description?: string;
  shadowedBy?: "project";
}

export interface MarketplaceInfo {
  name: string;
  source: string;
}

export interface AvailablePluginInfo {
  id: string;
  name: string;
  version?: string;
  description?: string;
  marketplace?: string;
}

export interface PluginCenterSnapshot {
  installed: PluginInfo[];
  marketplaces: MarketplaceInfo[];
  available: AvailablePluginInfo[];
  discoverError?: string;
}

export type PluginCenterAction =
  | { kind: "addMarketplace"; source: string }
  | { kind: "removeMarketplace"; name: string }
  | { kind: "updateMarketplaces"; name?: string }
  | { kind: "install"; pluginId: string; scope?: PluginScope; force?: boolean }
  | { kind: "uninstall"; pluginId: string; scope?: PluginScope }
  | { kind: "enable"; pluginId: string; scope?: PluginScope }
  | { kind: "disable"; pluginId: string; scope?: PluginScope }
  | { kind: "upgrade"; pluginId?: string; scope?: PluginScope };

export interface PluginActionResult {
  message: string;
  snapshot: PluginCenterSnapshot;
}

export interface PluginsOptions {
  cwd: string;
  ompRoot: string;
  agentDir: string;
  env?: Record<string, string>;
  paths: KernelPaths;
}

const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;
const DEFAULT_TIMEOUT_MS = 60_000;
const MUTATION_TIMEOUT_MS = 120_000;

function stripAnsi(text: string): string {
  return text.replace(ANSI_PATTERN, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function nonEmptyString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseScope(value: unknown): PluginScope | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === "user" || value === "project") return value;
  throw new Error(t("scope 必须是 user 或 project"));
}

function argumentValue(value: unknown, label: string, allowSpaces: boolean): string {
  if (typeof value !== "string") throw new Error(t("缺少{label}", { label: label }));
  const trimmed = value.trim();
  if (!trimmed) throw new Error(t("缺少{label}", { label: label }));
  if (trimmed.startsWith("-")) throw new Error(t("{label}不能以 - 开头", { label: label }));
  if (!allowSpaces && /\s/.test(trimmed)) throw new Error(t("{label}不能包含空白字符", { label: label }));
  return trimmed;
}

function optionalArgumentValue(value: unknown, label: string, allowSpaces: boolean): string | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  return argumentValue(value, label, allowSpaces);
}

/** Validate an untrusted renderer action before mapping it to `omp plugin` argv. */
export function parsePluginAction(raw: unknown): PluginCenterAction {
  if (!isRecord(raw)) throw new Error(t("无效的扩展操作参数"));
  const kind = raw.kind;
  switch (kind) {
    case "addMarketplace":
      return { kind, source: argumentValue(raw.source, t("市场来源"), true) };
    case "removeMarketplace":
      return { kind, name: argumentValue(raw.name, t("市场名称"), false) };
    case "updateMarketplaces": {
      const name = optionalArgumentValue(raw.name, t("市场名称"), false);
      return name ? { kind, name } : { kind };
    }
    case "install": {
      const pluginId = argumentValue(raw.pluginId, t("插件标识"), false);
      const scope = parseScope(raw.scope);
      return scope ? { kind, pluginId, scope, force: raw.force === true } : { kind, pluginId, force: raw.force === true };
    }
    case "uninstall":
    case "enable":
    case "disable": {
      const pluginId = argumentValue(raw.pluginId, t("插件标识"), false);
      const scope = parseScope(raw.scope);
      return scope ? { kind, pluginId, scope } : { kind, pluginId };
    }
    case "upgrade": {
      const pluginId = optionalArgumentValue(raw.pluginId, t("插件标识"), false);
      const scope = parseScope(raw.scope);
      return {
        kind,
        ...(pluginId ? { pluginId } : {}),
        ...(scope ? { scope } : {}),
      };
    }
    default:
      throw new Error(t("不支持的扩展操作"));
  }
}

/** Parse `omp plugin list --json` into the normalized installed list. */
export function parsePluginListJson(text: string): PluginInfo[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text.trim());
  } catch {
    throw new Error(t("omp plugin list --json 输出无法解析"));
  }
  if (!isRecord(parsed)) return [];
  const result: PluginInfo[] = [];
  if (Array.isArray(parsed.npm)) {
    for (const item of parsed.npm) {
      if (!isRecord(item)) continue;
      const name = nonEmptyString(item.name);
      if (!name) continue;
      const manifest = isRecord(item.manifest) ? item.manifest : {};
      const description = nonEmptyString(manifest.description);
      result.push({
        id: name,
        name,
        version: nonEmptyString(item.version),
        source: "npm",
        enabled: item.enabled !== false,
        ...(description ? { description } : {}),
      });
    }
  }
  if (Array.isArray(parsed.marketplace)) {
    for (const item of parsed.marketplace) {
      if (!isRecord(item)) continue;
      const id = nonEmptyString(item.id);
      if (!id) continue;
      const scope: PluginScope = item.scope === "project" ? "project" : "user";
      const entries = Array.isArray(item.entries) ? item.entries.filter(isRecord) : [];
      const first = entries[0];
      const version = first ? nonEmptyString(first.version) : "";
      const shadowedBy = item.shadowedBy === "project" ? ("project" as const) : undefined;
      result.push({
        id,
        name: id,
        version,
        source: "marketplace",
        scope,
        enabled: first ? first.enabled !== false : true,
        ...(shadowedBy ? { shadowedBy } : {}),
      });
    }
  }
  return result;
}

/** Parse `omp plugin marketplace list` text into configured marketplaces. */
export function parseMarketplaceListText(text: string): MarketplaceInfo[] {
  const result: MarketplaceInfo[] = [];
  for (const rawLine of stripAnsi(text).split(/\r?\n/)) {
    const match = /^ {2}(\S+)\s{2,}(.+)$/.exec(rawLine);
    if (!match) continue;
    const name = match[1]!.trim();
    const source = match[2]!.trim();
    if (!name || !source || name === "Add") continue;
    result.push({ name, source });
  }
  return result;
}

/** Parse `omp plugin discover [marketplace]` text into available plugins. */
export function parseDiscoverText(text: string, marketplace?: string): AvailablePluginInfo[] {
  const result: AvailablePluginInfo[] = [];
  let current: AvailablePluginInfo | null = null;
  for (const rawLine of stripAnsi(text).split(/\r?\n/)) {
    const pluginMatch = /^ {2}(\S+)\s*$/.exec(rawLine);
    if (pluginMatch) {
      const token = pluginMatch[1]!;
      const at = token.lastIndexOf("@");
      const name = at > 0 ? token.slice(0, at) : token;
      const version = at > 0 ? token.slice(at + 1) : undefined;
      const id = marketplace ? `${name}@${marketplace}` : name;
      current = { id, name, ...(version ? { version } : {}), ...(marketplace ? { marketplace } : {}) };
      result.push(current);
      continue;
    }
    const descriptionMatch = /^ {4}(.+)$/.exec(rawLine);
    if (descriptionMatch && current) {
      const description = descriptionMatch[1]!.trim();
      if (description) current.description = current.description ? `${current.description} ${description}` : description;
    }
  }
  return result;
}

function killProcessTree(child: ChildProcess): void {
  if (child.pid && process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  } else {
    child.kill("SIGKILL");
  }
}

interface CliRun {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError?: string;
}

function runPluginCli(options: PluginsOptions, args: string[], timeoutMs: number): Promise<CliRun> {
  return new Promise((resolve) => {
    let child: ChildProcess;
    try {
      child = spawn(options.paths.bun, [options.paths.cli, "plugin", ...args], {
        cwd: options.cwd,
        env: buildKernelEnv({ ompRoot: options.ompRoot, agentDir: options.agentDir, env: options.env }),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      resolve({ code: null, stdout: "", stderr: "", timedOut: false, spawnError: errorMessage(err) });
      return;
    }
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (value: { code: number | null; timedOut: boolean; spawnError?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...value, stdout, stderr });
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish({ code: null, timedOut: true });
    }, timeoutMs);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < 4 * 1024 * 1024) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-256 * 1024);
    });
    child.on("error", (err) => finish({ code: null, timedOut: false, spawnError: err.message }));
    child.on("close", (code) => finish({ code, timedOut: false }));
  });
}

async function runCliChecked(options: PluginsOptions, args: string[], timeoutMs = DEFAULT_TIMEOUT_MS): Promise<string> {
  const run = await runPluginCli(options, args, timeoutMs);
  const stdout = stripAnsi(run.stdout).trim();
  const stderr = stripAnsi(run.stderr).trim();
  if (run.timedOut) throw new Error(t("omp plugin {value} 超时", { value: args[0] ?? "" }));
  if (run.spawnError) throw new Error(t("无法启动 omp plugin CLI：{spawnError}", { spawnError: run.spawnError }));
  if (run.code !== 0) {
    throw new Error(stderr || stdout || t("omp plugin {value} 失败（退出码 {value2}）", { value: args[0] ?? "", value2: run.code ?? "?" }));
  }
  return stdout;
}

/** Read installed plugins, configured marketplaces, and available marketplace plugins. */
export async function getPluginSnapshot(options: PluginsOptions): Promise<PluginCenterSnapshot> {
  const [listOut, marketplacesOut] = await Promise.all([
    runCliChecked(options, ["list", "--json"]),
    runCliChecked(options, ["marketplace", "list"]),
  ]);
  const installed = parsePluginListJson(listOut);
  const marketplaces = parseMarketplaceListText(marketplacesOut);
  const errors: string[] = [];
  const availableGroups = await Promise.all(
    marketplaces.map(async (marketplace) => {
      try {
        const out = await runCliChecked(options, ["discover", marketplace.name]);
        return parseDiscoverText(out, marketplace.name);
      } catch (err) {
        errors.push(`${marketplace.name}: ${errorMessage(err)}`);
        return [];
      }
    }),
  );
  return {
    installed,
    marketplaces,
    available: availableGroups.flat(),
    ...(errors.length > 0 ? { discoverError: errors.join(t("；")) } : {}),
  };
}

function scopeArgs(scope: PluginScope | undefined): string[] {
  return scope ? ["--scope", scope] : [];
}

function actionArgs(action: PluginCenterAction): { args: string[]; timeoutMs: number } {
  switch (action.kind) {
    case "addMarketplace":
      return { args: ["marketplace", "add", action.source], timeoutMs: MUTATION_TIMEOUT_MS };
    case "removeMarketplace":
      return { args: ["marketplace", "remove", action.name], timeoutMs: DEFAULT_TIMEOUT_MS };
    case "updateMarketplaces":
      return {
        args: ["marketplace", "update", ...(action.name ? [action.name] : [])],
        timeoutMs: MUTATION_TIMEOUT_MS,
      };
    case "install":
      return {
        args: ["install", action.pluginId, ...scopeArgs(action.scope), ...(action.force ? ["--force"] : [])],
        timeoutMs: MUTATION_TIMEOUT_MS,
      };
    case "uninstall":
      return { args: ["uninstall", action.pluginId, ...scopeArgs(action.scope)], timeoutMs: MUTATION_TIMEOUT_MS };
    case "enable":
      return { args: ["enable", action.pluginId, ...scopeArgs(action.scope)], timeoutMs: DEFAULT_TIMEOUT_MS };
    case "disable":
      return { args: ["disable", action.pluginId, ...scopeArgs(action.scope)], timeoutMs: DEFAULT_TIMEOUT_MS };
    case "upgrade":
      return {
        args: ["upgrade", ...scopeArgs(action.scope), ...(action.pluginId ? [action.pluginId] : [])],
        timeoutMs: MUTATION_TIMEOUT_MS,
      };
  }
}

/** Execute one plugin lifecycle action and return its message plus a fresh snapshot. */
export async function runPluginAction(options: PluginsOptions, action: PluginCenterAction): Promise<PluginActionResult> {
  const { args, timeoutMs } = actionArgs(action);
  const stdout = await runCliChecked(options, args, timeoutMs);
  const snapshot = await getPluginSnapshot(options);
  const message = (stdout || t("操作完成")).split(/\r?\n/).filter(Boolean).slice(0, 4).join(" ").slice(0, 600);
  return { message, snapshot };
}
