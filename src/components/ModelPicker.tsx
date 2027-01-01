import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, RefreshCw, Search, Wrench } from "lucide-react";
import { api, unwrap } from "../bridge";
import type { KernelModel, ModelPickerResult, PickerRow, ProviderHealthMap } from "../types";
import { ModelVendorIcon } from "./ModelVendorIcon";
import { t } from "../lib/i18n";

interface ModelPickerProps {
  currentModel?: KernelModel;
  currentModelId?: string;
  customProviderIds: string[];
  queryModels: (query?: string) => Promise<ModelPickerResult>;
  onSelect: (row: PickerRow) => Promise<void>;
  onOpenSettings: () => void;
  onClose: () => void;
  className?: string;
}

const COMMON_PROVIDERS = ["deepseek", "anthropic", "openai", "openai-codex", "google", "openrouter", "ollama", "lm-studio"];

export function ModelPicker({
  currentModel,
  currentModelId,
  customProviderIds,
  queryModels,
  onSelect,
  onOpenSettings,
  onClose,
  className,
}: ModelPickerProps) {
  const [result, setResult] = useState<ModelPickerResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [health, setHealth] = useState<ProviderHealthMap | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);

  useEffect(() => {
    searchRef.current?.focus();
    void unwrap(api.modelHealthGet()).then(setHealth).catch(() => undefined);
  }, []);

  useEffect(() => {
    const seq = ++seqRef.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      queryModels(query.trim())
        .then((res) => {
          if (seq !== seqRef.current) return;
          setResult(res);
          setError("");
          setActiveKey("");
        })
        .catch((err: unknown) => {
          if (seq !== seqRef.current) return;
          setError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (seq === seqRef.current) setLoading(false);
        });
    }, query ? 120 : 0);
    return () => window.clearTimeout(timer);
  }, [query, queryModels]);

  const rows = result?.rows ?? [];
  const customSet = useMemo(() => new Set(customProviderIds.map((id) => id.toLowerCase())), [customProviderIds]);
  const failedProviders = useMemo(() => new Set(
    Object.entries(health ?? {})
      .filter(([, record]) => record.status === "failed")
      .map(([id]) => id.toLowerCase()),
  ), [health]);
  const recentCount = query.trim() ? 0 : (result?.recent ?? 0);
  const recentRows = rows.slice(0, recentCount);
  const restRows = rows.slice(recentCount);
  const grouped = useMemo(() => {
    const map = new Map<string, PickerRow[]>();
    for (const row of restRows) {
      const key = row.provider;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(row);
    }
    return [...map.entries()].sort(([a], [b]) => {
      const ia = COMMON_PROVIDERS.indexOf(a.toLowerCase());
      const ib = COMMON_PROVIDERS.indexOf(b.toLowerCase());
      const rankA = ia >= 0 ? ia : COMMON_PROVIDERS.length + (customSet.has(a.toLowerCase()) ? 1 : 0);
      const rankB = ib >= 0 ? ib : COMMON_PROVIDERS.length + (customSet.has(b.toLowerCase()) ? 1 : 0);
      return rankA - rankB || a.localeCompare(b);
    });
  }, [restRows, customSet]);

  const orderedRows = useMemo(() => [...recentRows, ...restRows], [recentRows, restRows]);
  const rowKey = (row: PickerRow) => `${row.provider}/${row.id}/${row.role ?? ""}`;

  const isCurrent = (row: PickerRow) => {
    if (row.current) return true;
    if (currentModel && row.provider === currentModel.provider && row.id === currentModel.id) return true;
    return !!currentModelId && `${row.provider}/${row.id}` === currentModelId;
  };

  const pick = async (row: PickerRow) => {
    if (busyKey) return;
    setBusyKey(`${row.provider}/${row.id}`);
    try {
      await onSelect(row);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const keys = orderedRows.map(rowKey);
        if (keys.length === 0) return;
        const idx = keys.indexOf(activeKey);
        const next = event.key === "ArrowDown" ? Math.min(keys.length - 1, idx + 1) : Math.max(0, idx - 1);
        setActiveKey(keys[next] ?? keys[0]!);
      } else if (event.key === "Enter" && activeKey) {
        const row = orderedRows.find((r) => rowKey(r) === activeKey);
        if (row) void pick(row);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [activeKey, onClose, orderedRows, pick]);

  const renderRow = (row: PickerRow) => {
    const key = rowKey(row);
    const current = isCurrent(row);
    const name = row.name || row.id;
    const custom = customSet.has(row.provider.toLowerCase());
    return (
      <button
        type="button"
        key={key}
        className={`mp-row ${current ? "is-current" : ""} ${activeKey === key ? "is-active" : ""}`}
        title={`${row.provider}/${row.id}`}
        onClick={() => void pick(row)}
      >
        <span className="mp-row-icon">
          <ModelVendorIcon provider={row.provider} id={row.id} name={row.name} custom={custom} size={16} />
        </span>
        <span className="mp-row-name">
          {name}
          <small>{row.provider}/{row.id}</small>
        </span>
        {row.roles?.length ? row.roles.map((chip) => (
          <span className="mp-row-tag" key={chip.role}>{chip.label}</span>
        )) : row.role ? <span className="mp-row-tag">@{row.role}</span> : null}
        {row.thinking?.length ? <span className="mp-row-tag">{row.thinking.slice(0, 3).join("/")}</span> : null}
        {row.thinkingLevel && <span className="mp-row-tag">{row.thinkingLevel}</span>}
        {failedProviders.has(row.provider.toLowerCase()) && (
          <span className="mp-row-tag is-warn" title={t("该服务商最近一次连接测试失败")}>
            <AlertTriangle size={11} /> {t("测试失败")}
          </span>
        )}
        {row.overContext && <span className="mp-row-tag is-warn" title={t("超出上下文窗口")}><AlertTriangle size={11} /></span>}
        {busyKey === `${row.provider}/${row.id}` && <Loader2 size={14} className="spin" />}
        {current && !busyKey && (
          <span className="mp-row-check"><Check size={15} /></span>
        )}
      </button>
    );
  };

  const refresh = async () => {
    setRefreshing(true);
    try {
      await unwrap(api.runOmpModels({ mode: "refresh", kind: "chat" }));
      const res = await queryModels(query.trim());
      setResult(res);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className={`model-picker ${className ?? ""}`} ref={rootRef}>
      <div className="mp-search">
        <Search size={13} />
        <input ref={searchRef} value={query} placeholder={t("搜索模型…")} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <div className="mp-list">
        {loading && (
          <div className="mp-state">
            <Loader2 size={15} className="spin" /> {t("正在加载模型…")}</div>
        )}
        {!loading && error && <div className="mp-state mp-error">{error}</div>}
        {!loading && !error && !query.trim() && rows.length === 0 && (
          <div className="mp-state">{t("还没有可用模型")}</div>
        )}
        {!loading && !error && query.trim() && rows.length === 0 && (
          <div className="mp-state">{t("没有匹配的模型")}</div>
        )}
        {!loading && !error && recentRows.length > 0 && (
          <div>
            <div className="mp-section">{t("最近使用")}</div>
            {recentRows.map((row) => renderRow(row))}
          </div>
        )}
        {!loading && !error && grouped.map(([provider, providerRows]) => (
          <div key={provider}>
            <div className="mp-section">{provider}{customSet.has(provider.toLowerCase()) ? t(" · 自定义") : ""}</div>
            {providerRows.map((row) => renderRow(row))}
          </div>
        ))}
        {!loading && !error && result && result.total > result.rows.length && (
          <div className="mp-state mp-hint">{t("还有 {n} 个结果，继续输入以缩小范围", { n: result.total - result.rows.length })}</div>
        )}
      </div>
      <div className="mp-foot">
        <button type="button" className="mp-config" disabled={refreshing} onClick={() => void refresh()}>
          <RefreshCw size={13} className={refreshing ? "spin" : ""} />
          <span>{t("刷新模型目录")}</span>
        </button>
        <button
          type="button"
          className="mp-config"
          onClick={() => {
            onClose();
            onOpenSettings();
          }}
        >
          <Wrench size={14} />
          <span>{t("配置自定义模型…")}</span>
        </button>
      </div>
    </div>
  );
}
