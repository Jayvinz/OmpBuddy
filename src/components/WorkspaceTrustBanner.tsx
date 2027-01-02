import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { t } from "../lib/i18n";

interface WorkspaceTrustBannerProps {
  onClearRestriction: () => Promise<void> | void;
}

export function WorkspaceTrustBanner({ onClearRestriction }: WorkspaceTrustBannerProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const semantics = t(
    "受限模式下，omp 以 --untrusted-project 启动：忽略项目提供的配置、扩展、hooks、技能、规则、MCP 与 AGENTS.md，并禁用 Bash；用户级配置仍然生效。",
  );

  useEffect(() => {
    if (!confirming) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) setConfirming(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming, busy]);

  const confirm = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await onClearRestriction();
      setConfirming(false);
    } catch {
      /* App surfaces the failure through a toast */
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="chat-trust-banner" role="status">
        <Shield size={13} aria-hidden="true" />
        <span className="chat-trust-banner-text">{t("受限模式 · 已忽略项目配置，Bash 已禁用")}</span>
        <button type="button" className="chat-trust-banner-btn" onClick={() => setConfirming(true)}>
          {t("解除限制")}
        </button>
        <button type="button" className="chat-trust-banner-help" title={semantics} aria-label={semantics}>
          {t("说明")}
        </button>
      </div>
      {confirming && (
        <div
          className="dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) setConfirming(false);
          }}
        >
          <div className="dialog-card dialog-small" role="dialog" aria-modal="true" aria-label={t("解除限制")}>
            <div className="dialog-head">
              <div className="dialog-title">{t("解除限制")}</div>
            </div>
            <p className="dialog-hint">
              {t("解除限制后将加载项目配置并允许执行命令，且重启当前会话内核。继续？")}
            </p>
            <div className="dialog-actions">
              <button type="button" className="ghost-btn" autoFocus disabled={busy} onClick={() => setConfirming(false)}>
                {t("取消")}
              </button>
              <button type="button" className="primary-btn" disabled={busy} onClick={() => void confirm()}>
                {busy ? t("处理中…") : t("解除限制")}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
