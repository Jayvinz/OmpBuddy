import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Eraser,
  ExternalLink,
  Globe,
  Loader2,
  Minus,
  Plus,
  RotateCw,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { api, unwrap } from "../../bridge";
import type { Toast } from "../../types";
import type { WebviewElement } from "../../webview";
import { t } from "../../lib/i18n";

interface BrowserTabProps {
  initialUrl: string;
  active: boolean;
  onUpdateTab: (patch: { url?: string; title?: string }) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

function sanitizeBrowserUrl(raw: string): string {
  const value = String(raw ?? "").trim();
  if (!value || value === "about:blank") return "about:blank";
  return /^https?:\/\//i.test(value) ? value : "about:blank";
}

function browserErrorHint(code?: number, description?: string): string {
  switch (code) {
    case -102:
      return t("连接被拒绝：目标地址没有服务在监听（{code}）", { code: "-102" });
    case -105:
      return t("无法解析域名：请检查网址拼写（{code}）", { code: "-105" });
    case -106:
      return t("网络未连接：请检查网络设置（{code}）", { code: "-106" });
    case -7:
      return t("连接超时：目标站点无响应（{code}）", { code: "-7" });
    case -312:
      return t("该端口被浏览器安全策略拦截，无法访问（{code}）", { code: "-312" });
    default:
      return t("页面加载失败（{code}）", { code: String(code ?? description ?? "unknown") });
  }
}

function normalizeAddress(raw: string): string {
  const value = raw.trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/.*)?$/i.test(value)) return `http://${value}`;
  if (!/\s/.test(value) && /^[^/]+\.[^/]+/.test(value)) return `https://${value}`;
  return `https://www.bing.com/search?q=${encodeURIComponent(value)}`;
}

export function BrowserTab({ initialUrl, active, onUpdateTab, onToast }: BrowserTabProps) {
  const webviewRef = useRef<WebviewElement | null>(null);
  const initialUrlRef = useRef(sanitizeBrowserUrl(initialUrl));
  const [url, setUrl] = useState(initialUrlRef.current);
  const [input, setInput] = useState(initialUrlRef.current === "about:blank" ? "" : initialUrlRef.current);
  const [title, setTitle] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [canBack, setCanBack] = useState(false);
  const [canForward, setCanForward] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState("");
  const [findMatches, setFindMatches] = useState(0);
  const [findIndex, setFindIndex] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [startPage, setStartPage] = useState(initialUrlRef.current === "about:blank");
  const webContentsIdRef = useRef<number | null>(null);
  const onUpdateTabRef = useRef(onUpdateTab);
  onUpdateTabRef.current = onUpdateTab;

  const webContentsId = useCallback((): number | null => {
    if (webContentsIdRef.current !== null) return webContentsIdRef.current;
    try {
      const id = webviewRef.current?.getWebContentsId();
      if (typeof id === "number") {
        webContentsIdRef.current = id;
        return id;
      }
    } catch {
      /* not attached yet */
    }
    return null;
  }, []);

  const syncNav = useCallback(() => {
    const webview = webviewRef.current;
    if (!webview) return;
    try {
      setCanBack(webview.canGoBack());
      setCanForward(webview.canGoForward());
    } catch {
      /* not attached */
    }
  }, []);

  useEffect(() => {
    const webview = webviewRef.current;
    if (!webview) return;
    const onStart = () => {
      setLoading(true);
      setError("");
    };
    const onStop = () => {
      setLoading(false);
      syncNav();
      try {
        const rawUrl = webview.getURL();
        if (rawUrl && rawUrl !== "about:blank") {
          const nextUrl = sanitizeBrowserUrl(rawUrl);
          setUrl(nextUrl);
          setInput(nextUrl === "about:blank" ? "" : nextUrl);
          setStartPage(nextUrl === "about:blank");
          if (/^https?:\/\//i.test(rawUrl)) onUpdateTabRef.current({ url: nextUrl });
        }
      } catch {
        /* ignore */
      }
    };
    const onNavigate = (event: Event) => {
      const rawUrl = (event as Event & { url?: string }).url;
      if (!rawUrl) return;
      const nextUrl = sanitizeBrowserUrl(rawUrl);
      setUrl(nextUrl);
      setInput(nextUrl === "about:blank" ? "" : nextUrl);
      setStartPage(nextUrl === "about:blank");
      if (/^https?:\/\//i.test(rawUrl)) onUpdateTabRef.current({ url: nextUrl });
      else {
        try {
          webview.stop();
        } catch {
          /* ignore */
        }
      }
    };
    const onTitle = (event: Event) => {
      const nextTitle = (event as Event & { title?: string }).title || "";
      setTitle(nextTitle);
      if (nextTitle) onUpdateTabRef.current({ title: nextTitle });
    };
    const onFail = (event: Event) => {
      const detail = event as Event & { errorCode?: number; errorDescription?: string; isMainFrame?: boolean };
      if (detail.isMainFrame === false) return;
      if (detail.errorCode === -3 || detail.errorCode === 0) return;
      setLoading(false);
      setError(browserErrorHint(detail.errorCode, detail.errorDescription));
    };
    const onAttach = () => {
      try {
        webContentsIdRef.current = webview.getWebContentsId();
      } catch {
        /* ignore */
      }
    };
    webview.addEventListener("did-start-loading", onStart);
    webview.addEventListener("did-stop-loading", onStop);
    webview.addEventListener("did-navigate", onNavigate);
    webview.addEventListener("did-navigate-in-page", onNavigate);
    webview.addEventListener("page-title-updated", onTitle);
    webview.addEventListener("did-fail-load", onFail);
    webview.addEventListener("dom-ready", onAttach);
    webview.setAttribute("allowpopups", "");
    webview.setAttribute("partition", "persist:ompbuddy-browser");
    webview.src = initialUrlRef.current || "about:blank";
    return () => {
      webview.removeEventListener("did-start-loading", onStart);
      webview.removeEventListener("did-stop-loading", onStop);
      webview.removeEventListener("did-navigate", onNavigate);
      webview.removeEventListener("did-navigate-in-page", onNavigate);
      webview.removeEventListener("page-title-updated", onTitle);
      webview.removeEventListener("did-fail-load", onFail);
      webview.removeEventListener("dom-ready", onAttach);
    };
  }, [syncNav]);

  useEffect(() => {
    const off = api.onBrowserFindResult((payload) => {
      const id = webContentsId();
      if (id === null || payload.webContentsId !== id) return;
      setFindMatches(payload.matches);
      setFindIndex(payload.activeMatchOrdinal);
    });
    return off;
  }, [webContentsId]);

  useEffect(() => {
    if (!active) return;
    const webview = webviewRef.current;
    if (!webview) return;
    const frame = requestAnimationFrame(() => {
      try {
        if (!startPage) webview.focus();
      } catch {
        /* ignore */
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [active, startPage]);

  const go = (raw: string) => {
    const target = normalizeAddress(raw);
    if (!target) return;
    const webview = webviewRef.current;
    if (!webview) return;
    setError("");
    setStartPage(false);
    setUrl(target);
    setInput(target);
    onUpdateTab({ url: target });
    const reportLoadError = (err: unknown) => {
      const raw = err instanceof Error ? err.message : String(err);
      const codeMatch = /(ERR_[A-Z0-9_]+)\s*\((-?\d+)\)/.exec(raw);
      if (codeMatch) {
        setError(browserErrorHint(Number(codeMatch[2]), codeMatch[1]));
        return;
      }
      setError(raw.replace(/^Error invoking remote method '[^']+':\s*(Error:\s*)?/i, ""));
    };
    try {
      void webview.loadURL(target).catch(reportLoadError);
    } catch (err) {
      reportLoadError(err);
    }
  };

  const back = () => {
    try {
      webviewRef.current?.goBack();
    } catch {
      /* ignore */
    }
  };
  const forward = () => {
    try {
      webviewRef.current?.goForward();
    } catch {
      /* ignore */
    }
  };
  const reload = () => {
    try {
      if (loading) webviewRef.current?.stop();
      else webviewRef.current?.reload();
    } catch {
      /* ignore */
    }
  };
  const openExternal = () => {
    if (/^https?:\/\//i.test(url)) void api.openExternal(url);
    else onToast("warning", t("当前没有可打开的链接"), t("浏览器"));
  };
  const copyLink = async () => {
    if (!url || url === "about:blank") return;
    try {
      await api.writeClipboard(url);
      onToast("success", t("已复制链接"), t("浏览器"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };
  const changeZoom = (next: number) => {
    const value = Math.max(0.25, Math.min(3, Math.round(next * 100) / 100));
    setZoom(value);
    const id = webContentsId();
    if (id !== null) void api.browserZoom(id, value).catch(() => undefined);
  };
  const runFind = (forward: boolean, findNext: boolean) => {
    const id = webContentsId();
    if (id === null || !findText.trim()) return;
    void api
      .browserFind(id, findText, { forward, findNext, matchCase: false })
      .catch((err) => onToast("error", err instanceof Error ? err.message : String(err), t("页内查找")));
  };
  const closeFind = () => {
    setFindOpen(false);
    setFindText("");
    setFindMatches(0);
    setFindIndex(0);
    const id = webContentsId();
    if (id !== null) void api.browserStopFind(id).catch(() => undefined);
  };
  const clearData = async () => {
    setMenuOpen(false);
    try {
      await unwrap(api.browserClearData());
      onToast("success", t("已清除 Cookie 与缓存"), t("浏览器"));
      try {
        webviewRef.current?.reload();
      } catch {
        /* ignore */
      }
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("清除数据失败"));
    }
  };
  const capture = async () => {
    setMenuOpen(false);
    const id = webContentsId();
    if (id === null) {
      onToast("warning", t("页面尚未加载"), t("截图"));
      return;
    }
    try {
      await unwrap(api.browserCapture(id));
      onToast("success", t("截图已复制到剪贴板"), t("浏览器"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("截图失败"));
    }
  };

  return (
    <div className="rp-browser">
      <div className="rp-browser-toolbar">
        <button type="button" className="rp-icon-btn" title={t("后退")} disabled={!canBack} onClick={back}>
          <ArrowLeft size={15} />
        </button>
        <button type="button" className="rp-icon-btn" title={t("前进")} disabled={!canForward} onClick={forward}>
          <ArrowRight size={15} />
        </button>
        <button type="button" className="rp-icon-btn" title={loading ? t("停止") : t("刷新")} onClick={reload}>
          {loading ? <X size={15} /> : <RotateCw size={15} />}
        </button>
        <form
          className="rp-address-form"
          onSubmit={(event) => {
            event.preventDefault();
            go(input);
          }}
        >
          <Globe size={14} className="rp-address-icon" />
          <input
            className="rp-address-input"
            value={input}
            placeholder={t("搜索或输入网址")}
            onChange={(event) => setInput(event.target.value)}
            spellCheck={false}
          />
          {input && (
            <button
              type="button"
              className="rp-address-clear"
              title={t("清空")}
              onClick={() => {
                setInput("");
                webviewRef.current?.focus();
              }}
            >
              <X size={13} />
            </button>
          )}
        </form>
        <button type="button" className="rp-icon-btn" title={t("在系统浏览器打开")} onClick={openExternal}>
          <ExternalLink size={15} />
        </button>
        <div className="rp-browser-menu-wrap">
          <button type="button" className="rp-icon-btn" title={t("更多操作")} onClick={() => setMenuOpen((value) => !value)}>
            <span className="rp-more-dots">⋯</span>
          </button>
          {menuOpen && (
            <div className="rp-menu" onMouseLeave={() => setMenuOpen(false)}>
              <button type="button" onClick={() => void copyLink()}>
                {t("复制链接")}</button>
              <button type="button" onClick={() => setFindOpen(true)}>
                <Search size={13} /> {t("页内查找")}</button>
              <button type="button" onClick={() => changeZoom(zoom - 0.1)}>
                <ZoomOut size={13} /> {t("缩小")}</button>
              <button type="button" onClick={() => changeZoom(zoom + 0.1)}>
                <ZoomIn size={13} /> {t("放大")}</button>
              <button type="button" onClick={() => changeZoom(1)}>
                <Minus size={13} /> {t("重置缩放")}</button>
              <button type="button" onClick={() => void capture()}>
                <Camera size={13} /> {t("截图到剪贴板")}</button>
              <button type="button" onClick={() => void clearData()}>
                <Eraser size={13} /> {t("清除 Cookie 与缓存")}</button>
            </div>
          )}
        </div>
      </div>
      {findOpen && (
        <div className="rp-find-bar">
          <input
            autoFocus
            value={findText}
            placeholder={t("在页面中查找")}
            onChange={(event) => {
              setFindText(event.target.value);
              if (!event.target.value) {
                setFindMatches(0);
                setFindIndex(0);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                runFind(!event.shiftKey, true);
              } else if (event.key === "Escape") {
                closeFind();
              }
            }}
          />
          <span className="rp-find-count">
            {findMatches > 0 ? `${findIndex}/${findMatches}` : findText ? "0/0" : ""}
          </span>
          <button type="button" className="rp-icon-btn" title={t("上一个")} onClick={() => runFind(false, true)}>
            <Plus size={13} style={{ transform: "rotate(45deg)" }} />
          </button>
          <button type="button" className="rp-icon-btn" title={t("下一个")} onClick={() => runFind(true, true)}>
            <Plus size={13} />
          </button>
          <button type="button" className="rp-icon-btn" title={t("关闭查找")} onClick={closeFind}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="rp-browser-body">
        <webview
          ref={webviewRef}
          className="rp-webview"
          partition="persist:ompbuddy-browser"
          allowpopups={true}
        />
        {startPage && !error && (
          <div className="rp-browser-start">
            <div className="rp-browser-start-title">{t("浏览器")}</div>
            <div className="rp-browser-start-hint">{t("输入网址或搜索内容，在应用内打开页面")}</div>
            <form
              className="rp-browser-start-form"
              onSubmit={(event) => {
                event.preventDefault();
                go(input);
              }}
            >
              <input
                autoFocus
                value={input}
                placeholder={t("搜索或输入网址")}
                onChange={(event) => setInput(event.target.value)}
              />
              <button type="submit" className="rp-small-btn is-primary">
                {t("前往")}</button>
            </form>
          </div>
        )}
        {error && (
          <div className="rp-browser-error">
            <div className="rp-browser-error-title">{t("无法访问此页面")}</div>
            <div className="rp-browser-error-detail">{error}</div>
            <div className="rp-browser-error-actions">
              <button type="button" className="rp-small-btn" onClick={reload}>
                {t("重试")}</button>
              <button type="button" className="rp-small-btn" onClick={openExternal}>
                {t("在系统浏览器打开")}</button>
            </div>
          </div>
        )}
        {loading && !error && !startPage && (
          <div className="rp-browser-loading">
            <Loader2 size={16} className="spin" />
          </div>
        )}
      </div>
    </div>
  );
}
