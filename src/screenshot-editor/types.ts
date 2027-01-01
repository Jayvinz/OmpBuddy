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

export type WindowRegionKind = "window" | "titlebar" | "content";

export interface WindowRegion {
  kind: WindowRegionKind;
  bounds: Rect;
}

export interface WindowCandidate {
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

export interface OverlaySnapshot {
  protocolVersion: number;
  sessionId: string;
  phase: "selecting" | "editing" | "confirming";
  displayId: number;
  displayBounds: Rect;
  pngDataUrl: string;
  pixelSize: Size;
  displays: Array<{ id: number; bounds: Rect; scaleFactor: number; pixelSize: Size }>;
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

export interface ScreenshotOverlayApi {
  ready: (displayId: number, protocolVersion: number) => Promise<unknown>;
  input: (payload: OverlayInputMessage) => void;
  onPush: (callback: (message: OverlayPushMessage) => void) => () => void;
}

declare global {
  interface Window {
    ompbuddyScreenshot?: ScreenshotOverlayApi;
  }
}
