import { useEffect, useMemo, useState, type ComponentProps, type ReactNode } from "react";
import { ModelRolesPanel } from "../ModelRolesPanel";
import { ArrowUpRight, Check, ClipboardPaste, Copy, Eye, EyeOff, Loader2, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { api, unwrap } from "../../bridge";
import { t } from "../../lib/i18n";
import { formatTokens, statusClass, type V2CommonProps } from "./shared";
import { BackupsPanel, BulkEnvPasteDialog, ImportExportPanel, TopLevelFieldsPanel } from "./TransferPanels";
import { useDebouncedValue, useDialogA11y, usePagedCount } from "./a11y";
import type { AppInfo, ModelDiagnostic, OmpSettingChange, OmpSettingsSnapshot } from "../../types";

const RESERVED = new Set(["PI_CONFIG_ROOT", "PI_CODING_AGENT_DIR", "PI_CONFIG_DIR", "PI_PROFILE", "OMP_PROFILE", "PI_NO_PTY", "NODE_OPTIONS", "ELECTRON_RUN_AS_NODE"]);

export function ModelCatalogPanel({ common, diagnostics, onSelectProvider }: {
  common: V2CommonProps;
  diagnostics: ModelDiagnostic[];
  onSelectProvider: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [provider, setProvider] = useState("");
  const debouncedQuery = useDebouncedValue(query, 120);
  const rows = useMemo(() => common.modelRows.filter((r) => {
    if (kind && r.kind !== kind) return false;
    if (provider && r.provider !== provider) return false;
    if (!debouncedQuery.trim()) return true;
    const text = `${r.provider}/${r.id} ${r.name ?? ""}`.toLowerCase();
    return text.includes(debouncedQuery.trim().toLowerCase());
  }), [common.modelRows, kind, provider, debouncedQuery]);
  const paging = usePagedCount(rows.length, 100);
  const providerIds = useMemo(() => [...new Set(common.modelRows.map((r) => r.provider))].sort(), [common.modelRows]);
  const warnings = diagnostics.filter((d) => d.severity !== "error");

  return (
    <div className="mdl-catalog">
      <div className="mdl-toolbar">
        <div className="mdl-search"><Search size={14} /><input aria-label={t("搜索服务商 / 模型 ID / 名称")} className="mdl-input" value={query} placeholder={t("搜索服务商 / 模型 ID / 名称")} onChange={(e) => setQuery(e.target.value)} /></div>
        <select className="mdl-input mdl-select-sm" aria-label={t("全部服务商")} value={provider} onChange={(e) => setProvider(e.target.value)}>
          <option value="">{t("全部服务商")}</option>
          {providerIds.map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
        <select className="mdl-input mdl-select-sm" aria-label={t("全部类型")} value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">{t("全部类型")}</option>
          {["chat", "tiny", "image", "tts", "stt", "judge", "embedding", "rerank"].map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        <button type="button" className="mdl-btn" disabled={common.catalogLoading} onClick={common.onRefreshCatalog}>
          {common.catalogLoading ? <Loader2 size={13} className="mdl-spin" /> : <RefreshCw size={13} />} {t("刷新")}
        </button>
      </div>
      <div className="mdl-result-summary">
        <span className={statusClass(warnings.length ? "warn" : "ok")}>{warnings.length ? t("{n} 条告警").replace("{n}", String(warnings.length)) : t("目录正常")}</span>
        <span className="mdl-muted">{t("{n} 个模型").replace("{n}", String(common.modelRows.length))}</span>
        {common.catalogError && <span className="mdl-field-error">{common.catalogError}</span>}
      </div>
      {warnings.length > 0 && (
        <div className="mdl-alert is-warn">
          <strong>{t("目录告警")}</strong>
          {warnings.slice(0, 6).map((w, i) => (
            <div key={i} className="mdl-warning-row">
              <span>{w.message}</span>
              {w.provider && <button type="button" className="mdl-link-btn" onClick={() => onSelectProvider(w.provider!)}>{t("查看服务商")}</button>}
            </div>
          ))}
        </div>
      )}
      <div className="mdl-table mdl-table--catalog">
        <div className="mdl-table-head">
          <span>{t("模型名称")}</span><span>{t("上下文 / 输出")}</span><span>{t("能力")}</span><span>{t("操作")}</span>
        </div>
        {rows.slice(0, paging.visible).map((row) => {
          const selector = `${row.provider}/${row.id}`;
          return (
            <div className="mdl-table-row" key={selector}>
              <div className="mdl-model-name"><strong>{row.name || row.id}</strong><code>{selector}</code></div>
              <div className="mdl-model-meta"><span>{formatTokens(row.contextWindow)} / {formatTokens(row.maxTokens)}</span>{row.pricingStatus && <span className="mdl-tag is-muted">{row.pricingStatus}</span>}</div>
              <div className="mdl-model-meta">
                {row.kind && <span className="mdl-tag is-muted">{row.kind}</span>}
                {row.thinking?.length ? <span className="mdl-tag is-accent">{row.thinking.join(",")}</span> : null}
                {row.input?.includes("image") && <span className="mdl-tag is-muted">image</span>}
              </div>
              <div className="mdl-row-actions">
                <button type="button" className="mdl-icon-btn" title={t("设为默认")} disabled={common.defaultModel === selector}
                  onClick={() => common.onDefaultModelChange(selector)}><Check size={14} /></button>
                <button type="button" className="mdl-icon-btn" title={t("复制 selector")}
                  onClick={() => { void api.writeClipboard(selector); common.onToast("success", t("已复制")); }}><Copy size={14} /></button>
                <button type="button" className="mdl-icon-btn" title={t("打开服务商")} onClick={() => onSelectProvider(row.provider)}><ArrowUpRight size={13} /></button>
              </div>
            </div>
          );
        })}
        {rows.length === 0 && <p className="mdl-hint">{t("没有匹配的模型")}</p>}
        {paging.hasMore && (
          <button type="button" className="mdl-more-btn" onClick={paging.more}>
            {t("显示更多（{shown} / {total}）").replace("{shown}", String(paging.visible)).replace("{total}", String(rows.length))}
          </button>
        )}
      </div>
    </div>
  );
}

function DeleteEnvDialog({ envKey, usedBy, onCancel, onConfirm }: {
  envKey: string;
  usedBy: string[];
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useDialogA11y(true, onCancel);
  return (
    <div className="mdl-overlay" role="presentation">
      <div className="mdl-modal" ref={ref} role="dialog" aria-modal="true" aria-label={t("删除环境变量")}>
        <h3>{t("删除环境变量")}</h3>
        <p>{t("确认删除 {key}？").replace("{key}", envKey)}</p>
        {usedBy.length > 0 && (
          <div className="mdl-alert is-warn" role="alert">
            <strong>{t("该变量被以下服务商引用")}</strong>
            <div className="mdl-chips">{usedBy.map((id) => <span key={id} className="mdl-tag is-muted">{id}</span>)}</div>
            <p className="mdl-hint">{t("删除后该服务商将无法解析 Key，omp 会把变量名当作 Key 发送，导致 401。")}</p>
          </div>
        )}
        <div className="mdl-actions">
          <button type="button" className="mdl-btn" onClick={onCancel}>{t("取消")}</button>
          <button type="button" className="mdl-btn is-danger" onClick={onConfirm}>{t("删除")}</button>
        </div>
      </div>
    </div>
  );
}

export function EnvVarsPanel({ common, prefillKey = "" }: { common: V2CommonProps; prefillKey?: string }) {
  const [newKey, setNewKey] = useState(prefillKey);
  const [newValue, setNewValue] = useState("");
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [deleteKey, setDeleteKey] = useState<string | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);
  const entries = Object.entries(common.env);
  const catalogEnv = useMemo(() => [...new Set(common.catalog?.providers.flatMap((p) => p.envVars) ?? [])], [common.catalog]);
  const usedBy = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const p of common.providers) {
      if (p.apiKey && /^[A-Za-z_][A-Za-z0-9_]*$/.test(p.apiKey)) {
        map.set(p.apiKey, [...(map.get(p.apiKey) ?? []), p.id]);
      }
    }
    for (const meta of common.catalog?.providers ?? []) {
      for (const key of meta.envVars) map.set(key, [...(map.get(key) ?? []), meta.id]);
    }
    return map;
  }, [common.catalog, common.providers]);

  const reveal = (key: string) => {
    setRevealed((prev) => new Set(prev).add(key));
    window.setTimeout(() => setRevealed((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    }), 10_000);
  };

  const add = () => {
    const key = newKey.trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      common.onToast("error", t("变量名仅支持字母、数字、下划线，且不能以数字开头"));
      return;
    }
    if (RESERVED.has(key.toUpperCase()) || key.toUpperCase().startsWith("OB_")) {
      common.onToast("error", t("该变量名被 OmpBuddy / omp 保留"));
      return;
    }
    if (!newValue.trim()) {
      common.onToast("error", t("请输入变量值"));
      return;
    }
    common.onChangeEnv({ ...common.env, [key]: newValue.trim() });
    setNewKey("");
    setNewValue("");
    common.onToast("success", t("已添加变量，点击保存后注入内核"));
  };

  return (
    <div className="mdl-env">
      <div className="mdl-alert is-info">
        {t("这些变量会注入内嵌内核与 omp CLI 子进程；models.yml 中以同名 apiKey 引用时优先读取这里的值。")}
      </div>
      <div className="mdl-toolbar">
        <input aria-label={t("变量名，如 DEEPSEEK_API_KEY")} className="mdl-input" list="mdl-catalog-env" value={newKey} placeholder={t("变量名，如 DEEPSEEK_API_KEY")} onChange={(e) => setNewKey(e.target.value)} />
        <datalist id="mdl-catalog-env">{catalogEnv.map((k) => <option key={k} value={k} />)}</datalist>
        <input aria-label={t("值")} className="mdl-input" type="password" value={newValue} placeholder={t("值")} onChange={(e) => setNewValue(e.target.value)} />
        <button type="button" className="mdl-btn is-primary" onClick={add}><Plus size={13} /> {t("添加变量")}</button>
        <button type="button" className="mdl-btn" onClick={() => setBulkOpen(true)}><ClipboardPaste size={13} /> {t("批量粘贴 .env")}</button>
      </div>
      {bulkOpen && <BulkEnvPasteDialog common={common} onClose={() => setBulkOpen(false)} />}
      <div className="mdl-table">
        <div className="mdl-table-head"><span>{t("变量名")}</span><span>{t("值")}</span><span>{t("引用")}</span><span>{t("操作")}</span></div>
        {entries.map(([key, value]) => {
          const shown = revealed.has(key);
          const mask = value.length > 8 ? `${value.slice(0, 3)}••••${value.slice(-4)}` : "••••••";
          return (
            <div className="mdl-table-row" key={key}>
              <code>{key}</code>
              <span className="mdl-mono">{shown ? value : mask}</span>
              <div className="mdl-model-meta">{(usedBy.get(key) ?? []).slice(0, 2).map((id) => <span key={id} className="mdl-tag is-muted">{id}</span>)}</div>
              <div className="mdl-row-actions">
                <button type="button" className="mdl-icon-btn" title={t("显示 10 秒")} onClick={() => reveal(key)}>{shown ? <EyeOff size={14} /> : <Eye size={14} />}</button>
                <button type="button" className="mdl-icon-btn" title={t("复制值")} onClick={() => { void api.writeClipboard(value); common.onToast("success", t("已复制")); }}><Copy size={14} /></button>
                <button type="button" className="mdl-icon-btn" title={t("删除")} onClick={() => setDeleteKey(key)}><Trash2 size={14} /></button>
              </div>
            </div>
          );
        })}
        {entries.length === 0 && <p className="mdl-hint">{t("暂无应用内环境变量")}</p>}
      </div>
      <div className="mdl-subsection">
        <div className="mdl-section-title">{t("系统环境变量（只读检测）")}</div>
        <div className="mdl-chips">
          {common.systemEnvVars.length === 0 ? <span className="mdl-hint">{t("未检测到相关系统变量")}</span> :
            common.systemEnvVars.map((key) => <span key={key} className="mdl-tag is-muted">{key}</span>)}
        </div>
      </div>
      {deleteKey && (
        <DeleteEnvDialog envKey={deleteKey} usedBy={usedBy.get(deleteKey) ?? []}
          onCancel={() => setDeleteKey(null)}
          onConfirm={() => {
            const next = { ...common.env };
            delete next[deleteKey];
            common.onChangeEnv(next);
            setDeleteKey(null);
          }} />
      )}
    </div>
  );
}

export function DiagnosticsPanel({ common, appInfo, diagnostics, snapshot }: {
  common: V2CommonProps;
  appInfo: AppInfo;
  diagnostics: ModelDiagnostic[];
  snapshot?: OmpSettingsSnapshot | null;
}) {
  const [yaml, setYaml] = useState("");
  const [plain, setPlain] = useState(false);
  const [loading, setLoading] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<string>("");
  const modelsYmlPath = `${appInfo.agentDir}/models.yml`;
  const settingsJsonPath = `${appInfo.userDataDir}/settings.json`;
  const backupsDir = `${appInfo.userDataDir}/backups/models`;

  const loadYaml = async (showPlain: boolean) => {
    setLoading(true);
    try {
      const data = await unwrap(api.modelsRender({
        providers: common.providers,
        providerIcons: common.topLevel.providerIcons,
        fallbackImageCountBudget: common.topLevel.fallbackImageCountBudget,
      }));
      setYaml(showPlain ? data.yaml : data.yaml.replace(/(apiKey:\s*")([^"]+)(")/g, (_, a: string, b: string, c: string) => `${a}••••${c}`));
    } catch (err) {
      setYaml(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => void loadYaml(plain), 150);
    return () => window.clearTimeout(timer);
  }, [common.providers, common.topLevel, plain]);

  const validate = async () => {
    setValidating(true);
    try {
      const res = await common.onRunModels({ mode: "validate", providers: common.providers });
      common.onDiagnostics?.(res.diagnostics);
      setValidationResult(res.ok && res.diagnostics.every((d) => d.severity !== "error")
        ? t("校验通过")
        : res.diagnostics.filter((d) => d.severity === "error").map((d) => d.message).join("\n"));
    } finally {
      setValidating(false);
    }
  };

  return (
    <div className="mdl-diag">
      <div className="mdl-kv-grid">
        <div><span>models.yml</span><code>{modelsYmlPath}</code></div>
        <div><span>settings.json</span><code>{settingsJsonPath}</code></div>
        <div><span>omp</span><code>{appInfo.ompVersion}</code></div>
        <div><span>{t("目录时间")}</span><code>{common.catalog?.generatedAt ?? "—"}</code></div>
      </div>
      <div className="mdl-actions">
        <button type="button" className="mdl-btn" onClick={() => void api.openPath(modelsYmlPath)}>{t("打开 models.yml")}</button>
        <button type="button" className="mdl-btn" disabled={validating} onClick={() => void validate()}>
          {validating ? <Loader2 size={13} className="mdl-spin" /> : <Check size={13} />} {t("重新校验配置")}
        </button>
        <button type="button" className="mdl-btn" onClick={() => setPlain((v) => !v)}>
          {plain ? <EyeOff size={13} /> : <Eye size={13} />} {plain ? t("遮罩密钥") : t("显示明文")}
        </button>
        <button type="button" className="mdl-btn" onClick={() => { void api.writeClipboard(yaml); common.onToast("success", t("已复制 YAML")); }}><Copy size={13} /> {t("复制")}</button>
      </div>
      {validationResult && (
        <div className={`mdl-alert ${validationResult === t("校验通过") ? "is-ok" : "is-warn"}`}>
          <pre>{validationResult}</pre>
        </div>
      )}
      {diagnostics.filter((d) => d.severity === "error").length > 0 && (
        <div className="mdl-alert is-warn">
          <strong>{t("诊断错误")}</strong>
          {diagnostics.filter((d) => d.severity === "error").map((d, i) => <div key={i} className="mdl-warning-row">{d.message}{d.suggestion && <span className="mdl-hint"> — {d.suggestion}</span>}</div>)}
        </div>
      )}
      <div className="mdl-section-title">{t("生成的 models.yml 预览")}</div>
      <pre className="mdl-yaml">{loading ? t("加载中…") : yaml || t("（空，自定义配置尚未启用）")}</pre>
      <TopLevelFieldsPanel common={common} />
      <ImportExportPanel common={common} />
      <BackupsPanel common={common} />
      <DisabledProvidersNote snapshot={snapshot} />
      <div className="mdl-subsection">
        <div className="mdl-section-title">{t("备份目录")}</div>
        <p className="mdl-hint">{backupsDir}</p>
      </div>
    </div>
  );
}

/** FR-43: read-only list of project-level disabledProviders entries. */
function DisabledProvidersNote({ snapshot }: { snapshot?: OmpSettingsSnapshot | null }) {
  const entry = snapshot?.entries.find((e) => e.id === "disabledProviders");
  const effective = Array.isArray(entry?.value) ? (entry!.value as unknown[]).map(String) : [];
  const global = Array.isArray(entry?.globalValue) ? (entry!.globalValue as unknown[]).map(String) : [];
  const projectOnly = effective.filter((id) => !global.includes(id));
  if (projectOnly.length === 0) return null;
  return (
    <div className="mdl-subsection">
      <div className="mdl-section-title">{t("项目层停用服务商（只读）")}</div>
      <div className="mdl-chips">
        {projectOnly.map((id) => <span key={id} className="mdl-tag is-muted">{id} · {t("来自项目配置")}</span>)}
      </div>
    </div>
  );
}

export function RolesPanelWrapper(props: ComponentProps<typeof ModelRolesPanel>): ReactNode {
  return <ModelRolesPanel {...props} />;
}

const POLICY_KEYS = ["enabledModels", "modelProviderOrder", "modelPresets", "modelPreset", "modelRoleStorage"] as const;

/** P2 FR-55: read-only summary of omp model policies; editing stays in omp settings. */
export function PolicySummaryPanel({ snapshot, changes, onEdit }: {
  snapshot: OmpSettingsSnapshot | null;
  changes: Record<string, OmpSettingChange>;
  onEdit: () => void;
}) {
  const rows = POLICY_KEYS.map((key) => {
    const pending = changes[key];
    const value = pending?.value !== undefined ? pending.value : snapshot?.entries.find((e) => e.id === key)?.value;
    let count = "—";
    if (Array.isArray(value)) count = String(value.length);
    else if (value && typeof value === "object") count = String(Object.keys(value as object).length);
    else if (typeof value === "string" && value.trim()) count = value;
    return { key, value, count };
  });
  return (
    <div className="mdl-subsection">
      <div className="mdl-section-title">
        {t("模型策略摘要（只读）")}
        <button type="button" className="mdl-link-btn" onClick={onEdit}>{t("在 omp 设置中编辑 →")}</button>
      </div>
      <div className="mdl-table">
        <div className="mdl-table-head"><span>{t("键")}</span><span>{t("当前值 / 条目数")}</span></div>
        {rows.map((r) => (
          <div className="mdl-table-row" key={r.key}>
            <code>{r.key}</code>
            <span className="mdl-muted" title={r.value === undefined ? "" : JSON.stringify(r.value)}>{r.count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** P2 FR-60 + safeStorage evaluation: read-only guidance, no agent.db access. */
export function CredentialsMigrationPanel({ onToast }: { onToast: V2CommonProps["onToast"] }) {
  const [security, setSecurity] = useState<{ safeStorageAvailable: boolean; settingsFile: string } | null>(null);
  useEffect(() => {
    unwrap(api.modelsSecurityInfo()).then(setSecurity).catch(() => undefined);
  }, []);
  return (
    <div className="mdl-subsection">
      <div className="mdl-section-title">{t("凭据迁移与安全评估")}</div>
      <div className="mdl-alert is-info">
        <strong>{t("omp auth 凭据迁移（只读说明）")}</strong>
        <p>{t("omp 提供 `omp auth export / import / key` 在隔离 profile 内迁移 OAuth 凭据；导出可能包含明文 refresh token，请仅在本机受控环境使用。OmpBuddy 不读写 agent.db。")}</p>
      </div>
      {security && (
        <div className="mdl-kv-grid">
          <div><span>safeStorage</span><strong>{security.safeStorageAvailable ? t("系统密钥环可用") : t("不可用")}</strong></div>
          <div><span>{t("凭据存储评估")}</span>
            <span className="mdl-muted">{security.safeStorageAvailable
              ? t("当前 settings.json 凭据明文存储；后续可评估用 safeStorage 加密 env 值。")
              : t("系统密钥环不可用，建议优先使用环境变量或 OAuth 登录，避免明文 API Key。")}</span>
          </div>
        </div>
      )}
      <div className="mdl-actions">
        <button type="button" className="mdl-btn" onClick={() => {
          void api.writeClipboard("omp auth export").then(() => onToast("success", t("已复制只读命令说明")));
        }}>{t("复制命令说明")}</button>
      </div>
    </div>
  );
}
