import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  FileText,
  FolderOpen,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import {
  buildFlatSearchItems,
  cycleSearchTab,
  flatSearchItemKey,
  formatSearchRelativeTime,
  normalizeSearchGroups,
  recentVisitToResult,
  SEARCH_TABS,
  searchCategoryLabel,
  type FlatSearchItem,
  type SearchTab,
} from "../lib/globalSearch";
import type {
  SearchCategory,
  SearchHighlightRange,
  SearchResponse,
  SearchResult,
  SearchVisit,
} from "../types";
import { t } from "../lib/i18n";

const SEARCH_DEBOUNCE_MS = 150;
const IME_GUARD_MS = 100;
const RECENT_DISPLAY_LIMIT = 10;

const CATEGORY_ICONS: Record<SearchCategory, typeof MessageSquare> = {
  task: MessageSquare,
  group: FolderOpen,
  file: FileText,
  capability: Sparkles,
};

const STATUS_LABELS: Record<string, string> = {
  working: t("进行中"),
  completed: t("已完成"),
  failed: t("失败"),
  pending: t("待处理"),
  planning: t("规划中"),
};

interface GlobalSearchProps {
  open: boolean;
  onClose: () => void;
  currentWorkspace: string;
  currentSessionId?: string;
  onOpenResult: (result: SearchResult) => void | Promise<void>;
}

function HighlightText({ text, ranges }: { text: string; ranges?: SearchHighlightRange[] }): ReactNode {
  const segments = useMemo(() => {
    if (!ranges || ranges.length === 0) return [{ hit: false, value: text }];
    const cleaned: SearchHighlightRange[] = [];
    for (const [rawStart, rawEnd] of ranges) {
      const start = Math.max(0, Math.min(text.length, rawStart));
      const end = Math.max(0, Math.min(text.length, rawEnd));
      if (end > start) cleaned.push([start, end]);
    }
    if (cleaned.length === 0) return [{ hit: false, value: text }];
    cleaned.sort((left, right) => left[0] - right[0] || left[1] - right[1]);
    const merged: SearchHighlightRange[] = [];
    for (const range of cleaned) {
      const last = merged[merged.length - 1];
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push([range[0], range[1]]);
    }
    const out: Array<{ hit: boolean; value: string }> = [];
    let cursor = 0;
    for (const [start, end] of merged) {
      if (start > cursor) out.push({ hit: false, value: text.slice(cursor, start) });
      out.push({ hit: true, value: text.slice(start, end) });
      cursor = end;
    }
    if (cursor < text.length) out.push({ hit: false, value: text.slice(cursor) });
    return out;
  }, [text, ranges]);

  return (
    <>
      {segments.map((segment, index) =>
        segment.hit ? (
          <mark key={index} className="gs-highlight">
            {segment.value}
          </mark>
        ) : (
          <span key={index}>{segment.value}</span>
        ),
      )}
    </>
  );
}

function SearchResultRow({
  result,
  selected,
  onHover,
  onOpen,
}: {
  result: SearchResult;
  selected: boolean;
  onHover: () => void;
  onOpen: () => void;
}) {
  const Icon = CATEGORY_ICONS[result.category] ?? MessageSquare;
  const statusLabel = result.meta?.status ? (STATUS_LABELS[result.meta.status] ?? result.meta.status) : "";
  const timeText = formatSearchRelativeTime(result.meta?.updatedAt);
  return (
    <div
      className={`gs-item gs-item--${result.category}${selected ? " gs-item--selected" : ""}`}
      role="option"
      aria-selected={selected}
      onMouseEnter={onHover}
      onMouseDown={(event) => {
        event.preventDefault();
        onOpen();
      }}
    >
      <span className="gs-item__icon" aria-hidden="true">
        <Icon size={17} />
      </span>
      <span className="gs-item__body">
        <span className="gs-item__title-row">
          <span className="gs-item__title">
            <HighlightText text={result.title} ranges={result.titleHighlights} />
          </span>
          {statusLabel && <span className="gs-item__badge">{statusLabel}</span>}
          {timeText && <span className="gs-item__time">{timeText}</span>}
        </span>
        {result.summary && (
          <span className="gs-item__summary">
            <HighlightText text={result.summary} ranges={result.summaryHighlights} />
          </span>
        )}
      </span>
    </div>
  );
}

function PlaceholderState({ icon, title, hint }: { icon: ReactNode; title: string; hint?: string }) {
  return (
    <div className="gs-state gs-state--placeholder">
      <span className="gs-state__icon" aria-hidden="true">
        {icon}
      </span>
      <div className="gs-state__title">{title}</div>
      {hint && <div className="gs-state__hint">{hint}</div>}
    </div>
  );
}

export function GlobalSearch({
  open,
  onClose,
  currentWorkspace,
  currentSessionId,
  onOpenResult,
}: GlobalSearchProps) {
  const [keyword, setKeyword] = useState("");
  const [activeTab, setActiveTab] = useState<SearchTab>("all");
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<SearchResponse | undefined>(undefined);
  const [queryError, setQueryError] = useState(false);
  const [recentVisits, setRecentVisits] = useState<SearchVisit[]>([]);
  const [recentLoaded, setRecentLoaded] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [reloadTick, setReloadTick] = useState(0);
  const [commitTick, setCommitTick] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const requestSeqRef = useRef(0);
  const recentSeqRef = useRef(0);
  const composingRef = useRef(false);
  const imeGuardRef = useRef({ composing: false, consumeUntil: 0 });
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const pendingScrollRef = useRef<"start" | "end" | "nearest" | null>(null);

  const trimmed = keyword.trim();
  const showRecent = trimmed.length === 0;

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setKeyword("");
    setActiveTab("all");
    setResponse(undefined);
    setQueryError(false);
    setRecentVisits([]);
    setRecentLoaded(false);
    setSelectedIndex(-1);
    setLoading(false);
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => {
      cancelAnimationFrame(raf);
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open || !showRecent) return;
    const seq = ++recentSeqRef.current;
    let cancelled = false;
    unwrap(api.searchRecent())
      .then((items) => {
        if (cancelled || seq !== recentSeqRef.current) return;
        setRecentVisits(items.slice(0, RECENT_DISPLAY_LIMIT));
        setRecentLoaded(true);
      })
      .catch(() => {
        if (cancelled || seq !== recentSeqRef.current) return;
        setRecentVisits([]);
        setRecentLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open, showRecent]);

  useEffect(() => {
    if (!open || showRecent) {
      requestSeqRef.current += 1;
      setLoading(false);
      setQueryError(false);
      return;
    }
    if (composingRef.current) {
      requestSeqRef.current += 1;
      setLoading(true);
      return;
    }
    const seq = ++requestSeqRef.current;
    setLoading(true);
    setQueryError(false);
    const timer = window.setTimeout(() => {
      const request = {
        keyword: trimmed,
        ...(activeTab === "all" ? {} : { category: activeTab }),
        ...(currentSessionId ? { currentSessionId } : {}),
        ...(currentWorkspace ? { currentWorkspace } : {}),
      };
      unwrap(api.searchQuery(request))
        .then((result) => {
          if (seq !== requestSeqRef.current) return;
          setResponse(result);
        })
        .catch(() => {
          if (seq !== requestSeqRef.current) return;
          setResponse(undefined);
          setQueryError(true);
        })
        .finally(() => {
          if (seq === requestSeqRef.current) setLoading(false);
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, showRecent, trimmed, activeTab, currentSessionId, currentWorkspace, reloadTick, commitTick]);

  const normalizedResponse = useMemo<SearchResponse | undefined>(() => {
    if (!response) return undefined;
    return { ...response, groups: normalizeSearchGroups(response.groups) };
  }, [response]);

  const groups = normalizedResponse?.groups ?? [];
  const bestMatch = !showRecent && normalizedResponse?.bestMatch ? normalizedResponse.bestMatch : undefined;

  const flatItems = useMemo(
    () =>
      buildFlatSearchItems({
        showRecent,
        recentVisits,
        response: normalizedResponse,
        activeTab,
        bestMatch,
      }),
    [showRecent, recentVisits, normalizedResponse, activeTab, bestMatch],
  );

  const navigableItems = loading && !showRecent ? [] : flatItems;
  const selectedItem = selectedIndex >= 0 ? flatItems[selectedIndex] : undefined;
  const selectedKey = selectedItem ? flatSearchItemKey(selectedItem) : "";

  const prevFlatItemsRef = useRef<FlatSearchItem[]>([]);
  useEffect(() => {
    const previous = prevFlatItemsRef.current;
    prevFlatItemsRef.current = flatItems;
    setSelectedIndex((prevIndex) => {
      if (flatItems.length === 0) return -1;
      const prevItem = previous[prevIndex];
      if (prevItem) {
        const index = flatItems.findIndex((item) => flatSearchItemKey(item) === flatSearchItemKey(prevItem));
        if (index >= 0) return index;
      }
      return 0;
    });
  }, [flatItems]);

  useEffect(() => {
    const edge = pendingScrollRef.current;
    if (!edge) return;
    pendingScrollRef.current = null;
    const root = bodyRef.current;
    if (!root) return;
    const element = root.querySelector<HTMLElement>(".gs-item--selected, .gs-viewall--selected");
    if (!element) return;
    if (edge === "start") root.scrollTop = 0;
    else if (edge === "end") root.scrollTop = root.scrollHeight;
    else element.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const switchTab = useCallback(
    (tab: SearchTab) => {
      if (tab === activeTab) return;
      requestSeqRef.current += 1;
      setActiveTab(tab);
      setResponse(undefined);
      setQueryError(false);
      setSelectedIndex(0);
    },
    [activeTab],
  );

  const trackVisit = useCallback((result: SearchResult) => {
    void api
      .searchTrackVisit({
        category: result.category,
        id: result.id,
        title: result.title,
        ...(result.summary !== undefined ? { summary: result.summary } : {}),
        anchor: result.anchor,
        ...(result.meta ? { meta: result.meta } : {}),
      })
      .catch(() => undefined);
  }, []);

  const openResult = useCallback(
    (result: SearchResult) => {
      trackVisit(result);
      void Promise.resolve(onOpenResult(result)).catch(() => undefined);
      onClose();
    },
    [trackVisit, onOpenResult, onClose],
  );

  const openRecent = useCallback(
    (visit: SearchVisit) => {
      openResult(recentVisitToResult(visit));
    },
    [openResult],
  );

  const openFlatItem = useCallback(
    (item: FlatSearchItem) => {
      if (item.kind === "result") openResult(item.result);
      else if (item.kind === "recent") openRecent(item.visit);
      else switchTab(item.category);
    },
    [openResult, openRecent, switchTab],
  );

  const moveSelection = useCallback(
    (delta: number) => {
      const length = navigableItems.length;
      if (length === 0) return;
      const current = selectedIndex < 0 ? 0 : selectedIndex;
      const wrappedToEnd = delta < 0 && current <= 0;
      const wrappedToStart = delta > 0 && current >= length - 1;
      pendingScrollRef.current = wrappedToEnd ? "end" : wrappedToStart ? "start" : "nearest";
      setSelectedIndex((current + delta + length) % length);
    },
    [navigableItems.length, selectedIndex],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const guard = imeGuardRef.current;
      const blockedByIme = () => {
        if (guard.composing || event.isComposing || event.keyCode === 229) return true;
        if (Date.now() < guard.consumeUntil) {
          guard.consumeUntil = 0;
          return true;
        }
        return false;
      };
      if (event.key === "Escape") {
        if (event.isComposing) return;
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "ArrowDown") {
        if (blockedByIme()) return;
        event.preventDefault();
        moveSelection(1);
        return;
      }
      if (event.key === "ArrowUp") {
        if (blockedByIme()) return;
        event.preventDefault();
        moveSelection(-1);
        return;
      }
      if (event.key === "Tab") {
        if (!event.ctrlKey) return;
        if (blockedByIme()) return;
        event.preventDefault();
        switchTab(cycleSearchTab(activeTab, event.shiftKey));
        return;
      }
      if (event.key === "Enter") {
        if (blockedByIme()) return;
        const item = navigableItems[selectedIndex];
        if (!item) return;
        event.preventDefault();
        openFlatItem(item);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, activeTab, moveSelection, navigableItems, onClose, openFlatItem, selectedIndex, switchTab]);

  if (!open) return null;

  const handleInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    setKeyword(event.target.value);
  };

  const handleCompositionStart = () => {
    imeGuardRef.current.composing = true;
    composingRef.current = true;
  };

  const handleCompositionEnd = (event: CompositionEvent<HTMLInputElement>) => {
    imeGuardRef.current.composing = false;
    imeGuardRef.current.consumeUntil = Date.now() + IME_GUARD_MS;
    composingRef.current = false;
    setKeyword(event.currentTarget.value);
    setCommitTick((tick) => tick + 1);
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  };

  const clearKeyword = () => {
    setKeyword("");
    setResponse(undefined);
    setQueryError(false);
    inputRef.current?.focus();
  };

  const hoverItem = (key: string) => {
    const index = flatItems.findIndex((item) => flatSearchItemKey(item) === key);
    if (index >= 0) setSelectedIndex(index);
  };

  const renderResult = (result: SearchResult, key: string) => (
    <SearchResultRow
      key={key}
      result={result}
      selected={selectedKey === key}
      onHover={() => hoverItem(key)}
      onOpen={() => openResult(result)}
    />
  );

  let body: ReactNode;
  if (showRecent) {
    if (recentVisits.length > 0) {
      body = (
        <section className="gs-group gs-recent" role="listbox" aria-label={t("最近访问")}>
          <header className="gs-group__header">
            <span>{t("最近访问")}</span>
            <span className="gs-group__count">({recentVisits.length})</span>
          </header>
          {recentVisits.map((visit) => {
            const key = flatSearchItemKey({ kind: "recent", visit });
            const result = recentVisitToResult(visit);
            return (
              <SearchResultRow
                key={key}
                result={result}
                selected={selectedKey === key}
                onHover={() => hoverItem(key)}
                onOpen={() => openRecent(visit)}
              />
            );
          })}
        </section>
      );
    } else if (!recentLoaded) {
      body = <div className="gs-state gs-state--pending" aria-hidden="true" />;
    } else {
      body = (
        <PlaceholderState
          icon={<Search size={28} />}
          title={t("输入关键词开始搜索")}
          hint={t("搜索会话标题与正文、分组、当前工作区文件、能力")}
        />
      );
    }
  } else if (loading) {
    body = (
      <div className="gs-state gs-state--loading" role="status" aria-busy="true">
        <Loader2 size={24} className="gs-spin" />
        <span>{t("搜索中…")}</span>
      </div>
    );
  } else if (queryError) {
    body = (
      <div className="gs-state gs-state--error" role="alert">
        <button
          type="button"
          className="gs-retry"
          onClick={() => {
            setReloadTick((tick) => tick + 1);
          }}
        >
          <RefreshCw size={14} />
          <span>{t("搜索失败，点击重试")}</span>
        </button>
      </div>
    );
  } else if (groups.length === 0 && !bestMatch) {
    body = <PlaceholderState icon={<Search size={28} />} title={t("没有找到匹配结果")} />;
  } else {
    body = (
      <div className="gs-groups" role="listbox" aria-label={t("搜索结果")}>
        {bestMatch && (
          <section className="gs-group">
            <header className="gs-group__header">
              <span>{t("最佳匹配")}</span>
            </header>
            {renderResult(bestMatch, flatSearchItemKey({ kind: "result", result: bestMatch }))}
          </section>
        )}
        {groups.map((group) => {
          const countText = group.displayTotalFloor !== undefined ? `${group.displayTotalFloor}+` : String(group.total);
          const viewAllKey = `viewAll:${group.category}`;
          return (
            <section key={group.category} className="gs-group">
              {activeTab === "all" && (
                <header className="gs-group__header">
                  <span>{searchCategoryLabel(group.category)}</span>
                  <span className="gs-group__count">({countText})</span>
                </header>
              )}
              {group.items.map((result) => {
                if (bestMatch && result.category === bestMatch.category && result.id === bestMatch.id) return null;
                return renderResult(result, flatSearchItemKey({ kind: "result", result }));
              })}
              {activeTab === "all" && group.hasMore && (
                <button
                  type="button"
                  className={`gs-viewall${selectedKey === viewAllKey ? " gs-viewall--selected" : ""}`}
                  role="option"
                  aria-selected={selectedKey === viewAllKey}
                  onMouseEnter={() => hoverItem(viewAllKey)}
                  onMouseDown={(event) => {
                    event.preventDefault();
                    switchTab(group.category);
                  }}
                >
                  <span>{t("查看全部")}</span>
                  <span className="gs-viewall__count">({countText})</span>
                </button>
              )}
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div
      className="modal-overlay global-search-overlay is-blurred"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="global-search-panel" role="dialog" aria-modal="true" aria-label={t("全局搜索")}>
        <div className="gs-header">
          <div className="gs-search">
            <Search size={16} className="gs-search__icon" aria-hidden="true" />
            <input
              ref={inputRef}
              className="gs-search__input"
              value={keyword}
              placeholder={t("搜索会话、分组、文件、能力")}
              aria-label={t("全局搜索")}
              autoComplete="off"
              spellCheck={false}
              onChange={handleInputChange}
              onCompositionStart={handleCompositionStart}
              onCompositionEnd={handleCompositionEnd}
              onKeyDown={handleInputKeyDown}
            />
            {keyword.length > 0 && (
              <button
                type="button"
                className="gs-search__clear"
                aria-label={t("清空")}
                title={t("清空")}
                onMouseDown={(event) => {
                  event.preventDefault();
                  clearKeyword();
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <div className="gs-tabs" role="tablist" aria-label={t("搜索分类")}>
            {SEARCH_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                className={`gs-tab${activeTab === tab.id ? " is-active" : ""}`}
                onMouseDown={(event) => {
                  event.preventDefault();
                  switchTab(tab.id);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        <div className="gs-body" ref={bodyRef}>
          {body}
        </div>
        <div className="gs-footer">
          <span className="gs-footer__hint">
            <ArrowUp size={12} />
            <ArrowDown size={12} />
            <span>{t("选择")}</span>
          </span>
          <span className="gs-footer__hint">
            <kbd>↵</kbd>
            <span>{t("打开")}</span>
          </span>
          <span className="gs-footer__hint">
            <kbd>Ctrl</kbd>
            <kbd>Tab</kbd>
            <span>{t("切换分类")}</span>
          </span>
          <span className="gs-footer__hint">
            <kbd>ESC</kbd>
            <span>{t("关闭")}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
