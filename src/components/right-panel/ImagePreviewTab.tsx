import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { t } from "../../lib/i18n";

const MIN_SCALE = 0.25;
const MAX_SCALE = 8;

function clampScale(value: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
}

export function ImageCanvas({ src, alt }: { src: string; alt: string }) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ pointerId: number; x: number; y: number; ox: number; oy: number } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    dragRef.current = null;
    setDragging(false);
  }, [src]);

  useEffect(() => {
    if (scale > 1) return;
    setOffset((prev) => (prev.x === 0 && prev.y === 0 ? prev : { x: 0, y: 0 }));
  }, [scale]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      setScale((prev) => clampScale(prev * (event.deltaY < 0 ? 1.15 : 0.87)));
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (scale <= 1 || event.button !== 0) return;
    event.preventDefault();
    dragRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, ox: offset.x, oy: offset.y };
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLImageElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setOffset({ x: drag.ox + event.clientX - drag.x, y: drag.oy + event.clientY - drag.y });
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLImageElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return (
    <div className="rp-image-canvas">
      <div className="rp-image-stage" ref={stageRef}>
        <img
          className="rp-image-view"
          src={src}
          alt={alt}
          draggable={false}
          style={{
            transform: `translate(${scale > 1 ? offset.x : 0}px, ${scale > 1 ? offset.y : 0}px) scale(${scale})`,
            cursor: scale > 1 ? (dragging ? "grabbing" : "grab") : "default",
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        />
        <div className="rp-image-controls">
          <button
            type="button"
            className="rp-icon-btn"
            title={t("缩小")}
            aria-label={t("缩小")}
            onClick={() => setScale((prev) => clampScale(prev / 1.25))}
          >
            <ZoomOut size={14} />
          </button>
          <button
            type="button"
            className="rp-image-zoom"
            title={t("重置缩放（适应窗口）")}
            aria-label={t("重置缩放")}
            onClick={() => {
              setScale(1);
              setOffset({ x: 0, y: 0 });
            }}
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            className="rp-icon-btn"
            title={t("放大")}
            aria-label={t("放大")}
            onClick={() => setScale((prev) => clampScale(prev * 1.25))}
          >
            <ZoomIn size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function ImagePreviewTab({ src, name }: { src: string; name: string }) {
  return (
    <div className="rp-file-preview">
      <div className="rp-toolbar">
        <span className="rp-toolbar-title" title={name}>
          {name}
        </span>
      </div>
      <ImageCanvas src={src} alt={name} />
    </div>
  );
}
