import * as fs from "node:fs";
import * as path from "node:path";
import { RESERVED_KERNEL_ENV } from "./omp/kernel";
import { isAppLanguage, t, type AppLanguage, type MessageKey } from "./i18n";
import { normalizeTheme, type ThemeId } from "./theme";
import type { CloseBehavior } from "./desktop";
import {
  isWorkspaceTrust,
  sameWorkspacePath,
  workspacePathKey,
  type WorkspaceTrust,
} from "./workspace-trust";
import {
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_SESSION_BYTES,
  normalizeBackupSettings,
  type BackupSettings,
} from "./backups";
import { isShortcutActionId, normalizeShortcuts, parseBinding, validateBinding } from "./shortcuts";
export { sameWorkspacePath, workspacePathKey } from "./workspace-trust";
export type { WorkspaceTrust } from "./workspace-trust";

export const MODEL_INPUT_MODALITIES = ["text", "image", "audio", "video"] as const;
export const PROVIDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max", "persistent", "inherit"] as const;
export const PROVIDER_API_VALUES = [
  "openai-completions",
  "openai-responses",
  "openai-codex-responses",
  "azure-openai-responses",
  "anthropic-messages",
  "bedrock-converse-stream",
  "google-generative-ai",
  "google-vertex",
  "typesafe",
  "openrouter-decisions",
  "openai-decisions",
  "google-decisions",
  "workers-ai-systemone",
  "liquid-systemone",
  "nace-systemone",
  "ollama-systemone",
  "subq-systemone",
  "stencil-systemone",
] as const;
export const MODEL_KINDS = [
  "chat",
  "tiny",
  "image",
  "tts",
  "stt",
  "judge",
  "embedding",
  "rerank",
  "video",
] as const;
export const THINKING_MODES = [
  "effort",
  "budget",
  "google-level",
  "anthropic-adaptive",
  "anthropic-budget-effort",
] as const;
export const STANDARD_EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"] as const;
export const EFFORT_VALUES = [...STANDARD_EFFORTS, "persistent"] as const;
export const SIDE_TURN_CACHE_VALUES = ["always", "turn-end", "never"] as const;
export const GUARDRAIL_TRACE_VALUES = ["enabled", "disabled", "enabled_full"] as const;
export const SPEECH_FORMAT_VALUES = ["mp3", "wav", "pcm", "opus", "aac", "flac"] as const;

function normalizeWorkspacePath(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || !path.isAbsolute(trimmed)) return null;
  return path.resolve(trimmed);
}

export const PROVIDER_AUTH_MODES = ["apiKey", "none", "oauth"] as const;
export const PROVIDER_CREDENTIAL_MODES = ["key", "env", "command", "none", "oauth"] as const;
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

export interface ModelThinkingConfig {
  mode: string;
  efforts?: string[];
  defaultLevel?: string;
  effortMap?: Record<string, unknown>;
  supportsDisplay?: boolean;
  requiresEffort?: boolean;
  minLevel?: string;
  maxLevel?: string;
  levels?: string[];
  extra?: Record<string, unknown>;
}

export interface CustomModelConfig {
  id: string;
  name?: string;
  api?: string;
  kind?: string;
  baseUrl?: string;
  reasoning?: boolean;
  thinking?: ModelThinkingConfig;
  input?: string[];
  supportsTools?: boolean;
  contextWindow?: number;
  maxContextWindow?: number;
  maxTokens?: number;
  omitMaxOutputTokens?: boolean;
  imageCountBudget?: number;
  imageInputDecoder?: "stb";
  cost?: Record<string, number>;
  promptCache?: Record<string, unknown>;
  premiumMultiplier?: number;
  voice?: string;
  speechFormats?: string[];
  headers?: Record<string, string>;
  compat?: Record<string, unknown>;
  sideTurnCache?: string;
  preferWebsockets?: boolean;
  tokenizer?: string;
  snapcompactShape?: Record<string, unknown>;
  contextPromotionTarget?: string;
  compactionModel?: string;
  remoteCompaction?: Record<string, unknown>;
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
  /** OmpBuddy-only record of the credential mode the user picked; never written to models.yml. */
  credentialMode?: "key" | "env" | "command" | "none" | "oauth";
  authHeader?: boolean;
  headers?: Record<string, string>;
  discovery?: ProviderDiscovery;
  modelOverrides?: Record<string, unknown>;
  compat?: Record<string, unknown>;
  remoteCompaction?: Record<string, unknown>;
  disableStrictTools?: boolean;
  guardrailIdentifier?: string;
  guardrailVersion?: string;
  guardrailTrace?: string;
  requestMetadata?: Record<string, string>;
  transport?: "pi-native";
  extra?: Record<string, unknown>;
  models: CustomModelConfig[];
}

export interface SettingsValidationResult {
  errors: string[];
  warnings: string[];
}

export type ApprovalMode = "yolo" | "write" | "always-ask" | "always-ask-cached";

export type FontSizeLevel = 1 | 2 | 3 | 4 | 5 | 6;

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
  workspaceTrust?: Record<string, WorkspaceTrust>;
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
  /** Message behavior while a task is running: queue after current turn or steer immediately. */
  runningSendMode?: "follow_up" | "steer";
  /** Interface font size level 1..6; 2 is the default. */
  fontSize?: FontSizeLevel;
  /** Compact spacing and fewer decorations. */
  compactMode?: boolean;
  /** Window close behavior: quit the app or keep running in the tray. */
  closeBehavior?: CloseBehavior;
  /** Launch OmpBuddy when signing in to the OS. */
  autoLaunch?: boolean;
  /** Keep the system awake while tasks are running. */
  preventSleepWhileRunning?: boolean;
  /** Desktop notification preferences. */
  notifications?: { enabled?: boolean };
  /** Keyboard shortcut overrides (actionId -> binding text); only non-default entries are stored. */
  shortcuts?: Record<string, string>;
  providers: CustomProvider[];
  env: Record<string, string>;
  /** Optional top-level models.yml keys; only written when explicitly set. */
  providerIcons?: Record<string, string>;
  fallbackImageCountBudget?: number | "off";
  backup: BackupSettings;
  remoteEnabled?: boolean;
  remoteRelayUrl?: string;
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

function normalizeInput(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const filtered = value
    .map((item) => String(item).trim())
    .filter((item, index, list) => (MODEL_INPUT_MODALITIES as readonly string[]).includes(item) && list.indexOf(item) === index);
  return filtered.length > 0 ? filtered : undefined;
}

function normalizeStringList(value: unknown, allowed?: readonly string[]): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const filtered = value
    .map((item) => String(item).trim())
    .filter((item, index, list) => (!allowed || allowed.includes(item)) && !!item && list.indexOf(item) === index);
  return filtered.length > 0 ? filtered : undefined;
}

function normalizeOptionalString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function normalizeOptionalBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function normalizePositiveInt(value: unknown): number | undefined {
  const num = Number(value);
  return Number.isSafeInteger(num) && num > 0 ? num : undefined;
}

function normalizeNonNegativeNumber(value: unknown): number | undefined {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

function normalizeCost(value: unknown): Record<string, number> | undefined {
  if (!isPlainObject(value)) return undefined;
  const out: Record<string, number> = {};
  for (const key of ["input", "output", "cacheRead", "cacheWrite"]) {
    const num = normalizeNonNegativeNumber(value[key]);
    if (num !== undefined) out[key] = num;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeThinking(value: unknown): ModelThinkingConfig | undefined {
  if (!isPlainObject(value)) return undefined;
  const mode = normalizeOptionalString(value.mode);
  if (!mode) return undefined;
  const out: ModelThinkingConfig = { mode };
  const efforts = normalizeStringList(value.efforts, EFFORT_VALUES);
  if (efforts) out.efforts = efforts;
  const levels = normalizeStringList(value.levels, EFFORT_VALUES);
  if (levels) out.levels = levels;
  const defaultLevel = normalizeOptionalString(value.defaultLevel);
  if (defaultLevel && (STANDARD_EFFORTS as readonly string[]).includes(defaultLevel)) out.defaultLevel = defaultLevel;
  const minLevel = normalizeOptionalString(value.minLevel);
  if (minLevel && (STANDARD_EFFORTS as readonly string[]).includes(minLevel)) out.minLevel = minLevel;
  const maxLevel = normalizeOptionalString(value.maxLevel);
  if (maxLevel && (STANDARD_EFFORTS as readonly string[]).includes(maxLevel)) out.maxLevel = maxLevel;
  const effortMap = cloneObject(value.effortMap);
  if (effortMap && Object.keys(effortMap).length > 0) out.effortMap = effortMap;
  if (typeof value.supportsDisplay === "boolean") out.supportsDisplay = value.supportsDisplay;
  if (typeof value.requiresEffort === "boolean") out.requiresEffort = value.requiresEffort;
  const extra = cloneObject(value.extra);
  if (extra && Object.keys(extra).length > 0) out.extra = extra;
  return out;
}

function normalizeModel(rawModel: CustomModelConfig): CustomModelConfig | null {
  if (!isPlainObject(rawModel)) return null;
  const extraSource = cloneObject(rawModel.extra) ?? {};
  const model: Record<string, unknown> = { ...rawModel };
  for (const key of Object.keys(MODEL_KNOWN_KEYS) as Array<keyof CustomModelConfig>) {
    if (model[key] === undefined && extraSource[key] !== undefined) {
      model[key] = extraSource[key];
      delete extraSource[key];
    }
  }
  delete model.extra;
  model.extra = extraSource;
  const id = String(model.id ?? "").trim();
  if (!id) return null;
  const out: CustomModelConfig = { id };
  const name = normalizeOptionalString(model.name);
  if (name) out.name = name;
  const api = normalizeOptionalString(model.api);
  if (api) out.api = api;
  const kind = normalizeOptionalString(model.kind);
  if (kind && (MODEL_KINDS as readonly string[]).includes(kind)) out.kind = kind;
  const baseUrl = normalizeOptionalString(model.baseUrl);
  if (baseUrl) out.baseUrl = baseUrl;
  if (typeof model.reasoning === "boolean") out.reasoning = model.reasoning;
  const thinking = normalizeThinking(model.thinking);
  if (thinking) out.thinking = thinking;
  const input = normalizeInput(model.input);
  if (input) out.input = input;
  if (typeof model.supportsTools === "boolean") out.supportsTools = model.supportsTools;
  const contextWindow = normalizePositiveInt(model.contextWindow);
  if (contextWindow) out.contextWindow = contextWindow;
  const maxContextWindow = normalizePositiveInt(model.maxContextWindow);
  if (maxContextWindow) out.maxContextWindow = maxContextWindow;
  const maxTokens = normalizePositiveInt(model.maxTokens);
  if (maxTokens) out.maxTokens = maxTokens;
  if (typeof model.omitMaxOutputTokens === "boolean") out.omitMaxOutputTokens = model.omitMaxOutputTokens;
  const imageCountBudget = normalizePositiveInt(model.imageCountBudget);
  if (imageCountBudget) out.imageCountBudget = imageCountBudget;
  if (model.imageInputDecoder === "stb") out.imageInputDecoder = "stb";
  const cost = normalizeCost(model.cost);
  if (cost) out.cost = cost;
  const promptCache = cloneObject(model.promptCache);
  if (promptCache && Object.keys(promptCache).length > 0) out.promptCache = promptCache;
  const premiumMultiplier = normalizeNonNegativeNumber(model.premiumMultiplier);
  if (premiumMultiplier !== undefined) out.premiumMultiplier = premiumMultiplier;
  const voice = normalizeOptionalString(model.voice);
  if (voice) out.voice = voice;
  const speechFormats = normalizeStringList(model.speechFormats, SPEECH_FORMAT_VALUES);
  if (speechFormats) out.speechFormats = speechFormats;
  const headers = normalizeHeaders(model.headers);
  if (headers) out.headers = headers;
  const compat = cloneObject(model.compat);
  if (compat && Object.keys(compat).length > 0) out.compat = compat;
  const sideTurnCache = normalizeOptionalString(model.sideTurnCache);
  if (sideTurnCache && (SIDE_TURN_CACHE_VALUES as readonly string[]).includes(sideTurnCache)) out.sideTurnCache = sideTurnCache;
  if (typeof model.preferWebsockets === "boolean") out.preferWebsockets = model.preferWebsockets;
  const tokenizer = normalizeOptionalString(model.tokenizer);
  if (tokenizer) out.tokenizer = tokenizer;
  const snapcompactShape = cloneObject(model.snapcompactShape);
  if (snapcompactShape && Object.keys(snapcompactShape).length > 0) out.snapcompactShape = snapcompactShape;
  const contextPromotionTarget = normalizeOptionalString(model.contextPromotionTarget);
  if (contextPromotionTarget) out.contextPromotionTarget = contextPromotionTarget;
  const compactionModel = normalizeOptionalString(model.compactionModel);
  if (compactionModel) out.compactionModel = compactionModel;
  const remoteCompaction = cloneObject(model.remoteCompaction);
  if (remoteCompaction && Object.keys(remoteCompaction).length > 0) out.remoteCompaction = remoteCompaction;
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

function normalizeProvider(rawProvider: CustomProvider): CustomProvider | null {
  if (!isPlainObject(rawProvider)) return null;
  const extraSource = cloneObject(rawProvider.extra) ?? {};
  const provider: Record<string, unknown> = { ...rawProvider };
  for (const key of [
    "authHeader", "remoteCompaction", "disableStrictTools", "guardrailIdentifier", "guardrailVersion",
    "guardrailTrace", "requestMetadata", "transport",
  ] as const) {
    if (provider[key] === undefined && extraSource[key] !== undefined) {
      provider[key] = extraSource[key];
      delete extraSource[key];
    }
  }
  delete provider.extra;
  provider.extra = extraSource;
  const id = String(provider.id ?? "").trim();
  if (!id || /[\r\n\0]/.test(id)) return null;
  const api = normalizeOptionalString(provider.api);
  const type = normalizeOptionalString(provider.type);
  const baseUrl = normalizeOptionalString(provider.baseUrl);
  const apiKey = normalizeOptionalString(provider.apiKey);
  let auth = (PROVIDER_AUTH_MODES as readonly string[]).includes(String(provider.auth))
    ? (provider.auth as CustomProvider["auth"])
    : undefined;
  const credentialMode = (PROVIDER_CREDENTIAL_MODES as readonly string[]).includes(String(provider.credentialMode))
    ? (provider.credentialMode as CustomProvider["credentialMode"])
    : undefined;
  if (credentialMode === "none" || credentialMode === "oauth") auth = credentialMode;
  else if (credentialMode && (auth === "none" || auth === "oauth")) auth = undefined;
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
  if (credentialMode) out.credentialMode = credentialMode;
  if (typeof provider.authHeader === "boolean") out.authHeader = provider.authHeader;
  if (typeof provider.disableStrictTools === "boolean") out.disableStrictTools = provider.disableStrictTools;
  const headers = normalizeHeaders(provider.headers);
  if (headers) out.headers = headers;
  const discovery = normalizeDiscovery(provider.discovery);
  if (discovery) out.discovery = discovery;
  const modelOverrides = cloneObject(provider.modelOverrides);
  if (modelOverrides && Object.keys(modelOverrides).length > 0) out.modelOverrides = modelOverrides;
  const compat = cloneObject(provider.compat);
  if (compat && Object.keys(compat).length > 0) out.compat = compat;
  const remoteCompaction = cloneObject(provider.remoteCompaction);
  if (remoteCompaction && Object.keys(remoteCompaction).length > 0) out.remoteCompaction = remoteCompaction;
  const guardrailIdentifier = normalizeOptionalString(provider.guardrailIdentifier);
  if (guardrailIdentifier) out.guardrailIdentifier = guardrailIdentifier;
  const guardrailVersion = normalizeOptionalString(provider.guardrailVersion);
  if (guardrailVersion) out.guardrailVersion = guardrailVersion;
  const guardrailTrace = normalizeOptionalString(provider.guardrailTrace);
  if (guardrailTrace && (GUARDRAIL_TRACE_VALUES as readonly string[]).includes(guardrailTrace)) out.guardrailTrace = guardrailTrace;
  const requestMetadata = normalizeHeaders(provider.requestMetadata);
  if (requestMetadata && Object.keys(requestMetadata).length <= 16) out.requestMetadata = requestMetadata;
  if (provider.transport === "pi-native") out.transport = "pi-native";
  const extra = cloneObject(provider.extra);
  if (extra && Object.keys(extra).length > 0) out.extra = extra;
  return out;
}

function normalizeFontSizeValue(value: unknown): FontSizeLevel {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6
    ? (value as FontSizeLevel)
    : 2;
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
  const workspaceTrust: Record<string, WorkspaceTrust> = {};
  if (src.workspaceTrust && typeof src.workspaceTrust === "object" && !Array.isArray(src.workspaceTrust)) {
    const seenTrust = new Set<string>();
    for (const [rawPath, rawTrust] of Object.entries(src.workspaceTrust)) {
      if (rawTrust !== "restricted") continue;
      const resolved = normalizeWorkspacePath(rawPath);
      if (!resolved) continue;
      const key = workspacePathKey(resolved);
      if (seenTrust.has(key)) continue;
      seenTrust.add(key);
      workspaceTrust[resolved] = "restricted";
    }
  }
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
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || RESERVED_KERNEL_ENV[key.toUpperCase()] || key.toUpperCase().startsWith("OB_")) continue;
      if (typeof value === "string" && value.trim().length > 0) env[key] = value;
    }
  }
  const providerIcons: Record<string, string> = {};
  if (src.providerIcons && isPlainObject(src.providerIcons)) {
    for (const [key, value] of Object.entries(src.providerIcons)) {
      if (!PROVIDER_ID_PATTERN.test(key) || typeof value !== "string" || !value.trim()) continue;
      providerIcons[key] = value.trim();
    }
  }
  const fallbackBudget = src.fallbackImageCountBudget;
  const fallbackImageCountBudget =
    fallbackBudget === "off" ? "off"
      : (typeof fallbackBudget === "number" || typeof fallbackBudget === "string") &&
          Number.isSafeInteger(Number(fallbackBudget)) && Number(fallbackBudget) > 0
        ? Number(fallbackBudget)
        : undefined;
  const backup = normalizeBackupSettings(src.backup);
  const notificationsInput = isPlainObject(src.notifications) ? src.notifications : undefined;
  const shortcuts = normalizeShortcuts(src.shortcuts);
  let remoteRelayUrl: string | undefined;
  if (typeof src.remoteRelayUrl === "string" && src.remoteRelayUrl.trim()) {
    try {
      const url = new URL(src.remoteRelayUrl.trim());
      if (url.protocol === "http:") url.protocol = "ws:";
      else if (url.protocol === "https:") url.protocol = "wss:";
      if ((url.protocol === "ws:" || url.protocol === "wss:") && url.hostname) {
        remoteRelayUrl = `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
      }
    } catch {
      /* invalid relay URL is dropped */
    }
  }
  return {
    version: 1,
    language,
    theme: normalizeTheme(src.theme),
    workspaces,
    workspaceNames,
    ...(Object.keys(workspaceTrust).length > 0 ? { workspaceTrust } : {}),
    pinnedItems,
    groupSortMode,
    groupOrder,
    defaultWorkspace,
    defaultModel: src.defaultModel?.trim() || undefined,
    approvalMode,
    thinkingLevel,
    loadingTips: typeof src.loadingTips === "boolean" ? src.loadingTips : true,
    runningSendMode: src.runningSendMode === "steer" ? "steer" : "follow_up",
    fontSize: normalizeFontSizeValue(src.fontSize),
    compactMode: src.compactMode === true,
    closeBehavior: src.closeBehavior === "tray" ? "tray" : "quit",
    autoLaunch: src.autoLaunch === true,
    preventSleepWhileRunning: src.preventSleepWhileRunning === true,
    notifications: { enabled: notificationsInput?.enabled !== false },
    ...(Object.keys(shortcuts).length > 0 ? { shortcuts } : {}),
    providers,
    env,
    ...(Object.keys(providerIcons).length > 0 ? { providerIcons } : {}),
    ...(fallbackImageCountBudget !== undefined ? { fallbackImageCountBudget } : {}),
    backup,
    ...(typeof src.remoteEnabled === "boolean" ? { remoteEnabled: src.remoteEnabled } : {}),
    ...(remoteRelayUrl ? { remoteRelayUrl } : {}),
  };
}

function providerHasAnySettings(provider: Record<string, unknown>): boolean {
  const keys: Array<keyof CustomProvider> = [
    "apiKey", "auth", "baseUrl", "api", "authHeader", "headers", "compat", "discovery", "modelOverrides",
    "remoteCompaction", "disableStrictTools", "guardrailIdentifier", "guardrailVersion", "guardrailTrace",
    "requestMetadata", "transport",
  ];
  return keys.some((key) => {
    const value = provider[key];
    return value !== undefined && value !== null && value !== "" && (!Array.isArray(value) || value.length > 0) &&
      (!(typeof value === "object" && !Array.isArray(value)) || Object.keys(value).length > 0);
  });
}

/** Validate user input at the IPC trust boundary before normalization drops or rewrites fields. */
export function validateSettingsInputDetailed(input: Partial<OmpBuddySettings> | undefined): SettingsValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const src = input ?? {};
  if (src.language !== undefined && !isAppLanguage(src.language)) {
    errors.push(t("界面语言无效"));
  }
  if (src.runningSendMode !== undefined && src.runningSendMode !== "follow_up" && src.runningSendMode !== "steer") {
    errors.push(t("运行中发送方式无效"));
  }
  if (
    src.fontSize !== undefined &&
    (typeof src.fontSize !== "number" || !Number.isInteger(src.fontSize) || src.fontSize < 1 || src.fontSize > 6)
  ) {
    errors.push(t("界面字号无效"));
  }
  if (src.compactMode !== undefined && typeof src.compactMode !== "boolean") {
    errors.push(t("简洁模式无效"));
  }
  if (src.closeBehavior !== undefined && src.closeBehavior !== "quit" && src.closeBehavior !== "tray") {
    errors.push(t("关闭窗口行为无效"));
  }
  if (src.autoLaunch !== undefined && typeof src.autoLaunch !== "boolean") {
    errors.push(t("开机自启设置无效"));
  }
  if (src.preventSleepWhileRunning !== undefined && typeof src.preventSleepWhileRunning !== "boolean") {
    errors.push(t("运行任务时防止休眠设置无效"));
  }
  if (src.notifications !== undefined) {
    if (!isPlainObject(src.notifications) || (src.notifications.enabled !== undefined && typeof src.notifications.enabled !== "boolean")) {
      errors.push(t("桌面通知设置无效"));
    }
  }
  if (src.shortcuts !== undefined) {
    if (!isPlainObject(src.shortcuts)) {
      errors.push(t("快捷键设置格式不正确"));
    } else {
      for (const [actionId, raw] of Object.entries(src.shortcuts)) {
        if (!isShortcutActionId(actionId)) {
          errors.push(t("未知快捷键动作：{value}", { value: actionId }));
          continue;
        }
        const binding = typeof raw === "string" ? parseBinding(raw) : null;
        if (!binding || !validateBinding(binding)) {
          errors.push(t("快捷键绑定无效：{value}", { value: String(raw) }));
        }
      }
    }
  }
  if (src.workspaceTrust !== undefined && src.workspaceTrust !== null) {
    if (!isPlainObject(src.workspaceTrust)) {
      errors.push(t("工作区信任配置格式不正确"));
    } else {
      for (const value of Object.values(src.workspaceTrust)) {
        if (!isWorkspaceTrust(value)) {
          errors.push(t("无效的信任模式：{value}", { value: String(value) }));
        }
      }
    }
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
    const api = typeof raw.api === "string" ? raw.api.trim() : "";
    if (api && !(PROVIDER_API_VALUES as readonly string[]).includes(api)) {
      errors.push(t("{name}：不受支持的 API 协议 \"{api}\"", { name: name, api: api }));
    }
    const type = typeof raw.type === "string" ? raw.type.trim() : "";
    if (type && /\s/.test(type)) errors.push(t("{name}：端点类型不能包含空白字符", { name: name }));
    const baseUrl = typeof raw.baseUrl === "string" ? raw.baseUrl.trim() : "";
    if (baseUrl && !/^https?:\/\//i.test(baseUrl)) {
      warnings.push(t("{name}：Base URL 建议以 http:// 或 https:// 开头", { name: name }));
    }
    const discovery = isPlainObject(raw.discovery) ? raw.discovery : undefined;
    if (discovery) {
      const discoveryType = String(discovery.type ?? "").trim();
      if (!(DISCOVERY_TYPES as readonly string[]).includes(discoveryType)) {
        errors.push(t("{name}：发现类型 \"{type}\" 不受支持", { name: name, type: discoveryType }));
      }
      if (discovery.timeoutMs !== undefined && !(Number.isFinite(Number(discovery.timeoutMs)) && Number(discovery.timeoutMs) > 0)) {
        errors.push(t("{name}：discovery.timeoutMs 必须是正数", { name: name }));
      }
      if (discovery.injectV1 !== undefined && discoveryType !== "openai-models-list") {
        errors.push(t("{name}：injectV1 仅适用于 openai-models-list 发现", { name: name }));
      }
      if (discovery.advertisedReasoning !== undefined && !["openai-models-list", "lm-studio", "proxy"].includes(discoveryType)) {
        errors.push(t("{name}：advertisedReasoning 仅适用于读取 /v1/models 的发现类型", { name: name }));
      }
      if (discoveryType && discoveryType !== "proxy" && !api && !type) {
        errors.push(t("{name}：启用发现时 provider 需要 api 或 type（proxy 除外）", { name: name }));
      }
    }
    const models = Array.isArray(raw.models) ? raw.models : [];
    const seenModels = new Set<string>();
    models.forEach((model, modelIndex) => {
      const modelLabel = t("{name}：第 {value} 个模型", { name: name, value: modelIndex + 1 });
      if (!isPlainObject(model)) {
        errors.push(t("{modelLabel}：格式不正确", { modelLabel: modelLabel }));
        return;
      }
      const modelId = String(model.id ?? "").trim();
      if (!modelId) errors.push(t("{modelLabel}：缺少 ID", { modelLabel: modelLabel }));
      else if (/\s/.test(modelId)) errors.push(t("{modelLabel}：模型 ID \"{modelId}\" 不能包含空白字符", { modelLabel: modelLabel, modelId: modelId }));
      else if (seenModels.has(modelId)) errors.push(t("{modelLabel}：模型 ID \"{modelId}\" 重复", { modelLabel: modelLabel, modelId: modelId }));
      else seenModels.add(modelId);
      if (typeof model.kind === "string" && model.kind.trim() && !(MODEL_KINDS as readonly string[]).includes(model.kind.trim())) {
        errors.push(t("{modelLabel}：模型类型 \"{kind}\" 不受支持", { modelLabel: modelLabel, kind: String(model.kind).trim() }));
      }
      if (Array.isArray(model.input) && model.input.some((item) => !(MODEL_INPUT_MODALITIES as readonly string[]).includes(String(item).trim()))) {
        errors.push(t("{modelLabel}：包含不受支持的输入模态", { modelLabel: modelLabel }));
      }
      if (model.cost !== undefined && model.cost !== null) {
        if (!isPlainObject(model.cost)) {
          errors.push(t("{modelLabel}：cost 必须是对象", { modelLabel: modelLabel }));
        } else {
          const costKeys = ["input", "output", "cacheRead", "cacheWrite"];
          const missing = costKeys.filter((key) => {
            const num = Number((model.cost as Record<string, unknown>)[key]);
            return !Number.isFinite(num) || num < 0;
          });
          if (missing.length > 0) {
            errors.push(t("{modelLabel}：cost 必须包含完整且非负的 input / output / cacheRead / cacheWrite", { modelLabel: modelLabel }));
          }
        }
      }
      if (model.thinking !== undefined && model.thinking !== null) {
        if (!isPlainObject(model.thinking)) {
          errors.push(t("{modelLabel}：thinking 必须是对象", { modelLabel: modelLabel }));
        } else {
          const mode = String(model.thinking.mode ?? "").trim();
          if (!(THINKING_MODES as readonly string[]).includes(mode)) {
            errors.push(t("{modelLabel}：thinking.mode 无效", { modelLabel: modelLabel }));
          }
          const hasRange = Array.isArray(model.thinking.efforts) && model.thinking.efforts.length > 0
            || Array.isArray(model.thinking.levels) && model.thinking.levels.length > 0
            || (model.thinking.minLevel !== undefined && model.thinking.maxLevel !== undefined);
          if (!hasRange) {
            errors.push(t("{modelLabel}：thinking 必须至少选择 efforts（或 levels / minLevel+maxLevel）", { modelLabel: modelLabel }));
          }
          const defaultLevel = String(model.thinking.defaultLevel ?? "").trim();
          if (defaultLevel && !(STANDARD_EFFORTS as readonly string[]).includes(defaultLevel)) {
            errors.push(t("{modelLabel}：thinking.defaultLevel 无效", { modelLabel: modelLabel }));
          }
          const efforts = Array.isArray(model.thinking.efforts) ? model.thinking.efforts : [];
          if (efforts.some((level) => !(EFFORT_VALUES as readonly string[]).includes(String(level).trim()))) {
            errors.push(t("{modelLabel}：thinking.efforts 包含无效档位", { modelLabel: modelLabel }));
          }
        }
      }
      const contextWindow = Number(model.contextWindow);
      const maxContextWindow = Number(model.maxContextWindow);
      if (model.maxContextWindow !== undefined && Number.isFinite(maxContextWindow) && model.contextWindow !== undefined && Number.isFinite(contextWindow) && maxContextWindow < contextWindow) {
        errors.push(t("{modelLabel}：maxContextWindow 不能小于 contextWindow", { modelLabel: modelLabel }));
      }
      const maxTokens = Number(model.maxTokens);
      if (model.contextWindow !== undefined && model.maxTokens !== undefined && Number.isFinite(contextWindow) && Number.isFinite(maxTokens) && maxTokens > contextWindow) {
        warnings.push(t("{modelLabel}：maxTokens 大于 contextWindow，请确认服务是否接受", { modelLabel: modelLabel }));
      }
      if (!api && !model.api) {
        errors.push(t("{modelLabel}：未指定 api（服务商或模型级至少设置一处）", { modelLabel: modelLabel }));
      }
    });
    if (models.length > 0) {
      if (!baseUrl) errors.push(t("{name}：定义自定义模型时需要 Base URL", { name: name }));
      const auth = String(raw.auth ?? (raw.credentialMode === "none" || raw.credentialMode === "oauth" ? raw.credentialMode : "apiKey")).trim();
      if (!raw.apiKey && auth !== "none" && auth !== "oauth") {
        errors.push(t("{name}：定义自定义模型时需要 apiKey，或设置 auth 为 none / oauth", { name: name }));
      }
    } else if (!providerHasAnySettings(raw)) {
      errors.push(t("{name}：至少需要填写 Base URL、凭据、请求头、discovery 等一项配置", { name: name }));
    }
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
      } else if (RESERVED_KERNEL_ENV[key.toUpperCase()] || key.toUpperCase().startsWith("OB_")) {
        errors.push(t("环境变量 {key}：名称被 OmpBuddy / omp 保留，不能使用", { key: key }));
      } else if (typeof value !== "string" || value.trim().length === 0) {
        errors.push(t("环境变量 {key}：Value 不能为空", { key: key }));
      }
    }
  }
  if (src.providerIcons !== undefined) {
    if (!isPlainObject(src.providerIcons)) errors.push(t("providerIcons 必须是对象"));
    else {
      for (const [key, value] of Object.entries(src.providerIcons)) {
        if (!PROVIDER_ID_PATTERN.test(key)) errors.push(t("providerIcons：服务 ID \"{key}\" 不合法", { key: key }));
        if (typeof value !== "string" || !value.trim()) errors.push(t("providerIcons：{key} 的值必须是非空字符串", { key: key }));
      }
    }
  }
  if (src.fallbackImageCountBudget !== undefined && src.fallbackImageCountBudget !== null) {
    const budget = src.fallbackImageCountBudget;
    if (budget !== "off" && !(Number.isSafeInteger(Number(budget)) && Number(budget) > 0)) {
      errors.push(t("fallbackImageCountBudget 必须是正整数或 \"off\""));
    }
  }
  if (src.backup !== undefined && src.backup !== null) {
    if (!isPlainObject(src.backup)) {
      errors.push(t("文件备份配置格式不正确"));
    } else {
      const backup = src.backup as Record<string, unknown>;
      for (const key of ["maxFileBytes", "maxSessionBytes"] as const) {
        const value = backup[key];
        if (value === undefined || value === null) continue;
        const num = typeof value === "number" ? value : Number(value);
        const max = key === "maxFileBytes" ? MAX_BACKUP_FILE_BYTES : MAX_BACKUP_SESSION_BYTES;
        if (!Number.isSafeInteger(num) || num <= 0 || num > max) {
          errors.push(
            key === "maxFileBytes"
              ? t("单文件备份上限必须是正整数且不超过 100 MiB")
              : t("单会话备份上限必须是正整数且不超过 500 MiB"),
          );
        }
      }
      const excludes = backup.excludes;
      if (excludes !== undefined && excludes !== null) {
        if (
          !Array.isArray(excludes) ||
          excludes.length > 100 ||
          excludes.some((item) => typeof item !== "string" || !item.trim())
        ) {
          errors.push(t("排除规则必须是非空字符串数组，且不超过 100 条"));
        }
      }
    }
  }
  return { errors, warnings };
}

export function validateSettingsInput(input: Partial<OmpBuddySettings> | undefined): string[] {
  return validateSettingsInputDetailed(input).errors;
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
  credentialMode: true,
  authHeader: true,
  headers: true,
  discovery: true,
  compat: true,
  models: true,
  modelOverrides: true,
  remoteCompaction: true,
  disableStrictTools: true,
  guardrailIdentifier: true,
  guardrailVersion: true,
  guardrailTrace: true,
  requestMetadata: true,
  transport: true,
};
const MODEL_KNOWN_KEYS: Record<string, true> = {
  id: true,
  name: true,
  api: true,
  kind: true,
  baseUrl: true,
  reasoning: true,
  thinking: true,
  input: true,
  supportsTools: true,
  contextWindow: true,
  maxContextWindow: true,
  maxTokens: true,
  omitMaxOutputTokens: true,
  imageCountBudget: true,
  imageInputDecoder: true,
  cost: true,
  promptCache: true,
  premiumMultiplier: true,
  voice: true,
  speechFormats: true,
  headers: true,
  compat: true,
  sideTurnCache: true,
  preferWebsockets: true,
  tokenizer: true,
  snapcompactShape: true,
  contextPromotionTarget: true,
  compactionModel: true,
  remoteCompaction: true,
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

export function renderModelsYml(settings: Pick<OmpBuddySettings, "providers" | "providerIcons" | "fallbackImageCountBudget">): string {
  const lines: string[] = ["# Generated by OmpBuddy from settings.json. Manual edits will be overwritten."];
  if (settings.providerIcons && Object.keys(settings.providerIcons).length > 0) {
    lines.push(`providerIcons: ${JSON.stringify(settings.providerIcons)}`);
  }
  if (settings.fallbackImageCountBudget !== undefined) {
    lines.push(`fallbackImageCountBudget: ${settings.fallbackImageCountBudget === "off" ? '"off"' : settings.fallbackImageCountBudget}`);
  }
  if (settings.providers.length === 0) return lines.length > 1 ? `${lines.join("\n")}\n` : "";
  lines.push("providers:");
  for (const provider of settings.providers) {
    lines.push(`  ${yamlString(provider.id)}:`);
    const field = (key: string, value: unknown) => {
      const rendered = yamlValue(value);
      if (rendered !== null) lines.push(`    ${key}: ${rendered}`);
    };
    field("type", provider.type);
    field("baseUrl", provider.baseUrl);
    field("api", provider.api);
    field("apiKey", provider.apiKey);
    field("auth", provider.auth);
    field("authHeader", provider.authHeader);
    if (provider.headers && Object.keys(provider.headers).length > 0) field("headers", provider.headers);
    if (provider.compat && Object.keys(provider.compat).length > 0) field("compat", provider.compat);
    if (provider.discovery) field("discovery", provider.discovery);
    if (provider.models.length > 0) {
      lines.push("    models:");
      for (const model of provider.models) {
        const modelField = (key: string, value: unknown, indent = "        ") => {
          const rendered = yamlValue(value);
          if (rendered !== null) lines.push(`${indent}${key}: ${rendered}`);
        };
        modelField("id", model.id, "      - ");
        modelField("name", model.name);
        modelField("api", model.api);
        modelField("kind", model.kind);
        modelField("baseUrl", model.baseUrl);
        modelField("reasoning", model.reasoning);
        if (model.thinking) {
          const thinking = { ...model.thinking };
          delete thinking.extra;
          modelField("thinking", { ...thinking, ...(thinking.extra ?? {}) });
        }
        modelField("input", model.input);
        modelField("imageInputDecoder", model.imageInputDecoder);
        modelField("imageCountBudget", model.imageCountBudget);
        modelField("supportsTools", model.supportsTools);
        modelField("contextWindow", model.contextWindow);
        modelField("maxContextWindow", model.maxContextWindow);
        modelField("maxTokens", model.maxTokens);
        modelField("omitMaxOutputTokens", model.omitMaxOutputTokens);
        modelField("cost", model.cost);
        modelField("promptCache", model.promptCache);
        modelField("premiumMultiplier", model.premiumMultiplier);
        modelField("voice", model.voice);
        modelField("speechFormats", model.speechFormats);
        if (model.headers && Object.keys(model.headers).length > 0) modelField("headers", model.headers);
        if (model.compat && Object.keys(model.compat).length > 0) modelField("compat", model.compat);
        modelField("sideTurnCache", model.sideTurnCache);
        modelField("preferWebsockets", model.preferWebsockets);
        modelField("tokenizer", model.tokenizer);
        modelField("snapcompactShape", model.snapcompactShape);
        modelField("contextPromotionTarget", model.contextPromotionTarget);
        modelField("compactionModel", model.compactionModel);
        modelField("remoteCompaction", model.remoteCompaction);
        renderExtra(lines, "        ", model.extra, MODEL_KNOWN_KEYS);
      }
    }
    if (provider.modelOverrides && Object.keys(provider.modelOverrides).length > 0) {
      field("modelOverrides", provider.modelOverrides);
    }
    field("disableStrictTools", provider.disableStrictTools);
    field("guardrailIdentifier", provider.guardrailIdentifier);
    field("guardrailVersion", provider.guardrailVersion);
    field("guardrailTrace", provider.guardrailTrace);
    if (provider.requestMetadata && Object.keys(provider.requestMetadata).length > 0) field("requestMetadata", provider.requestMetadata);
    if (provider.remoteCompaction && Object.keys(provider.remoteCompaction).length > 0) field("remoteCompaction", provider.remoteCompaction);
    field("transport", provider.transport);
    renderExtra(lines, "    ", provider.extra, PROVIDER_KNOWN_KEYS);
  }
  return `${lines.join("\n")}\n`;
}

export function writeFileAtomicSync(file: string, content: string): void {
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
    if (primary) return this.migrateLegacyApi(this.withDefaults(this.migrateLanguage(primary.settings, primary.hasLanguageKey)));
    const backup = this.parseFile(`${this.file}.bak`);
    if (backup) {
      const preserved = fs.existsSync(this.file) ? this.preserveCorrupt(this.file) : null;
      this.recoveryWarningSpec = preserved
        ? { key: "settings.json 无法读取，已从备份恢复；原文件已保留为 {name}", params: { name: path.basename(preserved) } }
        : { key: "settings.json 无法读取，已从 settings.json.bak 恢复" };
      const recovered = this.migrateLegacyApi(this.withDefaults(this.migrateLanguage(backup.settings, backup.hasLanguageKey)));
      try {
        writeFileAtomicSync(this.file, `${JSON.stringify(recovered, null, 2)}\n`);
      } catch {
        /* recovery still returns valid in-memory settings; next save retries the write */
      }
      return recovered;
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

  /** Old UI inferred api: openai-completions for provider configs with manual models. Persist once on load. */
  private migrateLegacyApi(settings: OmpBuddySettings): OmpBuddySettings {
    let changed = false;
    for (const provider of settings.providers) {
      if (!provider.api && !provider.type && provider.models.length > 0 && provider.models.every((model) => !model.api)) {
        provider.api = "openai-completions";
        changed = true;
      }
    }
    if (changed) {
      try {
        writeFileAtomicSync(this.file, `${JSON.stringify(settings, null, 2)}\n`);
        this.writeOmpConfig();
      } catch (err) {
        console.warn(`[ompbuddy] 旧版服务商 api 迁移写回失败：${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return settings;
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

  get modelBackupsDir(): string {
    return path.join(this.userDataDir, "backups", "models");
  }

  /** List saved model-config snapshots newest first, plus last-good.json when present. */
  listModelBackups(): Array<{ name: string; savedAt: string; providerCount: number; defaultModel: string; isLastGood: boolean }> {
    const out: Array<{ name: string; savedAt: string; providerCount: number; defaultModel: string; isLastGood: boolean }> = [];
    try {
      const dir = this.modelBackupsDir;
      for (const name of fs.readdirSync(dir).filter((n) => n.endsWith(".json")).sort().reverse()) {
        const data = this.readBackupFile(path.join(dir, name));
        if (data) out.push({ name, ...data, isLastGood: false });
      }
    } catch {
      /* backups dir may not exist yet */
    }
    const lastGood = this.readBackupFile(this.lastGoodFile);
    if (lastGood) out.unshift({ name: "last-good.json", ...lastGood, isLastGood: true });
    return out;
  }

  private readBackupFile(file: string): { savedAt: string; providerCount: number; defaultModel: string } | null {
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
        savedAt?: unknown;
        settings?: Partial<OmpBuddySettings>;
        providers?: unknown;
        providerCount?: unknown;
        defaultModel?: unknown;
      };
      const settings = raw.settings ? normalizeSettings(raw.settings) : null;
      const providers = settings?.providers ?? (Array.isArray(raw.providers) ? normalizeSettings({ providers: raw.providers }).providers : []);
      return {
        savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
        providerCount: typeof raw.providerCount === "number" ? raw.providerCount : providers.length,
        defaultModel: (settings?.defaultModel || (typeof raw.defaultModel === "string" ? raw.defaultModel : "")) || "",
      };
    } catch {
      return null;
    }
  }

  /** Read a backup's full settings for preview/restore; `name` is confined to the backups dir. */
  readModelBackup(name: string): OmpBuddySettings | null {
    const clean = String(name ?? "").trim();
    if (!clean || clean.includes("/") || clean.includes("\\") || clean.includes("..")) return null;
    const file = clean === "last-good.json" ? this.lastGoodFile : path.join(this.modelBackupsDir, clean);
    if (!file.endsWith(".json")) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(file, "utf8")) as { settings?: Partial<OmpBuddySettings>; providers?: unknown };
      const src = raw.settings ?? (Array.isArray(raw.providers) ? { providers: raw.providers } : null);
      return src ? normalizeSettings(src) : null;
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
