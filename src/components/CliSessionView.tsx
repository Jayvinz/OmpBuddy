import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { AlertCircle, GitFork, Loader2, PanelRightOpen, RotateCw } from "lucide-react";
import { api, unwrap } from "../bridge";
import { readTerminalTheme, terminalFontFamily } from "../lib/terminalTheme";
import type { SessionMeta, SessionMode, Toast } from "../types";
import { ModeToggle } from "./ModeToggle";

export interface CliRuntimeState {
  id: string;
  sessionId: string;
  workspace: string;
  file?: string;
  exited: boolean;
  exitCode: number | null;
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

function CliTerminal({ runtimeId }: { runtimeId: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const term = new Terminal({
      convertEol: false,
      cursorBlink: true,
      fontFamily: terminalFontFamily(),
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: 5000,
      theme: readTerminalTheme(),
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    const safeFit = () => {
      try {
        fit.fit();
      } catch {
        /* hidden or zero-size container */
      }
    };
    requestAnimationFrame(() => {
      safeFit();
      void api.cliResize(runtimeId, term.cols, term.rows).catch(() => undefined);
      term.focus();
    });
    const resizeObserver = new ResizeObserver(() => safeFit());
    resizeObserver.observe(container);
    const dataDisposable = term.onData((data) => {
      void api.cliWrite(runtimeId, data).catch(() => undefined);
    });
    const resizeDisposable = term.onResize(({ cols, rows }) => {
      void api.cliResize(runtimeId, cols, rows).catch(() => undefined);
    });
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      if (event.ctrlKey && event.code === "KeyC" && (event.shiftKey || term.hasSelection())) {
        if (term.hasSelection()) void api.writeClipboard(term.getSelection());
        return false;
      }
      if (event.ctrlKey && !event.altKey && event.code === "KeyV") {
        void api
          .readClipboard()
          .then((result) => {
            if (result.ok && result.data) term.paste(result.data);
          })
          .catch(() => undefined);
        return false;
      }
      return true;
    });
    let disposed = false;
    let markedReady = false;
    const markReady = () => {
      if (markedReady || disposed) return;
      markedReady = true;
      setReady(true);
    };
    const renderDisposable = term.onRender(() => {
      if (markedReady) return;
      const buffer = term.buffer.active;
      const end = Math.min(buffer.length, buffer.viewportY + term.rows);
      for (let y = buffer.viewportY; y < end; y++) {
        const line = buffer.getLine(y);
        if (line && line.translateToString(true).trim().length > 0) {
          markReady();
          return;
        }
      }
    });
    const offData = api.onCliData((payload) => {
      if (payload.id !== runtimeId) return;
      term.write(payload.data);
    });
    void api
      .cliBuffer(runtimeId)
      .then((result) => {
        if (disposed || !result.ok || !result.data) return;
        term.write(result.data);
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      offData();
      resizeObserver.disconnect();
      dataDisposable.dispose();
      resizeDisposable.dispose();
      renderDisposable.dispose();
      term.dispose();
    };
  }, [runtimeId]);

  return (
    <div className="cli-terminal-wrap">
      <div ref={containerRef} className="cli-terminal-host" />
      {!ready && (
        <div className="cli-starting-overlay" role="status" aria-live="polite">
          <Loader2 size={18} className="spin" />
          <span>正在启动 CLI 终端…</span>
        </div>
      )}
    </div>
  );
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
              {title || "CLI 会话"}
            </div>
            {sessionMeta.worktree && (
              <span
                className="chat-branch-badge"
                title={`Worktree 分支：${sessionMeta.worktree.branch}（基于 ${sessionMeta.worktree.baseBranch}）`}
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
              title="右侧面板"
              onClick={onToggleRightPanel}
            >
              <PanelRightOpen size={17} />
            </button>
          </div>
        </header>

        <div className="cli-main">
          {runtime ? (
            <CliTerminal key={runtime.id} runtimeId={runtime.id} />
          ) : starting ? (
            <div className="cli-state">
              <Loader2 size={18} className="spin" />
              <span>正在启动 CLI 会话…</span>
            </div>
          ) : startError ? (
            <div className="cli-state">
              <AlertCircle size={22} />
              <div className="cli-state-title">CLI 会话启动失败</div>
              <div className="cli-state-detail">{startError}</div>
              <div className="cli-state-actions">
                <button type="button" className="ghost-btn" onClick={() => onToggleMode("chat")}>
                  切回对话模式
                </button>
                <button type="button" className="primary-btn" onClick={onRetry}>
                  <RotateCw size={14} /> 重试
                </button>
              </div>
            </div>
          ) : (
            <div className="cli-state">
              <span>CLI 会话尚未启动</span>
              <div className="cli-state-actions">
                <button type="button" className="primary-btn" onClick={onRetry}>
                  启动 CLI 会话
                </button>
              </div>
            </div>
          )}
          {runtime?.exited && (
            <div className="cli-state-overlay">
              <div className="cli-state-card">
                <div className="cli-state-title">CLI 会话已结束（退出码 {runtime.exitCode ?? "未知"}）</div>
                <div className="cli-state-actions">
                  <button type="button" className="ghost-btn" onClick={() => onToggleMode("chat")}>
                    切回对话模式
                  </button>
                  <button
                    type="button"
                    className="primary-btn"
                    disabled={modeBusy}
                    onClick={() => {
                      onRetry();
                      onToast("info", "正在重新启动 CLI 会话");
                    }}
                  >
                    <RotateCw size={14} /> 重新启动 CLI
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
