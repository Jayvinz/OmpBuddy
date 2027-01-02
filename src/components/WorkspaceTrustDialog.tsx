import { useEffect, useState } from "react";
import type { WorkspaceTrust } from "../types";
import { t } from "../lib/i18n";

interface WorkspaceTrustDialogProps {
  workspace: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: (trust: WorkspaceTrust) => void;
}

export function WorkspaceTrustDialog({ workspace, busy = false, onCancel, onConfirm }: WorkspaceTrustDialogProps) {
  const [trust, setTrust] = useState<WorkspaceTrust>("restricted");

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div className="dialog-card" role="dialog" aria-modal="true" aria-label={t("如何打开此工作区？")}>
        <div className="dialog-head">
          <div className="dialog-title">{t("如何打开此工作区？")}</div>
        </div>
        <div className="dialog-hint mono break">{workspace}</div>
        <div className="trust-options">
          <button
            type="button"
            className={`permission-card ${trust === "restricted" ? "is-selected" : ""}`}
            aria-pressed={trust === "restricted"}
            autoFocus
            disabled={busy}
            onClick={() => setTrust("restricted")}
          >
            <span className={`radio-dot ${trust === "restricted" ? "is-on" : ""}`} />
            <span className="permission-card-body">
              <span className="permission-card-title">{t("受限模式（推荐）")}</span>
              <span className="permission-card-desc">{t("忽略项目级配置/扩展/AGENTS.md，并禁用 Bash")}</span>
            </span>
          </button>
          <button
            type="button"
            className={`permission-card ${trust === "trusted" ? "is-selected" : ""}`}
            aria-pressed={trust === "trusted"}
            disabled={busy}
            onClick={() => setTrust("trusted")}
          >
            <span className={`radio-dot ${trust === "trusted" ? "is-on" : ""}`} />
            <span className="permission-card-body">
              <span className="permission-card-title">{t("正常打开")}</span>
              <span className="permission-card-desc">{t("加载项目配置与扩展，允许执行命令")}</span>
            </span>
          </button>
        </div>
        <div className="dialog-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={onCancel}>
            {t("取消")}
          </button>
          <button type="button" className="primary-btn" disabled={busy} onClick={() => onConfirm(trust)}>
            {busy ? t("处理中…") : t("打开")}
          </button>
        </div>
      </div>
    </div>
  );
}
