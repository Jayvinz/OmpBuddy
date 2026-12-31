import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Clipboard,
  Copy,
  Eraser,
  RotateCcw,
  RotateCw,
  Search,
  TextSelect,
} from "lucide-react";
import { t } from "../lib/i18n";
import { MODIFIER_SYMBOL } from "../lib/platform";

interface CliTerminalContextMenuProps {
  x: number;
  y: number;
  canCopy: boolean;
  canRestart: boolean;
  onCopy: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
  onSearch: () => void;
  onClearScreen: () => void;
  onResetTerminal: () => void;
  onCopySessionId: () => void;
  onRestart: () => void;
  onClose: (focusTerminal: boolean) => void;
}

interface MenuItemProps {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  icon: React.ReactNode;
  onSelect: () => void;
}

function MenuItem({ label, shortcut, disabled, icon, onSelect }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      className="cli-menu-item"
      disabled={disabled}
      onClick={onSelect}
    >
      <span className="cli-menu-icon">{icon}</span>
      <span className="cli-menu-label">{label}</span>
      {shortcut && <span className="cli-menu-shortcut">{shortcut}</span>}
    </button>
  );
}

export function CliTerminalContextMenu({
  x,
  y,
  canCopy,
  canRestart,
  onCopy,
  onPaste,
  onSelectAll,
  onSearch,
  onClearScreen,
  onResetTerminal,
  onCopySessionId,
  onRestart,
  onClose,
}: CliTerminalContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
    setPos((prev) => (prev.left === left && prev.top === top ? prev : { left, top }));
  }, [x, y]);

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      const menu = menuRef.current;
      if (menu && event.target instanceof Node && menu.contains(event.target)) return;
      onClose(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    };
    const onDismiss = () => onClose(false);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onDismiss);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, true);
    return () => {
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onDismiss);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
    };
  }, [onClose]);

  const select = (action: () => void) => () => {
    action();
    onClose(true);
  };

  return createPortal(
    <div
      ref={menuRef}
      className="cli-menu"
      role="menu"
      aria-label={t("终端菜单")}
      style={{ left: pos.left, top: pos.top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <MenuItem
        icon={<Copy size={13} />}
        label={t("复制")}
        shortcut={`${MODIFIER_SYMBOL}Shift+C`}
        disabled={!canCopy}
        onSelect={select(onCopy)}
      />
      <MenuItem icon={<Clipboard size={13} />} label={t("粘贴")} shortcut={`${MODIFIER_SYMBOL}V`} onSelect={select(onPaste)} />
      <MenuItem
        icon={<TextSelect size={13} />}
        label={t("全选")}
        shortcut={`${MODIFIER_SYMBOL}Shift+A`}
        onSelect={select(onSelectAll)}
      />
      <div className="cli-menu-sep" role="separator" />
      <MenuItem icon={<Search size={13} />} label={t("搜索…")} shortcut={`${MODIFIER_SYMBOL}F`} onSelect={select(onSearch)} />
      <MenuItem icon={<Eraser size={13} />} label={t("清除屏幕")} onSelect={select(onClearScreen)} />
      <MenuItem icon={<RotateCcw size={13} />} label={t("重置终端")} onSelect={select(onResetTerminal)} />
      <div className="cli-menu-sep" role="separator" />
      <MenuItem icon={<Copy size={13} />} label={t("复制会话 ID")} onSelect={select(onCopySessionId)} />
      <div className="cli-menu-sep" role="separator" />
      <MenuItem
        icon={<RotateCw size={13} />}
        label={t("重启 CLI 会话")}
        disabled={!canRestart}
        onSelect={select(onRestart)}
      />
    </div>,
    document.body,
  );
}
