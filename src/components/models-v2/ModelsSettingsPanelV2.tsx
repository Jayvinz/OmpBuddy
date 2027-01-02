import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from "react";
import { ChevronDown, Layers, Loader2, Plus, RefreshCw, Search, Server, Wrench } from "lucide-react";
import { api, unwrap } from "../../bridge";
import { t, type MessageKey } from "../../lib/i18n";
import { catalogGroupLabel, deriveProviderStatus, validateProvidersLocal, type CredentialMode } from "../../lib/modelProviders";
import { clearModelReferences, collectModelReferences, effectiveReferences } from "../../lib/modelReferences";
import { sameFallbackChains, sameRoleRecord } from "../../lib/modelRoles";
import { envEntriesToRecord, envRecordToEntries } from "../../lib/modelConfig";
import type {
  AppInfo,
  CustomProvider,
  EnvEntry,
  KernelState,
  LoginProviderInfo,
  ModelDiagnostic,
  OmpModelRow,
  OmpModelsRunResult,
  OmpSettingChange,
  OmpSettingsSnapshot,
  Settings,
  ProviderCatalog,
  ProviderCatalogResult,
  ProviderHealthMap,
  RoleMatrixData,
  Toast,
} from "../../types";
import { CredentialsMigrationPanel, DiagnosticsPanel, EnvVarsPanel, ModelCatalogPanel, PolicySummaryPanel, RolesPanelWrapper } from "./OtherPanels";
import { LoginHelperOverlay, ProviderBuiltinDetail, ProviderDetail, ProviderQuickSetup } from "./ProviderPanels";
import { ReferenceConfirmModal } from "./ReferenceConfirmModal";
import { statusClass, type ToastKind, type V2CommonProps } from "./shared";
import { useDebouncedValue, usePagedCount } from "./a11y";

type TabId = "providers" | "catalog" | "roles" | "env" | "diagnostics";

export interface ModelsSettingsPanelV2Props {
  workspace: string;
  providers: CustomProvider[];
  onChangeProviders: (next: CustomProvider[]) => void;
  envEntries: EnvEntry[];
  onChangeEnvEntries: (next: EnvEntry[]) => void;
  appInfo: AppInfo;
  defaultModel: string;
  refreshTick: number;
  onDefaultModelChange: (selector: string) => void;
  onDisabledProvidersChange: (next: string[] | null) => void;
  onSelectSection?: (section: string) => void;
  topLevel: Pick<Settings, "providerIcons" | "fallbackImageCountBudget">;
  onChangeTopLevel: (patch: Pick<Settings, "providerIcons" | "fallbackImageCountBudget">) => void;
  onApplySettings: (patch: Partial<Settings>) => Promise<boolean>;
  onToast: (kind: ToastKind, message: string, title?: string, action?: Toast["action"]) => void;
  onErrorsChange: (errors: string[]) => void;
  ompSnapshot: OmpSettingsSnapshot | null;
  ompLoading: boolean;
  ompError: string;
  ompChanges: Record<string, OmpSettingChange>;
  onOmpDraftChange: (key: string, change: OmpSettingChange | null) => void;
  kernelState: KernelState | null;
  loadRoleData: (workspace: string) => Promise<RoleMatrixData>;
}

const TABS: Array<{ id: TabId; label: MessageKey }> = [
  { id: "providers", label: "服务商" },
  { id: "catalog", label: "模型目录" },
  { id: "roles", label: "角色与预设" },
  { id: "env", label: "环境变量" },
  { id: "diagnostics", label: "诊断与备份" },
];

export function ModelsSettingsPanelV2(props: ModelsSettingsPanelV2Props) {
  const {
    workspace, providers, onChangeProviders, envEntries, onChangeEnvEntries, appInfo,
    defaultModel, refreshTick, onDefaultModelChange, onDisabledProvidersChange, onSelectSection,
    topLevel, onChangeTopLevel, onApplySettings,
    onToast, onErrorsChange, ompSnapshot, ompLoading, ompError, ompChanges, onOmpDraftChange,
    kernelState, loadRoleData,
  } = props;
  const [tab, setTab] = useState<TabId>("providers");
  const [catalogResult, setCatalogResult] = useState<ProviderCatalogResult | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [loginProviders, setLoginProviders] = useState<LoginProviderInfo[]>([]);
  const [health, setHealth] = useState<ProviderHealthMap | null>(null);
  const [modelRows, setModelRows] = useState<OmpModelRow[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [diagnostics, setDiagnostics] = useState<ModelDiagnostic[]>([]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>(() => {
    const configured = providers[0]?.id;
    if (configured) return configured;
    const fromDefault = defaultModel?.includes("/") ? defaultModel.split("/")[0] : "";
    return fromDefault || "deepseek";
  });
  const [templateOpen, setTemplateOpen] = useState(false);
  const [loginTarget, setLoginTarget] = useState<string | null>(null);
  const [envPrefill, setEnvPrefill] = useState("");

  const env = useMemo(() => envEntriesToRecord(envEntries), [envEntries]);
  const catalog = catalogResult?.catalog ?? null;
  const systemEnvVars = catalogResult?.systemEnvVars ?? [];
  const disabledProviders = useMemo(() => {
    const change = ompChanges.disabledProviders;
    if (change?.value !== undefined) return Array.isArray(change.value) ? change.value.map(String) : [];
    const entry = ompSnapshot?.entries.find((e) => e.id === "disabledProviders");
    return Array.isArray(entry?.value) ? entry!.value.map(String) : [];
  }, [ompChanges, ompSnapshot]);

  const onChangeEnv = useCallback((next: Record<string, string>) => onChangeEnvEntries(envRecordToEntries(next)), [onChangeEnvEntries]);
  const onRunModels = useCallback(async (request: {
    mode: "list" | "refresh" | "validate" | "test";
    providers?: CustomProvider[];
    targetProvider?: string;
    targetCredentialMode?: "key" | "env" | "command" | "none" | "oauth";
    probeUrl?: string;
    env?: Record<string, string>;
  }): Promise<OmpModelsRunResult> => {
    const result = await unwrap(api.runOmpModels({ ...request, workspace }));
    setDiagnostics(result.diagnostics ?? []);
    return result;
  }, [workspace]);

  const loadCatalog = useCallback((refresh = false) => {
    setCatalogLoading(true);
    setModelsLoading(true);
    setCatalogError("");
    Promise.allSettled([
      api.ompProvidersCatalog(refresh),
      api.modelHealthGet(),
      api.ompAuthLoginProviders(workspace),
      api.runOmpModels({ mode: refreshTick > 0 || refresh ? "refresh" : "list", kind: "all", workspace }),
    ]).then(([catRes, healthRes, loginRes, modelsRes]) => {
      if (catRes.status === "fulfilled" && catRes.value.ok) setCatalogResult(catRes.value.data);
      else setCatalogError(catRes.status === "rejected" ? String(catRes.reason) : "catalog error");
      if (healthRes.status === "fulfilled" && healthRes.value.ok) setHealth(healthRes.value.data);
      if (loginRes.status === "fulfilled" && loginRes.value.ok) setLoginProviders(loginRes.value.data.providers ?? []);
      if (modelsRes.status === "fulfilled" && modelsRes.value.ok) {
        setModelRows(modelsRes.value.data.models ?? []);
        setDiagnostics(modelsRes.value.data.diagnostics ?? []);
      }
    }).finally(() => {
      setCatalogLoading(false);
      setModelsLoading(false);
    });
  }, [workspace, refreshTick]);

  useEffect(() => { loadCatalog(); }, [loadCatalog]);

  const errors = useMemo(() => validateProvidersLocal(providers), [providers]);
  useEffect(() => { onErrorsChange(errors); }, [errors, onErrorsChange]);

  const statusOf = useCallback((id: string) => deriveProviderStatus({
    id, catalog, providers, env, systemEnvVars, loginProviders, disabledProviders, modelRows, health,
    catalogReady: !!catalog && !catalogLoading,
  }), [catalog, providers, env, systemEnvVars, loginProviders, disabledProviders, modelRows, health, catalogLoading]);

  const catalogIds = useMemo(() => catalog?.providers.map((p) => p.id) ?? [], [catalog]);
  const customIds = useMemo(() => providers.map((p) => p.id), [providers]);
  const extensionLogins = useMemo(() => loginProviders.filter((p) => !catalog?.providers.some((c) => c.id === p.id)), [loginProviders, catalog]);
  const allIds = useMemo(() => [...new Set([...catalogIds, ...customIds, ...extensionLogins.map((p) => p.id)])], [catalogIds, customIds, extensionLogins]);
  const debouncedQuery = useDebouncedValue(query, 120);
  const filteredIds = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    if (!q) return allIds;
    return allIds.filter((id) => {
      const meta = catalog?.providers.find((p) => p.id === id);
      const text = `${id} ${meta?.name ?? ""} ${(meta?.envVars ?? []).join(" ")} ${providers.find((p) => p.id === id)?.name ?? ""}`.toLowerCase();
      return text.includes(q);
    });
  }, [allIds, catalog, providers, debouncedQuery]);

  const configuredIds = filteredIds.filter((id) => statusOf(id).primary !== "未配置" && !catalog?.providers.find((p) => p.id === id)?.local);
  const localIds = filteredIds.filter((id) => catalog?.providers.find((p) => p.id === id)?.local);
  const otherIds = filteredIds.filter((id) => !configuredIds.includes(id) && !localIds.includes(id));
  const orderedIds = useMemo(() => [...configuredIds, ...localIds, ...otherIds], [configuredIds, localIds, otherIds]);
  const paging = usePagedCount(orderedIds.length, 80);
  const visibleConfigured = configuredIds.slice(0, paging.visible);
  const visibleLocal = localIds.slice(0, Math.max(0, paging.visible - visibleConfigured.length));
  const visibleOther = otherIds.slice(0, Math.max(0, paging.visible - visibleConfigured.length - visibleLocal.length));
  const selectedMeta = catalog?.providers.find((p) => p.id === selected);
  const selectedProvider = providers.find((p) => p.id === selected);
  const selectedStatus = statusOf(selected);

  const effectiveRefs = useMemo(() => effectiveReferences(ompSnapshot, ompChanges), [ompSnapshot, ompChanges]);
  const referencesOf = useCallback(
    (target: { provider: string; model?: string }) =>
      collectModelReferences(target, effectiveRefs.modelRoles, effectiveRefs.fallbackChains),
    [effectiveRefs],
  );
  const onClearModelReferences = useCallback((target: { provider: string; model?: string }) => {
    const next = clearModelReferences(target, effectiveRefs.modelRoles, effectiveRefs.fallbackChains);
    onOmpDraftChange("modelRoles", sameRoleRecord(next.modelRoles, effectiveRefs.modelRoles)
      ? null : { key: "modelRoles", value: next.modelRoles });
    onOmpDraftChange("retry.fallbackChains", sameFallbackChains(next.fallbackChains, effectiveRefs.fallbackChains)
      ? null : { key: "retry.fallbackChains", value: next.fallbackChains });
  }, [effectiveRefs, onOmpDraftChange]);

  const common: V2CommonProps = {
    providers, onChangeProviders, env, onChangeEnv, catalog, systemEnvVars, loginProviders,
    disabledProviders, onDisabledProvidersChange, modelRows, health, workspace, defaultModel,
    referencesOf, onClearModelReferences,
    onDefaultModelChange, onToast: (kind: Toast["kind"], message: string, title?: string, action?: Toast["action"]) => onToast(kind, message, title, action),
    onRunModels, onRefreshCatalog: loadCatalog, catalogLoading, catalogError,
    onDiagnostics: setDiagnostics,
    onRequestEnvVar: (key: string) => {
      setEnvPrefill(key);
      setTab("env");
    },
    topLevel,
    onChangeTopLevel,
    onApplySettings,
    appVersion: appInfo.version,
  };

  const addTemplate = (kind: "blank" | "openai" | "anthropic" | "override") => {
    setTemplateOpen(false);
    if (kind === "override") {
      const id = selectedMeta?.id ?? "openai";
      if (!providers.some((p) => p.id === id)) {
        onChangeProviders([...providers, { id, models: [] }]);
      }
      setSelected(id);
      setTab("providers");
      onToast("info", t("已创建覆盖项；不会自动写入 api 或模型列表"));
      return;
    }
    const base: CustomProvider = {
      id: "my-provider",
      name: "",
      models: [],
      ...(kind === "openai" ? { api: "openai-completions", baseUrl: "http://127.0.0.1:8000/v1", auth: "none" as const } : {}),
      ...(kind === "anthropic" ? { api: "anthropic-messages", baseUrl: "https://api.anthropic.com" } : {}),
    };
    let id = base.id;
    let n = 2;
    while (providers.some((p) => p.id === id)) id = `my-provider-${n++}`;
    onChangeProviders([...providers, { ...base, id }]);
    setSelected(id);
    setTab("providers");
  };

  const [pendingDisable, setPendingDisable] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<CustomProvider | null>(null);

  const doDisable = (id: string) => {
    onDisabledProvidersChange([...disabledProviders.filter((p) => p !== id), id]);
  };

  const toggleDisabled = (id: string) => {
    if (disabledProviders.includes(id)) {
      onDisabledProvidersChange(disabledProviders.filter((p) => p !== id));
      return;
    }
    if (referencesOf({ provider: id }).length > 0) {
      setPendingDisable(id);
      return;
    }
    doDisable(id);
  };

  const doDeleteProvider = (provider: CustomProvider) => {
    onChangeProviders(providers.filter((x) => x.id !== provider.id));
    setSelected(provider.id === "deepseek" ? "openai" : "deepseek");
  };

  const onProviderListKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const index = orderedIds.indexOf(selected);
    const next = event.key === "ArrowDown" ? Math.min(orderedIds.length - 1, index + 1) : Math.max(0, index - 1);
    const id = orderedIds[next];
    if (!id) return;
    setSelected(id);
    document.getElementById(`mdl-provider-${id}`)?.scrollIntoView?.({ block: "nearest" });
  };

  const renderProviderRow = (id: string) => {
    const meta = catalog?.providers.find((p) => p.id === id);
    const status = statusOf(id);
    return (
      <button type="button" id={`mdl-provider-${id}`} role="option" aria-selected={selected === id}
        key={id} className={`mdl-provider-row ${selected === id ? "is-selected" : ""}`} onClick={() => setSelected(id)}>
        <span className="mdl-avatar mdl-avatar--sm">{meta?.name?.slice(0, 1).toUpperCase() ?? id.slice(0, 1).toUpperCase()}</span>
        <span className="mdl-provider-info">
          <strong>{meta?.name ?? providers.find((p) => p.id === id)?.name ?? id}</strong>
          <small>{id}</small>
        </span>
        <span className={`mdl-dot is-${status.tone}`} title={t(status.primary as MessageKey)} />
      </button>
    );
  };

  const chatSelectors = useMemo(() => {
    const map = new Map<string, OmpModelRow>();
    const localIds = new Set(["local", ...(catalog?.providers ?? []).filter((p) => p.local).map((p) => p.id)]);
    const configuredIds = new Set(providers.map((p) => p.id));
    for (const row of modelRows) {
      if (row.kind !== "chat" && row.kind !== "tiny" && row.kind) continue;
      if (localIds.has(row.provider) && !configuredIds.has(row.provider)) continue;
      map.set(`${row.provider}/${row.id}`, row);
    }
    for (const p of providers) for (const m of p.models) map.set(`${p.id}/${m.id}`, { provider: p.id, id: m.id, name: m.name });
    return [...map.values()].sort((a, b) => a.provider.localeCompare(b.provider) || a.id.localeCompare(b.id));
  }, [modelRows, providers, catalog]);

  return (
    <div className="mdl-v2">
      <div className="mdl-topbar">
        <div className="mdl-default-model">
          <span className="mdl-top-label">{t("默认模型")}</span>
          <select className="mdl-input" aria-label={t("默认模型")} value={defaultModel} onChange={(e) => onDefaultModelChange(e.target.value)}>
            <option value="">{t("未设置（继承 omp 自动选择）")}</option>
            {defaultModel && !chatSelectors.some((r) => `${r.provider}/${r.id}` === defaultModel) && <option value={defaultModel}>{defaultModel}</option>}
            {chatSelectors.map((r) => <option key={`${r.provider}/${r.id}`} value={`${r.provider}/${r.id}`}>{r.provider}/{r.name || r.id}</option>)}
          </select>
        </div>
        <div className="mdl-catalog-status">
          <span className={statusClass(diagnostics.some((d) => d.severity === "error") ? "err" : "ok")}>
            {catalogLoading ? <Loader2 size={11} className="mdl-spin" /> : null}
            {diagnostics.some((d) => d.severity === "error") ? t("存在诊断错误") : t("正常")}
          </span>
          <span className="mdl-muted">{t("{n} 个模型").replace("{n}", String(modelRows.length))}</span>
          <button type="button" className="mdl-btn" disabled={modelsLoading} onClick={() => loadCatalog(true)}>
            <RefreshCw size={13} className={modelsLoading ? "mdl-spin" : ""} /> {t("刷新模型目录")}
          </button>
        </div>
      </div>
      <div className="mdl-tabs">
        {TABS.map((tabDef) => (
          <button type="button" key={tabDef.id} className={`mdl-tab ${tab === tabDef.id ? "is-active" : ""}`} onClick={() => setTab(tabDef.id)}>{t(tabDef.label)}</button>
        ))}
        <div className="mdl-tabs-right">
          <div className="mdl-template-wrap">
            <button type="button" className="mdl-btn is-primary" onClick={() => setTemplateOpen((v) => !v)}><Plus size={13} /> {t("添加服务商")}</button>
            {templateOpen && (
              <div className="mdl-menu">
                <button type="button" onClick={() => addTemplate("openai")}><Server size={13} /> {t("OpenAI 兼容网关")}</button>
                <button type="button" onClick={() => addTemplate("anthropic")}><Server size={13} /> {t("Anthropic 兼容")}</button>
                <button type="button" onClick={() => addTemplate("blank")}><Wrench size={13} /> {t("空白自定义服务商")}</button>
                <button type="button" onClick={() => addTemplate("override")}><Layers size={13} /> {t("覆盖内置服务商")}</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {errors.length > 0 && (
        <div className="mdl-alert is-warn">
          <strong>{t("配置待修正")}</strong>
          {errors.slice(0, 5).map((e, i) => <div key={i}>{e}</div>)}
        </div>
      )}
      {catalogError && (
        <div className="mdl-alert is-warn">
          <strong>{t("服务商目录加载失败，已使用精简静态目录")}</strong>
          <div>{catalogError}</div>
        </div>
      )}

      {tab === "providers" && (
        <div className="mdl-provider-layout">
          <aside className="mdl-provider-list" role="listbox" aria-label={t("服务商")} onKeyDown={onProviderListKeyDown}>
            <div className="mdl-search"><Search size={14} /><input className="mdl-input" aria-label={t("搜索服务商、ID 或环境变量")} value={query} placeholder={t("搜索服务商、ID 或环境变量")} onChange={(e) => setQuery(e.target.value)} /></div>
            {visibleConfigured.length > 0 && (
              <div className="mdl-group">
                <div className="mdl-group-title">{t("已配置 / 自定义")}</div>
                {visibleConfigured.map(renderProviderRow)}
              </div>
            )}
            {visibleLocal.length > 0 && (
              <div className="mdl-group">
                <div className="mdl-group-title">{t("本地引擎")}</div>
                {visibleLocal.map(renderProviderRow)}
              </div>
            )}
            {visibleOther.length > 0 && (
              <div className="mdl-group">
                <div className="mdl-group-title">{t("全部服务商")}</div>
                {visibleOther.map(renderProviderRow)}
              </div>
            )}
            {filteredIds.length === 0 && <p className="mdl-hint">{t("没有匹配的服务商")}</p>}
            {paging.hasMore && (
              <button type="button" className="mdl-more-btn" onClick={paging.more}>
                {t("显示更多（{shown} / {total}）").replace("{shown}", String(paging.visible)).replace("{total}", String(orderedIds.length))}
              </button>
            )}
          </aside>
          <div className="mdl-provider-detail">
            {!selected && <p className="mdl-hint">{t("请选择服务商")}</p>}
            {selected && selectedProvider && !selectedMeta && (
              <ProviderDetail key={selected} provider={selectedProvider} common={common} isOverride={false}
                onDelete={(p) => setPendingDelete(p)} onSelect={setSelected} />
            )}
            {selected && selectedProvider && selectedMeta && (
              <>
                <div className="mdl-inline-bar">
                  <span className={statusClass(selectedStatus.tone)}>{t(selectedStatus.primary as MessageKey)}</span>
                  <span className="mdl-muted">{t(catalogGroupLabel(selectedMeta.group) as MessageKey)}</span>
                  <button type="button" className="mdl-btn" onClick={() => toggleDisabled(selected)}>
                    {disabledProviders.includes(selected) ? t("启用") : t("停用")}
                  </button>
                </div>
                <ProviderDetail key={selected} provider={selectedProvider} common={common} isOverride
                  onDelete={(p) => setPendingDelete(p)} onSelect={setSelected} />
              </>
            )}
            {selected && selectedMeta && !selectedProvider && (
              <>
                <div className="mdl-inline-bar">
                  <span className={statusClass(selectedStatus.tone)}>{t(selectedStatus.primary as MessageKey)}</span>
                  <span className="mdl-muted">{t(catalogGroupLabel(selectedMeta.group) as MessageKey)}</span>
                  <button type="button" className="mdl-btn" onClick={() => toggleDisabled(selected)}>
                    {disabledProviders.includes(selected) ? t("启用") : t("停用")}
                  </button>
                </div>
                {selectedStatus.primary === "未配置" || selectedStatus.primary === "环境变量未设置"
                  ? <ProviderQuickSetup key={selected} meta={selectedMeta} common={common} onCreated={() => setSelected(selected)} onLogin={(id) => setLoginTarget(id)} />
                  : <ProviderBuiltinDetail key={selected} meta={selectedMeta} common={common} onLogin={(id) => setLoginTarget(id)} />}
              </>
            )}
            {selected && !selectedMeta && !selectedProvider && catalogLoading && !catalog && (
              <p className="mdl-hint"><Loader2 size={12} className="mdl-spin" /> {t("正在读取服务商目录…")}</p>
            )}
            {selected && !selectedMeta && !selectedProvider && !catalogLoading && extensionLogins.some((p) => p.id === selected) && (() => {
              const ext = extensionLogins.find((p) => p.id === selected)!;
              const meta = {
                id: ext.id, name: ext.name, group: "other" as const, envVars: [], loginKinds: [],
                available: ext.available, showInLoginList: true, local: false,
              };
              return (
                <>
                  <div className="mdl-inline-bar"><span className="mdl-tag is-accent">{t("扩展登录服务商")}</span></div>
                  <ProviderBuiltinDetail key={selected} meta={meta} common={common} onLogin={(id) => setLoginTarget(id)} />
                </>
              );
            })()}
            {selected && !selectedMeta && !selectedProvider && !catalogLoading && !extensionLogins.some((p) => p.id === selected) && (
              <div className="mdl-alert is-warn">{t("未找到服务商 {id}").replace("{id}", selected)}</div>
            )}
          </div>
        </div>
      )}
      {tab === "catalog" && <ModelCatalogPanel common={common} diagnostics={diagnostics} onSelectProvider={(id) => { setSelected(id); setTab("providers"); }} />}
      {tab === "roles" && (
        <RolesPanelWrapper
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
          catalogModels={modelRows}
          catalogLoading={modelsLoading}
          catalogError={catalogError}
          onRefreshCatalog={loadCatalog}
          disabledProviders={disabledProviders}
          env={env}
          systemEnvVars={systemEnvVars}
          enabledModels={(() => {
            const change = ompChanges.enabledModels;
            if (change?.value !== undefined) return Array.isArray(change.value) ? change.value.map(String) : [];
            const entry = ompSnapshot?.entries.find((e) => e.id === "enabledModels");
            return Array.isArray(entry?.value) ? entry!.value.map(String) : [];
          })()}
        />
      )}
      {tab === "roles" && (
        <PolicySummaryPanel snapshot={ompSnapshot} changes={ompChanges}
          onEdit={() => onSelectSection?.("omp:model")} />
      )}
      {tab === "env" && <EnvVarsPanel common={common} prefillKey={envPrefill} />}
      {tab === "diagnostics" && (
        <>
          <DiagnosticsPanel common={common} appInfo={appInfo} diagnostics={diagnostics} snapshot={ompSnapshot} />
          <CredentialsMigrationPanel onToast={onToast} />
        </>
      )}
      {pendingDisable && (
        <ReferenceConfirmModal
          title={t("停用服务商")}
          description={t("确认停用 {id}？").replace("{id}", pendingDisable)}
          hits={referencesOf({ provider: pendingDisable })}
          confirmLabel={t("停用")}
          onCancel={() => setPendingDisable(null)}
          onConfirm={() => { doDisable(pendingDisable); setPendingDisable(null); }}
          onConfirmClear={() => { onClearModelReferences({ provider: pendingDisable }); doDisable(pendingDisable); setPendingDisable(null); }}
        />
      )}
      {pendingDelete && (
        <ReferenceConfirmModal
          title={t("删除服务商")}
          description={t("确认删除 {id}？该操作会移除 models.yml 中的对应条目。").replace("{id}", pendingDelete.id)}
          hits={referencesOf({ provider: pendingDelete.id })}
          confirmLabel={t("删除")}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => { doDeleteProvider(pendingDelete); setPendingDelete(null); }}
          onConfirmClear={() => { onClearModelReferences({ provider: pendingDelete.id }); doDeleteProvider(pendingDelete); setPendingDelete(null); }}
        />
      )}
      {loginTarget && (
        <LoginHelperOverlay workspace={workspace} providerId={loginTarget} onToast={onToast} onClose={() => setLoginTarget(null)}
          onSuccess={() => {
            setLoginTarget(null);
            onToast("success", t("登录成功，正在刷新目录"));
            loadCatalog();
          }} />
      )}
    </div>
  );
}
