import { useEffect, useRef, type ReactNode } from "react";
import { t } from "../lib/i18n";

interface SessionMenuProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}

export function SessionMenu({ open, onClose, children }: SessionMenuProps) {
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
    <div className="session-menu" role="menu" aria-label={t("会话菜单")} ref={ref}>
      {children}
    </div>
  );
}
