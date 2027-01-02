import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  Toast,
  WorktreeCleanupCriteria,
  WorktreeCleanupEntry,
  WorktreeCleanupPreview,
} from "../types";
import { getLanguage, t } from "../lib/i18n";
import { formatDateTime } from "../lib/locale";
import { isImeComposing } from "../lib/cliTerminal";

interface WorktreeCleanupDialogProps {
  workspace: string;
  worktreeCount: number;
  onClose: () => void;
  onCompleted: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

const DAY_PRESETS = [3, 7, 14, 30, 60];

const SKIP_REASONS: Record<NonNullable<WorktreeCleanupEntry["skipReason"]>, string> = {
  "in-use": t("正在使用中"),
  locked: t("Worktree 已锁定"),
  missing: t("目录不存在"),
  uncommitted: t("存在未提交变更"),
  unpushed: t("存在未推送提交"),
  recent: t("目录修改时间未达到所选天数"),
  unknown: t("状态无法确认"),
};

function formatTime(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return formatDateTime(value, getLanguage(), {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function WorktreeCleanupDialog({
  workspace,
  worktreeCount,
  onClose,
  onCompleted,
  onToast,
}: WorktreeCleanupDialogProps) {
  const [mode, setMode] = useState<"days" | "all">("days");
  const [days, setDays] = useState(3);
  const [step, setStep] = useState<"choose" | "details">("choose");
  const [preview, setPreview] = useState<WorktreeCleanupPreview | null>(null);
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const criteria: WorktreeCleanupCriteria = useMemo(
    () => (mode === "days" ? { mode: "days", olderThanDays: days } : { mode: "all" }),
    [mode, days],
  );

  const removableEntries = useMemo(
    () => (preview?.entries ?? []).filter((entry) => entry.removable),
    [preview],
  );
  const skippedEntries = useMemo(
    () => (preview?.entries ?? []).filter((entry) => !entry.removable),
    [preview],
  );
  const selectedPaths = useMemo(
    () => removableEntries.filter((entry) => selected[entry.path]).map((entry) => entry.path),
    [removableEntries, selected],
  );
  const allSelected = removableEntries.length > 0 && selectedPaths.length === removableEntries.length;

  const loadPreview = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const data = await unwrap(api.gitPreviewWorktreeCleanup(workspace, criteria));
      setPreview(data);
      setSelected(Object.fromEntries(data.entries.filter((entry) => entry.removable).map((entry) => [entry.path, true])));
      setStep("details");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runCleanup = async () => {
    if (busy || selectedPaths.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const result = await unwrap(api.gitCleanupWorktrees(workspace, criteria, selectedPaths));
      const successCount = result.entries.filter((entry) => entry.outcome === "success").length;
      const failedCount = result.entries.filter((entry) => entry.outcome === "failed").length;
      const skippedCount = result.entries.filter((entry) => entry.outcome === "skipped").length;
      const branchFailures = result.entries.filter((entry) => entry.outcome === "success" && !entry.branchRemoved).length;
      if (failedCount === 0 && skippedCount === 0 && branchFailures === 0) {
        onToast(
          "success",
          t("清理完成，成功清理 {successCount} 个 Worktree{value}", { successCount: successCount, value: result.deletedSessionIds.length ? t("，移除 {length} 个任务记录", { length: result.deletedSessionIds.length }) : "" }),
          t("清理 Worktree"),
        );
      } else if (failedCount > 0 && successCount === 0) {
        onToast("error", t("清理失败，{failedCount} 个 Worktree 均未清理", { failedCount: failedCount }), t("清理 Worktree"));
      } else {
        onToast(
          "warning",
          t("清理结束：成功 {successCount} 个{value}{value2}{value3}", { successCount: successCount, value: failedCount ? t("，失败 {failedCount} 个", { failedCount: failedCount }) : "", value2: skippedCount ? t("，跳过 {skippedCount} 个", { skippedCount: skippedCount }) : "", value3: branchFailures ? t("，{branchFailures} 个分支清理失败", { branchFailures: branchFailures }) : "" }),
          t("清理 Worktree"),
        );
      }
      onCompleted();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="worktree-cleanup-card" role="dialog" aria-modal="true">
        <div className="branch-switch-head">
          <div className="branch-switch-title">
            {step === "choose" ? t("清理 Worktree（{worktreeCount}）", { worktreeCount: worktreeCount }) : t("清理详情")}
          </div>
          <button type="button" className="icon-plain" disabled={busy} onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        {step === "choose" ? (
          <>
            <div className="cleanup-intro">
              {t("清理闲置的 Worktree，释放空间。当前工作区、存在未提交或未推送变更、Git 状态未知的 Worktree 将自动保留。")}</div>
            <div className="cleanup-modes">
              <label className={`cleanup-mode${mode === "days" ? " is-selected" : ""}`}>
                <input
                  type="radio"
                  name="cleanup-mode"
                  checked={mode === "days"}
                  disabled={busy}
                  onChange={() => setMode("days")}
                />
                <div className="cleanup-mode-body">
                  <div className="cleanup-mode-title">
                    {t("清理至少")}<select
                      className="cleanup-day-select"
                      value={days}
                      disabled={busy || mode !== "days"}
                      onChange={(event) => setDays(Number(event.target.value))}
                    >
                      {DAY_PRESETS.map((value) => (
                        <option key={value} value={value}>
                          {t("{count} 天", { count: value })}</option>
                      ))}
                    </select>
                    {t("未更新的 Worktree")}</div>
                  <div className="cleanup-mode-desc">{t("按 Worktree 目录修改时间计算，早于所选天数的才会进入清理范围。")}</div>
                </div>
              </label>
              <label className={`cleanup-mode${mode === "all" ? " is-selected" : ""}`}>
                <input
                  type="radio"
                  name="cleanup-mode"
                  checked={mode === "all"}
                  disabled={busy}
                  onChange={() => setMode("all")}
                />
                <div className="cleanup-mode-body">
                  <div className="cleanup-mode-title">{t("清理所有 Worktree")}</div>
                  <div className="cleanup-mode-desc">{t("清理当前仓库下所有可清理的 Worktree，不受使用天数限制。")}</div>
                </div>
              </label>
            </div>
            {error && (
              <div className="cleanup-error" role="alert">
                {error}
              </div>
            )}
            <div className="branch-switch-actions">
              <button type="button" className="ghost-btn" disabled={busy} onClick={onClose}>
                {t("取消")}</button>
              <button type="button" className="primary-btn primary-dark" disabled={busy} onClick={() => void loadPreview()}>
                {busy ? t("检查中…") : t("查看清理详情")}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="cleanup-intro">
              {t("本次可清理")}{removableEntries.length} {" "}{t("个 Worktree，另有")}{" "}{skippedEntries.length} {t("个将默认跳过。可取消勾选需要保留的 Worktree，主工作目录不会被删除。")}</div>
            {removableEntries.length > 0 && (
              <label className="cleanup-select-all">
                <input
                  type="checkbox"
                  checked={allSelected}
                  disabled={busy}
                  onChange={() =>
                    setSelected(
                      allSelected
                        ? {}
                        : Object.fromEntries(removableEntries.map((entry) => [entry.path, true])),
                    )
                  }
                />
                <span>{t("全选")}</span>
              </label>
            )}
            <div className="cleanup-rows">
              {preview?.entries.map((entry) => (
                <div key={entry.path} className={`cleanup-row${entry.removable ? "" : " is-skipped"}`}>
                  <input
                    type="checkbox"
                    className="cleanup-row-check"
                    checked={entry.removable && !!selected[entry.path]}
                    disabled={busy || !entry.removable}
                    onChange={(event) =>
                      setSelected((prev) => ({ ...prev, [entry.path]: event.target.checked }))
                    }
                  />
                  <div className="cleanup-row-body">
                    <div className="cleanup-row-title">
                      <span>{entry.branch || t("分离 HEAD")}</span>
                      <span className="cleanup-row-time">{formatTime(entry.modifiedAt)}</span>
                    </div>
                    <div className="cleanup-row-path" title={entry.path}>
                      {entry.path}
                    </div>
                    {!entry.removable && (
                      <div className="cleanup-row-skip">
                        {t("跳过：")}{entry.skipReason ? SKIP_REASONS[entry.skipReason] : SKIP_REASONS.unknown}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {preview && preview.entries.length === 0 && (
                <div className="cleanup-empty">{t("当前仓库没有 Worktree 任务")}</div>
              )}
            </div>
            {error && (
              <div className="cleanup-error" role="alert">
                {error}
              </div>
            )}
            <div className="branch-switch-actions">
              <button type="button" className="ghost-btn" disabled={busy} onClick={() => setStep("choose")}>
                {t("返回修改")}</button>
              <button
                type="button"
                className="danger-btn"
                disabled={busy || selectedPaths.length === 0}
                onClick={() => void runCleanup()}
              >
                {busy ? t("清理中…") : t("确认清理 {length} 个", { length: selectedPaths.length })}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
