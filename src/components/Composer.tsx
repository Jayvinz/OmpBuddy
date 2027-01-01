import { useEffect, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowUp, ChevronDown, Command, FileText, Loader2, Square, X } from "lucide-react";
import type {
  ApprovalMode,
  CapabilitySnapshot,
  ContextUsage,
  ContextUsageDetails,
  DraftAttachment,
  ImageContentInput,
  InputAttachment,
  KernelModel,
  ModelPickerResult,
  PickerRow,
  SlashCommand,
  Toast,
} from "../types";
import { ContextUsageControl } from "./ContextUsage";
import { ModelPicker } from "./ModelPicker";
import { ModelVendorIcon } from "./ModelVendorIcon";
import { PermissionControl } from "./PermissionControl";
import { PlusMenu } from "./PlusMenu";
import { insertMagicKeywordAtCaret } from "../lib/magicKeywords";
import { ContextQueueControls } from "./ContextQueueControls";
import type { QueueKind, QueueSnapshot } from "../lib/contextQueue";
import { t } from "../lib/i18n";

interface ComposerProps {
  value: string;
  onChange: (value: string) => void;
  onSend: (text: string, images: ImageContentInput[]) => Promise<boolean> | boolean;
  onStop: () => void;
  running: boolean;
  kernelStatus: "idle" | "starting" | "ready" | "error";
  model?: KernelModel;
  commands: SlashCommand[];
  customProviderIds: string[];
  approvalMode: ApprovalMode;
  onApprovalChange: (mode: ApprovalMode) => Promise<void>;
  capabilities: CapabilitySnapshot | null;
  askMode: boolean;
  onToggleAsk: (enabled: boolean) => void;
  contextUsage?: ContextUsage;
  onLoadContextUsage?: () => Promise<ContextUsageDetails | null>;
  queryModels: (query?: string) => Promise<ModelPickerResult>;
  onSelectModel: (row: PickerRow) => Promise<void>;
  onOpenSettings: (section?: string) => void;
  onOpenCapabilities: (tab: "skills" | "experts" | "connectors") => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  queuedMessages?: QueueSnapshot;
  onQueue?: (text: string) => Promise<boolean> | boolean;
  onRemoveQueued?: (queue: QueueKind, message: string) => void;
  onPromoteQueued?: (message: string) => void;
}

type Attachment = DraftAttachment;

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error(t("读取图片失败")));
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
  capabilities,
  askMode,
  onToggleAsk,
  contextUsage,
  onLoadContextUsage,
  queryModels,
  onSelectModel,
  onOpenSettings,
  onOpenCapabilities,
  onToast,
  queuedMessages,
  onQueue,
  onRemoveQueued,
  onPromoteQueued,
}: ComposerProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [slashIndex, setSlashIndex] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachSeq = useRef(0);
  const sendingRef = useRef(false);

  const addAttachment = (item: InputAttachment) => {
    const key = `att-${++attachSeq.current}`;
    setAttachments((prev) => [...prev, { ...item, key }].slice(0, 6));
  };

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
    setSlashIndex((index) => (index < slashMatches.length ? index : 0));
  }, [slashMatches.length]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 52), 252)}px`;
  }, [value]);

  const canSend = (value.trim().length > 0 || attachments.length > 0) && !running;

  const submit = async () => {
    if (!canSend || sendingRef.current) return;
    sendingRef.current = true;
    try {
      const text = value.trim();
      const outgoing: ImageContentInput[] = attachments
        .filter((att) => att.kind === "image" && att.data)
        .map((att) => ({ type: "image", data: att.data as string, mimeType: att.mimeType || "image/png" }));
      const files = attachments
        .filter((att) => att.kind === "text" && typeof att.content === "string")
        .map((att) => ({ name: att.name, content: att.content as string }));
      const fileBlock = files.length
        ? `\n\n${files.map((f) => `<file name="${f.name}">\n${f.content}\n</file>`).join("\n\n")}`
        : "";
      const baseText = text || (files.length > 0 ? t("请阅读附带的文件并说明内容。") : "");
      const sent = await onSend(`${baseText}${fileBlock}`.trim(), outgoing);
      if (sent !== false) setAttachments([]);
    } finally {
      sendingRef.current = false;
    }
  };

  const submitQueue = async () => {
    if (!onQueue || !value.trim() || sendingRef.current) return;
    sendingRef.current = true;
    try {
      await onQueue(value.trim());
    } finally {
      sendingRef.current = false;
    }
  };

  const chooseSlash = (cmd: SlashCommand | undefined) => {
    if (!cmd) return;
    onChange(`/${cmd.name} `);
    setSlashIndex(0);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const insertKeyword = (word: string) => {
    insertMagicKeywordAtCaret(textareaRef.current, value, word, onChange);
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
        void submit();
      }
  };

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files.slice(0, 4)) {
      try {
        const data = await readFileAsBase64(file);
        addAttachment({ kind: "image", name: file.name || t("粘贴的图片"), mimeType: file.type || "image/png", data });
      } catch {
        onToast("error", t("无法读取粘贴的图片"));
      }
    }
  };

  const modelLabel = model?.id || t("选择模型");
  const customModel = !!model && customProviderIds.some((id) => id.toLowerCase() === model.provider.toLowerCase());
  const busy = kernelStatus === "starting";

  return (
    <div className="composer-wrap">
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
              <Command size={13} /> {t("技能与指令")}</div>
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
        {onRemoveQueued && onPromoteQueued && (
          <ContextQueueControls
            queuedMessages={queuedMessages}
            onRemoveQueued={onRemoveQueued}
            onPromoteQueued={onPromoteQueued}
          />
        )}
        {attachments.length > 0 && (
          <div className="composer-images">
            {attachments.map((att) =>
              att.kind === "image" && att.data ? (
                <div className="composer-image" key={att.key}>
                  <img src={`data:${att.mimeType || "image/png"};base64,${att.data}`} alt={att.name} />
                  <button
                    type="button"
                    className="composer-image-remove"
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.key !== att.key))}
                  >
                    <X size={11} />
                  </button>
                </div>
              ) : (
                <div className="composer-file" key={att.key} title={att.name}>
                  <FileText size={14} />
                  <span className="composer-file-name">{att.name}</span>
                  <button
                    type="button"
                    className="composer-image-remove"
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.key !== att.key))}
                  >
                    <X size={11} />
                  </button>
                </div>
              ),
            )}
          </div>
        )}
        <textarea
          ref={textareaRef}
          className="composer-input"
          value={value}
          rows={1}
          placeholder={t("今天帮你做些什么？/ 调用技能与指令")}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={(e) => void handlePaste(e)}
        />
        <div className="composer-bar">
          <div className="composer-left">
            <PlusMenu
              commands={commands}
              capabilities={capabilities}
              askMode={askMode}
              onToggleAsk={onToggleAsk}
              onAddAttachment={addAttachment}
              onInsertText={(text) => {
                onChange(text);
                requestAnimationFrame(() => textareaRef.current?.focus());
              }}
              onInsertMagicKeyword={insertKeyword}
              onOpenCapabilities={onOpenCapabilities}
              onFocusInput={() => requestAnimationFrame(() => textareaRef.current?.focus())}
              onToast={onToast}
              buttonClassName="composer-icon-btn"
            />
            <PermissionControl approvalMode={approvalMode} onChange={onApprovalChange} onToast={onToast} />
          </div>
          <div className="composer-right">
            {contextUsage && (
              <ContextUsageControl
                usage={contextUsage}
                running={running}
                onLoadDetails={onLoadContextUsage}
              />
            )}
            {(busy || running) && <Loader2 size={15} className="spin composer-spinner" />}
            <button
              type="button"
              className={`model-chip ${modelPickerOpen ? "is-open" : ""}`}
              onClick={() => setModelPickerOpen((v) => !v)}
              title={t("切换模型")}
            >
              <ModelVendorIcon
                provider={model?.provider}
                id={model?.id}
                name={model?.name}
                custom={customModel}
                size={16}
              />
              <span className="model-chip-label">{modelLabel}</span>
              <ChevronDown size={13} />
            </button>
            {running && value.trim().length > 0 && onQueue && (
              <button
                type="button"
                className="queue-send-btn"
                title={t("排队发送（当前回合结束后发送）")}
                onClick={() => void submitQueue()}
              >
                {t("排队")}</button>
            )}
            {running ? (
              <button type="button" className="send-btn is-stop" title={t("停止生成")} onClick={onStop}>
                <Square size={12} fill="currentColor" />
              </button>
            ) : (
              <button
                type="button"
                className={`send-btn ${canSend ? "is-ready" : ""}`}
                title={t("发送")}
                disabled={!canSend}
                onClick={() => void submit()}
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
