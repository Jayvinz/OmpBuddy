import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type SyntheticEvent,
} from "react";
import {
  clamp,
  maskPath,
  normalizeDragRect,
  pickSelectHit,
  windowOuterBounds,
} from "./geometry";
import type { OverlayInputMessage, OverlaySnapshot, Point, Rect } from "./types";

const MAGNIFIER_SIZE = 135;
const MAGNIFIER_LABEL_HEIGHT = 22;

function sendInput(message: OverlayInputMessage): void {
  window.pibuddyScreenshot?.input(message);
}

function localStyle(rect: Rect, displayBounds: Rect): CSSProperties {
  return {
    left: rect.x - displayBounds.x,
    top: rect.y - displayBounds.y,
    width: rect.width,
    height: rect.height,
  };
}

export function SelectingView({
  snapshot,
  displayId,
}: {
  snapshot: OverlaySnapshot;
  displayId: number;
}) {
  const displayBounds = snapshot.displayBounds;
  const rootRef = useRef<HTMLDivElement>(null);
  const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const magnifierRef = useRef<HTMLCanvasElement>(null);
  const paintedRef = useRef(false);
  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [dragStart, setDragStart] = useState<Point | null>(null);
  const [dragCurrent, setDragCurrent] = useState<Point | null>(null);

  const dragDistance =
    dragStart && dragCurrent ? Math.hypot(dragCurrent.x - dragStart.x, dragCurrent.y - dragStart.y) : 0;
  const dragging = dragStart !== null && dragCurrent !== null && dragDistance >= 4;
  const dragRegion =
    dragging && dragStart && dragCurrent
      ? normalizeDragRect(displayBounds, dragStart, dragCurrent, 4)
      : null;
  const hover = useMemo(
    () =>
      pointer && !dragging
        ? pickSelectHit(snapshot.windows, pointer, displayId, displayBounds)
        : null,
    [pointer, dragging, snapshot.windows, displayId, displayBounds],
  );

  const scaleX = displayBounds.width > 0 ? snapshot.pixelSize.width / displayBounds.width : 1;
  const scaleY = displayBounds.height > 0 ? snapshot.pixelSize.height / displayBounds.height : 1;
  const sizeSource = dragRegion ?? hover?.regionBounds ?? null;
  const targetWidth = sizeSource ? Math.max(1, Math.round(sizeSource.width * scaleX)) : 0;
  const targetHeight = sizeSource ? Math.max(1, Math.round(sizeSource.height * scaleY)) : 0;

  const toGlobal = (event: ReactPointerEvent<HTMLDivElement>): Point => {
    const rect = rootRef.current?.getBoundingClientRect();
    const left = rect?.left ?? 0;
    const top = rect?.top ?? 0;
    return {
      x: displayBounds.x + (event.clientX - left),
      y: displayBounds.y + (event.clientY - top),
    };
  };

  useEffect(() => {
    if (!imageReady || paintedRef.current) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (paintedRef.current) return;
        paintedRef.current = true;
        sendInput({ type: "painted" });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [imageReady]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      sendInput({ type: "cancel" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!pointer || !imageReady || imageError) return;
    const sample = sampleCanvasRef.current;
    const canvas = magnifierRef.current;
    if (!sample || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const srcScaleX = sample.width / displayBounds.width;
    const srcScaleY = sample.height / displayBounds.height;
    const px = (pointer.x - displayBounds.x) * srcScaleX;
    const py = (pointer.y - displayBounds.y) * srcScaleY;
    const sampleSize = 15;
    const left = clamp(Math.floor(px - sampleSize / 2), 0, Math.max(0, sample.width - sampleSize));
    const top = clamp(Math.floor(py - sampleSize / 2), 0, Math.max(0, sample.height - sampleSize));
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    if (sample.width >= sampleSize && sample.height >= sampleSize) {
      ctx.drawImage(sample, left, top, sampleSize, sampleSize, 0, 0, canvas.width, canvas.height);
    }
    const cell = canvas.width / sampleSize;
    const cx = (px - left) * cell;
    const cy = (py - top) * cell;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.floor(cx / cell) * cell, Math.floor(cy / cell) * cell, cell, cell);
  }, [pointer, imageReady, imageError, displayBounds, snapshot.pixelSize]);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || dragStart || imageError) return;
    const point = toGlobal(event);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    setPointer(point);
    setDragStart(point);
    setDragCurrent(point);
    sendInput({ type: "region-start", point });
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const point = toGlobal(event);
    setPointer(point);
    if (dragStart) setDragCurrent(point);
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const point = toGlobal(event);
    const start = dragStart;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* ignore */
    }
    setDragStart(null);
    setDragCurrent(null);
    setPointer(point);
    const distance = Math.hypot(point.x - start.x, point.y - start.y);
    if (distance >= 4) {
      sendInput({ type: "region-end", point });
      return;
    }
    const hit = pickSelectHit(snapshot.windows, point, displayId, displayBounds);
    sendInput({ type: "select", candidateId: hit.candidateId, point });
  };

  const handlePointerCancel = () => {
    setDragStart(null);
    setDragCurrent(null);
  };

  const handlePointerLeave = () => {
    if (!dragStart) setPointer(null);
  };

  const handleImageLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const image = event.currentTarget;
    const canvas = document.createElement("canvas");
    canvas.width = snapshot.pixelSize.width;
    canvas.height = snapshot.pixelSize.height;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      sampleCanvasRef.current = canvas;
    }
    setImageReady(true);
    setImageError(false);
  };

  const handleImageError = () => {
    setImageReady(true);
    setImageError(true);
  };

  const maskHole = dragRegion ? toLocalStyleRect(dragRegion, displayBounds) : undefined;
  const hoverWindow = hover?.kind === "window" ? hover : null;
  const hoverLabel = hoverWindow ? hoverWindow.window.title || hoverWindow.window.appName || "窗口" : "";
  let magLeft = 0;
  let magTop = 0;
  if (pointer) {
    const localX = pointer.x - displayBounds.x;
    const localY = pointer.y - displayBounds.y;
    magLeft = localX + 20;
    if (magLeft + MAGNIFIER_SIZE + 10 > displayBounds.width - 8) magLeft = localX - MAGNIFIER_SIZE - 12;
    magTop = localY + 20;
    if (magTop + MAGNIFIER_SIZE + MAGNIFIER_LABEL_HEIGHT + 10 > displayBounds.height - 8) {
      magTop = localY - MAGNIFIER_SIZE - MAGNIFIER_LABEL_HEIGHT - 12;
    }
    magLeft = clamp(magLeft, 8, Math.max(8, displayBounds.width - MAGNIFIER_SIZE - 8));
    magTop = clamp(magTop, 8, Math.max(8, displayBounds.height - MAGNIFIER_SIZE - MAGNIFIER_LABEL_HEIGHT - 8));
  }

  return (
    <div
      ref={rootRef}
      className="ss-root ss-selecting"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={handlePointerLeave}
    >
      {snapshot.pngDataUrl && (
        <img
          className="ss-image"
          src={snapshot.pngDataUrl}
          alt=""
          draggable={false}
          onLoad={handleImageLoad}
          onError={handleImageError}
        />
      )}
      <svg
        className="ss-mask"
        width="100%"
        height="100%"
        viewBox={`0 0 ${displayBounds.width} ${displayBounds.height}`}
        preserveAspectRatio="none"
      >
        <path d={maskPath(displayBounds.width, displayBounds.height, maskHole)} fill="rgba(0, 0, 0, 0.32)" fillRule="evenodd" />
      </svg>
      {hoverWindow && !dragging && (
        <>
          <div className="ss-hover-window" style={localStyle(windowOuterBounds(hoverWindow.window), displayBounds)} />
          <div className="ss-hover-region" style={localStyle(hoverWindow.regionBounds, displayBounds)} />
          {hoverLabel && (
            <div
              className="ss-hover-label"
              style={{
                left: clamp(
                  hoverWindow.regionBounds.x - displayBounds.x,
                  8,
                  Math.max(8, displayBounds.width - 260),
                ),
                top:
                  hoverWindow.regionBounds.y - displayBounds.y >= 30
                    ? hoverWindow.regionBounds.y - displayBounds.y - 26
                    : hoverWindow.regionBounds.y - displayBounds.y + 8,
              }}
            >
              {hoverLabel}
            </div>
          )}
        </>
      )}
      {dragRegion && (
        <>
          <div className="ss-selection" style={localStyle(dragRegion, displayBounds)} />
          <div
            className="ss-size-label"
            style={{
              left: clamp(
                dragRegion.x - displayBounds.x + dragRegion.width - 90,
                8,
                Math.max(8, displayBounds.width - 110),
              ),
              top: clamp(
                dragRegion.y - displayBounds.y + dragRegion.height + 8,
                8,
                Math.max(8, displayBounds.height - 32),
              ),
            }}
          >
            {targetWidth} × {targetHeight}
          </div>
        </>
      )}
      {!dragRegion && sizeSource && pointer && (
        <div
          className="ss-size-label"
          style={{
            left: clamp(pointer.x - displayBounds.x + 16, 8, Math.max(8, displayBounds.width - 110)),
            top: clamp(pointer.y - displayBounds.y + 16, 8, Math.max(8, displayBounds.height - 32)),
          }}
        >
          {targetWidth} × {targetHeight}
        </div>
      )}
      {pointer && imageReady && !imageError && (
        <div className="ss-magnifier" style={{ left: magLeft, top: magTop }}>
          <canvas ref={magnifierRef} width={MAGNIFIER_SIZE} height={MAGNIFIER_SIZE} />
          {sizeSource && (
            <span>
              {targetWidth} × {targetHeight}
            </span>
          )}
        </div>
      )}
      <div className="ss-hint">拖拽选择区域，点击选择窗口 · Esc 取消</div>
      {imageError && <div className="ss-error">无法显示屏幕截图</div>}
    </div>
  );
}

function toLocalStyleRect(rect: Rect, displayBounds: Rect): Rect {
  return {
    x: rect.x - displayBounds.x,
    y: rect.y - displayBounds.y,
    width: rect.width,
    height: rect.height,
  };
}
