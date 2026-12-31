import type { Goal, GoalModeState, GoalStatus, LoopCondition, LoopLimit, LoopState } from "../types";
import { formatTokenCount } from "./contextUsage";
import { getLanguage, t } from "./i18n";
import { formatDateTime } from "./locale";

export interface GoalStatusMeta {
  label: string;
  tone: "ok" | "muted" | "warn";
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function goalStatusMeta(status: GoalStatus): GoalStatusMeta {
  switch (status) {
    case "active":
      return { label: t("进行中"), tone: "ok" };
    case "paused":
      return { label: t("已暂停"), tone: "muted" };
    case "budget-limited":
      return { label: t("预算用尽"), tone: "warn" };
    case "complete":
      return { label: t("已完成"), tone: "ok" };
    case "dropped":
      return { label: t("已放弃"), tone: "muted" };
    default:
      return { label: String(status), tone: "muted" };
  }
}

export function formatGoalTokens(goal: Goal): string {
  const used = formatTokenCount(goal.tokensUsed);
  return goal.tokenBudget && goal.tokenBudget > 0 ? `${used} / ${formatTokenCount(goal.tokenBudget)}` : used;
}

export function formatGoalDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return t("0 秒");
  const total = Math.floor(seconds);
  if (total < 60) return t("{total} 秒", { total: total });
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return t("{minutes} 分 {value} 秒", { minutes: minutes, value: total % 60 });
  return t("{value} 小时 {value2} 分", { value: Math.floor(minutes / 60), value2: minutes % 60 });
}

export function goalBudgetPercent(goal: Goal): number | null {
  if (!goal.tokenBudget || goal.tokenBudget <= 0) return null;
  return Math.max(0, Math.min(100, (goal.tokensUsed / goal.tokenBudget) * 100));
}

export function loopStateMeta(state: LoopState["state"]): GoalStatusMeta {
  switch (state) {
    case "waiting":
      return { label: t("等待首轮"), tone: "muted" };
    case "running":
      return { label: t("循环运行中"), tone: "ok" };
    case "paused":
      return { label: t("循环已暂停"), tone: "warn" };
    default:
      return { label: String(state), tone: "muted" };
  }
}

export function loopLimitText(limit: LoopLimit | undefined, now = Date.now()): string {
  if (!limit) return "";
  if (limit.kind === "iterations") {
    return t("剩余 {remaining} / {initial} 次", { remaining: limit.remaining, initial: limit.initial });
  }
  if (limit.deadlineMs <= now) return t("已到期");
  const time = formatDateTime(limit.deadlineMs, getLanguage(), { hour: "2-digit", minute: "2-digit" });
  return t("截止 {time}", { time: time });
}

export function loopConditionText(condition: LoopCondition | undefined): string {
  if (!condition?.command) return "";
  return `${condition.until ? t("直到成功") : t("直到失败")} · ${condition.command}`;
}

/** Read the `state`/`goal` pair from a `goal_updated` frame. `undefined` means malformed. */
export function parseGoalUpdatedFrame(frame: unknown): GoalModeState | null | undefined {
  if (!isObject(frame)) return undefined;
  const state = frame.state;
  if (state === null) return null;
  if (isObject(state) && isObject(state.goal)) return state as unknown as GoalModeState;
  if (frame.goal === null) return null;
  if (isObject(frame.goal)) {
    return { enabled: true, mode: "active", goal: frame.goal as unknown as Goal };
  }
  return undefined;
}

/** Read the `loop` field from a `loop_updated` frame. `undefined` means malformed. */
export function parseLoopUpdatedFrame(frame: unknown): LoopState | null | undefined {
  if (!isObject(frame)) return undefined;
  if (frame.loop === null) return null;
  if (isObject(frame.loop)) return frame.loop as unknown as LoopState;
  return undefined;
}

/**
 * Return the continuation-mode list to write when RPC auto-continuation is missing,
 * or `null` when the effective value already includes `"rpc"`.
 */
export function continuationModesWithRpc(effective: unknown, global: unknown): string[] | null {
  const effectiveList = Array.isArray(effective)
    ? effective.filter((value): value is string => typeof value === "string")
    : null;
  const globalList = Array.isArray(global)
    ? global.filter((value): value is string => typeof value === "string")
    : null;
  if (effectiveList?.includes("rpc") || globalList?.includes("rpc")) return null;
  const base = globalList ?? effectiveList ?? ["interactive"];
  const merged = [...base];
  if (!merged.includes("rpc")) merged.push("rpc");
  return merged;
}

/**
 * Whether a prompt is a `/goal` command that creates or replaces the goal.
 * Mirrors omp's slash parsing: `/goal` must start the text, the first arg token
 * is matched case-insensitively against the goal subcommands, and `set` still
 * needs an objective after it.
 */
export function isGoalCreateCommand(text: string): boolean {
  if (!text.startsWith("/goal")) return false;
  const sep = text.charAt(5);
  if (sep !== "" && sep !== ":" && !/\s/.test(sep)) return false;
  const args = text.slice(6).trim();
  if (!args) return false;
  const first = args.split(/\s+/, 1)[0]!.toLowerCase();
  if (first === "set") return args.length > first.length;
  return !["show", "pause", "resume", "drop", "budget"].includes(first);
}
