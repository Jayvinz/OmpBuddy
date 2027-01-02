import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, Check, ChevronRight, ExternalLink, RefreshCw, Search, Terminal, X } from "lucide-react";
import { api, unwrap } from "../bridge";
import { t, type MessageKey } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";
import type { OnboardingStep } from "../lib/setupState";
import type {
  LoginProviderInfo,
  ModelPickerResult,
  OmpModelRow,
  OmpSettingsSnapshot,
  PickerRow,
  ProviderCatalog,
  ProviderCatalogProvider,
  ProviderCatalogResult,
  ProviderHealthMap,
  Settings,
  Toast,
} from "../types";
import { Logo } from "./Logo";
import type { SettingsSection } from "./SettingsModal";
import { LoginHelperOverlay, ProviderBuiltinDetail, ProviderQuickSetup } from "./models-v2/ProviderPanels";
import type { V2CommonProps } from "./models-v2/shared";

const FALLBACK_PROVIDERS: ProviderCatalogProvider[] = [
  { id: "deepseek", name: "DeepSeek", group: "recommended", envVars: ["DEEPSEEK_API_KEY"], loginKinds: [], available: true, showInLoginList: false, local: false, validateUrl: "https://api.deepseek.com/user/balance" },
  { id: "openai", name: "OpenAI", group: "recommended", envVars: ["OPENAI_API_KEY"], loginKinds: ["oauth-code"], available: true, showInLoginList: true, local: false },
  { id: "anthropic", name: "Anthropic", group: "recommended", envVars: ["ANTHROPIC_API_KEY"], loginKinds: ["oauth-code"], available: true, showInLoginList: true, local: false },
  { id: "google", name: "Google", group: "api-key", envVars: ["GEMINI_API_KEY"], loginKinds: [], available: true, showInLoginList: false, local: false },
  { id: "openrouter", name: "OpenRouter", group: "api-key", envVars: ["OPENROUTER_API_KEY"], loginKinds: [], available: true, showInLoginList: false, local: false },
  { id: "ollama", name: "Ollama", group: "local", envVars: [], loginKinds: [], available: true, showInLoginList: false, local: true },
];

const FALLBACK_CATALOG: ProviderCatalog = {
  generatedAt: "",
  providers: FALLBACK_PROVIDERS,
  endpointTypes: [],
  providerApis: [],
  modelApis: [],
  discoveryTypes: [],
  modelKinds: [],
  thinkingModes: [],
  thinkingEfforts: [],
  modelTokenizers: [],
  compatKeys: [],
  degraded: true,
};

const STEP_LABELS: MessageKey[] = ["选择接入方式", "接入凭据", "设定默认模型"];

export interface OnboardingWizardProps {
  workspace: string;
  settings: Settings;
  defaultModel: string | null;
  initialStep: OnboardingStep;
  queryModels: (query?: string) => Promise<ModelPickerResult>;
  onApplySettings: (next: Settings) => Promise<void>;
  onDefaultModelChange: (selector: string) => Promise<void>;
  onToast: (kind: Toast["kind"], message: string, title?: string, action?: Toast["action"]) => void;
  onOpenSettings: (section: SettingsSection) => void;
  onComplete: () => Promise<void>;
  onSkip: (skipAll: boolean) => Promise<void>;
  hidden?: boolean;
}

export function OnboardingWizard({
  workspace,
  settings,
  defaultModel,
  initialStep,
  queryModels,
  onApplySettings,
  onDefaultModelChange,
  onToast,
  onOpenSettings,
  onComplete,
  onSkip,
  hidden = false,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<OnboardingStep>(initialStep);
  const [providerQuery, setProviderQuery] = useState("");
  const [modelQuery, setModelQuery] = useState("");
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(defaultModel ?? "");
  const [loginTarget, setLoginTarget] = useState<string | null>(null);
  const [catalogResult, setCatalogResult] = useState<ProviderCatalogResult | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [loginProviders, setLoginProviders] = useState<LoginProviderInfo[]>([]);
  const [modelRows, setModelRows] = useState<OmpModelRow[]>([]);
  const [health, setHealth] = useState<ProviderHealthMap | null>(null);
  const [ompSnapshot, setOmpSnapshot] = useState<OmpSettingsSnapshot | null>(null);
  const [picker, setPicker] = useState<ModelPickerResult | null>(null);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const headRef = useRef<HTMLHeadingElement>(null);
  const pickerSeqRef = useRef(0);
  const skipRef = useRef(onSkip);
  skipRef.current = onSkip;

  const catalog = catalogError ? FALLBACK_CATALOG : (catalogResult?.catalog ?? null);
  const systemEnvVars = catalogResult?.systemEnvVars ?? [];
  const env = settings.env;

  const loadCatalog = useCallback((refresh = false) => {
    setCatalogLoading(true);
    setCatalogError("");
    void Promise.allSettled([
      api.ompProvidersCatalog(refresh),
      api.modelHealthGet(),
      api.runOmpModels({ mode: refresh ? "refresh" : "list", kind: "all", workspace }),
      api.listOmpSettings(workspace),
    ]).then(([catRes, healthRes, modelsRes, ompRes]) => {
      if (catRes.status === "fulfilled" && catRes.value.ok) setCatalogResult(catRes.value.data);
      else {
        setCatalogError(catRes.status === "rejected" ? String(catRes.reason) : "catalog error");
        setCatalogResult(null);
      }
      if (healthRes.status === "fulfilled" && healthRes.value.ok) setHealth(healthRes.value.data);
      if (modelsRes.status === "fulfilled" && modelsRes.value.ok) setModelRows(modelsRes.value.data.models ?? []);
      if (ompRes.status === "fulfilled" && ompRes.value.ok) setOmpSnapshot(ompRes.value.data);
    }).finally(() => setCatalogLoading(false));
  }, [workspace]);

  // Login RPC needs a live kernel; only start one when the user asks to sign in.
  const startLogin = useCallback(async (id: string) => {
    try {
      await unwrap(api.ensureKernel(workspace));
      const res = await unwrap(api.ompAuthLoginProviders(workspace));
      setLoginProviders(res.providers ?? []);
      setLoginTarget(id);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    }
  }, [workspace, onToast]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  useEffect(() => {
    if (hidden) return;
    headRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !loginTarget && !isImeComposing(event)) {
        event.preventDefault();
        event.stopPropagation();
        void skipRef.current(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [hidden, loginTarget]);

  useEffect(() => {
    if (step !== 3) return;
    const seq = ++pickerSeqRef.current;
    setPickerLoading(true);
    const timer = window.setTimeout(() => {
      void queryModels(modelQuery.trim()).then((res) => {
        if (seq !== pickerSeqRef.current) return;
        setPicker(res);
        setPickerLoading(false);
        setSelectedModel((prev) => {
          if (prev && res.rows.some((r) => `${r.provider}/${r.id}` === prev)) return prev;
          return res.rows[0] ? `${res.rows[0].provider}/${res.rows[0].id}` : "";
        });
      }).catch(() => {
        if (seq !== pickerSeqRef.current) return;
        setPicker({ rows: [], recent: 0, total: 0 });
        setPickerLoading(false);
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [step, modelQuery, queryModels]);

  const disabledProviders = useMemo(() => {
    const change = ompSnapshot?.entries.find((e) => e.id === "disabledProviders");
    return Array.isArray(change?.value) ? change!.value.map(String) : [];
  }, [ompSnapshot]);

  const onRunModels = useCallback(async (request: Parameters<V2CommonProps["onRunModels"]>[0]) => {
    return unwrap(api.runOmpModels({ ...request, workspace }));
  }, [workspace]);

  const applyPatch = useCallback(async (patch: Partial<Settings>) => {
    await onApplySettings({ ...settings, ...patch });
  }, [settings, onApplySettings]);

  const common: V2CommonProps = {
    providers: settings.providers,
    onChangeProviders: (next) => void applyPatch({ providers: next }),
    env,
    onChangeEnv: (next) => void applyPatch({ env: next }),
    catalog,
    systemEnvVars,
    loginProviders,
    disabledProviders,
    onDisabledProvidersChange: () => undefined,
    modelRows,
    health,
    workspace,
    defaultModel: defaultModel ?? "",
    onDefaultModelChange: (selector) => void onDefaultModelChange(selector),
    onToast,
    onRunModels,
    onRefreshCatalog: () => loadCatalog(true),
    catalogLoading,
    catalogError,
    onDiagnostics: () => undefined,
    topLevel: {
      providerIcons: settings.providerIcons,
      fallbackImageCountBudget: settings.fallbackImageCountBudget,
    },
    onChangeTopLevel: (patch) => void applyPatch(patch),
    onApplySettings: async (patch) => {
      await onApplySettings({ ...settings, ...patch });
      return true;
    },
    referencesOf: () => [],
    onClearModelReferences: () => undefined,
    appVersion: "",
  };

  const providerList = useMemo(() => {
    const items = catalog?.providers ?? [];
    const q = providerQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((p) => `${p.id} ${p.name} ${p.envVars.join(" ")}`.toLowerCase().includes(q));
  }, [catalog, providerQuery]);

  const recommended = providerList.filter((p) => p.group === "recommended").slice(0, 3);
  const others = providerList.filter((p) => !recommended.includes(p));
  const customGatewayMatch = !providerQuery.trim() || /网关|自定义|gateway|custom|openai|兼容/i.test(providerQuery.trim());
  const selectedMeta = catalog?.providers.find((p) => p.id === selectedProvider) ?? null;
  const loginInfo = loginProviders.find((p) => p.id === selectedProvider);
  const canProceedFromStep2 = !selectedMeta
    ? true
    : selectedMeta.local
      ? modelRows.some((m) => m.provider === selectedMeta.id)
      : Boolean(loginInfo?.authenticated) ||
        selectedMeta.envVars.some((key) => Boolean(env[key] || systemEnvVars.includes(key))) ||
        modelRows.some((m) => m.provider === selectedMeta.id);

  const chooseProvider = (id: string) => {
    setSelectedProvider(id);
    setStep(2);
  };

  const finish = async () => {
    if (!selectedModel || busy) return;
    setBusy(true);
    try {
      await onDefaultModelChange(selectedModel);
      await onComplete();
      setDone(true);
      onToast("success", t("设置向导已完成"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const stepTitle = step === 1 ? t("选择接入方式") : step === 2 ? t("接入凭据") : t("设定默认模型");
  const stepSubtitle = step === 1
    ? t("先接入一个模型服务商，即可开始对话。")
    : step === 2 && selectedMeta
      ? t("接入 {provider}").replace("{provider}", selectedMeta.name)
      : t("设定默认模型");

  return (
    <div className={`onb-layer${hidden ? " is-hidden" : ""}`} aria-hidden={hidden || undefined}>
      <section className="onb-card" role="dialog" aria-modal="false" aria-label={t("欢迎使用 OmpBuddy")}>
        <header className="onb-head">
          <div className="onb-head-main">
            <span className="onb-head-logo"><Logo /></span>
            <div className="onb-head-text">
              <div className="onb-title-row">
                <h1 className="onb-title" ref={headRef} tabIndex={-1}>{t("欢迎使用 OmpBuddy")}</h1>
                <span className="onb-tag is-accent">{t("第 {step} / 3 步").replace("{step}", String(step))}</span>
              </div>
              <p className="onb-subtitle">{t("先接入一个模型服务商，即可开始对话。")}</p>
            </div>
          </div>
          <div className="onb-head-actions">
            {step > 1 && (
              <button type="button" className="onb-back" onClick={() => setStep((step - 1) as OnboardingStep)} aria-label={t("上一步")}>
                <ArrowLeft size={13} /> {t("上一步")}
              </button>
            )}
            <button type="button" className="mdl-icon-btn" onClick={() => void onSkip(false)} aria-label={t("关闭设置向导（稍后设置）")} title={t("稍后设置")}>
              <X size={15} />
            </button>
          </div>
        </header>

        <div className="onb-stepbar">
          <div className="onb-step-top">
            <span className="onb-step-count">{stepTitle}</span>
            <span className="onb-step-hint">{t("可随时跳过或关闭")}</span>
          </div>
          <div className="onb-steps" aria-label={t("设置向导")}>
            {STEP_LABELS.map((label, index) => {
              const n = (index + 1) as OnboardingStep;
              const cls = n === step ? "is-current" : n < step ? "is-done" : "";
              return (
                <span key={label} className={`onb-step ${cls}`} aria-current={n === step ? "step" : undefined}>
                  <span className="onb-step-num">{n < step ? <Check size={10} /> : n}</span>
                  <span className="onb-step-label">{t(label)}</span>
                </span>
              );
            })}
          </div>
        </div>

        <div className="onb-body">
          {step === 1 && (
            <>
              <div className="onb-search-wrap">
                <Search size={14} />
                <input
                  className="mdl-input onb-search"
                  value={providerQuery}
                  onChange={(e) => setProviderQuery(e.target.value)}
                  placeholder={t("搜索服务商、环境变量名或中文名…")}
                  aria-label={t("搜索服务商、环境变量名或中文名…")}
                />
                {providerQuery && (
                  <button type="button" className="onb-search-clear" onClick={() => setProviderQuery("")} aria-label={t("关闭")}>
                    <X size={12} />
                  </button>
                )}
              </div>
              {catalogLoading && !catalog && (
                <div className="onb-banner is-info"><span>{t("正在读取服务商目录…")}</span></div>
              )}
              {catalogError && (
                <div className="onb-banner is-warn" role="alert">
                  <AlertCircle size={14} />
                  <div className="onb-banner-body">{t("服务目录读取失败，正在使用静态回退目录")}</div>
                  <div className="onb-banner-actions">
                    <button type="button" className="onb-banner-btn" onClick={() => loadCatalog(true)}>
                      <RefreshCw size={11} /> {t("重试")}
                    </button>
                  </div>
                </div>
              )}
              {recommended.length > 0 && (
                <>
                  <div className="onb-sec-title"><span>{t("推荐接入")}</span><span>{t("按常用程度排序")}</span></div>
                  <div className="onb-grid">
                    {recommended.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={`onb-prov-card ${selectedProvider === p.id ? "is-selected" : ""}`}
                        aria-pressed={selectedProvider === p.id}
                        onClick={() => setSelectedProvider(p.id)}
                      >
                        <span className="onb-prov-card-top">
                          <span className="onb-avatar">{p.name.slice(0, 2).toUpperCase()}</span>
                          <ChevronRight size={14} />
                        </span>
                        <span>
                          <span className="onb-prov-name">{p.name}</span>
                          <span className="onb-prov-meta" style={{ display: "block" }}>
                            {p.envVars.length > 0 ? t("API Key 接入") : p.local ? t("本地引擎") : t("应用内登录")} · {p.envVars[0] ?? p.id}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </>
              )}
              {customGatewayMatch && (
                <>
                  <div className="onb-sec-title"><span>{t("自定义网关")}</span></div>
                  <div className="onb-other-row">
                    <span className="onb-avatar is-sm is-neutral"><Terminal size={13} /></span>
                    <span className="onb-list-row-main">
                      <span className="onb-list-row-title">{t("接入公司或自建 OpenAI 兼容网关")}</span>
                    </span>
                    <button type="button" className="mdl-btn mdl-btn-outline" onClick={() => onOpenSettings("models")}>
                      {t("前往自定义网关")} <ChevronRight size={12} />
                    </button>
                  </div>
                </>
              )}
              <div className="onb-sec-title"><span>{t("全部服务商与接入方式")}</span><span>{t("内置服务商 · 本地引擎 · 其它")}</span></div>
              <div className="onb-list">
                {others.length === 0 && !customGatewayMatch && <div className="mdl-empty">{t("没有找到匹配「{query}」的服务商").replace("{query}", providerQuery)}</div>}
                {others.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`onb-list-row ${selectedProvider === p.id ? "is-selected" : ""}`}
                    aria-pressed={selectedProvider === p.id}
                    onClick={() => setSelectedProvider(p.id)}
                  >
                    <span className="onb-avatar is-sm">{p.name.slice(0, 1).toUpperCase()}</span>
                    <span className="onb-list-row-main">
                      <span className="onb-list-row-title">{p.name}</span>
                      <span className="onb-list-row-sub">{p.local ? t("本地引擎") : p.envVars[0] ?? p.id}</span>
                    </span>
                    {p.local && <span className="onb-tag is-ok">{t("本地引擎")}</span>}
                    <ChevronRight size={13} />
                  </button>
                ))}
              </div>
            </>
          )}

          {step === 2 && selectedMeta && (
            <>
              <p className="onb-copy">{stepSubtitle}</p>
              {selectedMeta.local ? (
                <ProviderBuiltinDetail meta={selectedMeta} common={common} onLogin={(id) => void startLogin(id)} />
              ) : (selectedMeta.envVars.length === 0 && selectedMeta.loginKinds.length > 0) || (loginInfo && !selectedMeta.envVars.length) ? (
                <>
                  <div className="onb-banner is-info">
                    <span>{t("应用内登录")}</span>
                    <div className="onb-banner-actions">
                      <button type="button" className="onb-banner-btn" onClick={() => void startLogin(selectedMeta.id)}>
                        {t("在应用内终端登录")}
                      </button>
                    </div>
                  </div>
                  <div className="onb-method-tabs" role="tablist" aria-label={t("应用内登录")}>
                    <button type="button" className="onb-method-tab is-on" role="tab" aria-selected="true" onClick={() => void startLogin(selectedMeta.id)}>
                      {t("应用内登录")}
                    </button>
                  </div>
                </>
              ) : (
                <ProviderQuickSetup
                  meta={selectedMeta}
                  common={common}
                  onCreated={() => setStep(3)}
                  onLogin={(id) => void startLogin(id)}
                />
              )}
              {loginTarget && (
                <LoginHelperOverlay
                  workspace={workspace}
                  providerId={loginTarget}
                  onClose={() => setLoginTarget(null)}
                  onSuccess={() => {
                    setLoginTarget(null);
                    loadCatalog(true);
                    setStep(3);
                  }}
                  onToast={onToast}
                />
              )}
            </>
          )}

          {step === 3 && (
            <>
              {done ? (
                <div className="onb-done">
                  <div className="onb-done-icon"><Check size={18} /></div>
                  <h2 className="onb-done-title">{t("已接入 {provider} · 默认模型 {model}").replace("{provider}", selectedModel.split("/")[0] ?? "").replace("{model}", selectedModel.split("/").slice(1).join("/"))}</h2>
                  <p className="onb-done-sub">{t("默认模型角色 default 已生效，新会话将直接使用该模型。")}</p>
                </div>
              ) : (
                <>
                  <div className="onb-search-wrap">
                    <Search size={14} />
                    <input
                      className="mdl-input onb-search"
                      value={modelQuery}
                      onChange={(e) => setModelQuery(e.target.value)}
                      placeholder={t("搜索模型 ID、服务商或能力…")}
                      aria-label={t("搜索模型 ID、服务商或能力…")}
                    />
                  </div>
                  <div className="onb-sec-title"><span>{t("可用模型")}</span><span>{picker?.total ?? 0}</span></div>
                  <div className="onb-model-list" role="radiogroup" aria-label={t("可用模型")}>
                    {pickerLoading && <div className="onb-banner is-info">{t("正在读取服务商目录…")}</div>}
                    {!pickerLoading && (picker?.rows.length ?? 0) === 0 && (
                      <div className="mdl-empty">
                        <p>{t("暂无可用模型")}</p>
                        <button type="button" className="mdl-btn mdl-btn-outline" onClick={() => setStep(1)}>{t("返回选择接入方式")}</button>
                      </div>
                    )}
                    {(picker?.rows ?? []).map((row: PickerRow) => {
                      const selector = `${row.provider}/${row.id}`;
                      return (
                        <button
                          key={selector}
                          type="button"
                          role="radio"
                          aria-checked={selectedModel === selector}
                          className={`onb-model-row ${selectedModel === selector ? "is-selected" : ""}`}
                          onClick={() => setSelectedModel(selector)}
                        >
                          <span className="onb-radio" />
                          <span className="onb-list-row-main">
                            <span className="onb-list-row-title">{row.id}</span>
                            <span className="onb-list-row-sub">{row.name || row.provider}</span>
                          </span>
                          <span className="onb-tag is-mono">{row.provider}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}
          {step === 2 && (
            <div className="onb-foot-note">
              <button type="button" className="mdl-link-btn" onClick={() => onOpenSettings("models")}>
                {t("打开设置排查")} <ExternalLink size={11} />
              </button>
            </div>
          )}
        </div>

        <footer className="onb-foot">
          <div className="onb-foot-left">
            <button type="button" className="mdl-btn mdl-btn-ghost" onClick={() => void onSkip(false)}>{t("稍后设置")}</button>
            <button type="button" className="mdl-btn mdl-btn-ghost" onClick={() => void onSkip(true)}>{t("暂不设置，不再提示")}</button>
          </div>
          <div className="onb-foot-right">
            <span className="onb-foot-note">{t("完成后可随时从设置中重开")}</span>
            {step === 1 && (
              <button type="button" className="mdl-btn mdl-btn-primary" disabled={!selectedProvider} onClick={() => selectedProvider && chooseProvider(selectedProvider)}>
                {t("下一步")} <ChevronRight size={13} />
              </button>
            )}
            {step === 2 && (
              <button type="button" className="mdl-btn mdl-btn-primary" disabled={!canProceedFromStep2} onClick={() => setStep(3)}>
                {t("设定默认模型")} <ChevronRight size={13} />
              </button>
            )}
            {step === 3 && !done && (
              <button type="button" className="mdl-btn mdl-btn-primary" disabled={!selectedModel || busy} onClick={() => void finish()}>
                {t("开始使用")} <ChevronRight size={13} />
              </button>
            )}
          </div>
        </footer>
      </section>
    </div>
  );
}
