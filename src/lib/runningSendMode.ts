import { t } from "./i18n";

export type RunningSendMode = "follow_up" | "steer";

/** Normalize persisted/user send mode; unknown values fall back to queueing. */
export function normalizeRunningSendMode(value: unknown): RunningSendMode {
  return value === "steer" ? "steer" : "follow_up";
}

/** Build the omp RPC command for a message sent while the agent is running. */
export function queuedSendCommand(
  mode: RunningSendMode | string | undefined,
  text: string,
): { type: "steer" | "follow_up"; message: string } {
  return { type: normalizeRunningSendMode(mode) === "steer" ? "steer" : "follow_up", message: text };
}

export function queuedSendLabel(mode: RunningSendMode | string | undefined): string {
  return normalizeRunningSendMode(mode) === "steer" ? t("插话") : t("排队");
}

export function queuedSendTitle(mode: RunningSendMode | string | undefined): string {
  return normalizeRunningSendMode(mode) === "steer"
    ? t("插话（立即注入当前任务）")
    : t("排队发送（当前回合结束后发送）");
}
