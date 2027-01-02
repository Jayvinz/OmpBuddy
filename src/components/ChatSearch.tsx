import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";
import { ChevronDown, ChevronUp, Search, X } from "lucide-react";
import type { Toast, UiMessage } from "../types";
import { t } from "../lib/i18n";
import { effectiveZoom } from "../lib/menu";
import { MODIFIER_SYMBOL } from "../lib/platform";

const HIT_HIGHLIGHT = "ompbuddy-chat-search-hit";
const CURRENT_HIGHLIGHT = "ompbuddy-chat-search-current";
const SEARCH_SCOPE_SELECTOR = "[data-chat-search-scope]";
const SEARCH_SKIP_SELECTOR =
  "img, .markdown-pre-mermaid, .katex, svg, [data-chat-search-skip], script, style, textarea, input";
const SEARCH_DEBOUNCE_MS = 150;
const SEARCH_MUTATION_DEBOUNCE_MS = 50;
const SCROLL_OFFSET = 60;

const BLOCK_TAGS: Record<string, true> = {
  ADDRESS: true,
  ARTICLE: true,
  ASIDE: true,
  BLOCKQUOTE: true,
  DD: true,
  DETAILS: true,
  DIALOG: true,
  DIV: true,
  DL: true,
  DT: true,
  FIELDSET: true,
  FIGCAPTION: true,
  FIGURE: true,
  FOOTER: true,
  FORM: true,
  H1: true,
  H2: true,
  H3: true,
  H4: true,
  H5: true,
  H6: true,
  HEADER: true,
  HR: true,
  LI: true,
  MAIN: true,
  NAV: true,
  OL: true,
  P: true,
  PRE: true,
  SECTION: true,
  SUMMARY: true,
  TABLE: true,
  TBODY: true,
  TD: true,
  TFOOT: true,
  TH: true,
  THEAD: true,
  TR: true,
  UL: true,
};

type HighlightRegistryLike = {
  set(name: string, highlight: Highlight): void;
  delete(name: string): void;
};

interface CachedMatches {
  matches: Range[][];
}

interface ChatSearchProps {
  messages: UiMessage[];
  sessionKey: string;
  containerRef: RefObject<HTMLDivElement | null>;
  scrollRef: RefObject<HTMLDivElement | null>;
  seed?: { keyword: string; nonce: number } | null;
  onNavigate: () => void;
  onToast?: (kind: Toast["kind"], message: string, title?: string) => void;
}

function getHighlightRegistry(): HighlightRegistryLike | null {
  // TypeScript's DOM lib types HighlightRegistry without set/delete.
  const cssWithHighlights = CSS as unknown as { highlights?: HighlightRegistryLike };
  return cssWithHighlights.highlights ?? null;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildSearchRegExp(keyword: string): RegExp {
  return new RegExp(escapeRegExp(keyword), "gi");
}

function isHiddenWithin(node: Element, root: Element, cache: Map<Element, boolean>): boolean {
  const chain: Element[] = [];
  let el: Element | null = node;
  let hidden = false;
  while (el && el !== root.parentElement) {
    const cached = cache.get(el);
    if (cached !== undefined) {
      hidden = cached;
      break;
    }
    chain.push(el);
    el = el.parentElement;
  }
  for (let index = chain.length - 1; index >= 0; index--) {
    const item = chain[index];
    let ownHidden = (item as HTMLElement).hidden || item.getAttribute("aria-hidden") === "true";
    if (!ownHidden) {
      const style = window.getComputedStyle(item);
      ownHidden = style.display === "none" || style.visibility === "hidden";
    }
    hidden = hidden || ownHidden;
    cache.set(item, hidden);
  }
  return hidden;
}

function blockContext(node: Element, scope: Element): Element | null {
  let el: Element | null = node;
  while (el && el !== scope.parentElement) {
    if (BLOCK_TAGS[el.tagName] === true) return el;
    el = el.parentElement;
  }
  return scope;
}

function collectMatchesInScope(
  scope: Element,
  root: Element,
  regex: RegExp,
  hiddenCache: Map<Element, boolean>,
): Range[][] {
  const entries: { node: Text; start: number; end: number }[] = [];
  let combined = "";
  let previousBlock: Element | null = null;
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const parent = node.parentElement;
    const text = node.nodeValue ?? "";
    if (parent && text && !parent.closest(SEARCH_SKIP_SELECTOR) && !isHiddenWithin(parent, root, hiddenCache)) {
      const block = blockContext(parent, scope);
      if (combined.length > 0 && block !== previousBlock) combined += "\n";
      const start = combined.length;
      combined += text;
      entries.push({ node: node as Text, start, end: combined.length });
      previousBlock = block;
    }
    node = walker.nextNode();
  }
  if (!combined) return [];

  const matches: Range[][] = [];
  regex.lastIndex = 0;
  let match = regex.exec(combined);
  while (match) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
    } else {
      const start = match.index;
      const end = start + match[0].length;
      const matchRanges: Range[] = [];
      for (const entry of entries) {
        if (entry.end <= start) continue;
        if (entry.start >= end) break;
        const localStart = Math.max(start, entry.start) - entry.start;
        const localEnd = Math.min(end, entry.end) - entry.start;
        if (localEnd > localStart) {
          const range = document.createRange();
          range.setStart(entry.node, localStart);
          range.setEnd(entry.node, localEnd);
          matchRanges.push(range);
        }
      }
      if (matchRanges.length > 0) matches.push(matchRanges);
    }
    match = regex.exec(combined);
  }
  return matches;
}

function clearSearchHighlights(): void {
  const registry = getHighlightRegistry();
  if (!registry) return;
  registry.delete(HIT_HIGHLIGHT);
  registry.delete(CURRENT_HIGHLIGHT);
}

function applySearchHighlights(matches: Range[][], currentIndex: number): void {
  const registry = getHighlightRegistry();
  if (!registry) return;
  if (matches.length === 0) {
    clearSearchHighlights();
    return;
  }
  const activeIndex = Math.min(Math.max(currentIndex, 0), matches.length - 1);
  const otherRanges: Range[] = [];
  for (let index = 0; index < matches.length; index++) {
    if (index !== activeIndex) otherRanges.push(...matches[index]);
  }
  if (otherRanges.length > 0) registry.set(HIT_HIGHLIGHT, new Highlight(...otherRanges));
  else registry.delete(HIT_HIGHLIGHT);
  const currentHighlight = new Highlight(...matches[activeIndex]);
  currentHighlight.priority = 1;
  registry.set(CURRENT_HIGHLIGHT, currentHighlight);
}

function scrollRangeIntoView(range: Range, scroller: HTMLElement | null): void {
  const rect = range.getBoundingClientRect();
  if (scroller) {
    const scrollerRect = scroller.getBoundingClientRect();
    const zoom = effectiveZoom(scroller);
    const top = scroller.scrollTop + (rect.top - scrollerRect.top) / zoom - SCROLL_OFFSET;
    scroller.scrollTo({ top: Math.max(0, top), behavior: "instant" });
    return;
  }
  window.scrollTo({ top: Math.max(0, rect.top + window.scrollY - SCROLL_OFFSET), behavior: "instant" });
}

export function ChatSearch({
  messages,
  sessionKey,
  containerRef,
  scrollRef,
  seed,
  onNavigate,
  onToast,
}: ChatSearchProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [keyword, setKeyword] = useState("");
  const [matchCount, setMatchCount] = useState(0);
  const [currentIndex, setCurrentIndex] = useState(0);

  const inputRef = useRef<HTMLInputElement>(null);
  const queryRef = useRef("");
  const openRef = useRef(false);
  const keywordRef = useRef("");
  const matchesRef = useRef<Range[][]>([]);
  const currentIndexRef = useRef(0);
  const lastKeywordRef = useRef("");
  const cacheRef = useRef(new WeakMap<Element, CachedMatches>());
  const dirtyRef = useRef(new Set<Element>());
  const reindexTimerRef = useRef<number | null>(null);
  const appliedSeedRef = useRef<number | null>(null);
  const seedPendingRef = useRef(false);
  const seedKeywordRef = useRef("");

  openRef.current = open;
  queryRef.current = query;
  keywordRef.current = keyword;

  const runReindex = useCallback(() => {
    const root = containerRef.current;
    const activeKeyword = openRef.current ? keywordRef.current : "";
    const keywordChanged = lastKeywordRef.current !== activeKeyword;

    if (keywordChanged) {
      cacheRef.current = new WeakMap();
      dirtyRef.current.clear();
      lastKeywordRef.current = activeKeyword;
      currentIndexRef.current = 0;
      setCurrentIndex(0);
    }

    if (!root || activeKeyword.trim().length === 0) {
      matchesRef.current = [];
      setMatchCount(0);
      clearSearchHighlights();
      return;
    }

    const regex = buildSearchRegExp(activeKeyword);
    const allMatches: Range[][] = [];
    const hiddenCache = new Map<Element, boolean>();
    const scopes = root.querySelectorAll(SEARCH_SCOPE_SELECTOR);
    const cache = cacheRef.current;
    for (const scope of scopes) {
      const cached = cache.get(scope);
      if (cached && !dirtyRef.current.has(scope)) {
        allMatches.push(...cached.matches);
        continue;
      }
      const matches = collectMatchesInScope(scope, root, regex, hiddenCache);
      cache.set(scope, { matches });
      allMatches.push(...matches);
      dirtyRef.current.delete(scope);
    }
    dirtyRef.current.clear();

    matchesRef.current = allMatches;
    setMatchCount(allMatches.length);
    if (allMatches.length === 0) {
      currentIndexRef.current = 0;
      setCurrentIndex(0);
    } else if (currentIndexRef.current >= allMatches.length) {
      currentIndexRef.current = allMatches.length - 1;
      setCurrentIndex(currentIndexRef.current);
    }
    applySearchHighlights(allMatches, currentIndexRef.current);
    const seedPending = seedPendingRef.current && keywordRef.current === seedKeywordRef.current;
    if ((keywordChanged || seedPending) && allMatches.length > 0) {
      seedPendingRef.current = false;
      onNavigate();
      scrollRangeIntoView(allMatches[0][0], scrollRef.current);
    }
  }, [containerRef, onNavigate, scrollRef]);

  const scheduleReindex = useCallback(
    (delayMs = 0) => {
      if (reindexTimerRef.current !== null) return;
      reindexTimerRef.current = window.setTimeout(() => {
        reindexTimerRef.current = null;
        runReindex();
      }, delayMs);
    },
    [runReindex],
  );

  const closeSearch = useCallback(() => {
    openRef.current = false;
    queryRef.current = "";
    keywordRef.current = "";
    matchesRef.current = [];
    currentIndexRef.current = 0;
    lastKeywordRef.current = "";
    seedPendingRef.current = false;
    cacheRef.current = new WeakMap();
    dirtyRef.current.clear();
    setOpen(false);
    setQuery("");
    setKeyword("");
    setMatchCount(0);
    setCurrentIndex(0);
    clearSearchHighlights();
  }, []);

  const openSearch = useCallback(() => {
    openRef.current = true;
    queryRef.current = "";
    setOpen(true);
    setQuery("");
    setKeyword("");
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setKeyword(query), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  useEffect(() => {
    scheduleReindex();
  }, [messages, keyword, open, scheduleReindex]);

  useEffect(() => {
    if (!open) return;
    const root = containerRef.current;
    if (!root) return;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const target = record.target.nodeType === Node.ELEMENT_NODE ? (record.target as Element) : record.target.parentElement;
        const scope = target?.closest(SEARCH_SCOPE_SELECTOR);
        if (scope) dirtyRef.current.add(scope);
      }
      scheduleReindex(SEARCH_MUTATION_DEBOUNCE_MS);
    });
    observer.observe(root, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [open, containerRef, scheduleReindex]);

  useEffect(() => {
    return () => {
      if (reindexTimerRef.current !== null) {
        window.clearTimeout(reindexTimerRef.current);
        reindexTimerRef.current = null;
      }
      clearSearchHighlights();
    };
  }, []);

  useEffect(() => {
    closeSearch();
  }, [sessionKey, closeSearch]);

  useEffect(() => {
    if (!seed || !seed.keyword.trim()) return;
    if (appliedSeedRef.current === seed.nonce) return;
    appliedSeedRef.current = seed.nonce;
    openRef.current = true;
    queryRef.current = seed.keyword;
    keywordRef.current = seed.keyword;
    seedKeywordRef.current = seed.keyword;
    seedPendingRef.current = true;
    setOpen(true);
    setQuery(seed.keyword);
    setKeyword(seed.keyword);
  }, [seed]);

  const applyQueryNow = useCallback(() => {
    const next = queryRef.current;
    if (next === keywordRef.current) return;
    keywordRef.current = next;
    setKeyword(next);
    runReindex();
  }, [runReindex]);

  const navigate = useCallback(
    (delta: number) => {
      applyQueryNow();
      const matches = matchesRef.current;
      if (matches.length === 0) return;
      const next = (((currentIndexRef.current + delta) % matches.length) + matches.length) % matches.length;
      currentIndexRef.current = next;
      setCurrentIndex(next);
      applySearchHighlights(matches, next);
      onNavigate();
      scrollRangeIntoView(matches[next][0], scrollRef.current);
    },
    [applyQueryNow, onNavigate, scrollRef],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const modifier = (event.ctrlKey || event.metaKey) && !event.altKey;
      const key = event.key.toLowerCase();
      const modalOpen = !!document.querySelector(".modal-overlay, .dialog-overlay");
      if (modifier && key === "f") {
        if (modalOpen) return;
        event.preventDefault();
        if (openRef.current) closeSearch();
        else openSearch();
        return;
      }
      if (openRef.current && event.key === "Escape") {
        if (modalOpen) return;
        event.preventDefault();
        closeSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeSearch, openSearch]);

  const onInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      applyQueryNow();
      if (matchesRef.current.length === 0) {
        if (query.trim().length > 0) onToast?.("info", t("未找到匹配内容"));
        return;
      }
      navigate(event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeSearch();
    }
  };

  if (!open) {
    return (
      <button
        type="button"
        className="header-icon-btn"
        title={`${t("对话内搜索")} (${MODIFIER_SYMBOL}F)`}
        aria-label={t("对话内搜索")}
        onClick={openSearch}
      >
        <Search size={17} />
      </button>
    );
  }

  const showCount = keyword.trim().length > 0;

  return (
    <div className="chat-search" role="search">
      <span className="chat-search__icon" aria-hidden="true">
        <Search size={15} />
      </span>
      <input
        ref={inputRef}
        className="chat-search__input"
        type="text"
        value={query}
        placeholder={t("搜索对话内容")}
        spellCheck={false}
        aria-label={t("搜索对话内容")}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onInputKeyDown}
      />
      {showCount && (
        <span className="chat-search__counter" aria-live="polite">
          {matchCount === 0 ? 0 : currentIndex + 1}/{matchCount}
        </span>
      )}
      <button
        type="button"
        className="chat-search__nav"
        title={t("上一个（Shift+Enter）")}
        aria-label={t("上一个（Shift+Enter）")}
        disabled={query.trim().length === 0 || (query === keyword && matchCount === 0)}
        onClick={() => navigate(-1)}
      >
        <ChevronUp size={14} />
      </button>
      <button
        type="button"
        className="chat-search__nav"
        title={t("下一个（Enter）")}
        aria-label={t("下一个（Enter）")}
        disabled={query.trim().length === 0 || (query === keyword && matchCount === 0)}
        onClick={() => navigate(1)}
      >
        <ChevronDown size={14} />
      </button>
      <button
        type="button"
        className="chat-search__close"
        title={t("关闭搜索（Esc）")}
        aria-label={t("关闭搜索（Esc）")}
        onClick={closeSearch}
      >
        <X size={14} />
      </button>
    </div>
  );
}
