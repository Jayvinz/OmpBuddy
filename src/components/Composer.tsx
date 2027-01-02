import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { ArrowUp, ChevronDown, FileText, Loader2, Square, X } from "lucide-react";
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
import { MentionMenu, useMentionCompletion } from "./MentionMenu";
import { PermissionControl } from "./PermissionControl";
import { PlusMenu } from "./PlusMenu";
import { SlashMenu, useSlashCompletion } from "./SlashMenu";
import { applyMention, type MentionSuggestion } from "../lib/fileMentions";
import { insertMagicKeywordAtCaret } from "../lib/magicKeywords";
import { ContextQueueControls } from "./ContextQueueControls";
import type { QueueKind, QueueSnapshot } from "../lib/contextQueue";
import { t } from "../lib/i18n";
import {
  normalizeRunningSendMode,
  queuedSendLabel,
  queuedSendTitle,
  type RunningSendMode,
} from "../lib/runningSendMode";

interface ComposerProps {
  value: string;
  workspace: string | null;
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
  onSetThinkingLevel?: (level: string) => Promise<void>;
  onOpenSettings: (section?: string) => void;
  onOpenCapabilities: (tab: "skills" | "experts" | "connectors") => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  queuedMessages?: QueueSnapshot;
  runningSendMode?: RunningSendMode;
  onQueue?: (text: string, images: ImageContentInput[]) => Promise<boolean> | boolean;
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
  workspace,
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
  onSetThinkingLevel,
  onOpenSettings,
  onOpenCapabilities,
  onToast,
  queuedMessages,
  runningSendMode,
  onQueue,
  onRemoveQueued,
  onPromoteQueued,
}: ComposerProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [modelPickerOpen, setModelPickerOpen] = useState(false);
  const [mentionCaret, setMentionCaret] = useState(value.length);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const attachSeq = useRef(0);
  const sendingRef = useRef(false);

  const addAttachment = (item: InputAttachment) => {
    const key = `att-${++attachSeq.current}`;
    setAttachments((prev) => [...prev, { ...item, key }].slice(0, 6));
  };

  const slash = useSlashCompletion(value, commands);
  const mention = useMentionCompletion(value, mentionCaret, workspace, !slash.open, textareaRef);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 52), 252)}px`;
  }, [value]);

  const canSend = (value.trim().length > 0 || attachments.length > 0) && !running;
  const sendMode = normalizeRunningSendMode(runningSendMode);

  const buildOutgoing = (rawText: string) => {
    const text = rawText.trim();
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
    return { text: `${baseText}${fileBlock}`.trim(), images: outgoing };
  };

  const submit = async () => {
    if (!canSend || sendingRef.current) return;
    sendingRef.current = true;
    try {
      const { text, images } = buildOutgoing(value);
      const sent = await onSend(text, images);
      if (sent !== false) setAttachments([]);
    } finally {
      sendingRef.current = false;
    }
  };

  const submitQueue = async () => {
    if (!onQueue || sendingRef.current || (!value.trim() && attachments.length === 0)) return;
    sendingRef.current = true;
    try {
      const { text, images } = buildOutgoing(value);
      const queued = await onQueue(text, images);
      if (queued !== false) setAttachments([]);
    } finally {
      sendingRef.current = false;
    }
  };

  const chooseSlash = (cmd: SlashCommand | undefined) => {
    if (!cmd) return;
    const next = `/${cmd.name} `;
    onChange(next);
    setMentionCaret(next.length);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    });
  };

  const chooseMention = (item: MentionSuggestion | undefined) => {
    if (!item || !mention.trigger) return;
    const next = applyMention(value, mention.trigger.start, mentionCaret, item.relativePath);
    onChange(next.value);
    setMentionCaret(next.caret);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  const insertKeyword = (word: string) => {
    insertMagicKeywordAtCaret(textareaRef.current, value, word, onChange);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (slash.open) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        slash.setActiveIndex((i) => (i + 1) % slash.items.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        slash.setActiveIndex((i) => (i - 1 + slash.items.length) % slash.items.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        chooseSlash(slash.items[slash.activeIndex]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onChange("");
        return;
      }
    }
    if (mention.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        mention.handleEscape();
        return;
      }
      if (mention.loading && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter")) {
        event.preventDefault();
        return;
      }
      if (event.key === "Tab") {
        mention.dismiss();
        return;
      }
      if (mention.items.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          mention.setActiveIndex((i) => (i < mention.items.length - 1 ? i + 1 : 0));
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          mention.setActiveIndex((i) => (i > 0 ? i - 1 : mention.items.length - 1));
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          chooseMention(mention.items[mention.activeIndex]);
          return;
        }
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      if (running && (value.trim() || attachments.length > 0) && onQueue) {
        void submitQueue();
        return;
      }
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
      <div className="composer">
        {slash.open && (
          <SlashMenu
            groups={slash.groups}
            activeIndex={slash.activeIndex}
            onHover={slash.setActiveIndex}
            onPick={chooseSlash}
          />
        )}
        {mention.open && (
          <MentionMenu
            menuRef={mention.menuRef}
            groups={mention.groups}
            expanded={mention.expanded}
            drilldownTitle={mention.drilldownTitle}
            query={mention.query}
            loading={mention.loading}
            incomplete={mention.incomplete}
            emptyText={mention.emptyText}
            activeIndex={mention.activeIndex}
            onHover={mention.setActiveIndex}
            onPick={chooseMention}
            onTitleClick={mention.toggleDrilldown}
          />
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
          onChange={(e) => {
            onChange(e.target.value);
            setMentionCaret(e.target.selectionStart ?? e.target.value.length);
          }}
          onSelect={(e) => setMentionCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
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
                setMentionCaret(text.length);
                requestAnimationFrame(() => {
                  const el = textareaRef.current;
                  if (!el) return;
                  el.focus();
                  setMentionCaret(el.selectionStart ?? el.value.length);
                });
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
            <div className="model-chip-wrap">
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
              {modelPickerOpen && (
                <ModelPicker
                  currentModel={model}
                  customProviderIds={customProviderIds}
                  queryModels={queryModels}
                  onSelect={onSelectModel}
                  onSetThinkingLevel={onSetThinkingLevel}
                  onOpenSettings={() => {
                    setModelPickerOpen(false);
                    onOpenSettings("models");
                  }}
                  onClose={() => setModelPickerOpen(false)}
                />
              )}
            </div>
            {running && (value.trim().length > 0 || attachments.length > 0) && onQueue && (
              <button
                type="button"
                className="queue-send-btn"
                title={queuedSendTitle(sendMode)}
                onClick={() => void submitQueue()}
              >
                {queuedSendLabel(sendMode)}
              </button>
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
