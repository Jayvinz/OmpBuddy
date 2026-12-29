import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowUp, ChevronDown, Command, Cpu, Loader2, Mic, Plus, Square, X } from "lucide-react";
import type {
  ApprovalMode,
  ImageContentInput,
  KernelModel,
  ModelPickerResult,
  PickedImage,
  PickerRow,
  SlashCommand,
  Toast,
} from "../types";
import { ModelPicker } from "./ModelPicker";
import { PermissionControl } from "./PermissionControl";
import { PiMascot } from "./PiMascot";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string, images: ImageContentInput[]) => void;
  onStop: () => void;
  running: boolean;
  kernelStatus: "idle" | "starting" | "ready" | "error";
  model?: KernelModel;
  commands: SlashCommand[];
  customProviderIds: string[];
  approvalMode: ApprovalMode;
  onApprovalChange: (mode: ApprovalMode) => Promise<void>;
  onPickImages: () => Promise<PickedImage[]>;
  queryModels: () => Promise<ModelPickerResult>;
  onSelectModel: (row: PickerRow) => Promise<void>;
  onOpenSettings: (section?: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  running,
  kernelStatus,
  model,
  commands,
  customProviderIds,
  approvalMode,
  onApprovalChange,
  onPickImages,
  queryModels,
  onSelectModel,
  onOpenSettings,
  onToast,
}: ComposerProps) {
  const [images, setImages] = useState<PickedImage[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const slashQuery = value.startsWith("/") && !value.includes(" ") ? value.slice(1).toLowerCase() : null;
  const slashMatches = useMemo(() => {
    if (slashQuery === null) return [];
    return commands
      .filter(
        (c) =>
          c.name.toLowerCase().startsWith(slashQuery) ||
          (c.aliases ?? []).some((a) => a.toLowerCase().startsWith(slashQuery)) ||
          c.name.toLowerCase().includes(slashQuery),
      )
      .slice(0, 12);
  }, [commands, slashQuery]);
  const slashOpen = slashQuery !== null && slashMatches.length > 0;

  useEffect(() => setSlashIndex(0), [slashQuery]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 52), 252)}px`;
  }, [value]);

  const canSend = (value.trim().length > 0 || images.length > 0) && !running;

  const submit = () => {
    if (!canSend) return;
    const text = value.trim();
    const outgoing: ImageContentInput[] = images.map((img) => ({
      type: "image",
      data: img.data,
      mimeType: img.mimeType,
    }));
    onSend(text, outgoing);
    setImages([]);
  };

  const chooseSlash = (cmd: SlashCommand) => {
    onChange(`/${cmd.name} `);
    setSlashIndex(0);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (slashOpen) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSlashIndex((i) => (i + 1) % slashMatches.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSlashIndex((i) => (i - 1 + slashMatches.length) % slashMatches.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        chooseSlash(slashMatches[slashIndex]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onChange("");
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  };

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files.slice(0, 4)) {
      try {
        const data = await readFileAsBase64(file);
        setImages((prev) => [
          ...prev,
          { name: file.name || "粘贴的图片", mimeType: file.type || "image/png", data },
        ]);
      } catch {
        onToast("error", "无法读取粘贴的图片");
      }
    }
  };

  const pickImages = async () => {
    try {
      const picked = await onPickImages();
      if (picked.length) setImages((prev) => [...prev, ...picked].slice(0, 6));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const modelLabel = model?.id || "选择模型";
  const busy = kernelStatus === "starting";

  return (
    <div className="composer-wrap">
      <PiMascot />
      {modelPickerOpen && (
        <ModelPicker
          className="mp-chat"
          currentModel={model}
          customProviderIds={customProviderIds}
          queryModels={queryModels}
          onSelect={onSelectModel}
          onOpenSettings={() => {
            setModelPickerOpen(false);
            onOpenSettings("models");
          }}
          onClose={() => setModelPickerOpen(false)}
        />
      )}
      <div className="composer">
        {slashOpen && (
          <div className="slash-menu">
            <div className="slash-head">
              <Command size={13} /> 技能与指令
            </div>
            {slashMatches.map((cmd, index) => (
              <button
                type="button"
                key={cmd.name}
                className={`slash-row ${index === slashIndex ? "is-active" : ""}`}
                onMouseEnter={() => setSlashIndex(index)}
                onClick={() => chooseSlash(cmd)}
              >
                <span className="slash-name">/{cmd.name}</span>
                <span className="slash-desc">{cmd.description || cmd.input?.hint || ""}</span>
                {cmd.source && <span className="slash-source">{cmd.source}</span>}
              </button>
            ))}
          </div>
        )}
        {images.length > 0 && (
          <div className="composer-images">
            {images.map((img, index) => (
              <div className="composer-image" key={`${img.name}-${index}`}>
                <img src={`data:${img.mimeType};base64,${img.data}`} alt={img.name} />
                <button
                  type="button"
                  className="composer-image-remove"
                  onClick={() => setImages((prev) => prev.filter((_, i) => i !== index))}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>
        )}
        <textarea
          ref={textareaRef}
          className="composer-input"
          value={value}
          rows={1}
          placeholder="今天帮你做些什么？@ 添加上下文，/调用技能与指令"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(e) => void handlePaste(e)}
        />
        <div className="composer-bar">
          <div className="composer-left">
            <button type="button" className="composer-icon-btn" title="添加图片" onClick={() => void pickImages()}>
              <Plus size={18} />
            </button>
            <PermissionControl approvalMode={approvalMode} onChange={onApprovalChange} onToast={onToast} />
          </div>
          <div className="composer-right">
            {(busy || running) && <Loader2 size={15} className="spin composer-spinner" />}
            <button
              type="button"
              className={`model-chip ${modelPickerOpen ? "is-open" : ""}`}
              onClick={() => setModelPickerOpen((v) => !v)}
              title="切换模型"
            >
              <Cpu size={16} />
              <span className="model-chip-label">{modelLabel}</span>
              <ChevronDown size={13} />
            </button>
            <button
              type="button"
              className="composer-icon-btn"
              title="语音输入"
              onClick={() => onToast("info", "omp 语音输入需要先配置 STT，可在设置中通过环境变量开启。")}
            >
              <Mic size={17} />
            </button>
            {running ? (
              <button type="button" className="send-btn is-stop" title="停止生成" onClick={onStop}>
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className={`send-btn ${canSend ? "is-ready" : ""}`}
                title="发送"
                disabled={!canSend}
                onClick={submit}
              >
                <ArrowUp size={17} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
