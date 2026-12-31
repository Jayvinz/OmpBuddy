import { randomUUID } from "node:crypto";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import {
  app,
  BrowserWindow,
  clipboard,
  nativeImage,
  screen,
  type WebContents,
} from "electron";
import { captureDisplays, captureNativeWindow, ScreenshotCaptureError } from "./capture";
import {
  computePixelSize,
  containsRect,
  displayTopologySignature,
  intersectRects,
  MIN_SELECTION_DIP,
  normalizeDragRegion,
  pickHit,
} from "./geometry";
import {
  screenshotFailureMessage,
  type CapturedDisplay,
  type EditingCanvas,
  type OverlayPushMessage,
  type OverlaySnapshot,
  type Point,
  type Rect,
  type ScreenshotCaptureResult,
  type ScreenshotErrorCode,
  type WindowCandidate,
} from "./types";
import { enumerateWindows } from "./windows";

const PROTOCOL_VERSION = 1;
const OVERLAY_PUSH_CHANNEL = "pibuddy:screenshot:overlay-push";
const PREPARE_TIMEOUT_MS = 15000;
const SELECTING_GUARD_MS = 8000;
const CONFIRM_EXEMPTION_MS = 8000;
const FOCUS_GRACE_MS = 250;
const MAX_PNG_BYTES = 32 * 1024 * 1024;

export interface ScreenshotServiceOptions {
  bundleRoot: string;
  preloadPath: string;
  devUrl?: string;
  getMainWindow: () => BrowserWindow | null;
}

type SessionPhase =
  | "preparing"
  | "selecting"
  | "capturing"
  | "editing"
  | "confirming"
  | "completed"
  | "cancelled"
  | "failed";

interface OverlayEntry {
  win: BrowserWindow;
  displayId: number;
  ready: boolean;
  painted: boolean;
  closing: boolean;
}

interface ActiveSession {
  id: string;
  phase: SessionPhase;
  displays: CapturedDisplay[];
  overlays: Map<number, OverlayEntry>;
  overlayByWebContents: Map<number, OverlayEntry>;
  windows: WindowCandidate[];
  windowsReady: boolean;
  windowsTask?: Promise<void>;
  regionStarts: Map<number, Point>;
  editing?: EditingCanvas;
  prepareTimer?: NodeJS.Timeout;
  selectGuardTimer?: NodeJS.Timeout;
  focusTimer?: NodeJS.Timeout;
  topologySignature: string;
  detachDisplays: () => void;
  painted: Set<number>;
  shownAt: number;
  overlayShown: boolean;
  exemptionUntil: number;
  finished: boolean;
  destroying: boolean;
  resolve: (result: ScreenshotCaptureResult) => void;
}

function isTrustedOverlayFrame(url: string): boolean {
  return /\/screenshot-editor\.html(?:[?#].*)?$/.test(url);
}

function isFinitePoint(value: unknown): value is Point {
  if (!value || typeof value !== "object") return false;
  const x = "x" in value ? value.x : undefined;
  const y = "y" in value ? value.y : undefined;
  return typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y);
}

function pngBufferFromPayload(payload: unknown): Buffer | undefined {
  if (Buffer.isBuffer(payload)) return payload;
  if (payload instanceof Uint8Array) {
    return Buffer.from(payload.buffer, payload.byteOffset, payload.byteLength);
  }
  if (payload instanceof ArrayBuffer) return Buffer.from(payload);
  if (Array.isArray(payload) && payload.every((item) => typeof item === "number")) {
    return Buffer.from(payload);
  }
  return undefined;
}

function hasPngSignature(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  );
}

function formatScreenshotName(date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  const seconds = String(date.getSeconds()).padStart(2, "0");
  return `截图-${date.getFullYear()}${month}${day}-${hours}${minutes}${seconds}.png`;
}

export class ScreenshotService {
  private readonly options: ScreenshotServiceOptions;
  private session: ActiveSession | null = null;
  private disposed = false;

  private readonly onWindowFocus = (): void => {
    const session = this.session;
    if (!session || session.finished || !session.overlayShown) return;
    this.scheduleFocusCheck(session);
  };

  private readonly onWindowBlur = (_event: Electron.Event, win: BrowserWindow): void => {
    const session = this.session;
    if (!session || session.finished || !session.overlayShown) return;
    if (win.isDestroyed()) return;
    let entry: OverlayEntry | undefined;
    try {
      entry = session.overlayByWebContents.get(win.webContents.id);
    } catch {
      return;
    }
    if (entry?.closing) return;
    this.scheduleFocusCheck(session);
  };

  private readonly onWillQuit = (): void => {
    this.dispose();
  };

  constructor(options: ScreenshotServiceOptions) {
    this.options = options;
    app.on("browser-window-focus", this.onWindowFocus);
    app.on("browser-window-blur", this.onWindowBlur);
    app.on("will-quit", this.onWillQuit);
  }

  async capture(): Promise<ScreenshotCaptureResult> {
    if (this.disposed) return this.failure("INTERNAL_ERROR");
    if (this.session && !this.session.finished) return this.failure("BUSY");
    return new Promise<ScreenshotCaptureResult>((resolve) => {
      const session = this.createSession(resolve);
      this.session = session;
      void this.startSession(session);
    });
  }

  cancel(): void {
    const session = this.session;
    if (!session || session.finished) return;
    this.finish(session, { status: "cancelled" }, { restoreFocus: true });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    app.removeListener("browser-window-focus", this.onWindowFocus);
    app.removeListener("browser-window-blur", this.onWindowBlur);
    app.removeListener("will-quit", this.onWillQuit);
    const session = this.session;
    if (session && !session.finished) {
      this.finish(session, { status: "cancelled" }, { restoreFocus: false });
    }
    this.session = null;
  }

  handleOverlayReady(sender: WebContents, frameUrl: string, displayId: unknown, protocolVersion: unknown): void {
    const session = this.session;
    if (!session || session.finished) return;
    if (!isTrustedOverlayFrame(frameUrl)) {
      console.warn("[screenshot] overlay ready from untrusted frame:", frameUrl);
      return;
    }
    const entry = session.overlayByWebContents.get(sender.id);
    if (!entry || typeof displayId !== "number" || entry.displayId !== displayId) {
      console.warn("[screenshot] overlay ready from unregistered sender");
      return;
    }
    if (protocolVersion !== PROTOCOL_VERSION) {
      this.finish(session, this.failure("INTERNAL_ERROR"), { restoreFocus: true });
      return;
    }
    entry.ready = true;
    if (session.phase === "preparing") {
      this.maybeEnterSelecting(session);
    } else if (session.phase === "selecting") {
      this.pushSnapshot(session, entry);
    }
  }

  handleOverlayInput(sender: WebContents, frameUrl: string, payload: unknown): void {
    const session = this.session;
    if (!session || session.finished) return;
    if (!isTrustedOverlayFrame(frameUrl)) return;
    const entry = session.overlayByWebContents.get(sender.id);
    if (!entry || entry.win.isDestroyed()) return;
    if (!payload || typeof payload !== "object") return;
    const type = "type" in payload ? payload.type : undefined;
    if (typeof type !== "string") return;

    switch (type) {
      case "painted": {
        entry.painted = true;
        session.painted.add(entry.displayId);
        if (session.painted.size >= session.overlays.size && session.selectGuardTimer) {
          clearTimeout(session.selectGuardTimer);
          session.selectGuardTimer = undefined;
        }
        return;
      }
      case "region-start": {
        if (session.phase !== "selecting") return;
        const point = "point" in payload ? payload.point : undefined;
        if (!isFinitePoint(point)) return;
        session.regionStarts.set(entry.displayId, { x: point.x, y: point.y });
        return;
      }
      case "region-end": {
        if (session.phase !== "selecting") return;
        const point = "point" in payload ? payload.point : undefined;
        if (!isFinitePoint(point)) return;
        this.handleRegionEnd(session, entry.displayId, point);
        return;
      }
      case "select": {
        if (session.phase !== "selecting") return;
        const candidateId = "candidateId" in payload ? payload.candidateId : undefined;
        const point = "point" in payload ? payload.point : undefined;
        if (typeof candidateId !== "string" || !isFinitePoint(point)) return;
        void this.handleSelect(session, entry.displayId, candidateId, point);
        return;
      }
      case "cancel": {
        this.finish(session, { status: "cancelled" }, { restoreFocus: true });
        return;
      }
      case "confirm": {
        const png = "png" in payload ? payload.png : undefined;
        void this.handleConfirm(session, entry.displayId, png);
        return;
      }
      case "export-failed": {
        this.finish(session, this.failure("EXPORT_FAILED"), { restoreFocus: true });
        return;
      }
      default:
        return;
    }
  }

  private createSession(resolve: (result: ScreenshotCaptureResult) => void): ActiveSession {
    return {
      id: randomUUID(),
      phase: "preparing",
      displays: [],
      overlays: new Map<number, OverlayEntry>(),
      overlayByWebContents: new Map<number, OverlayEntry>(),
      windows: [],
      windowsReady: false,
      regionStarts: new Map<number, Point>(),
      topologySignature: "",
      detachDisplays: () => undefined,
      painted: new Set<number>(),
      shownAt: 0,
      overlayShown: false,
      exemptionUntil: 0,
      finished: false,
      destroying: false,
      resolve,
    };
  }

  private async startSession(session: ActiveSession): Promise<void> {
    try {
      const attachDisplays = (): void => {
        const onDisplayChange = (): void => {
          if (session.finished || this.session !== session) return;
          const current = displayTopologySignature(
            screen.getAllDisplays().map((display) => ({
              id: display.id,
              bounds: display.bounds,
              scaleFactor: display.scaleFactor,
            })),
          );
          if (current !== session.topologySignature) {
            this.finish(session, this.failure("DISPLAY_CHANGED"), { restoreFocus: true });
          }
        };
        screen.on("display-added", onDisplayChange);
        screen.on("display-removed", onDisplayChange);
        screen.on("display-metrics-changed", onDisplayChange);
        session.detachDisplays = () => {
          screen.removeListener("display-added", onDisplayChange);
          screen.removeListener("display-removed", onDisplayChange);
          screen.removeListener("display-metrics-changed", onDisplayChange);
        };
      };
      session.topologySignature = displayTopologySignature(
        screen.getAllDisplays().map((display) => ({
          id: display.id,
          bounds: display.bounds,
          scaleFactor: display.scaleFactor,
        })),
      );
      attachDisplays();
      session.prepareTimer = setTimeout(() => {
        session.prepareTimer = undefined;
        if (!session.finished && session.phase === "preparing") {
          this.finish(session, this.failure("TIMEOUT"), { restoreFocus: true });
        }
      }, PREPARE_TIMEOUT_MS);
      const displays = await captureDisplays();
      if (session.finished || this.session !== session) return;
      session.displays = displays;
      session.topologySignature = displayTopologySignature(displays);
      this.createOverlays(session);
      this.startWindowEnumeration(session);
      this.maybeEnterSelecting(session);
    } catch (err) {
      if (session.finished || this.session !== session) return;
      const code: ScreenshotErrorCode =
        err instanceof ScreenshotCaptureError ? err.code : "CAPTURE_FAILED";
      console.warn("[screenshot] prepare failed:", err instanceof Error ? err.message : String(err));
      this.finish(session, this.failure(code), { restoreFocus: true });
    }
  }

  private createOverlays(session: ActiveSession): void {
    if (session.overlays.size > 0) return;
    for (const display of session.displays) {
      const win = new BrowserWindow({
        x: display.bounds.x,
        y: display.bounds.y,
        width: display.bounds.width,
        height: display.bounds.height,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: false,
        show: false,
        focusable: true,
        skipTaskbar: true,
        enableLargerThanScreen: true,
        alwaysOnTop: true,
        hasShadow: false,
        backgroundColor: "#00000000",
        title: "PiBuddy Screenshot",
        webPreferences: {
          preload: this.options.preloadPath,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webSecurity: true,
          backgroundThrottling: false,
        },
      });
      const bounds = win.getBounds();
      if (
        bounds.x !== display.bounds.x ||
        bounds.y !== display.bounds.y ||
        bounds.width !== display.bounds.width ||
        bounds.height !== display.bounds.height
      ) {
        win.setBounds(display.bounds);
      }
      win.setAlwaysOnTop(true, "screen-saver");
      try {
        win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      } catch {
        /* not supported on every platform */
      }
      win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      win.webContents.on("will-navigate", (event) => event.preventDefault());
      win.webContents.on("render-process-gone", (_event, details) => {
        console.warn("[screenshot] overlay renderer gone:", details.reason);
        if (!session.finished && !session.destroying) {
          this.finish(session, this.failure("RENDERER_CLOSED"), { restoreFocus: true });
        }
      });
      win.webContents.on("unresponsive", () => {
        if (!session.finished && !session.destroying) {
          this.finish(session, this.failure("RENDERER_CLOSED"), { restoreFocus: true });
        }
      });
      win.webContents.on("did-fail-load", (_event, errorCode, _errorDescription, _url, isMainFrame) => {
        if (!isMainFrame || errorCode === -3) return;
        if (!session.finished && !session.destroying) {
          this.finish(session, this.failure("CAPTURE_FAILED"), { restoreFocus: true });
        }
      });
      const entry: OverlayEntry = { win, displayId: display.id, ready: false, painted: false, closing: false };
      win.on("closed", () => {
        if (entry.closing || session.finished || session.destroying) return;
        this.finish(session, this.failure("RENDERER_CLOSED"), { restoreFocus: true });
      });
      session.overlays.set(display.id, entry);
      session.overlayByWebContents.set(win.webContents.id, entry);
      const pageUrl = this.overlayPageUrl(display.id);
      win.loadURL(pageUrl).catch((err: unknown) => {
        if (session.finished || session.destroying || entry.closing) return;
        console.warn("[screenshot] overlay load failed:", err instanceof Error ? err.message : String(err));
        this.finish(session, this.failure("CAPTURE_FAILED"), { restoreFocus: true });
      });
    }
  }

  private overlayPageUrl(displayId: number): string {
    if (this.options.devUrl) {
      const base = this.options.devUrl.replace(/\/+$/, "");
      return `${base}/screenshot-editor.html?display=${displayId}`;
    }
    const file = path.join(this.options.bundleRoot, "renderer", "screenshot-editor.html");
    return `${pathToFileURL(file).toString()}?display=${displayId}`;
  }

  private maybeEnterSelecting(session: ActiveSession): void {
    if (session.finished || session.phase !== "preparing") return;
    if (session.displays.length === 0 || session.overlays.size !== session.displays.length) return;
    if (![...session.overlays.values()].every((entry) => entry.ready)) return;
    this.enterSelecting(session);
  }

  private enterSelecting(session: ActiveSession): void {
    if (session.finished || session.phase !== "preparing") return;
    if (session.prepareTimer) {
      clearTimeout(session.prepareTimer);
      session.prepareTimer = undefined;
    }
    session.phase = "selecting";
    session.overlayShown = true;
    session.shownAt = Date.now();
    for (const entry of session.overlays.values()) {
      if (entry.win.isDestroyed()) continue;
      entry.win.show();
      if (process.platform === "win32") {
        entry.win.focus();
        entry.win.moveTop();
      }
    }
    this.focusCursorOverlay(session);
    session.selectGuardTimer = setTimeout(() => {
      session.selectGuardTimer = undefined;
      if (session.finished || session.phase !== "selecting") return;
      if (session.painted.size < session.overlays.size) {
        console.warn("[screenshot] no first frame from overlays; ending session");
        this.finish(session, this.failure("CAPTURE_FAILED"), { restoreFocus: true });
      }
    }, SELECTING_GUARD_MS);
    this.broadcastSnapshot(session);
    setTimeout(() => this.checkFocusLoss(session), FOCUS_GRACE_MS + 10);
  }

  private focusCursorOverlay(session: ActiveSession): void {
    try {
      const cursor = screen.getCursorScreenPoint();
      const nearest = screen.getDisplayNearestPoint(cursor);
      const display = session.displays.find((item) => item.id === nearest.id) ?? session.displays[0];
      if (!display) return;
      const entry = session.overlays.get(display.id);
      if (!entry || entry.win.isDestroyed()) return;
      entry.win.focus();
      entry.win.moveTop();
      if (!entry.win.webContents.isDestroyed()) {
        entry.win.webContents.sendInputEvent({
          type: "mouseMove",
          x: Math.round(cursor.x - display.bounds.x),
          y: Math.round(cursor.y - display.bounds.y),
        });
      }
    } catch (err) {
      console.warn("[screenshot] focus cursor overlay failed:", err instanceof Error ? err.message : String(err));
    }
  }

  private focusOverlay(session: ActiveSession, displayId: number): void {
    const entry = session.overlays.get(displayId);
    if (!entry || entry.win.isDestroyed()) return;
    entry.win.focus();
    entry.win.moveTop();
  }

  private startWindowEnumeration(session: ActiveSession): void {
    if (session.windowsTask || session.windowsReady) return;
    const excluded = new Set<number>();
    for (const entry of session.overlays.values()) excluded.add(entry.win.webContents.id);
    session.windowsTask = enumerateWindows(session.displays, excluded)
      .then((windows) => {
        if (session.finished || this.session !== session) return;
        session.windows = windows;
        session.windowsReady = true;
        if (session.phase === "selecting") {
          this.broadcast(session, { type: "windows", windows });
        }
      })
      .catch((err: unknown) => {
        console.warn("[screenshot] window enumeration failed:", err instanceof Error ? err.message : String(err));
        if (session.finished || this.session !== session) return;
        session.windows = [];
        session.windowsReady = true;
        if (session.phase === "selecting") {
          this.broadcast(session, { type: "windows", windows: [] });
        }
      });
  }

  private handleRegionEnd(session: ActiveSession, displayId: number, point: Point): void {
    if (session.phase !== "selecting") return;
    const start = session.regionStarts.get(displayId) ?? point;
    session.regionStarts.delete(displayId);
    const display = session.displays.find((item) => item.id === displayId);
    if (!display) {
      this.finish(session, this.failure("DISPLAY_CHANGED"), { restoreFocus: true });
      return;
    }
    const region = normalizeDragRegion(display.bounds, start, point, MIN_SELECTION_DIP);
    this.enterEditingRegion(
      session,
      display,
      region,
      "display",
      display.pngDataUrl,
      display.pixelSize,
      display.bounds,
    );
  }

  private parseCandidateId(candidateId: string): { kind: "window"; windowId: number } | { kind: "display"; displayId?: number } | undefined {
    if (candidateId === "display") return { kind: "display" };
    if (candidateId.startsWith("display:")) {
      const displayId = Number(candidateId.slice("display:".length));
      return Number.isFinite(displayId) ? { kind: "display", displayId } : undefined;
    }
    if (candidateId.startsWith("window:")) {
      const windowId = Number(candidateId.slice("window:".length));
      return Number.isFinite(windowId) ? { kind: "window", windowId } : undefined;
    }
    return undefined;
  }

  private async handleSelect(
    session: ActiveSession,
    displayId: number,
    candidateId: string,
    point: Point,
  ): Promise<void> {
    if (session.finished || session.phase !== "selecting") return;
    const display = session.displays.find((item) => item.id === displayId);
    if (!display) {
      this.finish(session, this.failure("DISPLAY_CHANGED"), { restoreFocus: true });
      return;
    }
    const parsed = this.parseCandidateId(candidateId);
    if (!parsed) return;
    if (parsed.kind === "display") {
      if (parsed.displayId !== undefined && parsed.displayId !== display.id) {
        this.finish(session, this.failure("DISPLAY_CHANGED"), { restoreFocus: true });
        return;
      }
      this.enterEditingRegion(
        session,
        display,
        display.bounds,
        "display",
        display.pngDataUrl,
        display.pixelSize,
        display.bounds,
      );
      return;
    }
    const hit = pickHit(session.windows, point);
    if (!hit || hit.window.windowId !== parsed.windowId) {
      this.finish(session, this.failure("TARGET_LOST"), { restoreFocus: true });
      return;
    }
    session.phase = "capturing";
    const candidate = hit.window;
    const hitBounds = hit.regionBounds;
    const nativeWindowId =
      candidate.nativeWindowId ?? (candidate.windowId > 0 ? candidate.windowId : undefined);
    const containingDisplay = session.displays.find((item) => containsRect(item.bounds, candidate.bounds));
    const canCaptureNative =
      hit.region === "window" &&
      candidate.windowId > 0 &&
      containingDisplay?.id === display.id &&
      nativeWindowId !== undefined;
    try {
      if (canCaptureNative) {
        const native = await captureNativeWindow({
          nativeWindowId,
          pid: candidate.pid,
          bounds: candidate.bounds,
        });
        if (session.finished || this.session !== session) return;
        if (native && containsRect(display.bounds, native.bounds)) {
          console.info(
            `[screenshot] native window canvas: ${candidate.title || candidate.appName} ${native.pixelSize.width}x${native.pixelSize.height}`,
          );
          this.enterEditingRegion(
            session,
            display,
            native.bounds,
            "window",
            native.dataUrl,
            native.pixelSize,
            native.bounds,
          );
          return;
        }
      }
      const crop = intersectRects(hitBounds, display.bounds);
      if (!crop || crop.width < MIN_SELECTION_DIP || crop.height < MIN_SELECTION_DIP) {
        this.finish(session, this.failure("TARGET_LOST"), { restoreFocus: true });
        return;
      }
      this.enterEditingRegion(
        session,
        display,
        crop,
        "display",
        display.pngDataUrl,
        display.pixelSize,
        display.bounds,
      );
    } catch (err) {
      if (session.finished || this.session !== session) return;
      console.warn("[screenshot] window selection failed:", err instanceof Error ? err.message : String(err));
      const crop = intersectRects(hitBounds, display.bounds);
      if (crop && crop.width >= MIN_SELECTION_DIP && crop.height >= MIN_SELECTION_DIP) {
        this.enterEditingRegion(
          session,
          display,
          crop,
          "display",
          display.pngDataUrl,
          display.pixelSize,
          display.bounds,
        );
      } else {
        this.finish(session, this.failure("CAPTURE_FAILED"), { restoreFocus: true });
      }
    }
  }

  private enterEditingRegion(
    session: ActiveSession,
    display: CapturedDisplay,
    region: Rect,
    source: "display" | "window",
    imageDataUrl: string,
    imagePixelSize: { width: number; height: number },
    imageBounds: Rect,
  ): void {
    if (session.finished || this.session !== session) return;
    const pixelSize = computePixelSize(region, imageBounds, imagePixelSize);
    session.editing = {
      displayId: display.id,
      source,
      imageDataUrl,
      imagePixelSize,
      imageBounds,
      region,
      pixelSize,
      confirming: false,
    };
    session.phase = "editing";
    session.exemptionUntil = Math.max(session.exemptionUntil, Date.now() + 400);
    if (session.selectGuardTimer) {
      clearTimeout(session.selectGuardTimer);
      session.selectGuardTimer = undefined;
    }
    for (const [displayId, entry] of [...session.overlays]) {
      if (displayId === display.id) continue;
      session.overlays.delete(displayId);
      entry.closing = true;
      if (entry.win.isDestroyed()) continue;
      session.overlayByWebContents.delete(entry.win.webContents.id);
      entry.win.destroy();
    }
    this.broadcastSnapshot(session);
    this.focusOverlay(session, display.id);
  }

  private async handleConfirm(session: ActiveSession, displayId: number, pngPayload: unknown): Promise<void> {
    if (session.finished) return;
    const editing = session.editing;
    if (!editing || editing.displayId !== displayId) return;
    if (session.phase === "confirming" || editing.confirming) return;
    editing.confirming = true;
    session.phase = "confirming";
    session.exemptionUntil = Date.now() + CONFIRM_EXEMPTION_MS;
    this.broadcastSnapshot(session);
    const bytes = pngBufferFromPayload(pngPayload);
    if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_PNG_BYTES || !hasPngSignature(bytes)) {
      this.finish(session, this.failure("EXPORT_FAILED"), { restoreFocus: true });
      return;
    }
    let image: Electron.NativeImage;
    try {
      image = nativeImage.createFromBuffer(bytes);
    } catch (err) {
      console.warn("[screenshot] decode exported png failed:", err instanceof Error ? err.message : String(err));
      this.finish(session, this.failure("EXPORT_FAILED"), { restoreFocus: true });
      return;
    }
    const size = image.getSize();
    if (size.width <= 0 || size.height <= 0) {
      this.finish(session, this.failure("EXPORT_FAILED"), { restoreFocus: true });
      return;
    }
    try {
      clipboard.writeImage(image);
    } catch (err) {
      console.warn("[screenshot] clipboard write failed:", err instanceof Error ? err.message : String(err));
    }
    if (session.finished || this.session !== session) return;
    this.finish(
      session,
      {
        status: "captured",
        name: formatScreenshotName(),
        mimeType: "image/png",
        data: bytes.toString("base64"),
        width: size.width,
        height: size.height,
      },
      { restoreFocus: true },
    );
  }

  private buildSnapshot(session: ActiveSession, displayId: number): OverlaySnapshot | undefined {
    const display = session.displays.find((item) => item.id === displayId);
    if (!display) return undefined;
    const editing = session.editing && session.editing.displayId === displayId ? session.editing : undefined;
    const usingWindowImage = editing?.source === "window";
    const pngDataUrl = usingWindowImage && editing ? editing.imageDataUrl : display.pngDataUrl;
    const pixelSize = usingWindowImage && editing ? editing.imagePixelSize : display.pixelSize;
    const phase: OverlaySnapshot["phase"] =
      session.phase === "confirming" ? "confirming" : session.phase === "editing" ? "editing" : "selecting";
    return {
      protocolVersion: PROTOCOL_VERSION,
      sessionId: session.id,
      phase,
      displayId: display.id,
      displayBounds: display.bounds,
      pngDataUrl,
      pixelSize,
      displays: session.displays.map((item) => ({
        id: item.id,
        bounds: item.bounds,
        scaleFactor: item.scaleFactor,
        pixelSize: item.pixelSize,
      })),
      windows: session.windows,
      windowsReady: session.windowsReady,
      editing: editing
        ? {
            displayId: editing.displayId,
            source: editing.source,
            imagePixelSize: editing.imagePixelSize,
            imageBounds: editing.imageBounds,
            region: editing.region,
            pixelSize: editing.pixelSize,
            confirming: editing.confirming,
          }
        : undefined,
      confirming: editing?.confirming ?? false,
    };
  }

  private pushSnapshot(session: ActiveSession, entry: OverlayEntry): void {
    if (entry.win.isDestroyed() || entry.win.webContents.isDestroyed()) return;
    const snapshot = this.buildSnapshot(session, entry.displayId);
    if (!snapshot) return;
    this.sendToOverlay(entry, { type: "session", snapshot });
  }

  private broadcastSnapshot(session: ActiveSession): void {
    for (const entry of session.overlays.values()) this.pushSnapshot(session, entry);
  }

  private broadcast(session: ActiveSession, message: OverlayPushMessage): void {
    for (const entry of session.overlays.values()) this.sendToOverlay(entry, message);
  }

  private sendToOverlay(entry: OverlayEntry, message: OverlayPushMessage): void {
    if (entry.win.isDestroyed() || entry.win.webContents.isDestroyed()) return;
    try {
      entry.win.webContents.send(OVERLAY_PUSH_CHANNEL, message);
    } catch {
      /* overlay closed while broadcasting */
    }
  }

  private scheduleFocusCheck(session: ActiveSession): void {
    clearTimeout(session.focusTimer);
    session.focusTimer = setTimeout(() => {
      session.focusTimer = undefined;
      this.checkFocusLoss(session);
    }, 60);
  }

  private checkFocusLoss(session: ActiveSession): void {
    if (session.finished || this.session !== session) return;
    if (!session.overlayShown) return;
    if (session.phase !== "selecting" && session.phase !== "editing") return;
    if (Date.now() < session.exemptionUntil) return;
    const graceRemaining = session.shownAt + FOCUS_GRACE_MS - Date.now();
    if (graceRemaining > 0) {
      this.scheduleFocusCheck(session);
      return;
    }
    const focused = BrowserWindow.getFocusedWindow();
    if (focused && !focused.isDestroyed()) {
      try {
        const entry = session.overlayByWebContents.get(focused.webContents.id);
        if (entry && entry.win === focused) return;
      } catch {
        return;
      }
    }
    console.info("[screenshot] external focus loss; cancelling session");
    this.finish(session, { status: "cancelled" }, { restoreFocus: false });
  }

  private finish(
    session: ActiveSession,
    result: ScreenshotCaptureResult,
    options: { restoreFocus?: boolean } = {},
  ): void {
    if (session.finished) return;
    session.finished = true;
    session.destroying = true;
    clearTimeout(session.prepareTimer);
    clearTimeout(session.selectGuardTimer);
    clearTimeout(session.focusTimer);
    session.prepareTimer = undefined;
    session.selectGuardTimer = undefined;
    session.focusTimer = undefined;
    session.detachDisplays();
    for (const entry of session.overlays.values()) {
      entry.closing = true;
      if (entry.win.isDestroyed()) continue;
      session.overlayByWebContents.delete(entry.win.webContents.id);
      try {
        entry.win.webContents.send(OVERLAY_PUSH_CHANNEL, { type: "session-ended", reason: result.status });
      } catch {
        /* ignore */
      }
      entry.win.destroy();
    }
    session.overlays.clear();
    session.overlayByWebContents.clear();
    session.phase =
      result.status === "captured" ? "completed" : result.status === "cancelled" ? "cancelled" : "failed";
    if (this.session === session) this.session = null;
    if (options.restoreFocus !== false) this.focusOriginWindow();
    session.resolve(result);
    console.info(`[screenshot] session ${session.id.slice(0, 8)} ended: ${result.status}`);
  }

  private focusOriginWindow(): void {
    const win = this.options.getMainWindow();
    if (!win || win.isDestroyed()) return;
    try {
      if (win.isMinimized()) win.restore();
      win.show();
      win.moveTop();
      win.focus();
    } catch {
      /* window closing */
    }
  }

  private failure(code: ScreenshotErrorCode): ScreenshotCaptureResult {
    return { status: "failed", reason: code, message: screenshotFailureMessage(code) };
  }
}
