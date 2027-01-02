import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, RefreshCw, Search, Wrench } from "lucide-react";
import { api, unwrap } from "../bridge";
import type { KernelModel, ModelPickerResult, PickerRow, ProviderHealthMap } from "../types";
import { ModelVendorIcon } from "./ModelVendorIcon";
import { effectiveZoom } from "../lib/menu";
import { t } from "../lib/i18n";

interface ModelPickerProps {
  currentModel?: KernelModel;
  currentModelId?: string;
  customProviderIds: string[];
  queryModels: (query?: string) => Promise<ModelPickerResult>;
  onSelect: (row: PickerRow) => Promise<void>;
  onSetThinkingLevel?: (level: string) => Promise<void>;
  onOpenSettings: () => void;
  onClose: () => void;
}

const COMMON_PROVIDERS = ["deepseek", "anthropic", "openai", "openai-codex", "google", "openrouter", "ollama", "lm-studio"];

export function ModelPicker({
  currentModel,
  currentModelId,
  customProviderIds,
  queryModels,
  onSelect,
  onSetThinkingLevel,
  onOpenSettings,
  onClose,
}: ModelPickerProps) {
  const [result, setResult] = useState<ModelPickerResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeKey, setActiveKey] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [health, setHealth] = useState<ProviderHealthMap | null>(null);
  const [detail, setDetail] = useState<{ key: string; top: number; right: boolean } | null>(null);
  const [levelBusy, setLevelBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const openDetailRef = useRef<number | null>(null);
  const closeDetailRef = useRef<number | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const seqRef = useRef(0);
  const queryRef = useRef(query);
  const pointerTypeRef = useRef("");
  const lastInputRef = useRef<"pointer" | "keyboard">("pointer");
  queryRef.current = query;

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

  const kernelCurrent = rows.some((row) => row.current === true);
  const isCurrent = (row: PickerRow) => {
    if (currentModelId) return `${row.provider}/${row.id}` === currentModelId;
    if (kernelCurrent) return row.current === true;
    return !!currentModel && row.provider === currentModel.provider && row.id === currentModel.id;
  };

  const pick = async (row: PickerRow) => {
    if (busyKey) return;
    setBusyKey(`${row.provider}/${row.id}`);
    try {
      await onSelect(row);
      onClose();
    } catch (err) {
      closeDetailNow();
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.parentElement?.contains(event.target as Node)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      lastInputRef.current = "keyboard";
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

  const clearDetailTimers = () => {
    if (openDetailRef.current !== null) {
      window.clearTimeout(openDetailRef.current);
      openDetailRef.current = null;
    }
    if (closeDetailRef.current !== null) {
      window.clearTimeout(closeDetailRef.current);
      closeDetailRef.current = null;
    }
  };

  const closeDetailNow = () => {
    clearDetailTimers();
    setDetail(null);
  };

  const openDetail = (row: PickerRow, el: HTMLElement) => {
    const root = rootRef.current;
    if (!root || !el.isConnected) return;
    const key = rowKey(row);
    const zoom = effectiveZoom(root);
    const rowRect = el.getBoundingClientRect();
    const rootRect = root.getBoundingClientRect();
    const cardHeight = Math.min(300, window.innerHeight / zoom - 16);
    const offsetTop = (rowRect.top - rootRect.top) / zoom;
    const maxTop = Math.max(6, (window.innerHeight - rootRect.top) / zoom - cardHeight - 8);
    const top = Math.max(6, Math.min(offsetTop, maxTop));
    const leftSpace = rootRect.left;
    const rightSpace = window.innerWidth - rootRect.right;
    const right = leftSpace < 262 && rightSpace > leftSpace;
    setDetail((prev) => (prev && prev.key === key && prev.top === top && prev.right === right ? prev : { key, top, right }));
  };

  const scheduleDetailOpen = (row: PickerRow, el: HTMLElement) => {
    clearDetailTimers();
    const key = rowKey(row);
    if (detail?.key === key) return;
    openDetailRef.current = window.setTimeout(() => {
      openDetailRef.current = null;
      openDetail(row, el);
    }, 180);
  };

  const scheduleDetailClose = () => {
    if (openDetailRef.current !== null) {
      window.clearTimeout(openDetailRef.current);
      openDetailRef.current = null;
    }
    if (closeDetailRef.current !== null) window.clearTimeout(closeDetailRef.current);
    closeDetailRef.current = window.setTimeout(() => {
      closeDetailRef.current = null;
      if (lastInputRef.current === "keyboard" && detailRef.current?.contains(document.activeElement)) return;
      setDetail(null);
    }, 240);
  };

  const findRowEl = (key: string) => {
    const nodes = rootRef.current?.querySelectorAll<HTMLElement>("[data-row-key]");
    if (!nodes) return null;
    for (const node of nodes) if (node.dataset.rowKey === key) return node;
    return null;
  };

  useEffect(() => {
    if (!activeKey) return;
    const row = orderedRows.find((item) => rowKey(item) === activeKey);
    const el = findRowEl(activeKey);
    if (row && el) scheduleDetailOpen(row, el);
  }, [activeKey, orderedRows]);

  useEffect(() => () => clearDetailTimers(), []);

  const changeThinking = async (row: PickerRow, level: string) => {
    if (!onSetThinkingLevel || levelBusy || level === row.thinkingLevel) return;
    setLevelBusy(true);
    try {
      await onSetThinkingLevel(level).catch(() => undefined);
      const seq = seqRef.current;
      const res = await queryModels(queryRef.current.trim()).catch(() => null);
      if (res && seq === seqRef.current) {
        setResult(res);
        setError("");
      }
    } finally {
      setLevelBusy(false);
    }
  };

  const renderRow = (row: PickerRow) => {
    const key = rowKey(row);
    const current = isCurrent(row);
    const name = row.name || row.id;
    const custom = customSet.has(row.provider.toLowerCase());
    const failed = failedProviders.has(row.provider.toLowerCase());
    return (
      <button
        type="button"
        key={key}
        data-row-key={key}
        className={`mp-row ${current ? "is-current" : ""} ${activeKey === key ? "is-active" : ""}`}
        title={`${row.provider}/${row.id}`}
        onPointerDown={(event) => {
          pointerTypeRef.current = event.pointerType;
        }}
        onClick={(event) => {
          const pointerType = pointerTypeRef.current;
          pointerTypeRef.current = "";
          if (pointerType === "touch" && detail?.key !== key) {
            clearDetailTimers();
            openDetail(row, event.currentTarget);
            return;
          }
          void pick(row);
        }}
        onFocus={(event) => scheduleDetailOpen(row, event.currentTarget)}
        onMouseEnter={(event) => scheduleDetailOpen(row, event.currentTarget)}
        onMouseLeave={scheduleDetailClose}
      >
        <span className="mp-row-icon">
          <ModelVendorIcon provider={row.provider} id={row.id} name={row.name} custom={custom} size={16} />
        </span>
        <span className="mp-row-name">{row.role ? `@${row.role} · ${name}` : name}</span>
        {(failed || row.overContext) && (
          <AlertTriangle
            size={12}
            className="mp-row-warn"
            aria-label={failed ? t("连接测试失败") : t("超出上下文窗口")}
          />
        )}
        {busyKey === `${row.provider}/${row.id}` && <Loader2 size={14} className="spin" />}
        {current && !busyKey && (
          <span className="mp-row-check"><Check size={15} /></span>
        )}
      </button>
    );
  };

  const renderDetail = () => {
    if (!detail) return null;
    const row = orderedRows.find((item) => rowKey(item) === detail.key);
    if (!row) return null;
    const current = isCurrent(row);
    const failed = failedProviders.has(row.provider.toLowerCase());
    const levels = row.thinking ?? [];
    const editable = current && !!onSetThinkingLevel;
    return (
      <div
        ref={detailRef}
        className={`mp-detail ${detail.right ? "is-right" : ""}`}
        style={{ top: detail.top }}
        onMouseEnter={clearDetailTimers}
        onMouseLeave={scheduleDetailClose}
        onFocus={clearDetailTimers}
      >
        <div className="mp-detail-head">
          <span className="mp-row-icon">
            <ModelVendorIcon
              provider={row.provider}
              id={row.id}
              name={row.name}
              custom={customSet.has(row.provider.toLowerCase())}
              size={18}
            />
          </span>
          <div className="mp-detail-heading">
            <strong>{row.name || row.id}</strong>
            <code>{row.provider}/{row.id}</code>
          </div>
        </div>
        {(current || failed || row.overContext) && (
          <div className="mp-detail-status">
            {current && <span className="mp-detail-badge is-current">{t("正在使用中")}</span>}
            {failed && <span className="mp-detail-badge is-warn"><AlertTriangle size={11} /> {t("连接测试失败")}</span>}
            {row.overContext && <span className="mp-detail-badge is-warn"><AlertTriangle size={11} /> {t("超出上下文窗口")}</span>}
          </div>
        )}
        {(row.roles?.length || row.role) && (
          <div className="mp-detail-section">
            <div className="mp-detail-label">{t("模型角色")}</div>
            <div className="mp-detail-tags">
              {row.roles?.length
                ? row.roles.map((chip) => <span className="mp-detail-tag" key={chip.role}>{chip.label}</span>)
                : <span className="mp-detail-tag">@{row.role}</span>}
            </div>
          </div>
        )}
        {levels.length > 0 && (
          <div className="mp-detail-section">
            <div className="mp-detail-label">{t("思考强度")}</div>
            <div className="mp-detail-levels">
              {levels.map((level) => {
                const on = level === row.thinkingLevel;
                return editable ? (
                  <button
                    type="button"
                    key={level}
                    className={`mp-detail-level ${on ? "is-on" : ""}`}
                    disabled={levelBusy}
                    onClick={() => void changeThinking(row, level)}
                  >
                    {level}
                  </button>
                ) : (
                  <span key={level} className={`mp-detail-level ${on ? "is-on" : ""}`}>{level}</span>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  };

  const refresh = async () => {
    closeDetailNow();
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
    <div
      className="model-picker"
      ref={rootRef}
      onPointerDown={() => {
        lastInputRef.current = "pointer";
      }}
      onBlur={(event) => {
        const next = event.relatedTarget as Node | null;
        if (next && !event.currentTarget.contains(next)) closeDetailNow();
      }}
    >
      <div className="mp-search">
        <Search size={13} />
        <input
          ref={searchRef}
          value={query}
          placeholder={t("搜索模型…")}
          onChange={(e) => {
            setQuery(e.target.value);
            closeDetailNow();
          }}
        />
      </div>
      <div className="mp-list" onScroll={closeDetailNow}>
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
      {renderDetail()}
    </div>
  );
}
