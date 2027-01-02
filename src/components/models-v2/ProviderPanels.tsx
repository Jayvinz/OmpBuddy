import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle, Check, ChevronDown, Copy, Eye, EyeOff, ExternalLink, KeyRound, Layers, Loader2,
  Plus, RefreshCw, Search, Trash2, X,
} from "lucide-react";
import { api, unwrap } from "../../bridge";
import { t } from "../../lib/i18n";
import { effectiveHealth, formatTestTime } from "../../lib/modelHealth";
import { parseOpenUrlFrame, type OpenUrlInfo } from "../../lib/openUrl";
import { samePath } from "../../lib/workspaces";
import { isImeComposing } from "../../lib/cliTerminal";
import {
  credentialModeOf, isEnvVarName, modelFromRow, newModelDraft, switchCredentialMode, type CredentialMode,
} from "../../lib/modelProviders";
import { ReferenceConfirmModal } from "./ReferenceConfirmModal";
import { useDebouncedValue, useDialogA11y, usePagedCount } from "./a11y";
import type {
  CustomModelConfig, CustomProvider, LoginProviderInfo, LogoutAccountInfo,
  OmpModelRow, OmpModelsRunResult, ProviderCatalog, ProviderCatalogProvider,
} from "../../types";
import { formatTokens, statusClass, type V2CommonProps } from "./shared";
import { HeadersEditor, ModelOverridesEditor, StructuredCompatEditor } from "./AdvancedForms";

const TOKEN_PRESETS = [32768, 65536, 128000, 200000, 256000, 1000000];
const OUTPUT_PRESETS = [4096, 8192, 16384, 32768, 65536];
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"];
const MODALITIES = ["text", "image", "audio", "video"];

function toastAuthRefresh(
  data: { refreshedKernels?: number; deferredKernels?: number } | undefined,
  onToast: V2CommonProps["onToast"],
): void {
  const refreshed = data?.refreshedKernels ?? 0;
  const deferred = data?.deferredKernels ?? 0;
  if (refreshed > 0 || deferred > 0) {
    onToast("info", t("已刷新 {refreshed} 个其它会话，{deferred} 个将在任务结束后刷新", {
      refreshed: String(refreshed),
      deferred: String(deferred),
    }));
  }
}

function KeyInput({ value, onChange, placeholder, onTest, testing }: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  onTest?: () => void;
  testing?: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="mdl-keyrow">
      <div className="mdl-input-wrap">
        <input
          className="mdl-input"
          aria-label={t("API Key")} type={show ? "text" : "password"}
          value={value}
          spellCheck={false}
          autoComplete="off"
          placeholder={placeholder ?? t("粘贴 API Key")}
          onChange={(e) => onChange(e.target.value.replace(/\s+/g, ""))}
        />
        <button
          type="button"
          className="mdl-icon-btn"
          aria-label={show ? t("隐藏") : t("显示")}
          onClick={() => setShow((v) => !v)}
        >
          {show ? <EyeOff size={14} /> : <Eye size={14} />}
        </button>
      </div>
      {onTest && (
        <button type="button" className="mdl-btn" disabled={testing} onClick={onTest}>
          {testing ? <Loader2 size={13} className="mdl-spin" /> : <RefreshCw size={13} />}
          {t("测试")}
        </button>
      )}
    </div>
  );
}

function TestResultCard({ result }: { result: OmpModelsRunResult | null }) {
  if (!result) return null;
  const error = result.diagnostics.find((d) => d.severity === "error");
  const ok = result.ok && !error;
  const skipped = ok && result.probe?.status === "skipped";
  return (
    <div className={`mdl-result-card ${ok ? "is-ok" : "is-err"}`} role="status">
      <div className="mdl-result-head">
        {ok ? <Check size={14} /> : <AlertTriangle size={14} />}
        <strong>{skipped ? t("仅完成配置校验") : ok ? t("连接测试通过") : t("连接测试失败")}</strong>
        <span className="mdl-muted">{result.durationMs}ms</span>
      </div>
      {skipped && <p className="mdl-result-hint">{result.probe?.message}</p>}
      {!ok && <p className="mdl-result-desc">{error?.message ?? result.message ?? t("请检查配置")}</p>}
      {error?.suggestion && <p className="mdl-result-hint">{error.suggestion}</p>}
      {result.models.length > 0 && (
        <p className="mdl-result-hint">{t("发现 {n} 个模型").replace("{n}", String(result.models.length))}</p>
      )}
    </div>
  );
}

export function ProviderQuickSetup({ meta, common, onCreated, onLogin }: {
  meta: ProviderCatalogProvider;
  common: V2CommonProps;
  onCreated: (id: string) => void;
  onLogin: (providerId: string) => void;
}) {
  const [key, setKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<OmpModelsRunResult | null>(null);
  const envName = meta.envVars[0] ?? "";
  const existingEnv = common.env[envName];
  const systemEnv = common.systemEnvVars.includes(envName);
  const login = common.loginProviders.find((p) => p.id === meta.id);
  const canLogin = !!login && login.available !== false && meta.loginKinds.some((k) => k === "oauth-code" || k === "device-code");
  const loginOnly = meta.loginKinds.length > 0 && meta.envVars.length === 0;

  const test = async () => {
    if (!key.trim() || !envName || !meta.validateUrl) return;
    setTesting(true);
    try {
      const res = await common.onRunModels({
        mode: "test",
        providers: [{ id: meta.id, apiKey: envName, models: [] }],
        targetProvider: meta.id,
        targetCredentialMode: "env",
        probeUrl: meta.validateUrl,
        env: { ...common.env, [envName]: key.trim() },
      });
      setResult(res);
      common.onDiagnostics?.(res.diagnostics);
    } finally {
      setTesting(false);
    }
  };

  const [saving, setSaving] = useState(false);
  const save = async () => {
    if (!key.trim() || !envName || saving) return;
    setSaving(true);
    try {
      await common.onApplySettings({ env: { ...common.env, [envName]: key.trim() } });
      const modelRow = common.modelRows.find((m) => m.provider === meta.id && (!m.kind || m.kind === "chat" || m.kind === "tiny"));
      const selector = modelRow ? `${meta.id}/${modelRow.id}` : meta.defaultModel ? `${meta.id}/${meta.defaultModel}` : "";
      common.onToast(
        "success",
        t("已写入应用内环境变量 {key} 并保存").replace("{key}", envName),
        undefined,
        selector ? { label: t("设为默认"), onClick: () => common.onDefaultModelChange(selector) } : undefined,
      );
      common.onRefreshCatalog();
      onCreated(meta.id);
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mdl-detail-card">
      <div className="mdl-detail-head">
        <div className="mdl-avatar">{meta.name.slice(0, 1).toUpperCase()}</div>
        <div className="mdl-detail-title">
          <strong>{meta.name}</strong>
          <code>{meta.id}</code>
        </div>
        <span className={statusClass("muted")}>{t("未配置")}</span>
      </div>
      {loginOnly ? (
        <div className="mdl-alert is-info">
          <strong>{t("该服务商仅支持登录接入")}</strong>
          <p>{t("点击下方「登录」完成授权，凭据会保存在隔离的 OmpBuddy 凭据库中。")}</p>
        </div>
      ) : (
        <>
          <p className="mdl-desc">
            {t("粘贴 Key 后会自动写入应用内环境变量，不会直接写入 models.yml。")}
          </p>
          <div className="mdl-field">
            <label>{t("环境变量")} <code>{envName || "—"}</code></label>
            {(existingEnv || systemEnv) && (
              <div className="mdl-hint is-warn">
                {t("同名环境变量已存在，保存后将覆盖应用内设置。")}
              </div>
            )}
          </div>
          <div className="mdl-field">
            <label>{t("API Key")}</label>
            <KeyInput value={key} onChange={setKey} onTest={meta.validateUrl ? test : undefined} testing={testing} />
            {key && !/^[\x21-\x7E]+$/.test(key) && (
              <div className="mdl-field-error">{t("API Key 只能包含可见 ASCII 字符")}</div>
            )}
            {!key.trim() && !existingEnv && !systemEnv && (
              <div className="mdl-hint">{t("请输入 API Key 后继续")}</div>
            )}
            <div className="mdl-hint">
              {meta.validateUrl
                ? t("测试会请求原生 catalog 声明的验证地址；网络环境可能与内核实际请求不同。")
                : t("该服务商未声明测试地址，保存后可通过模型目录验证。")}
            </div>
          </div>
          <TestResultCard result={result} />
          <div className="mdl-actions">
            <button type="button" className="mdl-btn is-primary" disabled={!key.trim() || !envName || !/^[\x21-\x7E]+$/.test(key) || saving} onClick={() => void save()}>
              {saving ? <Loader2 size={13} className="mdl-spin" /> : null} {t("保存并启用")}
            </button>
            {canLogin && (
              <button type="button" className="mdl-btn" onClick={() => onLogin(meta.id)}><KeyRound size={13} /> {t("改用登录")}</button>
            )}
            {meta.authUrl && (
              <button type="button" className="mdl-btn" onClick={() => void api.openExternal(meta.authUrl!)}>
                <ExternalLink size={13} /> {t("获取 API Key")}
              </button>
            )}
          </div>
        </>
      )}
      {loginOnly && canLogin && (
        <div className="mdl-actions">
          <button type="button" className="mdl-btn is-primary" onClick={() => onLogin(meta.id)}><KeyRound size={13} /> {t("登录")}</button>
        </div>
      )}
    </div>
  );
}

export function ProviderBuiltinDetail({ meta, common, onLogin }: {
  meta: ProviderCatalogProvider;
  common: V2CommonProps;
  onLogin: (providerId: string) => void;
}) {
  const [accounts, setAccounts] = useState<LogoutAccountInfo[] | null>(null);
  const [loadingAccounts, setLoadingAccounts] = useState(false);
  const [logoutTarget, setLogoutTarget] = useState<LogoutAccountInfo | null>(null);
  const login = common.loginProviders.find((p) => p.id === meta.id);
  const loginable = !!login && login.available !== false;
  const override = common.providers.find((p) => p.id === meta.id);
  const models = common.modelRows.filter((m) => m.provider === meta.id);

  const loadAccounts = async () => {
    setLoadingAccounts(true);
    try {
      const data = await unwrap(api.ompAuthLogoutAccounts(common.workspace, meta.id));
      setAccounts(data.accounts ?? []);
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingAccounts(false);
    }
  };

  const doLogout = async () => {
    if (!logoutTarget) return;
    try {
      const data = await unwrap(api.ompAuthLogout(common.workspace, meta.id, logoutTarget.credentialId));
      common.onToast("success", t("已退出账号"));
      toastAuthRefresh(data, common.onToast);
      setLogoutTarget(null);
      await loadAccounts();
      common.onRefreshCatalog();
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="mdl-detail-card">
      <div className="mdl-detail-head">
        <div className="mdl-avatar">{meta.name.slice(0, 1).toUpperCase()}</div>
        <div className="mdl-detail-title">
          <strong>{meta.name}</strong>
          <code>{meta.id}</code>
        </div>
        {override && <span className={statusClass("accent")}><Layers size={11} /> {t("覆盖中")}</span>}
      </div>
      <div className="mdl-kv-grid">
        <div><span>{t("环境变量列表")}</span><code>{meta.envVars.join(", ") || "—"}</code></div>
        <div><span>{t("已存凭据")}</span><strong>{login?.authenticated ? t("已有已存凭据") : t("无已存凭据")}</strong></div>
        <div><span>{t("可用模型")}</span><strong>{models.length}</strong></div>
        <div><span>{t("默认模型")}</span><code>{meta.defaultModel ?? "—"}</code></div>
      </div>
      <div className="mdl-actions">
        {loginable && <button type="button" className="mdl-btn is-primary" onClick={() => onLogin(meta.id)}><KeyRound size={13} /> {t("登录")}</button>}
        {login?.authenticated && (
          <button type="button" className="mdl-btn" disabled={loadingAccounts} onClick={() => void loadAccounts()}>
            {t("管理账号")}
          </button>
        )}
        {override && <span className="mdl-hint">{t("此服务商存在自定义覆盖配置，可在「自定义」列表中编辑。")}</span>}
        {!loginable && !override && (
          <div className="mdl-alert is-info">{t("该服务商通过环境变量接入；内核未就绪时无法列出登录账号。")}</div>
        )}
      </div>
      {accounts && (
        <div className="mdl-subsection">
          <div className="mdl-section-title">{t("已登录账号")}</div>
          {accounts.length === 0 ? <p className="mdl-hint">{t("暂无已登录账号")}</p> : accounts.map((acc) => (
            <div className="mdl-account-row" key={acc.credentialId}>
              <div><strong>{acc.label}</strong> <span className="mdl-muted">{acc.detail}</span> {acc.active && <span className="mdl-tag is-ok">{t("使用中")}</span>}</div>
              <button type="button" className="mdl-btn is-danger" onClick={() => setLogoutTarget(acc)}>{t("退出登录")}</button>
            </div>
          ))}
        </div>
      )}
      {logoutTarget && (
        <div className="mdl-overlay">
          <div className="mdl-modal">
            <h3>{t("确认退出登录")}</h3>
            <p>{t("退出账号 {label} 后，依赖该凭据的模型将不可用。").replace("{label}", logoutTarget.label)}</p>
            <div className="mdl-actions">
              <button type="button" className="mdl-btn" onClick={() => setLogoutTarget(null)}>{t("取消")}</button>
              <button type="button" className="mdl-btn is-danger" onClick={() => void doLogout()}>{t("退出登录")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ModelRow({ model, onEdit, onDelete, onDuplicate, onSetDefault, defaultModel, providerId }: {
  model: CustomModelConfig;
  onEdit: () => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onSetDefault: () => void;
  defaultModel: string;
  providerId: string;
}) {
  const selector = `${providerId}/${model.id}`;
  return (
    <div className="mdl-table-row">
      <div className="mdl-model-name"><strong>{model.name || model.id}</strong><code>{model.id}</code></div>
      <div className="mdl-model-meta">
        <span>{formatTokens(model.contextWindow)} / {formatTokens(model.maxTokens)}</span>
        {typeof model.reasoning === "boolean" && <span className="mdl-tag is-muted">reasoning</span>}
        {model.thinking && <span className="mdl-tag is-accent">thinking</span>}
        {model.supportsTools && <span className="mdl-tag is-muted">tools</span>}
      </div>
      <div className="mdl-row-actions">
        <button type="button" className="mdl-icon-btn" title={t("设为默认")} disabled={defaultModel === selector} onClick={onSetDefault}><Check size={14} /></button>
        <button type="button" className="mdl-icon-btn" title={t("编辑")} onClick={onEdit}><ChevronDown size={14} /></button>
        <button type="button" className="mdl-icon-btn" title={t("复制模型")} onClick={onDuplicate}><Copy size={14} /></button>
        <button type="button" className="mdl-icon-btn" title={t("删除")} onClick={onDelete}><Trash2 size={14} /></button>
      </div>
    </div>
  );
}

export function ModelEditDrawer({ model, providerId, provider, common, onClose, onApply }: {
  model: CustomModelConfig;
  providerId: string;
  provider: CustomProvider;
  common: V2CommonProps;
  onClose: () => void;
  onApply: (next: CustomModelConfig) => void;
}) {
  const [draft, setDraft] = useState<CustomModelConfig>({ ...model });
  const [tab, setTab] = useState<"common" | "capability" | "advanced">("common");
  const [compatText, setCompatText] = useState(draft.compat ? JSON.stringify(draft.compat, null, 2) : "");
  const [compatError, setCompatError] = useState("");
  const [extraText, setExtraText] = useState(draft.extra ? JSON.stringify(draft.extra, null, 2) : "");
  const [extraError, setExtraError] = useState("");
  const [probeConfirm, setProbeConfirm] = useState(false);
  const [probing, setProbing] = useState(false);
  const [probeResult, setProbeResult] = useState<string>("");
  const drawerRef = useDialogA11y(true, onClose);
  const catalog = common.catalog;
  const set = <K extends keyof CustomModelConfig>(key: K, value: CustomModelConfig[K] | undefined) => {
    setDraft((prev) => {
      const next = { ...prev };
      if (value === undefined || value === "" || (Array.isArray(value) && value.length === 0)) delete next[key];
      else (next as Record<string, unknown>)[key] = value;
      return next;
    });
  };
  const thinkingError = !!draft.thinking && !draft.thinking.efforts?.length && !draft.thinking.levels?.length
    && !(draft.thinking.minLevel !== undefined && draft.thinking.maxLevel !== undefined);
  const costIncomplete = !!draft.cost && ["input", "output", "cacheRead", "cacheWrite"].some((k) => draft.cost?.[k] === undefined);

  const apply = () => {
    let compat: Record<string, unknown> | undefined;
    if (compatText.trim()) {
      try {
        const parsed = JSON.parse(compatText) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("object");
        compat = parsed as Record<string, unknown>;
      } catch {
        setCompatError(t("compat 必须是合法 JSON 对象"));
        return;
      }
    }
    let extra: Record<string, unknown> | undefined;
    if (extraText.trim()) {
      try {
        const parsed = JSON.parse(extraText) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("object");
        extra = parsed as Record<string, unknown>;
      } catch {
        setExtraError(t("extra 必须是合法 JSON 对象"));
        return;
      }
    }
    onApply({ ...draft, compat, extra });
  };

  const runProbe = async () => {
    setProbeConfirm(false);
    setProbing(true);
    setProbeResult("");
    try {
      const res = await unwrap(api.modelsProbeChat({
        providers: common.providers,
        providerId,
        modelId: draft.id,
        env: common.env,
        workspace: common.workspace,
        billingConfirmed: true,
      }));
      setProbeResult(res.message);
    } catch (err) {
      setProbeResult(err instanceof Error ? err.message : String(err));
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="mdl-overlay">
      <div className="mdl-drawer" ref={drawerRef} role="dialog" aria-modal="true" aria-label={t("模型 ID")}>
        <div className="mdl-drawer-head">
          <div><strong>{t("添加模型")}</strong> <code>{providerId}</code></div>
          <button type="button" className="mdl-icon-btn" aria-label="Close" onClick={onClose}><X size={15} /></button>
        </div>
        <div className="mdl-tabs mdl-tabs--small">
          <button type="button" className={`mdl-tab ${tab === "common" ? "is-active" : ""}`} onClick={() => setTab("common")}>{t("常用")}</button>
          <button type="button" className={`mdl-tab ${tab === "capability" ? "is-active" : ""}`} onClick={() => setTab("capability")}>{t("能力")}</button>
          <button type="button" className={`mdl-tab ${tab === "advanced" ? "is-active" : ""}`} onClick={() => setTab("advanced")}>{t("高级")}</button>
        </div>
        <div className="mdl-drawer-body">
          {tab === "common" && (
            <>
              <div className="mdl-field">
                <label>{t("模型 ID")} <span className="mdl-req">*</span></label>
                <input aria-label={`${t("模型 ID")} *`} className="mdl-input" value={draft.id} placeholder="gpt-5" onChange={(e) => set("id", e.target.value.trim())} />
                <div className="mdl-hint">{t("服务商内唯一；留空继承 catalog 的其余字段。")}</div>
              </div>
              <div className="mdl-form-grid">
                <div className="mdl-field"><label htmlFor="mdl-f-1">{t("名称")}</label><input aria-label={t("名称")} id="mdl-f-1" className="mdl-input" value={draft.name ?? ""} placeholder={t("继承目录中的名称")} onChange={(e) => set("name", e.target.value)} /></div>
                <div className="mdl-field"><label>{t("类型 kind")}</label>
                  <select aria-label={t("类型 kind")} className="mdl-input" value={draft.kind ?? ""} onChange={(e) => set("kind", e.target.value)}>
                    <option value="">{t("继承（chat）")}</option>
                    {(catalog?.modelKinds ?? ["chat", "tiny", "image", "tts", "stt", "judge", "embedding", "rerank", "video"]).map((k) => <option key={k} value={k}>{k}</option>)}
                  </select>
                </div>
                <div className="mdl-field"><label>{t("API 协议")}</label>
                  <select aria-label={t("API 协议")} className="mdl-input" value={draft.api ?? ""} onChange={(e) => set("api", e.target.value)}>
                    <option value="">{t("继承服务商")}</option>
                    {(catalog?.modelApis ?? ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"]).map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </div>
                <div className="mdl-field"><label htmlFor="mdl-f-2">{t("模型地址覆盖")}</label><input aria-label={t("模型地址覆盖")} id="mdl-f-2" className="mdl-input" value={draft.baseUrl ?? ""} placeholder={t("继承服务商")} onChange={(e) => set("baseUrl", e.target.value)} /></div>
              </div>
              {([
                ["contextWindow", t("上下文窗口"), TOKEN_PRESETS],
                ["maxContextWindow", t("最大上下文窗口"), TOKEN_PRESETS],
                ["maxTokens", t("最大输出"), OUTPUT_PRESETS],
              ] as Array<[keyof CustomModelConfig, string, number[]]>).map(([field, label, presets]) => (
                <div className="mdl-field" key={field}>
                  <label>{label} <code>{field}</code></label>
                  <input aria-label={t("继承默认（不写入）")} className="mdl-input" type="number" min={1} value={((draft as unknown as Record<string, unknown>)[field] ?? "") as string | number}
                    placeholder={t("继承默认（不写入）")}
                    onChange={(e) => set(field, e.target.value ? Number(e.target.value) : undefined)} />
                  <div className="mdl-presets">
                    {presets.map((n: number) => <button type="button" key={n} className="mdl-chip" onClick={() => set(field, n)}>{formatTokens(n)}</button>)}
                  </div>
                </div>
              ))}
              <div className="mdl-field">
                <label>{t("输入模态")} <code>input</code></label>
                <div className="mdl-checks">
                  {MODALITIES.map((m) => (
                    <label key={m} className="mdl-check"><input aria-label={`${t("输入模态")} input`} type="checkbox" checked={draft.input?.includes(m) ?? false}
                      onChange={(e) => {
                        const next = new Set(draft.input ?? []);
                        if (e.target.checked) next.add(m); else next.delete(m);
                        set("input", [...next]);
                      }} /> {m}</label>
                  ))}
                </div>
              </div>
              <div className="mdl-checks">
                <label className="mdl-check"><input type="checkbox" checked={draft.reasoning ?? false} onChange={(e) => set("reasoning", e.target.checked)} /> {t("支持推理")}</label>
                <label className="mdl-check"><input type="checkbox" checked={draft.supportsTools ?? false} onChange={(e) => set("supportsTools", e.target.checked)} /> {t("支持工具调用")}</label>
              </div>
            </>
          )}
          {tab === "capability" && (
            <>
              <div className="mdl-field">
                <label>{t("思考配置")} <code>thinking</code></label>
                <div className="mdl-checks">
                  <label className="mdl-check"><input aria-label={`${t("思考配置")} thinking`} type="checkbox" checked={!!draft.thinking}
                    onChange={(e) => set("thinking", e.target.checked ? { mode: "effort", efforts: [] } : undefined)} /> {t("显式配置 thinking")}</label>
                </div>
                {draft.thinking && (
                  <>
                    <select className="mdl-input" value={draft.thinking.mode} onChange={(e) => set("thinking", { ...draft.thinking!, mode: e.target.value })}>
                      {(catalog?.thinkingModes ?? ["effort"]).map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                    <div className="mdl-checks">
                      {EFFORTS.map((effort) => (
                        <label key={effort} className="mdl-check"><input type="checkbox" checked={draft.thinking?.efforts?.includes(effort) ?? false}
                          onChange={(e) => {
                            const next = new Set(draft.thinking?.efforts ?? []);
                            if (e.target.checked) next.add(effort); else next.delete(effort);
                            set("thinking", { ...draft.thinking!, efforts: [...next] });
                          }} /> {effort}</label>
                      ))}
                    </div>
                    {thinkingError && <div className="mdl-field-error">{t("请至少选择一个 efforts 档位")}</div>}
                    <div className="mdl-field">
                      <label>{t("默认档位")}</label>
                      <select aria-label={t("默认档位")} className="mdl-input" value={draft.thinking.defaultLevel ?? ""} onChange={(e) => set("thinking", { ...draft.thinking!, defaultLevel: e.target.value })}>
                        <option value="">{t("继承")}</option>
                        {EFFORTS.map((effort) => <option key={effort} value={effort}>{effort}</option>)}
                      </select>
                    </div>
                  </>
                )}
              </div>
              <div className="mdl-field">
                <label>{t("成本（每百万 token，USD）")} <code>cost</code></label>
                <div className="mdl-form-grid">
                  {["input", "output", "cacheRead", "cacheWrite"].map((key) => (
                    <div key={key} className="mdl-field">
                      <label>{key}</label>
                      <input className="mdl-input" aria-label={key} type="number" step="0.01" min={0}
                        value={draft.cost?.[key] ?? ""}
                        onChange={(e) => {
                          const next = { ...(draft.cost ?? {}) };
                          if (e.target.value === "") delete next[key];
                          else next[key] = Number(e.target.value);
                          set("cost", next);
                        }} />
                    </div>
                  ))}
                </div>
                {costIncomplete ? (
                  <div className="mdl-field-error">{t("cost 一旦填写必须四字段齐全；留空可继承目录价格。")}</div>
                ) : (
                  <div className="mdl-hint">{t("留空继承目录价格；填写时四项必须齐全。")}</div>
                )}
              </div>
              <div className="mdl-field">
                <label>{t("图片数量预算")} <code>imageCountBudget</code></label>
                <input aria-label={`${t("图片数量预算")} imageCountBudget`} className="mdl-input" type="number" min={1} value={draft.imageCountBudget ?? ""} onChange={(e) => set("imageCountBudget", e.target.value ? Number(e.target.value) : undefined)} />
              </div>
            </>
          )}
          {tab === "advanced" && (
            <>
              <div className="mdl-form-grid">
                <div className="mdl-field"><label>tokenizer</label>
                  <input aria-label="tokenizer" className="mdl-input" list="mdl-tokenizers" value={draft.tokenizer ?? ""} onChange={(e) => set("tokenizer", e.target.value)} />
                  <datalist id="mdl-tokenizers">{(common.catalog?.modelTokenizers ?? []).map((v) => <option key={v} value={v} />)}</datalist>
                </div>
                <div className="mdl-field"><label>contextPromotionTarget</label>
                  <input aria-label="contextPromotionTarget" className="mdl-input" value={draft.contextPromotionTarget ?? ""} onChange={(e) => set("contextPromotionTarget", e.target.value)} />
                </div>
                <div className="mdl-field"><label>compactionModel</label>
                  <input aria-label="compactionModel" className="mdl-input" value={draft.compactionModel ?? ""} onChange={(e) => set("compactionModel", e.target.value)} />
                </div>
                <div className="mdl-field"><label>premiumMultiplier</label>
                  <input aria-label="premiumMultiplier" className="mdl-input" type="number" step="0.01" min={0} value={draft.premiumMultiplier ?? ""} onChange={(e) => set("premiumMultiplier", e.target.value ? Number(e.target.value) : undefined)} />
                </div>
                <div className="mdl-field"><label>sideTurnCache</label>
                  <select aria-label="sideTurnCache" className="mdl-input" value={draft.sideTurnCache ?? ""} onChange={(e) => set("sideTurnCache", e.target.value)}>
                    <option value="">{t("继承")}</option>
                    {["always", "turn-end", "never"].map((v) => <option key={v} value={v}>{v}</option>)}
                  </select>
                </div>
                <div className="mdl-field"><label>imageInputDecoder</label>
                  <select aria-label="imageInputDecoder" className="mdl-input" value={draft.imageInputDecoder ?? ""} onChange={(e) => set("imageInputDecoder", e.target.value ? "stb" : undefined)}>
                    <option value="">{t("继承")}</option>
                    <option value="stb">stb</option>
                  </select>
                </div>
                <div className="mdl-field"><label>voice</label>
                  <input aria-label="voice" className="mdl-input" value={draft.voice ?? ""} onChange={(e) => set("voice", e.target.value)} />
                </div>
                <div className="mdl-field"><label>{t("speechFormats (逗号分隔)")}</label>
                  <input aria-label={t("speechFormats (逗号分隔)")} className="mdl-input" value={draft.speechFormats?.join(",") ?? ""} placeholder="mp3,wav" onChange={(e) => set("speechFormats", e.target.value ? e.target.value.split(",").map((s) => s.trim()).filter(Boolean) as CustomModelConfig["speechFormats"] : undefined)} />
                </div>
              </div>
              <div className="mdl-checks">
                <label className="mdl-check"><input type="checkbox" checked={draft.omitMaxOutputTokens === true} onChange={(e) => set("omitMaxOutputTokens", e.target.checked ? true : undefined)} /> omitMaxOutputTokens</label>
                <label className="mdl-check"><input type="checkbox" checked={draft.preferWebsockets === true} onChange={(e) => set("preferWebsockets", e.target.checked ? true : undefined)} /> preferWebsockets</label>
              </div>
              {([
                ["promptCache", "promptCache (JSON)"],
                ["snapcompactShape", "snapcompactShape (JSON)"],
                ["remoteCompaction", "remoteCompaction (JSON)"],
                ["headers", t("模型级请求头 (JSON)")],
                ["extra", "extra (JSON)"],
              ] as Array<[keyof CustomModelConfig, string]>).map(([key, label]) => {
                const text = key === "extra" ? extraText : (draft[key] ? JSON.stringify(draft[key], null, 2) : "");
                return (
                  <div className="mdl-field" key={key}>
                    <label>{label}</label>
                    <textarea className="mdl-textarea" aria-label={String(label)} rows={3} value={text} onChange={(e) => {
                      if (key === "extra") { setExtraText(e.target.value); setExtraError(""); }
                      if (!e.target.value.trim()) { if (key !== "extra") set(key, undefined); else setExtraError(""); return; }
                      try {
                        const parsed = JSON.parse(e.target.value) as unknown;
                        if (key !== "extra") set(key, parsed as never);
                      } catch {
                        if (key === "extra") setExtraError(t("extra 必须是合法 JSON 对象"));
                      }
                    }} />
                    {key === "extra" && extraError && <div className="mdl-field-error">{extraError}</div>}
                  </div>
                );
              })}
              <div className="mdl-section-title">compat</div>
              <StructuredCompatEditor
                value={compatText.trim() ? (() => { try { return JSON.parse(compatText) as Record<string, unknown>; } catch { return {}; } })() : {}}
                knownKeys={common.catalog?.compatKeys ?? []}
                onChange={(next) => setCompatText(next ? JSON.stringify(next, null, 2) : "")} />
              {compatError && <div className="mdl-field-error">{compatError}</div>}
            </>
          )}
        </div>
        <div className="mdl-drawer-foot">
          <button type="button" className="mdl-btn" disabled={probing} onClick={() => setProbeConfirm(true)}>{t("测试该模型")}</button>
          <button type="button" className="mdl-btn" onClick={onClose}>{t("取消")}</button>
          <button type="button" className="mdl-btn is-primary" disabled={!draft.id?.trim() || thinkingError || costIncomplete || !!extraError} onClick={apply}>{t("应用")}</button>
        </div>
        {probeResult && <div className="mdl-alert is-info">{probeResult}</div>}
        {probeConfirm && (
          <div className="mdl-overlay">
            <div className="mdl-modal">
              <h3>{t("确认测试模型")}</h3>
              <p>{t("将向 {provider}/{model} 发送一条最小聊天请求（max_tokens=1），可能产生费用；仅检查 HTTP 状态与响应结构，不保留正文。")
                .replace("{provider}", providerId).replace("{model}", draft.id)}</p>
              <div className="mdl-actions">
                <button type="button" className="mdl-btn" onClick={() => setProbeConfirm(false)}>{t("取消")}</button>
                <button type="button" className="mdl-btn is-primary" onClick={() => void runProbe()}>{t("发起请求")}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function DiscoverImportDialog({ rows, existingIds, onClose, onImport }: {
  rows: OmpModelRow[];
  existingIds: string[];
  onClose: () => void;
  onImport: (models: CustomModelConfig[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const dialogRef = useDialogA11y(true, onClose);
  const debouncedQuery = useDebouncedValue(query, 120);
  const existing = new Set(existingIds);
  const visible = rows.filter((r) => !debouncedQuery.trim() || `${r.id} ${r.name ?? ""}`.toLowerCase().includes(debouncedQuery.trim().toLowerCase()));
  const paging = usePagedCount(visible.length, 100);
  const available = visible.filter((r) => !existing.has(r.id));
  const toggle = (id: string) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  return (
    <div className="mdl-overlay">
      <div className="mdl-modal mdl-modal--wide" ref={dialogRef} role="dialog" aria-modal="true" aria-label={t("从发现结果导入")}>
        <div className="mdl-modal-head"><h3>{t("从发现结果导入")}</h3><button type="button" className="mdl-icon-btn" onClick={onClose}><X size={15} /></button></div>
        <p className="mdl-hint">{t("导入后将成为手动模型，服务端更新不会自动同步；仅内置 provider 建议改用 modelOverrides。")}</p>
        <div className="mdl-search"><Search size={14} /><input aria-label={t("搜索模型 ID 或名称")} className="mdl-input" value={query} placeholder={t("搜索模型 ID 或名称")} onChange={(e) => setQuery(e.target.value)} /></div>
        <div className="mdl-modal-list">
          {visible.slice(0, paging.visible).map((row) => {
            const disabled = existing.has(row.id);
            return (
              <label className={`mdl-import-row ${disabled ? "is-disabled" : ""}`} key={row.id}>
                <input type="checkbox" disabled={disabled} checked={selected.has(row.id)} onChange={() => toggle(row.id)} />
                <div className="mdl-import-main"><strong>{row.name || row.id}</strong><code>{row.id}</code></div>
                <div className="mdl-model-meta">
                  <span>{formatTokens(row.contextWindow)} / {formatTokens(row.maxTokens)}</span>
                  {row.thinking?.length ? <span className="mdl-tag is-accent">thinking: {row.thinking.join(",")}</span> : null}
                  {disabled ? <span className="mdl-tag is-muted">{t("已存在")}</span> : null}
                </div>
              </label>
            );
          })}
          {visible.length === 0 && <p className="mdl-hint">{t("没有匹配的模型")}</p>}
          {paging.hasMore && (
            <button type="button" className="mdl-more-btn" onClick={paging.more}>
              {t("显示更多（{shown} / {total}）").replace("{shown}", String(paging.visible)).replace("{total}", String(visible.length))}
            </button>
          )}
        </div>
        <div className="mdl-actions">
          <span className="mdl-muted">{t("已选 {n} / 可选 {m}").replace("{n}", String(selected.size)).replace("{m}", String(available.length))}</span>
          <button type="button" className="mdl-btn" onClick={() => setSelected(new Set(available.map((r) => r.id)))}>{t("全选可选")}</button>
          <button type="button" className="mdl-btn" onClick={onClose}>{t("取消")}</button>
          <button type="button" className="mdl-btn is-primary" disabled={selected.size === 0} onClick={() => onImport(visible.filter((r) => selected.has(r.id)).map(modelFromRow))}>{t("导入所选")}</button>
        </div>
      </div>
    </div>
  );
}

export function ProviderDetail({ provider, common, isOverride, onDelete, onSelect }: {
  provider: CustomProvider;
  common: V2CommonProps;
  isOverride: boolean;
  onDelete: (provider: CustomProvider) => void;
  onSelect?: (id: string) => void;
}) {
  const [testing, setTesting] = useState(false);
  const [idDraft, setIdDraft] = useState(provider.id);
  useEffect(() => setIdDraft(provider.id), [provider.id]);
  const [result, setResult] = useState<OmpModelsRunResult | null>(null);
  const [editingModel, setEditingModel] = useState<CustomModelConfig | null>(null);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [modeCache, setModeCache] = useState<Partial<Record<CredentialMode, string>>>({});
  const mode = credentialModeOf(provider);
  const switchMode = (target: CredentialMode) => {
    const result = switchCredentialMode(provider, target, modeCache);
    setModeCache(result.cache);
    if (result.provider === provider) return;
    // `patch` merges with the previous provider; pass explicit undefined for fields the new mode drops.
    const { auth, apiKey, ...rest } = result.provider;
    patch({ ...rest, apiKey, auth });
  };
  const health = effectiveHealth(common.health, provider);
  const discovered = common.modelRows.filter((m) => m.provider === provider.id);
  const envDefined = provider.apiKey && isEnvVarName(provider.apiKey);
  const envMissing = mode === "env" && envDefined && !common.env[provider.apiKey!] && !common.systemEnvVars.includes(provider.apiKey!);
  const [pendingModelDelete, setPendingModelDelete] = useState<CustomModelConfig | null>(null);
  const [pendingRename, setPendingRename] = useState<string | null>(null);
  const duplicateId = (nextId: string) => common.providers.some((p) => p.id !== provider.id && p.id === nextId);
  const rejectDuplicateId = (nextId: string) => {
    common.onToast("error", t("服务 ID 已存在：{id}", { id: nextId }));
    setIdDraft(provider.id);
  };
  // Commit the renamed ID on blur/Enter so the selected provider follows the new ID
  // and the detail panel does not vanish on the first keystroke.
  const commitProviderId = (rawId: string) => {
    const nextId = rawId.trim();
    if (!nextId) {
      setIdDraft(provider.id);
      return;
    }
    if (nextId === provider.id) return;
    if (duplicateId(nextId)) {
      rejectDuplicateId(nextId);
      return;
    }
    if (common.referencesOf({ provider: provider.id }).length > 0) {
      setPendingRename(nextId);
      return;
    }
    patch({ id: nextId });
    onSelect?.(nextId);
  };

  const patch = (next: Partial<CustomProvider>) => {
    const updated = common.providers.map((p) => {
      if (p.id !== provider.id) return p;
      const merged: CustomProvider = { ...p, ...next };
      // Object spread keeps keys that were deleted from the draft; treat undefined as "remove".
      for (const key of Object.keys(merged) as Array<keyof CustomProvider>) {
        if (merged[key] === undefined) delete merged[key];
      }
      return merged;
    });
    common.onChangeProviders(updated);
  };

  const test = async () => {
    setTesting(true);
    try {
      const res = await common.onRunModels({
        mode: "test",
        providers: common.providers,
        targetProvider: provider.id,
        targetCredentialMode: mode,
        env: common.env,
      });
      setResult(res);
      common.onDiagnostics?.(res.diagnostics);
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="mdl-detail-card">
      <div className="mdl-detail-head">
        <div className="mdl-avatar mdl-avatar--accent">{isOverride ? <Layers size={16} /> : provider.name?.slice(0, 1).toUpperCase() || provider.id.slice(0, 1).toUpperCase()}</div>
        <div className="mdl-detail-title">
          <strong>{provider.name || provider.id}</strong>
          <code>{provider.id}</code>
        </div>
        <span className={statusClass("accent")}>{isOverride ? t("覆盖中") : t("自定义")}</span>
        <div className="mdl-row-actions">
          <button type="button" className="mdl-btn" disabled={testing} onClick={() => void test()}>
            {testing ? <Loader2 size={13} className="mdl-spin" /> : <RefreshCw size={13} />} {t("测试连接")}
          </button>
          <button type="button" className="mdl-icon-btn" title={t("复制")}
            onClick={() => { void api.writeClipboard(provider.id); common.onToast("success", t("已复制服务 ID")); }}>
            <Copy size={14} />
          </button>
          <button type="button" className="mdl-icon-btn" title={t("删除")} aria-label={t("删除服务商")} onClick={() => onDelete(provider)}><Trash2 size={14} /></button>
        </div>
      </div>
      {(health.record || result) && <TestResultCard result={result ?? null} />}
      {health.record && !result && (
        <div className={`mdl-inline-status ${health.record.status === "failed" ? "is-err" : "is-ok"}`}>
          {t("上次测试")}：{health.record.message ?? health.record.status} · {formatTestTime(health.record.testedAt)}
          {health.stale && <span className="mdl-tag is-warn">{t("结果已过期")}</span>}
        </div>
      )}
      {isOverride && (
        <div className="mdl-alert is-warn">
          <strong>{t("正在覆盖内置服务商")}</strong>
          <p>{t("未设置 api 时不会修改内置服务协议；请勿随意添加手动模型，以免替换内置模型列表。")}</p>
        </div>
      )}
      <div className="mdl-section-title">{t("连接")}</div>
      <div className="mdl-form-grid">
        <div className="mdl-field"><label>{t("服务 ID")} <span className="mdl-req">*</span></label>
          <input
            className="mdl-input"
            value={idDraft}
            aria-label={t("服务 ID")}
            onChange={(e) => setIdDraft(e.target.value.trim())}
            onBlur={() => commitProviderId(idDraft)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !isImeComposing(e.nativeEvent)) {
                e.preventDefault();
                commitProviderId(idDraft);
              }
            }}
          />
        </div>
        <div className="mdl-field"><label>{t("显示名称")}</label>
          <input aria-label={t("显示名称")} className="mdl-input" value={provider.name ?? ""} placeholder={provider.id} onChange={(e) => patch({ name: e.target.value })} />
        </div>
        {!isOverride && (
          <div className="mdl-field"><label>{t("API 协议")} <code>api</code></label>
            <select aria-label={`${t("API 协议")} api`} className="mdl-input" value={provider.api ?? ""} onChange={(e) => patch({ api: e.target.value })}>
              <option value="">{t("继承 / 由模型指定")}</option>
              {(common.catalog?.providerApis ?? ["openai-completions", "openai-responses", "anthropic-messages", "google-generative-ai"]).map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
        )}
        <div className="mdl-field"><label>Base URL</label>
          <input aria-label="Base URL" className="mdl-input" value={provider.baseUrl ?? ""} placeholder="https://api.example.com/v1" onChange={(e) => patch({ baseUrl: e.target.value })} />
        </div>
      </div>
      <div className="mdl-section-title">{t("凭据")}</div>
      <div className="mdl-checks">
        {(["key", "env", "command", "none", "oauth"] as CredentialMode[]).map((m) => (
          <label key={m} className="mdl-check"><input type="radio" name={`cred-${provider.id}`} checked={mode === m} onChange={() => switchMode(m)} />
            {m === "key" ? t("直接填写 Key") : m === "env" ? t("引用环境变量模式") : m === "command" ? t("命令型凭据") : m === "none" ? t("无需认证") : "OAuth"}
          </label>
        ))}
      </div>
      {mode === "key" && (
        <div className="mdl-field">
          <KeyInput value={provider.apiKey ?? ""} onChange={(v) => patch({ apiKey: v })} onTest={() => void test()} testing={testing} />
          <div className="mdl-hint">{t("Key 将明文写入 models.yml；更推荐环境变量模式。")}</div>
        </div>
      )}
      {mode === "env" && (
        <div className="mdl-field">
          <label>{t("环境变量名")}</label>
          <input aria-label={t("环境变量名")} className="mdl-input" list="mdl-env-candidates" value={provider.apiKey ?? ""} placeholder="MY_PROVIDER_API_KEY" onChange={(e) => patch({ apiKey: e.target.value.trim() })} />
          <datalist id="mdl-env-candidates">
            {[...Object.keys(common.env), ...(common.catalog?.providers.flatMap((p) => p.envVars) ?? [])].map((k) => <option key={k} value={k} />)}
          </datalist>
          {envMissing && (
            <div className="mdl-alert is-warn">
              {t("变量 {key} 未定义：omp 会把变量名当作 Key 发送导致 401。").replace("{key}", provider.apiKey!)}
              <button type="button" className="mdl-btn" onClick={() => common.onRequestEnvVar?.(provider.apiKey!)}>{t("立即创建变量")}</button>
            </div>
          )}
        </div>
      )}
      {mode === "command" && (
        <div className="mdl-field">
          <label>{t("读取密钥的命令")}</label>
          <input aria-label={t("读取密钥的命令")} className="mdl-input" value={provider.apiKey ?? "!"} placeholder="!op read op://team/llm/key" onChange={(e) => patch({ apiKey: e.target.value })} />
          <div className="mdl-hint">{t("元数据校验不执行命令；真实请求时执行，超时 10s。")}</div>
        </div>
      )}
      {mode === "none" && <p className="mdl-hint">{t("本地无认证服务无需填写 Key。")}</p>}
      {mode === "oauth" && <div className="mdl-alert is-warn">{t("自定义服务商不会创建 OAuth 登录流程；通常需要选择内置服务商登录。")}</div>}

      <div className="mdl-section-title">{t("模型")} ({provider.models.length})</div>
      <div className="mdl-alert is-info">
        <strong>{t("自动发现：{count} 个模型").replace("{count}", String(discovered.length))}</strong>
        <div className="mdl-actions">
          {!isOverride && (
            <>
              <button type="button" className="mdl-btn" disabled={discoverOpen || !provider.baseUrl} onClick={() => setDiscoverOpen(true)}>
                <Plus size={13} /> {t("导入发现模型")}
              </button>
              <button type="button" className="mdl-btn" onClick={() => setEditingModel(newModelDraft())}><Plus size={13} /> {t("手动添加模型")}</button>
            </>
          )}
        </div>
      </div>
      <div className="mdl-table">
        {provider.models.map((model) => (
          <ModelRow key={model.id} model={model} providerId={provider.id} defaultModel={common.defaultModel}
            onSetDefault={() => common.onDefaultModelChange(`${provider.id}/${model.id}`)}
            onEdit={() => setEditingModel(model)}
            onDuplicate={() => {
              let id = `${model.id}-copy`;
              let n = 2;
              while (provider.models.some((m) => m.id === id)) id = `${model.id}-copy${n++}`;
              patch({ models: [...provider.models, { ...model, id }] });
              common.onToast("success", t("已复制为 {id}").replace("{id}", id));
            }}
            onDelete={() => setPendingModelDelete(model)} />
        ))}
        {provider.models.length === 0 && <p className="mdl-hint">{t("尚未声明手动模型；可通过自动发现或导入添加。")}</p>}
      </div>
      <div className="mdl-section-title">{t("自动发现")}</div>
      <div className="mdl-form-grid">
        <div className="mdl-field"><label>discovery.type</label>
          <select aria-label="discovery.type" className="mdl-input" value={provider.discovery?.type ?? ""} onChange={(e) => {
            const type = e.target.value;
            patch({ discovery: type ? { type } : undefined });
          }}>
            <option value="">{t("未启用")}</option>
            {(common.catalog?.discoveryTypes ?? []).map((d) => <option key={d.type} value={d.type}>{d.type}</option>)}
          </select>
        </div>
        <div className="mdl-field"><label>timeoutMs</label>
          <input aria-label="timeoutMs" className="mdl-input" type="number" min={1} value={provider.discovery?.timeoutMs ?? ""} placeholder={t("默认（本地 150–250ms，远端 10s）")}
            onChange={(e) => patch({ discovery: provider.discovery ? { ...provider.discovery, timeoutMs: e.target.value ? Number(e.target.value) : undefined } : undefined })} />
        </div>
      </div>
      {provider.discovery && (common.catalog?.discoveryTypes.find((d) => d.type === provider.discovery?.type)?.options ?? []).includes("injectV1") && (
        <label className="mdl-check"><input type="checkbox" checked={provider.discovery.injectV1 !== false}
          onChange={(e) => patch({ discovery: { ...provider.discovery!, injectV1: e.target.checked } })} /> injectV1（{t("向 /models 补 /v1")}）</label>
      )}
      {provider.discovery && (common.catalog?.discoveryTypes.find((d) => d.type === provider.discovery?.type)?.options ?? []).includes("advertisedReasoning") && (
        <label className="mdl-check"><input type="checkbox" checked={provider.discovery.advertisedReasoning !== false}
          onChange={(e) => patch({ discovery: { ...provider.discovery!, advertisedReasoning: e.target.checked } })} /> advertisedReasoning（{t("采用服务端声明的思考档位")}）</label>
      )}
      <div className="mdl-section-title">
        <button type="button" className="mdl-link-btn" onClick={() => setAdvancedOpen((v) => !v)}>
          <ChevronDown size={14} className={advancedOpen ? "is-open" : ""} /> {t("高级设置（headers / compat / modelOverrides / 原生字段）")}
        </button>
      </div>
      {advancedOpen && (
        <div className="mdl-advanced">
          <div className="mdl-section-title">headers</div>
          <HeadersEditor value={provider.headers} onChange={(next) => patch({ headers: next })} />
          <div className="mdl-section-title">compat <code>{t("（常用开关 + 其余 JSON）")}</code></div>
          <StructuredCompatEditor
            value={provider.compat ?? {}}
            knownKeys={common.catalog?.compatKeys ?? []}
            onChange={(next) => patch({ compat: next })} />
          <div className="mdl-section-title">modelOverrides <code>{t("（按模型覆盖字段）")}</code></div>
          <ModelOverridesEditor value={provider.modelOverrides ?? {}} onChange={(next) => patch({ modelOverrides: next })} />
        </div>
      )}
      {editingModel && (
        <ModelEditDrawer model={editingModel} providerId={provider.id} provider={provider} common={common} onClose={() => setEditingModel(null)}
          onApply={(next) => {
            const exists = provider.models.some((m) => m.id === next.id);
            patch({ models: exists ? provider.models.map((m) => (m.id === next.id ? next : m)) : [...provider.models, next] });
            setEditingModel(null);
          }} />
      )}
      {discoverOpen && (
        <DiscoverImportDialog rows={discovered} existingIds={provider.models.map((m) => m.id)} onClose={() => setDiscoverOpen(false)}
          onImport={(models) => {
            const map = new Map(provider.models.map((m) => [m.id, m]));
            for (const m of models) map.set(m.id, m);
            patch({ models: [...map.values()] });
            setDiscoverOpen(false);
            common.onToast("success", t("已导入 {n} 个模型，点击保存生效").replace("{n}", String(models.length)));
          }} />
      )}
      {pendingRename && (
        <ReferenceConfirmModal
          title={t("修改服务 ID")}
          description={t("确认将 {from} 改为 {to}？").replace("{from}", provider.id).replace("{to}", pendingRename)}
          hits={common.referencesOf({ provider: provider.id })}
          confirmLabel={t("改名")}
          onCancel={() => {
            setPendingRename(null);
            setIdDraft(provider.id);
          }}
          onConfirm={() => {
            if (pendingRename && duplicateId(pendingRename)) {
              rejectDuplicateId(pendingRename);
              setPendingRename(null);
              return;
            }
            if (pendingRename) {
              patch({ id: pendingRename });
              onSelect?.(pendingRename);
            }
            setPendingRename(null);
          }}
          onConfirmClear={() => {
            if (pendingRename && duplicateId(pendingRename)) {
              rejectDuplicateId(pendingRename);
              setPendingRename(null);
              return;
            }
            if (pendingRename) {
              common.onClearModelReferences({ provider: provider.id });
              patch({ id: pendingRename });
              onSelect?.(pendingRename);
            }
            setPendingRename(null);
          }}
        />
      )}
      {pendingModelDelete && (
        <ReferenceConfirmModal
          title={t("删除模型")}
          description={t("确认删除模型 {id}？").replace("{id}", `${provider.id}/${pendingModelDelete.id}`)}
          hits={common.referencesOf({ provider: provider.id, model: pendingModelDelete.id })}
          confirmLabel={t("删除")}
          onCancel={() => setPendingModelDelete(null)}
          onConfirm={() => {
            patch({ models: provider.models.filter((m) => m.id !== pendingModelDelete.id) });
            setPendingModelDelete(null);
          }}
          onConfirmClear={() => {
            common.onClearModelReferences({ provider: provider.id, model: pendingModelDelete.id });
            patch({ models: provider.models.filter((m) => m.id !== pendingModelDelete.id) });
            setPendingModelDelete(null);
          }}
        />
      )}
    </div>
  );
}

export function LoginHelperOverlay({ workspace, providerId, onClose, onSuccess, onToast }: {
  workspace: string;
  providerId: string;
  onClose: () => void;
  onSuccess: () => void;
  onToast: V2CommonProps["onToast"];
}) {
  const [status, setStatus] = useState<"waiting" | "error" | "terminal">("waiting");
  const [message, setMessage] = useState("");
  const [terminalText, setTerminalText] = useState("");
  const [terminalInput, setTerminalInput] = useState("");
  const [rpcBusy, setRpcBusy] = useState(false);
  const [openUrl, setOpenUrl] = useState<OpenUrlInfo | null>(null);
  const overlayRef = useDialogA11y(true, onClose);

  useEffect(() => {
    setOpenUrl(null);
  }, [providerId]);

  useEffect(() => {
    const offFrame = api.onFrame(({ workspace: ws, frame }) => {
      if (frame.type !== "extension_ui_request" || !samePath(ws, workspace)) return;
      const info = parseOpenUrlFrame(frame);
      if (info) setOpenUrl(info);
    });
    return () => offFrame();
  }, [workspace]);

  useEffect(() => {
    const offData = api.onAuthTerminalData((payload) => {
      if (payload.providerId === providerId) setTerminalText((prev) => (prev + payload.chunk).slice(-20_000));
    });
    const offExit = api.onAuthTerminalExit((payload) => {
      if (payload.providerId !== providerId) return;
      setTerminalText((prev) => `${prev}\n${t("登录进程退出（退出码 {code}）").replace("{code}", String(payload.exitCode))}`);
      if (payload.exitCode === 0) onSuccess();
    });
    return () => {
      offData();
      offExit();
      void api.ompAuthTerminalClose(providerId);
    };
  }, [providerId, onSuccess]);

  const start = async () => {
    setOpenUrl(null);
    setRpcBusy(true);
    setStatus("waiting");
    setMessage(t("正在等待内核授权请求…"));
    try {
      const data = await unwrap(api.ompAuthLogin(workspace, providerId));
      toastAuthRefresh(data, onToast);
      onSuccess();
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setRpcBusy(false);
    }
  };

  const startTerminal = async () => {
    setOpenUrl(null);
    setStatus("terminal");
    setTerminalText(t("正在隔离环境启动登录终端…"));
    try {
      await unwrap(api.ompAuthTerminalLogin(workspace, providerId));
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof Error ? err.message : String(err));
    }
  };

  const copyOpenUrl = async () => {
    if (!openUrl) return;
    try {
      await unwrap(api.writeClipboard(openUrl.copyTarget));
      onToast("success", t("已复制链接"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };

  const openOpenUrl = () => {
    if (!openUrl) return;
    void unwrap(api.openExternal(openUrl.copyTarget)).catch((err: unknown) => {
      onToast("error", err instanceof Error ? err.message : String(err), t("打开失败"));
    });
  };

  return (
    <div className="mdl-overlay">
      <div className="mdl-modal mdl-modal--wide" ref={overlayRef} role="dialog" aria-modal="true" aria-label={t("登录服务商")}>
        <div className="mdl-modal-head"><h3>{t("登录服务商")} · {providerId}</h3><button type="button" className="mdl-icon-btn" aria-label="Close" onClick={onClose}><X size={15} /></button></div>
        {status === "error" ? (
          <div className="mdl-alert is-warn">
            <strong>{t("登录受限或失败")}</strong>
            <p>{message}</p>
            <p className="mdl-hint">{t("可尝试在应用内隔离终端登录；不会读写 ~/.omp，也不影响正在运行的对话。")}</p>
          </div>
        ) : status === "terminal" ? (
          <>
            <p className="mdl-hint">{t("独立短生命周期终端，凭据保存在 OmpBuddy 隔离目录；完成后关闭弹窗或等待退出。")}</p>
            <pre className="mdl-terminal">{terminalText}</pre>
            <div className="mdl-keyrow">
              <input aria-label={t("向终端输入（如授权码）")} className="mdl-input" value={terminalInput} placeholder={t("向终端输入（如授权码）")}
                onChange={(e) => setTerminalInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                    void api.ompAuthTerminalInput(providerId, `${terminalInput}\r`);
                    setTerminalInput("");
                  }
                }} />
              <button type="button" className="mdl-btn" onClick={() => { void api.ompAuthTerminalInput(providerId, `${terminalInput}\r`); setTerminalInput(""); }}>{t("发送")}</button>
            </div>
          </>
        ) : (
          <p className="mdl-hint">{message}</p>
        )}
        {openUrl && (
          <div className="mdl-auth-link">
            <div className="mdl-auth-link-title">{t("授权链接")}</div>
            {openUrl.instructions && <p className="mdl-hint">{openUrl.instructions}</p>}
            <code className="mdl-auth-link-url" title={openUrl.copyTarget}>{openUrl.copyTarget}</code>
            <div className="mdl-actions">
              <button type="button" className="mdl-btn" onClick={() => void copyOpenUrl()}>
                <Copy size={13} /> {t("复制链接")}
              </button>
              {openUrl.canOpen && (
                <button type="button" className="mdl-btn" onClick={openOpenUrl}>
                  <ExternalLink size={13} /> {t("打开")}
                </button>
              )}
            </div>
          </div>
        )}
        <div className="mdl-actions">
          <button type="button" className="mdl-btn" onClick={onClose}>{t("关闭")}</button>
          {status !== "terminal" && <button type="button" className="mdl-btn" disabled={rpcBusy} onClick={() => void startTerminal()}>{t("在应用内终端登录")}</button>}
          {status !== "error" && status !== "terminal" && <button type="button" className="mdl-btn is-primary" disabled={rpcBusy} onClick={() => void start()}>{t("开始登录")}</button>}
        </div>
      </div>
    </div>
  );
}
