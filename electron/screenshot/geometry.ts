import type { DisplayInfo, Point, Rect, Size, WindowCandidate, WindowRegion, WindowRegionKind } from "./types";

export const MIN_SELECTION_DIP = 4;
export const MIN_WINDOW_WIDTH_DIP = 40;
export const MIN_WINDOW_HEIGHT_DIP = 30;

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function intersectRects(a: Rect, b: Rect): Rect | undefined {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  if (right <= x || bottom <= y) return undefined;
  return { x, y, width: right - x, height: bottom - y };
}

export function sameRect(a: Rect, b: Rect, tolerance = 1): boolean {
  return (
    Math.abs(a.x - b.x) <= tolerance &&
    Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.width - b.width) <= tolerance &&
    Math.abs(a.height - b.height) <= tolerance
  );
}

export function containsPoint(bounds: Rect, point: Point): boolean {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

export function containsRect(outer: Rect, inner: Rect, tolerance = 1): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    inner.x + inner.width <= outer.x + outer.width + tolerance &&
    inner.y + inner.height <= outer.y + outer.height + tolerance
  );
}

export function rectArea(rect: Rect): number {
  return Math.max(0, rect.width) * Math.max(0, rect.height);
}

export function coverageRatio(inner: Rect, outer: Rect): number {
  if (outer.width <= 0 || outer.height <= 0) return 0;
  const overlap = intersectRects(inner, outer);
  return overlap ? rectArea(overlap) / rectArea(outer) : 0;
}

export function rectDistance(a: Rect, b: Rect): number {
  return (
    Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.width - b.width) + Math.abs(a.height - b.height)
  );
}

export function deriveWindowRegions(frame: Rect, client?: Rect): WindowRegion[] {
  if (frame.width <= 0 || frame.height <= 0) return [];
  const regions: WindowRegion[] = [{ kind: "window", bounds: frame }];
  const content = client ? intersectRects(client, frame) : undefined;
  if (!content) return regions;
  if (content.y - frame.y >= 12) {
    regions.unshift({
      kind: "titlebar",
      bounds: { x: frame.x, y: frame.y, width: frame.width, height: content.y - frame.y },
    });
  }
  if (!sameRect(content, frame, 1)) {
    regions.push({ kind: "content", bounds: content });
  }
  return regions;
}

export function windowOuterBounds(candidate: WindowCandidate): Rect {
  return candidate.regions.find((region) => region.kind === "window")?.bounds ?? candidate.bounds;
}

export function regionAtPoint(regions: WindowRegion[], point: Point): WindowRegion | undefined {
  let best: WindowRegion | undefined;
  let bestArea = Number.POSITIVE_INFINITY;
  for (const region of regions) {
    if (!containsPoint(region.bounds, point)) continue;
    const area = rectArea(region.bounds);
    if (area < bestArea) {
      best = region;
      bestArea = area;
    }
  }
  return best;
}

export interface WindowHit {
  window: WindowCandidate;
  region: WindowRegionKind;
  regionBounds: Rect;
}

export function pickHit(windows: WindowCandidate[], point: Point): WindowHit | undefined {
  let best: WindowCandidate | undefined;
  for (const candidate of windows) {
    if (!containsPoint(windowOuterBounds(candidate), point)) continue;
    if (!best || candidate.z > best.z) best = candidate;
  }
  if (!best) return undefined;
  const region = regionAtPoint(best.regions, point);
  return {
    window: best,
    region: region?.kind ?? "window",
    regionBounds: region?.bounds ?? windowOuterBounds(best),
  };
}

export function normalizeDragRegion(displayBounds: Rect, start: Point, end: Point, minSize = MIN_SELECTION_DIP): Rect {
  const startX = clamp(start.x, displayBounds.x, displayBounds.x + displayBounds.width);
  const startY = clamp(start.y, displayBounds.y, displayBounds.y + displayBounds.height);
  const endX = clamp(end.x, displayBounds.x, displayBounds.x + displayBounds.width);
  const endY = clamp(end.y, displayBounds.y, displayBounds.y + displayBounds.height);
  const dirX = endX >= startX ? 1 : -1;
  const dirY = endY >= startY ? 1 : -1;
  const width = Math.min(displayBounds.width, Math.max(Math.abs(endX - startX), minSize));
  const height = Math.min(displayBounds.height, Math.max(Math.abs(endY - startY), minSize));
  const rawX = dirX > 0 ? startX : startX - width;
  const rawY = dirY > 0 ? startY : startY - height;
  return {
    x: clamp(rawX, displayBounds.x, displayBounds.x + displayBounds.width - width),
    y: clamp(rawY, displayBounds.y, displayBounds.y + displayBounds.height - height),
    width,
    height,
  };
}

export function computePixelSize(region: Rect, imageBounds: Rect, imagePixelSize: Size): Size {
  const scaleX = imageBounds.width > 0 ? imagePixelSize.width / imageBounds.width : 1;
  const scaleY = imageBounds.height > 0 ? imagePixelSize.height / imageBounds.height : 1;
  return {
    width: Math.max(1, Math.round(region.width * scaleX)),
    height: Math.max(1, Math.round(region.height * scaleY)),
  };
}

export function displayTopologySignature(displays: DisplayInfo[]): string {
  return displays
    .map((display) => `${display.id}:${display.bounds.x},${display.bounds.y},${display.bounds.width},${display.bounds.height}@${display.scaleFactor}`)
    .sort()
    .join("|");
}
