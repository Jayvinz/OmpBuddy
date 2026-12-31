import { useEffect, useMemo, useRef } from "react";
import { AlertCircle, Bot, List, Loader2, X } from "lucide-react";
import type { ImagePreviewInput, SubagentInfo, TextBlock, ToolRunState, UiMessage } from "../types";
import { collectToolResults, formatClock, groupChatMessages } from "../lib/messages";
import {
  cleanSubagentTaskText,
  isSubagentActive,
  subagentName,
  subagentRole,
  subagentStatusText,
  vibeStateText,
  vibeTierOf,
} from "../lib/subagents";
import { AssistantTurnBlocks } from "./ChatView";
import { Markdown } from "./Markdown";
import { t } from "../lib/i18n";

interface SubagentPanelProps {
  subagent: SubagentInfo;
  messages: UiMessage[];
  toolStates: Record<string, ToolRunState>;
  loading: boolean;
  workspace?: string;
  onOpenImage?: (image: ImagePreviewInput) => void;
  onOpenImagePath?: (path: string) => void;
  onClose: () => void;
}

export function SubagentPanel({
  subagent,
  messages,
  toolStates,
  loading,
  workspace,
  onOpenImage,
  onOpenImagePath,
  onClose,
}: SubagentPanelProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const tier = vibeTierOf(subagent);
  const role = tier ? "Vibe worker" : subagentRole(subagent);
  const name = subagentName(subagent);
  const active = isSubagentActive(subagent.status);
  const statusText = tier ? vibeStateText(subagent.vibeState) || subagentStatusText(subagent.status) : subagentStatusText(subagent.status);
  const duration =
    typeof subagent.durationMs === "number" && subagent.durationMs > 0 ? formatClock(subagent.durationMs) : "";

  const toolResults = useMemo(() => collectToolResults(messages), [messages]);

  const lastAssistantIndex = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === "assistant") return i;
    }
    return -1;
  }, [messages]);

  const items = useMemo(() => groupChatMessages(messages, lastAssistantIndex), [messages, lastAssistantIndex]);
  const firstUserKey = useMemo(() => messages.find((msg) => msg.role === "user")?.key, [messages]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [messages, subagent.status, subagent.durationMs, loading]);

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  const hasAssistant = items.some((item) => item.kind === "assistant");

  return (
    <aside className="subagent-panel" aria-label={t("子代理会话")}>
      <div className="subagent-panel-head">
        <span className="subagent-avatar" aria-hidden="true">
          <List size={13} />
        </span>
        <div className="subagent-panel-title" title={role}>
          <strong>{role}</strong>
          {tier && <span className={`vibe-tier-badge is-${tier}`}>{tier}</span>}
          {name && <span className="subagent-panel-name">{name}</span>}
          <span className="subagent-panel-suffix">{tier ? `· ${statusText}` : t("的任务")}</span>
        </div>
        <button type="button" className="subagent-panel-close" title={t("关闭")} onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="subagent-panel-scroll" ref={scrollRef} onScroll={onScroll}>
        <div className="subagent-panel-body">
          {tier && (
            <div className="vibe-panel-banner" role="note">
              <div>
                {t("只读模式：RPC 未暴露")}<code>/vibe</code> {" "}{t("与")}{" "}<code>vibe_send</code> / <code>vibe_kill</code>{t("；当前仅展示 worker 输出，发送消息/终止请在 omp TUI/CLI 中操作。")}</div>
              <div className="vibe-readonly-actions">
                <button type="button" className="ghost-btn" disabled title={t("RPC 模式不支持 vibe_send")}>
                  {t("发送消息")}</button>
                <button type="button" className="ghost-btn is-danger" disabled title={t("RPC 模式不支持 vibe_kill")}>
                  {t("终止 worker")}</button>
              </div>
            </div>
          )}
          {loading && messages.length === 0 && (
            <div className="subagent-panel-state">
              <Loader2 size={15} className="spin" /> {t("正在加载子代理会话…")}</div>
          )}

          {!loading && messages.length === 0 && !active && (
            <div className="subagent-panel-state">{t("该子代理没有可显示的会话消息")}</div>
          )}

          {items.map((item) => {
            if (item.kind === "user") {
              const rawText = item.msg.content
                .map((block) => (block.type === "text" ? (block as TextBlock).text : ""))
                .filter(Boolean)
                .join("\n");
              const isDispatch = item.msg.key === firstUserKey;
              const text = isDispatch ? cleanSubagentTaskText(rawText) : rawText;
              if (!text.trim()) return null;
              return (
                <div className="subagent-dispatch" key={item.msg.key}>
                  <div className="subagent-dispatch-head">
                    <Bot size={14} />
                    <span>{t("主代理")}</span>
                    {isDispatch && <span className="subagent-dispatch-tag">{t("下发任务")}</span>}
                  </div>
                  <div className="subagent-dispatch-body">
                    <Markdown
                      text={text}
                      workspace={workspace}
                      onOpenImage={onOpenImage}
                      onOpenImagePath={onOpenImagePath}
                    />
                  </div>
                </div>
              );
            }
            const lastMessage = item.msgs[item.msgs.length - 1];
            return (
              <div className="msg-assistant" key={item.msgs[0].key}>
                <div className="msg-assistant-head">
                  <span className="subagent-avatar" aria-hidden="true">
                    <List size={13} />
                  </span>
                  <span className="msg-assistant-name">{role}</span>
                  {name && <span className="subagent-message-name">{name}</span>}
                </div>
                {item.containsLast && (
                  <div className="msg-assistant-status">
                    {active && <Loader2 size={12} className="spin" />}
                    <span>
                      {statusText}
                      {duration ? ` ${duration}` : ""}
                    </span>
                  </div>
                )}
                <AssistantTurnBlocks
                  msgs={item.msgs}
                  running={item.containsLast && active}
                  toolStates={toolStates}
                  toolResults={toolResults}
                  workspace={workspace}
                  onOpenImage={onOpenImage}
                  onOpenImagePath={onOpenImagePath}
                />
                {lastMessage?.errorMessage && (
                  <div className="msg-error">
                    <AlertCircle size={14} /> {lastMessage.errorMessage}
                  </div>
                )}
              </div>
            );
          })}

          {active && !loading && !hasAssistant && (
            <div className="msg-assistant">
              <div className="msg-assistant-head">
                <span className="subagent-avatar" aria-hidden="true">
                  <List size={13} />
                </span>
                <span className="msg-assistant-name">{role}</span>
                {name && <span className="subagent-message-name">{name}</span>}
              </div>
              <div className="msg-assistant-status">
                <Loader2 size={12} className="spin" />
                <span>{statusText}</span>
              </div>
              <div className="assistant-typing">
                <Loader2 size={14} className="spin" /> {subagent.lastIntent || (subagent.currentTool ? t("正在执行 {currentTool}", { currentTool: subagent.currentTool }) : t("正在思考…"))}
              </div>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
