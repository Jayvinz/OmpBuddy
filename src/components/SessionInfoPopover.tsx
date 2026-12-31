import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { t } from "../lib/i18n";

interface SessionInfoPopoverProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function SessionInfoPopover({ open, onClose, children }: SessionInfoPopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (ref.current?.contains(target)) return;
      if (target instanceof Element && target.closest("[data-session-info-trigger]")) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="session-info-popover" role="dialog" aria-label={t("会话信息")} ref={ref}>
      <div className="session-info-popover-head">
        <span>{t("会话信息")}</span>
        <button type="button" className="icon-plain" onClick={onClose} title={t("关闭")} aria-label={t("关闭会话信息")}>
          <X size={14} />
        </button>
      </div>
      <div className="session-info-popover-body">{children}</div>
    </div>
  );
}
