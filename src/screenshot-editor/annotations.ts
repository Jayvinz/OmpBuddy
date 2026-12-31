import type { Point, Rect, Size } from "./types";

export type AnnotationTool = "rect" | "ellipse" | "arrow" | "freedraw" | "mosaic" | "text";

export type Mark =
  | { id: string; kind: "rect" | "ellipse"; start: Point; end: Point; color: string; width: number }
  | { id: string; kind: "arrow"; start: Point; end: Point; color: string; width: number }
  | { id: string; kind: "freedraw"; points: Point[]; color: string; width: number }
  | { id: string; kind: "mosaic"; points: Array<{ x: number; y: number; radius: number }> }
  | { id: string; kind: "text"; point: Point; text: string; color: string; fontSize: number };

export const ANNOTATION_COLORS: Array<{ value: string; label: string }> = [
  { value: "#ff453a", label: "红色" },
  { value: "#ffd60a", label: "黄色" },
  { value: "#32d74b", label: "绿色" },
  { value: "#0a84ff", label: "蓝色" },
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
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const block = Math.max(4, Math.round(10 * ((scaleX + scaleY) / 2)));
  const avgScale = (scaleX + scaleY) / 2;
  for (const mark of marks) {
    if (mark.kind !== "mosaic") continue;
    let minX = Number.POSITIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const point of mark.points) {
      const cx = (point.x - regionOffset.x) * scaleX;
      const cy = (point.y - regionOffset.y) * scaleY;
      const r = point.radius * avgScale;
      minX = Math.min(minX, cx - r);
      minY = Math.min(minY, cy - r);
      maxX = Math.max(maxX, cx + r);
      maxY = Math.max(maxY, cy + r);
    }
    if (!Number.isFinite(minX)) continue;
    const startX = Math.max(0, Math.floor(minX / block) * block);
    const startY = Math.max(0, Math.floor(minY / block) * block);
    const endX = Math.min(width, Math.ceil(maxX));
    const endY = Math.min(height, Math.ceil(maxY));
    for (let by = startY; by < endY; by += block) {
      for (let bx = startX; bx < endX; bx += block) {
        const centerX = bx + block / 2;
        const centerY = by + block / 2;
        let inside = false;
        for (const point of mark.points) {
          const dx = centerX - (point.x - regionOffset.x) * scaleX;
          const dy = centerY - (point.y - regionOffset.y) * scaleY;
          const r = point.radius * avgScale;
          if (dx * dx + dy * dy <= r * r) {
            inside = true;
            break;
          }
        }
        if (!inside) continue;
        const sx = Math.min(width - 1, Math.max(0, bx));
        const sy = Math.min(height - 1, Math.max(0, by));
        const si = (sy * width + sx) * 4;
        const r = data[si];
        const g = data[si + 1];
        const b = data[si + 2];
        const a = data[si + 3];
        const x2 = Math.min(width, bx + block);
        const y2 = Math.min(height, by + block);
        for (let y = by; y < y2; y += 1) {
          for (let x = bx; x < x2; x += 1) {
            const oi = (y * width + x) * 4;
            data[oi] = r;
            data[oi + 1] = g;
            data[oi + 2] = b;
            data[oi + 3] = a;
          }
        }
      }
    }
  }
  ctx.putImageData(imageData, 0, 0);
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
