import { useState } from "react";
import { ChevronDown, ChevronUp, Loader2, Pause, Play, Repeat, Square, Target, Trash2 } from "lucide-react";
import type { GoalModeState, LoopState } from "../types";
import {
  formatGoalDuration,
  formatGoalTokens,
  goalBudgetPercent,
  goalStatusMeta,
  loopConditionText,
  loopLimitText,
  loopStateMeta,
} from "../lib/goalLoop";
import { t } from "../lib/i18n";
import { confirmDialog } from "../lib/confirm";

interface GoalLoopBarProps {
  goal: GoalModeState | null;
  loop: LoopState | null;
  kernelStatus: "idle" | "starting" | "ready" | "error";
  running: boolean;
  onGoalOp: (op: "pause" | "resume" | "drop") => Promise<void>;
  onPauseLoop: () => Promise<void> | void;
  onStopLoop: () => Promise<void> | void;
}

export function GoalLoopBar({
  goal: goalState,
  loop,
  kernelStatus,
  running,
  onGoalOp,
  onPauseLoop,
  onStopLoop,
}: GoalLoopBarProps) {
  const [goalCollapsed, setGoalCollapsed] = useState(false);
  const [busyOp, setBusyOp] = useState<string | null>(null);

  const goal = goalState?.goal ?? null;
  const ready = kernelStatus === "ready";

  const runGoalOp = async (op: "pause" | "resume" | "drop") => {
    if (busyOp || !ready) return;
    if (op === "drop") {
      const ok = await confirmDialog({
        title: t("放弃目标"),
        message: t("确定放弃当前目标吗？"),
        confirmLabel: t("放弃"),
        danger: true,
      });
      if (!ok) return;
    }
    setBusyOp(op);
    try {
      await onGoalOp(op);
    } finally {
      setBusyOp(null);
    }
  };

  const runLoopAction = async (action: "pause" | "stop") => {
    if (busyOp || !ready) return;
    setBusyOp(action);
    try {
      if (action === "pause") await onPauseLoop();
      else await onStopLoop();
    } finally {
      setBusyOp(null);
    }
  };

  if (!goal && !loop) return null;

  const percent = goal ? goalBudgetPercent(goal) : null;
  const goalMeta = goal ? goalStatusMeta(goal.status) : null;
  const loopMeta = loop ? loopStateMeta(loop.state) : null;
  const limitText = loop ? loopLimitText(loop.limit) : "";
  const conditionText = loop ? loopConditionText(loop.condition) : "";

  return (
    <div className="goal-loop-bar">
      {goal && goalMeta && (
        <div className="goal-card">
          <div className="goal-card-head">
            <span className="goal-loop-tag">
              <Target size={13} />
              <span>{t("目标")}</span>
            </span>
            <span className={`goal-status is-${goalMeta.tone}`}>{goalMeta.label}</span>
            <span className="goal-card-spacer" />
            <button
              type="button"
              className="goal-loop-icon-btn"
              title={goalCollapsed ? t("展开目标") : t("收起目标")}
              aria-expanded={!goalCollapsed}
              onClick={() => setGoalCollapsed((value) => !value)}
            >
              {goalCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
            </button>
          </div>
          {!goalCollapsed && (
            <>
              <div className="goal-objective" title={goal.objective}>
                {goal.objective}
              </div>
              <div className="goal-meta">
                <span>tokens {formatGoalTokens(goal)}</span>
                <span>{t("用时")}{" "}{formatGoalDuration(goal.timeUsedSeconds)}</span>
              </div>
              {percent !== null && (
                <div
                  className="goal-progress"
                  role="progressbar"
                  aria-label={t("目标 Token 预算使用进度")}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(percent)}
                >
                  <span style={{ width: `${percent}%` }} />
                </div>
              )}
              {goal.status === "budget-limited" && (
                <div className="goal-hint">
                  {t("预算已用尽，可在输入框用")}<code>/goal budget &lt;N|off&gt;</code> {t("调整预算。")}</div>
              )}
              {loop && goal.status === "active" && (
                <div className="goal-hint">{t("循环开启期间目标续跑会等待；结束循环后可继续目标。")}</div>
              )}
              <div className="goal-actions">
                {goal.status === "active" && (
                  <button
                    type="button"
                    className="goal-action-btn"
                    disabled={!ready || busyOp !== null}
                    onClick={() => void runGoalOp("pause")}
                  >
                    <Pause size={12} />
                    {t("暂停")}</button>
                )}
                {goal.status === "paused" && (
                  <button
                    type="button"
                    className="goal-action-btn is-primary"
                    disabled={!ready || busyOp !== null}
                    onClick={() => void runGoalOp("resume")}
                  >
                    <Play size={12} />
                    {t("继续")}</button>
                )}
                {(goal.status === "active" || goal.status === "paused" || goal.status === "budget-limited") && (
                  <button
                    type="button"
                    className="goal-action-btn is-danger"
                    disabled={!ready || busyOp !== null}
                    onClick={() => void runGoalOp("drop")}
                  >
                    <Trash2 size={12} />
                    {t("放弃")}</button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {loop && loopMeta && (
        <div className="loop-card">
          <div className="loop-card-head">
            <span className="goal-loop-tag">
              <Repeat size={13} />
              <span>{t("循环")}</span>
            </span>
            <span className={`goal-status is-${loopMeta.tone}`}>{loopMeta.label}</span>
            {running && <Loader2 size={12} className="spin" />}
          </div>
          {(limitText || conditionText) && (
            <div className="loop-details">
              {limitText && <span>{limitText}</span>}
              {conditionText && <span>{t("条件：")}{conditionText}</span>}
            </div>
          )}
          <div className="loop-actions">
            {loop.state !== "paused" && (
              <button
                type="button"
                className="goal-action-btn"
                title={goal ? t("中止当前轮次（会同时暂停目标），循环进入已暂停状态") : t("中止当前轮次，循环进入已暂停状态")}
                disabled={!ready || busyOp !== null}
                onClick={() => void runLoopAction("pause")}
              >
                <Pause size={12} />
                {t("暂停本轮")}</button>
            )}
            {loop.state === "paused" && <span className="goal-hint">{t("发送任意消息可继续循环。")}</span>}
            <button
              type="button"
              className="goal-action-btn is-danger"
              disabled={!ready || busyOp !== null}
              onClick={() => void runLoopAction("stop")}
            >
              <Square size={11} />
              {t("结束")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
