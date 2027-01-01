import * as fs from "node:fs";
import * as path from "node:path";
import { RESERVED_KERNEL_ENV } from "./omp/kernel";
import { isAppLanguage, t, type AppLanguage, type MessageKey } from "./i18n";
import { normalizeTheme, type ThemeId } from "./theme";

export const MODEL_INPUT_MODALITIES = ["text", "image", "audio", "video"] as const;
export const PROVIDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max", "persistent", "inherit"] as const;

function normalizeWorkspacePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || !path.isAbsolute(trimmed)) return null;
  return path.resolve(trimmed);
}

export function workspacePathKey(value: string): string {
  const normalized = path.resolve(value).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

export function sameWorkspacePath(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && workspacePathKey(a) === workspacePathKey(b);
}
export const PROVIDER_AUTH_MODES = ["apiKey", "none", "oauth"] as const;
export const DISCOVERY_TYPES = [
  "ollama",
  "llama.cpp",
  "lm-studio",
  "openai-models-list",
  "proxy",
  "litellm",
  "openrouter",
  "apple-foundation-models",
] as const;

export interface CustomModelConfig {
  id: string;
  name?: string;
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
  input?: string[];
  cost?: Record<string, number>;
  compat?: Record<string, unknown>;
  imageCountBudget?: number;
  kind?: string;
  extra?: Record<string, unknown>;
}

export interface ProviderDiscovery {
  type: string;
  timeoutMs?: number;
  injectV1?: boolean;
  advertisedReasoning?: boolean;
}

export interface CustomProvider {
  id: string;
  /** OmpBuddy display label; never written to models.yml (omp schema has no provider name). */
  name?: string;
  api?: string;
  type?: string;
  baseUrl?: string;
  apiKey?: string;
  auth?: "apiKey" | "none" | "oauth";
  headers?: Record<string, string>;
  discovery?: ProviderDiscovery;
  modelOverrides?: Record<string, unknown>;
  compat?: Record<string, unknown>;
  extra?: Record<string, unknown>;
  models: CustomModelConfig[];
}

export type ApprovalMode = "yolo" | "write" | "always-ask" | "always-ask-cached";

export interface PinnedItem {
  kind: "session" | "group";
  id: string;
}

export interface OmpBuddySettings {
  version: 1;
  language?: AppLanguage;
  theme: ThemeId;
  workspaces: string[];
  workspaceNames: Record<string, string>;
  pinnedItems: PinnedItem[];
  groupSortMode: "updatedAt" | "manual";
  groupOrder: string[];
  defaultWorkspace?: string;
  /** Legacy: migrated to omp config.yml modelRoles.default on startup. */
  defaultModel?: string;
  approvalMode: ApprovalMode;
  thinkingLevel?: string;
  /** Streaming status "欢迎语" tips; false hides them (user dismissed in chat or via settings). */
  loadingTips?: boolean;
  providers: CustomProvider[];
  env: Record<string, string>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function cloneObject(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(value)) return undefined;
  try {
    const copy = JSON.parse(JSON.stringify(value)) as unknown;
    return isPlainObject(copy) ? copy : undefined;
  } catch {
    return undefined;
  }
}

function normalizeInput(value: unknown): string[] {
  const list = Array.isArray(value) ? value.map((item) => String(item).trim()) : [];
  const filtered = list.filter((item, index) => (MODEL_INPUT_MODALITIES as readonly string[]).includes(item) && list.indexOf(item) === index);
  return filtered.length > 0 ? filtered : ["text", "image"];
}

function normalizeCost(value: unknown): Record<string, number> | undefined {
  if (!isPlainObject(value)) return undefined;
  const out: Record<string, number> = {};
  for (const key of ["input", "output", "cacheRead", "cacheWrite"]) {
    const num = Number(value[key]);
    if (Number.isFinite(num) && num >= 0) out[key] = num;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeModel(model: CustomModelConfig): CustomModelConfig | null {
  const id = String(model.id ?? "").trim();
  if (!id) return null;
  const out: CustomModelConfig = {
    id,
    name: String(model.name ?? id).trim() || id,
    reasoning: model.reasoning !== false,
    contextWindow:
      Number.isFinite(Number(model.contextWindow)) && Number(model.contextWindow) > 0
        ? Number(model.contextWindow)
        : 128_000,
    maxTokens:
      Number.isFinite(Number(model.maxTokens)) && Number(model.maxTokens) > 0 ? Number(model.maxTokens) : 16_384,
    input: normalizeInput(model.input),
  };
  const cost = normalizeCost(model.cost);
  if (cost) out.cost = cost;
  const compat = cloneObject(model.compat);
  if (compat) out.compat = compat;
  const imageCountBudget = Number(model.imageCountBudget);
  if (Number.isFinite(imageCountBudget) && imageCountBudget > 0) out.imageCountBudget = Math.floor(imageCountBudget);
  const kind = typeof model.kind === "string" ? model.kind.trim() : "";
  if (kind) out.kind = kind;
  const extra = cloneObject(model.extra);
  if (extra && Object.keys(extra).length > 0) out.extra = extra;
  return out;
}

function normalizeHeaders(value: unknown): Record<string, string> | undefined {
  if (!isPlainObject(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(value)) {
    const key = String(rawKey ?? "").trim();
    const val = typeof rawValue === "string" ? rawValue.trim() : String(rawValue ?? "").trim();
    if (!key || !val) continue;
    out[key] = val;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeDiscovery(value: unknown): ProviderDiscovery | undefined {
  if (!isPlainObject(value)) return undefined;
  const type = String(value.type ?? "").trim();
  if (!(DISCOVERY_TYPES as readonly string[]).includes(type)) return undefined;
  const out: ProviderDiscovery = { type };
  const timeoutMs = Number(value.timeoutMs);
  if (Number.isFinite(timeoutMs) && timeoutMs > 0) out.timeoutMs = timeoutMs;
  if (type === "openai-models-list" && typeof value.injectV1 === "boolean") out.injectV1 = value.injectV1;
  if (["openai-models-list", "lm-studio", "proxy"].includes(type) && typeof value.advertisedReasoning === "boolean") {
    out.advertisedReasoning = value.advertisedReasoning;
  }
  return out;
}

function normalizeProvider(provider: CustomProvider): CustomProvider | null {
  if (!isPlainObject(provider)) return null;
  const id = String(provider.id ?? "").trim();
  if (!id || /[\r\n\0]/.test(id)) return null;
  const api = typeof provider.api === "string" ? provider.api.trim() : "";
  const type = typeof provider.type === "string" ? provider.type.trim() : "";
  const baseUrl = typeof provider.baseUrl === "string" ? provider.baseUrl.trim() : "";
  const apiKey = typeof provider.apiKey === "string" ? provider.apiKey.trim() : "";
  const auth = (PROVIDER_AUTH_MODES as readonly string[]).includes(String(provider.auth))
    ? (provider.auth as CustomProvider["auth"])
    : undefined;
  const models = (Array.isArray(provider.models) ? provider.models : [])
    .map((model) => normalizeModel(model))
    .filter((model): model is CustomModelConfig => !!model);
  const out: CustomProvider = {
    id,
    name: typeof provider.name === "string" && provider.name.trim() ? provider.name.trim() : id,
    models,
  };
  if (api) out.api = api;
  if (type) out.type = type;
  if (baseUrl) out.baseUrl = baseUrl;
  if (apiKey) out.apiKey = apiKey;
  if (auth) out.auth = auth;
  const headers = normalizeHeaders(provider.headers);
  if (headers) out.headers = headers;
  const discovery = normalizeDiscovery(provider.discovery);
  if (discovery) out.discovery = discovery;
  const modelOverrides = cloneObject(provider.modelOverrides);
  if (modelOverrides && Object.keys(modelOverrides).length > 0) out.modelOverrides = modelOverrides;
  const compat = cloneObject(provider.compat);
  if (compat && Object.keys(compat).length > 0) out.compat = compat;
  const extra = cloneObject(provider.extra);
  if (extra && Object.keys(extra).length > 0) out.extra = extra;
  return out;
}

export function normalizeSettings(input: Partial<OmpBuddySettings> | undefined): OmpBuddySettings {
  const src = input ?? {};
  const workspaces: string[] = [];
  if (Array.isArray(src.workspaces)) {
    const seen = new Set<string>();
    for (const raw of src.workspaces) {
      const resolved = normalizeWorkspacePath(raw);
      if (!resolved) continue;
      const key = workspacePathKey(resolved);
      if (seen.has(key)) continue;
      seen.add(key);
      workspaces.push(resolved);
    }
  }
  const workspaceNames: Record<string, string> = {};
  if (src.workspaceNames && typeof src.workspaceNames === "object") {
    for (const [rawPath, rawName] of Object.entries(src.workspaceNames)) {
      const resolved = normalizeWorkspacePath(rawPath);
      const name = typeof rawName === "string" ? rawName.trim() : "";
      const match = resolved ? workspaces.find((ws) => sameWorkspacePath(ws, resolved)) : undefined;
      if (name && match) workspaceNames[match] = name;
    }
  }
  const pinnedItems: PinnedItem[] = [];
  if (Array.isArray(src.pinnedItems)) {
    const seen = new Set<string>();
    for (const item of src.pinnedItems) {
      if (!item || typeof item !== "object") continue;
      const kind = item.kind === "group" ? "group" : item.kind === "session" ? "session" : null;
      if (!kind) continue;
      const rawId = typeof item.id === "string" ? item.id.trim() : "";
      if (!rawId) continue;
      let id = rawId;
      if (kind === "group") {
        const resolved = normalizeWorkspacePath(rawId);
        const match = resolved ? workspaces.find((ws) => sameWorkspacePath(ws, resolved)) : undefined;
        if (!match) continue;
        id = match;
      }
      const key = `${kind}:${kind === "group" ? workspacePathKey(id) : id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pinnedItems.push({ kind, id });
    }
  }
  const groupSortMode: "updatedAt" | "manual" = src.groupSortMode === "manual" ? "manual" : "updatedAt";
  const groupOrder: string[] = [];
  if (Array.isArray(src.groupOrder)) {
    for (const raw of src.groupOrder) {
      const resolved = normalizeWorkspacePath(raw);
      const match = resolved ? workspaces.find((ws) => sameWorkspacePath(ws, resolved)) : undefined;
      if (match && !groupOrder.includes(match)) groupOrder.push(match);
    }
  }
  for (const ws of workspaces) if (!groupOrder.includes(ws)) groupOrder.push(ws);
  const providers = Array.isArray(src.providers)
    ? src.providers.map((p) => normalizeProvider(p)).filter((p): p is CustomProvider => !!p)
    : [];
  const approvalMode: ApprovalMode = ["yolo", "write", "always-ask", "always-ask-cached"].includes(String(src.approvalMode))
    ? (src.approvalMode as ApprovalMode)
    : "write";
  const rawThinking = typeof src.thinkingLevel === "string" ? src.thinkingLevel.trim() : "";
  const thinkingLevel =
    rawThinking && rawThinking !== "auto" && (THINKING_LEVELS as readonly string[]).includes(rawThinking)
      ? rawThinking
      : undefined;
  const rawDefault = normalizeWorkspacePath(src.defaultWorkspace);
  const defaultWorkspace = rawDefault
    ? (workspaces.find((ws) => sameWorkspacePath(ws, rawDefault)) ?? rawDefault)
    : workspaces[0];
  const language = isAppLanguage(src.language) ? src.language : undefined;
  const env: Record<string, string> = {};
  if (src.env && typeof src.env === "object") {
    for (const [key, value] of Object.entries(src.env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || RESERVED_KERNEL_ENV[key.toUpperCase()]) continue;
      if (typeof value === "string" && value.trim().length > 0) env[key] = value;
    }
  }
  return {
    version: 1,
    language,
    theme: normalizeTheme(src.theme),
    workspaces,
    workspaceNames,
    pinnedItems,
    groupSortMode,
    groupOrder,
    defaultWorkspace,
    defaultModel: src.defaultModel?.trim() || undefined,
    approvalMode,
    thinkingLevel,
    loadingTips: typeof src.loadingTips === "boolean" ? src.loadingTips : true,
    providers,
    env,
  };
}

/** Validate user input at the IPC trust boundary before normalization drops or rewrites fields. */
export function validateSettingsInput(input: Partial<OmpBuddySettings> | undefined): string[] {
  const errors: string[] = [];
  const src = input ?? {};
  if (src.language !== undefined && !isAppLanguage(src.language)) {
    errors.push(t("界面语言无效"));
  }
  const providers = Array.isArray(src.providers) ? src.providers : [];
  const seenProviders = new Map<string, number>();
  providers.forEach((raw, index) => {
    const label = t("服务商 #{value}", { value: index + 1 });
    if (!isPlainObject(raw)) {
      errors.push(t("{label}：格式不正确", { label: label }));
      return;
    }
    const id = String(raw.id ?? "").trim();
    const name = typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : id || label;
    if (!id) errors.push(t("{label}：缺少服务 ID（provider）", { label: label }));
    else if (!PROVIDER_ID_PATTERN.test(id)) errors.push(t("{name}：服务 ID 只能包含字母、数字、点、下划线和连字符", { name: name }));
    else {
      const key = id.toLowerCase();
      const prev = seenProviders.get(key);
      if (prev !== undefined) errors.push(t("{name}：服务 ID 与 #{value} 重复", { name: name, value: prev + 1 }));
      else seenProviders.set(key, index);
    }
    const models = Array.isArray(raw.models) ? raw.models : [];
    const seenModels = new Set<string>();
    models.forEach((model, modelIndex) => {
      if (!isPlainObject(model)) {
        errors.push(t("{name}：第 {value} 个模型格式不正确", { name: name, value: modelIndex + 1 }));
        return;
      }
      const modelId = String(model.id ?? "").trim();
      if (!modelId) errors.push(t("{name}：第 {value} 个模型缺少 ID", { name: name, value: modelIndex + 1 }));
      else if (/\s/.test(modelId)) errors.push(t("{name}：模型 ID \"{modelId}\" 不能包含空白字符", { name: name, modelId: modelId }));
      else if (seenModels.has(modelId)) errors.push(t("{name}：模型 ID \"{modelId}\" 重复", { name: name, modelId: modelId }));
      else seenModels.add(modelId);
    });
  });
  if (src.thinkingLevel !== undefined && src.thinkingLevel !== null) {
    if (typeof src.thinkingLevel !== "string") {
      errors.push(t("思考强度必须是字符串"));
    } else {
      const level = src.thinkingLevel.trim();
      if (level && level !== "auto" && !(THINKING_LEVELS as readonly string[]).includes(level)) {
        errors.push(t("思考强度不受支持：{level}", { level: level }));
      }
    }
  }
  if (src.env && typeof src.env === "object" && !Array.isArray(src.env)) {
    for (const [key, value] of Object.entries(src.env)) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
        errors.push(t("环境变量 {key}：名称不合法（仅字母、数字、下划线，不能以数字开头）", { key: key }));
      } else if (RESERVED_KERNEL_ENV[key.toUpperCase()] || key.toUpperCase().startsWith("PB_")) {
        errors.push(t("环境变量 {key}：名称被 OmpBuddy / omp 保留，不能使用", { key: key }));
      } else if (typeof value !== "string" || value.trim().length === 0) {
        errors.push(t("环境变量 {key}：Value 不能为空", { key: key }));
      }
    }
  }
  return errors;
}

const yamlString = (value: string): string => JSON.stringify(value);
const yamlKey = (key: string): string => (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(key) ? key : JSON.stringify(key));
const yamlValue = (value: unknown): string | null => {
  if (value === undefined) return null;
  if (typeof value === "string") return yamlString(value);
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : null;
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value === null) return "null";
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return null;
    }
  }
  return null;
};

const PROVIDER_KNOWN_KEYS: Record<string, true> = {
  id: true,
  name: true,
  api: true,
  type: true,
  baseUrl: true,
  apiKey: true,
  auth: true,
  headers: true,
  discovery: true,
  compat: true,
  modelOverrides: true,
  models: true,
};
const MODEL_KNOWN_KEYS: Record<string, true> = {
  id: true,
  name: true,
  reasoning: true,
  input: true,
  contextWindow: true,
  maxTokens: true,
  cost: true,
  compat: true,
  imageCountBudget: true,
  kind: true,
};

function renderExtra(
  lines: string[],
  prefix: string,
  extra: Record<string, unknown> | undefined,
  known: Record<string, true>,
): void {
  if (!extra) return;
  for (const [key, value] of Object.entries(extra)) {
    if (known[key] || value === undefined) continue;
    const rendered = yamlValue(value);
    if (rendered === null) continue;
    lines.push(`${prefix}${yamlKey(key)}: ${rendered}`);
  }
}

export function renderModelsYml(settings: Pick<OmpBuddySettings, "providers">): string {
  if (settings.providers.length === 0) return "";
  const lines: string[] = [
    "# Generated by OmpBuddy from settings.json. Manual edits will be overwritten.",
    "providers:",
  ];
  for (const provider of settings.providers) {
    lines.push(`  ${yamlString(provider.id)}:`);
    const field = (key: string, value: unknown) => {
      const rendered = yamlValue(value);
      if (rendered !== null) lines.push(`    ${key}: ${rendered}`);
    };
    field("type", provider.type);
    field("baseUrl", provider.baseUrl);
    const api = provider.api || (provider.models.length > 0 || provider.type ? "openai-completions" : undefined);
    field("api", api);
    field("apiKey", provider.apiKey);
    field("auth", provider.auth);
    if (provider.headers && Object.keys(provider.headers).length > 0) field("headers", provider.headers);
    if (provider.discovery) field("discovery", provider.discovery);
    if (provider.compat && Object.keys(provider.compat).length > 0) field("compat", provider.compat);
    if (provider.modelOverrides && Object.keys(provider.modelOverrides).length > 0) {
      field("modelOverrides", provider.modelOverrides);
    }
    renderExtra(lines, "    ", provider.extra, PROVIDER_KNOWN_KEYS);
    if (provider.models.length > 0) {
      lines.push("    models:");
      for (const model of provider.models) {
        lines.push(`      - id: ${yamlString(model.id)}`);
        lines.push(`        name: ${yamlString(model.name || model.id)}`);
        lines.push(`        reasoning: ${model.reasoning === false ? "false" : "true"}`);
        lines.push(`        input: ${JSON.stringify(model.input ?? ["text", "image"])}`);
        lines.push(`        contextWindow: ${model.contextWindow ?? 128_000}`);
        lines.push(`        maxTokens: ${model.maxTokens ?? 16_384}`);
        const modelField = (key: string, value: unknown) => {
          const rendered = yamlValue(value);
          if (rendered !== null) lines.push(`        ${key}: ${rendered}`);
        };
        modelField("kind", model.kind);
        modelField("imageCountBudget", model.imageCountBudget);
        if (model.cost) modelField("cost", model.cost);
        if (model.compat && Object.keys(model.compat).length > 0) modelField("compat", model.compat);
        renderExtra(lines, "        ", model.extra, MODEL_KNOWN_KEYS);
      }
    }
  }
  return `${lines.join("\n")}\n`;
}

function writeFileAtomicSync(file: string, content: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  const fd = fs.openSync(temp, "w");
  try {
    fs.writeFileSync(fd, content, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  try {
    fs.renameSync(temp, file);
  } catch {
    fs.writeFileSync(file, content, "utf8");
    try {
      fs.rmSync(temp, { force: true });
    } catch {
      /* temp cleanup is best-effort */
    }
  }
}

export class SettingsStore {
  private settings: OmpBuddySettings;
  private recoveryWarningSpec: { key: MessageKey; params?: Record<string, string | number> } | null = null;
  readonly file: string;

  get recoveryWarning(): string | null {
    const spec = this.recoveryWarningSpec;
    return spec ? t(spec.key, spec.params) : null;
  }

  constructor(readonly userDataDir: string, readonly defaultWorkspace: string) {
    this.file = path.join(userDataDir, "settings.json");
    this.settings = this.read();
  }

  private parseFile(file: string): { settings: OmpBuddySettings; hasLanguageKey: boolean } | null {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<OmpBuddySettings>;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      return {
        settings: normalizeSettings(raw),
        hasLanguageKey: Object.prototype.hasOwnProperty.call(raw, "language"),
      };
    } catch {
      return null;
    }
  }

  private withDefaults(settings: OmpBuddySettings): OmpBuddySettings {
    if (settings.workspaces.length === 0) {
      settings.workspaces = [this.defaultWorkspace];
    }
    const match = settings.defaultWorkspace
      ? settings.workspaces.find((ws) => sameWorkspacePath(ws, settings.defaultWorkspace))
      : undefined;
    settings.defaultWorkspace = match ?? settings.workspaces[0];
    return settings;
  }

  private preserveCorrupt(file: string): string | null {
    try {
      const target = `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      fs.renameSync(file, target);
      return target;
    } catch {
      return null;
    }
  }

  private read(): OmpBuddySettings {
    const primary = this.parseFile(this.file);
    if (primary) return this.withDefaults(this.migrateLanguage(primary.settings, primary.hasLanguageKey));
    const backup = this.parseFile(`${this.file}.bak`);
    if (backup) {
      const preserved = fs.existsSync(this.file) ? this.preserveCorrupt(this.file) : null;
      this.recoveryWarningSpec = preserved
        ? { key: "settings.json 无法读取，已从备份恢复；原文件已保留为 {name}", params: { name: path.basename(preserved) } }
        : { key: "settings.json 无法读取，已从 settings.json.bak 恢复" };
      return this.withDefaults(this.migrateLanguage(backup.settings, backup.hasLanguageKey));
    }
    if (fs.existsSync(this.file)) {
      const preserved = this.preserveCorrupt(this.file);
      this.recoveryWarningSpec = preserved
        ? {
            key: "settings.json 已损坏且备份不可用；原文件已保留为 {name}，当前使用默认设置",
            params: { name: path.basename(preserved) },
          }
        : { key: "settings.json 已损坏且备份不可用，当前使用默认设置" };
    }
    return this.withDefaults(normalizeSettings({}));
  }

  /** Pre-existing files without a language key keep Simplified Chinese; invalid values fall back to the system locale. */
  private migrateLanguage(settings: OmpBuddySettings, hasLanguageKey: boolean): OmpBuddySettings {
    if (!hasLanguageKey) settings.language = "zh-CN";
    return settings;
  }

  get(): OmpBuddySettings {
    return this.settings;
  }

  save(patch: Partial<OmpBuddySettings>): OmpBuddySettings {
    const previous = this.settings;
    const next = this.withDefaults(normalizeSettings({ ...this.settings, ...patch }));
    try {
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.bak`);
    } catch {
      /* previous-version backup is best-effort */
    }
    this.settings = next;
    try {
      writeFileAtomicSync(this.file, `${JSON.stringify(next, null, 2)}\n`);
      this.writeOmpConfig();
    } catch (err) {
      this.settings = previous;
      try {
        writeFileAtomicSync(this.file, `${JSON.stringify(previous, null, 2)}\n`);
      } catch {
        /* the original write error still surfaces */
      }
      throw err;
    }
    try {
      if (!fs.existsSync(`${this.file}.bak`)) fs.copyFileSync(this.file, `${this.file}.bak`);
    } catch {
      /* backup is best-effort; the main file is already written atomically */
    }
    return this.settings;
  }

  /** Directory layout owned by OmpBuddy's embedded omp kernel. Never touches ~/.omp. */
  get ompRoot(): string {
    return path.join(this.userDataDir, "omp");
  }

  get agentDir(): string {
    return path.join(this.ompRoot, "agent");
  }

  get modelsFile(): string {
    return path.join(this.agentDir, "models.yml");
  }

  ensureDirs(): void {
    fs.mkdirSync(this.agentDir, { recursive: true });
  }

  writeOmpConfig(): void {
    this.ensureDirs();
    const yml = renderModelsYml(this.settings);
    if (yml) writeFileAtomicSync(this.modelsFile, yml);
    else if (fs.existsSync(this.modelsFile)) fs.rmSync(this.modelsFile, { force: true });
  }

  get lastGoodFile(): string {
    return path.join(this.userDataDir, "last-good.json");
  }

  /** Persist the previous known-good settings for rollback across restarts. */
  writeLastGoodSnapshot(settings: OmpBuddySettings = this.settings): void {
    writeFileAtomicSync(this.lastGoodFile, `${JSON.stringify(normalizeSettings(settings), null, 2)}\n`);
  }

  readLastGoodSnapshot(): OmpBuddySettings | null {
    try {
      const raw = JSON.parse(fs.readFileSync(this.lastGoodFile, "utf8")) as Partial<OmpBuddySettings>;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
      return normalizeSettings(raw);
    } catch {
      return null;
    }
  }

  clearLastGoodSnapshot(): void {
    try {
      fs.rmSync(this.lastGoodFile, { force: true });
    } catch {
      /* best-effort cleanup */
    }
  }

  /** Snapshot settings.json + models.yml before a model config change; keeps the newest 10 files. */
  backupModelsConfig(): string | null {
    try {
      const dir = path.join(this.userDataDir, "backups", "models");
      fs.mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const target = path.join(dir, `models-${stamp}-${Math.random().toString(36).slice(2, 6)}.json`);
      const payload = {
        savedAt: new Date().toISOString(),
        settings: JSON.parse(JSON.stringify(this.settings)) as OmpBuddySettings,
        hasModelsYml: fs.existsSync(this.modelsFile),
      };
      writeFileAtomicSync(target, `${JSON.stringify(payload, null, 2)}\n`);
      const files = fs
        .readdirSync(dir)
        .filter((name) => name.endsWith(".json"))
        .map((name) => ({ name, mtime: fs.statSync(path.join(dir, name)).mtimeMs }))
        .sort((a, b) => b.mtime - a.mtime);
      for (const stale of files.slice(10)) {
        try {
          fs.rmSync(path.join(dir, stale.name), { force: true });
        } catch {
          /* best-effort pruning */
        }
      }
      return target;
    } catch {
      return null;
    }
  }

  /** Restore an in-memory snapshot (used to roll back a model config that broke kernel startup). */
  restoreSnapshot(settings: OmpBuddySettings): OmpBuddySettings {
    this.settings = this.withDefaults(normalizeSettings(settings));
    writeFileAtomicSync(this.file, `${JSON.stringify(this.settings, null, 2)}\n`);
    this.writeOmpConfig();
    this.clearLastGoodSnapshot();
    return this.settings;
  }
}
