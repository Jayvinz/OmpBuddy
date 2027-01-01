import { clipboard, session, webContents } from "electron";
import { t } from "./i18n";

export const BROWSER_PARTITION = "persist:ompbuddy-browser";

export function isAllowedBrowserUrl(raw: string): boolean {
  const value = String(raw ?? "").trim();
  if (!value || value === "about:blank") return true;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Called from `will-attach-webview`: strip every capability the embedder should not be able to give a
 * remote page, force the shared browser partition, and reject non-http(s) sources.
 */
export function hardenWebview(webPreferences: Electron.WebPreferences, params: Record<string, string>): boolean {
  if (!isAllowedBrowserUrl(params.src ?? "about:blank")) return false;
  delete webPreferences.preload;
  webPreferences.nodeIntegration = false;
  webPreferences.nodeIntegrationInSubFrames = false;
  webPreferences.contextIsolation = true;
  webPreferences.sandbox = true;
  webPreferences.webSecurity = true;
  webPreferences.allowRunningInsecureContent = false;
  webPreferences.plugins = false;
  webPreferences.partition = BROWSER_PARTITION;
  params.partition = BROWSER_PARTITION;
  params.allowpopups = "true";
  return true;
}

export interface BrowserNotice {
  kind: "download-blocked" | "info";
  message: string;
}

export function setupBrowserSession(sendNotice: (notice: BrowserNotice) => void): void {
  const browserSession = session.fromPartition(BROWSER_PARTITION);
  browserSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  browserSession.setPermissionCheckHandler(() => false);
  browserSession.on("will-download", (event) => {
    event.preventDefault();
    sendNotice({ kind: "download-blocked", message: t("首版暂不支持在应用内下载文件，请在系统浏览器中打开链接") });
  });
}

export function attachBrowserGuest(guest: Electron.WebContents, send: (channel: string, payload: unknown) => void): void {
  guest.setWindowOpenHandler(({ url }) => {
    if (isAllowedBrowserUrl(url) && url !== "about:blank") {
      send("ompbuddy:browser:open-tab", { url });
    }
    return { action: "deny" };
  });
  guest.on("will-navigate", (event, url) => {
    if (!isAllowedBrowserUrl(url)) event.preventDefault();
  });
  guest.on("will-redirect", (event, url) => {
    if (!isAllowedBrowserUrl(url)) event.preventDefault();
  });
  guest.on("certificate-error", (event) => {
    event.preventDefault();
  });
  guest.on("found-in-page", (_event, result) => {
    send("ompbuddy:browser:find-result", {
      webContentsId: guest.id,
      requestId: result.requestId,
      activeMatchOrdinal: result.activeMatchOrdinal,
      matches: result.matches,
      finalUpdate: result.finalUpdate,
    });
  });
}

function requireBrowserGuest(webContentsId: number): Electron.WebContents {
  const guest = webContents.fromId(webContentsId);
  if (!guest || guest.isDestroyed()) throw new Error(t("浏览器页面已关闭"));
  if (guest.getType() !== "webview") throw new Error(t("目标不是浏览器页面"));
  if (guest.session !== session.fromPartition(BROWSER_PARTITION)) throw new Error(t("目标不属于浏览器会话"));
  return guest;
}

export async function clearBrowserData(): Promise<void> {
  const browserSession = session.fromPartition(BROWSER_PARTITION);
  await browserSession.clearStorageData();
  await browserSession.clearCache();
}

export function findInBrowser(
  webContentsId: number,
  text: string,
  options: { forward?: boolean; findNext?: boolean; matchCase?: boolean } = {},
): number {
  const query = String(text ?? "");
  if (!query) throw new Error(t("搜索内容为空"));
  const guest = requireBrowserGuest(webContentsId);
  return guest.findInPage(query, {
    forward: options.forward !== false,
    findNext: options.findNext === true,
    matchCase: options.matchCase === true,
  });
}

export function stopBrowserFind(webContentsId: number): void {
  try {
    requireBrowserGuest(webContentsId).stopFindInPage("clearSelection");
  } catch {
    /* page may already be gone */
  }
}

export function setBrowserZoom(webContentsId: number, factor: number): void {
  const next = Math.max(0.25, Math.min(3, Number.isFinite(factor) ? factor : 1));
  requireBrowserGuest(webContentsId).setZoomFactor(next);
}

export async function captureBrowser(webContentsId: number): Promise<void> {
  const guest = requireBrowserGuest(webContentsId);
  const image = await guest.capturePage();
  if (image.isEmpty()) throw new Error(t("页面尚未渲染，无法截图"));
  clipboard.writeImage(image);
}
