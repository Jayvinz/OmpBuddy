import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Loader2, RotateCw } from "lucide-react";
import { api, unwrap } from "../../bridge";
import { observeTerminalTheme, readTerminalTheme, terminalFontFamily } from "../../lib/terminalTheme";
import type { Toast } from "../../types";
import { t } from "../../lib/i18n";

interface TerminalTabProps {
  workspace: string;
  termId: string;
  title: string;
  active: boolean;
  onTermChange: (termId: string, title: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

export function TerminalTab({ workspace, termId, title, active, onTermChange, onToast }: TerminalTabProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const termIdRef = useRef(termId);
  const prevTermIdRef = useRef(termId);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  const [exited, setExited] = useState<number | null>(null);
  const [restarting, setRestarting] = useState(false);

  useEffect(() => {
    termIdRef.current = termId;
    prevTermIdRef.current = termId;
  }, []);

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
      theme: readTerminalTheme().theme,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(container);
    termRef.current = term;
    fitRef.current = fit;
    const safeFit = () => {
      try {
        fit.fit();
      } catch {
        /* hidden or zero-size container */
      }
    };
    requestAnimationFrame(() => {
      safeFit();
      void api.terminalResize(termIdRef.current, term.cols, term.rows).catch(() => undefined);
    });
    const resizeObserver = new ResizeObserver(() => safeFit());
    resizeObserver.observe(container);
    const dataDisposable = term.onData((data) => {
      void api.terminalWrite(termIdRef.current, data).catch(() => undefined);
    });
    const resizeDisposable = term.onResize(({ cols, rows }) => {
      void api.terminalResize(termIdRef.current, cols, rows).catch(() => undefined);
    });
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== "keydown") return true;
      if (event.ctrlKey && !event.shiftKey && event.code === "KeyC" && term.hasSelection()) {
        void api.writeClipboard(term.getSelection());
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
    const offData = api.onTerminalData((payload) => {
      if (payload.id === termIdRef.current) term.write(payload.data);
    });
    const offExit = api.onTerminalExit((payload) => {
      if (payload.id === termIdRef.current) setExited(payload.exitCode);
    });
    const stopThemeObserver = observeTerminalTheme((snapshot) => {
      term.options.theme = snapshot.theme;
    });
    const currentId = termIdRef.current;
    void api
      .terminalBuffer(currentId)
      .then((result) => {
        if (result.ok && result.data && termIdRef.current === currentId) term.write(result.data);
      })
      .catch(() => undefined);
    return () => {
      offData();
      offExit();
      stopThemeObserver();
      resizeObserver.disconnect();
      dataDisposable.dispose();
      resizeDisposable.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      try {
        fitRef.current?.fit();
      } catch {
        /* ignore */
      }
      termRef.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  useEffect(() => {
    if (prevTermIdRef.current === termId) return;
    prevTermIdRef.current = termId;
    termIdRef.current = termId;
    termRef.current?.reset();
    setExited(null);
    void api
      .terminalBuffer(termId)
      .then((result) => {
        if (result.ok && result.data && termIdRef.current === termId) termRef.current?.write(result.data);
      })
      .catch(() => undefined);
    const frame = requestAnimationFrame(() => {
      try {
        fitRef.current?.fit();
      } catch {
        /* ignore */
      }
      const term = termRef.current;
      if (term) void api.terminalResize(termId, term.cols, term.rows).catch(() => undefined);
    });
    return () => cancelAnimationFrame(frame);
  }, [termId]);

  const restart = async () => {
    if (restarting) return;
    setRestarting(true);
    try {
      const term = termRef.current;
      const result = await unwrap(api.terminalCreate(workspaceRef.current, term?.cols ?? 80, term?.rows ?? 24));
      onTermChange(result.id, result.title || title);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("重启终端失败"));
    } finally {
      setRestarting(false);
    }
  };

  return (
    <div className="rp-terminal">
      <div className="rp-terminal-body">
        <div ref={containerRef} className="rp-terminal-xterm" />
        {exited !== null && (
          <div className="rp-terminal-exit">
            <span>{t("终端已结束（退出码")}{" "}{exited}{t("）")}</span>
            <button type="button" className="rp-small-btn" disabled={restarting} onClick={() => void restart()}>
              {restarting ? <Loader2 size={13} className="spin" /> : <RotateCw size={13} />}
              {t("重启")}</button>
          </div>
        )}
      </div>
    </div>
  );
}
