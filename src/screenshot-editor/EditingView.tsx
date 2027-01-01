import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Check,
  Circle,
  Grid3X3,
  GripVertical,
  PenLine,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from "lucide-react";
import {
  ANNOTATION_COLORS,
  createDraftMark,
  DEFAULT_COLOR,
  nextMarkId,
  renderEditingCanvas,
  TEXT_FONT_SIZE_DIP,
  updateDraftMark,
  type AnnotationTool,
  type Mark,
} from "./annotations";
import { clamp, computePixelSize, maskPath, resizeRegion } from "./geometry";
import type { OverlayInputMessage, OverlaySnapshot, Point, Rect } from "./types";
import { t } from "../lib/i18n";

const STROKE_COLORS = ANNOTATION_COLORS;

const TOOL_BUTTONS: Array<{ id: AnnotationTool; label: string; icon: ReactNode }> = [
  { id: "rect", label: t("矩形"), icon: <Square size={16} /> },
  { id: "ellipse", label: t("椭圆"), icon: <Circle size={16} /> },
  { id: "arrow", label: t("箭头"), icon: <ArrowUpRight size={16} /> },
  { id: "freedraw", label: t("自由绘制"), icon: <PenLine size={16} /> },
  { id: "mosaic", label: t("马赛克"), icon: <Grid3X3 size={16} /> },
  { id: "text", label: t("文字"), icon: <Type size={16} /> },
];

const RESIZE_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

function sendInput(message: OverlayInputMessage): void {
  window.ompbuddyScreenshot?.input(message);
}

export function EditingView({ snapshot }: { snapshot: OverlaySnapshot }) {
  const displayBounds = snapshot.displayBounds;
  const editing = snapshot.editing;
  const imageBounds = editing?.imageBounds ?? displayBounds;
  const imagePixelSize = editing?.imagePixelSize ?? snapshot.pixelSize;
  const initialRegion = editing?.region ?? displayBounds;

  const [region, setRegion] = useState<Rect>(() => ({ ...initialRegion }));
  const [history, setHistory] = useState<{ entries: Mark[][]; index: number }>({ entries: [[]], index: 0 });
  const marks = history.entries[history.index] ?? [];
  const [draft, setDraft] = useState<Mark | null>(null);
  const [tool, setTool] = useState<AnnotationTool>("rect");
  const [color, setColor] = useState(DEFAULT_COLOR);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [imageReady, setImageReady] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [textEditor, setTextEditor] = useState<{
    x: number;
    y: number;
    imageX: number;
    imageY: number;
    value: string;
  } | null>(null);
  const [toolbarSize, setToolbarSize] = useState({ width: 0, height: 0 });
  const [toolbarOffset, setToolbarOffset] = useState({ x: 0, y: 0 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const textCommittedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (cancelled) return;
      setImage(image);
      setImageReady(true);
      setImageError(false);
    };
    image.onerror = () => {
      if (cancelled) return;
      setImageReady(true);
      setImageError(true);
    };
    image.src = snapshot.pngDataUrl;
    return () => {
      cancelled = true;
      image.onload = null;
      image.onerror = null;
    };
  }, [snapshot.pngDataUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (!image) {
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }
    renderEditingCanvas({ canvas, image, imageBounds, imagePixelSize, region, marks, draft });
  }, [image, imageBounds, imagePixelSize, region, marks, draft]);

  useLayoutEffect(() => {
    const element = toolbarRef.current;
    if (!element) return;
    const update = () => setToolbarSize({ width: element.offsetWidth, height: element.offsetHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const commitMarks = (next: Mark[]) => {
    setHistory((prev) => {
      const entries = prev.entries.slice(0, prev.index + 1);
      entries.push(next);
      if (entries.length > 60) entries.shift();
      return { entries, index: entries.length - 1 };
    });
  };

  const undo = () => {
    setHistory((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev));
  };

  const redo = () => {
    setHistory((prev) => (prev.index < prev.entries.length - 1 ? { ...prev, index: prev.index + 1 } : prev));
  };

  const deleteLast = () => {
    if (marks.length === 0) return;
    commitMarks(marks.slice(0, -1));
  };

  const commitText = () => {
    if (!textEditor || textCommittedRef.current) return;
    textCommittedRef.current = true;
    const value = textEditor.value.trim();
    if (value) {
      const mark: Mark = {
        id: nextMarkId(),
        kind: "text",
        point: { x: textEditor.imageX, y: textEditor.imageY },
        text: value,
        color,
        fontSize: TEXT_FONT_SIZE_DIP,
      };
      commitMarks([...marks, mark]);
    }
    setTextEditor(null);
  };

  const regionOffset: Point = {
    x: region.x - imageBounds.x,
    y: region.y - imageBounds.y,
  };

  const pointFromEvent = (event: ReactPointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    const localX = clamp(event.clientX - rect.left, 0, region.width);
    const localY = clamp(event.clientY - rect.top, 0, region.height);
    return { x: regionOffset.x + localX, y: regionOffset.y + localY };
  };

  const handleCanvasPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || submitting || snapshot.confirming || !imageReady || imageError) return;
    if (textEditor) {
      commitText();
      return;
    }
    const point = pointFromEvent(event);
    if (tool === "text") {
      const rect = event.currentTarget.getBoundingClientRect();
      textCommittedRef.current = false;
      setTextEditor({
        x: clamp(event.clientX - rect.left, 0, Math.max(0, region.width - 40)),
        y: clamp(event.clientY - rect.top, 0, Math.max(0, region.height - 24)),
        imageX: point.x,
        imageY: point.y,
        value: "",
      });
      return;
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    setDraft(createDraftMark(tool, point, color, nextMarkId()));
  };

  const handleCanvasPointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!draft) return;
    setDraft(updateDraftMark(draft, pointFromEvent(event)));
  };

  const handleCanvasPointerUp = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!draft) return;
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      /* ignore */
    }
    const finished = draft;
    setDraft(null);
    if (finished.kind === "rect" || finished.kind === "ellipse" || finished.kind === "arrow") {
      if (Math.hypot(finished.end.x - finished.start.x, finished.end.y - finished.start.y) < 2) return;
    }
    commitMarks([...marks, finished]);
  };

  const handleCanvasPointerCancel = () => {
    setDraft(null);
  };

  const startResize = (dir: string, event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    event.preventDefault();
    const startX = event.clientX;
    const startY = event.clientY;
    const startRegion = { ...region };
    const onMove = (moveEvent: PointerEvent) => {
      setRegion(resizeRegion(startRegion, dir, moveEvent.clientX - startX, moveEvent.clientY - startY, imageBounds, 8));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const startToolbarDrag = (event: ReactPointerEvent<HTMLSpanElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startY = event.clientY;
    const startOffset = { ...toolbarOffset };
    const onMove = (moveEvent: PointerEvent) => {
      setToolbarOffset({
        x: startOffset.x + moveEvent.clientX - startX,
        y: startOffset.y + moveEvent.clientY - startY,
      });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const handleTextKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      textCommittedRef.current = true;
      setTextEditor(null);
      return;
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      commitText();
    }
  };

  const handleConfirm = () => {
    if (submitting || snapshot.confirming || !imageReady || imageError) return;
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    setSubmitting(true);
    renderEditingCanvas({ canvas, image, imageBounds, imagePixelSize, region, marks, draft: null });
    canvas.toBlob((blob) => {
      if (!blob) {
        setSubmitting(false);
        sendInput({ type: "export-failed" });
        return;
      }
      blob
        .arrayBuffer()
        .then((buffer) => {
          sendInput({ type: "confirm", png: new Uint8Array(buffer) });
        })
        .catch(() => {
          setSubmitting(false);
          sendInput({ type: "export-failed" });
        });
    }, "image/png");
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (textEditor) return;
      if (event.key === "Escape") {
        event.preventDefault();
        sendInput({ type: "cancel" });
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && event.key.toLowerCase() === "y") {
        event.preventDefault();
        redo();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (marks.length === 0) return;
        event.preventDefault();
        deleteLast();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const toolbarWidth = toolbarSize.width || 460;
  const toolbarHeight = toolbarSize.height || 44;
  const viewportWidth = displayBounds.width;
  const viewportHeight = displayBounds.height;
  const regionLocalX = region.x - displayBounds.x;
  const regionLocalY = region.y - displayBounds.y;
  const belowTop = regionLocalY + region.height + 12;
  const aboveTop = regionLocalY - toolbarHeight - 12;
  const baseTop = belowTop + toolbarHeight <= viewportHeight - 8 ? belowTop : Math.max(8, aboveTop);
  const baseLeft = clamp(
    regionLocalX + region.width / 2 - toolbarWidth / 2,
    8,
    Math.max(8, viewportWidth - toolbarWidth - 8),
  );
  const toolbarLeft = clamp(baseLeft + toolbarOffset.x, 8, Math.max(8, viewportWidth - toolbarWidth - 8));
  const toolbarTop = clamp(baseTop + toolbarOffset.y, 8, Math.max(8, viewportHeight - toolbarHeight - 8));
  const targetPixelSize = computePixelSize(region, imageBounds, imagePixelSize);
  const maskHole: Rect = {
    x: region.x - displayBounds.x,
    y: region.y - displayBounds.y,
    width: region.width,
    height: region.height,
  };
  const busy = submitting || snapshot.confirming === true;

  return (
    <div className="ss-root ss-editing">
      <svg
        className="ss-mask"
        width="100%"
        height="100%"
        viewBox={`0 0 ${displayBounds.width} ${displayBounds.height}`}
        preserveAspectRatio="none"
      >
        <path
          d={maskPath(displayBounds.width, displayBounds.height, maskHole)}
          fill="rgba(0, 0, 0, 0.42)"
          fillRule="evenodd"
        />
      </svg>
      <div
        className="ss-edit-wrapper"
        style={{ left: regionLocalX, top: regionLocalY, width: region.width, height: region.height }}
      >
        <canvas
          ref={canvasRef}
          className="ss-edit-canvas"
          style={{ width: region.width, height: region.height, cursor: tool === "text" ? "text" : "crosshair" }}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerCancel}
        />
        {RESIZE_HANDLES.map((dir) => (
          <div
            key={dir}
            className={`ss-handle ss-handle-${dir}`}
            onPointerDown={(event) => startResize(dir, event)}
          />
        ))}
        {textEditor && (
          <textarea
            className="ss-text-input"
            style={{ left: textEditor.x, top: textEditor.y, color }}
            value={textEditor.value}
            onChange={(event) =>
              setTextEditor((prev) => (prev ? { ...prev, value: event.target.value } : prev))
            }
            onKeyDown={handleTextKeyDown}
            onBlur={commitText}
            autoFocus
            rows={1}
            spellCheck={false}
          />
        )}
      </div>
      <div
        ref={toolbarRef}
        className="ss-toolbar"
        style={{ left: toolbarLeft, top: toolbarTop }}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <span className="ss-toolbar-grip" title={t("拖动工具栏")} onPointerDown={startToolbarDrag}>
          <GripVertical size={16} />
        </span>
        {TOOL_BUTTONS.map((item) => (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            className={`ss-tool-btn${tool === item.id ? " is-active" : ""}`}
            onClick={() => setTool(item.id)}
          >
            {item.icon}
          </button>
        ))}
        <span className="ss-toolbar-divider" />
        {STROKE_COLORS.map((item) => (
          <button
            key={item.value}
            type="button"
            title={item.label}
            aria-label={item.label}
            className={`ss-color-btn${color === item.value ? " is-active" : ""}`}
            style={{ background: item.value }}
            onClick={() => setColor(item.value)}
          />
        ))}
        <span className="ss-toolbar-divider" />
        <button
          type="button"
          title={t("撤销")}
          aria-label={t("撤销")}
          className="ss-tool-btn"
          disabled={history.index === 0}
          onClick={undo}
        >
          <Undo2 size={16} />
        </button>
        <button
          type="button"
          title={t("重做")}
          aria-label={t("重做")}
          className="ss-tool-btn"
          disabled={history.index >= history.entries.length - 1}
          onClick={redo}
        >
          <Redo2 size={16} />
        </button>
        <button
          type="button"
          title={t("删除最后一个标注")}
          aria-label={t("删除最后一个标注")}
          className="ss-tool-btn"
          disabled={marks.length === 0}
          onClick={deleteLast}
        >
          <Trash2 size={16} />
        </button>
        <span className="ss-toolbar-divider" />
        <button
          type="button"
          title={t("取消 (Esc)")}
          aria-label={t("取消")}
          className="ss-tool-btn ss-cancel-btn"
          disabled={busy}
          onClick={() => sendInput({ type: "cancel" })}
        >
          <X size={17} />
        </button>
        <button
          type="button"
          title={t("确认")}
          aria-label={t("确认")}
          className="ss-tool-btn ss-confirm-btn"
          disabled={busy || !imageReady || imageError}
          onClick={handleConfirm}
        >
          <Check size={17} />
        </button>
      </div>
      <div
        className="ss-edit-size"
        style={{
          left: clamp(regionLocalX, 8, Math.max(8, viewportWidth - 100)),
          top: regionLocalY >= 26 ? regionLocalY - 24 : regionLocalY + 6,
        }}
      >
        {targetPixelSize.width} × {targetPixelSize.height}
      </div>
      {busy && <div className="ss-busy">{t("正在处理截图…")}</div>}
      {imageError && <div className="ss-error">{t("无法加载截图图像")}</div>}
    </div>
  );
}
