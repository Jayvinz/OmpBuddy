import { app, BrowserWindow, screen } from "electron";
import type { Window as NativeScreenshotWindow } from "node-screenshots";
import { loadNativeScreenshots } from "./capture";
import {
  coverageRatio,
  deriveWindowRegions,
  intersectRects,
  MIN_WINDOW_HEIGHT_DIP,
  MIN_WINDOW_WIDTH_DIP,
} from "./geometry";
import type { DisplayInfo, Rect, WindowCandidate, WindowRegion } from "./types";

interface WinRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface WinPoint {
  x: number;
  y: number;
}

type KoffiFn = (...args: unknown[]) => unknown;

interface FrameApi {
  isWindow: (hwnd: number) => boolean;
  getWindowRect: (hwnd: number, rect: WinRect) => boolean;
  getClientRect: (hwnd: number, rect: WinRect) => boolean;
  clientToScreen: (hwnd: number, point: WinPoint) => boolean;
  getDwmFrame: (hwnd: number, rect: WinRect) => boolean;
}

interface WindowFrame {
  frame: Rect;
  client?: Rect;
}

const SHELL_APP_NAMES: Record<string, true> = {
  程序管理器: true,
  "Program Manager": true,
  Dock: true,
  控制中心: true,
  "Control Center": true,
  "Window Server": true,
  WindowServer: true,
  系统UIServer: true,
  SystemUIServer: true,
};

const DWM_EXTENDED_FRAME_BOUNDS = 9;

let frameApi: FrameApi | null | undefined;

function loadFrameApi(): FrameApi | null {
  if (process.platform !== "win32") return null;
  if (frameApi !== undefined) return frameApi;
  try {
    const koffi = require("koffi") as {
      load: (path: string) => { func: (signature: string) => KoffiFn };
      struct: (name: string, fields: Record<string, string>) => unknown;
    };
    const user32 = koffi.load("user32.dll");
    const dwmapi = koffi.load("dwmapi.dll");
    koffi.struct("PB_SCREENSHOT_RECT", {
      left: "int32",
      top: "int32",
      right: "int32",
      bottom: "int32",
    });
    koffi.struct("PB_SCREENSHOT_POINT", { x: "int32", y: "int32" });
    // Koffi declares native signatures as strings; casts pin the argument shapes at this boundary.
    const isWindow = user32.func(
      "bool __stdcall IsWindow(intptr_t hWnd)",
    ) as unknown as (hwnd: number) => boolean;
    const getWindowRect = user32.func(
      "bool __stdcall GetWindowRect(intptr_t hWnd, _Out_ PB_SCREENSHOT_RECT *rect)",
    ) as unknown as (hwnd: number, rect: WinRect) => boolean;
    const getClientRect = user32.func(
      "bool __stdcall GetClientRect(intptr_t hWnd, _Out_ PB_SCREENSHOT_RECT *rect)",
    ) as unknown as (hwnd: number, rect: WinRect) => boolean;
    const clientToScreen = user32.func(
      "bool __stdcall ClientToScreen(intptr_t hWnd, _Inout_ PB_SCREENSHOT_POINT *point)",
    ) as unknown as (hwnd: number, point: WinPoint) => boolean;
    const dwmGetWindowAttribute = dwmapi.func(
      "int32 __stdcall DwmGetWindowAttribute(intptr_t hwnd, uint32 attr, _Out_ PB_SCREENSHOT_RECT *pv, uint32 cb)",
    ) as unknown as (hwnd: number, attr: number, rect: WinRect, size: number) => number;
    frameApi = {
      isWindow,
      getWindowRect,
      getClientRect,
      clientToScreen,
      getDwmFrame: (hwnd, rect) => dwmGetWindowAttribute(hwnd, DWM_EXTENDED_FRAME_BOUNDS, rect, 16) === 0,
    };
  } catch (err) {
    frameApi = null;
    console.warn("[screenshot] window frame API unavailable:", err instanceof Error ? err.message : String(err));
  }
  return frameApi;
}

function toDipRect(rect: Rect): Rect {
  if (process.platform === "win32" && typeof screen.screenToDipRect === "function") {
    try {
      return screen.screenToDipRect(null, rect);
    } catch {
      /* fall through */
    }
  }
  return rect;
}

function readRect(call: (out: WinRect) => boolean): WinRect | undefined {
  const rect: WinRect = { left: 0, top: 0, right: 0, bottom: 0 };
  return call(rect) ? rect : undefined;
}

function readClientRect(api: FrameApi, hwnd: number): Rect | undefined {
  const rect = readRect((out) => api.getClientRect(hwnd, out));
  if (!rect) return undefined;
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;
  if (width <= 0 || height <= 0) return undefined;
  const point: WinPoint = { x: 0, y: 0 };
  if (!api.clientToScreen(hwnd, point)) return undefined;
  return toDipRect({ x: point.x, y: point.y, width, height });
}

function getWindowFrame(hwnd: number): WindowFrame | undefined {
  const api = loadFrameApi();
  if (!api) return undefined;
  try {
    if (!api.isWindow(hwnd)) return undefined;
    const raw =
      readRect((out) => api.getDwmFrame(hwnd, out)) ?? readRect((out) => api.getWindowRect(hwnd, out));
    if (!raw) return undefined;
    const frame = toDipRect({
      x: raw.left,
      y: raw.top,
      width: raw.right - raw.left,
      height: raw.bottom - raw.top,
    });
    if (frame.width <= 0 || frame.height <= 0) return undefined;
    const rawClient = readClientRect(api, hwnd);
    const client =
      rawClient &&
      rawClient.x >= frame.x - 4 &&
      rawClient.y >= frame.y - 4 &&
      rawClient.x + rawClient.width <= frame.x + frame.width + 4 &&
      rawClient.y + rawClient.height <= frame.y + frame.height + 4
        ? rawClient
        : undefined;
    return { frame, client };
  } catch (err) {
    console.warn("[screenshot] read window frame failed:", err instanceof Error ? err.message : String(err));
    return undefined;
  }
}

function parseNativeWindowId(mediaSourceId: string): number | undefined {
  const match = /^window:(\d+)/.exec(mediaSourceId);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

function nativeIdOfWindow(bw: BrowserWindow): number | undefined {
  try {
    const parsed = parseNativeWindowId(bw.getMediaSourceId());
    if (parsed !== undefined) return parsed;
  } catch {
    /* fall through */
  }
  try {
    const handle = bw.getNativeWindowHandle();
    if (handle.length >= 8) {
      const value = Number(handle.readBigUInt64LE(0));
      return Number.isSafeInteger(value) && value > 0 ? value : undefined;
    }
    const value = handle.readUInt32LE(0);
    return value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
}

function safeString(read: () => string): string {
  try {
    return read() ?? "";
  } catch {
    return "";
  }
}

function isShellSurface(bounds: Rect, title: string, displays: DisplayInfo[]): boolean {
  if (title.trim().length > 0) return false;
  return displays.some((display) => coverageRatio(bounds, display.bounds) >= 0.995);
}

export async function enumerateWindows(
  displays: DisplayInfo[],
  excludedWebContentsIds: Set<number>,
): Promise<WindowCandidate[]> {
  const native = loadNativeScreenshots();
  let nativeWindows: NativeScreenshotWindow[] = [];
  if (native) {
    try {
      nativeWindows = native.Window.all();
    } catch {
      nativeWindows = [];
    }
  }
  const api = loadFrameApi();
  const ownWindows = BrowserWindow.getAllWindows().filter(
    (win) => !win.isDestroyed() && !win.webContents.isDestroyed(),
  );
  const excludedNativeIds = new Set<number>();
  for (const win of ownWindows) {
    if (!excludedWebContentsIds.has(win.webContents.id)) continue;
    const hwnd = nativeIdOfWindow(win);
    if (hwnd !== undefined) excludedNativeIds.add(hwnd);
  }
  const nativeById = new Map<number, (typeof nativeWindows)[number]>();
  for (const win of nativeWindows) nativeById.set(win.id(), win);
  let maxZ = nativeWindows.reduce((value, win) => Math.max(value, win.z()), 0);
  const minZ = nativeWindows.reduce((value, win) => Math.min(value, win.z()), 0);
  const candidates: WindowCandidate[] = [];

  for (const win of nativeWindows) {
    const windowId = win.id();
    if (excludedNativeIds.has(windowId)) continue;
    const pid = win.pid();
    if (pid === process.pid) continue;
    if (win.isMinimized()) continue;
    const dipBounds = toDipRect({ x: win.x(), y: win.y(), width: win.width(), height: win.height() });
    if (dipBounds.width < MIN_WINDOW_WIDTH_DIP || dipBounds.height < MIN_WINDOW_HEIGHT_DIP) continue;
    if (!displays.some((display) => visibleOnDisplay(dipBounds, display.bounds))) continue;
    const appName = safeString(() => win.appName());
    const title = safeString(() => win.title());
    if (SHELL_APP_NAMES[appName.trim()]) continue;
    if (isShellSurface(dipBounds, title, displays)) continue;
    const frame = getWindowFrame(windowId);
    const bounds = frame?.frame ?? dipBounds;
    const regions: WindowRegion[] = frame
      ? deriveWindowRegions(frame.frame, frame.client)
      : [{ kind: "window", bounds }];
    if (regions.length === 0) continue;
    candidates.push({
      windowId,
      nativeWindowId: windowId,
      pid,
      appName,
      title,
      bounds,
      regions,
      z: win.z(),
    });
  }

  for (const win of ownWindows) {
    const webContentsId = win.webContents.id;
    if (excludedWebContentsIds.has(webContentsId)) continue;
    if (!win.isVisible() || win.isMinimized()) continue;
    const bounds = win.getBounds();
    if (bounds.width < MIN_WINDOW_WIDTH_DIP || bounds.height < MIN_WINDOW_HEIGHT_DIP) continue;
    const hwnd = nativeIdOfWindow(win);
    const nativeWin = hwnd !== undefined ? nativeById.get(hwnd) : undefined;
    const frame = hwnd !== undefined ? getWindowFrame(hwnd) : undefined;
    const outer = frame?.frame ?? bounds;
    const regions: WindowRegion[] = frame
      ? deriveWindowRegions(frame.frame, frame.client)
      : [{ kind: "window", bounds: outer }];
    const z = nativeWin ? nativeWin.z() : win.isFocused() ? maxZ + 1000 : minZ - 1000;
    maxZ = Math.max(maxZ, z);
    candidates.push({
      windowId: -webContentsId,
      nativeWindowId: hwnd ?? nativeWin?.id(),
      pid: process.pid,
      appName: app.getName(),
      title: safeString(() => win.getTitle()) || "OmpBuddy",
      bounds: outer,
      regions: regions.length > 0 ? regions : [{ kind: "window", bounds: outer }],
      z,
    });
  }

  candidates.sort((a, b) => b.z - a.z);
  return candidates.slice(0, 400);
}

function visibleOnDisplay(bounds: Rect, display: Rect): boolean {
  const overlap = intersectRects(bounds, display);
  return !!overlap && overlap.width >= 16 && overlap.height >= 16;
}

