import { useEffect, useRef, useState, type RefObject } from "react";
import type { ISearchResultChangeEvent, SearchAddon } from "@xterm/addon-search";
import { CaseSensitive, ChevronDown, ChevronUp, Regex, X } from "lucide-react";
import {
  CLI_TERMINAL_SEARCH_DECORATIONS,
  formatSearchStatus,
  isValidRegex,
} from "../lib/cliTerminal";
import { t } from "../lib/i18n";

interface CliTerminalSearchProps {
  isOpen: boolean;
  searchAddonRef: RefObject<SearchAddon | null>;
  getSearchAddon: () => SearchAddon | null;
  onClose: () => void;
}

export function CliTerminalSearch({
  isOpen,
  searchAddonRef,
  getSearchAddon,
  onClose,
}: CliTerminalSearchProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hasSearchedRef = useRef(false);
  const prevOptionsRef = useRef({ caseSensitive: false, regex: false });
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const [results, setResults] = useState<ISearchResultChangeEvent | null>(null);

  const error = query && regex && !isValidRegex(query) ? t("正则无效") : null;
  const requestQuery = query && !error ? query : "";

  const clearSearch = () => {
    const addon = searchAddonRef.current;
    if (!addon || !hasSearchedRef.current) return;
    hasSearchedRef.current = false;
    try {
      addon.clearDecorations();
    } catch {
      /* addon may be disposed with the terminal */
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const addon = getSearchAddon();
    if (!addon) return;
    const subscription = addon.onDidChangeResults((event) => setResults(event));
    return () => subscription.dispose();
  }, [isOpen, getSearchAddon]);

  useEffect(() => {
    if (!isOpen) return;
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.select();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const addon = getSearchAddon();
    if (!addon) return;
    if (!requestQuery) {
      clearSearch();
      return;
    }
    const optionsChanged =
      prevOptionsRef.current.caseSensitive !== caseSensitive ||
      prevOptionsRef.current.regex !== regex;
    prevOptionsRef.current = { caseSensitive, regex };
    hasSearchedRef.current = true;
    try {
      if (optionsChanged) addon.clearDecorations();
      addon.findNext(requestQuery, {
        caseSensitive,
        regex,
        incremental: true,
        decorations: CLI_TERMINAL_SEARCH_DECORATIONS,
      });
    } catch {
      /* safeFind: pathological regexes must not break the terminal */
    }
  }, [isOpen, requestQuery, caseSensitive, regex, getSearchAddon]);

  useEffect(() => {
    if (isOpen) return;
    clearSearch();
  }, [isOpen]);

  useEffect(() => {
    return () => {
      const addon = searchAddonRef.current;
      if (!addon || !hasSearchedRef.current) return;
      hasSearchedRef.current = false;
      try {
        addon.clearDecorations();
      } catch {
        /* addon may be disposed with the terminal */
      }
    };
  }, [searchAddonRef]);

  const step = (direction: "next" | "previous") => {
    if (!requestQuery) return;
    const addon = searchAddonRef.current;
    if (!addon) return;
    try {
      const options = { caseSensitive, regex, decorations: CLI_TERMINAL_SEARCH_DECORATIONS };
      if (direction === "next") addon.findNext(requestQuery, options);
      else addon.findPrevious(requestQuery, options);
    } catch {
      /* safeFind */
    }
  };

  if (!isOpen) return null;

  const unavailable = !requestQuery || !results || results.resultCount === 0;
  const status = error ?? (requestQuery && results ? formatSearchStatus(results.resultIndex, results.resultCount) : "");

  return (
    <div
      className="cli-search"
      role="search"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div className="cli-search-bar">
        <div className="cli-search-row">
          <input
            ref={inputRef}
            className="cli-search-input"
            type="text"
            value={query}
            placeholder={t("搜索…")}
            aria-label={t("搜索终端")}
            aria-invalid={!!error}
            spellCheck={false}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              event.stopPropagation();
              step(event.shiftKey ? "previous" : "next");
            }}
          />
          <button
            type="button"
            className={`cli-search-btn ${caseSensitive ? "is-active" : ""}`}
            title={t("区分大小写")}
            aria-label={t("区分大小写")}
            aria-pressed={caseSensitive}
            onClick={() => setCaseSensitive((value) => !value)}
          >
            <CaseSensitive size={14} />
          </button>
          <button
            type="button"
            className={`cli-search-btn ${regex ? "is-active" : ""}`}
            title={t("正则表达式")}
            aria-label={t("正则表达式")}
            aria-pressed={regex}
            onClick={() => setRegex((value) => !value)}
          >
            <Regex size={14} />
          </button>
        </div>
        <div className="cli-search-row cli-search-status-row">
          <span className={`cli-search-status ${error ? "is-error" : ""}`} role="status" title={error ?? status}>
            {status}
          </span>
          <button
            type="button"
            className="cli-search-btn"
            title={t("上一个匹配")}
            aria-label={t("上一个匹配")}
            disabled={unavailable}
            onClick={() => step("previous")}
          >
            <ChevronUp size={14} />
          </button>
          <button
            type="button"
            className="cli-search-btn"
            title={t("下一个匹配")}
            aria-label={t("下一个匹配")}
            disabled={unavailable}
            onClick={() => step("next")}
          >
            <ChevronDown size={14} />
          </button>
          <span className="cli-search-sep" />
          <button type="button" className="cli-search-btn" title={t("关闭搜索")} aria-label={t("关闭搜索")} onClick={onClose}>
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
