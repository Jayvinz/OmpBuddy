import { Children, Fragment, memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  GitFork,
  History,
  Info,
  Loader2,
  Menu,
  PanelRightOpen,
  RefreshCw,
  RotateCcw,
  Share2,
} from "lucide-react";
import type {
  BackgroundJob,
  ContentBlock,
  ImageBlock,
  ImagePreviewInput,
  KernelState,
  SessionActionBusy,
  SessionMeta,
  SessionMode,
  SessionShareResult,
  TextBlock,
  ThinkingBlock,
  Toast,
  ToolCallBlock,
  ToolResultSummary,
  ToolRunState,
  TtsrEvent,
  UiMessage,
} from "../types";
import { api } from "../bridge";
import { samePath } from "../lib/workspaces";
import {
  collectToolResults,
  describeToolCall,
  formatClock,
  groupChatMessages,
  imageDataUrl,
  isRecord,
  resultImages,
  resultText,
  textOfBlocks,
  thinkingOfBlocks,
} from "../lib/messages";
import { localizeOmpText } from "../lib/ompText";
import { confirmDialog } from "../lib/confirm";
import {
  collectEditResolutions,
  collectResolvedConflictIds,
  parseAstEditResult,
  type EditResolution,
} from "../lib/editReview";
import { advisorStatusMeta, advisorSummary } from "../lib/modelRoles";
import { BackgroundTaskPanel } from "./BackgroundTaskPanel";
import { ChatSearch } from "./ChatSearch";
import { LoadingTip } from "./LoadingTip";
import { Logo } from "./Logo";
import { Markdown } from "./Markdown";
import { InternalUrlText } from "./InternalUrl";
import { ModeToggle } from "./ModeToggle";
import { SessionInfoPopover } from "./SessionInfoPopover";
import { SessionMenu } from "./SessionMenu";
import { TodoPanel } from "./TodoPanel";
import { ToolCard } from "./ToolCard";
import { TtsrEventCard } from "./TtsrEventCard";
import { WorkspaceTrustBanner } from "./WorkspaceTrustBanner";
import { getLanguage, t } from "../lib/i18n";
import { getLoadingTips } from "../lib/loadingTips";
import { formatNumber } from "../lib/locale";

interface ChatViewProps {
  title: string;
  messages: UiMessage[];
  toolStates: Record<string, ToolRunState>;
  state: KernelState | null;
  advisorCatchup?: boolean;
  ttsrEvents?: TtsrEvent[];
  sessionActionBusy?: SessionActionBusy | null;
  sessionExport?: string | null;
  sessionShare?: SessionShareResult | null;
  branchEntryIds?: Record<string, string>;
  onRewindMessage?: (entryId: string, mode: "rewind" | "resend") => Promise<void> | void;
  onForkFromMessage?: (entryId: string) => Promise<void> | void;
  onForkSession?: () => Promise<void> | void;
  onExportSession?: () => Promise<void> | void;
  onShareSession?: () => Promise<void> | void;
  onCopySessionSummary?: () => Promise<void> | void;
  editResolutions?: Record<string, EditResolution>;
  resolvingEditId?: string | null;
  onResolveEdit?: (toolCallId: string, action: "apply" | "discard") => Promise<void> | void;
  running: boolean;
  elapsedMs: number;
  turnDuration: number | null;
  loading: boolean;
  kernelStatus: "idle" | "starting" | "ready" | "error";
  kernelError: string;
  modelConfigured: boolean;
  sessionMenuOpen: boolean;
  sessionInfoOpen: boolean;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  backgroundJobs: BackgroundJob[];
  onCancelBackgroundJob: (jobId: string) => Promise<void> | void;
  sessionMeta: SessionMeta;
  onOpenImage?: (image: ImagePreviewInput) => void;
  onOpenImagePath?: (path: string) => void;
  onOpenInternalUrl?: (url: string) => boolean;
  onToggleSessionMenu: () => void;
  onOpenSessionInfo: () => void;
  onCloseSessionInfo: () => void;
  onOpenFileVersions?: () => void;
  onToggleMode: (mode: SessionMode) => void;
  modeBusy?: boolean;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onRetryKernel: () => void;
  onOpenSettings: (section?: string) => void;
  onSuggestion: (text: string) => void;
  loadingTipsEnabled?: boolean;
  onDisableLoadingTips?: () => void;
  chatSearchSeed?: { keyword: string; nonce: number } | null;
  subagentDock?: ReactNode;
  subagentPanel?: ReactNode;
  restrictedWorkspace?: boolean;
  onClearWorkspaceRestriction?: () => Promise<void> | void;
  children?: ReactNode;
}

const SUGGESTIONS = [
  { title: t("分析当前项目结构"), detail: t("梳理技术栈、目录与关键模块") },
  { title: t("解释这段代码"), detail: t("找到入口并说明它如何工作") },
  { title: t("定位并修复一个问题"), detail: t("复现、定位根因并给出修复") },
  { title: t("实现一个新功能"), detail: t("从需求到代码与验证") },
];

const ReasoningView = memo(function ReasoningView({ text, streaming }: { text: string; streaming?: boolean }) {
  const [collapsed, setCollapsed] = useState(!streaming);
  const bodyRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  useEffect(() => {
    if (!streaming) setCollapsed(true);
  }, [streaming]);

  useEffect(() => {
    const el = bodyRef.current;
    if (streaming && !collapsed && stickRef.current && el) el.scrollTop = el.scrollHeight;
  }, [text, streaming, collapsed]);

  if (!text.trim()) return null;

  const onScroll = () => {
    const el = bodyRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  };

  const toggle = () => {
    window.getSelection()?.removeAllRanges();
    setCollapsed((v) => !v);
  };

  return (
    <section className={`reasoning ${collapsed ? "is-collapsed" : ""} ${streaming ? "is-streaming" : "is-complete"}`}>
      <button type="button" className="reasoning-head" aria-expanded={!collapsed} onClick={toggle}>
        <span className="reasoning-title">{t("深度思考")}</span>
        {!streaming && (
          <span className="reasoning-chevron">
            <ChevronDown size={12} />
          </span>
        )}
      </button>
      <div className="reasoning-body" ref={bodyRef} onScroll={onScroll}>
        <Markdown text={text} />
      </div>
    </section>
  );
});

const SUMMARY_FILE_FIELDS = ["filePath", "file_path", "path", "file", "name"];

interface ToolSummarySpec {
  group: "read" | "search" | "research" | "modify" | "command" | "plan" | "collab" | "external" | "other";
  category: string;
  action: string;
  noObject: string;
  fields: string[];
}

const GROUP_SUMMARY: Record<
  ToolSummarySpec["group"],
  { withTopic: string; noTopic: string; verb: string }
> = {
  read: { withTopic: t("查看 {topic}"), noTopic: t("查看相关文件"), verb: t("查看文件") },
  search: { withTopic: t("定位{topic}相关代码"), noTopic: t("搜索相关代码"), verb: t("定位代码") },
  research: { withTopic: t("收集{topic}资料"), noTopic: t("收集资料"), verb: t("收集资料") },
  modify: { withTopic: t("修改{topic}"), noTopic: t("修改文件"), verb: t("修改") },
  command: { withTopic: t("运行 {topic}"), noTopic: t("运行命令"), verb: t("运行校验") },
  plan: { withTopic: t("整理 {topic} 计划"), noTopic: t("整理计划"), verb: t("整理计划") },
  collab: { withTopic: t("协作处理{topic}"), noTopic: t("协作分派"), verb: t("协作分派") },
  external: { withTopic: t("获取 {topic}"), noTopic: t("调用外部服务"), verb: t("调用服务") },
  other: { withTopic: t("处理{topic}"), noTopic: t("处理多个步骤"), verb: t("处理") },
};

function summarySpec(name: string): ToolSummarySpec {
  if (name.startsWith("mcp__")) {
    return { group: "external", category: "mcpCall", action: t("调用 MCP"), noObject: t("调用 MCP 工具"), fields: ["query", "name", "url"] };
  }
  const bare = name.includes("__") ? name.slice(name.lastIndexOf("__") + 2) : name;
  switch (bare.toLowerCase()) {
    case "read":
    case "read_file":
      return { group: "read", category: "file_read", action: t("读取"), noObject: t("查看相关文件"), fields: SUMMARY_FILE_FIELDS };
    case "write":
    case "write_to_file":
      return { group: "modify", category: "file_write", action: t("写入"), noObject: t("写入文件"), fields: SUMMARY_FILE_FIELDS };
    case "edit":
    case "multi_edit":
    case "apply_patch":
      return { group: "modify", category: "file_edit", action: t("修改"), noObject: t("修改文件"), fields: SUMMARY_FILE_FIELDS };
    case "ls":
    case "list_dir":
      return { group: "read", category: "dir_list", action: t("查看文件列表"), noObject: t("查看文件列表"), fields: ["path", "directory", "dir"] };
    case "glob":
    case "find":
      return { group: "search", category: "file_search", action: t("搜索文件"), noObject: t("搜索相关文件"), fields: ["pattern", "path"] };
    case "grep":
      return { group: "search", category: "content_search", action: t("搜索代码"), noObject: t("搜索相关代码"), fields: ["pattern", "path"] };
    case "bash":
    case "execute_command":
      return { group: "command", category: "command", action: t("运行命令"), noObject: t("运行命令"), fields: [] };
    case "web_search":
      return { group: "research", category: "web_search", action: t("搜索资料"), noObject: t("搜索网络资料"), fields: ["query"] };
    case "web_fetch":
      return { group: "external", category: "web_fetch", action: t("读取网页"), noObject: t("读取网页内容"), fields: ["url", "uri"] };
    case "todo":
    case "todo_write":
      return { group: "plan", category: "todo", action: t("整理任务计划"), noObject: t("整理任务计划"), fields: [] };
    case "task":
      return { group: "collab", category: "subtask", action: t("调用子任务"), noObject: t("调用子任务"), fields: ["description", "prompt", "name"] };
    case "ask":
    case "ask_user_question":
      return { group: "collab", category: "userQuestion", action: t("等待你的回答"), noObject: t("等待你的回答"), fields: ["question"] };
    default:
      return { group: "other", category: "unknown", action: t("执行操作"), noObject: t("执行其他操作"), fields: [] };
  }
}

const SELECTOR_FIELDS: Record<string, true> = {
  filePath: true,
  file_path: true,
  path: true,
  file: true,
  directory: true,
  dir: true,
};

function compressToolObject(value: unknown, stripSelector = false): string | undefined {
  if (typeof value !== "string" && typeof value !== "number") return undefined;
  let text = String(value).trim();
  if (!text) return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    const host = text.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]+)/);
    if (host) text = host[1];
  } else if (/[\\/]/.test(text) && !/\s/.test(text)) {
    const parts = text.replace(/[\\/]+$/, "").split(/[\\/]/);
    text = parts[parts.length - 1] || text;
  }
  if (stripSelector) text = text.replace(/:(?:raw|\d+(?:-\d+)?)$/i, "");
  return text.length > 24 ? `${text.slice(0, 24)}…` : text;
}

function topicFromText(text?: string): string | undefined {
  if (!text) return undefined;
  const cleaned = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[`*#>-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return undefined;
  const first = cleaned.split(/[。．.!！?？;；\n]/)[0].trim();
  if (first.length < 2 || first.length > 24) return undefined;
  return first;
}

function computeProcessSummary(calls: ToolCallBlock[], adjacentText?: string): string {
  const atoms = calls.map((call) => {
    const spec = summarySpec(call.name);
    const args = isRecord(call.arguments) ? call.arguments : {};
    let object: string | undefined;
    for (const field of spec.fields) {
      object = compressToolObject(args[field], SELECTOR_FIELDS[field] === true);
      if (object) break;
    }
    return { spec, object, useful: spec.category !== "unknown" || !!object };
  });
  const useful = atoms.filter((atom) => atom.useful);
  if (useful.length === 0) return t("继续执行");
  if (useful.length === 1) {
    const atom = useful[0];
    return atom.object ? `${atom.spec.action} ${atom.object}` : atom.spec.noObject;
  }

  const buckets = new Map<ToolSummarySpec["group"], number>();
  for (const atom of useful) buckets.set(atom.spec.group, (buckets.get(atom.spec.group) ?? 0) + 1);
  const sortedGroups = [...buckets.entries()].sort((a, b) => b[1] - a[1]).map(([group]) => group);
  const topic = useful.find((atom) => atom.object)?.object ?? topicFromText(adjacentText);
  if (sortedGroups.length === 1) {
    const group = GROUP_SUMMARY[sortedGroups[0]];
    return topic ? group.withTopic.replace("{topic}", topic) : group.noTopic;
  }
  if (topic) {
    const verb1 = GROUP_SUMMARY[sortedGroups[0]].verb;
    const verb2 = GROUP_SUMMARY[sortedGroups[1]].verb;
    return verb1 === verb2 ? t("{verb1}：{topic}", { verb1: verb1, topic: topic }) : t("{verb1}、{verb2}：{topic}", { verb1: verb1, verb2: verb2, topic: topic });
  }
  const categories = new Set(useful.map((atom) => atom.spec.category)).size;
  if (categories > 3) return t("{categories} 类操作", { categories: categories });
  return GROUP_SUMMARY[sortedGroups[0]].noTopic;
}

function ImageThumbs({
  blocks,
  onOpenImage,
}: {
  blocks: ContentBlock[];
  onOpenImage?: (image: ImagePreviewInput) => void;
}) {
  const images: ImagePreviewInput[] = [];
  for (const block of blocks) {
    if (block.type !== "image") continue;
    const src = imageDataUrl(block as ImageBlock);
    if (src) images.push({ src, name: t("附件图片 {value}", { value: images.length + 1 }) });
  }
  if (images.length === 0) return null;
  return (
    <div className="msg-images">
      {images.map((image, index) => (
        <button
          key={index}
          type="button"
          className="msg-image-btn"
          title={t("点击在右侧栏预览")}
          onClick={() => onOpenImage?.(image)}
        >
          <img src={image.src} alt={t("附件图片")} />
        </button>
      ))}
    </div>
  );
}

function MediaStrip({
  images,
  onOpenImage,
}: {
  images: ImagePreviewInput[];
  onOpenImage?: (image: ImagePreviewInput) => void;
}) {
  return (
    <div className="tool-media">
      {images.map((image, index) => (
        <button
          key={`${index}-${image.name}`}
          type="button"
          className="tool-media-item"
          title={t("点击在右侧栏预览 {name}", { name: image.name })}
          onClick={() => onOpenImage?.(image)}
        >
          <img src={image.src} alt={image.name || t("图片 {value}", { value: index + 1 })} />
        </button>
      ))}
    </div>
  );
}

interface TurnBlock {
  block: ContentBlock;
  key: string;
  streaming: boolean;
}

type TurnSegment =
  | { kind: "normal"; items: TurnBlock[] }
  | { kind: "foldable"; items: TurnBlock[]; fold: boolean; summary: string };

function segmentBodyText(segment?: TurnSegment): string | undefined {
  if (!segment || segment.kind !== "normal") return undefined;
  const item = segment.items.find((it) => it.block.type === "text" && (it.block as TextBlock).text.trim());
  return item ? (item.block as TextBlock).text : undefined;
}

function ProcessFold({
  summary,
  errorCount,
  children,
}: {
  summary: string;
  errorCount: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [pages, setPages] = useState(1);
  const items = Children.toArray(children);
  const visibleStart = Math.max(0, items.length - pages * 15);

  const toggle = () => {
    window.getSelection()?.removeAllRanges();
    setOpen((v) => !v);
  };

  return (
    <div className={`process-fold ${open ? "is-open" : ""}`}>
      <button type="button" className="process-fold-head" aria-expanded={open} onClick={toggle}>
        <span className="process-fold-summary">{summary}</span>
        {errorCount > 0 && <span className="process-fold-error">{t("{count} 个错误", { count: errorCount })}</span>}
        <span className="process-fold-arrow">
          <ChevronDown size={16} />
        </span>
      </button>
      {open && (
        <div className="process-fold-body">
          {visibleStart > 0 && (
            <button type="button" className="process-fold-more" onClick={() => setPages((v) => v + 1)}>
              {t("显示更早的 {count} 条", { count: visibleStart })}</button>
          )}
          {items.slice(visibleStart)}
        </div>
      )}
    </div>
  );
}

export function AssistantTurnBlocks({
  msgs,
  running,
  toolStates,
  toolResults,
  workspace,
  onOpenImage,
  onOpenImagePath,
  onOpenInternalUrl,
  editResolutions = {},
  resolvingEditId = null,
  editBusy = false,
  onResolveEdit,
  resolvedConflictIds,
  onToast,
}: {
  msgs: UiMessage[];
  running: boolean;
  toolStates: Record<string, ToolRunState>;
  toolResults: Map<string, ToolResultSummary>;
  workspace?: string;
  onOpenImage?: (image: ImagePreviewInput) => void;
  onOpenImagePath?: (path: string) => void;
  onOpenInternalUrl?: (url: string) => boolean;
  editResolutions?: Record<string, EditResolution>;
  resolvingEditId?: string | null;
  editBusy?: boolean;
  onResolveEdit?: (toolCallId: string, action: "apply" | "discard") => Promise<void> | void;
  resolvedConflictIds?: ReadonlySet<number>;
  onToast?: (kind: Toast["kind"], message: string, title?: string) => void;
}) {
  const flat = useMemo(() => {
    const result: TurnBlock[] = [];
    msgs.forEach((msg, msgIndex) => {
      const msgStreaming = !!msg.streaming || (running && msgIndex === msgs.length - 1);
      msg.content.forEach((block, blockIndex) => {
        if (block.type === "text" && !(block as TextBlock).text.trim()) return;
        if (block.type === "thinking" && !(block as ThinkingBlock).thinking.trim()) return;
        if (block.type !== "text" && block.type !== "thinking" && block.type !== "toolCall" && block.type !== "image") return;
        result.push({ block, key: `${msg.key}-${blockIndex}`, streaming: msgStreaming });
      });
    });
    return result;
  }, [msgs, running]);

  const turnStreaming = running || msgs.some((msg) => msg.streaming);

  const segments = useMemo<TurnSegment[]>(() => {
    const result: TurnSegment[] = [];
    let foldable: TurnBlock[] = [];

    const pushNormal = (items: TurnBlock[]) => {
      const last = result[result.length - 1];
      if (last && last.kind === "normal") last.items.push(...items);
      else result.push({ kind: "normal", items: [...items] });
    };
    const flushFoldable = () => {
      if (foldable.length === 0) return;
      if (foldable.length >= 2) result.push({ kind: "foldable", items: foldable, fold: false, summary: "" });
      else pushNormal(foldable);
      foldable = [];
    };

    for (const item of flat) {
      const block = item.block;
      if (block.type === "thinking" || block.type === "toolCall") {
        foldable.push(item);
      } else {
        flushFoldable();
        pushNormal([item]);
      }
    }
    flushFoldable();

    let laterText = false;
    for (let index = result.length - 1; index >= 0; index--) {
      const segment = result[index];
      if (segment.kind === "normal") {
        if (segment.items.some((item) => item.block.type === "text" && (item.block as TextBlock).text.trim())) {
          laterText = true;
        }
        continue;
      }
      const calls = segment.items
        .filter((item) => item.block.type === "toolCall")
        .map((item) => item.block as ToolCallBlock);
      const hasPendingEdit = calls.some((call) => {
        if (call.name !== "ast_edit" || editResolutions[call.id]) return false;
        const result = toolResults.get(call.id);
        const run = toolStates[call.id];
        const summary = parseAstEditResult(
          result?.text || resultText(run?.result),
          result?.details,
          result?.isError ?? run?.isError,
        );
        return summary?.state === "pending";
      });
      segment.fold = !hasPendingEdit && (laterText || !turnStreaming);
      const adjacent = segmentBodyText(result[index + 1]) ?? segmentBodyText(result[index - 1]);
      segment.summary = computeProcessSummary(calls, adjacent);
    }
    return result;
  }, [flat, turnStreaming, toolResults, toolStates, editResolutions]);

  const imagesForCall = (call: ToolCallBlock): ImagePreviewInput[] => {
    const summary = toolResults.get(call.id);
    const run = toolStates[call.id];
    const runResult = resultImages(run?.result);
    const blocks = summary?.images.length
      ? summary.images
      : runResult.length > 0
        ? runResult
        : resultImages(run?.partialResult);
    if (blocks.length === 0) return [];
    const detail = describeToolCall(call.name, call.arguments).detail;
    const args = isRecord(call.arguments) ? call.arguments : {};
    const sourcePath =
      blocks.length === 1
        ? typeof args.path === "string"
          ? args.path
          : typeof args.file_path === "string"
            ? args.file_path
            : undefined
        : undefined;
    const images: ImagePreviewInput[] = [];
    blocks.forEach((block, index) => {
      const src = imageDataUrl(block);
      if (!src) return;
      images.push({
        src,
        name: blocks.length === 1 ? detail || t("图片") : `${detail || t("图片")} ${index + 1}`,
        ...(sourcePath ? { path: sourcePath } : {}),
      });
    });
    return images;
  };

  const renderBlock = (item: TurnBlock) => {
    const block = item.block;
    if (block.type === "thinking") {
      return <ReasoningView key={item.key} text={(block as ThinkingBlock).thinking} streaming={item.streaming} />;
    }
    if (block.type === "text") {
      return (
        <Markdown
          key={item.key}
          text={(block as TextBlock).text}
          searchScope="assistant"
          workspace={workspace}
          onOpenImage={onOpenImage}
          onOpenImagePath={onOpenImagePath}
          onOpenInternalUrl={onOpenInternalUrl}
          onToast={onToast}
        />
      );
    }
    if (block.type === "toolCall") {
      const call = block as ToolCallBlock;
      return (
        <ToolCard
          key={item.key}
          call={call}
          run={toolStates[call.id]}
          result={toolResults.get(call.id)}
          editResolution={editResolutions[call.id]}
          resolvingEdit={resolvingEditId === call.id}
          canResolveEdit={!editBusy && !!onResolveEdit}
          onResolveEdit={onResolveEdit}
          resolvedConflictIds={resolvedConflictIds}
          onOpenInternalUrl={onOpenInternalUrl}
          onToast={onToast}
        />
      );
    }
    if (block.type === "image") {
      const src = imageDataUrl(block as ImageBlock);
      if (!src) return null;
      return (
        <button
          key={item.key}
          type="button"
          className="msg-image-btn msg-inline-image-btn"
          title={t("点击在右侧栏预览")}
          onClick={() => onOpenImage?.({ src, name: t("图片") })}
        >
          <img className="msg-inline-image" src={src} alt={t("图片")} />
        </button>
      );
    }
    return null;
  };

  const renderCallMedia = (item: TurnBlock) => {
    if (item.block.type !== "toolCall") return null;
    const images = imagesForCall(item.block as ToolCallBlock);
    if (images.length === 0) return null;
    return <MediaStrip images={images} onOpenImage={onOpenImage} />;
  };

  if (flat.length === 0) {
    return turnStreaming ? (
      <div className="assistant-typing">
        <Loader2 size={14} className="spin" /> {" "}{t("正在思考")}{"\u2026"}
      </div>
    ) : null;
  }
  return (
    <div className="assistant-blocks">
      {segments.map((segment) => {
        if (segment.kind === "normal" || !segment.fold) {
          return segment.items.map((item) => (
            <Fragment key={item.key}>
              {renderBlock(item)}
              {renderCallMedia(item)}
            </Fragment>
          ));
        }
        const callStatus = (item: TurnBlock) => {
          const call = item.block as ToolCallBlock;
          return toolStates[call.id]?.status ?? (toolResults.get(call.id)?.isError ? "error" : "done");
        };
        const callItems = segment.items.filter((item) => item.block.type === "toolCall");
        const lastCallFailed = callItems.length > 0 && callStatus(callItems[callItems.length - 1]) === "error";
        const errorCount = lastCallFailed
          ? callItems.reduce((count, item) => (callStatus(item) === "error" ? count + 1 : count), 0)
          : 0;
        const images = segment.items
          .filter((item) => item.block.type === "toolCall")
          .flatMap((item) => imagesForCall(item.block as ToolCallBlock));
        return (
          <Fragment key={`fold-${segment.items[0].key}`}>
            <ProcessFold summary={segment.summary} errorCount={errorCount}>
              {segment.items.map(renderBlock)}
            </ProcessFold>
            {images.length > 0 && <MediaStrip images={images} onOpenImage={onOpenImage} />}
          </Fragment>
        );
      })}
    </div>
  );
}

export function ChatView({
  title,
  messages,
  toolStates,
  state,
  advisorCatchup = false,
  ttsrEvents,
  sessionActionBusy = null,
  sessionExport = null,
  sessionShare = null,
  branchEntryIds = {},
  onRewindMessage,
  onForkFromMessage,
  onForkSession,
  onExportSession,
  onShareSession,
  onCopySessionSummary,
  editResolutions = {},
  resolvingEditId = null,
  onResolveEdit,
  running,
  elapsedMs,
  turnDuration,
  loading,
  kernelStatus,
  kernelError,
  modelConfigured,
  sessionMenuOpen,
  sessionInfoOpen,
  rightPanelOpen,
  onToggleRightPanel,
  backgroundJobs,
  onCancelBackgroundJob,
  sessionMeta,
  onOpenImage,
  onOpenImagePath,
  onOpenInternalUrl,
  onToggleSessionMenu,
  onOpenSessionInfo,
  onCloseSessionInfo,
  onOpenFileVersions,
  onToggleMode,
  modeBusy,
  onToast,
  onRetryKernel,
  onOpenSettings,
  onSuggestion,
  loadingTipsEnabled,
  onDisableLoadingTips,
  chatSearchSeed,
  subagentDock,
  subagentPanel,
  restrictedWorkspace = false,
  onClearWorkspaceRestriction,
  children,
}: ChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRootRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const handleSearchNavigate = useCallback(() => {
    stickRef.current = false;
  }, []);

  const loadingTips = useMemo(() => getLoadingTips(getLanguage()), []);
  const showLoadingTips = loadingTipsEnabled !== false;

  const toolResults = useMemo(() => collectToolResults(messages), [messages]);
  const computedEditResolutions = useMemo(() => collectEditResolutions(messages), [messages]);
  const resolvedConflictIds = useMemo(() => collectResolvedConflictIds(messages), [messages]);
  const effectiveEditResolutions = useMemo<Record<string, EditResolution>>(() => {
    const merged: Record<string, EditResolution> = {};
    for (const [id, resolution] of computedEditResolutions) merged[id] = resolution;
    for (const [id, resolution] of Object.entries(editResolutions)) merged[id] = resolution;
    return merged;
  }, [computedEditResolutions, editResolutions]);
  const workspace = sessionMeta.workspace;
  const showGroupField =
    !!sessionMeta.groupWorkspace && !samePath(sessionMeta.groupWorkspace, sessionMeta.workspace);

  const lastAssistantIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  }, [messages]);

  const lastUserIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "user") return i;
    }
    return -1;
  }, [messages]);

  // WorkBuddy renders one assistant block per turn: tool-call-only assistant messages,
  // their tool results and the final answer all share a single avatar header.
  const renderItems = useMemo(() => groupChatMessages(messages, lastAssistantIndex), [messages, lastAssistantIndex]);
  const timelineItems = useMemo(() => {
    const events = [...(ttsrEvents ?? [])].sort((a, b) => a.timestamp - b.timestamp);
    const out: Array<
      | { kind: "render"; item: (typeof renderItems)[number] }
      | { kind: "ttsr"; event: TtsrEvent }
    > = [];
    let eventIndex = 0;
    for (const item of renderItems) {
      const ts = item.kind === "user" ? item.msg.timestamp : item.msgs[0]?.timestamp;
      while (eventIndex < events.length && ts != null && events[eventIndex].timestamp <= ts) {
        out.push({ kind: "ttsr", event: events[eventIndex++] });
      }
      out.push({ kind: "render", item });
    }
    while (eventIndex < events.length) out.push({ kind: "ttsr", event: events[eventIndex++] });
    return out;
  }, [renderItems, ttsrEvents]);

  const derivedDuration = useMemo(() => {
    if (turnDuration != null) return turnDuration;
    if (lastAssistantIndex < 0) return null;
    const assistant = messages[lastAssistantIndex];
    const user = lastUserIndex >= 0 && lastUserIndex < lastAssistantIndex ? messages[lastUserIndex] : undefined;
    if (assistant.timestamp && user?.timestamp && assistant.timestamp > user.timestamp) {
      const delta = assistant.timestamp - user.timestamp;
      if (delta < 24 * 3600 * 1000) return delta;
    }
    return null;
  }, [turnDuration, messages, lastAssistantIndex, lastUserIndex]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (stickRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, running, elapsedMs, ttsrEvents?.length]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const lastUserText = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role !== "user") continue;
      const text = textOfBlocks(messages[i].content);
      if (text.trim()) return text;
    }
    return "";
  }, [messages]);
  const showEmpty = !loading && messages.length === 0 && !running;
  const messageActionDisabled = kernelStatus !== "ready" || running || !!sessionActionBusy || !onRewindMessage || !onForkFromMessage;
  const messageActionDisabledTitle = kernelStatus !== "ready" ? t("会话未就绪") : t("任务运行中，无法回退");
  const todos = state?.todoPhases ?? [];
  const usage = state?.contextUsage;
  const advisor = advisorSummary(state);
  const showAdvisor = state?.advisorEnabled === true;
  const advisorTitle =
    advisor.entries.length > 0
      ? advisor.entries
          .map((entry) => {
            const meta = advisorStatusMeta(entry.status);
            const model = entry.model ? ` · ${entry.model.provider}/${entry.model.id}` : "";
            return `${entry.name} · ${meta.label}${model}`;
          })
          .join("\n")
      : advisor.label;
  const advisorBadgeLabel = advisorCatchup
    ? t("Advisor 补审中…")
    : advisor.kind === "running"
      ? "Advisor"
      : advisor.kind === "pending"
        ? t("Advisor · 待解析")
        : advisor.kind === "no_model"
          ? t("Advisor · 无模型")
          : advisor.kind === "quota_exhausted"
            ? t("Advisor · 配额耗尽")
            : advisor.kind === "error"
              ? t("Advisor · 错误")
              : advisor.kind === "paused"
                ? t("Advisor · 已暂停")
                : "Advisor";

  return (
    <div className="chat-shell">
      <div className="chat-primary">
        <header className="chat-header">
        <div className="chat-title-wrap">
          <div className="chat-title" title={title}>
            {title || t("新任务")}
          </div>
          {sessionMeta.worktree && (
            <span
              className="chat-branch-badge"
              title={t("Worktree 分支：{branch}（基于 {baseBranch}）", { branch: sessionMeta.worktree.branch, baseBranch: sessionMeta.worktree.baseBranch })}
            >
              <GitFork size={13} />
              <span>{sessionMeta.worktree.branch.replace(/^workbuddy\//, "")}</span>
            </span>
          )}
        </div>
        {restrictedWorkspace && onClearWorkspaceRestriction && (
          <WorkspaceTrustBanner onClearRestriction={onClearWorkspaceRestriction} />
        )}
        <div className="chat-header-actions">
          <ModeToggle mode="chat" disabled={modeBusy} onChange={onToggleMode} />
          {showAdvisor && (
            <button
              type="button"
              className={`advisor-badge ${advisorCatchup ? "is-catchup" : ""}`}
              title={advisorTitle || t("Advisor 状态")}
              onClick={() => onOpenSettings("models")}
            >
              <span className={`advisor-dot is-${advisorCatchup ? "warn" : advisor.tone}`} />
              <span>{advisorBadgeLabel}</span>
            </button>
          )}
          <ChatSearch
            messages={messages}
            sessionKey={sessionMeta.id || sessionMeta.file || ""}
            containerRef={searchRootRef}
            scrollRef={scrollRef}
            seed={chatSearchSeed}
            onNavigate={handleSearchNavigate}
            onToast={onToast}
          />
          <button
            type="button"
            className={`header-icon-btn ${sessionMenuOpen ? "is-active" : ""}`}
            title={t("会话菜单")}
            aria-haspopup="menu"
            aria-expanded={sessionMenuOpen}
            data-session-info-trigger
            onClick={onToggleSessionMenu}
          >
            <Menu size={17} />
          </button>
          <button
            type="button"
            className={`header-icon-btn ${rightPanelOpen ? "is-active" : ""}`}
            title={t("右侧面板")}
            onClick={onToggleRightPanel}
          >
            <PanelRightOpen size={17} />
          </button>
          <SessionMenu open={sessionMenuOpen} onClose={onToggleSessionMenu}>
            <div className="session-actions">
              <button
                type="button"
                className="session-action-btn"
                disabled={kernelStatus !== "ready" || running || !!sessionActionBusy || !onForkSession}
                title={t("基于当前会话创建分叉会话")}
                onClick={() => void onForkSession?.()}
              >
                <GitFork size={13} />
                <span>{t("分叉会话")}</span>
              </button>
              <button
                type="button"
                className="session-action-btn"
                disabled={kernelStatus !== "ready" || running || !!sessionActionBusy || !onExportSession}
                title={t("导出为 HTML 文件")}
                onClick={() => void onExportSession?.()}
              >
                <Download size={13} />
                <span>{t("导出 HTML")}</span>
              </button>
              <button
                type="button"
                className="session-action-btn"
                disabled={kernelStatus !== "ready" || running || !!sessionActionBusy || !onShareSession}
                title={t("生成端到端加密的分享链接")}
                onClick={() => void onShareSession?.()}
              >
                <Share2 size={13} />
                <span>{t("分享链接")}</span>
              </button>
              <button
                type="button"
                className="session-action-btn"
                disabled={!!sessionActionBusy || !onCopySessionSummary}
                title={t("复制会话摘要到剪贴板")}
                onClick={() => void onCopySessionSummary?.()}
              >
                <Copy size={13} />
                <span>{t("复制摘要")}</span>
              </button>
              <button
                type="button"
                className="session-action-btn"
                title={t("查看会话信息")}
                onClick={onOpenSessionInfo}
              >
                <Info size={13} />
                <span>{t("会话信息")}</span>
              </button>
            </div>
            {sessionExport && (
              <div className="session-result-box">
                <div className="inspector-label">{t("导出文件")}</div>
                <div className="session-result-text mono" title={sessionExport}>
                  {sessionExport}
                </div>
                <div className="session-result-actions">
                  <button
                    type="button"
                    className="goal-action-btn"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(sessionExport)
                        .then(() => onToast("success", t("导出路径已复制"), t("导出 HTML")))
                        .catch((err) => onToast("error", err instanceof Error ? err.message : String(err), t("复制失败")))
                    }
                  >
                    {t("复制路径")}</button>
                  <button
                    type="button"
                    className="goal-action-btn"
                    onClick={() =>
                      void api.openPath(sessionExport).then((result) => {
                        if (!result.ok) onToast("error", result.error, t("打开文件失败"));
                      })
                    }
                  >
                    {t("打开文件")}</button>
                </div>
              </div>
            )}
            {sessionShare && (
              <div className="session-result-box">
                <div className="inspector-label">{t("分享链接")}</div>
                <div className="session-result-text mono" title={sessionShare.url}>
                  {sessionShare.url}
                </div>
                <div className="session-result-actions">
                  <button
                    type="button"
                    className="goal-action-btn"
                    onClick={() =>
                      void navigator.clipboard
                        .writeText(sessionShare.url)
                        .then(() => onToast("success", t("分享链接已复制"), t("分享")))
                        .catch((err) => onToast("error", err instanceof Error ? err.message : String(err), t("复制失败")))
                    }
                  >
                    {t("复制链接")}</button>
                  <button
                    type="button"
                    className="goal-action-btn"
                    onClick={() =>
                      void api.openExternal(sessionShare.url).then((result) => {
                        if (!result.ok) onToast("error", result.error, t("打开链接失败"));
                      })
                    }
                  >
                    {t("打开链接")}</button>
                </div>
              </div>
            )}
          </SessionMenu>
          <SessionInfoPopover open={sessionInfoOpen} onClose={onCloseSessionInfo}>
            <div className="inspector-field">
              <div className="inspector-label">{t("标题")}</div>
              <div className="inspector-value" title={title}>
                {title || "—"}
              </div>
            </div>
            {(sessionMeta.worktree || showGroupField) && (
              <>
                <div className="inspector-field">
                  <div className="inspector-label">{t("分组")}</div>
                  <div className="inspector-value" title={sessionMeta.groupWorkspace}>
                    {sessionMeta.groupWorkspace || "—"}
                  </div>
                </div>
                {sessionMeta.worktree && (
                  <div className="inspector-field">
                    <div className="inspector-label">{t("Worktree 分支")}</div>
                    <div className="inspector-value mono">{sessionMeta.worktree.branch}</div>
                  </div>
                )}
              </>
            )}
            <div className="inspector-field">
              <div className="inspector-label">
                {sessionMeta.worktree ? t("Worktree 路径") : showGroupField ? t("任务文件夹") : t("工作区")}
              </div>
              <div className="inspector-value" title={sessionMeta.workspace}>
                {sessionMeta.workspace || "—"}
              </div>
            </div>
            <div className="inspector-field">
              <div className="inspector-label">{t("模型")}</div>
              <div className="inspector-value">
                {state?.model ? `${state.model.provider}/${state.model.id}` : t("未选择")}
              </div>
            </div>
            <div className="inspector-field">
              <div className="inspector-label">{t("思考强度")}</div>
              <div className="inspector-value">{state?.thinkingLevel ?? state?.configuredThinkingLevel ?? "—"}</div>
            </div>
            {usage && (
              <div className="inspector-field">
                <div className="inspector-label">{t("上下文用量")}</div>
                <div className="inspector-value">
                  {typeof usage.tokens === "number"
                    ? `${formatNumber(usage.tokens, getLanguage())} tokens${typeof usage.percent === "number" ? ` · ${Math.round(usage.percent)}%` : ""}`
                    : JSON.stringify(usage)}
                </div>
              </div>
            )}
            <div className="inspector-field">
              <div className="inspector-label">{t("会话 ID")}</div>
              <div className="inspector-value mono">{state?.sessionId ?? "—"}</div>
            </div>
            <div className="inspector-field">
              <div className="inspector-label">{t("会话文件")}</div>
              <div className="inspector-value mono break">{state?.sessionFile ?? sessionMeta.file ?? "—"}</div>
            </div>
            {onOpenFileVersions && (
              <div className="inspector-field">
                <div className="inspector-label">{t("文件版本")}</div>
                <button type="button" className="ghost-btn" onClick={onOpenFileVersions}>
                  <History size={14} /> {t("查看文件版本")}
                </button>
              </div>
            )}
          </SessionInfoPopover>
        </div>
      </header>

      <div className="chat-main">
        <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
          <div className="chat-column" ref={searchRootRef}>
            {kernelStatus === "error" && kernelError && (
              <div className="kernel-error">
                <AlertCircle size={16} />
                <div className="kernel-error-body">
                  <div className="kernel-error-title">{t("执行内核启动失败")}</div>
                  <div className="kernel-error-text">{kernelError}</div>
                </div>
                <button type="button" className="ghost-btn" onClick={onRetryKernel}>
                  {t("重试")}</button>
              </div>
            )}

            {kernelStatus === "starting" && messages.length === 0 && (
              <div className="kernel-starting">
                <Loader2 size={15} className="spin" /> {t("正在启动内嵌 omp 内核…")}</div>
            )}

            {loading && (
              <div className="session-loading">
                <Loader2 size={16} className="spin" /> {t("正在加载会话…")}</div>
            )}

            {showEmpty && (
              <div className="chat-empty">
                <Logo size={54} />
                <h1>{t("今天帮你做些什么？")}</h1>
                <p>{t("OmpBuddy 由源码内嵌的 omp 内核驱动，可以读写代码、执行命令、搜索网络。")}</p>
                {!modelConfigured && (
                  <button type="button" className="primary-btn" onClick={() => onOpenSettings("models")}>
                    {t("配置模型服务")}</button>
                )}
                <div className="suggestion-grid">
                  {SUGGESTIONS.map((s) => (
                    <button
                      type="button"
                      key={s.title}
                      className="suggestion-card"
                      onClick={() => onSuggestion(s.title)}
                    >
                      <span className="suggestion-title">{s.title}</span>
                      <span className="suggestion-detail">{s.detail}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {timelineItems.map((entry) => {
              if (entry.kind === "ttsr") {
                return (
                  <TtsrEventCard
                    key={entry.event.id}
                    event={entry.event}
                    onOpenSettings={() => onOpenSettings("omp:context")}
                  />
                );
              }
              const item = entry.item;
              if (item.kind === "user") {
                const blocks = item.msg.content;
                const text = blocks
                  .map((b) => (b.type === "text" ? (b as TextBlock).text : ""))
                  .filter(Boolean)
                  .join("\n");
                const entryId = branchEntryIds[item.msg.key];
                return (
                  <div className="msg-user-row" key={item.msg.key}>
                    {entryId && (
                      <div className="msg-user-actions" role="group" aria-label={t("消息操作")}>
                        <button
                          type="button"
                          className="msg-action-btn"
                          data-action="rewind"
                          title={messageActionDisabled ? messageActionDisabledTitle : t("回退")}
                          aria-label={t("回退")}
                          disabled={messageActionDisabled}
                          onClick={async (event) => {
                            event.stopPropagation();
                            if (messageActionDisabled) return;
                            const confirmed = await confirmDialog({
                              title: t("回退"),
                              message: t(
                                "回退到此消息之前？后续回复将从会话中隐藏（仍保留在会话文件树中），工作区文件不会自动还原，可用「文件版本」恢复。继续？",
                              ),
                              danger: true,
                            });
                            if (!confirmed) return;
                            void onRewindMessage?.(entryId, "rewind");
                          }}
                        >
                          {sessionActionBusy === "rewind" ? (
                            <Loader2 size={13} className="spin" />
                          ) : (
                            <RotateCcw size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="msg-action-btn"
                          data-action="resend"
                          title={messageActionDisabled ? messageActionDisabledTitle : t("重新生成")}
                          aria-label={t("重新生成")}
                          disabled={messageActionDisabled}
                          onClick={async (event) => {
                            event.stopPropagation();
                            if (messageActionDisabled) return;
                            const confirmed = await confirmDialog({
                              title: t("重新生成"),
                              message: t(
                                "回退到此消息并重新发送？后续回复将从会话中隐藏（仍保留在会话文件树中），工作区文件不会自动还原，可用「文件版本」恢复。继续？",
                              ),
                              danger: true,
                            });
                            if (!confirmed) return;
                            void onRewindMessage?.(entryId, "resend");
                          }}
                        >
                          {sessionActionBusy === "resend" ? (
                            <Loader2 size={13} className="spin" />
                          ) : (
                            <RefreshCw size={13} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="msg-action-btn"
                          data-action="fork"
                          title={messageActionDisabled ? messageActionDisabledTitle : t("分叉")}
                          aria-label={t("分叉")}
                          disabled={messageActionDisabled}
                          onClick={async (event) => {
                            event.stopPropagation();
                            if (messageActionDisabled) return;
                            const confirmed = await confirmDialog({
                              title: t("分叉"),
                              message: t("将基于到此消息为止的历史创建一个新会话，继续？"),
                              danger: true,
                            });
                            if (!confirmed) return;
                            void onForkFromMessage?.(entryId);
                          }}
                        >
                          {sessionActionBusy === "forkMessage" ? (
                            <Loader2 size={13} className="spin" />
                          ) : (
                            <GitFork size={13} />
                          )}
                        </button>
                      </div>
                    )}
                    <div className="msg-user-bubble">
                      <ImageThumbs blocks={blocks} onOpenImage={onOpenImage} />
                       {text && (
                         <div className="msg-user-text" data-chat-search-scope="user">
                           <InternalUrlText text={text} onOpenInternalUrl={onOpenInternalUrl} onToast={onToast} />
                         </div>
                       )}
                    </div>
                  </div>
                );
              }
              const lastMessage = item.msgs[item.msgs.length - 1];
              const streaming = !!lastMessage?.streaming;
              return (
                <div className="msg-assistant" key={item.msgs[0].key}>
                  <div className="msg-assistant-head">
                    <Logo size={28} />
                    <span className="msg-assistant-name">OmpBuddy</span>
                  </div>
                  {item.containsLast && (
                    <div className="msg-assistant-status">
                      {running && streaming ? (
                        <>
                          <Loader2 size={12} className="spin" />
                          <span>{t("正在处理…")}{" "}{formatClock(elapsedMs)}</span>
                          {showLoadingTips && (
                            <LoadingTip tips={loadingTips} onDismiss={onDisableLoadingTips} />
                          )}
                        </>
                      ) : running ? (
                        <>
                          <Loader2 size={12} className="spin" />
                          <span>{t("正在执行…")}{" "}{formatClock(elapsedMs)}</span>
                        </>
                      ) : (
                        <>
                          <span>
                            {t("已完成")}{derivedDuration != null ? ` ${formatClock(derivedDuration)}` : ""}
                          </span>
                          <ChevronRight size={13} />
                        </>
                      )}
                    </div>
                  )}
                  <AssistantTurnBlocks
                    msgs={item.msgs}
                    running={item.containsLast && running}
                    toolStates={toolStates}
                    toolResults={toolResults}
                    workspace={workspace}
                     onOpenImage={onOpenImage}
                     onOpenImagePath={onOpenImagePath}
                     onOpenInternalUrl={onOpenInternalUrl}
                     editResolutions={effectiveEditResolutions}
                     resolvingEditId={resolvingEditId}
                     editBusy={kernelStatus !== "ready" || running}
                     onResolveEdit={onResolveEdit}
                     resolvedConflictIds={resolvedConflictIds}
                     onToast={onToast}
                  />
                  {item.msgs.map((msg) => {
                    const rawError = msg.errorMessage?.trim() ?? "";
                    const aborted = /^(Interrupted by user|Request was aborted)$/i.test(rawError);
                    return (
                      <div key={msg.key}>
                        {rawError && (
                          <div className="msg-error">
                            <AlertCircle size={14} /> {localizeOmpText(rawError)}
                            {aborted && item.containsLast && messages[messages.length - 1]?.role === "assistant" && lastUserText && !running && (
                              <button type="button" className="ghost-btn msg-retry-btn" onClick={() => onSuggestion(lastUserText)}>
                                {t("重试")}
                              </button>
                            )}
                          </div>
                        )}
                        {thinkingOfBlocks(msg.content) === "" && msg.content.length === 0 && !msg.streaming && !aborted && (
                          <div className="msg-muted">{t("（无输出）")}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {running && messages.length > 0 && messages[messages.length - 1]?.role === "user" && (
              <div className="msg-assistant">
                <div className="msg-assistant-head">
                  <Logo size={28} />
                  <span className="msg-assistant-name">OmpBuddy</span>
                </div>
                <div className="assistant-typing">
                  <Loader2 size={14} className="spin" /> {" "}{t("正在思考…")}{" "}{formatClock(elapsedMs)}
                  {showLoadingTips && (
                    <LoadingTip tips={loadingTips} onDismiss={onDisableLoadingTips} />
                  )}
                </div>
              </div>
            )}

            {!running && !loading && kernelStatus === "ready" && messages.length > 0 && messages[messages.length - 1]?.role === "user" && (
              <div className="msg-assistant">
                <div className="msg-assistant-head">
                  <Logo size={28} />
                  <span className="msg-assistant-name">OmpBuddy</span>
                </div>
                <div className="msg-error">
                  <AlertCircle size={14} /> {t("已中断")}
                  {lastUserText && (
                    <button type="button" className="ghost-btn msg-retry-btn" onClick={() => onSuggestion(lastUserText)}>
                      {t("重试")}
                    </button>
                  )}
                </div>
              </div>
            )}

            <TodoPanel className="chat-todo" phases={todos} active={running} />

            {!loading && messages.length > 0 && running && (
              <div className="chat-bottom-spacer" />
            )}
            <div ref={bottomRef} />
          </div>
        </div>

      </div>

      <div className="chat-composer-area">
        {subagentDock}
        <BackgroundTaskPanel
          jobs={backgroundJobs}
          onCancel={onCancelBackgroundJob}
          tips={loadingTips}
          tipsEnabled={showLoadingTips}
          onDismissTip={onDisableLoadingTips}
        />
        {children}
      </div>
      </div>
      {subagentPanel}
    </div>
  );
}
