import type { UiMessage } from "../types";
import { t } from "./i18n";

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
    t("OmpBuddy 会话摘要"),
    t("标题：{value}", { value: input.title || "—" }),
    t("工作区：{value}", { value: input.workspace || "—" }),
    t("模型：{value}", { value: input.model || "—" }),
    t("会话 ID：{value}", { value: input.sessionId || "—" }),
    t("会话文件：{value}", { value: input.sessionFile || "—" }),
    t("消息数：{length}", { length: input.messages.length }),
  ];
  if (clipped) lines.push(t("最后回复："), clipped);
  return lines.join("\n");
}
