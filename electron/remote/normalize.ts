import { isRecord } from "./protocol";
import type { ParsedHtmlForm } from "./html-form";

export const MAX_TEXT_CHARS = 16000;
export const MAX_UNKNOWN_FIELD_CHARS = 4000;
export const MAX_UI_HTML_CHARS = 8192;
export const MAX_UI_QUESTIONS = 10;
export const MAX_TOOL_PAYLOAD_CHARS = 32 * 1024;
const MAX_ARRAY_ITEMS = 100;

export interface RemoteUiMessage {
  key: string;
  role: string;
  content: Array<Record<string, unknown>>;
  timestamp?: number;
  provider?: string;
  model?: string;
  stopReason?: string;
  errorMessage?: string;
  toolCallId?: string;
  toolName?: string;
  isError?: boolean;
  streaming?: boolean;
}

export interface RemoteUiRequest {
  id: string;
  method: string;
  title?: string;
  message?: string;
  options?: string[];
  optionDetails?: Array<{ description?: string; label?: string }>;
  initialIndex?: number;
  selectionMarker?: string;
  checkedIndices?: number[];
  markableCount?: number;
  approval?: boolean;
  toolCallId?: string;
  parentToolCallId?: string;
  planFilePath?: string;
  timeout?: number;
  placeholder?: string;
  secret?: boolean;
  prefill?: string;
  notifyType?: string;
  questions?: unknown[];
  html?: string;
  form?: ParsedHtmlForm;
  planContent?: string;
}

export function truncateWithEllipsis(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function truncateStrings(value: unknown, max: number, depth = 0): unknown {
  if (typeof value === "string") return truncateWithEllipsis(value, max);
  if (depth > 8) return undefined;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => truncateStrings(item, max, depth + 1));
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const truncated = truncateStrings(item, max, depth + 1);
      if (truncated !== undefined) out[key] = truncated;
    }
    return out;
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  return undefined;
}

export function truncateToolPayload(value: unknown): unknown {
  const truncated = truncateStrings(value, MAX_UNKNOWN_FIELD_CHARS);
  const json = JSON.stringify(truncated) ?? "";
  if (json.length <= MAX_TOOL_PAYLOAD_CHARS) return truncated;
  return { truncated: true, preview: truncateWithEllipsis(json, MAX_TOOL_PAYLOAD_CHARS) };
}

function normalizeBlock(
  block: unknown,
  raw: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!isRecord(block) || typeof block.type !== "string") return null;
  const type = block.type;
  if (type === "text") {
    const text = typeof block.text === "string" ? block.text : "";
    if (raw.role === "toolResult") {
      return {
        type: "toolResult",
        toolCallId: typeof raw.toolCallId === "string" ? raw.toolCallId : "",
        toolName: typeof raw.toolName === "string" ? raw.toolName : "",
        text: truncateWithEllipsis(text, MAX_TEXT_CHARS),
        isError: raw.isError === true,
      };
    }
    return { type: "text", text: truncateWithEllipsis(text, MAX_TEXT_CHARS) };
  }
  if (type === "thinking") {
    const thinking = typeof block.thinking === "string" ? block.thinking : "";
    return { type: "thinking", thinking: truncateWithEllipsis(thinking, MAX_TEXT_CHARS) };
  }
  if (type === "image") return { type: "image", omitted: true };
  if (type === "toolCall") {
    const out: Record<string, unknown> = {
      type: "toolCall",
      id: typeof block.id === "string" ? block.id : "",
      name: typeof block.name === "string" ? block.name : "",
    };
    if (block.arguments !== undefined) out.arguments = truncateStrings(block.arguments, MAX_UNKNOWN_FIELD_CHARS);
    return out;
  }
  if (type === "toolResult") {
    const out: Record<string, unknown> = {
      type: "toolResult",
      toolCallId: typeof block.toolCallId === "string" ? block.toolCallId : "",
      toolName: typeof block.toolName === "string" ? block.toolName : "",
      text: truncateWithEllipsis(typeof block.text === "string" ? block.text : "", MAX_TEXT_CHARS),
      isError: block.isError === true,
    };
    return out;
  }
  const cloned = truncateStrings(block, MAX_UNKNOWN_FIELD_CHARS);
  return isRecord(cloned) ? cloned : null;
}

export function normalizeForRemote(raw: unknown, key: string, streaming = false): RemoteUiMessage | null {
  if (!isRecord(raw) || typeof raw.role !== "string") return null;
  let source: unknown[] = [];
  if (typeof raw.content === "string") source = [{ type: "text", text: raw.content }];
  else if (Array.isArray(raw.content)) source = raw.content;
  const content: Array<Record<string, unknown>> = [];
  for (const item of source) {
    const block = normalizeBlock(item, raw);
    if (block) content.push(block);
  }
  const out: RemoteUiMessage = { key, role: raw.role, content };
  if (typeof raw.timestamp === "number") out.timestamp = raw.timestamp;
  if (typeof raw.provider === "string") out.provider = raw.provider;
  if (typeof raw.model === "string") out.model = raw.model;
  if (typeof raw.stopReason === "string") out.stopReason = raw.stopReason;
  if (typeof raw.errorMessage === "string") out.errorMessage = truncateWithEllipsis(raw.errorMessage, MAX_UNKNOWN_FIELD_CHARS);
  if (typeof raw.toolCallId === "string") out.toolCallId = raw.toolCallId;
  if (typeof raw.toolName === "string") out.toolName = raw.toolName;
  if (typeof raw.isError === "boolean") out.isError = raw.isError;
  out.streaming = streaming;
  return out;
}

const UI_REQUEST_METHODS = ["select", "confirm", "input", "editor", "ask", "form"];

export function parseUiRequestForRemote(frame: unknown): RemoteUiRequest | null {
  if (!isRecord(frame) || typeof frame.id !== "string" || typeof frame.method !== "string") return null;
  if (!UI_REQUEST_METHODS.includes(frame.method)) return null;
  const req: RemoteUiRequest = { id: frame.id, method: frame.method };
  if (typeof frame.title === "string") req.title = frame.title;
  if (typeof frame.message === "string") req.message = frame.message;
  if (Array.isArray(frame.options)) req.options = frame.options.filter((x): x is string => typeof x === "string");
  if (typeof frame.initialIndex === "number") req.initialIndex = frame.initialIndex;
  if (typeof frame.selectionMarker === "string") req.selectionMarker = frame.selectionMarker;
  if (Array.isArray(frame.checkedIndices)) {
    req.checkedIndices = frame.checkedIndices.filter((x): x is number => typeof x === "number");
  }
  if (typeof frame.markableCount === "number") req.markableCount = frame.markableCount;
  if (typeof frame.approval === "boolean") req.approval = frame.approval;
  if (typeof frame.toolCallId === "string") req.toolCallId = frame.toolCallId;
  if (typeof frame.parentToolCallId === "string") req.parentToolCallId = frame.parentToolCallId;
  if (typeof frame.planFilePath === "string") req.planFilePath = frame.planFilePath;
  if (typeof frame.timeout === "number" && Number.isFinite(frame.timeout)) req.timeout = frame.timeout;
  if (typeof frame.placeholder === "string") req.placeholder = frame.placeholder;
  if (typeof frame.secret === "boolean") req.secret = frame.secret;
  if (typeof frame.prefill === "string") req.prefill = frame.prefill;
  if (typeof frame.notifyType === "string") req.notifyType = frame.notifyType;
  if (typeof frame.html === "string") req.html = truncateWithEllipsis(frame.html, MAX_UI_HTML_CHARS);
  if (Array.isArray(frame.optionDetails)) {
    req.optionDetails = frame.optionDetails.map((d) => {
      if (!isRecord(d)) return {};
      return {
        description: typeof d.description === "string" ? d.description : undefined,
        label: typeof d.label === "string" ? d.label : undefined,
      };
    });
  }
  if (Array.isArray(frame.questions)) {
    const questions = frame.questions.slice(0, MAX_UI_QUESTIONS);
    req.questions = questions.map((q) => truncateStrings(q, MAX_UNKNOWN_FIELD_CHARS));
  }
  return req;
}

export function deriveTitle(prompt: string): string {
  const stripped = prompt
    .replace(/^\/[a-zA-Z0-9_-]+\s*/, "")
    .replace(/@\S+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const base = stripped || prompt.trim();
  if (!base) return "新任务";
  return base.length > 24 ? `${base.slice(0, 24)}…` : base;
}
