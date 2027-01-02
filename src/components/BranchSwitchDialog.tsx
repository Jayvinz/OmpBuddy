import { useEffect, useMemo, useState } from "react";
import { AlertCircle, X } from "lucide-react";
import type { GitBranchInfo, GitDirtyAction, GitDirtyFile } from "../types";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";

interface BranchSwitchDialogProps {
  currentBranch: string;
  target: GitBranchInfo;
  targetLabel: string;
  files: GitDirtyFile[];
  busy: boolean;
  onCancel: () => void;
  onConfirm: (action: GitDirtyAction) => void;
}

type DirtyPolicy = "commit" | "stash" | "discard";

function statusLabel(file: GitDirtyFile): string {
  if (file.untracked) return t("未跟踪");
  switch (file.status) {
    case "M":
      return t("修改");
    case "A":
      return t("新增");
    case "D":
      return t("删除");
    case "R":
    case "RM":
      return t("重命名");
    default:
      return file.status || t("变更");
  }
}

export function BranchSwitchDialog({
  currentBranch,
  target,
  targetLabel,
  files,
  busy,
  onCancel,
  onConfirm,
}: BranchSwitchDialogProps) {
  const [policy, setPolicy] = useState<DirtyPolicy>("commit");
  const [selectedFiles, setSelectedFiles] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(files.map((file) => [file.path, true])),
  );
  const [message, setMessage] = useState("");
  const [discardConfirm, setDiscardConfirm] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && !isImeComposing(event)) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const checkedFiles = useMemo(
    () => files.filter((file) => selectedFiles[file.path]).map((file) => file.path),
    [files, selectedFiles],
  );
  const canConfirm =
    !busy &&
    (policy === "commit" ? checkedFiles.length > 0 && message.trim().length > 0 : true);

  const confirm = () => {
    if (policy === "commit") {
      if (!checkedFiles.length || !message.trim()) return;
      onConfirm({ policy: "commit", files: checkedFiles, message: message.trim() });
      return;
    }
    if (policy === "stash") {
      onConfirm({ policy: "stash" });
      return;
    }
    if (!discardConfirm) {
      setDiscardConfirm(true);
      return;
    }
    onConfirm({ policy: "discard" });
  };

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="branch-switch-card" role="dialog" aria-modal="true">
        <div className="branch-switch-head">
          <div className="branch-switch-title">{t("切换分支")}</div>
          <button type="button" className="icon-plain" disabled={busy} onClick={onCancel}>
            <X size={17} />
          </button>
        </div>
        <div className="branch-switch-lead">
          {t("当前「")}{currentBranch}{t("」空间内容归属")}{" "}{currentBranch} {" "}{t("分支，且存在未提交的变更，请选择处理方式，完成后将自动切换至")}{" "}
          <strong>{targetLabel}</strong> {t("分支并创建任务。")}</div>

        <div className="branch-policy-list">
          <label className={`branch-policy${policy === "commit" ? " is-selected" : ""}`}>
            <input
              type="radio"
              name="dirty-policy"
              checked={policy === "commit"}
              disabled={busy}
              onChange={() => {
                setPolicy("commit");
                setDiscardConfirm(false);
              }}
            />
            <span className="branch-policy-body">
              <span className="branch-policy-title">
                {t("提交至")}{currentBranch} {t("分支")}<em className="branch-policy-badge">{t("推荐")}</em>
              </span>
              <span className="branch-policy-desc">{t("将勾选的变更提交到当前分支，然后切换到目标分支。")}</span>
            </span>
          </label>

          {policy === "commit" && (
            <div className="branch-commit-panel">
              <div className="branch-commit-files">
                {files.map((file) => (
                  <label key={file.path} className="branch-commit-file">
                    <input
                      type="checkbox"
                      checked={!!selectedFiles[file.path]}
                      disabled={busy}
                      onChange={(event) =>
                        setSelectedFiles((prev) => ({ ...prev, [file.path]: event.target.checked }))
                      }
                    />
                    <span className={`branch-file-status is-${file.untracked ? "untracked" : file.status}`}>
                      {statusLabel(file)}
                    </span>
                    <span className="branch-commit-path" title={file.path}>
                      {file.path}
                    </span>
                  </label>
                ))}
              </div>
              <input
                className="branch-commit-message"
                value={message}
                disabled={busy}
                maxLength={200}
                placeholder={t("输入提交信息")}
                onChange={(event) => setMessage(event.target.value)}
              />
              {files.length > checkedFiles.length && (
                <div className="branch-commit-hint">{t("仍有未勾选的变更，需全部处理后才能完成分支切换。")}</div>
              )}
            </div>
          )}

          <label className={`branch-policy${policy === "stash" ? " is-selected" : ""}`}>
            <input
              type="radio"
              name="dirty-policy"
              checked={policy === "stash"}
              disabled={busy}
              onChange={() => {
                setPolicy("stash");
                setDiscardConfirm(false);
              }}
            />
            <span className="branch-policy-body">
              <span className="branch-policy-title">{t("暂存，包含未跟踪文件")}</span>
              <span className="branch-policy-desc">{t("自动暂存当前全部改动（含未跟踪文件），稍后可通过 git stash 恢复。")}</span>
            </span>
          </label>

          <label className={`branch-policy${policy === "discard" ? " is-selected is-danger" : ""}`}>
            <input
              type="radio"
              name="dirty-policy"
              checked={policy === "discard"}
              disabled={busy}
              onChange={() => {
                setPolicy("discard");
                setDiscardConfirm(false);
              }}
            />
            <span className="branch-policy-body">
              <span className="branch-policy-title">{t("丢弃，此操作无法撤销")}</span>
              <span className="branch-policy-desc">{t("放弃所有未提交的改动后切换分支。")}</span>
            </span>
          </label>

          {policy === "discard" && discardConfirm && (
            <div className="branch-discard-confirm" role="alert">
              <AlertCircle size={15} />
              <span>{t("未提交的改动将永久丢失且无法恢复，请再次确认。")}</span>
            </div>
          )}
        </div>

        <div className="branch-switch-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={onCancel}>
            {t("取消")}</button>
          <button
            type="button"
            className={policy === "discard" ? "danger-btn" : "primary-btn primary-dark"}
            disabled={!canConfirm}
            onClick={confirm}
          >
            {busy
              ? t("处理中…")
              : policy === "discard"
                ? discardConfirm
                  ? t("确认丢弃并切换")
                  : t("丢弃变更")
                : t("确认")}
          </button>
        </div>
      </div>
    </div>
  );
}
