import type { UiMessage } from "../types";

/** Pick the first http(s) URL, preferring a share link with a fragment key. */
export function extractShareUrl(text: string): string | null {
  const matches = text.match(/https?:\/\/[^\s<>"']+/g) ?? [];
  const cleaned = matches.map((url) => url.replace(/[)\].,;:!?]+$/g, ""));
  if (cleaned.length === 0) return null;
  return cleaned.find((url) => url.includes("#")) ?? cleaned[0];
}

export interface SessionSummaryInput {
  title?: string;
  workspace?: string;
  model?: string;
  sessionId?: string;
  sessionFile?: string;
  messages: UiMessage[];
}

function messageText(message: UiMessage): string {
  return message.content
    .flatMap((block) => (block.type === "text" && typeof block.text === "string" ? [block.text] : []))
    .join("\n")
    .trim();
}

export function buildSessionSummary(input: SessionSummaryInput): string {
  const lastAssistant = [...input.messages].reverse().find((message) => message.role === "assistant" && messageText(message));
  const lastText = lastAssistant ? messageText(lastAssistant) : "";
  const clipped = lastText.length > 600 ? `${lastText.slice(0, 600)}…` : lastText;
  const lines = [
    "PiBuddy 会话摘要",
    `标题：${input.title || "—"}`,
    `工作区：${input.workspace || "—"}`,
    `模型：${input.model || "—"}`,
    `会话 ID：${input.sessionId || "—"}`,
    `会话文件：${input.sessionFile || "—"}`,
    `消息数：${input.messages.length}`,
  ];
  if (clipped) lines.push("最后回复：", clipped);
  return lines.join("\n");
}
