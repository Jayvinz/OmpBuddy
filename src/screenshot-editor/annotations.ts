import type { Point, Rect, Size } from "./types";
import { t } from "../lib/i18n";

export type AnnotationTool = "rect" | "ellipse" | "arrow" | "freedraw" | "mosaic" | "text";

export type Mark =
  | { id: string; kind: "rect" | "ellipse"; start: Point; end: Point; color: string; width: number }
  | { id: string; kind: "arrow"; start: Point; end: Point; color: string; width: number }
  | { id: string; kind: "freedraw"; points: Point[]; color: string; width: number }
  | { id: string; kind: "mosaic"; points: Array<{ x: number; y: number; radius: number }> }
  | { id: string; kind: "text"; point: Point; text: string; color: string; fontSize: number };

export const ANNOTATION_COLORS: Array<{ value: string; label: string }> = [
  { value: "#ff453a", label: t("红色") },
  { value: "#ffd60a", label: t("黄色") },
  { value: "#32d74b", label: t("绿色") },
  { value: "#0a84ff", label: t("蓝色") },
];

export const DEFAULT_COLOR = ANNOTATION_COLORS[0].value;
export const STROKE_WIDTH_DIP = 3;
export const MOSAIC_RADIUS_DIP = 12;
export const TEXT_FONT_SIZE_DIP = 16;

let markSeq = 0;

export function nextMarkId(): string {
  markSeq += 1;
  return `mark-${markSeq}`;
}

function drawArrow(
  ctx: CanvasRenderingContext2D,
  start: Point,
  end: Point,
): void {
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  ctx.lineTo(end.x, end.y);
  ctx.stroke();
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const head = 12;
  ctx.beginPath();
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(end.x - head * Math.cos(angle - Math.PI / 6), end.y - head * Math.sin(angle - Math.PI / 6));
  ctx.moveTo(end.x, end.y);
  ctx.lineTo(end.x - head * Math.cos(angle + Math.PI / 6), end.y - head * Math.sin(angle + Math.PI / 6));
  ctx.stroke();
}

export interface MosaicStamp {
  x: number;
  y: number;
  radius: number;
}

/** Block-aligned pixel box that covers every stamp, clamped to the canvas. */
export function mosaicBounds(
  width: number,
  height: number,
  stamps: MosaicStamp[],
  block: number,
): Rect | undefined {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const stamp of stamps) {
    minX = Math.min(minX, stamp.x - stamp.radius);
    minY = Math.min(minY, stamp.y - stamp.radius);
    maxX = Math.max(maxX, stamp.x + stamp.radius);
    maxY = Math.max(maxY, stamp.y + stamp.radius);
  }
  if (!Number.isFinite(minX)) return undefined;
  const x = Math.max(0, Math.floor(minX / block) * block);
  const y = Math.max(0, Math.floor(minY / block) * block);
  const right = Math.min(width, Math.ceil(maxX / block) * block);
  const bottom = Math.min(height, Math.ceil(maxY / block) * block);
  if (right <= x || bottom <= y) return undefined;
  return { x, y, width: right - x, height: bottom - y };
}

function applyMosaic(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  marks: Mark[],
  regionOffset: Point,
  scaleX: number,
  scaleY: number,
): void {
  if (marks.length === 0) return;
  const avgScale = (scaleX + scaleY) / 2;
  const block = Math.max(4, Math.round(10 * avgScale));
  const groups: Array<{ stamps: MosaicStamp[]; bounds: Rect }> = [];
  const allStamps: MosaicStamp[] = [];
  for (const mark of marks) {
    if (mark.kind !== "mosaic") continue;
    const stamps = mark.points.map((point) => ({
      x: (point.x - regionOffset.x) * scaleX,
      y: (point.y - regionOffset.y) * scaleY,
      radius: point.radius * avgScale,
    }));
    const bounds = mosaicBounds(width, height, stamps, block);
    if (!bounds) continue;
    groups.push({ stamps, bounds });
    allStamps.push(...stamps);
  }
  if (groups.length === 0) return;
  const box = mosaicBounds(width, height, allStamps, block);
  if (!box) return;
  // Only read/write the mosaic box; large selections would otherwise copy the whole canvas on every pointer move.
  const imageData = ctx.getImageData(box.x, box.y, box.width, box.height);
  const data = imageData.data;
  for (const group of groups) {
    const endX = group.bounds.x + group.bounds.width;
    const endY = group.bounds.y + group.bounds.height;
    for (let by = group.bounds.y; by < endY; by += block) {
      for (let bx = group.bounds.x; bx < endX; bx += block) {
        const centerX = bx + block / 2;
        const centerY = by + block / 2;
        let inside = false;
        for (const stamp of group.stamps) {
          const dx = centerX - stamp.x;
          const dy = centerY - stamp.y;
          if (dx * dx + dy * dy <= stamp.radius * stamp.radius) {
            inside = true;
            break;
          }
        }
        if (!inside) continue;
        const lx = bx - box.x;
        const ly = by - box.y;
        const si = (ly * box.width + lx) * 4;
        const r = data[si];
        const g = data[si + 1];
        const b = data[si + 2];
        const a = data[si + 3];
        const x2 = Math.min(box.width, lx + block);
        const y2 = Math.min(box.height, ly + block);
        for (let y = ly; y < y2; y += 1) {
          for (let x = lx; x < x2; x += 1) {
            const oi = (y * box.width + x) * 4;
            data[oi] = r;
            data[oi + 1] = g;
            data[oi + 2] = b;
            data[oi + 3] = a;
          }
        }
      }
    }
  }
  ctx.putImageData(imageData, box.x, box.y);
}

function drawMarks(
  ctx: CanvasRenderingContext2D,
  marks: Mark[],
  regionOffset: Point,
  scaleX: number,
  scaleY: number,
): void {
  ctx.save();
  ctx.setTransform(scaleX, 0, 0, scaleY, -regionOffset.x * scaleX, -regionOffset.y * scaleY);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const mark of marks) {
    if (mark.kind === "mosaic") continue;
    if (mark.kind === "text") {
      ctx.save();
      ctx.fillStyle = mark.color;
      ctx.font = `${mark.fontSize}px "Microsoft YaHei", "Segoe UI", sans-serif`;
      ctx.textBaseline = "top";
      ctx.shadowColor = "rgba(0,0,0,0.55)";
      ctx.shadowBlur = 3;
      const lines = mark.text.split(/\r?\n/);
      lines.forEach((line, index) => {
        ctx.fillText(line, mark.point.x, mark.point.y + index * mark.fontSize * 1.3);
      });
      ctx.restore();
      continue;
    }
    ctx.strokeStyle = mark.color;
    ctx.lineWidth = mark.width;
    if (mark.kind === "rect") {
      const x = Math.min(mark.start.x, mark.end.x);
      const y = Math.min(mark.start.y, mark.end.y);
      ctx.strokeRect(x, y, Math.abs(mark.end.x - mark.start.x), Math.abs(mark.end.y - mark.start.y));
    } else if (mark.kind === "ellipse") {
      const cx = (mark.start.x + mark.end.x) / 2;
      const cy = (mark.start.y + mark.end.y) / 2;
      const rx = Math.abs(mark.end.x - mark.start.x) / 2;
      const ry = Math.abs(mark.end.y - mark.start.y) / 2;
      if (rx > 0 && ry > 0) {
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (mark.kind === "arrow") {
      drawArrow(ctx, mark.start, mark.end);
    } else if (mark.kind === "freedraw") {
      if (mark.points.length === 1) {
        const point = mark.points[0];
        ctx.beginPath();
        ctx.arc(point.x, point.y, mark.width / 2, 0, Math.PI * 2);
        ctx.fillStyle = mark.color;
        ctx.fill();
      } else if (mark.points.length > 1) {
        ctx.beginPath();
        ctx.moveTo(mark.points[0].x, mark.points[0].y);
        for (let i = 1; i < mark.points.length; i += 1) {
          ctx.lineTo(mark.points[i].x, mark.points[i].y);
        }
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

export type Tool = AnnotationTool;
export type DrawTool = Exclude<Tool, "text">;

export function createDraftMark(tool: DrawTool, point: Point, color: string, id: string): Mark {
  if (tool === "freedraw") {
    return { id, kind: "freedraw", points: [{ x: point.x, y: point.y }], color, width: STROKE_WIDTH_DIP };
  }
  if (tool === "mosaic") {
    return {
      id,
      kind: "mosaic",
      points: [{ x: point.x, y: point.y, radius: MOSAIC_RADIUS_DIP }],
    };
  }
  return {
    id,
    kind: tool,
    start: { x: point.x, y: point.y },
    end: { x: point.x, y: point.y },
    color,
    width: STROKE_WIDTH_DIP,
  };
}

export function updateDraftMark(mark: Mark, point: Point): Mark {
  if (mark.kind === "rect" || mark.kind === "ellipse" || mark.kind === "arrow") {
    return { ...mark, end: { x: point.x, y: point.y } };
  }
  if (mark.kind === "freedraw") {
    const last = mark.points[mark.points.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < 1.5) return mark;
    return { ...mark, points: [...mark.points, { x: point.x, y: point.y }] };
  }
  if (mark.kind === "mosaic") {
    const last = mark.points[mark.points.length - 1];
    if (last && Math.hypot(point.x - last.x, point.y - last.y) < MOSAIC_RADIUS_DIP * 0.4) return mark;
    return {
      ...mark,
      points: [...mark.points, { x: point.x, y: point.y, radius: MOSAIC_RADIUS_DIP }],
    };
  }
  return mark;
}

export interface RenderEditingOptions {
  canvas: HTMLCanvasElement;
  image: HTMLImageElement;
  imageBounds: Rect;
  imagePixelSize: Size;
  region: Rect;
  marks: Mark[];
  draft?: Mark | null;
}

export function renderEditingCanvas(options: RenderEditingOptions): Size {
  const { canvas, image, imageBounds, imagePixelSize, region, marks, draft } = options;
  const scaleX = imageBounds.width > 0 ? imagePixelSize.width / imageBounds.width : 1;
  const scaleY = imageBounds.height > 0 ? imagePixelSize.height / imageBounds.height : 1;
  const width = Math.max(1, Math.round(region.width * scaleX));
  const height = Math.max(1, Math.round(region.height * scaleY));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { width, height };
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const regionOffset = { x: region.x - imageBounds.x, y: region.y - imageBounds.y };
  const sx = regionOffset.x * scaleX;
  const sy = regionOffset.y * scaleY;
  const sw = region.width * scaleX;
  const sh = region.height * scaleY;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
  const all = draft ? [...marks, draft] : marks;
  const mosaicMarks = all.filter((mark) => mark.kind === "mosaic");
  applyMosaic(ctx, width, height, mosaicMarks, regionOffset, scaleX, scaleY);
  drawMarks(
    ctx,
    all.filter((mark) => mark.kind !== "mosaic"),
    regionOffset,
    scaleX,
    scaleY,
  );
  return { width, height };
}
