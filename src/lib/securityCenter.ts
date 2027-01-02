import type { ApprovalGrant, ToolApprovalRecord, ToolPolicyChoice } from "../types";

export const COMMON_APPROVAL_TOOLS = [
  "read",
  "write",
  "edit",
  "ast_edit",
  "bash",
  "web_search",
  "task",
  "browser",
  "fetch",
  "todo",
] as const;

export const TOOL_POLICY_OPTIONS = [
  { value: "default", label: "默认" },
  { value: "allow", label: "允许 allow" },
  { value: "prompt", label: "询问 prompt" },
  { value: "deny", label: "禁止 deny" },
] as const satisfies ReadonlyArray<{ value: ToolPolicyChoice; label: string }>;

export function policyLabel(policy: string | null | undefined): string {
  return TOOL_POLICY_OPTIONS.find((option) => option.value === policy)?.label ?? "默认";
}

/** Set or clear one tool override; "default" removes the key and all other keys are preserved. */
export function mergeToolApproval(
  record: ToolApprovalRecord | null | undefined,
  tool: string,
  policy: ToolPolicyChoice,
): ToolApprovalRecord {
  if (typeof tool !== "string" || !tool.trim()) throw new Error("工具名不能为空");
  if (!TOOL_POLICY_OPTIONS.some((option) => option.value === policy)) throw new Error("无效的审批策略");
  const next: ToolApprovalRecord = { ...(record ?? {}) };
  if (policy === "default") delete next[tool];
  else next[tool] = policy;
  return next;
}

function folderDedupeKey(folder: string): string {
  const slashed = folder.replace(/\\/g, "/").replace(/\/+$/, "");
  const normalized = slashed || "/";
  return typeof process !== "undefined" && process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

/** Trim, drop empties/non-strings and dedupe (Windows case/slash-insensitive), preserving first occurrence order. */
export function normalizeRestrictedFolders(paths: readonly unknown[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of paths ?? []) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = folderDedupeKey(trimmed);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

export function isAbsoluteRestrictedPath(folder: string): boolean {
  return /^(?:[A-Za-z]:[\\/]|\\\\|\/)/.test(folder.trim());
}

export type RestrictedFolderValidationError = "受限文件夹必须是绝对路径";

/** Returns a validation error for any non-absolute restricted folder; an empty list is valid (reset). */
export function validateRestrictedFolders(paths: readonly unknown[]): RestrictedFolderValidationError | null {
  for (const folder of normalizeRestrictedFolders(paths)) {
    if (!isAbsoluteRestrictedPath(folder)) return "受限文件夹必须是绝对路径";
  }
  return null;
}

/** Map raw approval-cache.db grant rows to display records; capability prefixes stay in `key`. */
export function parseGrantRows(rows: unknown): ApprovalGrant[] {
  if (!Array.isArray(rows)) return [];
  const result: ApprovalGrant[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) continue;
    const record = row as Record<string, unknown>;
    const key = typeof record.key === "string" ? record.key : "";
    if (!key) continue;
    const parts = key.split("\0");
    const subject = parts.length > 1 ? parts.slice(1).join(" · ") : key;
    const tool = typeof record.tool === "string" ? record.tool : "";
    const approvedAt =
      typeof record.approvedAt === "string"
        ? record.approvedAt
        : typeof record.approved_at === "string"
          ? record.approved_at
          : "";
    result.push({ key, tool, subject, approvedAt });
  }
  return result;
}
