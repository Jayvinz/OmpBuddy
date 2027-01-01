import { useState } from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { t } from "../../lib/i18n";

const BOOL_COMPAT_KEYS = [
  "supportsDeveloperRole",
  "supportsToolChoice",
  "supportsStore",
  "supportsUsageInStreaming",
  "supportsReasoningEffort",
  "supportsStrictMode",
  "supportsPromptCacheBreakpoints",
  "supportsReasoningSummary",
  "supportsContextManagement",
];
const TEXT_COMPAT_KEYS = ["maxTokensField", "thinkingFormat", "reasoningContentField", "cacheControlFormat"];
const JSON_COMPAT_KEYS = ["extraBody", "streamMarkupHealingPattern", "whenThinking", "reasoningEffortMap"];

export function StructuredCompatEditor({ value, knownKeys, onChange }: {
  value: Record<string, unknown>;
  knownKeys: string[];
  onChange: (next: Record<string, unknown> | undefined) => void;
}) {
  const [restText, setRestText] = useState(() => {
    const handled = new Set([...BOOL_COMPAT_KEYS, ...TEXT_COMPAT_KEYS, ...JSON_COMPAT_KEYS]);
    const rest = Object.fromEntries(Object.entries(value).filter(([k]) => !handled.has(k)));
    return Object.keys(rest).length ? JSON.stringify(rest, null, 2) : "";
  });
  const [restError, setRestError] = useState("");
  const known = new Set(knownKeys);
  const unknown = Object.keys(value).filter((k) => knownKeys.length > 0 && !known.has(k));
  const set = (key: string, entry: unknown) => {
    const next = { ...value };
    if (entry === undefined || entry === "") delete next[key];
    else next[key] = entry;
    onChange(Object.keys(next).length > 0 ? next : undefined);
  };
  const setJson = (key: string, text: string) => {
    if (!text.trim()) { set(key, undefined); return; }
    try {
      set(key, JSON.parse(text) as unknown);
    } catch {
      /* keep typing until valid JSON */
    }
  };
  return (
    <div className="mdl-advanced">
      {unknown.length > 0 && (
        <div className="mdl-alert is-warn">
          <AlertTriangle size={12} /> {t("未知 compat 键将被保留但 omp 可能拒绝：")} {unknown.join(", ")}
        </div>
      )}
      <div className="mdl-checks">
        {BOOL_COMPAT_KEYS.filter((k) => knownKeys.length === 0 || known.has(k) || value[k] !== undefined).map((key) => (
          <label key={key} className="mdl-check">
            <input type="checkbox" checked={value[key] === true} onChange={(e) => set(key, e.target.checked ? true : undefined)} />
            <code>{key}</code>
          </label>
        ))}
      </div>
      <div className="mdl-form-grid">
        {TEXT_COMPAT_KEYS.filter((k) => knownKeys.length === 0 || known.has(k) || value[k] !== undefined).map((key) => (
          <div className="mdl-field" key={key}>
            <label><code>{key}</code></label>
            <input aria-label={t("继承")} className="mdl-input" value={typeof value[key] === "string" ? value[key] as string : ""}
              placeholder={t("继承")} onChange={(e) => set(key, e.target.value)} />
          </div>
        ))}
      </div>
      {JSON_COMPAT_KEYS.filter((k) => knownKeys.length === 0 || known.has(k) || value[k] !== undefined).map((key) => (
        <div className="mdl-field" key={key}>
          <label>compat.{key} (JSON)</label>
          <textarea aria-label="compat. (JSON)" className="mdl-textarea" rows={key === "extraBody" ? 4 : 2}
            value={value[key] === undefined ? "" : JSON.stringify(value[key], null, 2)}
            onChange={(e) => setJson(key, e.target.value)} />
        </div>
      ))}
      <div className="mdl-field">
        <label>{t("其余 compat 键 (JSON)")}</label>
        <textarea aria-label={t("其余 compat 键 (JSON)")} className="mdl-textarea" rows={3} value={restText} onChange={(e) => {
          setRestText(e.target.value);
          setRestError("");
          if (!e.target.value.trim()) { onChange(value); return; }
          try {
            const parsed = JSON.parse(e.target.value) as Record<string, unknown>;
            if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("object");
            const handled = new Set([...BOOL_COMPAT_KEYS, ...TEXT_COMPAT_KEYS, ...JSON_COMPAT_KEYS]);
            const next = { ...Object.fromEntries(Object.entries(value).filter(([k]) => handled.has(k))), ...parsed };
            onChange(next);
          } catch {
            setRestError(t("必须是合法 JSON 对象"));
          }
        }} />
        {restError && <div className="mdl-field-error">{restError}</div>}
      </div>
    </div>
  );
}

export function ModelOverridesEditor({ value, onChange }: {
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown> | undefined) => void;
}) {
  const [selectedKey, setSelectedKey] = useState<string>("");
  const [fieldsText, setFieldsText] = useState("");
  const [error, setError] = useState("");
  const entries = Object.entries(value);
  const open = (key: string) => {
    setSelectedKey(key);
    setFieldsText(value[key] === undefined ? "" : JSON.stringify(value[key], null, 2));
    setError("");
  };
  const saveFields = () => {
    if (!selectedKey) return;
    try {
      const parsed = fieldsText.trim() ? JSON.parse(fieldsText) as unknown : undefined;
      if (parsed !== undefined && (!parsed || typeof parsed !== "object" || Array.isArray(parsed))) throw new Error("object");
      const next = { ...value };
      if (parsed === undefined) delete next[selectedKey];
      else next[selectedKey] = parsed;
      onChange(Object.keys(next).length > 0 ? next : undefined);
      setSelectedKey("");
    } catch {
      setError(t("字段必须是合法 JSON 对象"));
    }
  };
  const remove = (key: string) => {
    const next = { ...value };
    delete next[key];
    onChange(Object.keys(next).length > 0 ? next : undefined);
    if (selectedKey === key) setSelectedKey("");
  };
  return (
    <div className="mdl-advanced">
      <p className="mdl-hint">{t("按模型 ID（或 * 通配）覆盖 catalog 字段；留空继承。")}</p>
      <div className="mdl-table">
        <div className="mdl-table-head"><span>{t("模型 / 通配")}</span><span>{t("字段")}</span><span>{t("操作")}</span></div>
        {entries.map(([key, fields]) => (
          <div className="mdl-table-row" key={key}>
            <code>{key}</code>
            <span className="mdl-muted">{Object.keys(fields && typeof fields === "object" ? fields as object : {}).join(", ") || "—"}</span>
            <div className="mdl-row-actions">
              <button type="button" className="mdl-btn" onClick={() => open(key)}>{t("编辑")}</button>
              <button type="button" className="mdl-icon-btn" title={t("删除")} onClick={() => remove(key)}><Trash2 size={13} /></button>
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="mdl-btn" onClick={() => { setSelectedKey("*"); setFieldsText(""); setError(""); }}>
        <Plus size={13} /> {t("添加覆盖项")}
      </button>
      {selectedKey && (
        <div className="mdl-advanced">
          <div className="mdl-field">
            <label>{t("模型 ID 或 *")}</label>
            <input aria-label={t("模型 ID 或 *")} className="mdl-input" value={selectedKey} onChange={(e) => setSelectedKey(e.target.value)} />
          </div>
          <div className="mdl-field">
            <label>{t("覆盖字段 (JSON)")}</label>
            <textarea aria-label={t("覆盖字段 (JSON)")} className="mdl-textarea" rows={5} value={fieldsText} placeholder='{"contextWindow": 200000, "reasoning": true}' onChange={(e) => { setFieldsText(e.target.value); setError(""); }} />
            {error && <div className="mdl-field-error">{error}</div>}
          </div>
          <div className="mdl-actions">
            <button type="button" className="mdl-btn" onClick={() => setSelectedKey("")}>{t("取消")}</button>
            <button type="button" className="mdl-btn is-primary" onClick={saveFields}>{t("应用")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** FR-27: key/value headers editor with masking, !command note and JSON view toggle. */
export function HeadersEditor({ value, onChange }: {
  value: Record<string, string> | undefined;
  onChange: (next: Record<string, string> | undefined) => void;
}) {
  const [rows, setRows] = useState<Array<{ key: string; value: string }>>(() =>
    Object.entries(value ?? {}).map(([key, raw]) => ({ key, value: String(raw ?? "") })),
  );
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState(() => (value ? JSON.stringify(value, null, 2) : ""));
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState("");

  const setRow = (index: number, patch: Partial<{ key: string; value: string }>) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));
    setError("");
  };

  const applyRows = () => {
    const out: Record<string, string> = {};
    for (const row of rows) {
      if (!row.key.trim() || !row.value.trim()) {
        setError(t("请求头键和值均不能为空"));
        return;
      }
      out[row.key.trim()] = row.value.trim();
    }
    setError("");
    onChange(Object.keys(out).length > 0 ? out : undefined);
  };

  const applyJson = () => {
    if (!jsonText.trim()) {
      onChange(undefined);
      setError("");
      return;
    }
    try {
      const parsed = JSON.parse(jsonText) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("object");
      const out: Record<string, string> = {};
      for (const [key, raw] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof raw !== "string") throw new Error("string values");
        out[key] = raw;
      }
      onChange(Object.keys(out).length > 0 ? out : undefined);
      setError("");
    } catch {
      setError(t("headers 必须是字符串值组成的合法 JSON 对象"));
    }
  };

  return (
    <div className="mdl-advanced">
      <div className="mdl-inline-bar">
        <button type="button" className="mdl-link-btn" onClick={() => setJsonMode((v) => !v)}>
          {jsonMode ? t("切换键值编辑") : t("切换 JSON 查看")}
        </button>
        {!jsonMode && (
          <button type="button" className="mdl-link-btn" onClick={() => setRevealed((v) => !v)}>
            {revealed ? t("遮罩密钥") : t("显示明文")}
          </button>
        )}
      </div>
      {jsonMode ? (
        <div className="mdl-field">
          <label htmlFor="mdl-headers-json">headers (JSON)</label>
          <textarea id="mdl-headers-json" aria-label="headers (JSON)" className="mdl-textarea" rows={4} value={jsonText}
            placeholder='{"Authorization": "Bearer ..."}' onChange={(e) => { setJsonText(e.target.value); setError(""); }} />
          {error && <div className="mdl-field-error">{error}</div>}
          <button type="button" className="mdl-btn is-primary" onClick={applyJson}>{t("应用请求头")}</button>
        </div>
      ) : (
        <>
          <div className="mdl-table mdl-table--headers">
            <div className="mdl-table-head"><span>{t("键")}</span><span>{t("值")}</span><span>{t("操作")}</span></div>
            {rows.map((row, index) => (
              <div className="mdl-table-row" key={index}>
                <input aria-label={`header key ${index + 1}`} className="mdl-input" value={row.key} placeholder="Authorization" onChange={(e) => setRow(index, { key: e.target.value })} />
                <input aria-label={`header value ${index + 1}`} className="mdl-input" type={revealed ? "text" : "password"} value={row.value}
                  placeholder="Bearer ..." onChange={(e) => setRow(index, { value: e.target.value })} />
                <button type="button" className="mdl-icon-btn" aria-label={t("删除")} onClick={() => setRows((prev) => prev.filter((_, i) => i !== index))}><Trash2 size={13} /></button>
              </div>
            ))}
            {rows.length === 0 && <p className="mdl-hint">{t("暂无请求头")}</p>}
          </div>
          <p className="mdl-hint">{t("元数据校验不执行命令；真实请求时执行，超时 10s。")}</p>
          {error && <div className="mdl-field-error">{error}</div>}
          <div className="mdl-actions">
            <button type="button" className="mdl-btn" onClick={() => setRows((prev) => [...prev, { key: "", value: "" }])}><Plus size={13} /> {t("添加请求头")}</button>
            <button type="button" className="mdl-btn is-primary" onClick={applyRows}>{t("应用请求头")}</button>
          </div>
        </>
      )}
    </div>
  );
}
