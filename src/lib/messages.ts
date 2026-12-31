import type {
  ContentBlock,
  ImageBlock,
  RawMessage,
  TextBlock,
  ThinkingBlock,
  ToolCallBlock,
  ToolResultSummary,
  TodoPhase,
  UiMessage,
} from "../types";
import { t } from "./i18n";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asBlock(value: unknown): ContentBlock | null {
  if (!isRecord(value) || typeof value.type !== "string") return null;
  return value as ContentBlock;
}

export function normalizeContent(content: unknown): ContentBlock[] {
  if (typeof content === "string") return content ? [{ type: "text", text: content }] : [];
  if (!Array.isArray(content)) return [];
  const blocks: ContentBlock[] = [];
  for (const item of content) {
    const block = asBlock(item);
    if (block) blocks.push(block);
  }
  return blocks;
}

export function normalizeRawMessage(value: unknown): RawMessage | null {
  if (!isRecord(value) || typeof value.role !== "string") return null;
  const msg: RawMessage = {
    role: value.role,
    content: normalizeContent(value.content),
  };
  if (typeof value.timestamp === "number") msg.timestamp = value.timestamp;
  if (typeof value.provider === "string") msg.provider = value.provider;
  if (typeof value.model === "string") msg.model = value.model;
  if (typeof value.stopReason === "string") msg.stopReason = value.stopReason;
  if (typeof value.errorMessage === "string") msg.errorMessage = value.errorMessage;
  if (typeof value.toolCallId === "string") msg.toolCallId = value.toolCallId;
  if (typeof value.toolName === "string") msg.toolName = value.toolName;
  if (typeof value.isError === "boolean") msg.isError = value.isError;
  if (typeof value.attribution === "string") msg.attribution = value.attribution;
  msg.details = value.details;
  msg.usage = value.usage;
  return msg;
}

export function toUiMessage(raw: RawMessage, key: string, streaming = false): UiMessage {
  return { ...raw, key, streaming };
}

export function textOfBlocks(blocks: ContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === "text" && typeof (block as TextBlock).text === "string") parts.push((block as TextBlock).text);
  }
  return parts.join("");
}

export function thinkingOfBlocks(blocks: ContentBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === "thinking" && typeof (block as ThinkingBlock).thinking === "string") {
      parts.push((block as ThinkingBlock).thinking);
    }
  }
  return parts.join("");
}

export function truncate(text: string, max: number): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max)}…` : single;
}

export function deriveTitle(prompt: string): string {
  const stripped = prompt
    .replace(/^\/[a-zA-Z0-9_-]+\s*/, "")
    .replace(/@\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = stripped || prompt.trim();
  if (!base) return t("新任务");
  return base.length > 24 ? `${base.slice(0, 24)}…` : base;
}

export function formatClock(ms: number, compact = false): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  const gap = compact ? "" : " ";
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h${gap}${m % 60}m`;
  }
  return m > 0 ? `${m}m${gap}${s.toString().padStart(2, "0")}s` : `${s}s`;
}

export function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  const min = Math.floor(diff / 60000);
  if (min < 1) return t("刚刚");
  if (min < 60) return t("{min}分钟前", { min: min });
  const hours = Math.floor(min / 60);
  if (hours < 24) return t("{hours}小时前", { hours: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return t("昨天");
  if (days < 30) return t("{days}天前", { days: days });
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function describeToolCall(name: string, args: unknown): { label: string; detail: string } {
  const a = isRecord(args) ? args : {};
  const path = typeof a.path === "string" ? a.path : typeof a.file_path === "string" ? a.file_path : "";
  const command = typeof a.command === "string" ? a.command : "";
  const pattern = typeof a.pattern === "string" ? a.pattern : typeof a.query === "string" ? a.query : "";
  const url = typeof a.url === "string" ? a.url : "";
  const shortPath = path ? path.replace(/\\/g, "/").split("/").pop() ?? path : "";
  switch (name) {
    case "read":
      return { label: t("读取"), detail: shortPath || path || t("文件") };
    case "write":
      if (path.startsWith("conflict://")) return { label: t("解决冲突"), detail: path };
      return { label: t("写入"), detail: shortPath || path || t("文件") };
    case "edit":
    case "apply_patch":
      return { label: t("编辑"), detail: shortPath || path || t("文件") };
    case "ast_edit":
      return { label: t("AST 改写"), detail: shortPath || path || t("文件") };
    case "resolve":
      return { label: t("接受改动"), detail: truncate(typeof a.reason === "string" ? a.reason : "", 60) };
    case "reject":
      return { label: t("拒绝改动"), detail: truncate(typeof a.reason === "string" ? a.reason : "", 60) };
    case "bash":
      return { label: t("运行"), detail: truncate(command || t("命令"), 60) };
    case "grep":
      return { label: t("搜索"), detail: [pattern, shortPath].filter(Boolean).join(" · ") || t("内容") };
    case "glob":
    case "find":
      return { label: t("查找文件"), detail: pattern || t("文件") };
    case "ls":
      return { label: t("查看目录"), detail: shortPath || path || "." };
    case "todo":
      return { label: t("更新任务清单"), detail: "" };
    case "web_search":
      return { label: t("联网搜索"), detail: truncate(pattern, 50) };
    case "web_fetch":
      return { label: t("抓取网页"), detail: truncate(url, 50) };
    case "task":
      return { label: t("子任务"), detail: truncate(typeof a.description === "string" ? a.description : typeof a.prompt === "string" ? a.prompt : "", 50) };
    case "yield":
      return { label: t("提交结果"), detail: "" };
    case "ask":
      return { label: t("询问用户"), detail: "" };
    case "lsp":
      return { label: t("代码分析"), detail: typeof a.action === "string" ? a.action : "" };
    case "debug":
      return { label: t("调试"), detail: "" };
    default:
      return { label: name, detail: "" };
  }
}

export function parseTodoPhases(value: unknown): TodoPhase[] | null {
  if (!Array.isArray(value)) return null;
  const phases: TodoPhase[] = [];
  for (const phase of value) {
    if (!isRecord(phase) || typeof phase.name !== "string" || !Array.isArray(phase.tasks)) continue;
    phases.push({ name: phase.name, tasks: phase.tasks.filter(isRecord) as TodoPhase["tasks"] });
  }
  return phases;
}

/** Reads todo phases from a kernel frame: a `todo` tool result or a `todo_updated` event. */
export function todoPhasesFromFrame(frame: unknown): TodoPhase[] | null {
  if (!isRecord(frame)) return null;
  if (frame.type === "todo_updated") return parseTodoPhases(frame.phases);
  if (frame.type !== "message_end") return null;
  const message = isRecord(frame.message) ? frame.message : null;
  if (message?.role !== "toolResult" || (message.toolName !== "todo" && message.toolName !== "todo_write")) return null;
  const details = isRecord(message.details) ? message.details : undefined;
  return parseTodoPhases(details?.phases);
}

export type ChatRenderItem =
  | { kind: "user"; msg: UiMessage }
  | { kind: "assistant"; msgs: UiMessage[]; containsLast: boolean };

export function groupChatMessages(messages: UiMessage[], lastAssistantIndex: number): ChatRenderItem[] {
  const items: ChatRenderItem[] = [];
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
}

const imageDataUrlCache = new WeakMap<ImageBlock, string | null>();

export function imageDataUrl(block: ImageBlock): string | null {
  const cached = imageDataUrlCache.get(block);
  if (cached !== undefined) return cached;
  const data = block.data;
  let result: string | null = null;
  if (typeof data === "string" && data && !data.startsWith("blob:sha256:")) {
    if (data.startsWith("data:")) {
      result = data;
    } else {
      const mime =
        typeof block.mimeType === "string" && /^image\/[a-z0-9.+-]+$/i.test(block.mimeType)
          ? block.mimeType
          : "image/png";
      result = `data:${mime};base64,${data}`;
    }
  }
  imageDataUrlCache.set(block, result);
  return result;
}

export function resultImages(result: unknown): ImageBlock[] {
  const blocks = Array.isArray(result)
    ? normalizeContent(result)
    : isRecord(result) && Array.isArray(result.content)
      ? normalizeContent(result.content)
      : [];
  return blocks.filter((block): block is ImageBlock => {
    if (block.type !== "image") return false;
    const data = (block as ImageBlock).data;
    return typeof data === "string" && data.length > 0 && !data.startsWith("blob:sha256:");
  });
}

export function collectToolResults(messages: UiMessage[]): Map<string, ToolResultSummary> {
  const map = new Map<string, ToolResultSummary>();
  for (const msg of messages) {
    if (msg.role !== "toolResult" || !msg.toolCallId) continue;
    map.set(msg.toolCallId, {
      text: resultText(msg.content),
      isError: !!msg.isError,
      images: resultImages(msg.content),
      details: msg.details,
    });
  }
  return map;
}

export function resultText(result: unknown): string {
  if (result === null || result === undefined) return "";
  if (typeof result === "string") return result;
  if (Array.isArray(result)) {
    const text = normalizeContent(result)
      .map((b) => (b.type === "text" ? (b as TextBlock).text : ""))
      .filter(Boolean)
      .join("\n");
    if (text) return text;
  }
  if (isRecord(result)) {
    if (Array.isArray(result.content)) {
      const text = normalizeContent(result.content)
        .map((b) => (b.type === "text" ? (b as TextBlock).text : ""))
        .filter(Boolean)
        .join("\n");
      if (text) return text;
    }
    if (typeof result.output === "string") return result.output;
    if (typeof result.text === "string") return result.text;
  }
  try {
    return JSON.stringify(result, null, 2);
  } catch {
    return String(result);
  }
}
