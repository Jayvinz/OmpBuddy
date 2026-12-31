export type ScreenshotErrorCode =
  | "BUSY"
  | "CAPTURE_FAILED"
  | "EMPTY_IMAGE"
  | "DISPLAY_CHANGED"
  | "TARGET_LOST"
  | "TIMEOUT"
  | "FOCUS_LOST"
  | "RENDERER_CLOSED"
  | "COPY_FAILED"
  | "EXPORT_FAILED"
  | "INTERNAL_ERROR";

export type ScreenshotCaptureResult =
  | {
      status: "captured";
      name: string;
      mimeType: "image/png";
      data: string;
      width: number;
      height: number;
    }
  | { status: "cancelled" }
  | { status: "failed"; reason: ScreenshotErrorCode; message: string };

export function screenshotFailureMessage(code: ScreenshotErrorCode): string {
  switch (code) {
    case "BUSY":
      return "截图进行中，请先完成当前截图";
    case "EMPTY_IMAGE":
      return "没有可用的屏幕内容";
    case "DISPLAY_CHANGED":
      return "显示器配置已变化，请重新截图";
    case "TARGET_LOST":
      return "目标窗口已关闭，请重新选择";
    case "TIMEOUT":
      return "截图超时，请重试";
    case "FOCUS_LOST":
    case "COPY_FAILED":
    case "CAPTURE_FAILED":
    case "RENDERER_CLOSED":
    case "EXPORT_FAILED":
    case "INTERNAL_ERROR":
    default:
      return "截图失败，请重试";
  }
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface DisplayInfo {
  id: number;
  bounds: Rect;
  scaleFactor: number;
}

export interface CapturedDisplay extends DisplayInfo {
  pixelSize: Size;
  pngDataUrl: string;
}

export type WindowRegionKind = "window" | "titlebar" | "content";

export interface WindowRegion {
  kind: WindowRegionKind;
  bounds: Rect;
}

export interface WindowCandidate {
  /** Native HWND (> 0) for external windows, or negative webContents id for PiBuddy windows. */
  windowId: number;
  nativeWindowId?: number;
  pid: number;
  appName: string;
  title: string;
  bounds: Rect;
  regions: WindowRegion[];
  z: number;
}

export interface OverlayEditingState {
  displayId: number;
  source: "display" | "window";
  imagePixelSize: Size;
  imageBounds: Rect;
  region: Rect;
  pixelSize: Size;
  confirming: boolean;
}

export interface EditingCanvas extends OverlayEditingState {
  imageDataUrl: string;
}

export interface OverlaySnapshot {
  protocolVersion: number;
  sessionId: string;
  phase: "selecting" | "editing" | "confirming";
  displayId: number;
  displayBounds: Rect;
  pngDataUrl: string;
  pixelSize: Size;
  displays: Array<DisplayInfo & { pixelSize: Size }>;
  windows: WindowCandidate[];
  windowsReady: boolean;
  editing?: OverlayEditingState;
  confirming?: boolean;
}

export type OverlayPushMessage =
  | { type: "session"; snapshot: OverlaySnapshot }
  | { type: "windows"; windows: WindowCandidate[] }
  | { type: "session-ended"; reason: string };

export type OverlayInputMessage =
  | { type: "painted" }
  | { type: "region-start"; point: Point }
  | { type: "region-end"; point: Point }
  | { type: "select"; candidateId: string; point: Point }
  | { type: "cancel" }
  | { type: "confirm"; png: Uint8Array }
  | { type: "export-failed" };
