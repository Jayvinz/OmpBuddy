import { desktopCapturer, nativeImage, screen } from "electron";
import type * as NativeScreenshotsModule from "node-screenshots";
import type { Window as NativeWindow } from "node-screenshots";
import type { CapturedDisplay, DisplayInfo, Rect, ScreenshotErrorCode, Size } from "./types";
import { displayTopologySignature, rectDistance, sameRect } from "./geometry";

type NativeScreenshots = typeof NativeScreenshotsModule;

const CAPTURE_TIMEOUT_MS = 5000;
const MIN_IMAGE_AREA_PX = 1024;
const MAX_CAPTURE_EDGE = 8192;

export class ScreenshotCaptureError extends Error {
  readonly code: ScreenshotErrorCode;

  constructor(code: ScreenshotErrorCode, message: string) {
    super(message);
    this.name = "ScreenshotCaptureError";
    this.code = code;
  }
}

let nativeModule: NativeScreenshots | null | undefined;

export function loadNativeScreenshots(): NativeScreenshots | null {
  if (nativeModule !== undefined) return nativeModule;
  try {
    nativeModule = require("node-screenshots") as NativeScreenshots;
  } catch (err) {
    nativeModule = null;
    console.warn("[screenshot] node-screenshots unavailable:", err instanceof Error ? err.message : String(err));
  }
  return nativeModule;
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

function toNativeRect(rect: Rect): Rect {
  if (process.platform === "win32" && typeof screen.dipToScreenRect === "function") {
    try {
      return screen.dipToScreenRect(null, rect);
    } catch {
      /* fall through */
    }
  }
  return rect;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new ScreenshotCaptureError("CAPTURE_FAILED", `${label} timed out after ${ms}ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

function decodePngDataUrl(dataUrl: string): Buffer | undefined {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return undefined;
  try {
    return Buffer.from(dataUrl.slice(comma + 1), "base64");
  } catch {
    return undefined;
  }
}

function isUsableWindowPng(dataUrl: string): boolean {
  const buffer = decodePngDataUrl(dataUrl);
  if (!buffer || buffer.byteLength < 64) return false;
  try {
    const image = nativeImage.createFromBuffer(buffer);
    const size = image.getSize();
    if (size.width <= 0 || size.height <= 0) return false;
    const sample = image.resize({ width: 16, height: 16, quality: "good" }).toBitmap();
    if (sample.length < 16 * 16 * 4) return false;
    for (let i = 0; i + 3 < sample.length; i += 4) {
      if (sample[i + 3] > 8 && (sample[i] > 8 || sample[i + 1] > 8 || sample[i + 2] > 8)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function captureImageToDisplay(display: DisplayInfo, image: { width: number; height: number; toPngSync(): Buffer }): CapturedDisplay {
  const width = image.width;
  const height = image.height;
  if (width <= 0 || height <= 0) {
    throw new ScreenshotCaptureError("EMPTY_IMAGE", `display ${display.id} image is empty`);
  }
  if (width * height < MIN_IMAGE_AREA_PX) {
    throw new ScreenshotCaptureError("EMPTY_IMAGE", `display ${display.id} image too small (${width}x${height})`);
  }
  const png = image.toPngSync();
  if (!png || png.length === 0) {
    throw new ScreenshotCaptureError("EMPTY_IMAGE", `display ${display.id} encoded to empty png`);
  }
  return {
    ...display,
    pixelSize: { width, height },
    pngDataUrl: `data:image/png;base64,${png.toString("base64")}`,
  };
}

function assertTopologyUnchanged(before: DisplayInfo[]): void {
  const after = screen.getAllDisplays().map((display) => ({
    id: display.id,
    bounds: display.bounds,
    scaleFactor: display.scaleFactor,
  }));
  if (displayTopologySignature(before) !== displayTopologySignature(after)) {
    throw new ScreenshotCaptureError("DISPLAY_CHANGED", "display topology changed during capture");
  }
}

async function captureDisplaysNative(displays: DisplayInfo[]): Promise<CapturedDisplay[]> {
  const native = loadNativeScreenshots();
  if (!native) throw new ScreenshotCaptureError("CAPTURE_FAILED", "node-screenshots unavailable");
  const monitors = native.Monitor.all();
  if (monitors.length === 0) throw new ScreenshotCaptureError("CAPTURE_FAILED", "no native monitor available");
  const nativeBounds = displays.map((display) => toNativeRect(display.bounds));
  const monitorRects = monitors.map((monitor) => ({
    x: monitor.x(),
    y: monitor.y(),
    width: monitor.width(),
    height: monitor.height(),
  }));
  const pairs: Array<{ displayIndex: number; monitorIndex: number; distance: number }> = [];
  displays.forEach((_, displayIndex) => {
    monitorRects.forEach((monitorRect, monitorIndex) => {
      pairs.push({
        displayIndex,
        monitorIndex,
        distance: rectDistance(nativeBounds[displayIndex], monitorRect),
      });
    });
  });
  pairs.sort((a, b) => a.distance - b.distance);
  const monitorByDisplay = new Map<number, (typeof monitors)[number]>();
  const usedMonitors = new Set<number>();
  for (const pair of pairs) {
    if (pair.distance > 32) break;
    if (monitorByDisplay.has(pair.displayIndex) || usedMonitors.has(pair.monitorIndex)) continue;
    monitorByDisplay.set(pair.displayIndex, monitors[pair.monitorIndex]);
    usedMonitors.add(pair.monitorIndex);
  }
  const missing = displays.filter((_, index) => !monitorByDisplay.has(index));
  if (missing.length > 0) {
    throw new ScreenshotCaptureError(
      "CAPTURE_FAILED",
      `native monitor not found for display(s): ${missing.map((display) => display.id).join(",")}`,
    );
  }
  const captured = await Promise.all(
    displays.map(async (display, index) => {
      const monitor = monitorByDisplay.get(index)!;
      const image = await withTimeout(
        monitor.captureImage(),
        CAPTURE_TIMEOUT_MS,
        `display ${display.id} capture`,
      );
      return captureImageToDisplay(display, image);
    }),
  );
  assertTopologyUnchanged(displays);
  return captured;
}

async function captureDisplaysElectron(displays: DisplayInfo[]): Promise<CapturedDisplay[]> {
  const captured = await Promise.all(
    displays.map(async (display, index) => {
      const scale = display.scaleFactor > 0 ? display.scaleFactor : 1;
      let width = Math.max(1, Math.round(display.bounds.width * scale));
      let height = Math.max(1, Math.round(display.bounds.height * scale));
      const shrink = Math.min(1, MAX_CAPTURE_EDGE / Math.max(width, height));
      width = Math.max(1, Math.round(width * shrink));
      height = Math.max(1, Math.round(height * shrink));
      const sources = await withTimeout(
        desktopCapturer.getSources({
          types: ["screen"],
          thumbnailSize: { width, height },
          fetchWindowIcons: false,
        }),
        CAPTURE_TIMEOUT_MS,
        `display ${display.id} desktopCapturer`,
      );
      const source =
        sources.find((item) => item.display_id === String(display.id)) ??
        (sources.length === displays.length ? sources[index] : undefined);
      if (!source) {
        throw new ScreenshotCaptureError("CAPTURE_FAILED", `no desktop source for display ${display.id}`);
      }
      const image = source.thumbnail;
      if (image.isEmpty()) {
        throw new ScreenshotCaptureError("EMPTY_IMAGE", `display ${display.id} thumbnail is empty`);
      }
      const size = image.getSize();
      if (size.width <= 0 || size.height <= 0 || size.width * size.height < MIN_IMAGE_AREA_PX) {
        throw new ScreenshotCaptureError("EMPTY_IMAGE", `display ${display.id} thumbnail too small`);
      }
      const png = image.toPNG();
      if (!png || png.length === 0) {
        throw new ScreenshotCaptureError("EMPTY_IMAGE", `display ${display.id} encoded to empty png`);
      }
      return {
        ...display,
        pixelSize: { width: size.width, height: size.height },
        pngDataUrl: `data:image/png;base64,${png.toString("base64")}`,
      } satisfies CapturedDisplay;
    }),
  );
  assertTopologyUnchanged(displays);
  return captured;
}

export async function captureDisplays(): Promise<CapturedDisplay[]> {
  const displays = screen.getAllDisplays().map((display) => ({
    id: display.id,
    bounds: display.bounds,
    scaleFactor: display.scaleFactor,
  }));
  if (displays.length === 0) throw new ScreenshotCaptureError("CAPTURE_FAILED", "no display available");
  try {
    return await captureDisplaysNative(displays);
  } catch (err) {
    if (err instanceof ScreenshotCaptureError && err.code === "DISPLAY_CHANGED") throw err;
    console.warn(
      "[screenshot] native display capture failed, falling back to desktopCapturer:",
      err instanceof Error ? err.message : String(err),
    );
  }
  try {
    return await captureDisplaysElectron(displays);
  } catch (err) {
    if (err instanceof ScreenshotCaptureError) throw err;
    throw new ScreenshotCaptureError("CAPTURE_FAILED", err instanceof Error ? err.message : String(err));
  }
}

export interface NativeWindowCapture {
  dataUrl: string;
  pixelSize: Size;
  bounds: Rect;
}

export async function captureNativeWindow(candidate: {
  nativeWindowId?: number;
  pid: number;
  bounds: Rect;
}): Promise<NativeWindowCapture | undefined> {
  const native = loadNativeScreenshots();
  if (!native) return undefined;
  try {
    const windows = await native.Window.all();
    const matches = (win: NativeWindow): boolean =>
      !win.isMinimized() &&
      win.pid() === candidate.pid &&
      sameRect(toDipRect({ x: win.x(), y: win.y(), width: win.width(), height: win.height() }), candidate.bounds, 4);
    let win =
      candidate.nativeWindowId !== undefined
        ? windows.find((item) => item.id() === candidate.nativeWindowId)
        : undefined;
    if (!win) win = windows.find(matches);
    if (!win || win.isMinimized()) return undefined;
    const image = await withTimeout(win.captureImage(), CAPTURE_TIMEOUT_MS, "window capture");
    if (image.width <= 0 || image.height <= 0 || image.width * image.height < MIN_IMAGE_AREA_PX) return undefined;
    const png = image.toPngSync();
    if (!png || png.length === 0) return undefined;
    const dataUrl = `data:image/png;base64,${png.toString("base64")}`;
    if (!isUsableWindowPng(dataUrl)) return undefined;
    return {
      dataUrl,
      pixelSize: { width: image.width, height: image.height },
      bounds: toDipRect({ x: win.x(), y: win.y(), width: win.width(), height: win.height() }),
    };
  } catch (err) {
    console.warn("[screenshot] native window capture failed:", err instanceof Error ? err.message : String(err));
    return undefined;
  }
}
