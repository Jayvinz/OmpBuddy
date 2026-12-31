import type { Point, Rect, Size, WindowCandidate, WindowRegionKind } from "./types";

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function containsPoint(bounds: Rect, point: Point): boolean {
  return (
    point.x >= bounds.x &&
    point.x <= bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y <= bounds.y + bounds.height
  );
}

export function sameRect(a: Rect, b: Rect, tolerance = 1): boolean {
  return (
    Math.abs(a.x - b.x) <= tolerance &&
    Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.width - b.width) <= tolerance &&
    Math.abs(a.height - b.height) <= tolerance
  );
}

export function windowOuterBounds(candidate: WindowCandidate): Rect {
  return candidate.regions.find((region) => region.kind === "window")?.bounds ?? candidate.bounds;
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
  let regionKind: WindowRegionKind = "window";
  let regionBounds = windowOuterBounds(best);
  let bestArea = Number.POSITIVE_INFINITY;
  for (const region of best.regions) {
    if (!containsPoint(region.bounds, point)) continue;
    const area = region.bounds.width * region.bounds.height;
    if (area < bestArea) {
      bestArea = area;
      regionKind = region.kind;
      regionBounds = region.bounds;
    }
  }
  return { window: best, region: regionKind, regionBounds };
}

export function maskPath(width: number, height: number, hole?: Rect): string {
  const full = `M0 0 H${width} V${height} H0 Z`;
  if (!hole || hole.width <= 0 || hole.height <= 0) return full;
  const x = Math.max(0, Math.min(width, hole.x));
  const y = Math.max(0, Math.min(height, hole.y));
  const right = Math.max(x, Math.min(width, hole.x + hole.width));
  const bottom = Math.max(y, Math.min(height, hole.y + hole.height));
  return `${full} M${x} ${y} H${right} V${bottom} H${x} Z`;
}

export function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  };
}

export type SelectHit =
  | {
      kind: "window";
      candidateId: string;
      window: WindowCandidate;
      region: WindowRegionKind;
      regionBounds: Rect;
    }
  | { kind: "display"; candidateId: string; regionBounds: Rect };

export function pickSelectHit(
  windows: WindowCandidate[],
  point: Point,
  displayId: number,
  displayBounds: Rect,
): SelectHit {
  const hit = pickHit(windows, point);
  if (hit) {
    return {
      kind: "window",
      candidateId: `window:${hit.window.windowId}`,
      window: hit.window,
      region: hit.region,
      regionBounds: hit.regionBounds,
    };
  }
  return {
    kind: "display",
    candidateId: `display:${displayId}`,
    regionBounds: displayBounds,
  };
}

export function normalizeDragRect(displayBounds: Rect, start: Point, end: Point, minSize = 4): Rect {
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

export function resizeRegion(
  start: Rect,
  dir: string,
  dx: number,
  dy: number,
  bounds: Rect,
  minSize = 8,
): Rect {
  let left = start.x;
  let top = start.y;
  let right = start.x + start.width;
  let bottom = start.y + start.height;
  if (dir.includes("w")) left = clamp(left + dx, bounds.x, right - minSize);
  if (dir.includes("e")) right = clamp(right + dx, left + minSize, bounds.x + bounds.width);
  if (dir.includes("n")) top = clamp(top + dy, bounds.y, bottom - minSize);
  if (dir.includes("s")) bottom = clamp(bottom + dy, top + minSize, bounds.y + bounds.height);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

export function computePixelSize(region: Rect, imageBounds: Rect, imagePixelSize: Size): Size {
  const scaleX = imageBounds.width > 0 ? imagePixelSize.width / imageBounds.width : 1;
  const scaleY = imageBounds.height > 0 ? imagePixelSize.height / imageBounds.height : 1;
  return {
    width: Math.max(1, Math.round(region.width * scaleX)),
    height: Math.max(1, Math.round(region.height * scaleY)),
  };
}
