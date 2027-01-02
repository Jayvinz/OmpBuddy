import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { validateGroupName } from "../lib/workspaces";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";

interface GroupDialogProps {
  mode: "create" | "rename";
  initialName: string;
  existingNames: string[];
  busy: boolean;
  onClose: () => void;
  onSubmit: (name: string) => void;
}

export function GroupDialog({ mode, initialName, existingNames, busy, onClose, onSubmit }: GroupDialogProps) {
  const [value, setValue] = useState(initialName);
  const [touched, setTouched] = useState(mode === "rename");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const name = value.trim();
  const validation = validateGroupName(value, existingNames);
  const unchanged = mode === "rename" && name === initialName.trim();
  const error = validation && (touched || value.length > 0) ? validation : "";
  const disabled = busy || !!validation || !name || unchanged;

  const submit = () => {
    setTouched(true);
    if (disabled) return;
    onSubmit(name);
  };

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="newgroup-card">
        <div className="newgroup-head">
          <div className="newgroup-title">{mode === "create" ? t("新建分组") : t("重命名分组")}</div>
          <button type="button" className="icon-plain" disabled={busy} onClick={onClose}>
            <X size={17} />
          </button>
        </div>
        <input
          ref={inputRef}
          className="newgroup-input"
          value={value}
          maxLength={255}
          placeholder={t("输入分组名称")}
          onChange={(event) => {
            setValue(event.target.value);
            setTouched(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isImeComposing(event.nativeEvent)) {
              event.preventDefault();
              submit();
            }
          }}
        />
        <div className="newgroup-error">{error || "\u00a0"}</div>
        <div className="newgroup-desc">
          {mode === "create"
            ? t("分组可用于整理你的任务列表，本地会自动创建同名文件夹，让 OmpBuddy 参考其中的资料并优先将产物保存到该文件夹内。")
            : t("仅修改显示名称，不会改变实际文件夹路径。")}
        </div>
        <div className="newgroup-actions">
          <button type="button" className="ghost-btn" disabled={busy} onClick={onClose}>
            {t("取消")}</button>
          <button type="button" className="primary-btn primary-dark" disabled={disabled} onClick={submit}>
            {busy ? t("保存中…") : t("保存")}
          </button>
        </div>
      </div>
    </div>
  );
}
