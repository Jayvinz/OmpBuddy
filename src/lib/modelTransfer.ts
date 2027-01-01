import type { CustomModelConfig, CustomProvider, Settings } from "../types";
import { t } from "./i18n";

const SENSITIVE_KEY = /(key|token|secret|password|authorization|credential|cookie)/i;
const RESERVED = new Set(["PI_CONFIG_ROOT", "PI_CODING_AGENT_DIR", "PI_CONFIG_DIR", "PI_PROFILE", "OMP_PROFILE", "PI_NO_PTY", "NODE_OPTIONS", "ELECTRON_RUN_AS_NODE"]);
const VALID_ENV = /^[A-Za-z_][A-Za-z0-9_]*$/;
const REDACTED = "[REDACTED]";

export interface EnvLinePreview {
  key: string;
  value: string;
  kind: "add" | "overwrite" | "invalid";
  reason?: string;
}

/** Parse pasted .env text: comments, blank lines, optional export prefix and paired quotes. */
export function parseEnvText(text: string, current: Record<string, string>): EnvLinePreview[] {
  const out: EnvLinePreview[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const withoutExport = line.replace(/^export\s+/, "");
    const eq = withoutExport.indexOf("=");
    if (eq <= 0) {
      out.push({ key: "", value: "", kind: "invalid", reason: line });
      continue;
    }
    let key = withoutExport.slice(0, eq).trim();
    let value = withoutExport.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!VALID_ENV.test(key)) {
      out.push({ key, value, kind: "invalid", reason: t("变量名不合法") });
      continue;
    }
    if (RESERVED.has(key.toUpperCase()) || key.toUpperCase().startsWith("OB_")) {
      out.push({ key, value, kind: "invalid", reason: t("保留变量名") });
      continue;
    }
    if (!value) {
      out.push({ key, value, kind: "invalid", reason: t("值为空") });
      continue;
    }
    out.push({ key, value, kind: current[key] !== undefined ? "overwrite" : "add" });
  }
  return out;
}

function redactObject(value: unknown, includeSecrets: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => redactObject(item, includeSecrets));
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!includeSecrets && SENSITIVE_KEY.test(key) && typeof entry === "string" && entry && !VALID_ENV.test(entry) && !entry.startsWith("!")) {
      out[key] = REDACTED;
    } else {
      out[key] = redactObject(entry, includeSecrets);
    }
  }
  return out;
}

function isLiteralApiKey(value: string | undefined): boolean {
  if (!value) return false;
  return !VALID_ENV.test(value) && !value.startsWith("!");
}

function redactProvider(provider: CustomProvider, includeSecrets: boolean): CustomProvider {
  const out: CustomProvider = {
    ...provider,
    ...(isLiteralApiKey(provider.apiKey) && !includeSecrets ? { apiKey: REDACTED } : {}),
    ...(provider.headers ? { headers: redactObject(provider.headers, includeSecrets) as Record<string, string> } : {}),
    ...(provider.compat ? { compat: redactObject(provider.compat, includeSecrets) as Record<string, unknown> } : {}),
    ...(provider.modelOverrides ? { modelOverrides: redactObject(provider.modelOverrides, includeSecrets) as Record<string, unknown> } : {}),
    models: provider.models.map((model) => redactModel(model, includeSecrets)),
  };
  return out;
}

function redactModel(model: CustomModelConfig, includeSecrets: boolean): CustomModelConfig {
  return {
    ...model,
    ...(model.headers ? { headers: redactObject(model.headers, includeSecrets) as Record<string, string> } : {}),
    ...(model.compat ? { compat: redactObject(model.compat, includeSecrets) as Record<string, unknown> } : {}),
    ...(model.extra ? { extra: redactObject(model.extra, includeSecrets) as Record<string, unknown> } : {}),
  };
}

export interface ModelConfigExport {
  version: 1;
  exportedAt: string;
  app: { version: string };
  providers: CustomProvider[];
  env?: Record<string, string>;
  providerIcons?: Record<string, string>;
  fallbackImageCountBudget?: number | "off";
}

export function buildConfigExport(settings: Settings, appVersion: string, includeSecrets = false): ModelConfigExport {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    app: { version: appVersion },
    providers: settings.providers.map((p) => redactProvider(p, includeSecrets)),
    ...(Object.keys(settings.env).length > 0 ? { env: includeSecrets ? { ...settings.env } : Object.fromEntries(Object.keys(settings.env).map((k) => [k, REDACTED])) } : {}),
    ...(settings.providerIcons ? { providerIcons: { ...settings.providerIcons } } : {}),
    ...(settings.fallbackImageCountBudget !== undefined ? { fallbackImageCountBudget: settings.fallbackImageCountBudget } : {}),
  };
}

export interface ImportProviderDiff {
  id: string;
  action: "add" | "overwrite" | "conflict" | "builtin" | "invalid";
  reason?: string;
}

export interface ImportPlan {
  providers: ImportProviderDiff[];
  env: Array<{ key: string; value: string; action: "add" | "overwrite" | "invalid"; reason?: string }>;
  validProviders: CustomProvider[];
}

export function planConfigImport(payload: unknown, current: Settings, builtinIds: string[]): ImportPlan {
  const obj = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
  const rawProviders = Array.isArray(obj.providers) ? obj.providers : [];
  const currentById = new Map(current.providers.map((p) => [p.id.toLowerCase(), p]));
  const builtin = new Set(builtinIds.map((id) => id.toLowerCase()));
  const providers: ImportProviderDiff[] = [];
  const validProviders: CustomProvider[] = [];
  for (const raw of rawProviders) {
    if (!raw || typeof raw !== "object") {
      providers.push({ id: "", action: "invalid", reason: t("格式不正确") });
      continue;
    }
    const p = raw as Partial<CustomProvider>;
    const id = String(p.id ?? "").trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(id)) {
      providers.push({ id, action: "invalid", reason: t("服务 ID 不合法") });
      continue;
    }
    const existing = currentById.get(id.toLowerCase());
    if (existing && JSON.stringify(existing) === JSON.stringify(p)) {
      providers.push({ id, action: "overwrite", reason: t("与当前配置一致") });
    } else if (existing) {
      providers.push({ id, action: "conflict" });
    } else if (builtin.has(id.toLowerCase())) {
      providers.push({ id, action: "builtin" });
    } else {
      providers.push({ id, action: "add" });
    }
    const safe = { ...p, id, models: Array.isArray(p.models) ? p.models : [] };
    if (safe.apiKey === REDACTED) delete safe.apiKey;
    validProviders.push(safe);
  }
  const env = obj.env && typeof obj.env === "object" ? parseEnvText(
    Object.entries(obj.env as Record<string, unknown>).map(([k, v]) => `${k}=${String(v ?? "")}`).join("\n"),
    current.env,
  ).map((item) => ({
    key: item.key,
    value: item.value,
    action: item.value === REDACTED ? "invalid" as const : item.kind,
    reason: item.value === REDACTED ? t("脱敏值，已跳过") : item.reason,
  })) : [];
  return { providers, env, validProviders };
}

export type MergeStrategy = "skip" | "overwrite" | "rename";

export function mergeImportedProviders(
  plan: ImportPlan,
  current: CustomProvider[],
  strategy: MergeStrategy,
): CustomProvider[] {
  const byId = new Map(current.map((p) => [p.id.toLowerCase(), p]));
  const existingIds = new Set(byId.keys());
  for (const item of plan.validProviders) {
    const key = item.id.toLowerCase();
    if (existingIds.has(key)) {
      if (strategy === "skip") continue;
      if (strategy === "rename") {
        let n = 2;
        let candidate = `${item.id}-import${n}`;
        while (existingIds.has(candidate.toLowerCase())) candidate = `${item.id}-import${++n}`;
        const renamed = { ...item, id: candidate };
        byId.set(candidate.toLowerCase(), renamed);
        existingIds.add(candidate.toLowerCase());
        continue;
      }
    }
    byId.set(key, item);
    existingIds.add(key);
  }
  return [...byId.values()];
}

export function normalizeYmlProviders(raw: unknown): CustomProvider[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomProvider[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = { ...(item as Record<string, unknown>) };
    const id = String(entry.id ?? "").trim();
    delete entry.id;
    delete entry.name;
    if (!id) continue;
    out.push({ id, ...(entry as Omit<CustomProvider, "id">), models: Array.isArray(entry.models) ? entry.models as CustomModelConfig[] : [] });
  }
  return out;
}
