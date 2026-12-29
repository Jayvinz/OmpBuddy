import { Children, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  ChevronDown,
  ChevronRight,
  GitFork,
  Loader2,
  PanelRight,
  Search,
  Share2,
  X,
} from "lucide-react";
import type {
  ContentBlock,
  ImageBlock,
  KernelState,
  SessionMeta,
  TextBlock,
  ThinkingBlock,
  ToolCallBlock,
  ToolRunState,
  UiMessage,
} from "../types";
import { formatClock, isRecord, resultText, thinkingOfBlocks } from "../lib/messages";
import { Logo } from "./Logo";
import { Markdown } from "./Markdown";
import { ToolCard } from "./ToolCard";

interface ChatViewProps {
  title: string;
  messages: UiMessage[];
  toolStates: Record<string, ToolRunState>;
  state: KernelState | null;
  running: boolean;
  elapsedMs: number;
  turnDuration: number | null;
  loading: boolean;
  kernelStatus: "idle" | "starting" | "ready" | "error";
  kernelError: string;
  modelConfigured: boolean;
  showInspector: boolean;
  sessionMeta: SessionMeta;
  onToggleInspector: () => void;
  onExport: () => void;
  onOpenSearch: () => void;
  onRetryKernel: () => void;
  onOpenSettings: (section?: string) => void;
  onSuggestion: (text: string) => void;
  children?: ReactNode;
}

const SUGGESTIONS = [
  { title: "分析当前项目结构", detail: "梳理技术栈、目录与关键模块" },
  { title: "解释这段代码", detail: "找到入口并说明它如何工作" },
  { title: "定位并修复一个问题", detail: "复现、定位根因并给出修复" },
  { title: "实现一个新功能", detail: "从需求到代码与验证" },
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
        <span className="reasoning-title">深度思考</span>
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
  read: { withTopic: "查看 {topic}", noTopic: "查看相关文件", verb: "查看文件" },
  search: { withTopic: "定位{topic}相关代码", noTopic: "搜索相关代码", verb: "定位代码" },
  research: { withTopic: "收集{topic}资料", noTopic: "收集资料", verb: "收集资料" },
  modify: { withTopic: "修改{topic}", noTopic: "修改文件", verb: "修改" },
  command: { withTopic: "运行 {topic}", noTopic: "运行命令", verb: "运行校验" },
  plan: { withTopic: "整理 {topic} 计划", noTopic: "整理计划", verb: "整理计划" },
  collab: { withTopic: "协作处理{topic}", noTopic: "协作分派", verb: "协作分派" },
  external: { withTopic: "获取 {topic}", noTopic: "调用外部服务", verb: "调用服务" },
  other: { withTopic: "处理{topic}", noTopic: "处理多个步骤", verb: "处理" },
};

function summarySpec(name: string): ToolSummarySpec {
  if (name.startsWith("mcp__")) {
    return { group: "external", category: "mcpCall", action: "调用 MCP", noObject: "调用 MCP 工具", fields: ["query", "name", "url"] };
  }
  const bare = name.includes("__") ? name.slice(name.lastIndexOf("__") + 2) : name;
  switch (bare.toLowerCase()) {
    case "read":
    case "read_file":
      return { group: "read", category: "file_read", action: "读取", noObject: "查看相关文件", fields: SUMMARY_FILE_FIELDS };
    case "write":
    case "write_to_file":
      return { group: "modify", category: "file_write", action: "写入", noObject: "写入文件", fields: SUMMARY_FILE_FIELDS };
    case "edit":
    case "multi_edit":
    case "apply_patch":
      return { group: "modify", category: "file_edit", action: "修改", noObject: "修改文件", fields: SUMMARY_FILE_FIELDS };
    case "ls":
    case "list_dir":
      return { group: "read", category: "dir_list", action: "查看文件列表", noObject: "查看文件列表", fields: ["path", "directory", "dir"] };
    case "glob":
    case "find":
      return { group: "search", category: "file_search", action: "搜索文件", noObject: "搜索相关文件", fields: ["pattern", "path"] };
    case "grep":
      return { group: "search", category: "content_search", action: "搜索代码", noObject: "搜索相关代码", fields: ["pattern", "path"] };
    case "bash":
    case "execute_command":
      return { group: "command", category: "command", action: "运行命令", noObject: "运行命令", fields: [] };
    case "web_search":
      return { group: "research", category: "web_search", action: "搜索资料", noObject: "搜索网络资料", fields: ["query"] };
    case "web_fetch":
      return { group: "external", category: "web_fetch", action: "读取网页", noObject: "读取网页内容", fields: ["url", "uri"] };
    case "todo":
    case "todo_write":
      return { group: "plan", category: "todo", action: "整理任务计划", noObject: "整理任务计划", fields: [] };
    case "task":
      return { group: "collab", category: "subtask", action: "调用子任务", noObject: "调用子任务", fields: ["description", "prompt", "name"] };
    case "ask":
    case "ask_user_question":
      return { group: "collab", category: "userQuestion", action: "等待你的回答", noObject: "等待你的回答", fields: ["question"] };
    default:
      return { group: "other", category: "unknown", action: "执行操作", noObject: "执行其他操作", fields: [] };
  }
}

function compressToolObject(value: unknown): string | undefined {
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
      object = compressToolObject(args[field]);
      if (object) break;
    }
    return { spec, object, useful: spec.category !== "unknown" || !!object };
  });
  const useful = atoms.filter((atom) => atom.useful);
  if (useful.length === 0) return "继续执行";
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
    return verb1 === verb2 ? `${verb1}：${topic}` : `${verb1}、${verb2}：${topic}`;
  }
  const categories = new Set(useful.map((atom) => atom.spec.category)).size;
  if (categories > 3) return `${categories} 类操作`;
  return GROUP_SUMMARY[sortedGroups[0]].noTopic;
}

function ImageThumbs({ blocks }: { blocks: ContentBlock[] }) {
  const images = blocks.filter((b): b is ImageBlock => b.type === "image" && typeof b.data === "string");
  if (images.length === 0) return null;
  return (
    <div className="msg-images">
      {images.map((img, index) => (
        <img
          key={index}
          src={`data:${typeof img.mimeType === "string" ? img.mimeType : "image/png"};base64,${String(img.data)}`}
          alt="附件图片"
        />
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
        {errorCount > 0 && <span className="process-fold-error">{errorCount} 个错误</span>}
        <span className="process-fold-arrow">
          <ChevronDown size={16} />
        </span>
      </button>
      {open && (
        <div className="process-fold-body">
          {visibleStart > 0 && (
            <button type="button" className="process-fold-more" onClick={() => setPages((v) => v + 1)}>
              显示更早的 {visibleStart} 条
            </button>
          )}
          {items.slice(visibleStart)}
        </div>
      )}
    </div>
  );
}

function AssistantTurnBlocks({
  msgs,
  running,
  toolStates,
  toolResults,
}: {
  msgs: UiMessage[];
  running: boolean;
  toolStates: Record<string, ToolRunState>;
  toolResults: Map<string, { text: string; isError: boolean }>;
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
      segment.fold = laterText || !turnStreaming;
      const calls = segment.items
        .filter((item) => item.block.type === "toolCall")
        .map((item) => item.block as ToolCallBlock);
      const adjacent = segmentBodyText(result[index + 1]) ?? segmentBodyText(result[index - 1]);
      segment.summary = computeProcessSummary(calls, adjacent);
    }
    return result;
  }, [flat, turnStreaming]);

  const renderBlock = (item: TurnBlock) => {
    const block = item.block;
    if (block.type === "thinking") {
      return <ReasoningView key={item.key} text={(block as ThinkingBlock).thinking} streaming={item.streaming} />;
    }
    if (block.type === "text") {
      return <Markdown key={item.key} text={(block as TextBlock).text} />;
    }
    if (block.type === "toolCall") {
      const call = block as ToolCallBlock;
      return (
        <ToolCard
          key={item.key}
          call={call}
          run={toolStates[call.id]}
          result={toolResults.get(call.id)}
        />
      );
    }
    if (block.type === "image" && typeof block.data === "string") {
      return (
        <img
          key={item.key}
          className="msg-inline-image"
          src={`data:${typeof block.mimeType === "string" ? block.mimeType : "image/png"};base64,${block.data}`}
          alt="图片"
        />
      );
    }
    return null;
  };

  if (flat.length === 0) {
    return turnStreaming ? (
      <div className="assistant-typing">
        <Loader2 size={14} className="spin" /> 正在思考{"\u2026"}
      </div>
    ) : null;
  }
  return (
    <div className="assistant-blocks">
      {segments.map((segment) => {
        if (segment.kind === "normal" || !segment.fold) {
          return segment.items.map(renderBlock);
        }
        const errorCount = segment.items.reduce((count, item) => {
          if (item.block.type !== "toolCall") return count;
          const call = item.block as ToolCallBlock;
          const status = toolStates[call.id]?.status ?? (toolResults.get(call.id)?.isError ? "error" : "done");
          return status === "error" ? count + 1 : count;
        }, 0);
        return (
          <ProcessFold
            key={`fold-${segment.items[0].key}`}
            summary={segment.summary}
            errorCount={errorCount}
          >
            {segment.items.map(renderBlock)}
          </ProcessFold>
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
  running,
  elapsedMs,
  turnDuration,
  loading,
  kernelStatus,
  kernelError,
  modelConfigured,
  showInspector,
  sessionMeta,
  onToggleInspector,
  onExport,
  onOpenSearch,
  onRetryKernel,
  onOpenSettings,
  onSuggestion,
  children,
}: ChatViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  const toolResults = useMemo(() => {
    const map = new Map<string, { text: string; isError: boolean }>();
    for (const msg of messages) {
      if (msg.role !== "toolResult" || !msg.toolCallId) continue;
      map.set(msg.toolCallId, { text: resultText(msg.content), isError: !!msg.isError });
    }
    return map;
  }, [messages]);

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
  const renderItems = useMemo(() => {
    type Item =
      | { kind: "user"; msg: UiMessage }
      | { kind: "assistant"; msgs: UiMessage[]; containsLast: boolean };
    const items: Item[] = [];
    let i = 0;
    while (i < messages.length) {
      const msg = messages[i];
      if (msg.role === "user") {
        items.push({ kind: "user", msg });
        i++;
        continue;
      }
      if (msg.role === "assistant") {
        const msgs: UiMessage[] = [];
        let j = i;
        while (j < messages.length) {
          const cur = messages[j];
          if (cur.role === "assistant") {
            msgs.push(cur);
            j++;
            continue;
          }
          if (cur.role === "toolResult" || cur.role === "developer") {
            j++;
            continue;
          }
          break;
        }
        items.push({ kind: "assistant", msgs, containsLast: msgs[msgs.length - 1] === messages[lastAssistantIndex] });
        i = j;
        continue;
      }
      i++;
    }
    return items;
  }, [messages, lastAssistantIndex]);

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
  }, [messages, running, elapsedMs]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };

  const showEmpty = !loading && messages.length === 0 && !running;
  const todos = state?.todoPhases ?? [];
  const usage = state?.contextUsage;

  return (
    <div className="chat-shell">
      <header className="chat-header">
        <div className="chat-title-wrap">
          <div className="chat-title" title={title}>
            {title || "新任务"}
          </div>
          {sessionMeta.worktree && (
            <span
              className="chat-branch-badge"
              title={`Worktree 分支：${sessionMeta.worktree.branch}（基于 ${sessionMeta.worktree.baseBranch}）`}
            >
              <GitFork size={13} />
              <span>{sessionMeta.worktree.branch.replace(/^workbuddy\//, "")}</span>
            </span>
          )}
        </div>
        <div className="chat-header-actions">
          <button type="button" className="header-icon-btn" title="搜索会话" onClick={onOpenSearch}>
            <Search size={17} />
          </button>
          <button type="button" className="header-icon-btn" title="导出为 HTML" onClick={onExport}>
            <Share2 size={17} />
          </button>
          <button
            type="button"
            className={`header-icon-btn ${showInspector ? "is-active" : ""}`}
            title="会话信息"
            onClick={onToggleInspector}
          >
            <PanelRight size={17} />
          </button>
        </div>
      </header>

      <div className="chat-main">
        <div className="chat-scroll" ref={scrollRef} onScroll={onScroll}>
          <div className="chat-column">
            {kernelStatus === "error" && kernelError && (
              <div className="kernel-error">
                <AlertCircle size={16} />
                <div className="kernel-error-body">
                  <div className="kernel-error-title">执行内核启动失败</div>
                  <div className="kernel-error-text">{kernelError}</div>
                </div>
                <button type="button" className="ghost-btn" onClick={onRetryKernel}>
                  重试
                </button>
              </div>
            )}

            {kernelStatus === "starting" && messages.length === 0 && (
              <div className="kernel-starting">
                <Loader2 size={15} className="spin" /> 正在启动内嵌 omp 内核…
              </div>
            )}

            {loading && (
              <div className="session-loading">
                <Loader2 size={16} className="spin" /> 正在加载会话…
              </div>
            )}

            {showEmpty && (
              <div className="chat-empty">
                <Logo size={54} />
                <h1>今天帮你做些什么？</h1>
                <p>PiBuddy 由源码内嵌的 omp 内核驱动，可以读写代码、执行命令、搜索网络。</p>
                {!modelConfigured && (
                  <button type="button" className="primary-btn" onClick={() => onOpenSettings("models")}>
                    配置模型服务
                  </button>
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

            {renderItems.map((item) => {
              if (item.kind === "user") {
                const blocks = item.msg.content;
                const text = blocks
                  .map((b) => (b.type === "text" ? (b as TextBlock).text : ""))
                  .filter(Boolean)
                  .join("\n");
                return (
                  <div className="msg-user-row" key={item.msg.key}>
                    <div className="msg-user-bubble">
                      <ImageThumbs blocks={blocks} />
                      {text && <div className="msg-user-text">{text}</div>}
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
                    <span className="msg-assistant-name">PiBuddy</span>
                  </div>
                  {item.containsLast && (
                    <div className="msg-assistant-status">
                      {running && streaming ? (
                        <>
                          <Loader2 size={12} className="spin" />
                          <span>正在处理… {formatClock(elapsedMs)}</span>
                        </>
                      ) : running ? (
                        <>
                          <Loader2 size={12} className="spin" />
                          <span>正在执行… {formatClock(elapsedMs)}</span>
                        </>
                      ) : (
                        <>
                          <span>
                            已完成{derivedDuration != null ? ` ${formatClock(derivedDuration)}` : ""}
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
                  />
                  {item.msgs.map((msg) => (
                    <div key={msg.key}>
                      {msg.errorMessage && (
                        <div className="msg-error">
                          <AlertCircle size={14} /> {msg.errorMessage}
                        </div>
                      )}
                      {thinkingOfBlocks(msg.content) === "" && msg.content.length === 0 && !msg.streaming && (
                        <div className="msg-muted">（无输出）</div>
                      )}
                    </div>
                  ))}
                </div>
              );
            })}

            {running && messages.length > 0 && messages[messages.length - 1]?.role === "user" && (
              <div className="msg-assistant">
                <div className="msg-assistant-head">
                  <Logo size={28} />
                  <span className="msg-assistant-name">PiBuddy</span>
                </div>
                <div className="assistant-typing">
                  <Loader2 size={14} className="spin" /> 正在思考… {formatClock(elapsedMs)}
                </div>
              </div>
            )}

            {todos.length > 0 && (
              <div className="todo-card">
                <div className="todo-head">
                  <span>任务清单</span>
                  <ChevronDown size={14} />
                </div>
                {todos.map((phase, pi) => (
                  <div className="todo-phase" key={`${phase.name}-${pi}`}>
                    {phase.name && <div className="todo-phase-name">{phase.name}</div>}
                    {(phase.tasks ?? []).map((task, ti) => (
                      <div className={`todo-task todo-${task.status ?? "pending"}`} key={`${task.content}-${ti}`}>
                        <span className="todo-dot" />
                        <span>{task.content}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            )}

            {!loading && messages.length > 0 && running && (
              <div className="chat-bottom-spacer" />
            )}
            <div ref={bottomRef} />
          </div>
        </div>

        {showInspector && (
          <aside className="inspector">
            <div className="inspector-head">
              <span>会话信息</span>
              <button type="button" className="icon-plain" onClick={onToggleInspector}>
                <X size={14} />
              </button>
            </div>
            <div className="inspector-body">
              {sessionMeta.worktree && (
                <>
                  <div className="inspector-field">
                    <div className="inspector-label">分组</div>
                    <div className="inspector-value" title={sessionMeta.groupWorkspace}>
                      {sessionMeta.groupWorkspace || "—"}
                    </div>
                  </div>
                  <div className="inspector-field">
                    <div className="inspector-label">Worktree 分支</div>
                    <div className="inspector-value mono">{sessionMeta.worktree.branch}</div>
                  </div>
                </>
              )}
              <div className="inspector-field">
                <div className="inspector-label">{sessionMeta.worktree ? "Worktree 路径" : "工作区"}</div>
                <div className="inspector-value" title={sessionMeta.workspace}>
                  {sessionMeta.workspace || "—"}
                </div>
              </div>
              <div className="inspector-field">
                <div className="inspector-label">模型</div>
                <div className="inspector-value">
                  {state?.model ? `${state.model.provider}/${state.model.id}` : "未选择"}
                </div>
              </div>
              <div className="inspector-field">
                <div className="inspector-label">思考强度</div>
                <div className="inspector-value">{state?.thinkingLevel ?? state?.configuredThinkingLevel ?? "—"}</div>
              </div>
              {usage && (
                <div className="inspector-field">
                  <div className="inspector-label">上下文用量</div>
                  <div className="inspector-value">
                    {typeof usage.tokens === "number"
                      ? `${usage.tokens.toLocaleString()} tokens${typeof usage.percent === "number" ? ` · ${Math.round(usage.percent)}%` : ""}`
                      : JSON.stringify(usage)}
                  </div>
                </div>
              )}
              <div className="inspector-field">
                <div className="inspector-label">会话 ID</div>
                <div className="inspector-value mono">{state?.sessionId ?? "—"}</div>
              </div>
              <div className="inspector-field">
                <div className="inspector-label">会话文件</div>
                <div className="inspector-value mono break">{state?.sessionFile ?? sessionMeta.file ?? "—"}</div>
              </div>
              <div className="inspector-actions">
                <button type="button" className="ghost-btn" onClick={onExport}>
                  导出 HTML
                </button>
              </div>
            </div>
          </aside>
        )}
      </div>

      <div className="chat-composer-area">
        {children}
        <div className="chat-disclaimer">内容由 AI 生成，请核实重要信息</div>
      </div>
    </div>
  );
}
