import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ChevronLeft, ChevronRight, FileText, Folder } from "lucide-react";
import { api } from "../bridge";
import {
  createFileMentionSource,
  getMentionTrigger,
  groupMentionItems,
  highlightMentionRanges,
  type MentionGroupView,
  type MentionSuggestion,
  type MentionView,
} from "../lib/fileMentions";
import { t } from "../lib/i18n";

const EMPTY_VIEW: MentionView = { items: [], failed: false, incomplete: false };

interface StoredMentionView {
  workspace: string;
  key: string;
  view: MentionView;
}

function mentionEmptyText(view: MentionView, query: string): string {
  if (view.failed) return t("文件搜索出错，请稍后重试");
  if (query.trim()) {
    return view.incomplete ? t("工作区较大，未能搜索完，请输入更完整的名称") : t("无搜索结果");
  }
  return t("当前分组中暂无文件");
}

export function useMentionCompletion(
  value: string,
  caret: number,
  workspace: string | null,
  enabled: boolean,
  anchorRef?: RefObject<HTMLTextAreaElement | null>,
) {
  const trigger = enabled && workspace ? getMentionTrigger(value, caret) : null;
  const query = trigger?.query ?? "";
  const [dismissed, setDismissed] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [resultState, setResultState] = useState<StoredMentionView | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const open = trigger !== null && !dismissed;
  const menuRef = useRef<HTMLDivElement>(null);
  const cacheRef = useRef(new Map<string, MentionView>());
  const triggerActiveRef = useRef(false);
  const versionRef = useRef(0);

  const source = useMemo(() => {
    if (!workspace) return null;
    return createFileMentionSource({
      search: async (searchQuery, limit) => {
        const response = await api.searchMentionFiles(workspace, searchQuery, limit);
        if (!response.ok) throw new Error(response.error);
        return response.data;
      },
      groupTitle: () => t("分组中的文件"),
    });
  }, [workspace]);

  useEffect(() => {
    setDismissed(false);
  }, [value, caret, workspace]);

  useEffect(() => {
    cacheRef.current.clear();
    triggerActiveRef.current = false;
    versionRef.current += 1;
    setDismissed(false);
    setExpanded(false);
    setResultState(null);
    setActiveIndex(0);
  }, [workspace]);

  useEffect(() => {
    if (open) return;
    triggerActiveRef.current = false;
    versionRef.current += 1;
    setExpanded(false);
    setResultState(null);
    setActiveIndex(0);
  }, [open, workspace]);

  const fetchKey = `${workspace ?? ""}\0${query}`;

  useEffect(() => {
    if (!open || !workspace || !source) return;
    if (!triggerActiveRef.current) {
      triggerActiveRef.current = true;
      source.beginTrigger();
    }
    const version = ++versionRef.current;
    const currentQuery = query;
    const currentKey = fetchKey;
    void source.fetchSuggestions({ text: currentQuery }).then((result) => {
      if (version !== versionRef.current) return;
      const view: MentionView = {
        items: result.suggestions,
        failed: result.failed,
        incomplete: result.incomplete,
      };
      setResultState({ workspace, key: currentKey, view });
      if (!result.failed) {
        const cacheKey = `${workspace}\0${currentQuery}`;
        cacheRef.current.delete(cacheKey);
        cacheRef.current.set(cacheKey, view);
        while (cacheRef.current.size > 20) {
          const oldest = cacheRef.current.keys().next().value;
          if (oldest === undefined) break;
          cacheRef.current.delete(oldest);
        }
      }
    });
    return () => {
      if (versionRef.current === version) versionRef.current += 1;
    };
  }, [open, workspace, source, query, fetchKey]);

  const storedView =
    resultState && resultState.workspace === workspace && resultState.key === fetchKey
      ? resultState.view
      : null;
  const cacheKey = `${workspace ?? ""}\0${query}`;
  const cachedView = open ? (cacheRef.current.get(cacheKey) ?? null) : null;
  const view = storedView ?? cachedView ?? EMPTY_VIEW;
  const loading = open && !storedView && !cachedView;

  const groups = useMemo(() => groupMentionItems(view.items), [view.items]);
  const visibleItems = useMemo(() => groups.flatMap((group) => group.items), [groups]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, workspace]);

  useEffect(() => {
    setActiveIndex((index) => (index < visibleItems.length ? index : 0));
  }, [visibleItems.length]);

  const dismiss = useCallback(() => {
    triggerActiveRef.current = false;
    versionRef.current += 1;
    setDismissed(true);
    setExpanded(false);
    setResultState(null);
    setActiveIndex(0);
  }, []);

  const handleEscape = useCallback(() => {
    if (expanded) {
      setExpanded(false);
      setActiveIndex(0);
      return;
    }
    dismiss();
  }, [expanded, dismiss]);

  const toggleDrilldown = useCallback(() => {
    setExpanded((value) => !value);
    setActiveIndex(0);
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (anchorRef?.current?.contains(target)) return;
      dismiss();
    };
    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [open, anchorRef, dismiss]);

  return {
    open,
    trigger,
    query,
    groups,
    items: visibleItems,
    loading,
    incomplete: view.incomplete,
    emptyText: mentionEmptyText(view, query),
    expanded,
    drilldownTitle: t("分组中的文件"),
    activeIndex,
    setActiveIndex,
    dismiss,
    handleEscape,
    toggleDrilldown,
    menuRef,
  };
}

function Highlighted({ text, query }: { text: string; query: string }) {
  const ranges = highlightMentionRanges(text, query);
  if (ranges.length === 0) return <>{text}</>;
  const parts: Array<string | JSX.Element> = [];
  let cursor = 0;
  ranges.forEach(([start, end], index) => {
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push(<mark key={`mark-${index}`}>{text.slice(start, end)}</mark>);
    cursor = end;
  });
  if (cursor < text.length) parts.push(text.slice(cursor));
  return <>{parts}</>;
}

interface MentionMenuProps {
  menuRef: RefObject<HTMLDivElement>;
  groups: MentionGroupView[];
  expanded: boolean;
  drilldownTitle: string;
  query: string;
  loading: boolean;
  incomplete: boolean;
  emptyText: string;
  activeIndex: number;
  onHover: (index: number) => void;
  onPick: (item: MentionSuggestion) => void;
  onTitleClick: () => void;
}

export function MentionMenu({
  menuRef,
  groups,
  expanded,
  drilldownTitle,
  query,
  loading,
  incomplete,
  emptyText,
  activeIndex,
  onHover,
  onPick,
  onTitleClick,
}: MentionMenuProps) {
  const activeRef = useRef<HTMLButtonElement>(null);
  const allItems = groups.flatMap((group) => group.items);
  const indices = new Map(allItems.map((item, index) => [item, index]));

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  const renderBackHeader = () => (
    <div
      className="mention-group-title is-interactive is-back"
      role="button"
      aria-expanded="true"
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={() => onHover(-1)}
      onClick={onTitleClick}
    >
      <ChevronLeft size={14} className="mention-title-back" />
      <span className="mention-group-label">{drilldownTitle}</span>
    </div>
  );

  return (
    <div ref={menuRef} className="slash-menu mention-menu">
      <div className="mention-list" role="listbox">
        {loading ? (
          <>
            {expanded && renderBackHeader()}
            <div className="mention-empty">{t("搜索中…")}</div>
          </>
        ) : groups.length === 0 ? (
          <>
            {expanded && renderBackHeader()}
            <div className="mention-empty">{emptyText}</div>
          </>
        ) : (
          groups.map((group) => (
            <div className="mention-group" key={group.groupId}>
              {expanded ? (
                <div
                  className="mention-group-title is-interactive is-back"
                  role="button"
                  aria-expanded="true"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => onHover(-1)}
                  onClick={onTitleClick}
                >
                  <ChevronLeft size={14} className="mention-title-back" />
                  <span className="mention-group-label">{drilldownTitle}</span>
                </div>
              ) : (
                <div
                  className="mention-group-title is-interactive"
                  role="button"
                  aria-expanded="false"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => onHover(-1)}
                  onClick={onTitleClick}
                >
                  <span className="mention-group-label">
                    <Highlighted text={group.groupLabel} query={query} />
                  </span>
                  <ChevronRight size={14} className="mention-title-chevron" />
                </div>
              )}
              {group.items.map((item) => {
                const flatIndex = indices.get(item) ?? -1;
                const isActive = flatIndex >= 0 && flatIndex === activeIndex;
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    key={`${item.type}:${item.id}`}
                    ref={isActive ? activeRef : undefined}
                    className={`slash-row mention-row ${isActive ? "is-active" : ""}`}
                    title={item.relativePath}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => {
                      if (flatIndex >= 0) onHover(flatIndex);
                    }}
                    onClick={() => onPick(item)}
                  >
                    {item.type === "folder" ? (
                      <Folder size={15} className="slash-icon" />
                    ) : (
                      <FileText size={15} className="slash-icon" />
                    )}
                    <span className="mention-row-label">
                      <Highlighted text={item.label} query={query} />
                    </span>
                    {item.description && (
                      <span className="mention-row-desc">
                        <Highlighted text={item.description} query={query} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
      {!loading && groups.length > 0 && incomplete && (
        <div className="mention-incomplete">{t("工作区较大，未能搜索完，请输入更完整的名称")}</div>
      )}
    </div>
  );
}
