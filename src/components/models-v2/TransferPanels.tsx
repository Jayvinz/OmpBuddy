import { DialogOverlay } from "./DialogOverlay";
import { useEffect, useState } from "react";
import { Check, Download, History, Loader2, RotateCcw, Upload, X } from "lucide-react";
import { api, unwrap } from "../../bridge";
import { t } from "../../lib/i18n";
import {
  buildConfigExport, mergeImportedProviders, normalizeYmlProviders, parseEnvText,
  planConfigImport, type MergeStrategy,
} from "../../lib/modelTransfer";
import type { ImportedModelsYml, ModelBackupItem, Settings } from "../../types";
import type { V2CommonProps } from "./shared";

export function TopLevelFieldsPanel({ common }: { common: V2CommonProps }) {
  const [iconsText, setIconsText] = useState(
    common.topLevel.providerIcons ? JSON.stringify(common.topLevel.providerIcons, null, 2) : "",
  );
  const [iconsError, setIconsError] = useState("");
  const budget = common.topLevel.fallbackImageCountBudget;
  return (
    <div className="mdl-subsection">
      <div className="mdl-section-title">{t("models.yml 顶层字段")}</div>
      <div className="mdl-form-grid">
        <div className="mdl-field">
          <label>fallbackImageCountBudget</label>
          <select aria-label="fallbackImageCountBudget" className="mdl-input" value={budget === undefined ? "" : budget === "off" ? "off" : String(budget)}
            onChange={(e) => {
              const v = e.target.value;
              common.onChangeTopLevel({ fallbackImageCountBudget: v === "" ? undefined : v === "off" ? "off" : Number(v) });
            }}>
            <option value="">{t("不写入（继承 omp 默认 5）")}</option>
            <option value="off">off ({t("发送全部图片")})</option>
            {[1, 2, 3, 5, 8, 10].map((n) => <option key={n} value={String(n)}>{n}</option>)}
          </select>
        </div>
        <div className="mdl-field">
          <label>providerIcons (JSON)</label>
          <textarea aria-label="providerIcons (JSON)" className="mdl-textarea" rows={3} value={iconsText} placeholder='{"my-gw": "provider:deepseek"}'
            onChange={(e) => {
              setIconsText(e.target.value);
              setIconsError("");
              if (!e.target.value.trim()) {
                common.onChangeTopLevel({ providerIcons: undefined });
                return;
              }
              try {
                const parsed = JSON.parse(e.target.value) as unknown;
                if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("object");
                common.onChangeTopLevel({ providerIcons: parsed as Record<string, string> });
              } catch {
                setIconsError(t("必须是合法 JSON 对象"));
              }
            }} />
          {iconsError && <div className="mdl-field-error">{iconsError}</div>}
        </div>
      </div>
    </div>
  );
}

export function ImportExportPanel({ common }: { common: V2CommonProps }) {
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [secretConfirm, setSecretConfirm] = useState(false);
  const [importText, setImportText] = useState("");
  const [importName, setImportName] = useState("");
  const [importKind, setImportKind] = useState<"json" | "yml" | null>(null);
  const [ymlResult, setYmlResult] = useState<ImportedModelsYml | null>(null);
  const [strategy, setStrategy] = useState<MergeStrategy>("skip");
  const [busy, setBusy] = useState(false);

  const currentSettings: Settings = {
    version: 1,
    theme: "system",
    workspaces: [],
    approvalMode: "write",
    providers: common.providers,
    env: common.env,
    providerIcons: common.topLevel.providerIcons,
    fallbackImageCountBudget: common.topLevel.fallbackImageCountBudget,
  };

  const exportFile = async (filename: string, content: string) => {
    try {
      const res = await unwrap(api.modelsExportFile({ filename, content }));
      if (res.saved) common.onToast("success", t("已导出 {name}").replace("{name}", filename));
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const exportJson = async (secrets: boolean) => {
    const payload = buildConfigExport(currentSettings, common.appVersion, secrets);
    await exportFile("ompbuddy-models.json", `${JSON.stringify(payload, null, 2)}\n`);
    setSecretConfirm(false);
  };

  const exportYml = async () => {
    const data = await unwrap(api.modelsRender({
      providers: common.providers,
      providerIcons: common.topLevel.providerIcons,
      fallbackImageCountBudget: common.topLevel.fallbackImageCountBudget,
    }));
    await exportFile("models.yml", data.yaml);
  };

  const pickImport = async () => {
    try {
      const res = await unwrap(api.pickFiles());
      const item = res.items.find((f) => f.kind === "text" && f.content) ?? res.items[0];
      if (!item?.content) return;
      setImportName(item.name);
      setImportText(item.content);
      setYmlResult(null);
      setImportKind(/\.ya?ml$/i.test(item.name) ? "yml" : "json");
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const analyzeYml = async () => {
    setBusy(true);
    try {
      const res = await unwrap(api.modelsImportYml(importText));
      setYmlResult(res);
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const plan = importKind === "json" && !importText.trim() ? null
    : importKind === "json" ? (() => {
      try {
        return planConfigImport(JSON.parse(importText), currentSettings, common.catalog?.providers.map((p) => p.id) ?? []);
      } catch {
        return null;
      }
    })() : null;

  const applyImport = async () => {
    if (importKind === "yml") {
      if (!ymlResult?.ok) return;
      const ymlProviders = normalizeYmlProviders(ymlResult.providers);
      const merged = mergeImportedProviders({
        providers: ymlProviders.map((p) => ({ id: p.id, action: "add" as const })),
        env: [],
        validProviders: ymlProviders,
      }, common.providers, strategy);
      const saved = await common.onApplySettings({
        providers: merged,
        ...(ymlResult.providerIcons ? { providerIcons: ymlResult.providerIcons } : {}),
        ...(ymlResult.fallbackImageCountBudget !== undefined ? { fallbackImageCountBudget: ymlResult.fallbackImageCountBudget } : {}),
      });
      if (!saved) return;
      setImportText("");
      setImportKind(null);
      setYmlResult(null);
      common.onToast("success", t("已导入 models.yml 并保存，原生校验已通过"));
      return;
    }
    if (!plan) return;
    const merged = mergeImportedProviders(plan, common.providers, strategy);
    const env = { ...common.env };
    for (const item of plan.env) {
      if (item.action === "invalid") continue;
      if (strategy === "skip" && item.action === "overwrite") continue;
      env[item.key] = item.value;
    }
    const saved = await common.onApplySettings({ providers: merged, env });
    if (!saved) return;
    setImportText("");
    setImportKind(null);
    common.onToast("success", t("已导入配置并保存"));
  };

  return (
    <div className="mdl-subsection">
      <div className="mdl-section-title">{t("导入与导出")}</div>
      <div className="mdl-alert is-info">
        {t("默认导出会脱敏：字面量 Key、敏感请求头、compat.extraBody、模型 extra 与环境变量值均替换为 [REDACTED]；环境变量名保留。")}
      </div>
      <div className="mdl-actions">
        <button type="button" className="mdl-btn" onClick={() => void exportJson(false)}><Download size={13} /> {t("导出脱敏 JSON")}</button>
        <button type="button" className="mdl-btn" onClick={() => setSecretConfirm(true)}><Download size={13} /> {t("导出含密钥 JSON")}</button>
        <button type="button" className="mdl-btn" onClick={() => void exportYml()}><Download size={13} /> {t("导出 models.yml")}</button>
        <button type="button" className="mdl-btn" onClick={() => void pickImport()}><Upload size={13} /> {t("选择导入文件")}</button>
      </div>
      {secretConfirm && (
        <DialogOverlay label={t("确认导出明文密钥")} onClose={() => setSecretConfirm(false)}>
            <h3>{t("确认导出明文密钥")}</h3>
            <p>{t("导出文件将包含 API Key 与环境变量明文，请勿分享或提交到版本库。")}</p>
            <div className="mdl-actions">
              <button type="button" className="mdl-btn" onClick={() => setSecretConfirm(false)}>{t("取消")}</button>
              <button type="button" className="mdl-btn is-danger" onClick={() => void exportJson(true)}>{t("仍然导出")}</button>
            </div>
        </DialogOverlay>
      )}
      {importKind && (
        <div className="mdl-advanced">
          <div className="mdl-inline-bar">
            <strong>{importName}</strong>
            <span className="mdl-tag is-muted">{importKind.toUpperCase()}</span>
            <button type="button" className="mdl-icon-btn" aria-label={t("关闭")} onClick={() => { setImportKind(null); setImportText(""); setYmlResult(null); }}><X size={14} /></button>
          </div>
          {importKind === "yml" && (
            <>
              <div className="mdl-actions">
                <button type="button" className="mdl-btn" disabled={busy} onClick={() => void analyzeYml()}>
                  {busy ? <Loader2 size={13} className="mdl-spin" /> : <Check size={13} />} {t("用 omp schema 解析并预览")}
                </button>
              </div>
              {ymlResult && (
                <>
                  {!ymlResult.ok && <div className="mdl-field-error">{ymlResult.error || t("解析失败")}</div>}
                  {ymlResult.ok && (
                    <>
                      <p className="mdl-hint">{t("解析出 {n} 个服务商").replace("{n}", String(ymlResult.providers?.length ?? 0))}</p>
                      {ymlResult.unknownKeys.length > 0 && (
                        <div className="mdl-alert is-warn">
                          <strong>{t("以下键将被 omp 拒绝或忽略")}</strong>
                          {ymlResult.unknownKeys.map((key) => <div key={key}><code>{key}</code></div>)}
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
          {plan && (
            <>
              <div className="mdl-table">
                <div className="mdl-table-head"><span>{t("服务商")}</span><span>{t("变化")}</span></div>
                {plan.providers.map((p, i) => (
                  <div className="mdl-table-row" key={`${p.id}-${i}`}>
                    <code>{p.id || "—"}</code>
                    <span className={`mdl-tag is-${p.action === "add" ? "ok" : p.action === "invalid" ? "err" : "warn"}`}>
                      {p.action === "add" ? t("新增") : p.action === "conflict" ? t("冲突")
                        : p.action === "builtin" ? t("内置覆盖") : p.action === "invalid" ? t("无效") : t("覆盖现有")}
                      {p.reason ? ` · ${p.reason}` : ""}
                    </span>
                  </div>
                ))}
              </div>
              {plan.env.some((e) => e.action !== "invalid") && (
                <p className="mdl-hint">{t("环境变量：新增 {a} / 覆盖 {b}")
                  .replace("{a}", String(plan.env.filter((e) => e.action === "add").length))
                  .replace("{b}", String(plan.env.filter((e) => e.action === "overwrite").length))}</p>
              )}
            </>
          )}
          {importKind === "json" && !plan && <div className="mdl-field-error">{t("JSON 无法解析")}</div>}
          <div className="mdl-inline-bar">
            <label className="mdl-check">{t("合并策略")}</label>
            <select aria-label={t("合并策略")} className="mdl-input mdl-select-sm" value={strategy} onChange={(e) => setStrategy(e.target.value as MergeStrategy)}>
              <option value="skip">{t("跳过冲突")}</option>
              <option value="overwrite">{t("覆盖冲突")}</option>
              <option value="rename">{t("重命名冲突")}</option>
            </select>
            <button type="button" className="mdl-btn is-primary" disabled={busy || (importKind === "yml" && (!ymlResult?.ok || ymlResult.providers?.length === 0)) || (importKind === "json" && !plan)}
              onClick={() => void applyImport()}>{t("导入并保存")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

export function BackupsPanel({ common }: { common: V2CommonProps }) {
  const [items, setItems] = useState<ModelBackupItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<ModelBackupItem | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      setItems(await unwrap(api.modelsBackupsList()));
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const restore = async () => {
    if (!restoreTarget) return;
    setBusy(true);
    try {
      await unwrap(api.modelsBackupsRestore(restoreTarget.name));
      setRestoreTarget(null);
      common.onToast("success", t("已恢复 {name}，原生校验已通过").replace("{name}", restoreTarget.name));
      common.onRefreshCatalog();
      await load();
    } catch (err) {
      common.onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mdl-subsection">
      <div className="mdl-section-title">
        <History size={13} /> {t("备份与恢复")}
        <button type="button" className="mdl-link-btn" disabled={loading} onClick={() => void load()}>
          {loading ? <Loader2 size={12} className="mdl-spin" /> : <RotateCcw size={12} />} {t("刷新")}
        </button>
      </div>
      <p className="mdl-hint">{t("每次保存模型配置自动保留最近 10 份；恢复前会先备份当前配置并执行原生校验。")}</p>
      <div className="mdl-table">
        <div className="mdl-table-head"><span>{t("快照")}</span><span>{t("时间")}</span><span>{t("服务商数量")}</span><span>{t("操作")}</span></div>
        {items.map((item) => (
          <div className="mdl-table-row" key={item.name}>
            <code>{item.name}</code>
            <span className="mdl-muted">{item.savedAt ? new Date(item.savedAt).toLocaleString() : "—"}</span>
            <span>{item.providerCount}</span>
            <div className="mdl-row-actions">
              <button type="button" className="mdl-btn" onClick={() => setRestoreTarget(item)}>{t("恢复")}</button>
            </div>
          </div>
        ))}
        {items.length === 0 && <p className="mdl-hint">{t("暂无备份快照")}</p>}
      </div>
      {restoreTarget && (
        <DialogOverlay label={t("确认恢复备份")} onClose={() => setRestoreTarget(null)}>
            <h3>{t("确认恢复备份")}</h3>
            <p>{t("将恢复到 {name}（服务商 {n} 个）。当前配置会先自动备份；若原生校验失败则不会更改。")
              .replace("{name}", restoreTarget.name).replace("{n}", String(restoreTarget.providerCount))}</p>
            <div className="mdl-actions">
              <button type="button" className="mdl-btn" onClick={() => setRestoreTarget(null)}>{t("取消")}</button>
              <button type="button" className="mdl-btn is-danger" disabled={busy} onClick={() => void restore()}>{t("恢复")}</button>
            </div>
        </DialogOverlay>
      )}
    </div>
  );
}

export function BulkEnvPasteDialog({ common, onClose }: { common: V2CommonProps; onClose: () => void }) {
  const [text, setText] = useState("");
  const preview = parseEnvText(text, common.env);
  const valid = preview.filter((p) => p.kind !== "invalid");
  const apply = () => {
    const next = { ...common.env };
    for (const item of valid) next[item.key] = item.value;
    common.onChangeEnv(next);
    common.onToast("success", t("已合并 {n} 个变量，点击保存后生效").replace("{n}", String(valid.length)));
    onClose();
  };
  return (
    <DialogOverlay label={t("批量粘贴 .env")} wide onClose={onClose}>
        <div className="mdl-modal-head"><h3>{t("批量粘贴 .env")}</h3><button type="button" className="mdl-icon-btn" aria-label={t("关闭")} onClick={onClose}><X size={15} /></button></div>
        <p className="mdl-hint">{t("支持 KEY=VALUE、export KEY=VALUE、# 注释与成对引号；非法行将被忽略。")}</p>
        <textarea aria-label="DEEPSEEK_API_KEY=sk-..." className="mdl-textarea" rows={8} value={text} placeholder="DEEPSEEK_API_KEY=sk-..." onChange={(e) => setText(e.target.value)} />
        {text.trim() && (
          <>
            <p className="mdl-hint">{t("新增 {a} / 覆盖 {b} / 非法 {c}")
              .replace("{a}", String(preview.filter((p) => p.kind === "add").length))
              .replace("{b}", String(preview.filter((p) => p.kind === "overwrite").length))
              .replace("{c}", String(preview.filter((p) => p.kind === "invalid").length))}</p>
            <div className="mdl-modal-list">
              {preview.slice(0, 40).map((item, i) => (
                <div className="mdl-import-row" key={`${item.key}-${i}`}>
                  <code>{item.key || item.reason}</code>
                  <span className={`mdl-tag is-${item.kind === "add" ? "ok" : item.kind === "overwrite" ? "warn" : "err"}`}>
                    {item.kind === "add" ? t("新增") : item.kind === "overwrite" ? t("覆盖") : t("忽略")}{item.reason ? ` · ${item.reason}` : ""}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="mdl-actions">
          <button type="button" className="mdl-btn" onClick={onClose}>{t("取消")}</button>
          <button type="button" className="mdl-btn is-primary" disabled={valid.length === 0} onClick={apply}>{t("合并变量")}</button>
        </div>
    </DialogOverlay>
  );
}
