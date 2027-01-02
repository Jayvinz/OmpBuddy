import { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { isImeComposing } from "../lib/cliTerminal";
import { parseCloneUrl, repoNameFromUrl } from "../lib/gitClone";
import { t } from "../lib/i18n";

interface CloneRepoDialogProps {
  workspaceRoot: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onClearError: () => void;
  onSubmit: (url: string) => void;
}

export function CloneRepoDialog({ workspaceRoot, busy, error, onClose, onClearError, onSubmit }: CloneRepoDialogProps) {
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const parsed = parseCloneUrl(value);
  const repoName = parsed.ok ? repoNameFromUrl(parsed.url) : null;
  const localError = parsed.ok ? (repoName ? "" : t("无法从地址推断仓库名")) : t(parsed.reason);
  const displayError = error || (touched || value.length > 0 ? localError : "");
  const targetPath = `${workspaceRoot || "…"}/${repoName || t("仓库名")}`;

  const submit = () => {
    if (busy) return;
    setTouched(true);
    onClearError();
    if (!parsed.ok || !repoName) return;
    onSubmit(parsed.url);
  };

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="dialog-card clone-dialog" role="dialog" aria-modal="true" aria-label={t("从 Git URL 克隆")} data-clone-dialog="true">
        <div className="dialog-head">
          <div className="dialog-title">{t("从 Git URL 克隆")}</div>
          <button type="button" className="icon-plain" aria-label={t("关闭")} onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        <input
          ref={inputRef}
          className="dialog-input"
          aria-label={t("Git 仓库地址")}
          placeholder={t("https://github.com/org/repo.git 或 git@host:org/repo.git")}
          value={value}
          disabled={busy}
          onChange={(event) => {
            setValue(event.target.value);
            setTouched(true);
            onClearError();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isImeComposing(event.nativeEvent)) {
              event.preventDefault();
              submit();
            }
          }}
          data-clone-url="true"
        />
        <div className="newgroup-error" role="alert" data-clone-error="true">
          {displayError || "\u00a0"}
        </div>
        <div className="clone-dialog-desc">{t("支持 https / ssh / git@ / file://；使用系统 Git 凭据与 SSH 代理")}</div>
        <div className="clone-dialog-target">
          {t("克隆到 {path} 并加入工作区列表", { path: targetPath })}
        </div>
        <div className="dialog-actions">
          <button type="button" className="ghost-btn" onClick={onClose} data-clone-cancel="true">
            {t("取消")}
          </button>
          <button
            type="button"
            className="primary-btn primary-dark clone-dialog-submit"
            disabled={busy}
            onClick={submit}
            data-clone-submit="true"
          >
            {busy ? (
              <>
                <Loader2 size={14} className="spin" />
                <span>{t("正在克隆…（大仓库可能需要几分钟）")}</span>
              </>
            ) : (
              t("克隆")
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
