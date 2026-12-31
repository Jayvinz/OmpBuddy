import { useState, type FormEvent } from "react";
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

interface GoalLoopBarProps {
  goal: GoalModeState | null;
  loop: LoopState | null;
  kernelStatus: "idle" | "starting" | "ready" | "error";
  running: boolean;
  planModeEnabled?: boolean;
  onCreateGoal: (objective: string, tokenBudget?: number) => Promise<boolean>;
  onGoalOp: (op: "pause" | "resume" | "drop") => Promise<void>;
  onPauseLoop: () => Promise<void> | void;
  onStopLoop: () => Promise<void> | void;
  onInsertComposer: (text: string) => void;
}

export function GoalLoopBar({
  goal: goalState,
  loop,
  kernelStatus,
  running,
  planModeEnabled = false,
  onCreateGoal,
  onGoalOp,
  onPauseLoop,
  onStopLoop,
  onInsertComposer,
}: GoalLoopBarProps) {
  const [formOpen, setFormOpen] = useState(false);
  const [objective, setObjective] = useState("");
  const [budget, setBudget] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [goalCollapsed, setGoalCollapsed] = useState(false);
  const [busyOp, setBusyOp] = useState<string | null>(null);

  const goal = goalState?.goal ?? null;
  const ready = kernelStatus === "ready";
  const unavailableReason = ready ? "" : "会话就绪后可用";

  const submitGoal = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || !ready || planModeEnabled) return;
    const text = objective.trim();
    if (!text) {
      setFormError("请输入目标描述");
      return;
    }
    let tokenBudget: number | undefined;
    const rawBudget = budget.trim();
    if (rawBudget) {
      const parsed = Number(rawBudget);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        setFormError("Token 预算必须是正整数");
        return;
      }
      tokenBudget = parsed;
    }
    setFormError("");
    setSubmitting(true);
    try {
      const created = await onCreateGoal(text, tokenBudget);
      if (created) {
        setFormOpen(false);
        setObjective("");
        setBudget("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const runGoalOp = async (op: "pause" | "resume" | "drop") => {
    if (busyOp || !ready) return;
    if (op === "drop" && !window.confirm("确定放弃当前目标吗？")) return;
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

  const insertLoop = () => onInsertComposer("/loop ");

  const hasActivity = !!goal || !!loop;
  const percent = goal ? goalBudgetPercent(goal) : null;
  const goalMeta = goal ? goalStatusMeta(goal.status) : null;
  const loopMeta = loop ? loopStateMeta(loop.state) : null;
  const limitText = loop ? loopLimitText(loop.limit) : "";
  const conditionText = loop ? loopConditionText(loop.condition) : "";

  return (
    <div className="goal-loop-bar">
      {!hasActivity && (
        <div className="goal-loop-idle">
          {!formOpen && (
            <button
              type="button"
              className="goal-loop-pill"
              title={planModeEnabled ? "规划模式下无法创建目标" : unavailableReason || "创建一个自动推进的目标"}
              disabled={!ready || planModeEnabled}
              onClick={() => {
                setFormOpen(true);
                setFormError("");
              }}
            >
              <Target size={13} />
              <span>目标</span>
            </button>
          )}
          <button
            type="button"
            className="goal-loop-pill"
            title={unavailableReason || "开启循环任务：输入 /loop <任务> [次数]"}
            disabled={!ready}
            onClick={insertLoop}
          >
            <Repeat size={13} />
            <span>循环</span>
          </button>
          {planModeEnabled && <span className="goal-loop-hint">规划模式下无法创建目标</span>}
        </div>
      )}

      {!hasActivity && formOpen && (
        <form className="goal-form" onSubmit={(e) => void submitGoal(e)}>
          <div className="goal-form-row">
            <input
              className="goal-form-objective"
              aria-label="目标描述"
              placeholder="这个会话要完成什么目标？"
              value={objective}
              autoFocus
              aria-invalid={!!formError}
              disabled={submitting || planModeEnabled}
              onChange={(e) => setObjective(e.target.value)}
            />
            <input
              className="goal-form-budget"
              aria-label="Token 预算"
              type="number"
              min={1}
              step={1}
              placeholder="Token 预算（可选）"
              value={budget}
              aria-invalid={!!formError}
              disabled={submitting || planModeEnabled}
              onChange={(e) => setBudget(e.target.value)}
            />
          </div>
          {planModeEnabled && <div className="goal-form-error">规划模式下无法创建目标，请先退出规划模式。</div>}
          {formError && (
            <div className="goal-form-error" role="alert">
              {formError}
            </div>
          )}
          <div className="goal-form-actions">
            <button
              type="submit"
              className="goal-action-btn is-primary"
              disabled={submitting || !ready || planModeEnabled}
            >
              {submitting ? <Loader2 size={12} className="spin" /> : null}
              创建
            </button>
            <button
              type="button"
              className="goal-action-btn"
              disabled={submitting}
              onClick={() => {
                setFormOpen(false);
                setFormError("");
              }}
            >
              取消
            </button>
          </div>
        </form>
      )}

      {goal && goalMeta && (
        <div className="goal-card">
          <div className="goal-card-head">
            <span className="goal-loop-tag">
              <Target size={13} />
              <span>目标</span>
            </span>
            <span className={`goal-status is-${goalMeta.tone}`}>{goalMeta.label}</span>
            <span className="goal-card-spacer" />
            <button
              type="button"
              className="goal-loop-icon-btn"
              title={goalCollapsed ? "展开目标" : "收起目标"}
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
                <span>用时 {formatGoalDuration(goal.timeUsedSeconds)}</span>
              </div>
              {percent !== null && (
                <div
                  className="goal-progress"
                  role="progressbar"
                  aria-label="目标 Token 预算使用进度"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(percent)}
                >
                  <span style={{ width: `${percent}%` }} />
                </div>
              )}
              {goal.status === "budget-limited" && (
                <div className="goal-hint">
                  预算已用尽，可在输入框用 <code>/goal budget &lt;N|off&gt;</code> 调整预算。
                </div>
              )}
              {loop && goal.status === "active" && (
                <div className="goal-hint">循环开启期间目标续跑会等待；结束循环后可继续目标。</div>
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
                    暂停
                  </button>
                )}
                {goal.status === "paused" && (
                  <button
                    type="button"
                    className="goal-action-btn is-primary"
                    disabled={!ready || busyOp !== null}
                    onClick={() => void runGoalOp("resume")}
                  >
                    <Play size={12} />
                    继续
                  </button>
                )}
                {(goal.status === "active" || goal.status === "paused" || goal.status === "budget-limited") && (
                  <button
                    type="button"
                    className="goal-action-btn is-danger"
                    disabled={!ready || busyOp !== null}
                    onClick={() => void runGoalOp("drop")}
                  >
                    <Trash2 size={12} />
                    放弃
                  </button>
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
              <span>循环</span>
            </span>
            <span className={`goal-status is-${loopMeta.tone}`}>{loopMeta.label}</span>
            {running && <Loader2 size={12} className="spin" />}
          </div>
          {(limitText || conditionText) && (
            <div className="loop-details">
              {limitText && <span>{limitText}</span>}
              {conditionText && <span>条件：{conditionText}</span>}
            </div>
          )}
          <div className="loop-actions">
            {loop.state !== "paused" && (
              <button
                type="button"
                className="goal-action-btn"
                title={goal ? "中止当前轮次（会同时暂停目标），循环进入已暂停状态" : "中止当前轮次，循环进入已暂停状态"}
                disabled={!ready || busyOp !== null}
                onClick={() => void runLoopAction("pause")}
              >
                <Pause size={12} />
                暂停本轮
              </button>
            )}
            {loop.state === "paused" && <span className="goal-hint">发送任意消息可继续循环。</span>}
            <button
              type="button"
              className="goal-action-btn is-danger"
              disabled={!ready || busyOp !== null}
              onClick={() => void runLoopAction("stop")}
            >
              <Square size={11} />
              结束
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
