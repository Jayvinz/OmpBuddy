import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  Toast,
  WorktreeCleanupCriteria,
  WorktreeCleanupEntry,
  WorktreeCleanupPreview,
} from "../types";

interface WorktreeCleanupDialogProps {
  workspace: string;
  worktreeCount: number;
  onClose: () => void;
  onCompleted: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

const DAY_PRESETS = [3, 7, 14, 30, 60];

const SKIP_REASONS: Record<NonNullable<WorktreeCleanupEntry["skipReason"]>, string> = {
  "in-use": "正在使用中",
  locked: "Worktree 已锁定",
  missing: "目录不存在",
  uncommitted: "存在未提交变更",
  unpushed: "存在未推送提交",
  recent: "目录修改时间未达到所选天数",
  unknown: "状态无法确认",
};

function formatTime(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Date(value).toLocaleString("zh-CN", {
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
      if (event.key === "Escape" && !busy) onClose();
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
          `清理完成，成功清理 ${successCount} 个 Worktree${result.deletedSessionIds.length ? `，移除 ${result.deletedSessionIds.length} 个任务记录` : ""}`,
          "清理 Worktree",
        );
      } else if (failedCount > 0 && successCount === 0) {
        onToast("error", `清理失败，${failedCount} 个 Worktree 均未清理`, "清理 Worktree");
      } else {
        onToast(
          "warning",
          `清理结束：成功 ${successCount} 个${failedCount ? `，失败 ${failedCount} 个` : ""}${skippedCount ? `，跳过 ${skippedCount} 个` : ""}${branchFailures ? `，${branchFailures} 个分支清理失败` : ""}`,
          "清理 Worktree",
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
            {step === "choose" ? `清理 Worktree（${worktreeCount}）` : "清理详情"}
          </div>
          <button type="button" className="icon-plain" disabled={busy} onClick={onClose}>
            <X size={17} />
          </button>
        </div>

        {step === "choose" ? (
          <>
            <div className="cleanup-intro">
              清理闲置的 Worktree，释放空间。当前工作区、存在未提交或未推送变更、Git 状态未知的 Worktree 将自动保留。
            </div>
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
                    清理至少
                    <select
                      className="cleanup-day-select"
                      value={days}
                      disabled={busy || mode !== "days"}
                      onChange={(event) => setDays(Number(event.target.value))}
                    >
                      {DAY_PRESETS.map((value) => (
                        <option key={value} value={value}>
                          {value} 天
                        </option>
                      ))}
                    </select>
                    未更新的 Worktree
                  </div>
                  <div className="cleanup-mode-desc">按 Worktree 目录修改时间计算，早于所选天数的才会进入清理范围。</div>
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
                  <div className="cleanup-mode-title">清理所有 Worktree</div>
                  <div className="cleanup-mode-desc">清理当前仓库下所有可清理的 Worktree，不受使用天数限制。</div>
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
                取消
              </button>
              <button type="button" className="primary-btn primary-dark" disabled={busy} onClick={() => void loadPreview()}>
                {busy ? "检查中…" : "查看清理详情"}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="cleanup-intro">
              本次可清理 {removableEntries.length} 个 Worktree，另有 {skippedEntries.length} 个将默认跳过。可取消勾选需要保留的
              Worktree，主工作目录不会被删除。
            </div>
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
                <span>全选</span>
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
                      <span>{entry.branch || "分离 HEAD"}</span>
                      <span className="cleanup-row-time">{formatTime(entry.modifiedAt)}</span>
                    </div>
                    <div className="cleanup-row-path" title={entry.path}>
                      {entry.path}
                    </div>
                    {!entry.removable && (
                      <div className="cleanup-row-skip">
                        跳过：{entry.skipReason ? SKIP_REASONS[entry.skipReason] : SKIP_REASONS.unknown}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {preview && preview.entries.length === 0 && (
                <div className="cleanup-empty">当前仓库没有 Worktree 任务</div>
              )}
            </div>
            {error && (
              <div className="cleanup-error" role="alert">
                {error}
              </div>
            )}
            <div className="branch-switch-actions">
              <button type="button" className="ghost-btn" disabled={busy} onClick={() => setStep("choose")}>
                返回修改
              </button>
              <button
                type="button"
                className="danger-btn"
                disabled={busy || selectedPaths.length === 0}
                onClick={() => void runCleanup()}
              >
                {busy ? "清理中…" : `确认清理 ${selectedPaths.length} 个`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
