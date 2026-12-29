import { useEffect, useMemo, useRef, type ReactNode } from "react";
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
import { formatClock, resultText, thinkingOfBlocks } from "../lib/messages";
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

function ThinkingView({ text, streaming, defaultOpen }: { text: string; streaming?: boolean; defaultOpen?: boolean }) {
  if (!text.trim()) return null;
  return (
    <details className="thinking" open={defaultOpen}>
      <summary>
        <span>思考过程</span>
        {streaming && <span className="thinking-live">思考中…</span>}
      </summary>
      <div className="thinking-body">{text}</div>
    </details>
  );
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

function AssistantBlocks({
  blocks,
  streaming,
  toolStates,
  toolResults,
}: {
  blocks: ContentBlock[];
  streaming?: boolean;
  toolStates: Record<string, ToolRunState>;
  toolResults: Map<string, { text: string; isError: boolean }>;
}) {
  const visible = blocks.filter((b) => {
    if (b.type === "text") return (b as TextBlock).text.trim().length > 0;
    if (b.type === "thinking") return (b as ThinkingBlock).thinking.trim().length > 0;
    return b.type === "toolCall" || b.type === "image";
  });
  if (visible.length === 0) {
    return streaming ? (
      <div className="assistant-typing">
        <Loader2 size={14} className="spin" /> 正在思考…
      </div>
    ) : null;
  }
  return (
    <div className="assistant-blocks">
      {blocks.map((block, index) => {
        if (block.type === "thinking") {
          const text = (block as ThinkingBlock).thinking;
          if (!text.trim()) return null;
          return <ThinkingView key={`th-${index}`} text={text} streaming={streaming} />;
        }
        if (block.type === "text") {
          const text = (block as TextBlock).text;
          if (!text.trim()) return null;
          return <Markdown key={`md-${index}`} text={text} />;
        }
        if (block.type === "toolCall") {
          const call = block as ToolCallBlock;
          return (
            <ToolCard
              key={`tc-${call.id}-${index}`}
              call={call}
              run={toolStates[call.id]}
              result={toolResults.get(call.id)}
            />
          );
        }
        if (block.type === "image" && typeof block.data === "string") {
          return (
            <img
              key={`img-${index}`}
              className="msg-inline-image"
              src={`data:${typeof block.mimeType === "string" ? block.mimeType : "image/png"};base64,${block.data}`}
              alt="图片"
            />
          );
        }
        return null;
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
                  {item.msgs.map((msg, msgIndex) => (
                    <div key={msg.key}>
                      <AssistantBlocks
                        blocks={msg.content}
                        streaming={!!msg.streaming || (item.containsLast && running && msgIndex === item.msgs.length - 1)}
                        toolStates={toolStates}
                        toolResults={toolResults}
                      />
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
