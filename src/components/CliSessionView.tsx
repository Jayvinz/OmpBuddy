import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import xtermPkg from "@xterm/xterm/package.json";
import "@xterm/xterm/css/xterm.css";
import { AlertCircle, GitFork, Loader2, PanelRightOpen, RotateCw } from "lucide-react";
import { api, unwrap } from "../bridge";
import {
  CLI_TERMINAL_FONT_SIZE,
  CLI_TERMINAL_FONT_SIZE_MAX,
  CLI_TERMINAL_FONT_SIZE_MIN,
  CLI_TERMINAL_IME_DEFER_MS,
  CLI_TERMINAL_OUTPUT_CHUNK_CHARS,
  CLI_TERMINAL_PASTE_CHUNK_MAX_BYTES,
  CLI_TERMINAL_PASTE_DIRECT_MAX_BYTES,
  CLI_TERMINAL_PASTE_MAX_BYTES,
  CLI_TERMINAL_PASTE_TIMEOUT_MS,
  CLI_TERMINAL_RESET_INPUT_MODES,
  buildCliTerminalOptions,
  buildOscColorReplies,
  chunkPasteText,
  isDecrqm2031,
  isMode2031Param,
  mode2031Reply,
  mode2031SequenceFor,
  parseOscColorQuerySlots,
  pendingAfterSeq,
  resolveCliKeyAction,
  utf8ByteLength,
} from "../lib/cliTerminal";
import {
  minimumContrastRatioForTheme,
  observeTerminalTheme,
  readTerminalTheme,
  terminalFontFamily,
  terminalThemesEqual,
} from "../lib/terminalTheme";
import type { SessionMeta, SessionMode, Toast } from "../types";
import { ModeToggle } from "./ModeToggle";
import { CliTerminalContextMenu } from "./CliTerminalContextMenu";
import { CliTerminalSearch } from "./CliTerminalSearch";
import { effectiveZoom } from "../lib/menu";
import { t } from "../lib/i18n";

export interface CliRuntimeState {
  id: string;
  sessionId: string;
  workspace: string;
  file?: string;
  exited: boolean;
  exitCode: number | null;
  signal?: number;
}

interface CliSessionViewProps {
  title: string;
  sessionMeta: SessionMeta;
  runtime: CliRuntimeState | null;
  starting: boolean;
  startError: string;
  modeBusy: boolean;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  onToggleMode: (mode: SessionMode) => void;
  onRetry: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

interface CliTerminalProps {
  runtimeId: string;
  sessionId: string;
  exited: boolean;
  modeBusy: boolean;
  onRetry: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

interface LinkTip {
  text: string;
  x: number;
  y: number;
}

function CliTerminal({
  runtimeId,
  sessionId,
  exited,
  modeBusy,
  onRetry,
  onToast,
}: CliTerminalProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const fitRef = useRef<() => void>(() => undefined);
  const sendCustomRef = useRef<(fn: () => void) => void>((fn) => fn());
  const exitedRef = useRef(exited);
  const onToastRef = useRef(onToast);
  const onRetryRef = useRef(onRetry);
  exitedRef.current = exited;
  onToastRef.current = onToast;
  onRetryRef.current = onRetry;

  const [ready, setReady] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [menuPoint, setMenuPoint] = useState<{ x: number; y: number } | null>(null);
  const [linkTip, setLinkTip] = useState<LinkTip | null>(null);
  const [linkTipPos, setLinkTipPos] = useState<{ left: number; top: number } | null>(null);
  const linkTipRef = useRef<HTMLDivElement>(null);
  const linkTipVisibleRef = useRef(false);
  const [fontSize, setFontSize] = useState(CLI_TERMINAL_FONT_SIZE);
  const [hasSelection, setHasSelection] = useState(false);

  const getSearchAddon = useCallback(() => {
    const term = termRef.current;
    if (!term) return null;
    if (!searchAddonRef.current) {
      const addon = new SearchAddon();
      term.loadAddon(addon);
      searchAddonRef.current = addon;
    }
    return searchAddonRef.current;
  }, []);

  const pasteFromClipboard = useCallback(async () => {
    try {
      const result = await api.readClipboard();
      if (!result.ok) {
        onToastRef.current("error", t("读取剪贴板失败"), "CLI");
        return;
      }
      const text = result.data;
      if (!text || exitedRef.current) return;
      if (utf8ByteLength(text) > CLI_TERMINAL_PASTE_MAX_BYTES) {
        onToastRef.current("warning", t("粘贴内容过大（上限 16 MB）"), "CLI");
        return;
      }
      sendCustomRef.current(() => {
        const term = termRef.current;
        if (term && !exitedRef.current) term.paste(text);
      });
    } catch {
      onToastRef.current("error", t("读取剪贴板失败"), "CLI");
    }
  }, []);

  const copySelection = useCallback(() => {
    const text = termRef.current?.getSelection();
    if (text) void api.writeClipboard(text).catch(() => undefined);
  }, []);

  const closeMenu = useCallback((focusTerminal: boolean) => {
    setMenuPoint(null);
    if (focusTerminal) termRef.current?.focus();
  }, []);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    termRef.current?.focus();
  }, []);

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    requestAnimationFrame(() => {
      const input = wrapRef.current?.querySelector<HTMLInputElement>(".cli-search-input");
      if (input) {
        input.focus();
        input.select();
      }
    });
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    const initial = readTerminalTheme();
    let currentTheme = initial;
    let appliedTheme = initial.theme;

    const openLink = (uri: string) => {
      let parsed: URL;
      try {
        parsed = new URL(uri);
      } catch {
        return;
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
      void api
        .openExternal(uri)
        .then((result) => {
          if (!result.ok) onToastRef.current("error", t("打开链接失败"), "CLI");
        })
        .catch(() => onToastRef.current("error", t("打开链接失败"), "CLI"));
    };
    const showLinkTip = (event: MouseEvent, text: string) => {
      linkTipVisibleRef.current = true;
      setLinkTip({ text, x: event.clientX, y: event.clientY });
    };
    const hideLinkTip = () => {
      if (!linkTipVisibleRef.current) return;
      linkTipVisibleRef.current = false;
      setLinkTip(null);
    };

    const term = new Terminal({
      ...buildCliTerminalOptions({
        theme: initial.theme,
        fontFamily: terminalFontFamily(),
        fontSize: CLI_TERMINAL_FONT_SIZE,
        minimumContrastRatio: minimumContrastRatioForTheme(initial.isDark),
      }),
      linkHandler: {
        activate: (_event, uri) => openLink(uri),
        hover: (event, text) => showLinkTip(event, text),
        leave: () => hideLinkTip(),
      },
    });
    termRef.current = term;
    term.open(host);
    const fit = new FitAddon();
    term.loadAddon(fit);
    const unicode11 = new Unicode11Addon();
    term.loadAddon(unicode11);
    term.unicode.activeVersion = "11";
    term.loadAddon(
      new WebLinksAddon((event, uri) => {
        event.preventDefault();
        openLink(uri);
      }, {
        hover: (event, text) => showLinkTip(event, text),
        leave: () => hideLinkTip(),
      }),
    );

    const safeFit = () => {
      if (disposed) return;
      if (host.clientWidth === 0 || host.clientHeight === 0) return;
      try {
        fit.fit();
      } catch {
        /* hidden or zero-size container */
      }
    };
    let fitRaf = 0;
    const scheduleFit = () => {
      if (fitRaf) return;
      fitRaf = requestAnimationFrame(() => {
        fitRaf = 0;
        safeFit();
      });
    };
    fitRef.current = scheduleFit;
    const resizeObserver = new ResizeObserver(() => scheduleFit());
    resizeObserver.observe(host);

    // ---- output write queue (ordered, at most one in-flight xterm.write) ----
    let writing = false;
    const outQueue: { data: string; done?: () => void }[] = [];
    const pump = () => {
      if (writing || disposed) return;
      const next = outQueue.shift();
      if (!next) return;
      writing = true;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        writing = false;
        try {
          next.done?.();
        } catch {
          /* replay completion must not wedge the queue */
        }
        pump();
      };
      try {
        term.write(next.data, finish);
      } catch {
        finish();
      }
    };
    const enqueueOutput = (data: string, done?: () => void) => {
      if (disposed || !data) {
        try {
          done?.();
        } catch {
          /* ignore */
        }
        return;
      }
      if (data.length <= CLI_TERMINAL_OUTPUT_CHUNK_CHARS) {
        outQueue.push({ data, done });
        pump();
        return;
      }
      let index = 0;
      while (index < data.length) {
        let end = Math.min(data.length, index + CLI_TERMINAL_OUTPUT_CHUNK_CHARS);
        if (end < data.length) {
          const last = data.charCodeAt(end - 1);
          if (last >= 0xd800 && last <= 0xdbff) end -= 1;
        }
        if (end <= index) end = Math.min(data.length, index + CLI_TERMINAL_OUTPUT_CHUNK_CHARS);
        const isLast = end >= data.length;
        outQueue.push({ data: data.slice(index, end), done: isLast ? done : undefined });
        index = end;
      }
      pump();
    };

    // ---- input write queue (serialized, chunked for large pastes) ----
    let inputChain: Promise<void> = Promise.resolve();
    const enqueueInput = (data: string) => {
      if (disposed || !data) return;
      inputChain = inputChain.then(async () => {
        if (disposed) return;
        if (utf8ByteLength(data) <= CLI_TERMINAL_PASTE_DIRECT_MAX_BYTES) {
          await api.cliWrite(runtimeId, data).catch(() => undefined);
          return;
        }
        const chunks = chunkPasteText(data, CLI_TERMINAL_PASTE_CHUNK_MAX_BYTES);
        const deadline = Date.now() + CLI_TERMINAL_PASTE_TIMEOUT_MS;
        for (const chunk of chunks) {
          if (disposed) return;
          if (Date.now() > deadline) {
            onToastRef.current("error", t("粘贴超时"), "CLI");
            return;
          }
          await api.cliWrite(runtimeId, chunk).catch(() => undefined);
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      });
    };

    // ---- IME composition tracking (defer custom sends only) ----
    let compositionCount = 0;
    const compositionWaiters: (() => void)[] = [];
    const onCompositionStart = () => {
      compositionCount += 1;
    };
    const onCompositionEnd = () => {
      compositionCount = Math.max(0, compositionCount - 1);
      if (compositionCount > 0) return;
      const waiters = compositionWaiters.splice(0);
      for (const waiter of waiters) waiter();
    };
    host.addEventListener("compositionstart", onCompositionStart);
    host.addEventListener("compositionend", onCompositionEnd);
    const sendCustom = (fn: () => void) => {
      if (disposed) return;
      if (compositionCount === 0) {
        fn();
        return;
      }
      let done = false;
      const run = () => {
        if (done || disposed) return;
        done = true;
        fn();
      };
      compositionWaiters.push(run);
      window.setTimeout(run, CLI_TERMINAL_IME_DEFER_MS);
    };
    sendCustomRef.current = sendCustom;

    // ---- IME candidate anchor ----
    let anchorRaf = 0;
    const anchorIme = () => {
      if (disposed) return;
      const screen = host.querySelector<HTMLElement>(".xterm-screen");
      const textarea = term.textarea;
      if (!screen || !textarea || term.cols <= 0 || term.rows <= 0) return;
      const rect = screen.getBoundingClientRect();
      const cellWidth = rect.width / term.cols;
      const cellHeight = rect.height / term.rows;
      if (!(cellWidth > 0) || !(cellHeight > 0)) return;
      const buffer = term.buffer.active;
      const row = Math.min(term.rows - 1, Math.max(0, buffer.cursorY));
      const col = Math.min(term.cols - 1, Math.max(0, buffer.cursorX));
      let left = col * cellWidth;
      const width = Number.parseFloat(textarea.style.width);
      if (Number.isFinite(width) && width > 0) {
        left = Math.max(0, Math.min(left, term.cols * cellWidth - width));
      }
      textarea.style.top = `${row * cellHeight}px`;
      textarea.style.left = `${left}px`;
      const view = host.querySelector<HTMLElement>(".composition-view");
      if (view) {
        view.style.top = `${row * cellHeight}px`;
        view.style.left = `${col * cellWidth}px`;
        view.style.height = `${cellHeight}px`;
        view.style.lineHeight = `${cellHeight}px`;
      }
    };
    const scheduleAnchor = () => {
      if (anchorRaf) return;
      anchorRaf = requestAnimationFrame(() => {
        anchorRaf = 0;
        anchorIme();
      });
    };
    host.addEventListener("compositionstart", scheduleAnchor);
    host.addEventListener("compositionupdate", scheduleAnchor);

    // ---- replay barrier + live output ----
    let replaying = true;
    let lastBufferSeq = 0;
    const pending: { data: string; seq: number }[] = [];
    const finishReplay = () => {
      if (!replaying) return;
      replaying = false;
      for (const item of pendingAfterSeq(pending.splice(0), lastBufferSeq)) {
        enqueueOutput(item.data);
      }
    };
    const offData = api.onCliData((payload) => {
      if (payload.id !== runtimeId) return;
      if (replaying) pending.push({ data: payload.data, seq: payload.seq });
      else if (payload.seq > lastBufferSeq) enqueueOutput(payload.data);
    });
    void api
      .cliBuffer(runtimeId)
      .then((result) => {
        if (disposed) return;
        const buffer = result.ok && result.data ? result.data : { data: "", seq: 0 };
        lastBufferSeq = buffer.seq;
        if (!buffer.data) {
          finishReplay();
          return;
        }
        enqueueOutput(buffer.data, finishReplay);
      })
      .catch(() => {
        if (!disposed) finishReplay();
      });

    // ---- terminal capability replies + mode 2031 ----
    let subscribed2031 = false;
    const sendProtocol = (data: string) => enqueueInput(data);
    const oscDisposables = ([10, 11, 12] as const).map((slot) =>
      term.parser.registerOscHandler(slot, (body) => {
        const slots = parseOscColorQuerySlots(slot, body);
        if (!slots) return false;
        if (!replaying) {
          const replies = buildOscColorReplies(slots, currentTheme.theme);
          for (const reply of replies) sendProtocol(reply);
        }
        return true;
      }),
    );
    const decrqmDisposable = term.parser.registerCsiHandler(
      { prefix: "?", intermediates: "$", final: "p" },
      (params) => {
        if (!isDecrqm2031(params)) return false;
        if (!replaying) sendProtocol(mode2031Reply(subscribed2031));
        return true;
      },
    );
    const modeSetDisposable = term.parser.registerCsiHandler({ prefix: "?", final: "h" }, (params) => {
      if (isMode2031Param(params)) subscribed2031 = true;
      return false;
    });
    const modeResetDisposable = term.parser.registerCsiHandler({ prefix: "?", final: "l" }, (params) => {
      if (isMode2031Param(params)) subscribed2031 = false;
      return false;
    });
    const decstrDisposable = term.parser.registerCsiHandler({ intermediates: "!", final: "p" }, () => {
      subscribed2031 = false;
      return false;
    });
    const risDisposable = term.parser.registerEscHandler({ final: "c" }, () => {
      subscribed2031 = false;
      return false;
    });
    const xtversionDisposable = term.parser.registerCsiHandler({ prefix: ">", final: "q" }, () => {
      if (!replaying) sendProtocol(`\x1bP>|xterm.js(${xtermPkg.version})\x1b\\`);
      return true;
    });

    const stopThemeObserver = observeTerminalTheme((snapshot) => {
      if (disposed) return;
      const wasDark = currentTheme.isDark;
      currentTheme = snapshot;
      if (!terminalThemesEqual(appliedTheme, snapshot.theme)) {
        appliedTheme = snapshot.theme;
        term.options.theme = snapshot.theme;
      }
      const ratio = minimumContrastRatioForTheme(snapshot.isDark);
      if (term.options.minimumContrastRatio !== ratio) term.options.minimumContrastRatio = ratio;
      if (snapshot.isDark !== wasDark && subscribed2031 && !replaying) {
        sendProtocol(mode2031SequenceFor(snapshot.isDark));
      }
    });

    // ---- input events ----
    const dataDisposable = term.onData((data) => {
      if (exitedRef.current) return;
      enqueueInput(data);
    });
    const resizeDisposable = term.onResize(({ cols, rows }) => {
      void api.cliResize(runtimeId, cols, rows).catch(() => undefined);
    });
    const selectionDisposable = term.onSelectionChange(() => {
      if (!disposed) setHasSelection(term.hasSelection());
    });
    const writeParsedDisposable = term.onWriteParsed(() => hideLinkTip());
    const scrollDisposable = term.onScroll(() => hideLinkTip());
    const renderDisposable = term.onRender(() => {
      if (disposed) return;
      const buffer = term.buffer.active;
      const end = Math.min(buffer.length, buffer.viewportY + term.rows);
      for (let y = buffer.viewportY; y < end; y++) {
        const line = buffer.getLine(y);
        if (line && line.translateToString(true).trim().length > 0) {
          setReady(true);
          renderDisposable.dispose();
          return;
        }
      }
    });

    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      const action = resolveCliKeyAction(event, { hasSelection: term.hasSelection() });
      if (!action) return true;
      event.preventDefault();
      switch (action.type) {
        case "none":
          break;
        case "copy": {
          const text = term.getSelection();
          if (text) void api.writeClipboard(text).catch(() => undefined);
          break;
        }
        case "paste":
          if (!exitedRef.current) void pasteFromClipboard();
          break;
        case "selectAll":
          term.selectAll();
          break;
        case "search":
          openSearch();
          break;
        case "zoom":
          setFontSize((prev) =>
            action.zoom === "reset"
              ? CLI_TERMINAL_FONT_SIZE
              : action.zoom === "in"
                ? Math.min(CLI_TERMINAL_FONT_SIZE_MAX, prev + 1)
                : Math.max(CLI_TERMINAL_FONT_SIZE_MIN, prev - 1),
          );
          break;
        case "send":
          if (!exitedRef.current) sendCustom(() => enqueueInput(action.data));
          break;
      }
      return false;
    });

    term.options.disableStdin = exitedRef.current;
    requestAnimationFrame(() => {
      if (disposed) return;
      safeFit();
      void api.cliResize(runtimeId, term.cols, term.rows).catch(() => undefined);
      term.focus();
    });
    void document.fonts?.ready?.then(() => {
      if (disposed) return;
      safeFit();
    });

    return () => {
      disposed = true;
      sendCustomRef.current = (fn) => fn();
      fitRef.current = () => undefined;
      if (fitRaf) cancelAnimationFrame(fitRaf);
      if (anchorRaf) cancelAnimationFrame(anchorRaf);
      offData();
      stopThemeObserver();
      resizeObserver.disconnect();
      dataDisposable.dispose();
      resizeDisposable.dispose();
      selectionDisposable.dispose();
      writeParsedDisposable.dispose();
      scrollDisposable.dispose();
      renderDisposable.dispose();
      for (const disposable of oscDisposables) disposable.dispose();
      decrqmDisposable.dispose();
      modeSetDisposable.dispose();
      modeResetDisposable.dispose();
      decstrDisposable.dispose();
      risDisposable.dispose();
      xtversionDisposable.dispose();
      host.removeEventListener("compositionstart", onCompositionStart);
      host.removeEventListener("compositionend", onCompositionEnd);
      host.removeEventListener("compositionstart", scheduleAnchor);
      host.removeEventListener("compositionupdate", scheduleAnchor);
      termRef.current = null;
      searchAddonRef.current = null;
      try {
        term.dispose();
      } catch {
        /* already disposed */
      }
    };
  }, [runtimeId, pasteFromClipboard, openSearch]);

  useLayoutEffect(() => {
    if (!linkTip) {
      setLinkTipPos(null);
      return;
    }
    const wrap = wrapRef.current;
    const tip = linkTipRef.current;
    if (!wrap || !tip) return;
    const zoom = effectiveZoom(wrap);
    const wrapRect = wrap.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const relX = (linkTip.x - wrapRect.left) / zoom;
    const relY = (linkTip.y - wrapRect.top) / zoom;
    const tipWidth = tipRect.width / zoom;
    const tipHeight = tipRect.height / zoom;
    const left = Math.max(8, Math.min(relX - tipWidth / 2, wrapRect.width / zoom - tipWidth - 8));
    const above = relY - tipHeight - 8;
    const maxTop = Math.max(8, wrapRect.height / zoom - tipHeight - 8);
    const top = Math.max(8, Math.min(above >= 8 ? above : relY + 18, maxTop));
    setLinkTipPos((prev) => (prev && prev.left === left && prev.top === top ? prev : { left, top }));
  }, [linkTip]);

  useEffect(() => {
    exitedRef.current = exited;
    const term = termRef.current;
    if (term) term.options.disableStdin = exited;
    if (!exited) term?.focus();
  }, [exited]);

  useEffect(() => {
    const term = termRef.current;
    if (!term || term.options.fontSize === fontSize) return;
    term.options.fontSize = fontSize;
    fitRef.current();
  }, [fontSize]);

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    const host = hostRef.current;
    if (!host || !(event.target instanceof Node) || !host.contains(event.target)) return;
    event.preventDefault();
    setMenuPoint({ x: event.clientX, y: event.clientY });
  };

  return (
    <div ref={wrapRef} className="cli-terminal-wrap" onContextMenu={handleContextMenu}>
      <div ref={hostRef} className="cli-terminal-host" />
      {!ready && (
        <div className="cli-starting-overlay" role="status" aria-live="polite">
          <Loader2 size={18} className="spin" />
          <span>{t("正在启动 CLI 终端…")}</span>
        </div>
      )}
      {linkTip && (
        <div
          ref={linkTipRef}
          className="cli-link-tooltip"
          style={{
            left: linkTipPos?.left ?? 0,
            top: linkTipPos?.top ?? 0,
            visibility: linkTipPos ? "visible" : "hidden",
          }}
        >
          {linkTip.text}
        </div>
      )}
      <CliTerminalSearch
        isOpen={searchOpen}
        searchAddonRef={searchAddonRef}
        getSearchAddon={getSearchAddon}
        onClose={closeSearch}
      />
      {menuPoint && (
        <CliTerminalContextMenu
          x={menuPoint.x}
          y={menuPoint.y}
          canCopy={hasSelection}
          canRestart={!modeBusy}
          onCopy={copySelection}
          onPaste={() => void pasteFromClipboard()}
          onSelectAll={() => termRef.current?.selectAll()}
          onSearch={openSearch}
          onClearScreen={() => {
            termRef.current?.clear();
            void api.cliClearBuffer(runtimeId).catch(() => undefined);
          }}
          onResetTerminal={() => {
            termRef.current?.write(CLI_TERMINAL_RESET_INPUT_MODES);
          }}
          onCopySessionId={() => {
            void api.writeClipboard(sessionId).catch(() => undefined);
          }}
          onRestart={() => onRetryRef.current()}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}

function exitTitle(exitCode: number | null, signal?: number): string {
  if (exitCode === null) {
    return signal !== undefined ? t("CLI 会话已终止（信号 {signal}）", { signal: signal }) : t("CLI 会话已终止");
  }
  if (exitCode === 0) return t("CLI 会话已结束");
  return t("CLI 会话已结束（退出码 {exitCode}）", { exitCode: exitCode });
}

export function CliSessionView({
  title,
  sessionMeta,
  runtime,
  starting,
  startError,
  modeBusy,
  rightPanelOpen,
  onToggleRightPanel,
  onToggleMode,
  onRetry,
  onToast,
}: CliSessionViewProps) {
  return (
    <div className="chat-shell cli-shell">
      <div className="chat-primary">
        <header className="chat-header">
          <div className="chat-title-wrap">
            <div className="chat-title" title={title}>
              {title || t("CLI 会话")}
            </div>
            {sessionMeta.worktree && (
              <span
                className="chat-branch-badge"
                title={t("Worktree 分支：{branch}（基于 {baseBranch}）", { branch: sessionMeta.worktree.branch, baseBranch: sessionMeta.worktree.baseBranch })}
              >
                <GitFork size={13} />
                <span>{sessionMeta.worktree.branch.replace(/^workbuddy\//, "")}</span>
              </span>
            )}
          </div>
          <div className="chat-header-actions">
            <ModeToggle mode="cli" disabled={modeBusy || starting} onChange={onToggleMode} />
            <button
              type="button"
              className={`header-icon-btn ${rightPanelOpen ? "is-active" : ""}`}
              title={t("右侧面板")}
              onClick={onToggleRightPanel}
            >
              <PanelRightOpen size={17} />
            </button>
          </div>
        </header>

        <div className="cli-main">
          {runtime ? (
            <CliTerminal
              key={runtime.id}
              runtimeId={runtime.id}
              sessionId={runtime.sessionId}
              exited={runtime.exited}
              modeBusy={modeBusy}
              onRetry={onRetry}
              onToast={onToast}
            />
          ) : starting ? (
            <div className="cli-state">
              <Loader2 size={18} className="spin" />
              <span>{t("正在启动 CLI 会话…")}</span>
            </div>
          ) : startError ? (
            <div className="cli-state">
              <AlertCircle size={22} />
              <div className="cli-state-title">{t("CLI 会话启动失败")}</div>
              <div className="cli-state-detail">{startError}</div>
              <div className="cli-state-actions">
                <button type="button" className="ghost-btn" onClick={() => onToggleMode("chat")}>
                  {t("切回对话模式")}</button>
                <button type="button" className="primary-btn" onClick={onRetry}>
                  <RotateCw size={14} /> {t("重试")}</button>
              </div>
            </div>
          ) : (
            <div className="cli-state">
              <span>{t("CLI 会话尚未启动")}</span>
              <div className="cli-state-actions">
                <button type="button" className="primary-btn" onClick={onRetry}>
                  {t("启动 CLI 会话")}</button>
              </div>
            </div>
          )}
          {runtime?.exited && (
            <div className="cli-state-overlay">
              <div className="cli-state-card">
                <div className="cli-state-title">{exitTitle(runtime.exitCode, runtime.signal)}</div>
                <div className="cli-state-actions">
                  <button type="button" className="ghost-btn" onClick={() => onToggleMode("chat")}>
                    {t("切回对话模式")}</button>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={modeBusy}
                    onClick={() => {
                      onRetry();
                      onToast("info", t("正在重新启动 CLI 会话"));
                    }}
                  >
                    <RotateCw size={14} /> {t("重新启动 CLI")}</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
