import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import * as crypto from "node:crypto";
import * as yauzl from "yauzl";
import { buildKernelEnv, type KernelPaths } from "./omp/kernel";
import { applyOmpSettings, type OmpSettingChange, type OmpSettingsOptions } from "./omp/settings";
import { mintMcpToolNames, readPolicy, type ToolPolicyHelperOptions } from "./mcp-tool-policy";
import { writeFileAtomicSync } from "./store";
import { t } from "./i18n";
import { detachedProcessOption, killProcessTree } from "./process-tree";

export type CapabilityKind = "skill" | "expert" | "connector";
export type CapabilityReload = "none" | "reload" | "restart";

export interface HelperRequest {
  action: "list" | "validate-skill" | "validate-agent" | "validate-connector" | "mcp-test";
  cwd?: string;
  agentDir?: string;
  dir?: string;
  filePath?: string;
  content?: string;
  name?: string;
  config?: unknown;
  untrusted?: boolean;
}

export interface CapabilitiesDeps {
  agentDir: string;
  userDataDir: string;
  cwd: string;
  ompRoot: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  runHelper: (request: HelperRequest) => Promise<Record<string, unknown>>;
  applyOmpSettings: (changes: OmpSettingChange[]) => Promise<unknown>;
}

export interface CapabilitiesDepsOptions {
  agentDir: string;
  userDataDir: string;
  cwd: string;
  ompRoot: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  untrusted?: boolean;
}

export interface CapabilityDirs {
  agentDir: string;
  skillsDir: string;
  agentsDir: string;
  expertsDir: string;
  mcpConfigPath: string;
  assetsDir: string;
}

export interface SkillAsset {
  name: string;
  description: string;
  filePath: string;
  dir: string;
  source: string;
  sourceLabel: string;
  level: string;
  pluginName?: string;
  managed: boolean;
  enabled: boolean;
  manualOnly: boolean;
  installedAt?: number;
}

export interface ExpertAsset {
  name: string;
  displayName?: string;
  description: string;
  profession?: string;
  filePath: string;
  packageDir?: string;
  skills: string[];
  source: string;
  managed: boolean;
  enabled: boolean;
  quickPrompts: string[];
  defaultInitPrompt?: string;
  avatarDataUrl?: string;
  version?: string;
  installedAt?: number;
}

export type ConnectorTransport = "stdio" | "http" | "sse";

export interface ConnectorAsset {
  name: string;
  transport: ConnectorTransport;
  command?: string;
  args?: string[];
  cwd?: string;
  url?: string;
  envKeys: string[];
  headerKeys: string[];
  enabled: boolean;
  managed: boolean;
  source: string;
  sourceLabel: string;
  description?: string;
  authNote?: string;
  installedAt?: number;
  toolCount?: number;
  disabledToolCount?: number;
  toolsUpdatedAt?: number;
  warnings: string[];
}

export interface CapabilitySnapshot {
  skills: SkillAsset[];
  experts: ExpertAsset[];
  connectors: ConnectorAsset[];
  dirs: CapabilityDirs;
  warnings: string[];
  generatedAt: number;
}

export interface ConnectorToolInfo {
  name: string;
  description: string;
}

export interface ConnectorToolsCache {
  tools: ConnectorToolInfo[];
  updatedAt?: number;
  toolNames?: Record<string, string>;
}

export interface ConnectorToolsResult {
  tools: ConnectorToolInfo[];
  updatedAt?: number;
  disabledRaw: string[];
  toolNames?: Record<string, string>;
}

export interface ConnectorTestResult {
  ok: boolean;
  tools: ConnectorToolInfo[];
  error?: string;
  authRequired: boolean;
  durationMs: number;
  testedAt: number;
}

export interface CapabilityDetail {
  kind: CapabilityKind;
  name: string;
  content?: string;
  config?: Record<string, unknown>;
  description?: string;
}

export interface CapabilityMutationResult {
  snapshot: CapabilitySnapshot;
  reload: CapabilityReload;
  warnings: string[];
}

export interface InstallCapabilityInput {
  kind: CapabilityKind;
  sourcePath: string;
  overwrite?: boolean;
}

export interface SaveCapabilityInput {
  kind: CapabilityKind;
  name?: string;
  content?: string;
  config?: Record<string, unknown>;
  description?: string;
  enabled?: boolean;
}

export interface ToggleCapabilityInput {
  kind: CapabilityKind;
  name: string;
  enabled?: boolean;
  manualOnly?: boolean;
}

export interface RemoveCapabilityInput {
  kind: CapabilityKind;
  name: string;
}

interface CapabilitySkillMeta {
  source?: string;
  installedAt?: number;
  updatedAt?: number;
  [key: string]: unknown;
}

interface CapabilityExpertMeta {
  id?: string;
  packageDir?: string;
  source?: string;
  installedAt?: number;
  version?: string;
  displayName?: string;
  profession?: string;
  quickPrompts?: string[];
  defaultInitPrompt?: string;
  avatar?: string;
  ownedSkills?: string[];
  agentFile?: string;
  warnings?: string[];
  [key: string]: unknown;
}

interface CapabilityConnectorMeta {
  description?: string;
  source?: string;
  installedAt?: number;
  ownedSkills?: string[];
  authNote?: string;
  pluginName?: string;
  tools?: ConnectorToolInfo[];
  toolsUpdatedAt?: number;
  toolNames?: Record<string, string>;
  [key: string]: unknown;
}

interface CapabilityMeta {
  version: 1;
  skills: Record<string, CapabilitySkillMeta>;
  experts: Record<string, CapabilityExpertMeta>;
  connectors: Record<string, CapabilityConnectorMeta>;
  [key: string]: unknown;
}

const HELPER_MARKER = "__OB_OMP_CAPABILITIES__";
const HELPER_FILE = path.join(__dirname, "omp", "capabilities-helper.js");
const META_FILE = "capabilities.json";
const ASSETS_DIR = "capability-assets";
const PACKAGES_DIR = "capability-packages";
const DATA_DIR = "capability-data";
const SKILL_MAX_TOTAL_BYTES = 50 * 1024 * 1024;
const ZIP_LIMITS = { maxEntries: 2000, maxEntryBytes: 20 * 1024 * 1024, maxTotalBytes: 100 * 1024 * 1024 };
const AVATAR_MAX_BYTES = 512 * 1024;
const SERVER_NAME_PATTERN = /^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$/;
const MANAGED_CONNECTOR_FIELDS = new Set(["type", "command", "args", "cwd", "env", "url", "headers", "enabled"]);

export class CapabilityConflictError extends Error {
  readonly capabilityKind: CapabilityKind;
  readonly capabilityName: string;
  readonly existingPath?: string;

  constructor(kind: CapabilityKind, name: string, existingPath?: string) {
    super(`CONFLICT:${kind}:${name}`);
    this.name = "CapabilityConflictError";
    this.capabilityKind = kind;
    this.capabilityName = name;
    this.existingPath = existingPath;
  }
}

export class CapabilityUnsupportedError extends Error {
  constructor(message: string) {
    super(`UNSUPPORTED:${message}`);
    this.name = "CapabilityUnsupportedError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function asRecordArray(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter(isRecord) : [];
}

export function isWithin(root: string, target: string): boolean {
  const pathMod = process.platform === "win32" ? path.win32 : path.posix;
  const key = (value: string): string => {
    const resolved = pathMod.resolve(value);
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  };
  const relative = pathMod.relative(key(root), key(target));
  return relative !== "" && !relative.startsWith("..") && !pathMod.isAbsolute(relative);
}

export function sanitizeDirName(raw: string): string {
  const cleaned = raw
    .normalize("NFKC")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/[. ]+$/g, "")
    .trim()
    .slice(0, 80);
  const safe = cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : "item";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(safe)) return `_${safe}`;
  return safe;
}

function capabilityDirs(deps: CapabilitiesDeps): CapabilityDirs {
  return {
    agentDir: deps.agentDir,
    skillsDir: path.join(deps.agentDir, "skills"),
    agentsDir: path.join(deps.agentDir, "agents"),
    expertsDir: path.join(deps.agentDir, "experts"),
    mcpConfigPath: path.join(deps.agentDir, "mcp.json"),
    assetsDir: path.join(deps.userDataDir, ASSETS_DIR),
  };
}

function metaPath(deps: CapabilitiesDeps): string {
  return path.join(deps.userDataDir, META_FILE);
}

async function ensureCapabilityDirs(deps: CapabilitiesDeps): Promise<void> {
  const dirs = capabilityDirs(deps);
  await Promise.all([
    fsp.mkdir(dirs.skillsDir, { recursive: true }),
    fsp.mkdir(dirs.agentsDir, { recursive: true }),
    fsp.mkdir(dirs.expertsDir, { recursive: true }),
    fsp.mkdir(dirs.assetsDir, { recursive: true }),
  ]);
}

function emptyMeta(): CapabilityMeta {
  return { version: 1, skills: {}, experts: {}, connectors: {} };
}

const META_KNOWN_FIELDS = ["version", "skills", "experts", "connectors"] as const;
const SKILL_KNOWN_FIELDS = ["source", "installedAt", "updatedAt"] as const;
const EXPERT_KNOWN_FIELDS = [
  "id",
  "packageDir",
  "source",
  "installedAt",
  "version",
  "displayName",
  "profession",
  "quickPrompts",
  "defaultInitPrompt",
  "avatar",
  "ownedSkills",
  "agentFile",
  "warnings",
] as const;
const CONNECTOR_KNOWN_FIELDS = [
  "description",
  "source",
  "installedAt",
  "ownedSkills",
  "authNote",
  "pluginName",
  "tools",
  "toolsUpdatedAt",
  "toolNames",
] as const;

function unknownFields(value: Record<string, unknown>, known: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const knownSet = new Set(known);
  for (const [key, item] of Object.entries(value)) {
    if (knownSet.has(key) || key === "__proto__" || key === "constructor" || key === "prototype") continue;
    out[key] = item;
  }
  return out;
}

function normalizeToolsCache(raw: unknown): ConnectorToolInfo[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const tools: ConnectorToolInfo[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const name = asString(item.name)?.trim();
    if (!name) continue;
    tools.push({ name, description: asString(item.description) ?? "" });
  }
  return tools;
}

function normalizeToolNamesCache(raw: unknown): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [rawName, minted] of Object.entries(raw)) {
    if (!rawName || typeof minted !== "string" || !minted) continue;
    out[rawName] = minted;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeMeta(raw: unknown): CapabilityMeta {
  const meta = emptyMeta();
  if (!isRecord(raw)) return meta;
  Object.assign(meta, unknownFields(raw, META_KNOWN_FIELDS));
  if (isRecord(raw.skills)) {
    for (const [name, value] of Object.entries(raw.skills)) {
      if (!isRecord(value)) continue;
      meta.skills[name] = {
        ...unknownFields(value, SKILL_KNOWN_FIELDS),
        ...(asString(value.source) ? { source: asString(value.source) } : {}),
        ...(typeof value.installedAt === "number" ? { installedAt: value.installedAt } : {}),
        ...(typeof value.updatedAt === "number" ? { updatedAt: value.updatedAt } : {}),
      };
    }
  }
  if (isRecord(raw.experts)) {
    for (const [name, value] of Object.entries(raw.experts)) {
      if (!isRecord(value)) continue;
      meta.experts[name] = {
        ...unknownFields(value, EXPERT_KNOWN_FIELDS),
        ...(asString(value.id) ? { id: asString(value.id) } : {}),
        ...(asString(value.packageDir) ? { packageDir: asString(value.packageDir) } : {}),
        ...(asString(value.source) ? { source: asString(value.source) } : {}),
        ...(typeof value.installedAt === "number" ? { installedAt: value.installedAt } : {}),
        ...(asString(value.version) ? { version: asString(value.version) } : {}),
        ...(asString(value.displayName) ? { displayName: asString(value.displayName) } : {}),
        ...(asString(value.profession) ? { profession: asString(value.profession) } : {}),
        quickPrompts: asStringArray(value.quickPrompts),
        ...(asString(value.defaultInitPrompt) ? { defaultInitPrompt: asString(value.defaultInitPrompt) } : {}),
        ...(asString(value.avatar) ? { avatar: asString(value.avatar) } : {}),
        ownedSkills: asStringArray(value.ownedSkills),
        ...(asString(value.agentFile) ? { agentFile: asString(value.agentFile) } : {}),
        warnings: asStringArray(value.warnings),
      };
    }
  }
  if (isRecord(raw.connectors)) {
    for (const [name, value] of Object.entries(raw.connectors)) {
      if (!isRecord(value)) continue;
      const tools = normalizeToolsCache(value.tools);
      const toolNames = normalizeToolNamesCache(value.toolNames);
      meta.connectors[name] = {
        ...unknownFields(value, CONNECTOR_KNOWN_FIELDS),
        ...(asString(value.description) ? { description: asString(value.description) } : {}),
        ...(asString(value.source) ? { source: asString(value.source) } : {}),
        ...(typeof value.installedAt === "number" ? { installedAt: value.installedAt } : {}),
        ownedSkills: asStringArray(value.ownedSkills),
        ...(asString(value.authNote) ? { authNote: asString(value.authNote) } : {}),
        ...(asString(value.pluginName) ? { pluginName: asString(value.pluginName) } : {}),
        ...(tools !== undefined ? { tools } : {}),
        ...(typeof value.toolsUpdatedAt === "number" && Number.isFinite(value.toolsUpdatedAt)
          ? { toolsUpdatedAt: value.toolsUpdatedAt }
          : {}),
        ...(toolNames ? { toolNames } : {}),
      };
    }
  }
  return meta;
}

async function readMeta(deps: CapabilitiesDeps, strict: boolean): Promise<{ meta: CapabilityMeta; warning?: string }> {
  try {
    const raw = JSON.parse(await fsp.readFile(metaPath(deps), "utf-8")) as unknown;
    return { meta: normalizeMeta(raw) };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { meta: emptyMeta() };
    const message = t("capabilities.json 无法解析：{value}", { value: err instanceof Error ? err.message : String(err) });
    if (strict) throw new Error(message);
    return { meta: emptyMeta(), warning: message };
  }
}

function serializeMeta(meta: CapabilityMeta): string {
  return `${JSON.stringify(meta, null, 2)}\n`;
}

/** Serialize mutating capability operations so read-modify-write never races inside main. */
let capabilityQueue: Promise<unknown> = Promise.resolve();
function serializeCapabilityMutation<T>(run: () => Promise<T>): Promise<T> {
  const next = capabilityQueue.then(run, run);
  capabilityQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function toolPolicyHelperOptions(deps: CapabilitiesDeps): ToolPolicyHelperOptions {
  return {
    ompRoot: deps.ompRoot,
    agentDir: deps.agentDir,
    paths: deps.paths,
    ...(deps.env ? { env: deps.env } : {}),
  };
}

async function writeMetaFile(deps: CapabilitiesDeps, meta: CapabilityMeta): Promise<void> {
  writeFileAtomicSync(metaPath(deps), serializeMeta(meta));
}

async function cacheConnectorToolsUnlocked(
  deps: CapabilitiesDeps,
  name: string,
  tools: readonly ConnectorToolInfo[],
): Promise<void> {
  const { meta } = await readMeta(deps, true);
  const prev = meta.connectors[name] ?? {};
  const normalized = tools.map((tool) => ({ name: tool.name, description: tool.description }));
  let toolNames = prev.toolNames;
  let mintFailed = false;
  try {
    toolNames = await mintMcpToolNames(toolPolicyHelperOptions(deps), name, normalized.map((tool) => tool.name));
  } catch {
    // The connection test still succeeds when the mint helper cannot run; the old raw->minted map stays.
    mintFailed = true;
  }
  const entry: CapabilityConnectorMeta = { ...prev, tools: normalized, toolsUpdatedAt: Date.now() };
  if (!mintFailed) {
    if (toolNames && Object.keys(toolNames).length > 0) entry.toolNames = toolNames;
    else delete entry.toolNames;
  }
  meta.connectors[name] = entry;
  await writeMetaFile(deps, meta);
}

async function cacheConnectorTools(
  deps: CapabilitiesDeps,
  name: string,
  tools: readonly ConnectorToolInfo[],
): Promise<void> {
  await serializeCapabilityMutation(() => cacheConnectorToolsUnlocked(deps, name, tools));
}

export async function cacheConnectorToolNames(
  deps: CapabilitiesDeps,
  name: string,
  toolNames: Record<string, string>,
): Promise<void> {
  await serializeCapabilityMutation(async () => {
    const { meta } = await readMeta(deps, true);
    const prev = meta.connectors[name] ?? {};
    const merged = { ...(prev.toolNames ?? {}), ...toolNames };
    meta.connectors[name] = { ...prev, toolNames: merged };
    await writeMetaFile(deps, meta);
  });
}

export async function readConnectorTools(deps: CapabilitiesDeps, name: string): Promise<ConnectorToolsCache> {
  const { meta } = await readMeta(deps, false);
  const entry = meta.connectors[name];
  const tools = Array.isArray(entry?.tools) ? entry.tools.map((tool) => ({ name: tool.name, description: tool.description })) : [];
  return {
    tools,
    ...(entry?.toolsUpdatedAt !== undefined ? { updatedAt: entry.toolsUpdatedAt } : {}),
    ...(entry?.toolNames && Object.keys(entry.toolNames).length > 0 ? { toolNames: { ...entry.toolNames } } : {}),
  };
}

export async function getConnectorToolState(deps: CapabilitiesDeps, name: string): Promise<ConnectorToolsResult> {
  const cached = await readConnectorTools(deps, name);
  const policy = await readPolicy(deps.ompRoot);
  const disabled = new Set(policy.disabled);
  const disabledRaw = cached.toolNames
    ? cached.tools.map((tool) => tool.name).filter((raw) => {
        const minted = cached.toolNames?.[raw];
        return !!minted && disabled.has(minted);
      })
    : [];
  return {
    tools: cached.tools,
    ...(cached.updatedAt !== undefined ? { updatedAt: cached.updatedAt } : {}),
    disabledRaw,
    ...(cached.toolNames ? { toolNames: cached.toolNames } : {}),
  };
}

interface HelperRunnerOptions {
  agentDir: string;
  ompRoot: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  untrusted?: boolean;
}

function runCapabilitiesHelperProcess(
  options: HelperRunnerOptions,
  cwd: string,
  request: HelperRequest,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const env = buildKernelEnv({ ompRoot: options.ompRoot, agentDir: options.agentDir, env: options.env });
    if (options.untrusted) env.OMP_UNTRUSTED_PROJECT = "1";
    const payload = options.untrusted ? { ...request, untrusted: true } : request;
    const child = spawn(options.paths.bun, [HELPER_FILE, options.paths.cli], {
      cwd: options.untrusted ? options.agentDir : cwd,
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
      finish(() => reject(new Error("omp capabilities helper timed out after 90s")));
    }, 90_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on("error", (err) => finish(() => reject(new Error(`failed to run capabilities helper: ${err.message}`))));
    child.on("close", (code) => {
      finish(() => {
        const line = stdout
          .split(/\r?\n/)
          .reverse()
          .find((candidate) => candidate.startsWith(HELPER_MARKER));
        if (!line) {
          reject(new Error(stderr.trim() || `capabilities helper exited (${code ?? "null"})`));
          return;
        }
        try {
          const parsed = JSON.parse(line.slice(HELPER_MARKER.length)) as unknown;
          if (!isRecord(parsed)) {
            reject(new Error("capabilities helper returned invalid payload"));
            return;
          }
          resolve(parsed);
        } catch (err) {
          reject(new Error(`capabilities helper returned invalid JSON: ${err instanceof Error ? err.message : String(err)}`));
        }
      });
    });
    child.stdin.on("error", () => {
      /* EPIPE after an early helper exit is handled by close/error listeners */
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

export function createCapabilitiesDeps(options: CapabilitiesDepsOptions): CapabilitiesDeps {
  const settingsOptions: OmpSettingsOptions = {
    cwd: options.cwd,
    ompRoot: options.ompRoot,
    agentDir: options.agentDir,
    env: options.env,
    paths: options.paths,
    untrusted: options.untrusted,
  };
  return {
    agentDir: options.agentDir,
    userDataDir: options.userDataDir,
    cwd: options.cwd,
    ompRoot: options.ompRoot,
    env: options.env,
    paths: options.paths,
    runHelper: (request) => runCapabilitiesHelperProcess(options, options.cwd, request),
    applyOmpSettings: async (changes) => {
      await applyOmpSettings(settingsOptions, changes);
    },
  };
}

const HELPER_LIST_CACHE_MS = 2000;
let helperListCache: { key: string; at: number; payload: Record<string, unknown> } | null = null;

export function invalidateCapabilitiesCache(): void {
  helperListCache = null;
}

async function helperList(deps: CapabilitiesDeps): Promise<Record<string, unknown>> {
  const key = `${deps.agentDir}|${deps.userDataDir}|${deps.cwd}`;
  if (helperListCache && helperListCache.key === key && Date.now() - helperListCache.at < HELPER_LIST_CACHE_MS) {
    return helperListCache.payload;
  }
  const payload = await deps.runHelper({ action: "list", cwd: deps.cwd, agentDir: deps.agentDir });
  if (payload.ok !== true) throw new Error(asString(payload.error) ?? t("扫描能力失败"));
  helperListCache = { key, at: Date.now(), payload };
  return payload;
}

async function helperValidateSkill(deps: CapabilitiesDeps, dir: string): Promise<{ name: string; description: string }> {
  const payload = await deps.runHelper({ action: "validate-skill", dir });
  if (payload.ok !== true) throw new Error(asString(payload.error) ?? t("SKILL.md 校验失败"));
  const skill = isRecord(payload.skill) ? payload.skill : {};
  const name = asString(skill.name);
  const description = asString(skill.description);
  if (!name || !description) throw new Error(t("SKILL.md 校验结果缺失 name/description"));
  return { name, description };
}

async function helperValidateAgent(
  deps: CapabilitiesDeps,
  filePath: string,
  content: string,
): Promise<{ name: string; description: string }> {
  const payload = await deps.runHelper({ action: "validate-agent", filePath, content });
  if (payload.ok !== true) throw new Error(asString(payload.error) ?? t("专家定义校验失败"));
  const agent = isRecord(payload.agent) ? payload.agent : {};
  const name = asString(agent.name);
  const description = asString(agent.description);
  if (!name || !description) throw new Error(t("专家定义校验结果缺失 name/description"));
  return { name, description };
}

function validateServerName(name: string): string | undefined {
  if (!name) return t("连接器名称不能为空");
  if (name.length > 100) return t("连接器名称过长（最多 100 个字符）");
  if (!SERVER_NAME_PATTERN.test(name)) return t("连接器名称只能包含字母、数字、- _ . : 和单个空格");
  return undefined;
}

/** Mirrors omp's mcp validateServerConfig + validateServerName rules. */
export function validateConnectorEntry(name: string, config: unknown): string | undefined {
  const nameError = validateServerName(name);
  if (nameError) return nameError;
  if (!isRecord(config)) return t("连接器「{name}」配置必须是 JSON 对象", { name: name });
  const hasCommand = typeof config.command === "string" && config.command.trim().length > 0;
  const hasUrl = typeof config.url === "string" && config.url.trim().length > 0;
  if (hasCommand && hasUrl) return t("连接器「{name}」不能同时设置 command 和 url", { name: name });
  const type = asString(config.type) ?? "stdio";
  if (type === "stdio") {
    if (!hasCommand) return t("连接器「{name}」的 stdio 类型需要 command", { name: name });
  } else if (type === "http" || type === "sse") {
    if (!hasUrl) return t("连接器「{name}」的 {type} 类型需要 url", { name: name, type: type });
  } else {
    return t("连接器「{name}」的 type 无效：{type}", { name: name, type: type });
  }
  if (config.args !== undefined && (!Array.isArray(config.args) || config.args.some((arg) => typeof arg !== "string"))) {
    return t("连接器「{name}」的 args 必须是字符串数组", { name: name });
  }
  for (const field of ["env", "headers"] as const) {
    const value = config[field];
    if (value === undefined) continue;
    if (!isRecord(value) || Object.values(value).some((entry) => typeof entry !== "string")) {
      return t("连接器「{name}」的 {field} 必须是字符串键值对象", { name: name, field: field });
    }
  }
  if (config.cwd !== undefined && typeof config.cwd !== "string") return t("连接器「{name}」的 cwd 必须是字符串", { name: name });
  if (config.enabled !== undefined && typeof config.enabled !== "boolean") {
    return t("连接器「{name}」的 enabled 必须是布尔值", { name: name });
  }
  return undefined;
}

export function rewritePackageReferences(content: string, packageRoot: string, finalRoot: string): string {
  const normalizedRoot = finalRoot.replace(/\\/g, "/");
  let output = content;
  const files: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
      else if (entry.isFile()) files.push(rel);
    }
  };
  try {
    walk(packageRoot, "");
  } catch {
    return output;
  }
  files.sort((a, b) => b.length - a.length);
  for (const rel of files) {
    // Only package-relative paths with a directory component; leave bare filenames alone.
    if (!rel.includes("/")) continue;
    const escaped = rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<![A-Za-z0-9_./\\\\-])${escaped}`, "g");
    const absolute = path.join(normalizedRoot, rel).replace(/\\/g, "/");
    output = output.replace(pattern, absolute);
  }
  return output
    .replaceAll("${OMP_PLUGIN_ROOT}", normalizedRoot)
    .replaceAll("${CLAUDE_PLUGIN_ROOT}", normalizedRoot)
    .replaceAll("${PLUGIN_ROOT}", normalizedRoot)
    .replaceAll("${PLUGIN_DATA}", normalizedRoot);
}

function localized(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (isRecord(value)) {
    for (const key of ["zh", "zh-cn", "en"]) {
      const candidate = value[key];
      if (typeof candidate === "string" && candidate.trim()) return candidate.trim();
    }
  }
  return undefined;
}

function localizedList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const text = localized(item);
    if (text) out.push(text);
  }
  return out;
}

async function copyTreeSafe(source: string, target: string, limits = ZIP_LIMITS): Promise<void> {
  let entries = 0;
  let total = 0;
  const walk = async (src: string, dst: string): Promise<void> => {
    const stat = await fsp.lstat(src);
    if (stat.isSymbolicLink()) throw new Error(t("不支持包含符号链接的包"));
    if (stat.isDirectory()) {
      await fsp.mkdir(dst, { recursive: true });
      for (const entry of await fsp.readdir(src)) {
        await walk(path.join(src, entry), path.join(dst, entry));
      }
      return;
    }
    if (!stat.isFile()) throw new Error(t("包中包含不支持的文件类型"));
    entries += 1;
    total += stat.size;
    if (entries > limits.maxEntries) throw new Error(t("包内文件数量超过限制"));
    if (stat.size > limits.maxEntryBytes) throw new Error(t("文件过大：{value}", { value: path.basename(src) }));
    if (total > limits.maxTotalBytes) throw new Error(t("包体积超过限制"));
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    await fsp.copyFile(src, dst);
  };
  await walk(source, target);
}

function normalizeZipEntryName(raw: string): string {
  if (!raw || raw.includes("\u0000")) throw new Error(t("压缩包包含非法路径"));
  const normalized = raw.replace(/\\/g, "/");
  if (normalized.startsWith("/") || /^[a-zA-Z]:/.test(normalized)) throw new Error(t("压缩包包含绝对路径：{raw}", { raw: raw }));
  const segments = normalized.split("/").filter((segment) => segment.length > 0 && segment !== ".");
  if (segments.some((segment) => segment === "..")) throw new Error(t("压缩包包含越界路径：{raw}", { raw: raw }));
  if (segments.length === 0) return "";
  return segments.join(path.sep);
}

/** Extract a zip into destDir with path-traversal/symlink/size limits. Exported for tests. */
export function extractZipSafely(
  zipPath: string,
  destDir: string,
  limits: { maxEntries: number; maxEntryBytes: number; maxTotalBytes: number } = ZIP_LIMITS,
): Promise<void> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (openError, zipfile) => {
      if (openError || !zipfile) {
        reject(new Error(t("无法打开压缩包：{value}", { value: openError?.message ?? "unknown" })));
        return;
      }
      let entries = 0;
      let total = 0;
      let settled = false;
      const finish = (err?: Error): void => {
        if (settled) return;
        settled = true;
        if (err) {
          zipfile.close();
          reject(err);
        } else {
          resolve();
        }
      };
      zipfile.on("error", (err) => finish(new Error(t("压缩包读取失败：{message}", { message: err.message }))));
      zipfile.on("end", () => finish());
      zipfile.on("entry", (entry: yauzl.Entry) => {
        const handle = async (): Promise<void> => {
          entries += 1;
          if (entries > limits.maxEntries) throw new Error(t("压缩包条目数量超过限制"));
          const mode = (entry.externalFileAttributes >>> 16) & 0o170000;
          if (mode === 0o120000) throw new Error(t("压缩包不支持符号链接"));
          if ((entry.generalPurposeBitFlag & 0x1) !== 0) throw new Error(t("压缩包不支持加密条目"));
          const relative = normalizeZipEntryName(entry.fileName);
          if (!relative) {
            zipfile.readEntry();
            return;
          }
          const target = path.resolve(destDir, relative);
          if (!isWithin(destDir, target) && path.resolve(destDir) !== target) {
            throw new Error(t("压缩包条目越界：{fileName}", { fileName: entry.fileName }));
          }
          if (entry.fileName.endsWith("/")) {
            await fsp.mkdir(target, { recursive: true });
            zipfile.readEntry();
            return;
          }
          if (entry.uncompressedSize > limits.maxEntryBytes) throw new Error(t("压缩包内文件过大：{fileName}", { fileName: entry.fileName }));
          total += entry.uncompressedSize;
          if (total > limits.maxTotalBytes) throw new Error(t("压缩包体积超过限制"));
          await fsp.mkdir(path.dirname(target), { recursive: true });
          await new Promise<void>((resolveStream, rejectStream) => {
            zipfile.openReadStream(entry, (streamError, stream) => {
              if (streamError || !stream) {
                rejectStream(new Error(t("无法读取压缩包条目：{value}", { value: streamError?.message ?? entry.fileName })));
                return;
              }
              const output = fs.createWriteStream(target, { flags: "wx" });
              stream.on("error", (err) => rejectStream(err));
              output.on("error", (err) => rejectStream(err));
              output.on("finish", () => resolveStream());
              stream.pipe(output);
            });
          });
          zipfile.readEntry();
        };
        handle().catch((err) => finish(err instanceof Error ? err : new Error(String(err))));
      });
      zipfile.readEntry();
    });
  });
}

interface TransactionBackup {
  target: string;
  backup: string;
}

interface TransactionJournalEntry {
  target: string;
  backup?: string;
  installed?: boolean;
}

class CapabilityTransaction {
  private installed: string[] = [];
  private backups: TransactionBackup[] = [];
  private journal: TransactionJournalEntry[] = [];
  private journalFile: string;
  private backupSeq = 0;
  readonly root: string;
  private deps: CapabilitiesDeps;

  constructor(deps: CapabilitiesDeps) {
    this.deps = deps;
    this.root = path.join(deps.agentDir, ".ompbuddy-tmp", `${Date.now()}-${crypto.randomUUID()}`);
    this.journalFile = path.join(this.root, "journal.json");
  }

  async init(): Promise<void> {
    await fsp.mkdir(this.root, { recursive: true });
  }

  private async recordJournal(entry: TransactionJournalEntry): Promise<void> {
    this.journal.push(entry);
    const temp = `${this.journalFile}.tmp`;
    await fsp.writeFile(temp, JSON.stringify(this.journal), "utf-8");
    await fsp.rename(temp, this.journalFile);
  }

  stagePath(name: string): string {
    return path.join(this.root, "stage", sanitizeDirName(name));
  }

  async stageDir(name: string): Promise<string> {
    const dir = this.stagePath(name);
    await fsp.mkdir(dir, { recursive: true });
    return dir;
  }

  private async nextBackupPath(): Promise<string> {
    this.backupSeq += 1;
    const dir = path.join(this.root, "backup");
    await fsp.mkdir(dir, { recursive: true });
    return path.join(dir, String(this.backupSeq));
  }

  async moveIn(target: string, source: string, conflictKind?: CapabilityKind, conflictName?: string): Promise<void> {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    if (fs.existsSync(target)) {
      if (conflictKind && conflictName) throw new CapabilityConflictError(conflictKind, conflictName, target);
      const backup = await this.nextBackupPath();
      await this.recordJournal({ target, backup });
      await fsp.rename(target, backup);
      this.backups.push({ target, backup });
    }
    await this.recordJournal({ target, installed: true });
    await fsp.rename(source, target);
    this.installed.push(target);
  }

  async moveInOverwrite(target: string, source: string): Promise<void> {
    await fsp.mkdir(path.dirname(target), { recursive: true });
    if (fs.existsSync(target)) {
      const backup = await this.nextBackupPath();
      await this.recordJournal({ target, backup });
      await fsp.rename(target, backup);
      this.backups.push({ target, backup });
    }
    await this.recordJournal({ target, installed: true });
    await fsp.rename(source, target);
    this.installed.push(target);
  }

  async remove(target: string): Promise<void> {
    if (!fs.existsSync(target)) return;
    const backup = await this.nextBackupPath();
    await this.recordJournal({ target, backup });
    await fsp.rename(target, backup);
    this.backups.push({ target, backup });
  }

  async writeFile(target: string, content: string): Promise<void> {
    const staged = path.join(this.root, "files", `${crypto.randomUUID()}`);
    await fsp.mkdir(path.dirname(staged), { recursive: true });
    await fsp.writeFile(staged, content, "utf-8");
    await this.moveInOverwrite(target, staged);
  }

  async commit(): Promise<void> {
    // The marker tells startup recovery that every rename finished; cleanup may drop backups.
    await fsp.writeFile(path.join(this.root, "committed"), "1", "utf-8");
    await this.cleanup();
  }

  async rollback(): Promise<void> {
    for (const target of [...this.installed].reverse()) {
      await fsp.rm(target, { recursive: true, force: true }).catch(() => undefined);
    }
    for (const { target, backup } of [...this.backups].reverse()) {
      if (!fs.existsSync(backup)) continue;
      await fsp.mkdir(path.dirname(target), { recursive: true }).catch(() => undefined);
      await fsp.rename(backup, target).catch(() => undefined);
    }
    await this.cleanup();
  }

  async cleanup(): Promise<void> {
    await fsp.rm(this.root, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function withTransaction<T>(deps: CapabilitiesDeps, run: (txn: CapabilityTransaction) => Promise<T>): Promise<T> {
  const txn = new CapabilityTransaction(deps);
  await txn.init();
  try {
    const result = await run(txn);
    await txn.commit();
    return result;
  } catch (err) {
    await txn.rollback();
    throw err;
  }
}

/** Restore targets interrupted by a crash, then remove leftover transaction folders. */
export async function recoverCapabilityTransactions(deps: CapabilitiesDeps): Promise<void> {
  const tmpRoot = path.join(deps.agentDir, ".ompbuddy-tmp");
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(tmpRoot, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const txnDir = path.join(tmpRoot, entry.name);
    try {
      if (fs.existsSync(path.join(txnDir, "committed"))) continue;
      let rawJournal: unknown;
      try {
        rawJournal = JSON.parse(await fsp.readFile(path.join(txnDir, "journal.json"), "utf-8"));
      } catch {
        continue;
      }
      if (!Array.isArray(rawJournal)) continue;
      for (const item of [...rawJournal].reverse()) {
        if (!isRecord(item)) continue;
        const target = asString(item.target);
        if (!target) continue;
        if (item.installed === true) {
          await fsp.rm(target, { recursive: true, force: true }).catch(() => undefined);
          continue;
        }
        const backup = asString(item.backup);
        if (!backup || !fs.existsSync(backup)) continue;
        if (fs.existsSync(target)) continue;
        await fsp.mkdir(path.dirname(target), { recursive: true }).catch(() => undefined);
        await fsp.rename(backup, target).catch(() => undefined);
      }
    } finally {
      await fsp.rm(txnDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
}

async function readMcpConfigFile(deps: CapabilitiesDeps): Promise<Record<string, unknown>> {
  const dirs = capabilityDirs(deps);
  try {
    const parsed = JSON.parse(await fsp.readFile(dirs.mcpConfigPath, "utf-8")) as unknown;
    if (!isRecord(parsed)) throw new Error(t("mcp.json 顶层必须是 JSON 对象"));
    return parsed;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "ENOENT") return { mcpServers: {} };
    throw new Error(t("无法读取 mcp.json：{value}", { value: err instanceof Error ? err.message : String(err) }));
  }
}

function mcpServersOf(config: Record<string, unknown>): Record<string, Record<string, unknown>> {
  const raw = config.mcpServers;
  if (!isRecord(raw)) return {};
  const out: Record<string, Record<string, unknown>> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (isRecord(value)) out[name] = { ...value };
  }
  return out;
}

function setMcpServers(config: Record<string, unknown>, servers: Record<string, Record<string, unknown>>): Record<string, unknown> {
  return { ...config, mcpServers: servers };
}

async function avatarDataUrl(deps: CapabilitiesDeps, fileName: string | undefined): Promise<string | undefined> {
  if (!fileName) return undefined;
  const dirs = capabilityDirs(deps);
  const filePath = path.join(dirs.assetsDir, path.basename(fileName));
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size > AVATAR_MAX_BYTES) return undefined;
    const ext = path.extname(filePath).toLowerCase();
    const mime =
      ext === ".png" ? "image/png" : ext === ".jpg" || ext === ".jpeg" ? "image/jpeg" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : undefined;
    if (!mime) return undefined;
    const buffer = await fsp.readFile(filePath);
    return `data:${mime};base64,${buffer.toString("base64")}`;
  } catch {
    return undefined;
  }
}

export async function listCapabilities(deps: CapabilitiesDeps): Promise<CapabilitySnapshot> {
  const payload = await helperList(deps);
  const { meta, warning: metaWarning } = await readMeta(deps, false);
  const policy = await readPolicy(deps.ompRoot);
  const disabledPolicy = new Set(policy.disabled);
  const skills: SkillAsset[] = asRecordArray(payload.skills).map((item) => {
    const name = asString(item.name) ?? "";
    const metaSkill = meta.skills[name];
    return {
      name,
      description: asString(item.description) ?? "",
      filePath: asString(item.filePath) ?? "",
      dir: asString(item.dir) ?? "",
      source: asString(item.source) ?? "unknown",
      sourceLabel: asString(item.sourceLabel) ?? "unknown",
      level: asString(item.level) ?? "user",
      ...(asString(item.pluginName) ? { pluginName: asString(item.pluginName) } : {}),
      managed: asBoolean(item.managed),
      enabled: item.enabled !== false,
      manualOnly: asBoolean(item.manualOnly),
      ...(metaSkill?.installedAt ? { installedAt: metaSkill.installedAt } : {}),
    };
  });
  const experts: ExpertAsset[] = [];
  for (const item of asRecordArray(payload.agents)) {
    const name = asString(item.name) ?? "";
    const metaExpert = meta.experts[name];
    experts.push({
      name,
      description: asString(item.description) ?? "",
      filePath: asString(item.filePath) ?? "",
      skills: metaExpert?.ownedSkills ?? [],
      source: metaExpert?.source ?? asString(item.source) ?? "local",
      managed: asBoolean(item.managed),
      enabled: item.enabled !== false,
      quickPrompts: metaExpert?.quickPrompts ?? [],
      ...(metaExpert?.displayName ? { displayName: metaExpert.displayName } : {}),
      ...(metaExpert?.profession ? { profession: metaExpert.profession } : {}),
      ...(metaExpert?.defaultInitPrompt ? { defaultInitPrompt: metaExpert.defaultInitPrompt } : {}),
      ...(metaExpert?.packageDir ? { packageDir: path.join(capabilityDirs(deps).expertsDir, metaExpert.packageDir) } : {}),
      ...(metaExpert?.version ? { version: metaExpert.version } : {}),
      ...(metaExpert?.installedAt ? { installedAt: metaExpert.installedAt } : {}),
      ...(metaExpert?.avatar
        ? await avatarDataUrl(deps, metaExpert.avatar).then((url) => (url ? { avatarDataUrl: url } : {}))
        : {}),
    });
  }
  const connectors: ConnectorAsset[] = asRecordArray(payload.connectors).map((item) => {
    const name = asString(item.name) ?? "";
    const metaConnector = meta.connectors[name];
    const transportRaw = asString(item.transport);
    const transport: ConnectorTransport = transportRaw === "http" || transportRaw === "sse" ? transportRaw : "stdio";
    const hasToolsCache = Array.isArray(metaConnector?.tools);
    const toolCount = hasToolsCache
      ? metaConnector!.tools!.length
      : metaConnector && typeof metaConnector.toolCount === "number" && Number.isFinite(metaConnector.toolCount)
        ? Math.floor(metaConnector.toolCount)
        : undefined;
    const toolNames = metaConnector?.toolNames;
    const disabledToolCount = hasToolsCache && toolNames
      ? metaConnector!.tools!.reduce((count, tool) => count + (disabledPolicy.has(toolNames[tool.name]) ? 1 : 0), 0)
      : 0;
    return {
      name,
      transport,
      ...(asString(item.command) ? { command: asString(item.command) } : {}),
      ...(asStringArray(item.args).length > 0 ? { args: asStringArray(item.args) } : {}),
      ...(asString(item.cwd) ? { cwd: asString(item.cwd) } : {}),
      ...(asString(item.url) ? { url: asString(item.url) } : {}),
      envKeys: asStringArray(item.envKeys),
      headerKeys: asStringArray(item.headerKeys),
      enabled: item.enabled === true,
      managed: asBoolean(item.managed),
      source: asString(item.source) ?? "",
      sourceLabel: asString(item.sourceLabel) ?? t("用户配置"),
      warnings: asStringArray(item.warnings),
      ...(metaConnector?.description ? { description: metaConnector.description } : {}),
      ...(metaConnector?.authNote ? { authNote: metaConnector.authNote } : {}),
      ...(metaConnector?.installedAt ? { installedAt: metaConnector.installedAt } : {}),
      ...(toolCount !== undefined ? { toolCount, disabledToolCount } : {}),
      ...(typeof metaConnector?.toolsUpdatedAt === "number" && Number.isFinite(metaConnector.toolsUpdatedAt)
        ? { toolsUpdatedAt: metaConnector.toolsUpdatedAt }
        : {}),
    };
  });
  const warnings = [...asStringArray(payload.warnings)];
  if (metaWarning) warnings.push(metaWarning);
  return {
    skills: skills.sort((a, b) => a.name.localeCompare(b.name)),
    experts: experts.sort((a, b) => a.name.localeCompare(b.name)),
    connectors: connectors.sort((a, b) => a.name.localeCompare(b.name)),
    dirs: capabilityDirs(deps),
    warnings,
    generatedAt: Date.now(),
  };
}

function frontmatterName(content: string): string | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) return undefined;
  const line = /^name:\s*(.+)$/m.exec(match[1]);
  if (!line) return undefined;
  return line[1].trim().replace(/^["']|["']$/g, "");
}

function frontmatterDescription(content: string): string | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  if (!match) return undefined;
  const line = /^description:\s*(.+)$/m.exec(match[1]);
  if (!line) return undefined;
  return line[1].trim().replace(/^["']|["']$/g, "");
}

export async function readCapabilityDetail(deps: CapabilitiesDeps, kind: CapabilityKind, name: string): Promise<CapabilityDetail> {
  const dirs = capabilityDirs(deps);
  if (kind === "skill") {
    // Prefer direct disk lookup so opening the editor does not wait for a helper scan.
    const candidates = [path.join(dirs.skillsDir, sanitizeDirName(name), "SKILL.md")];
    try {
      for (const entry of await fsp.readdir(dirs.skillsDir, { withFileTypes: true })) {
        if (entry.isDirectory()) candidates.push(path.join(dirs.skillsDir, entry.name, "SKILL.md"));
      }
    } catch {
      /* skills dir missing */
    }
    for (const candidate of [...new Set(candidates)]) {
      if (!fs.existsSync(candidate)) continue;
      const content = await fsp.readFile(candidate, "utf-8");
      if (frontmatterName(content) === name || path.dirname(candidate) === path.join(dirs.skillsDir, sanitizeDirName(name))) {
        return {
          kind,
          name,
          content,
          ...(frontmatterDescription(content) ? { description: frontmatterDescription(content) } : {}),
        };
      }
    }
    const snapshot = await listCapabilities(deps);
    const skill = snapshot.skills.find((item) => item.name === name);
    if (!skill) throw new Error(t("未找到技能「{name}」", { name: name }));
    if (!skill.filePath) return { kind, name, description: skill.description };
    return { kind, name, content: await fsp.readFile(skill.filePath, "utf-8"), description: skill.description };
  }
  if (kind === "expert") {
    const { meta } = await readMeta(deps, true);
    const metaExpert = meta.experts[name];
    const canonical = metaExpert?.packageDir && metaExpert.agentFile
      ? path.join(dirs.expertsDir, metaExpert.packageDir, metaExpert.agentFile)
      : undefined;
    const materialized = path.join(dirs.agentsDir, `${sanitizeDirName(name)}.md`);
    const direct = [canonical, materialized].find((candidate) => candidate && fs.existsSync(candidate));
    if (direct) {
      const content = await fsp.readFile(direct, "utf-8");
      return {
        kind,
        name,
        content,
        ...(frontmatterDescription(content) ? { description: frontmatterDescription(content) } : {}),
      };
    }
    const snapshot = await listCapabilities(deps);
    const expert = snapshot.experts.find((item) => item.name === name);
    if (!expert) throw new Error(t("未找到专家「{name}」", { name: name }));
    if (!expert.filePath) return { kind, name, description: expert.description };
    return { kind, name, content: await fsp.readFile(expert.filePath, "utf-8"), description: expert.description };
  }
  const raw = await readMcpConfigFile(deps);
  const servers = mcpServersOf(raw);
  const config = servers[name];
  const { meta } = await readMeta(deps, true);
  const description = meta.connectors[name]?.description;
  if (config) {
    return { kind, name, config, ...(description ? { description } : {}) };
  }
  const snapshot = await listCapabilities(deps);
  const connector = snapshot.connectors.find((item) => item.name === name);
  if (!connector) throw new Error(t("未找到连接器「{name}」", { name: name }));
  return {
    kind,
    name,
    config: {
      type: connector.transport,
      ...(connector.command ? { command: connector.command } : {}),
      ...(connector.args ? { args: connector.args } : {}),
      ...(connector.url ? { url: connector.url } : {}),
    },
    ...(connector.description ? { description: connector.description } : {}),
  };
}

async function mintBase(deps: CapabilitiesDeps): Promise<CapabilitySnapshot> {
  return listCapabilities(deps);
}

async function finalizeMutation(deps: CapabilitiesDeps, reload: CapabilityReload): Promise<CapabilityMutationResult> {
  invalidateCapabilitiesCache();
  const snapshot = await listCapabilities(deps);
  return { snapshot, reload, warnings: snapshot.warnings };
}

function normalizeSourceRoot(base: string): string {
  return path.resolve(base);
}

async function locateRootWithMarker(base: string, marker: (dir: string) => boolean, depth = 2): Promise<string | null> {
  if (marker(base)) return base;
  if (depth <= 0) return null;
  let entries: fs.Dirent[];
  try {
    entries = await fsp.readdir(base, { withFileTypes: true });
  } catch {
    return null;
  }
  const dirs = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith("__MACOSX"));
  if (dirs.length !== 1) return null;
  return locateRootWithMarker(path.join(base, dirs[0].name), marker, depth - 1);
}

async function stageExtractedZip(txn: CapabilityTransaction, zipPath: string): Promise<string> {
  const dest = path.join(txn.root, "zip");
  await fsp.mkdir(dest, { recursive: true });
  await extractZipSafely(zipPath, dest);
  return dest;
}

async function resolveSourceDir(txn: CapabilityTransaction, sourcePath: string): Promise<string> {
  const stat = await fsp.stat(sourcePath);
  if (stat.isDirectory()) return normalizeSourceRoot(sourcePath);
  if (!stat.isFile()) throw new Error(t("不支持的安装来源"));
  if (path.extname(sourcePath).toLowerCase() !== ".zip") throw new Error(t("安装来源必须是文件夹或 .zip 压缩包"));
  return stageExtractedZip(txn, sourcePath);
}

async function detectInputKind(sourcePath: string): Promise<"dir" | "file" | "zip"> {
  const stat = await fsp.stat(sourcePath);
  if (stat.isDirectory()) return "dir";
  if (path.extname(sourcePath).toLowerCase() === ".zip") return "zip";
  return "file";
}


export async function installCapability(deps: CapabilitiesDeps, input: InstallCapabilityInput): Promise<CapabilityMutationResult> {
  return serializeCapabilityMutation(async () => {
    await ensureCapabilityDirs(deps);
    const source = path.resolve(input.sourcePath);
    const sourceStat = await fsp.stat(source).catch(() => undefined);
    if (!sourceStat) throw new Error(t("来源不存在：{source}", { source: source }));
    if (input.kind === "skill") return installSkill(deps, source, input.overwrite === true);
    if (input.kind === "expert") return installExpert(deps, source, input.overwrite === true);
    return installConnector(deps, source, input.overwrite === true);
  });
}

async function installSkill(deps: CapabilitiesDeps, sourcePath: string, overwrite: boolean): Promise<CapabilityMutationResult> {
  const dirs = capabilityDirs(deps);
  const before = await mintBase(deps);
  return withTransaction(deps, async (txn) => {
    const kind = await detectInputKind(sourcePath);
    if (kind === "file") throw new Error(t("技能导入需要包含 SKILL.md 的文件夹或 .zip 压缩包"));
    const extracted = await resolveSourceDir(txn, sourcePath);
    const skillRoot = await locateRootWithMarker(extracted, (dir) => fs.existsSync(path.join(dir, "SKILL.md")));
    if (!skillRoot) throw new Error(t("所选来源中未找到 SKILL.md"));
    const staged = await txn.stageDir("skill");
    await copyTreeSafe(skillRoot, staged);
    const validated = await helperValidateSkill(deps, staged);
    const existing = before.skills.find((skill) => skill.managed && skill.name === validated.name);
    if (existing && !overwrite) throw new CapabilityConflictError("skill", validated.name, existing.filePath);
    const target = existing?.dir ?? path.join(dirs.skillsDir, sanitizeDirName(validated.name));
    await txn.moveInOverwrite(target, staged);
    const { meta } = await readMeta(deps, true);
    meta.skills[validated.name] = { source: "imported", installedAt: Date.now(), updatedAt: Date.now() };
    await txn.writeFile(metaPath(deps), serializeMeta(meta));
    return finalizeMutation(deps, "reload");
  });
}

interface ExpertPackageInfo {
  manifest: Record<string, unknown>;
  agentPath: string;
  agentRel: string;
  agentContent: string;
  skills: Array<{ name: string; dir: string }>;
  packageRoot: string;
}

async function parseExpertPackage(
  deps: CapabilitiesDeps,
  base: string,
  allowBareMd: boolean,
): Promise<ExpertPackageInfo | { bare: { name: string; description: string; content: string } }> {
  const stat = await fsp.stat(base);
  if (stat.isFile()) {
    if (!allowBareMd || path.extname(base).toLowerCase() !== ".md") {
      throw new Error(t("专家导入需要 .md 文件、包含 .codebuddy-plugin/plugin.json 的文件夹或 .zip 压缩包"));
    }
    const content = await fsp.readFile(base, "utf-8");
    const validated = await helperValidateAgent(deps, base, content);
    return { bare: { ...validated, content } };
  }
  const pkgRoot = await locateRootWithMarker(base, (dir) =>
    fs.existsSync(path.join(dir, ".codebuddy-plugin", "plugin.json")) || fs.existsSync(path.join(dir, "plugin.json")),
  );
  if (!pkgRoot) {
    const entries = await fsp.readdir(base, { withFileTypes: true });
    const mdFiles = entries.filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"));
    const subdirs = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith("__MACOSX"));
    let barePath: string | null = null;
    if (mdFiles.length === 1 && subdirs.length === 0) barePath = path.join(base, mdFiles[0].name);
    else if (mdFiles.length === 0 && subdirs.length === 1) {
      const child = path.join(base, subdirs[0].name);
      const childEntries = await fsp.readdir(child, { withFileTypes: true });
      const childMd = childEntries.filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".md"));
      if (childMd.length === 1 && childEntries.length === 1) barePath = path.join(child, childMd[0].name);
    }
    if (barePath && allowBareMd) {
      const content = await fsp.readFile(barePath, "utf-8");
      const validated = await helperValidateAgent(deps, barePath, content);
      return { bare: { ...validated, content } };
    }
    throw new Error(t("未找到专家包清单（.codebuddy-plugin/plugin.json）或单个 .md 专家定义"));
  }
  const manifestPath = fs.existsSync(path.join(pkgRoot, ".codebuddy-plugin", "plugin.json"))
    ? path.join(pkgRoot, ".codebuddy-plugin", "plugin.json")
    : path.join(pkgRoot, "plugin.json");
  let manifest: unknown;
  try {
    manifest = JSON.parse(await fsp.readFile(manifestPath, "utf-8"));
  } catch (err) {
    throw new Error(t("plugin.json 无法解析：{value}", { value: err instanceof Error ? err.message : String(err) }));
  }
  if (!isRecord(manifest)) throw new Error(t("plugin.json 必须是 JSON 对象"));
  if (Array.isArray(manifest.members) && manifest.members.length > 0) {
    throw new CapabilityUnsupportedError(t("专家团（members）暂不支持导入"));
  }
  const agents = asStringArray(manifest.agents);
  if (agents.length !== 1) {
    throw new CapabilityUnsupportedError(t("一个专家包必须且只能声明一个 agents 文件（当前仅支持单专家包）"));
  }
  const agentPath = path.resolve(pkgRoot, agents[0]);
  if (!isWithin(pkgRoot, agentPath) || path.extname(agentPath).toLowerCase() !== ".md" || !fs.existsSync(agentPath)) {
    throw new Error(t("专家包声明的 agents 文件不存在或越界"));
  }
  const agentContent = await fsp.readFile(agentPath, "utf-8");
  await helperValidateAgent(deps, agentPath, agentContent);
  const skills: Array<{ name: string; dir: string }> = [];
  const skillsRoot = path.join(pkgRoot, "skills");
  if (fs.existsSync(skillsRoot) && fs.statSync(skillsRoot).isDirectory()) {
    for (const entry of await fsp.readdir(skillsRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const skillDir = path.join(skillsRoot, entry.name);
      if (!fs.existsSync(path.join(skillDir, "SKILL.md"))) continue;
      const validated = await helperValidateSkill(deps, skillDir);
      skills.push({ name: validated.name, dir: skillDir });
    }
  }
  const agentRel = path.relative(pkgRoot, agentPath).replace(/\\/g, "/");
  return { manifest, agentPath, agentRel, agentContent, skills, packageRoot: pkgRoot };
}

function manifestMetadata(manifest: Record<string, unknown>, agentDescription: string): {
  displayName?: string;
  description: string;
  profession?: string;
  quickPrompts: string[];
  defaultInitPrompt?: string;
  version?: string;
  avatarRel?: string;
} {
  const displayName = localized(manifest.displayName);
  const description = localized(manifest.displayDescription) ?? localized(manifest.description) ?? agentDescription;
  const profession = localized(manifest.profession);
  const quickPrompts = localizedList(manifest.quickPrompts);
  const defaultInitPrompt = localized(manifest.defaultInitPrompt);
  const version = asString(manifest.version);
  const avatarRel = asString(manifest.avatar);
  return {
    ...(displayName ? { displayName } : {}),
    description,
    ...(profession ? { profession } : {}),
    quickPrompts,
    ...(defaultInitPrompt ? { defaultInitPrompt } : {}),
    ...(version ? { version } : {}),
    ...(avatarRel ? { avatarRel } : {}),
  };
}

function buildBareExpertManifest(name: string, description: string): Record<string, unknown> {
  return {
    name,
    expertType: "agent",
    agentName: name,
    version: "1.0.0",
    description,
    agents: [`./agents/${name}.md`],
  };
}

async function installExpert(deps: CapabilitiesDeps, sourcePath: string, overwrite: boolean): Promise<CapabilityMutationResult> {
  const dirs = capabilityDirs(deps);
  const before = await mintBase(deps);
  return withTransaction(deps, async (txn) => {
    const kind = await detectInputKind(sourcePath);
    let base = sourcePath;
    if (kind === "zip") {
      const extracted = await stageExtractedZip(txn, sourcePath);
      const wrapper = await locateRootWithMarker(extracted, (dir) =>
        fs.existsSync(path.join(dir, ".codebuddy-plugin", "plugin.json")) ||
        fs.existsSync(path.join(dir, "plugin.json")) ||
        fs.readdirSync(dir).some((f) => f.toLowerCase().endsWith(".md")),
      );
      base = wrapper ?? extracted;
    }
    const parsed = await parseExpertPackage(deps, base, true);
    let manifest: Record<string, unknown>;
    let agentContent: string;
    let agentName: string;
    let agentDescription: string;
    let packageSourceRoot: string | null = null;
    let packageSkills: Array<{ name: string; dir: string }> = [];
    let canonicalAgentRel = "";
    if ("bare" in parsed) {
      manifest = buildBareExpertManifest(parsed.bare.name, parsed.bare.description);
      agentContent = parsed.bare.content;
      agentName = parsed.bare.name;
      agentDescription = parsed.bare.description;
    } else {
      const validated = await helperValidateAgent(deps, parsed.agentPath, parsed.agentContent);
      agentName = validated.name;
      agentDescription = validated.description;
      manifest = parsed.manifest;
      agentContent = parsed.agentContent;
      packageSourceRoot = parsed.packageRoot;
      packageSkills = parsed.skills;
      canonicalAgentRel = parsed.agentRel;
    }
    const metadata = manifestMetadata(manifest, agentDescription);
    const existingExpert = before.experts.find((expert) => expert.managed && expert.name === agentName);
    if (existingExpert && !overwrite) throw new CapabilityConflictError("expert", agentName, existingExpert.filePath);
    for (const skill of packageSkills) {
      const existingSkill = before.skills.find((item) => item.managed && item.name === skill.name);
      if (existingSkill && !overwrite) throw new CapabilityConflictError("skill", skill.name, existingSkill.filePath);
    }
    const id = sanitizeDirName(asString(manifest.name) ?? agentName);
    const packageDirName = id;
    const finalPackageDir = path.join(dirs.expertsDir, packageDirName);
    const { meta } = await readMeta(deps, true);
    const conflictingOwners = Object.entries(meta.experts).filter(
      ([name, entry]) => name !== agentName && entry.packageDir === packageDirName,
    );
    if (conflictingOwners.length > 0 && !overwrite) {
      throw new CapabilityConflictError("expert", agentName, finalPackageDir);
    }
    const removedExpertNames = new Set<string>();
    for (const [oldName] of conflictingOwners) {
      const oldExpert = before.experts.find((item) => item.name === oldName);
      const oldMaterialized = oldExpert?.filePath || path.join(dirs.agentsDir, `${sanitizeDirName(oldName)}.md`);
      await txn.remove(oldMaterialized);
      removedExpertNames.add(oldName);
    }
    const agentRel = canonicalAgentRel || `agents/${sanitizeDirName(agentName)}.md`;
    const materialized = rewritePackageReferences(agentContent, packageSourceRoot ?? base, finalPackageDir);

    // Stage canonical package.
    const stagedPackage = await txn.stageDir("expert-package");
    if (packageSourceRoot) {
      await copyTreeSafe(packageSourceRoot, stagedPackage);
    } else {
      await fsp.mkdir(path.join(stagedPackage, ".codebuddy-plugin"), { recursive: true });
      await fsp.mkdir(path.join(stagedPackage, "agents"), { recursive: true });
      await fsp.writeFile(path.join(stagedPackage, ".codebuddy-plugin", "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
      await fsp.writeFile(path.join(stagedPackage, agentRel), agentContent);
    }
    // Re-write materialized agent inside the canonical package? Keep original canonical agent; materialize separately.
    const stagedAgent = path.join(txn.root, "stage", `materialized-${crypto.randomUUID()}.md`);
    await fsp.mkdir(path.dirname(stagedAgent), { recursive: true });
    await fsp.writeFile(stagedAgent, materialized, "utf-8");

    // Stage owned skills.
    const stagedSkills: Array<{ name: string; staged: string; target: string }> = [];
    for (const skill of packageSkills) {
      const staged = await txn.stageDir(`skill-${crypto.randomUUID()}`);
      await copyTreeSafe(skill.dir, staged);
      const existing = before.skills.find((item) => item.managed && item.name === skill.name);
      const target = existing?.dir ?? path.join(dirs.skillsDir, sanitizeDirName(skill.name));
      stagedSkills.push({ name: skill.name, staged, target });
    }

    // Avatar copy into userData assets.
    let avatarFile: string | undefined;
    if (metadata.avatarRel && packageSourceRoot) {
      const candidate = path.resolve(packageSourceRoot, metadata.avatarRel);
      if (isWithin(packageSourceRoot, candidate) && fs.existsSync(candidate)) {
        const ext = path.extname(candidate).toLowerCase();
        if ([".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) {
          avatarFile = `${id}${ext}`;
          const stagedAvatar = path.join(txn.root, "stage", `avatar-${crypto.randomUUID()}${ext}`);
          await fsp.mkdir(path.dirname(stagedAvatar), { recursive: true });
          await fsp.copyFile(candidate, stagedAvatar);
          await txn.moveInOverwrite(path.join(dirs.assetsDir, avatarFile), stagedAvatar);
        }
      }
    }

    await txn.moveInOverwrite(finalPackageDir, stagedPackage);
    await txn.moveInOverwrite(path.join(dirs.agentsDir, `${sanitizeDirName(agentName)}.md`), stagedAgent);
    for (const skill of stagedSkills) await txn.moveInOverwrite(skill.target, skill.staged);

    // Remove previous owned skills/package that the new package no longer carries.
    const previous = meta.experts[agentName];
    const oldOwnedSkills = new Set<string>([
      ...(previous?.ownedSkills ?? []),
      ...conflictingOwners.flatMap(([oldName]) => meta.experts[oldName]?.ownedSkills ?? []),
    ]);
    for (const oldName of removedExpertNames) delete meta.experts[oldName];
    if (previous?.packageDir && previous.packageDir !== packageDirName) {
      await txn.remove(path.join(dirs.expertsDir, previous.packageDir));
    }
    for (const oldSkill of oldOwnedSkills) {
      if (stagedSkills.some((skill) => skill.name === oldSkill)) continue;
      if (isSkillOwnedElsewhere(meta, oldSkill, { expertName: agentName })) continue;
      const oldAsset = before.skills.find((item) => item.managed && item.name === oldSkill);
      if (oldAsset) await txn.remove(oldAsset.dir);
      delete meta.skills[oldSkill];
    }
    meta.experts[agentName] = {
      id,
      packageDir: packageDirName,
      source: packageSourceRoot ? "imported" : "local",
      installedAt: previous?.installedAt ?? Date.now(),
      ...(metadata.version ? { version: metadata.version } : {}),
      ...(metadata.displayName ? { displayName: metadata.displayName } : {}),
      ...(metadata.profession ? { profession: metadata.profession } : {}),
      quickPrompts: metadata.quickPrompts,
      ...(metadata.defaultInitPrompt ? { defaultInitPrompt: metadata.defaultInitPrompt } : {}),
      ...(avatarFile ? { avatar: avatarFile } : {}),
      ownedSkills: stagedSkills.map((skill) => skill.name),
      agentFile: agentRel,
    };
    for (const skill of stagedSkills) {
      meta.skills[skill.name] = { source: `expert:${id}`, installedAt: Date.now(), updatedAt: Date.now() };
    }
    await txn.writeFile(metaPath(deps), serializeMeta(meta));
    return finalizeMutation(deps, "reload");
  });
}

function isSkillOwnedElsewhere(
  meta: CapabilityMeta,
  skillName: string,
  exclude?: { expertName?: string; connectorName?: string },
): boolean {
  for (const [name, expert] of Object.entries(meta.experts)) {
    if (name === exclude?.expertName) continue;
    if (expert.ownedSkills?.includes(skillName)) return true;
  }
  for (const [name, connector] of Object.entries(meta.connectors)) {
    if (name === exclude?.connectorName) continue;
    if (connector.ownedSkills?.includes(skillName)) return true;
  }
  return false;
}

interface ConnectorPackageInfo {
  id: string;
  displayName?: string;
  description?: string;
  authNote?: string;
  servers: Record<string, Record<string, unknown>>;
  skills: Array<{ name: string; dir: string }>;
  packageRoot: string | null;
}

function resolveConnectorPackageConfig(
  manifest: Record<string, unknown>,
  mcpConfig: Record<string, unknown>,
  finalPackageDir: string,
  dataDir: string,
  id: string,
): ConnectorPackageInfo {
  const allowedTopLevel = new Set(["$schema", "mcpServers"]);
  for (const key of Object.keys(mcpConfig)) {
    if (!allowedTopLevel.has(key)) throw new Error(t("连接器包 mcp.json 含未知顶层字段：{key}", { key: key }));
  }
  if (!isRecord(mcpConfig.mcpServers)) throw new Error(t("连接器包 mcp.json 缺少 mcpServers"));
  const servers: Record<string, Record<string, unknown>> = {};
  const replaceAll = (value: string): string =>
    value
      .replaceAll("${PLUGIN_ROOT}", finalPackageDir)
      .replaceAll("${PLUGIN_DATA}", dataDir)
      .replaceAll("${CLAUDE_PLUGIN_ROOT}", finalPackageDir);
  for (const [name, raw] of Object.entries(mcpConfig.mcpServers)) {
    if (!isRecord(raw)) throw new Error(t("连接器「{name}」配置必须是对象", { name: name }));
    const config: Record<string, unknown> = { ...raw };
    for (const key of ["command", "cwd", "url"] as const) {
      if (typeof config[key] === "string") config[key] = replaceAll(config[key] as string);
    }
    if (Array.isArray(config.args)) config.args = config.args.map((arg) => (typeof arg === "string" ? replaceAll(arg) : arg));
    for (const field of ["env", "headers"] as const) {
      if (isRecord(config[field])) {
        const next: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(config[field] as Record<string, unknown>)) {
          next[k] = typeof v === "string" ? replaceAll(v) : v;
        }
        config[field] = next;
      }
    }
    if (typeof config.cwd === "string" && !path.isAbsolute(config.cwd)) {
      config.cwd = path.resolve(finalPackageDir, config.cwd);
    }
    if (typeof config.command === "string" && /^\.\.?[\\/]/.test(config.command)) {
      config.command = path.resolve(finalPackageDir, config.command);
    }
    const error = validateConnectorEntry(name, config);
    if (error) throw new Error(error);
    servers[name] = config;
  }
  const extension = isRecord(manifest.extensions) && isRecord(manifest.extensions["ai.workbuddy"])
    ? manifest.extensions["ai.workbuddy"]
    : undefined;
  const display = extension && isRecord(extension.display) ? extension.display : undefined;
  const displayName = display ? localized(display.name) ?? localized(display.name_zh) ?? localized(display.name_en) : undefined;
  const description =
    (display ? localized(display.description) ?? localized(display.description_zh) ?? localized(display.description_en) : undefined) ??
    localized(manifest.description);
  const auth = extension && isRecord(extension.auth) ? extension.auth : undefined;
  const authMode = auth ? asString(auth.mode) : undefined;
  const authNote =
    authMode === "server-side"
      ? t("此连接器包声明了服务端授权，本地无法完成云端授权；请在编辑中填写所需的 headers/env/Token 后再启用。")
      : undefined;
  return {
    id,
    ...(displayName ? { displayName } : {}),
    ...(description ? { description } : {}),
    ...(authNote ? { authNote } : {}),
    servers,
    skills: [],
    packageRoot: null,
  };
}

async function parseConnectorSource(
  deps: CapabilitiesDeps,
  txn: CapabilityTransaction,
  sourcePath: string,
): Promise<{ configs: Record<string, Record<string, unknown>>; plugin: ConnectorPackageInfo | null; packageSourceRoot: string | null; pluginManifest: Record<string, unknown> | null }> {
  const stat = await fsp.stat(sourcePath);
  if (stat.isFile() && path.extname(sourcePath).toLowerCase() === ".json") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await fsp.readFile(sourcePath, "utf-8"));
    } catch (err) {
      throw new Error(t("JSON 无法解析：{value}", { value: err instanceof Error ? err.message : String(err) }));
    }
    if (!isRecord(parsed)) throw new Error(t("连接器配置必须是 JSON 对象"));
    const serversRaw = isRecord(parsed.mcpServers) ? parsed.mcpServers : parsed;
    const servers: Record<string, Record<string, unknown>> = {};
    for (const [name, value] of Object.entries(serversRaw)) {
      if (!isRecord(value)) throw new Error(t("连接器「{name}」配置必须是对象", { name: name }));
      const error = validateConnectorEntry(name, value);
      if (error) throw new Error(error);
      servers[name] = { ...value };
    }
    if (Object.keys(servers).length === 0) throw new Error(t("文件中没有可导入的 mcpServers"));
    return { configs: servers, plugin: null, packageSourceRoot: null, pluginManifest: null };
  }
  const kind = stat.isDirectory() ? "dir" : path.extname(sourcePath).toLowerCase() === ".zip" ? "zip" : "file";
  if (kind === "file") throw new Error(t("连接器导入需要文件夹、.zip 或 .json 配置文件"));
  const extracted = kind === "zip" ? await stageExtractedZip(txn, sourcePath) : normalizeSourceRoot(sourcePath);
  const pkgRoot = await locateRootWithMarker(
    extracted,
    (dir) => fs.existsSync(path.join(dir, ".codebuddy-plugin", "plugin.json")) || fs.existsSync(path.join(dir, "mcp.json")),
  );
  const root = pkgRoot ?? extracted;
  const pluginManifestPath = [path.join(root, ".codebuddy-plugin", "plugin.json"), path.join(root, "plugin.json")].find((p) => fs.existsSync(p));
  const mcpPath = path.join(root, "mcp.json");
  if (!fs.existsSync(mcpPath)) throw new Error(t("未找到 mcp.json"));
  let mcpConfig: unknown;
  try {
    mcpConfig = JSON.parse(await fsp.readFile(mcpPath, "utf-8"));
  } catch (err) {
    throw new Error(t("mcp.json 无法解析：{value}", { value: err instanceof Error ? err.message : String(err) }));
  }
  if (!isRecord(mcpConfig)) throw new Error(t("mcp.json 必须是 JSON 对象"));
  if (pluginManifestPath) {
    let manifest: unknown;
    try {
      manifest = JSON.parse(await fsp.readFile(pluginManifestPath, "utf-8"));
    } catch (err) {
      throw new Error(t("plugin.json 无法解析：{value}", { value: err instanceof Error ? err.message : String(err) }));
    }
    if (!isRecord(manifest)) throw new Error(t("plugin.json 必须是 JSON 对象"));
    const id = sanitizeDirName(asString(manifest.name) ?? path.basename(root));
    const finalPackageDir = path.join(deps.userDataDir, PACKAGES_DIR, `connector-${id}`);
    const dataDir = path.join(deps.userDataDir, DATA_DIR, id);
    await fsp.mkdir(dataDir, { recursive: true });
    const plugin = resolveConnectorPackageConfig(manifest, mcpConfig, finalPackageDir, dataDir, id);
    // Validate and collect carried skills.
    const skillsRoot = path.join(root, "skills");
    if (fs.existsSync(skillsRoot) && fs.statSync(skillsRoot).isDirectory()) {
      for (const entry of await fsp.readdir(skillsRoot, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue;
        const skillDir = path.join(skillsRoot, entry.name);
        if (!fs.existsSync(path.join(skillDir, "SKILL.md"))) continue;
        const validated = await helperValidateSkill(deps, skillDir);
        plugin.skills.push({ name: validated.name, dir: skillDir });
      }
    }
    return { configs: plugin.servers, plugin, packageSourceRoot: root, pluginManifest: manifest };
  }
  // Raw mcp.json folder.
  const allowedTopLevel = new Set(["$schema", "mcpServers"]);
  for (const key of Object.keys(mcpConfig)) {
    if (!allowedTopLevel.has(key)) throw new Error(t("mcp.json 含未知顶层字段：{key}", { key: key }));
  }
  if (!isRecord(mcpConfig.mcpServers)) throw new Error(t("mcp.json 缺少 mcpServers"));
  const servers: Record<string, Record<string, unknown>> = {};
  for (const [name, value] of Object.entries(mcpConfig.mcpServers)) {
    if (!isRecord(value)) throw new Error(t("连接器「{name}」配置必须是对象", { name: name }));
    const error = validateConnectorEntry(name, value);
    if (error) throw new Error(error);
    servers[name] = { ...value };
  }
  if (Object.keys(servers).length === 0) throw new Error(t("mcp.json 中没有可导入的 mcpServers"));
  return { configs: servers, plugin: null, packageSourceRoot: null, pluginManifest: null };
}

async function installConnector(deps: CapabilitiesDeps, sourcePath: string, overwrite: boolean): Promise<CapabilityMutationResult> {
  const dirs = capabilityDirs(deps);
  const before = await mintBase(deps);
  return withTransaction(deps, async (txn) => {
    const parsed = await parseConnectorSource(deps, txn, sourcePath);
    const rawConfig = await readMcpConfigFile(deps);
    const existingServers = mcpServersOf(rawConfig);
    for (const name of Object.keys(parsed.configs)) {
      const collision =
        Object.hasOwn(existingServers, name) || before.connectors.some((connector) => connector.name === name);
      if (collision && !overwrite) {
        const existingPath = before.connectors.find((connector) => connector.name === name)?.source;
        throw new CapabilityConflictError("connector", name, existingPath);
      }
    }
    for (const skill of parsed.plugin?.skills ?? []) {
      const existingSkill = before.skills.find((item) => item.managed && item.name === skill.name);
      if (existingSkill && !overwrite) throw new CapabilityConflictError("skill", skill.name, existingSkill.filePath);
    }

    const importedServers: Record<string, Record<string, unknown>> = {};
    for (const [name, config] of Object.entries(parsed.configs)) {
      importedServers[name] = { ...config, enabled: false };
      delete importedServers[name].__proto__;
    }
    const mergedServers = { ...existingServers, ...importedServers };
    const nextConfig = setMcpServers(rawConfig, mergedServers);
    // Imported servers start disabled: clear any force-enable entry.
    const enabledServers = asStringArray(nextConfig.enabledServers).filter((name) => !Object.hasOwn(importedServers, name));
    if (enabledServers.length > 0) nextConfig.enabledServers = enabledServers;
    else delete nextConfig.enabledServers;

    // Stage plugin package for connectors that ship files/skills.
    const plugin = parsed.plugin;
    let finalPackageDir: string | null = null;
    const stagedSkills: Array<{ name: string; staged: string; target: string }> = [];
    for (const skill of plugin?.skills ?? []) {
      const staged = await txn.stageDir(`skill-${crypto.randomUUID()}`);
      await copyTreeSafe(skill.dir, staged);
      const existing = before.skills.find((item) => item.managed && item.name === skill.name);
      const target = existing?.dir ?? path.join(dirs.skillsDir, sanitizeDirName(skill.name));
      stagedSkills.push({ name: skill.name, staged, target });
    }
    if (plugin && parsed.packageSourceRoot) {
      finalPackageDir = path.join(deps.userDataDir, PACKAGES_DIR, `connector-${plugin.id}`);
      const stagedPackage = await txn.stageDir("connector-package");
      // Copy package contents except skills (installed separately to agentDir/skills).
      const entries = await fsp.readdir(parsed.packageSourceRoot, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === "skills") continue;
        const src = path.join(parsed.packageSourceRoot, entry.name);
        const dst = path.join(stagedPackage, entry.name);
        const stat = await fsp.lstat(src);
        if (stat.isSymbolicLink()) throw new Error(t("连接器包不支持符号链接"));
        if (stat.isDirectory()) await copyTreeSafe(src, dst);
        else await fsp.copyFile(src, dst);
      }
      await fsp.mkdir(path.dirname(finalPackageDir), { recursive: true });
      await txn.moveInOverwrite(finalPackageDir, stagedPackage);
    }

    await txn.writeFile(dirs.mcpConfigPath, `${JSON.stringify(nextConfig, null, 2)}\n`);
    for (const skill of stagedSkills) await txn.moveInOverwrite(skill.target, skill.staged);

    const { meta } = await readMeta(deps, true);
    const overwrittenNames = new Set(Object.keys(importedServers));
    const newOwnedSkills = new Set(stagedSkills.map((skill) => skill.name));
    const oldOwnedSkills = new Set<string>();
    const oldPluginIds = new Set<string>();
    for (const name of overwrittenNames) {
      const existingMeta = meta.connectors[name];
      for (const skillName of existingMeta?.ownedSkills ?? []) oldOwnedSkills.add(skillName);
      if (existingMeta?.pluginName) oldPluginIds.add(existingMeta.pluginName);
    }
    for (const skillName of oldOwnedSkills) {
      if (newOwnedSkills.has(skillName)) continue;
      const ownedElsewhere =
        Object.values(meta.experts).some((expert) => expert.ownedSkills?.includes(skillName)) ||
        Object.entries(meta.connectors).some(
          ([connectorName, connector]) =>
            !overwrittenNames.has(connectorName) && connector.ownedSkills?.includes(skillName),
        );
      if (ownedElsewhere) continue;
      const oldSkill = before.skills.find((item) => item.managed && item.name === skillName);
      if (oldSkill) await txn.remove(oldSkill.dir);
      delete meta.skills[skillName];
    }
    for (const [name] of Object.entries(importedServers)) {
      const existingMeta = meta.connectors[name];
      const owned = plugin ? stagedSkills.map((skill) => skill.name) : [];
      meta.connectors[name] = {
        ...unknownFields(existingMeta ?? {}, CONNECTOR_KNOWN_FIELDS),
        ...(plugin?.description ? { description: plugin.description } : existingMeta?.description ? { description: existingMeta.description } : {}),
        source: plugin ? "plugin" : "imported",
        installedAt: existingMeta?.installedAt ?? Date.now(),
        ownedSkills: owned,
        ...(plugin?.authNote ? { authNote: plugin.authNote } : {}),
        ...(plugin?.id ? { pluginName: plugin.id } : {}),
        ...(existingMeta?.tools !== undefined ? { tools: existingMeta.tools } : {}),
        ...(existingMeta?.toolsUpdatedAt !== undefined ? { toolsUpdatedAt: existingMeta.toolsUpdatedAt } : {}),
        ...(existingMeta?.toolNames !== undefined ? { toolNames: existingMeta.toolNames } : {}),
      };
    }
    for (const oldPluginId of oldPluginIds) {
      if (plugin?.id === oldPluginId) continue;
      if (Object.values(meta.connectors).some((connector) => connector.pluginName === oldPluginId)) continue;
      await txn.remove(path.join(deps.userDataDir, PACKAGES_DIR, `connector-${oldPluginId}`));
    }
    for (const skill of stagedSkills) {
      meta.skills[skill.name] = { source: `connector:${plugin?.id ?? "import"}`, installedAt: Date.now(), updatedAt: Date.now() };
    }
    await txn.writeFile(metaPath(deps), serializeMeta(meta));
    return finalizeMutation(deps, "restart");
  });
}

export async function saveCapability(deps: CapabilitiesDeps, input: SaveCapabilityInput): Promise<CapabilityMutationResult> {
  return serializeCapabilityMutation(async () => {
    await ensureCapabilityDirs(deps);
    if (input.kind === "skill") return saveSkill(deps, input);
    if (input.kind === "expert") return saveExpert(deps, input);
    return saveConnector(deps, input);
  });
}

async function saveSkill(deps: CapabilitiesDeps, input: SaveCapabilityInput): Promise<CapabilityMutationResult> {
  const dirs = capabilityDirs(deps);
  const content = input.content ?? "";
  const before = await mintBase(deps);
  return withTransaction(deps, async (txn) => {
    const stage = await txn.stageDir("skill-edit");
    await fsp.writeFile(path.join(stage, "SKILL.md"), content, "utf-8");
    const validated = await helperValidateSkill(deps, stage);
    if (input.name && validated.name !== input.name) {
      throw new Error(t("不能修改技能名称（原名称：{name}，新名称：{value}）", { name: input.name, value: validated.name }));
    }
    const existing = before.skills.find((skill) => skill.managed && skill.name === validated.name);
    if (input.name) {
      if (!existing) throw new Error(t("未找到可编辑的技能「{name}」", { name: input.name }));
      const targetFile = path.join(existing.dir, "SKILL.md");
      const stagedFile = path.join(txn.root, "files", `${crypto.randomUUID()}`);
      await fsp.mkdir(path.dirname(stagedFile), { recursive: true });
      await fsp.writeFile(stagedFile, content, "utf-8");
      await txn.moveInOverwrite(targetFile, stagedFile);
    } else {
      if (existing) throw new CapabilityConflictError("skill", validated.name, existing.filePath);
      const targetDir = path.join(dirs.skillsDir, sanitizeDirName(validated.name));
      if (fs.existsSync(targetDir)) throw new CapabilityConflictError("skill", validated.name, targetDir);
      await txn.moveInOverwrite(targetDir, stage);
    }
    const { meta } = await readMeta(deps, true);
    const prev = meta.skills[validated.name];
    meta.skills[validated.name] = {
      source: prev?.source ?? "local",
      installedAt: prev?.installedAt ?? Date.now(),
      updatedAt: Date.now(),
    };
    await txn.writeFile(metaPath(deps), serializeMeta(meta));
    return finalizeMutation(deps, "reload");
  });
}

async function saveExpert(deps: CapabilitiesDeps, input: SaveCapabilityInput): Promise<CapabilityMutationResult> {
  const dirs = capabilityDirs(deps);
  const content = input.content ?? "";
  const before = await mintBase(deps);
  return withTransaction(deps, async (txn) => {
    const validated = await helperValidateAgent(deps, path.join(dirs.agentsDir, `${input.name ?? "new"}.md`), content);
    if (input.name && validated.name !== input.name) {
      throw new Error(t("不能修改专家名称（原名称：{name}，新名称：{value}）", { name: input.name, value: validated.name }));
    }
    const existingExpert = before.experts.find((expert) => expert.managed && expert.name === validated.name);
    if (input.name) {
      if (!existingExpert) throw new Error(t("未找到可编辑的专家「{name}」", { name: input.name }));
      const { meta } = await readMeta(deps, true);
      const metaExpert = meta.experts[validated.name];
      if (!metaExpert?.packageDir || !metaExpert.agentFile) {
        await txn.writeFile(existingExpert.filePath, content);
        return finalizeMutation(deps, "reload");
      }
      const packageDir = path.join(dirs.expertsDir, metaExpert.packageDir);
      const canonicalPath = path.join(packageDir, metaExpert.agentFile);
      const stagedFile = path.join(txn.root, "files", `${crypto.randomUUID()}`);
      await fsp.mkdir(path.dirname(stagedFile), { recursive: true });
      await fsp.writeFile(stagedFile, content, "utf-8");
      await txn.moveInOverwrite(canonicalPath, stagedFile);
      const materialized = rewritePackageReferences(content, packageDir, packageDir);
      await txn.writeFile(existingExpert.filePath, materialized);
      await txn.writeFile(metaPath(deps), serializeMeta(meta));
    } else {
      if (existingExpert) throw new CapabilityConflictError("expert", validated.name, existingExpert.filePath);
      const conflictingBundled = before.experts.find((expert) => !expert.managed && expert.name === validated.name);
      if (conflictingBundled) throw new CapabilityConflictError("expert", validated.name, conflictingBundled.filePath);
      const id = sanitizeDirName(validated.name);
      const manifest = buildBareExpertManifest(validated.name, validated.description);
      const stagedPackage = await txn.stageDir("expert-package");
      await fsp.mkdir(path.join(stagedPackage, ".codebuddy-plugin"), { recursive: true });
      await fsp.mkdir(path.join(stagedPackage, "agents"), { recursive: true });
      await fsp.writeFile(path.join(stagedPackage, ".codebuddy-plugin", "plugin.json"), `${JSON.stringify(manifest, null, 2)}\n`);
      await fsp.writeFile(path.join(stagedPackage, "agents", `${id}.md`), content, "utf-8");
      const stagedAgent = path.join(txn.root, "stage", `materialized-${crypto.randomUUID()}.md`);
      await fsp.mkdir(path.dirname(stagedAgent), { recursive: true });
      await fsp.writeFile(stagedAgent, content, "utf-8");
      const packageDir = path.join(dirs.expertsDir, id);
      if (fs.existsSync(packageDir)) throw new CapabilityConflictError("expert", validated.name, packageDir);
      await txn.moveInOverwrite(packageDir, stagedPackage);
      await txn.moveInOverwrite(path.join(dirs.agentsDir, `${id}.md`), stagedAgent);
      const { meta } = await readMeta(deps, true);
      meta.experts[validated.name] = {
        id,
        packageDir: id,
        source: "local",
        installedAt: Date.now(),
        quickPrompts: [],
        ownedSkills: [],
        agentFile: `agents/${id}.md`,
      };
      await txn.writeFile(metaPath(deps), serializeMeta(meta));
    }
    return finalizeMutation(deps, "reload");
  });
}

async function saveConnector(deps: CapabilitiesDeps, input: SaveCapabilityInput): Promise<CapabilityMutationResult> {
  const dirs = capabilityDirs(deps);
  const name = (input.name ?? "").trim();
  if (!name) throw new Error(t("连接器名称不能为空"));
  const config = isRecord(input.config) ? { ...input.config } : {};
  const nameError = validateServerName(name);
  if (nameError) throw new Error(nameError);
  const before = await mintBase(deps);
  return withTransaction(deps, async (txn) => {
    const validation = await deps.runHelper({
      action: "validate-connector",
      name,
      config,
      cwd: deps.cwd,
      agentDir: deps.agentDir,
    }).catch((err: unknown) => ({ ok: false, error: err instanceof Error ? err.message : String(err) }));
    if (validation.ok !== true) throw new Error(asString(validation.error) ?? t("连接器配置无效"));
    const raw = await readMcpConfigFile(deps);
    const servers = mcpServersOf(raw);
    const isEdit = !!input.name && Object.hasOwn(servers, name);
    if (!isEdit) {
      const conflict = Object.hasOwn(servers, name) || before.connectors.some((item) => item.name === name);
      if (conflict) throw new CapabilityConflictError("connector", name, before.connectors.find((item) => item.name === name)?.source);
    }
    const enabled = input.enabled ?? (isEdit ? servers[name]?.enabled !== false : true);
    const preserved: Record<string, unknown> = {};
    if (isEdit) {
      for (const [key, value] of Object.entries(servers[name])) {
        if (!MANAGED_CONNECTOR_FIELDS.has(key)) preserved[key] = value;
      }
    }
    const nextEntry: Record<string, unknown> = { ...preserved, ...config, enabled };
    delete nextEntry.__proto__;
    const nextServers = { ...servers, [name]: nextEntry };
    const nextConfig = setMcpServers(raw, nextServers);
    const disabled = new Set(asStringArray(nextConfig.disabledServers));
    const forceEnabled = new Set(asStringArray(nextConfig.enabledServers));
    if (enabled) {
      disabled.delete(name);
      forceEnabled.delete(name);
    } else {
      disabled.add(name);
      forceEnabled.delete(name);
    }
    if (disabled.size > 0) nextConfig.disabledServers = [...disabled].sort();
    else delete nextConfig.disabledServers;
    if (forceEnabled.size > 0) nextConfig.enabledServers = [...forceEnabled].sort();
    else delete nextConfig.enabledServers;
    await txn.writeFile(dirs.mcpConfigPath, `${JSON.stringify(nextConfig, null, 2)}\n`);
    const { meta } = await readMeta(deps, true);
    const prev = meta.connectors[name];
    meta.connectors[name] = {
      ...unknownFields(prev ?? {}, CONNECTOR_KNOWN_FIELDS),
      ...(input.description?.trim() || prev?.description ? { description: input.description?.trim() || prev?.description } : {}),
      source: prev?.source ?? "custom",
      installedAt: prev?.installedAt ?? Date.now(),
      ...(prev?.ownedSkills ? { ownedSkills: prev.ownedSkills } : {}),
      ...(prev?.authNote ? { authNote: prev.authNote } : {}),
      ...(prev?.pluginName ? { pluginName: prev.pluginName } : {}),
      ...(prev?.tools !== undefined ? { tools: prev.tools } : {}),
      ...(prev?.toolsUpdatedAt !== undefined ? { toolsUpdatedAt: prev.toolsUpdatedAt } : {}),
      ...(prev?.toolNames !== undefined ? { toolNames: prev.toolNames } : {}),
    };
    await txn.writeFile(metaPath(deps), serializeMeta(meta));
    return finalizeMutation(deps, "restart");
  });
}

export async function toggleCapability(deps: CapabilitiesDeps, input: ToggleCapabilityInput): Promise<CapabilityMutationResult> {
  return serializeCapabilityMutation(async () => {
    await ensureCapabilityDirs(deps);
    if (input.kind === "skill") {
      const payload = await helperList(deps);
      const global = isRecord(payload.settings) && isRecord(payload.settings.global) ? payload.settings.global : {};
      const changes: OmpSettingChange[] = [];
      if (input.enabled !== undefined) {
        const disabled = new Set(asStringArray(global.disabledExtensions));
        const enabledList = new Set(asStringArray(global.enabledExtensions));
        const id = `skill:${input.name}`;
        if (input.enabled) {
          disabled.delete(id);
          enabledList.delete(id);
        } else {
          disabled.add(id);
          enabledList.delete(id);
        }
        changes.push({ key: "disabledExtensions", value: [...disabled].sort() });
        changes.push({ key: "enabledExtensions", value: [...enabledList].sort() });
      }
      if (input.manualOnly !== undefined) {
        const manual = new Set(asStringArray(global.manualSkills));
        if (input.manualOnly) manual.add(input.name);
        else manual.delete(input.name);
        changes.push({ key: "skills.manualSkills", value: [...manual].sort() });
      }
      if (changes.length > 0) await deps.applyOmpSettings(changes);
      return finalizeMutation(deps, "reload");
    }
    if (input.kind === "expert") {
      if (input.enabled === undefined) throw new Error(t("专家仅支持启用/停用"));
      const payload = await helperList(deps);
      const global = isRecord(payload.settings) && isRecord(payload.settings.global) ? payload.settings.global : {};
      const disabled = new Set(asStringArray(global.disabledAgents));
      if (input.enabled) disabled.delete(input.name);
      else disabled.add(input.name);
      await deps.applyOmpSettings([{ key: "task.disabledAgents", value: [...disabled].sort() }]);
      return finalizeMutation(deps, "reload");
    }
    if (input.enabled === undefined) throw new Error(t("连接器仅支持启用/停用"));
    const dirs = capabilityDirs(deps);
    return withTransaction(deps, async (txn) => {
      const raw = await readMcpConfigFile(deps);
      const servers = mcpServersOf(raw);
      const disabled = new Set(asStringArray(raw.disabledServers));
      const forceEnabled = new Set(asStringArray(raw.enabledServers));
      const userEntry = servers[input.name];
      if (input.enabled) {
        disabled.delete(input.name);
        forceEnabled.delete(input.name);
        if (userEntry) servers[input.name] = { ...userEntry, enabled: true };
        else forceEnabled.add(input.name);
      } else {
        disabled.add(input.name);
        forceEnabled.delete(input.name);
        if (userEntry) servers[input.name] = { ...userEntry, enabled: false };
      }
      let next = setMcpServers(raw, servers);
      if (disabled.size > 0) next.disabledServers = [...disabled].sort();
      else delete next.disabledServers;
      if (forceEnabled.size > 0) next.enabledServers = [...forceEnabled].sort();
      else delete next.enabledServers;
      await txn.writeFile(dirs.mcpConfigPath, `${JSON.stringify(next, null, 2)}\n`);
      return finalizeMutation(deps, "restart");
    });
  });
}

export async function removeCapability(deps: CapabilitiesDeps, input: RemoveCapabilityInput): Promise<CapabilityMutationResult> {
  return serializeCapabilityMutation(async () => {
    await ensureCapabilityDirs(deps);
    const before = await mintBase(deps);
    const dirs = capabilityDirs(deps);
    if (input.kind === "skill") {
      const skill = before.skills.find((item) => item.managed && item.name === input.name);
      if (!skill) throw new Error(t("未找到可删除的技能「{name}」（只读来源不支持删除）", { name: input.name }));
      await withTransaction(deps, async (txn) => {
        await txn.remove(skill.dir);
        const { meta } = await readMeta(deps, true);
        delete meta.skills[input.name];
        await txn.writeFile(metaPath(deps), serializeMeta(meta));
      });
      await cleanupSkillSettings(deps, input.name);
      return finalizeMutation(deps, "reload");
    }
    if (input.kind === "expert") {
      const expert = before.experts.find((item) => item.managed && item.name === input.name);
      if (!expert) throw new Error(t("未找到可删除的专家「{name}」（只读来源不支持删除）", { name: input.name }));
      const { meta } = await readMeta(deps, true);
      const metaExpert = meta.experts[input.name];
      await withTransaction(deps, async (txn) => {
        if (expert.filePath) await txn.remove(expert.filePath);
        if (metaExpert?.packageDir) await txn.remove(path.join(dirs.expertsDir, metaExpert.packageDir));
        for (const skillName of metaExpert?.ownedSkills ?? []) {
          if (isSkillOwnedElsewhere(meta, skillName, { expertName: input.name })) continue;
          const skill = before.skills.find((item) => item.managed && item.name === skillName);
          if (skill) await txn.remove(skill.dir);
          delete meta.skills[skillName];
        }
        delete meta.experts[input.name];
        await txn.writeFile(metaPath(deps), serializeMeta(meta));
      });
      await cleanupExpertSettings(deps, input.name);
      return finalizeMutation(deps, "reload");
    }
    const dirsConnector = capabilityDirs(deps);
    const raw = await readMcpConfigFile(deps);
    const servers = mcpServersOf(raw);
    if (!Object.hasOwn(servers, input.name)) {
      throw new Error(t("只读来源的连接器「{name}」不能删除；可在列表中停用", { name: input.name }));
    }
    const { meta } = await readMeta(deps, true);
    const metaConnector = meta.connectors[input.name];
    await withTransaction(deps, async (txn) => {
      const nextServers = { ...servers };
      delete nextServers[input.name];
      const next = setMcpServers(raw, nextServers);
      const disabled = asStringArray(next.disabledServers).filter((name) => name !== input.name);
      const forceEnabled = asStringArray(next.enabledServers).filter((name) => name !== input.name);
      if (disabled.length > 0) next.disabledServers = disabled;
      else delete next.disabledServers;
      if (forceEnabled.length > 0) next.enabledServers = forceEnabled;
      else delete next.enabledServers;
      await txn.writeFile(dirsConnector.mcpConfigPath, `${JSON.stringify(next, null, 2)}\n`);
      for (const skillName of metaConnector?.ownedSkills ?? []) {
        if (isSkillOwnedElsewhere(meta, skillName, { connectorName: input.name })) continue;
        const skill = before.skills.find((item) => item.managed && item.name === skillName);
        if (skill) await txn.remove(skill.dir);
        delete meta.skills[skillName];
      }
      delete meta.connectors[input.name];
      await txn.writeFile(metaPath(deps), serializeMeta(meta));
    });
    return finalizeMutation(deps, "restart");
  });
}

async function cleanupSkillSettings(deps: CapabilitiesDeps, name: string): Promise<void> {
  try {
    const payload = await helperList(deps);
    const global = isRecord(payload.settings) && isRecord(payload.settings.global) ? payload.settings.global : {};
    const disabled = new Set(asStringArray(global.disabledExtensions));
    const manual = new Set(asStringArray(global.manualSkills));
    const changes: OmpSettingChange[] = [];
    if (disabled.delete(`skill:${name}`)) changes.push({ key: "disabledExtensions", value: [...disabled].sort() });
    if (manual.delete(name)) changes.push({ key: "skills.manualSkills", value: [...manual].sort() });
    if (changes.length > 0) await deps.applyOmpSettings(changes);
  } catch {
    /* cleanup must not fail deletion */
  }
}

async function cleanupExpertSettings(deps: CapabilitiesDeps, name: string): Promise<void> {
  try {
    const payload = await helperList(deps);
    const global = isRecord(payload.settings) && isRecord(payload.settings.global) ? payload.settings.global : {};
    const disabled = new Set(asStringArray(global.disabledAgents));
    if (disabled.delete(name)) {
      await deps.applyOmpSettings([{ key: "task.disabledAgents", value: [...disabled].sort() }]);
    }
  } catch {
    /* cleanup must not fail deletion */
  }
}

export async function testConnector(deps: CapabilitiesDeps, name: string): Promise<ConnectorTestResult> {
  const payload = await deps.runHelper({ action: "mcp-test", cwd: deps.cwd, agentDir: deps.agentDir, name });
  const result: ConnectorTestResult = {
    ok: payload.ok === true,
    tools: asRecordArray(payload.tools).map((tool) => ({
      name: asString(tool.name) ?? "",
      description: asString(tool.description) ?? "",
    })),
    ...(asString(payload.error) ? { error: asString(payload.error) } : {}),
    authRequired: payload.authRequired === true,
    durationMs: typeof payload.durationMs === "number" ? payload.durationMs : 0,
    testedAt: Date.now(),
  };
  if (result.ok) await cacheConnectorTools(deps, name, result.tools);
  return result;
}

/** Watch the managed capability locations and notify on external/own changes (debounced). */
export function startCapabilitiesWatcher(deps: CapabilitiesDeps, onChange: () => void): () => void {
  const watchers: fs.FSWatcher[] = [];
  let timer: NodeJS.Timeout | undefined;
  const relevant = (filename: string | null): boolean => {
    if (!filename) return true;
    const normalized = filename.replace(/\\/g, "/");
    if (normalized.startsWith(".ompbuddy-tmp")) return false;
    return (
      normalized === "mcp.json" ||
      normalized.startsWith("skills/") ||
      normalized.startsWith("agents/") ||
      normalized.startsWith("experts/") ||
      normalized === "skills" ||
      normalized === "agents" ||
      normalized === "experts"
    );
  };
  const fire = (): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      onChange();
    }, 300);
  };
  const attach = (target: string, options: fs.WatchOptions): void => {
    try {
      const watcher = fs.watch(target, options, (_event, filename) => {
        const name = typeof filename === "string" ? filename : filename ? filename.toString() : null;
        const normalized = (name ?? "").replace(/\\/g, "/");
        const matches =
          target === deps.agentDir
            ? relevant(name)
            : normalized === "capabilities.json" ||
              normalized.startsWith("capability-assets/") ||
              normalized === "capability-assets";
        if (matches) fire();
      });
      watcher.on("error", () => undefined);
      watchers.push(watcher);
    } catch {
      /* directory may not exist yet; watcher is best-effort */
    }
  };
  void ensureCapabilityDirs(deps).then(() => {
    attach(deps.agentDir, { recursive: true });
    attach(deps.userDataDir, { recursive: false });
  });
  return () => {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
    watchers.length = 0;
  };
}
