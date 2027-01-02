import { useEffect } from "react";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";

interface ModeSwitchDialogProps {
  onCancel: () => void;
  onConfirm: () => void;
}

export function ModeSwitchDialog({ onCancel, onConfirm }: ModeSwitchDialogProps) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeComposing(event)) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div className="dialog-overlay" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onCancel();
    }}>
      <div className="newgroup-card">
        <div className="newgroup-head">
          <div className="newgroup-title">{t("切换到 CLI 模式")}</div>
        </div>
        <div className="newgroup-desc">
          {t("当前任务仍在运行。切换会中止正在进行的一轮对话并关闭对话内核，然后以 CLI 模式继续同一会话；尚未写入会话文件的流式输出不会保留。")}</div>
        <div className="newgroup-actions">
          <button type="button" className="ghost-btn" onClick={onCancel}>
            {t("取消")}</button>
          <button type="button" className="primary-btn primary-dark" onClick={onConfirm}>
            {t("中止并切换")}</button>
        </div>
      </div>
    </div>
  );
}
