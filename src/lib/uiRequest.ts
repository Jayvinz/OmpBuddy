import type { ExtensionUiRequest } from "../types";
import { isRecord } from "./messages";

export function parseUiRequest(frame: Record<string, unknown>): ExtensionUiRequest | null {
  if (typeof frame.id !== "string" || typeof frame.method !== "string") return null;
  const req: ExtensionUiRequest = { id: frame.id, method: frame.method, raw: frame };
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
  if (typeof frame.html === "string") req.html = frame.html;
  if (Array.isArray(frame.optionDetails)) {
    req.optionDetails = frame.optionDetails.map((d) => {
      if (!isRecord(d)) return {};
      return {
        description: typeof d.description === "string" ? d.description : undefined,
        label: typeof d.label === "string" ? d.label : undefined,
      };
    });
  }
  return req;
}
