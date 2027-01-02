import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, FlaskConical, Play, RefreshCw, Square, Trash2 } from "lucide-react";
import type { AutoresearchRun, AutoresearchSnapshot, Toast } from "../types";
import {
  autoresearchBaseline,
  autoresearchBest,
  autoresearchChart,
  formatAutoresearchMetric,
  loggedAutoresearchRuns,
} from "../lib/autoresearch";
import { t } from "../lib/i18n";
import { confirmDialog } from "../lib/confirm";

interface AutoresearchPanelProps {
  snapshot: AutoresearchSnapshot | null;
  loading: boolean;
  error: string;
  kernelReady: boolean;
  onRefresh: () => void;
  onCommand: (command: string) => Promise<string>;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

const STATUS_LABELS: Record<string, string> = {
  keep: t("保留"),
  discard: t("丢弃"),
  crash: t("崩溃"),
  checks_failed: t("检查失败"),
};

function runStatusLabel(run: AutoresearchRun): string {
  if (run.flagged) return t("已标记");
  if (run.status) return STATUS_LABELS[run.status] ?? run.status;
  if (run.abandonedAt) return t("已放弃");
  return t("待记录");
}

function formatDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export function AutoresearchPanel({
  snapshot,
  loading,
  error,
  kernelReady,
  onRefresh,
  onCommand,
  onToast,
}: AutoresearchPanelProps) {
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const session = snapshot?.session ?? null;
  const runs = snapshot?.runs ?? [];
  const controlMode = snapshot?.controlMode ?? null;
  const closed = session?.closedAt !== null && session?.closedAt !== undefined;
  // Only show the panel while an experiment is active (or armed and waiting for init_experiment),
  // or when a read failed so the error and retry stay visible.
  if (!(session !== null && !closed) && controlMode !== "on" && !error) return null;
  const modeOn = !closed && (controlMode === "on" || (controlMode === null && !!session));
  const statusText = !session
    ? controlMode === "on"
      ? t("等待实验")
      : t("无实验")
    : closed || controlMode === "clear"
      ? t("已关闭")
      : modeOn
        ? t("运行中")
        : t("已停止");
  const statusTone = !session
    ? controlMode === "on"
      ? "is-running"
      : "is-idle"
    : closed || controlMode === "clear"
      ? "is-closed"
      : modeOn
        ? "is-running"
        : "is-idle";

  const logged = loggedAutoresearchRuns(runs);
  const baseline = autoresearchBaseline(runs);
  const best = session ? autoresearchBest(runs, session.direction) : null;
  const latest = logged.length > 0 ? (logged[logged.length - 1]!.metric as number) : null;
  const chart = autoresearchChart(runs);
  const recentRuns = [...runs].sort((a, b) => b.id - a.id).slice(0, 5);

  const runAction = async (key: string, command: string, title: string, confirmText?: string) => {
    if (!kernelReady) {
      onToast("warning", t("请先打开一个会话后再操作 Autoresearch"), title);
      return;
    }
    if (busy) return;
    if (confirmText) {
      const ok = await confirmDialog({ title, message: confirmText, confirmLabel: t("清空"), danger: true });
      if (!ok) return;
    }
    setBusy(key);
    try {
      const output = await onCommand(command);
      onToast("success", output || t("已执行 {command}", { command: command }), title);
      await new Promise((resolve) => window.setTimeout(resolve, 150));
      onRefresh();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), title);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="autoresearch-panel" aria-label={t("Autoresearch 实验")}>
      <div className="ar-head">
        <div className="ar-head-main">
          <FlaskConical size={14} />
          <span className="ar-title">Autoresearch</span>
          <span className={`ar-status ${statusTone}`}>{statusText}</span>
          {session && <span className="ar-goal-inline">{session.goal || session.name || t("未设置目标")}</span>}
        </div>
        <div className="ar-head-actions">
          {loading && <span className="ar-loading">{t("读取中…")}</span>}
          <button type="button" className="icon-plain" title={t("刷新实验数据")} onClick={onRefresh} disabled={loading}>
            <RefreshCw size={13} />
          </button>
          <button type="button" className="icon-plain" title={open ? t("收起") : t("展开")} onClick={() => setOpen((v) => !v)}>
            {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
        </div>
      </div>
      {open && (error || session) && (
        <div className="ar-body">
          {error && (
            <div className="ar-error">
              <AlertTriangle size={13} /> {error}
              <button type="button" className="ar-link-btn" onClick={onRefresh}>
                {t("重试")}</button>
            </div>
          )}
          {session && (
            <>
              <div className="ar-summary">
                <div className="ar-goal">
                  <span>{t("目标")}</span>
                  <strong>{session.goal || session.name || t("（未设置目标）")}</strong>
                </div>
                <div className="ar-meta">
                  {t("指标")}<code>{session.primaryMetric}</code>
                  {session.metricUnit && <span>{t("（")}{session.metricUnit}{t("）")}</span>} ·{" "}
                  {session.direction === "higher" ? t("越高越好") : t("越低越好")} {" "}{t("· 分支")}{" "}
                  <code>{session.branch ?? t("无")}</code> · baseline{" "}
                  <code>{session.baselineCommit ? session.baselineCommit.slice(0, 8) : "—"}</code> {" "}{t("· 段")}{" "}
                  {session.currentSegment}
                  {session.maxIterations !== null && <> {" "}{t("· 上限")}{" "}{session.maxIterations}</>}
                </div>
              </div>
              <div className="ar-stats">
                <div>
                  <span>Baseline</span>
                  <strong>{formatAutoresearchMetric(baseline, session.metricUnit)}</strong>
                </div>
                <div>
                  <span>Best</span>
                  <strong>{formatAutoresearchMetric(best, session.metricUnit)}</strong>
                </div>
                <div>
                  <span>{t("最新")}</span>
                  <strong>{formatAutoresearchMetric(latest, session.metricUnit)}</strong>
                </div>
                <div>
                  <span>{t("已记录")}</span>
                  <strong>{logged.length}</strong>
                </div>
              </div>
              <div className="ar-chart">
                {chart.points.length === 0 ? (
                  <div className="ar-chart-empty">{t("暂无已记录运行")}</div>
                ) : (
                  <>
                    <svg
                      className="ar-chart-svg"
                      viewBox="0 0 260 64"
                      preserveAspectRatio="none"
                      role="img"
                      aria-label={t("最近运行指标折线")}
                    >
                      {chart.baselineY !== null && (
                        <line className="ar-chart-base" x1="6" x2="254" y1={chart.baselineY} y2={chart.baselineY} />
                      )}
                      {chart.points.length > 1 && (
                        <polyline
                          className="ar-chart-line"
                          points={chart.points.map((point) => `${point.x},${point.y}`).join(" ")}
                        />
                      )}
                      {chart.points.map((point) => (
                        <g key={point.id}>
                          <line
                            className="ar-chart-dot"
                            x1={point.x}
                            x2={point.x}
                            y1={point.y - 2.5}
                            y2={point.y + 2.5}
                          />
                          <title>
                            #{point.id}: {formatAutoresearchMetric(point.metric, session.metricUnit)}
                          </title>
                        </g>
                      ))}
                    </svg>
                    <div className="ar-chart-range">
                      <span>{t("最低")}{" "}{formatAutoresearchMetric(chart.min, session.metricUnit)}</span>
                      <span>{t("最高")}{" "}{formatAutoresearchMetric(chart.max, session.metricUnit)}</span>
                    </div>
                  </>
                )}
              </div>
              {recentRuns.length > 0 && (
                <div className="ar-runs">
                  <div className="ar-runs-title">{t("最近运行")}</div>
                  <div className="ar-run-list">
                    {recentRuns.map((run) => (
                      <div className="ar-run-row" key={run.id}>
                        <span className="ar-run-id">#{run.id}</span>
                        <span className={`ar-run-status is-${run.flagged ? "flagged" : (run.status ?? "pending")}`}>
                          {runStatusLabel(run)}
                        </span>
                        <span className="ar-run-metric">
                          {formatAutoresearchMetric(run.metric ?? run.parsedPrimary, session.metricUnit)}
                        </span>
                        <span className="ar-run-desc" title={run.description ?? run.command}>
                          {run.description || run.command}
                        </span>
                        <span className="ar-run-time">{formatDuration(run.durationMs)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="ar-actions">
                <button
                  type="button"
                  className="ghost-btn ar-action-btn"
                  disabled={busy !== null || !kernelReady || !modeOn}
                  title={modeOn ? t("执行 /autoresearch off") : t("当前模式未开启")}
                  onClick={() => void runAction("stop", "/autoresearch off", t("停止 Autoresearch"))}
                >
                  <Square size={12} /> {t("停止")}</button>
                <button
                  type="button"
                  className="ghost-btn ar-action-btn"
                  disabled={busy !== null || !kernelReady || modeOn}
                  title={t("执行 /autoresearch 继续")}
                  onClick={() => void runAction("continue", "/autoresearch", t("继续 Autoresearch"))}
                >
                  <Play size={12} /> {t("继续")}</button>
                <button
                  type="button"
                  className="ghost-btn ar-action-btn is-danger"
                  disabled={busy !== null || !kernelReady || closed}
                  title={t("关闭实验并删除 autoresearch 文件（保留工作区改动）")}
                  onClick={() =>
                    void runAction(
                      "clear",
                      "/autoresearch clear --keep-tree",
                      t("清空 Autoresearch"),
                      t("确定清空并关闭当前 Autoresearch 实验吗？将关闭实验并删除 autoresearch 文件（--keep-tree 保留工作区改动，不执行 git reset）。"),
                    )
                  }
                >
                  <Trash2 size={12} /> {t("清空")}</button>
                {busy && <span className="ar-busy">{t("正在执行")}{" "}{busy}…</span>}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
