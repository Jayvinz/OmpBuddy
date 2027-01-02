import type {
  CustomModelConfig,
  CustomProvider,
  LoginProviderInfo,
  OmpModelRow,
  ProviderCatalog,
  ProviderCatalogProvider,
  ProviderHealthMap,
} from "../types";
import { effectiveHealth } from "./modelHealth";
import { t } from "./i18n";

export type CredentialMode = "key" | "env" | "command" | "none" | "oauth";

export function credentialModeOf(
  provider: Pick<CustomProvider, "apiKey" | "auth" | "credentialMode"> | undefined,
): CredentialMode {
  if (provider?.auth === "none") return "none";
  if (provider?.auth === "oauth") return "oauth";
  const key = provider?.apiKey?.trim() ?? "";
  const inferred: CredentialMode = key.startsWith("!")
    ? "command"
    : /^[A-Za-z_][A-Za-z0-9_]*$/.test(key)
      ? "env"
      : "key";
  const explicit = provider?.credentialMode;
  if (explicit === "key" || explicit === "env" || explicit === "command") {
    // A mode the user picked explicitly wins over content sniffing, so an empty env var name
    // (or a literal key that happens to look like an env var name) does not bounce the radio.
    return explicit;
  }
  return inferred;
}

/**
 * Switch a provider's credential mode while remembering the raw value of every mode
 * that was visited (so switching key -> env -> key restores the typed key).
 * Returns a new provider where `auth` and `apiKey` are removed (not set to undefined)
 * whenever the target mode does not use them; spread-merging a result with `undefined`
 * fields would otherwise keep the stale value.
 */
export function switchCredentialMode(
  provider: CustomProvider,
  target: CredentialMode,
  cache: Partial<Record<CredentialMode, string>>,
): { provider: CustomProvider; cache: Partial<Record<CredentialMode, string>> } {
  const current = credentialModeOf(provider);
  const nextCache: Partial<Record<CredentialMode, string>> = { ...cache, [current]: provider.apiKey ?? "" };
  if (current === target) return { provider, cache: nextCache };
  const next: CustomProvider = { ...provider, credentialMode: target };
  if (target === "key" || target === "env" || target === "command") {
    next.apiKey = nextCache[target] ?? (target === "command" ? "!" : "");
    delete next.auth;
  } else {
    delete next.apiKey;
    next.auth = target;
  }
  return { provider: next, cache: nextCache };
}

export function isEnvVarName(value: string | undefined): boolean {
  return !!value && /^[A-Za-z_][A-Za-z0-9_]*$/.test(value.trim());
}

export function isCommandSecret(value: string | undefined): boolean {
  return !!value?.trim().startsWith("!");
}

export interface ProviderStatus {
  primary: string;
  tone: "ok" | "warn" | "err" | "muted" | "accent";
  badge?: string;
  credentialSource?: string;
}

export interface ProviderStatusInput {
  id: string;
  catalog: ProviderCatalog | null;
  providers: CustomProvider[];
  env: Record<string, string>;
  systemEnvVars: string[];
  loginProviders: LoginProviderInfo[];
  disabledProviders: string[];
  modelRows: OmpModelRow[];
  health: ProviderHealthMap | null;
  catalogReady: boolean;
}

export function deriveProviderStatus(input: ProviderStatusInput): ProviderStatus {
  const { id, catalog, providers, env, systemEnvVars, loginProviders, disabledProviders, modelRows, health } = input;
  const meta = catalog?.providers.find((p) => p.id === id);
  const override = providers.find((p) => p.id === id);
  const isCustom = !meta && !!override;
  const hasOverride = !!meta && !!override;
  const disabled = disabledProviders.includes(id);
  const login = loginProviders.find((p) => p.id === id);
  const stored = login?.authenticated === true;
  const loginable = !!login && login.available !== false;
  const hasModels = modelRows.some((m) => m.provider === id);
  const hp = effectiveHealth(health, override);
  const failed = hp.record?.status === "failed" && !hp.stale;
  const envApp = (meta?.envVars ?? []).filter((key) => env[key]?.trim());
  const envSystem = (meta?.envVars ?? []).filter((key) => !env[key]?.trim() && systemEnvVars.includes(key));
  const cfgMode = override ? credentialModeOf(override) : undefined;
  const cfgResolved = cfgMode === "none" || cfgMode === "oauth" || (cfgMode === "key" && !!override?.apiKey?.trim())
    || (cfgMode === "env" && override?.apiKey && (env[override.apiKey] || systemEnvVars.includes(override.apiKey)))
    || (cfgMode === "command" && (override?.apiKey?.length ?? 0) > 1);
  const missingEnv = cfgMode === "env" && !!override?.apiKey && !env[override.apiKey] && !systemEnvVars.includes(override.apiKey);
  const credentialSource = cfgMode === "none" ? "无需认证"
    : cfgMode === "command" ? "命令型凭据（!command）"
      : cfgMode === "key" ? "配置内 Key（models.yml）"
        : cfgMode === "env" ? (missingEnv ? "环境变量未设置" : "应用内环境变量")
          : envApp.length ? "应用内环境变量"
            : envSystem.length ? "系统环境变量"
              : stored ? "已有已存凭据"
                : undefined;
  const hasCredential = !!(
    cfgResolved || envApp.length || envSystem.length || stored || meta?.allowUnauthenticated || meta?.local
  );
  const sourceBadge = credentialSource;

  if (disabled) return { primary: "已停用", tone: "muted", badge: hasOverride ? "覆盖中" : isCustom ? "自定义" : undefined, credentialSource };
  if (hasOverride) return { primary: "覆盖中", tone: "accent", badge: failed ? "测试失败" : sourceBadge, credentialSource };
  if (isCustom) return { primary: "自定义", tone: "accent", badge: failed ? "测试失败" : sourceBadge, credentialSource };
  if (missingEnv) return { primary: "环境变量未设置", tone: "err", credentialSource };
  if (hasCredential && hasModels) return { primary: "可用", tone: "ok", badge: sourceBadge, credentialSource };
  if (hasCredential && !input.catalogReady) return { primary: "已配置 · 未验证", tone: "muted", badge: sourceBadge, credentialSource };
  if (hasCredential) return { primary: "已配置 · 未发现模型", tone: "warn", badge: sourceBadge, credentialSource };
  if (stored) return { primary: "已有已存凭据 · 未发现模型", tone: "warn", badge: "账号数", credentialSource };
  return { primary: "未配置", tone: "muted", badge: loginable ? "可登录" : undefined, credentialSource };
}

export function newProviderDraft(id = "", overrides: Partial<CustomProvider> = {}): CustomProvider {
  return { id, name: "", models: [], ...overrides };
}

export function newModelDraft(id = ""): CustomModelConfig {
  return { id };
}

export function modelFromRow(row: OmpModelRow): CustomModelConfig {
  // Per PRD §9.8: only write explicit fields; omit thinking/compat (row compat is redacted,
  // and row thinking is only an effort list without mode) so catalog defaults stay inherited.
  const out: CustomModelConfig = { id: row.id };
  if (row.name && row.name !== row.id) out.name = row.name;
  if (row.kind && row.kind !== "chat") out.kind = row.kind;
  if (row.reasoning === false) out.reasoning = false;
  if (row.contextWindow !== undefined) out.contextWindow = row.contextWindow;
  if (row.maxTokens !== undefined) out.maxTokens = row.maxTokens;
  if (row.input?.length && !(row.input.length === 2 && row.input.includes("text") && row.input.includes("image"))) {
    out.input = row.input;
  }
  if (row.cost && ["input", "output", "cacheRead", "cacheWrite"].every((k) => typeof row.cost?.[k] === "number")) {
    out.cost = {
      input: row.cost.input!,
      output: row.cost.output!,
      cacheRead: row.cost.cacheRead!,
      cacheWrite: row.cost.cacheWrite!,
    };
  }
  return out;
}

export function referenceSummary(
  selector: string,
  modelRoles: Record<string, string>,
  fallbackChains: Record<string, string[]>,
): string[] {
  const refs: string[] = [];
  if (modelRoles.default === selector) refs.push(t("默认模型"));
  for (const [role, value] of Object.entries(modelRoles)) {
    if (role !== "default" && value === selector) refs.push(t("角色 {role}", { role }));
  }
  for (const [role, chain] of Object.entries(fallbackChains)) {
    if (chain.some((item) => item === selector || item.split(":")[0] === selector)) refs.push(t("备用链 {role}", { role }));
  }
  return refs;
}

function hasAnyProviderSetting(provider: CustomProvider): boolean {
  const keys: Array<keyof CustomProvider> = [
    "apiKey", "auth", "baseUrl", "api", "authHeader", "headers", "compat", "discovery", "modelOverrides",
    "remoteCompaction", "disableStrictTools", "guardrailIdentifier", "guardrailVersion", "guardrailTrace",
    "requestMetadata", "transport", "extra",
  ];
  return keys.some((key) => {
    const value = provider[key];
    return value !== undefined && value !== null && value !== "" && (!Array.isArray(value) || value.length > 0) &&
      (!(typeof value === "object" && !Array.isArray(value)) || Object.keys(value).length > 0);
  });
}

export function validateProvidersLocal(providers: CustomProvider[]): string[] {
  const errors: string[] = [];
  const seen = new Map<string, number>();
  providers.forEach((provider, index) => {
    const label = provider.name?.trim() || provider.id || `#${index + 1}`;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(provider.id)) {
      errors.push(t("{label}：服务 ID 只能包含字母、数字、点、下划线和连字符", { label }));
    }
    const key = provider.id.toLowerCase();
    const previous = seen.get(key);
    if (previous !== undefined) errors.push(t("{label}：服务 ID 与 #{value} 重复", { label, value: previous + 1 }));
    else seen.set(key, index);
    const models = provider.models ?? [];
    const seenModels = new Set<string>();
    models.forEach((model, i) => {
      if (!model.id?.trim() || /\s/.test(model.id)) errors.push(t("{label}：第 {value} 个模型缺少 ID", { label, value: i + 1 }));
      else if (seenModels.has(model.id)) errors.push(t("{label}：模型 ID \"{modelId}\" 重复", { label, modelId: model.id }));
      else seenModels.add(model.id);
      if (model.cost && ["input", "output", "cacheRead", "cacheWrite"].some((k) => typeof model.cost?.[k] !== "number")) {
        errors.push(t("{label} / {modelId}：cost 必须包含完整且非负的 input / output / cacheRead / cacheWrite", { label, modelId: model.id }));
      }
      if (model.thinking) {
        const hasRange = !!model.thinking.efforts?.length || !!model.thinking.levels?.length
          || (model.thinking.minLevel !== undefined && model.thinking.maxLevel !== undefined);
        if (!hasRange) errors.push(t("{label} / {modelId}：thinking 必须至少选择 efforts", { label, modelId: model.id }));
      }
      if (model.maxContextWindow && model.contextWindow && model.maxContextWindow < model.contextWindow) {
        errors.push(t("{label} / {modelId}：maxContextWindow 不能小于 contextWindow", { label, modelId: model.id }));
      }
      if (!provider.api && !provider.type && !model.api) {
        errors.push(t("{label} / {modelId}：未指定 api（服务商或模型级至少设置一处）", { label, modelId: model.id }));
      }
    });
    if (models.length > 0) {
      if (!provider.baseUrl?.trim()) errors.push(t("{label}：定义了模型时必须填写 Base URL", { label }));
      const auth = provider.auth ?? "apiKey";
      if (!provider.apiKey?.trim() && auth !== "none" && auth !== "oauth") {
        errors.push(t("{label}：定义了模型时需要 API Key（或选择无需认证 / OAuth）", { label }));
      }
    } else if (!hasAnyProviderSetting(provider)) {
      errors.push(t("{label}：至少填写 Base URL、API Key、auth: none、discovery 或模型列表之一", { label }));
    }
    if (provider.discovery && provider.discovery.type !== "proxy" && !provider.api && !provider.type) {
      errors.push(t("{label}：启用发现时 provider 需要 api 或 type（proxy 除外）", { label }));
    }
  });
  return errors;
}

export function catalogGroupLabel(group: ProviderCatalogProvider["group"]): string {
  switch (group) {
    case "recommended": return "优先推荐";
    case "api-key": return "API Key";
    case "oauth": return "订阅登录";
    case "local": return "本地引擎";
    case "gateway": return "网关与聚合";
    case "cloud": return "云平台";
    default: return "其他";
  }
}
