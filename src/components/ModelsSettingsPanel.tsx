import { useEffect, useMemo, useState } from "react";
import { Eye, EyeOff, FlaskConical, Plus, RefreshCw, Trash2 } from "lucide-react";
import { api, unwrap } from "../bridge";
import { envEntriesToRecord } from "../lib/modelConfig";
import { ModelRolesPanel } from "./ModelRolesPanel";
import type {
  AppInfo,
  CustomModelConfig,
  CustomProvider,
  EnvEntry,
  KernelState,
  OmpSettingChange,
  OmpModelRow,
  OmpModelsRunResult,
  OmpSettingsSnapshot,
  RoleMatrixData,
  Toast,
} from "../types";
import { t } from "../lib/i18n";

const EMPTY_MODELS: OmpModelRow[] = [];
const API_TYPES = [
  "openai-completions",
  "openai-responses",
  "azure-openai-responses",
  "anthropic-messages",
  "google-generative-ai",
];
const DISCOVERY_TYPES = [
  "ollama",
  "llama.cpp",
  "lm-studio",
  "openai-models-list",
  "proxy",
  "litellm",
  "openrouter",
  "apple-foundation-models",
];
const INPUT_MODALITIES = ["text", "image", "audio", "video"];
const PROVIDER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED_ENV_NAMES: Record<string, true> = {
  PI_CONFIG_ROOT: true,
  PI_CODING_AGENT_DIR: true,
  PI_CONFIG_DIR: true,
  PI_PROFILE: true,
  OMP_PROFILE: true,
  PI_NO_PTY: true,
  NODE_OPTIONS: true,
  ELECTRON_RUN_AS_NODE: true,
};

type CredentialMode = "key" | "env" | "command" | "none" | "oauth";

function credentialModeOf(provider: CustomProvider): CredentialMode {
  if (provider.auth === "none") return "none";
  if (provider.auth === "oauth") return "oauth";
  if (provider.apiKey?.startsWith("!")) return "command";
  if (provider.apiKey && /^[A-Za-z_][A-Za-z0-9_]*$/.test(provider.apiKey)) return "env";
  return "key";
}

function newProvider(): CustomProvider {
  return { id: "", name: "", api: "openai-completions", baseUrl: "", apiKey: "", models: [] };
}

function newModel(): CustomModelConfig {
  return { id: "", name: "", reasoning: true, contextWindow: 128_000, maxTokens: 16_384, input: ["text", "image"] };
}

function modelFromRow(row: OmpModelRow): CustomModelConfig {
  return {
    id: row.id,
    name: row.name || row.id,
    reasoning: row.reasoning !== false,
    contextWindow: row.contextWindow && row.contextWindow > 0 ? row.contextWindow : 128_000,
    maxTokens: row.maxTokens && row.maxTokens > 0 ? row.maxTokens : 16_384,
    input: row.input && row.input.length > 0 ? row.input : ["text", "image"],
  };
}

function parseObjectText(text: string): { value?: Record<string, unknown>; error?: string } {
  if (!text.trim()) return {};
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { error: t("需要 JSON 对象") };
    return { value: parsed as Record<string, unknown> };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

function describeTestResult(result: OmpModelsRunResult, hasDiscovery: boolean): string {
  if (!result.ok) return t("连接测试失败");
  if (result.configInvalid) return t("配置被 omp 判定无效");
  if (result.probe?.status === "skipped") return t("配置校验通过（命令型凭据未执行）");
  if (result.probe?.status === "unsupported") {
    return t("接口可达，但未提供 /models（HTTP {value}）", { value: result.probe.httpStatus ?? 404 });
  }
  if (result.probe?.status === "ok") return t("连接测试通过（HTTP {value}）", { value: result.probe.httpStatus ?? 200 });
  return hasDiscovery ? t("校验与发现通过") : t("配置校验通过");
}

function objectText(value: unknown): string {
  if (value === undefined) return "";
  if (!value || typeof value !== "object") return "";
  return JSON.stringify(value, null, 2);
}

interface JsonObjectFieldProps {
  label: string;
  value: Record<string, unknown> | undefined;
  placeholder?: string;
  rows?: number;
  onChange: (value: Record<string, unknown> | undefined) => void;
  onError: (message: string | null) => void;
}

function JsonObjectField({ label, value, placeholder, rows = 2, onChange, onError }: JsonObjectFieldProps) {
  const external = objectText(value);
  const [text, setText] = useState(external);
  useEffect(() => {
    setText(external);
  }, [external]);
  return (
    <label className="mdl-field mdl-span-2">
      <span>{label}</span>
      <textarea
        className="mdl-input mdl-textarea mono"
        rows={rows}
        value={text}
        placeholder={placeholder ?? "{}"}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          const parsed = parseObjectText(next);
          if (parsed.error) {
            onError(t("{label}：{error}", { label: label, error: parsed.error }));
            return;
          }
          onError(null);
          onChange(parsed.value);
        }}
      />
    </label>
  );
}

interface ModelsSettingsPanelProps {
  workspace: string;
  providers: CustomProvider[];
  onChangeProviders: (providers: CustomProvider[]) => void;
  envEntries: EnvEntry[];
  onChangeEnvEntries: (entries: EnvEntry[]) => void;
  appInfo: AppInfo | null;
  defaultModel: string;
  refreshTick?: number;
  onDefaultModelChange: (selector: string) => void;
  onSelectSection: (section: "omp:model" | "omp:providers") => void;
  onDisabledProvidersChange?: (providers: string[]) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onErrorsChange: (errors: string[]) => void;
  ompSnapshot: OmpSettingsSnapshot | null;
  ompLoading: boolean;
  ompError: string;
  ompChanges: Record<string, OmpSettingChange>;
  onOmpDraftChange: (key: string, change: OmpSettingChange | null) => void;
  kernelState: KernelState | null;
  loadRoleData: (workspace: string) => Promise<RoleMatrixData>;
}

export function ModelsSettingsPanel({
  workspace,
  providers,
  onChangeProviders,
  envEntries,
  onChangeEnvEntries,
  appInfo,
  defaultModel,
  refreshTick = 0,
  onDefaultModelChange,
  onSelectSection,
  onDisabledProvidersChange,
  onToast,
  onErrorsChange,
  ompSnapshot,
  ompLoading,
  ompError,
  ompChanges,
  onOmpDraftChange,
  kernelState,
  loadRoleData,
}: ModelsSettingsPanelProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [catalog, setCatalog] = useState<OmpModelsRunResult | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [testResult, setTestResult] = useState<OmpModelsRunResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [disabledProviders, setDisabledProviders] = useState<string[]>([]);
  const [jsonErrors, setJsonErrors] = useState<Record<string, string>>({});
  const [credentialModes, setCredentialModes] = useState<Record<number, CredentialMode>>({});
  const [showKey, setShowKey] = useState(false);
  const [revealedEnv, setRevealedEnv] = useState<Record<number, boolean>>({});

  const loadCatalog = async (refresh: boolean) => {
    setCatalogLoading(true);
    setCatalogError("");
    try {
      const result = await unwrap(api.runOmpModels({ mode: refresh ? "refresh" : "list", workspace, kind: "all" }));
      setCatalog(result);
      setCatalogError(result.ok ? "" : (result.message ?? t("omp models 执行失败")));
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : String(err));
    } finally {
      setCatalogLoading(false);
    }
  };

  useEffect(() => {
    void loadCatalog(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick, workspace]);

  // The chat catalog stays the provider UI source; non-chat rows feed the role matrix kind roles.
  const chatModels = useMemo(
    () => (catalog?.models ?? []).filter((model) => (model.kind ?? "chat") === "chat"),
    [catalog],
  );

  const snapshotDisabled = useMemo(() => {
    const entry = ompSnapshot?.entries.find((item) => item.id === "disabledProviders");
    return Array.isArray(entry?.value) ? entry.value.map((item) => String(item)) : [];
  }, [ompSnapshot]);

  useEffect(() => {
    if (ompSnapshot) setDisabledProviders(snapshotDisabled);
  }, [ompSnapshot, snapshotDisabled]);

  useEffect(() => {
    if (selectedIndex >= providers.length) setSelectedIndex(Math.max(0, providers.length - 1));
  }, [providers.length, selectedIndex]);

  useEffect(() => {
    setJsonErrors({});
    setCredentialModes({});
    setTestResult(null);
    setShowKey(false);
  }, [selectedIndex, providers.length]);

  useEffect(() => {
    if (!showKey) return;
    const timer = window.setTimeout(() => setShowKey(false), 10_000);
    return () => window.clearTimeout(timer);
  }, [showKey]);

  const errors = useMemo(() => {
    const list: string[] = [];
    const seenIds = new Map<string, number>();
    providers.forEach((provider, index) => {
      const label = provider.name || provider.id || t("服务商 #{value}", { value: index + 1 });
      const id = provider.id.trim();
      if (!id) list.push(t("{label}：缺少服务 ID（provider）", { label: label }));
      else if (!PROVIDER_ID_PATTERN.test(id)) list.push(t("{label}：服务 ID 只能包含字母、数字、点、下划线和连字符", { label: label }));
      else {
        const lower = id.toLowerCase();
        if (seenIds.has(lower)) list.push(t("{label}：服务 ID 与 #{value} 重复", { label: label, value: (seenIds.get(lower) ?? 0) + 1 }));
        else seenIds.set(lower, index);
      }
      if (provider.models.length > 0 && !provider.baseUrl?.trim()) {
        list.push(t("{label}：定义了模型时必须填写 Base URL", { label: label }));
      }
      const hasSettings =
        !!provider.baseUrl?.trim() ||
        !!provider.apiKey?.trim() ||
        provider.auth === "none" ||
        provider.models.length > 0 ||
        !!provider.discovery ||
        Object.keys(provider.headers ?? {}).length > 0 ||
        Object.keys(provider.compat ?? {}).length > 0 ||
        Object.keys(provider.modelOverrides ?? {}).length > 0 ||
        Object.keys(provider.extra ?? {}).length > 0;
      if (!hasSettings) {
        list.push(t("{label}：至少填写 Base URL、API Key、auth: none、discovery 或模型列表之一", { label: label }));
      }
      const needsKey =
        provider.models.length > 0 && provider.auth !== "none" && provider.auth !== "oauth" && !provider.apiKey?.trim();
      if (needsKey) list.push(t("{label}：定义了模型时需要 API Key（或选择无需认证 / OAuth）", { label: label }));
      const mode = credentialModes[index] ?? credentialModeOf(provider);
      if (mode === "env" && provider.apiKey && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(provider.apiKey)) {
        list.push(t("{label}：环境变量名不合法", { label: label }));
      }
      if (mode === "command" && provider.apiKey && !provider.apiKey.trim().startsWith("!")) {
        list.push(t("{label}：命令型凭据需以 ! 开头", { label: label }));
      }
      const seenModels = new Set<string>();
      provider.models.forEach((model, modelIndex) => {
        const modelId = model.id.trim();
        if (!modelId) list.push(t("{label}：第 {value} 个模型缺少 ID", { label: label, value: modelIndex + 1 }));
        else if (/\s/.test(modelId)) list.push(t("{label}：模型 ID \"{modelId}\" 不能包含空白字符", { label: label, modelId: modelId }));
        else if (seenModels.has(modelId)) list.push(t("{label}：模型 ID \"{modelId}\" 重复", { label: label, modelId: modelId }));
        seenModels.add(modelId);
      });
    });
    const seenEnv = new Map<string, number>();
    envEntries.forEach((entry, index) => {
      const key = entry.key.trim();
      const value = entry.value.trim();
      if (!key && !value) return;
      if (!key) {
        list.push(t("环境变量 #{value}：缺少名称", { value: index + 1 }));
      } else if (!ENV_KEY_PATTERN.test(key)) {
        list.push(t("环境变量 {key}：名称不合法（仅字母、数字、下划线，不能以数字开头）", { key: key }));
      } else if (RESERVED_ENV_NAMES[key.toUpperCase()] || key.toUpperCase().startsWith("PB_")) {
        list.push(t("环境变量 {key}：名称被 OmpBuddy / omp 保留，不能使用", { key: key }));
      } else {
        const lower = key.toLowerCase();
        if (seenEnv.has(lower)) list.push(t("环境变量 {key}：名称重复", { key: key }));
        else seenEnv.set(lower, index);
      }
      if (key && !value) list.push(t("环境变量 {key}：Value 不能为空", { key: key }));
    });
    for (const message of Object.values(jsonErrors)) list.push(message);
    return list;
  }, [providers, jsonErrors, credentialModes, envEntries]);

  useEffect(() => {
    onErrorsChange(errors);
  }, [errors, onErrorsChange]);

  const selected = providers[selectedIndex];
  const selectedMode = selected ? (credentialModes[selectedIndex] ?? credentialModeOf(selected)) : "key";

  const updateProvider = (index: number, patch: Partial<CustomProvider>) => {
    onChangeProviders(providers.map((provider, i) => (i === index ? { ...provider, ...patch } : provider)));
  };

  const updateModel = (providerIndex: number, modelIndex: number, patch: Partial<CustomModelConfig>) => {
    const provider = providers[providerIndex];
    if (!provider) return;
    updateProvider(providerIndex, {
      models: provider.models.map((model, i) => (i === modelIndex ? { ...model, ...patch } : model)),
    });
  };

  const setCredentialMode = (index: number, mode: CredentialMode) => {
    const provider = providers[index];
    if (!provider) return;
    setCredentialModes((prev) => ({ ...prev, [index]: mode }));
    if (mode === "none") updateProvider(index, { auth: "none", apiKey: undefined });
    else if (mode === "oauth") updateProvider(index, { auth: "oauth", apiKey: undefined });
    else updateProvider(index, { auth: undefined, apiKey: provider.apiKey ?? "" });
  };

  const setDisabled = (id: string, disabled: boolean) => {
    if (disabled && defaultModel.startsWith(`${id}/`)) {
      onToast("warning", t("默认模型 {defaultModel} 属于 {id}，请先更换默认模型并保存后再停用", { defaultModel: defaultModel, id: id }), t("无法停用"));
      return;
    }
    const next = disabled
      ? [...new Set([...disabledProviders, id])]
      : disabledProviders.filter((item) => item !== id);
    setDisabledProviders(next);
    onDisabledProvidersChange?.(next);
  };

  const runTest = async () => {
    if (!selected) return;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await unwrap(
        api.runOmpModels({
          mode: "test",
          providers: [selected],
          targetProvider: selected.id.trim() || undefined,
          targetCredentialMode: selectedMode,
          workspace,
          env: envEntriesToRecord(envEntries),
        }),
      );
      setTestResult(result);
      const valid = result.ok && !result.configInvalid;
      onToast(
        valid ? "success" : "error",
        valid
          ? t("{value} · {value2}s · 发现 {length} 个模型", { value: describeTestResult(result, !!selected.discovery), value2: (result.durationMs / 1000).toFixed(1), length: result.models.length })
          : (result.message ?? t("测试失败")),
        selected.name || selected.id || t("模型服务"),
      );
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("测试失败"));
    } finally {
      setTesting(false);
    }
  };

  const appendModels = (rows: OmpModelRow[]) => {
    if (!selected) return;
    const existing = new Set(selected.models.map((model) => model.id));
    const additions = rows.filter((row) => !existing.has(row.id)).map(modelFromRow);
    if (additions.length === 0) {
      onToast("info", t("没有可添加的新模型"));
      return;
    }
    updateProvider(selectedIndex, { models: [...selected.models, ...additions] });
    onToast("success", t("已添加 {length} 个模型", { length: additions.length }));
  };

  const solidifyDiscovered = (rows: OmpModelRow[]) => {
    if (!selected) return;
    updateProvider(selectedIndex, {
      models: rows.map(modelFromRow),
      discovery: undefined,
    });
    onToast("success", t("已固化 {length} 个发现模型到手动列表", { length: rows.length }));
  };

  const discoveredRows: OmpModelRow[] = useMemo(() => {
    if (!selected) return [];
    const byId = new Map<string, OmpModelRow>();
    const id = selected.id.trim();
    for (const model of chatModels) {
      if (id && model.provider === id) byId.set(model.id, model);
    }
    if (testResult?.ok) {
      for (const model of testResult.models) byId.set(model.id, model);
    }
    return [...byId.values()];
  }, [selected, chatModels, testResult]);

  const defaultOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const model of chatModels) {
      map.set(`${model.provider}/${model.id}`, `${model.provider}/${model.id}${model.name ? ` · ${model.name}` : ""}`);
    }
    for (const provider of providers) {
      for (const model of provider.models) {
        if (!model.id.trim()) continue;
        const selector = `${provider.id.trim()}/${model.id.trim()}`;
        if (!map.has(selector)) map.set(selector, selector);
      }
    }
    if (defaultModel && !map.has(defaultModel)) map.set(defaultModel, t("{defaultModel}（未在当前目录中）", { defaultModel: defaultModel }));
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [chatModels, providers, defaultModel]);

  const builtinProviders = useMemo(() => {
    const counts = new Map<string, number>();
    const customIds = new Set(providers.map((provider) => provider.id.trim()));
    for (const model of chatModels) {
      if (customIds.has(model.provider)) continue;
      counts.set(model.provider, (counts.get(model.provider) ?? 0) + 1);
    }
    for (const id of disabledProviders) if (!customIds.has(id) && !counts.has(id)) counts.set(id, 0);
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [chatModels, providers, disabledProviders]);

  const warningCount = (catalog?.warnings.length ?? 0) + (catalog?.discoveryFailures.length ?? 0);

  return (
    <div className="mdl">
      <section className="mdl-card mdl-hero">
        <div className="mdl-hero-main">
          <div className="mdl-eyebrow">{t("默认模型 · omp modelRoles.default")}</div>
          <div className="mdl-hero-row">
            <select
              className="mdl-select mdl-select-lg"
              value={defaultModel}
              onChange={(event) => onDefaultModelChange(event.target.value)}
            >
              <option value="">{t("（未设置，由 omp 自动选择）")}</option>
              {defaultOptions.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <button type="button" className="mdl-link-btn" onClick={() => onSelectSection("omp:model")}>
              {t("omp 模型设置与预设…")}</button>
          </div>
          <p className="mdl-hint">
            {t("写入")}<code>config.yml</code> {" "}{t("的")}{" "}<code>modelRoles.default</code>{t("，与 omp 原生默认模型角色一致；保存后新建任务直接生效。")}</p>
        </div>
        <div className="mdl-hero-side">
          <div className="mdl-catalog-line">
            <span
              className={`mdl-dot ${catalogError || (catalog && !catalog.ok) ? "is-err" : warningCount > 0 ? "is-warn" : "is-ok"}`}
            />
            <span className="mdl-catalog-text">
              {catalogLoading
                ? t("正在读取模型目录…")
                : catalogError
                  ? t("模型目录不可用")
                    : catalog
                      ? t("{length} 个对话模型 · {warningCount} 条告警", { length: chatModels.length, warningCount: warningCount })
                    : t("未加载")}
            </span>
            <button type="button" className="mdl-btn mdl-btn-ghost" disabled={catalogLoading} onClick={() => void loadCatalog(true)}>
              <RefreshCw size={13} className={catalogLoading ? "mdl-spin" : ""} /> {t("刷新")}</button>
          </div>
          {catalogError && <div className="mdl-alert is-error">{catalogError}</div>}
          {catalog && warningCount > 0 && (
            <details className="mdl-alert is-warn" open>
              <summary>{t("查看")}{" "}{warningCount} {" "}{t("条 omp 告警")}</summary>
              <pre>
                {[
                  ...catalog.warnings,
                  ...catalog.discoveryFailures.map((item) => t("{provider} 模型发现失败（{status}）：{error}", { provider: item.provider, status: item.status, error: item.error })),
                ].join("\n")}
              </pre>
            </details>
          )}
          {catalog && warningCount === 0 && catalog.ok && !catalogError && (
            <div className="mdl-catalog-ok">{t("原生 omp models 加载正常，无告警")}</div>
          )}
        </div>
      </section>

      <ModelRolesPanel
        workspace={workspace}
        snapshot={ompSnapshot}
        loading={ompLoading}
        error={ompError}
        changes={ompChanges}
        onDraftChange={onOmpDraftChange}
        defaultModel={defaultModel}
        onDefaultModelChange={onDefaultModelChange}
        kernelState={kernelState}
        loadRoleData={loadRoleData}
        catalogModels={catalog?.models ?? EMPTY_MODELS}
        catalogLoading={catalogLoading}
        catalogError={catalogError}
        onRefreshCatalog={() => void loadCatalog(true)}
      />

      <section className="mdl-card">
        <div className="mdl-card-head">
          <div>
            <div className="mdl-card-title">{t("自定义服务商")}</div>
            <p className="mdl-hint">
              {t("写入")}<code>models.yml</code>{t("；与内置服务商同名即覆盖其配置，未填写的原生字段可在高级设置透传。")}</p>
          </div>
          <button
            type="button"
            className="mdl-btn mdl-btn-primary"
            onClick={() => {
              const next = [...providers, newProvider()];
              onChangeProviders(next);
              setSelectedIndex(next.length - 1);
            }}
          >
            <Plus size={14} /> {t("添加服务商")}</button>
        </div>

        <div className="mdl-provider-layout">
          <aside className="mdl-provider-list">
            {providers.length === 0 && (
              <div className="mdl-empty">
                {t("还没有自定义服务商。内置服务商只需填写环境变量 Key；这里用于任意 OpenAI / Anthropic 兼容网关或覆盖内置服务商。")}</div>
            )}
            {providers.map((provider, index) => {
              const disabled = disabledProviders.includes(provider.id.trim());
              const isDefault = !!defaultModel && defaultModel.startsWith(`${provider.id.trim()}/`);
              const label = (provider.name || provider.id || t("新")).trim().charAt(0).toUpperCase() || t("新");
              return (
                <button
                  type="button"
                  key={index}
                  className={`mdl-provider-item ${index === selectedIndex ? "is-active" : ""}`}
                  onClick={() => setSelectedIndex(index)}
                >
                  <span className="mdl-avatar">{label}</span>
                  <span className="mdl-provider-text">
                    <strong>{provider.name || provider.id || t("新的模型服务")}</strong>
                    <small className="mono">{provider.id || t("未命名")}</small>
                  </span>
                  <span className="mdl-provider-flags">
                    {isDefault && <span className="mdl-badge is-accent">{t("默认")}</span>}
                    {provider.discovery && <span className="mdl-badge">{t("发现")}</span>}
                    {disabled && <span className="mdl-badge is-muted">{t("停用")}</span>}
                  </span>
                </button>
              );
            })}

            {builtinProviders.length > 0 && (
              <>
                <div className="mdl-list-label">{t("内置服务商 · omp")}</div>
                {builtinProviders.map(([id, count]) => {
                  const disabled = disabledProviders.includes(id);
                  return (
                    <div key={id} className="mdl-builtin-row">
                      <span className="mdl-provider-text">
                        <strong>{id}</strong>
                        <small>{t("{count} 个模型", { count })}</small>
                      </span>
                      <label className="mdl-switch" title={disabled ? t("启用") : t("停用")}>
                        <input
                          type="checkbox"
                          checked={!disabled}
                          onChange={(event) => void setDisabled(id, !event.target.checked)}
                        />
                        <span />
                      </label>
                    </div>
                  );
                })}
                <p className="mdl-hint mdl-hint-sm">
                  {t("内置服务商模型来自 omp catalog；OAuth 登录可在终端运行")}<code>omp login</code>{t("。")}</p>
              </>
            )}
          </aside>

          <div className="mdl-provider-detail">
            {!selected && (
              <div className="mdl-placeholder">
                <span className="mdl-placeholder-icon">{t("＋")}</span>
                <strong>{t("选择或添加一个服务商")}</strong>
                <p className="mdl-hint">{t("自定义网关、代理覆盖或本地模型都可在这里配置。")}</p>
              </div>
            )}
            {selected && (
              <>
                <div className="mdl-detail-head">
                  <div className="mdl-detail-title">
                    <span className="mdl-avatar lg">{(selected.name || selected.id || t("新")).trim().charAt(0).toUpperCase() || t("新")}</span>
                    <div className="mdl-detail-text">
                      <strong>{selected.name || selected.id || t("新的模型服务")}</strong>
                      <small className="mono">{selected.id || t("未命名")}</small>
                    </div>
                  </div>
                  <div className="mdl-detail-actions">
                    <label className="mdl-switch-row" title={selected.id.trim() ? t("写入 config.yml.disabledProviders") : t("请先填写服务 ID")}>
                      <span>{disabledProviders.includes(selected.id.trim()) ? t("已停用") : t("已启用")}</span>
                      <span className="mdl-switch">
                        <input
                          type="checkbox"
                          checked={!disabledProviders.includes(selected.id.trim())}
                          disabled={!selected.id.trim()}
                          onChange={(event) => void setDisabled(selected.id.trim(), !event.target.checked)}
                        />
                        <span />
                      </span>
                    </label>
                    <button type="button" className="mdl-btn mdl-btn-outline" disabled={testing} onClick={() => void runTest()}>
                      <FlaskConical size={14} className={testing ? "mdl-spin" : ""} /> {testing ? t("测试中…") : t("测试连接")}
                    </button>
                    <button
                      type="button"
                      className="mdl-icon-btn is-danger"
                      title={t("删除服务商")}
                      onClick={() => {
                        const next = providers.filter((_, i) => i !== selectedIndex);
                        onChangeProviders(next);
                        setSelectedIndex(Math.max(0, Math.min(selectedIndex, next.length - 1)));
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>

                <div className="mdl-form-section">
                  <div className="mdl-section-title">{t("连接配置")}</div>
                  <div className="mdl-form-grid">
                    <label className="mdl-field mdl-span-2">
                      <span>Base URL</span>
                      <input
                        className="mdl-input mono"
                        value={selected.baseUrl ?? ""}
                        placeholder="https://api.example.com/v1"
                        onChange={(event) => updateProvider(selectedIndex, { baseUrl: event.target.value })}
                      />
                    </label>
                    <label className="mdl-field">
                      <span>{t("服务 ID（provider）")}</span>
                      <input
                        className="mdl-input mono"
                        value={selected.id}
                        placeholder={t("my-gateway（与内置同名即覆盖）")}
                        onChange={(event) => updateProvider(selectedIndex, { id: event.target.value })}
                      />
                    </label>
                    <label className="mdl-field">
                      <span>{t("显示名称（仅 OmpBuddy 展示）")}</span>
                      <input
                        className="mdl-input"
                        value={selected.name ?? ""}
                        placeholder="My Gateway"
                        onChange={(event) => updateProvider(selectedIndex, { name: event.target.value })}
                      />
                    </label>
                    <label className="mdl-field">
                      <span>{t("API 类型")}</span>
                      <select
                        className="mdl-select"
                        value={selected.api ?? "openai-completions"}
                        onChange={(event) => updateProvider(selectedIndex, { api: event.target.value })}
                      >
                        {API_TYPES.map((api) => (
                          <option key={api} value={api}>
                            {api}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="mdl-field">
                      <span>{t("认证方式")}</span>
                      <select
                        className="mdl-select"
                        value={selectedMode}
                        onChange={(event) => setCredentialMode(selectedIndex, event.target.value as CredentialMode)}
                      >
                        <option value="key">{t("直接填写 API Key")}</option>
                        <option value="env">{t("引用环境变量")}</option>
                        <option value="command">{t("命令型凭据（!command）")}</option>
                        <option value="none">{t("无需认证（auth: none）")}</option>
                        <option value="oauth">{t("OAuth（auth: oauth）")}</option>
                      </select>
                    </label>
                    {selectedMode === "key" && (
                      <label className="mdl-field mdl-span-2">
                        <span className="mdl-field-label-row">
                          API Key
                          <button type="button" className="mdl-link-btn" onClick={() => setShowKey((prev) => !prev)}>
                            {showKey ? t("隐藏") : t("显示")}
                          </button>
                        </span>
                        <input
                          className="mdl-input mono"
                          type={showKey ? "text" : "password"}
                          value={selected.apiKey ?? ""}
                          placeholder="sk-..."
                          autoComplete="off"
                          onChange={(event) => updateProvider(selectedIndex, { apiKey: event.target.value })}
                        />
                      </label>
                    )}
                    {selectedMode === "env" && (
                      <label className="mdl-field mdl-span-2">
                        <span>{t("环境变量名")}</span>
                        <input
                          className="mdl-input mono"
                          value={selected.apiKey ?? ""}
                          placeholder="DEEPSEEK_API_KEY"
                          onChange={(event) => updateProvider(selectedIndex, { apiKey: event.target.value })}
                        />
                        <span className="mdl-hint mdl-hint-sm">
                          <code>models.yml</code> {" "}{t("写入")}{" "}<code>apiKey: "{selected.apiKey || "ENV_NAME"}"</code>{t("，由 omp 请求时按整串精确匹配进程环境解析（不是明文 Key）。")}</span>
                      </label>
                    )}
                    {selectedMode === "command" && (
                      <label className="mdl-field mdl-span-2">
                        <span>{t("命令型凭据（!command）")}</span>
                        <input
                          className="mdl-input mono"
                          value={selected.apiKey ?? ""}
                          placeholder="!op read op://vault/openai/key"
                          onChange={(event) => updateProvider(selectedIndex, { apiKey: event.target.value })}
                        />
                        <span className="mdl-hint mdl-hint-sm">{t("omp 在真实请求时执行该命令；")}<code>omp models</code> {" "}{t("元数据列表不会执行。")}</span>
                      </label>
                    )}
                    {selectedMode === "none" && (
                      <div className="mdl-note mdl-span-2">{t("本地模型无需认证，不会发送 Authorization 头。")}</div>
                    )}
                    {selectedMode === "oauth" && (
                      <div className="mdl-note mdl-span-2">{t("透传")}{" "}<code>auth: oauth</code>{t("；需要先在 omp 中完成 OAuth 登录。")}</div>
                    )}
                  </div>
                </div>

                <div className="mdl-form-section">
                  <div className="mdl-section-head">
                    <div>
                      <div className="mdl-section-title">
                        {t("模型")}<span className="mdl-count-pill">{selected.models.length}</span>
                      </div>
                      <p className="mdl-hint">{t("手动声明的模型；也可启用下方「自动发现」由 omp 动态拉取。")}</p>
                    </div>
                    <button
                      type="button"
                      className="mdl-btn mdl-btn-outline"
                      onClick={() => updateProvider(selectedIndex, { models: [...selected.models, newModel()] })}
                    >
                      <Plus size={14} /> {t("添加模型")}</button>
                  </div>
                  {selected.models.length === 0 ? (
                    <div className="mdl-empty mdl-empty-dashed">
                      {t("还没有手动模型。可点「测试连接」从发现结果添加，或启用下方自动发现（discovery）。")}</div>
                  ) : (
                    <div className="mdl-model-list">
                      {selected.models.map((model, modelIndex) => (
                        <div className="mdl-model-card" key={modelIndex}>
                          <div className="mdl-model-card-head">
                            <input
                              className="mdl-input mono"
                              placeholder={t("模型 ID")}
                              value={model.id}
                              onChange={(event) => updateModel(selectedIndex, modelIndex, { id: event.target.value })}
                            />
                            <input
                              className="mdl-input"
                              placeholder={t("显示名称（可选）")}
                              value={model.name ?? ""}
                              onChange={(event) => updateModel(selectedIndex, modelIndex, { name: event.target.value })}
                            />
                            <button
                              type="button"
                              className="mdl-icon-btn is-danger"
                              title={t("删除模型")}
                              onClick={() =>
                                updateProvider(selectedIndex, {
                                  models: selected.models.filter((_, i) => i !== modelIndex),
                                })
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                          <div className="mdl-model-card-meta">
                            <label className="mdl-num-field">
                              <span>{t("上下文窗口")}</span>
                              <input
                                className="mdl-input"
                                type="number"
                                value={model.contextWindow ?? 128_000}
                                onChange={(event) =>
                                  updateModel(selectedIndex, modelIndex, { contextWindow: Number(event.target.value) })
                                }
                              />
                            </label>
                            <label className="mdl-num-field">
                              <span>{t("最大输出")}</span>
                              <input
                                className="mdl-input"
                                type="number"
                                value={model.maxTokens ?? 16_384}
                                onChange={(event) =>
                                  updateModel(selectedIndex, modelIndex, { maxTokens: Number(event.target.value) })
                                }
                              />
                            </label>
                            <div className="mdl-model-capabilities">
                              <label className="mdl-chip-btn is-static">
                                <input
                                  type="checkbox"
                                  checked={model.reasoning !== false}
                                  onChange={(event) =>
                                    updateModel(selectedIndex, modelIndex, { reasoning: event.target.checked })
                                  }
                                />
                                {t("推理")}</label>
                              {INPUT_MODALITIES.map((modality) => {
                                const current = model.input ?? ["text", "image"];
                                const checked = current.includes(modality);
                                return (
                                  <button
                                    type="button"
                                    key={modality}
                                    className={`mdl-chip-btn ${checked ? "is-on" : ""}`}
                                    title={t("输入模态：{modality}", { modality: modality })}
                                    onClick={() => {
                                      const next = checked
                                        ? current.filter((item) => item !== modality)
                                        : [...current, modality];
                                      updateModel(selectedIndex, modelIndex, { input: next.length > 0 ? next : ["text"] });
                                    }}
                                  >
                                    {modality}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="mdl-form-section">
                  <div className="mdl-section-head">
                    <div>
                      <div className="mdl-section-title">{t("自动发现")}</div>
                      <p className="mdl-hint">{t("按 omp discovery 协议在线拉取模型列表，与手动模型可同时生效。")}</p>
                    </div>
                    <label className="mdl-switch">
                      <input
                        type="checkbox"
                        checked={!!selected.discovery}
                        onChange={(event) =>
                          updateProvider(selectedIndex, {
                            discovery: event.target.checked
                              ? { type: selected.discovery?.type || "ollama" }
                              : undefined,
                          })
                        }
                      />
                      <span />
                    </label>
                  </div>
                  {selected.discovery && (
                    <div className="mdl-form-grid">
                      <label className="mdl-field">
                        <span>{t("发现类型")}</span>
                        <select
                          className="mdl-select"
                          value={selected.discovery.type}
                          onChange={(event) =>
                            updateProvider(selectedIndex, {
                              discovery: { ...selected.discovery!, type: event.target.value },
                            })
                          }
                        >
                          {DISCOVERY_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {type}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="mdl-field">
                        <span>{t("timeoutMs（可选）")}</span>
                        <input
                          className="mdl-input"
                          type="number"
                          value={selected.discovery.timeoutMs ?? ""}
                          placeholder="15000"
                          onChange={(event) =>
                            updateProvider(selectedIndex, {
                              discovery: {
                                ...selected.discovery!,
                                timeoutMs: event.target.value ? Number(event.target.value) : undefined,
                              },
                            })
                          }
                        />
                      </label>
                      {selected.discovery.type === "openai-models-list" && (
                        <label className="mdl-check">
                          <input
                            type="checkbox"
                            checked={selected.discovery.injectV1 !== false}
                            onChange={(event) =>
                              updateProvider(selectedIndex, {
                                discovery: { ...selected.discovery!, injectV1: event.target.checked },
                              })
                            }
                          />
                          injectV1
                        </label>
                      )}
                      {["openai-models-list", "lm-studio", "proxy"].includes(selected.discovery.type) && (
                        <label className="mdl-check">
                          <input
                            type="checkbox"
                            checked={selected.discovery.advertisedReasoning !== false}
                            onChange={(event) =>
                              updateProvider(selectedIndex, {
                                discovery: { ...selected.discovery!, advertisedReasoning: event.target.checked },
                              })
                            }
                          />
                          advertisedReasoning
                        </label>
                      )}
                    </div>
                  )}
                  {discoveredRows.length > 0 && (
                    <div className="mdl-discovered">
                      <div className="mdl-section-head">
                        <div className="mdl-section-title">
                          {t("omp 目录中的模型")}<span className="mdl-count-pill">{discoveredRows.length}</span>
                        </div>
                        <button type="button" className="mdl-btn mdl-btn-outline" onClick={() => appendModels(discoveredRows)}>
                          <Plus size={14} /> {t("添加全部到手动列表")}</button>
                      </div>
                      <div className="mdl-discovered-list">
                        {discoveredRows.slice(0, 50).map((row) => (
                          <button
                            type="button"
                            key={row.id}
                            className="mdl-chip"
                            title={t("点击添加 {id}", { id: row.id })}
                            onClick={() => appendModels([row])}
                          >
                            <Plus size={11} /> {row.id}
                          </button>
                        ))}
                        {discoveredRows.length > 50 && (
                          <span className="mdl-hint mdl-hint-sm">{t("仅显示前 50 个，使用「添加全部」一次导入。")}</span>
                        )}
                        {selected.discovery && (
                          <button type="button" className="mdl-link-btn" onClick={() => solidifyDiscovered(discoveredRows)}>
                            {t("固化到手动列表（")}{discoveredRows.length}{t("）")}</button>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {testResult && (
                  <div className={`mdl-alert ${testResult.ok && !testResult.configInvalid ? "is-ok" : "is-error"}`}>
                    <div className="mdl-alert-title">
                      {describeTestResult(testResult, !!selected.discovery)}
                      {" · "}
                      {(testResult.durationMs / 1000).toFixed(1)}s
                      {testResult.ok ? t(" · 发现 {length} 个模型", { length: testResult.models.length }) : ""}
                    </div>
                    {!testResult.ok && <div>{testResult.message}</div>}
                    {testResult.ok && testResult.probe?.message && <div>{testResult.probe.message}</div>}
                    {(testResult.warnings.length > 0 || testResult.discoveryFailures.length > 0) && (
                      <pre>
                        {[
                          ...testResult.warnings,
                          ...testResult.discoveryFailures.map(
                            (item) => t("{provider} 模型发现失败（{status}）：{error}", { provider: item.provider, status: item.status, error: item.error }),
                          ),
                        ].join("\n")}
                      </pre>
                    )}
                  </div>
                )}

                <details className="mdl-advanced">
                  <summary>{t("高级设置 · 原生 ProviderConfig 字段")}</summary>
                  <div className="mdl-form-grid">
                    <label className="mdl-field">
                      <span>{t("type（serving engine）")}</span>
                      <input
                        className="mdl-input mono"
                        value={selected.type ?? ""}
                        placeholder={t("如 ollama / lm-studio / openai")}
                        onChange={(event) => updateProvider(selectedIndex, { type: event.target.value || undefined })}
                      />
                    </label>
                    <JsonObjectField
                      label="headers"
                      value={selected.headers}
                      onChange={(value) =>
                        updateProvider(selectedIndex, { headers: value as CustomProvider["headers"] })
                      }
                      onError={(message) =>
                        setJsonErrors((prev) => {
                          const next = { ...prev };
                          if (message) next[`${selectedIndex}.headers`] = message;
                          else delete next[`${selectedIndex}.headers`];
                          return next;
                        })
                      }
                    />
                    <JsonObjectField
                      label="compat"
                      value={selected.compat}
                      rows={3}
                      onChange={(value) => updateProvider(selectedIndex, { compat: value })}
                      onError={(message) =>
                        setJsonErrors((prev) => {
                          const next = { ...prev };
                          if (message) next[`${selectedIndex}.compat`] = message;
                          else delete next[`${selectedIndex}.compat`];
                          return next;
                        })
                      }
                    />
                    <JsonObjectField
                      label="modelOverrides"
                      value={selected.modelOverrides}
                      rows={3}
                      onChange={(value) => updateProvider(selectedIndex, { modelOverrides: value })}
                      onError={(message) =>
                        setJsonErrors((prev) => {
                          const next = { ...prev };
                          if (message) next[`${selectedIndex}.modelOverrides`] = message;
                          else delete next[`${selectedIndex}.modelOverrides`];
                          return next;
                        })
                      }
                    />
                    <JsonObjectField
                      label={t("extra（其余原生 ProviderConfig 字段，原样透传）")}
                      value={selected.extra}
                      rows={3}
                      onChange={(value) => updateProvider(selectedIndex, { extra: value })}
                      onError={(message) =>
                        setJsonErrors((prev) => {
                          const next = { ...prev };
                          if (message) next[`${selectedIndex}.extra`] = message;
                          else delete next[`${selectedIndex}.extra`];
                          return next;
                        })
                      }
                    />
                  </div>
                </details>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="mdl-card">
        <div className="mdl-card-head">
          <div>
            <div className="mdl-card-title">{t("环境变量")}</div>
            <p className="mdl-hint">
              {t("注入内嵌内核与")}<code>omp models</code> {t("子进程；用于 omp 内置服务商凭据，也可被自定义服务商的「环境变量引用」模式按名称解析。")}</p>
          </div>
          <button
            type="button"
            className="mdl-btn mdl-btn-outline"
            onClick={() => onChangeEnvEntries([...envEntries, { key: "", value: "" }])}
          >
            <Plus size={14} /> {t("添加变量")}</button>
        </div>
        {envEntries.length === 0 ? (
          <div className="mdl-empty mdl-empty-dashed">
            {t("尚未配置环境变量，例如")}<code>DEEPSEEK_API_KEY</code>{t("、")}<code>OPENAI_API_KEY</code>{t("。")}</div>
        ) : (
          <div className="mdl-env-list">
            <div className="mdl-env-head">
              <span>{t("变量名")}</span>
              <span>Value</span>
              <span />
              <span />
            </div>
            {envEntries.map((entry, index) => (
              <div className="mdl-env-row" key={index}>
                <input
                  className="mdl-input mono"
                  placeholder="DEEPSEEK_API_KEY"
                  value={entry.key}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) =>
                    onChangeEnvEntries(
                      envEntries.map((item, i) => (i === index ? { ...item, key: event.target.value } : item)),
                    )
                  }
                />
                <input
                  className="mdl-input mono"
                  type={revealedEnv[index] ? "text" : "password"}
                  placeholder="sk-..."
                  value={entry.value}
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) =>
                    onChangeEnvEntries(
                      envEntries.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)),
                    )
                  }
                />
                <button
                  type="button"
                  className="mdl-icon-btn"
                  title={revealedEnv[index] ? t("隐藏值") : t("显示值")}
                  onClick={() => setRevealedEnv((prev) => ({ ...prev, [index]: !prev[index] }))}
                >
                  {revealedEnv[index] ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
                <button
                  type="button"
                  className="mdl-icon-btn is-danger"
                  title={t("删除变量")}
                  onClick={() => {
                    onChangeEnvEntries(envEntries.filter((_, i) => i !== index));
                    setRevealedEnv((prev) => {
                      const next: Record<number, boolean> = {};
                      for (const [rawIndex, visible] of Object.entries(prev)) {
                        const i = Number(rawIndex);
                        if (i < index) next[i] = visible;
                        else if (i > index) next[i - 1] = visible;
                      }
                      return next;
                    });
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
        <p className="mdl-hint mdl-hint-foot">
          {t("变量名仅支持字母、数字、下划线且不能以数字开头；")}<code>PB_*</code> {t("与内核保留名不可用，名称重复会被拦截。")}</p>
      </section>

      <p className="mdl-footnote">
        {t("保存后写入")}<code>{appInfo?.agentDir}/models.yml</code>{t("，经原生")}{" "}<code>omp models --json</code> {t("校验后生效；仅作用于 OmpBuddy 内嵌内核与隔离 CLI 子进程。")}</p>
    </div>
  );
}
