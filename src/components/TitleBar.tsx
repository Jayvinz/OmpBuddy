import { useEffect, useRef, useState } from "react";
import { Filter, PanelLeft, Search } from "lucide-react";
import { api } from "../bridge";

interface TitleBarProps {
  onToggleSidebar: () => void;
  onOpenSearch: () => void;
  onOpenAbout: () => void;
  onOpenSettings: () => void;
  dataDir: string;
}

interface MenuItem {
  label: string;
  action?: () => void;
  divider?: boolean;
}

export function TitleBar({ onToggleSidebar, onOpenSearch, onOpenAbout, onOpenSettings, dataDir }: TitleBarProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpenMenu(null);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [openMenu]);

  const editCommand = (command: string) => {
    document.execCommand(command);
    setOpenMenu(null);
  };

  const menus: Record<string, MenuItem[]> = {
    edit: [
      { label: "撤销", action: () => editCommand("undo") },
      { label: "重做", action: () => editCommand("redo") },
      { label: "", divider: true },
      { label: "剪切", action: () => editCommand("cut") },
      { label: "复制", action: () => editCommand("copy") },
      { label: "粘贴", action: () => editCommand("paste") },
      { label: "全选", action: () => editCommand("selectAll") },
    ],
    window: [
      { label: "最小化", action: () => void api.windowControl("minimize") },
      { label: "最大化 / 还原", action: () => void api.windowControl("toggle-maximize") },
      { label: "关闭", action: () => void api.windowControl("close") },
    ],
    help: [
      { label: "打开 omp 文档", action: () => void api.openExternal("https://omp.sh/docs") },
      { label: "打开 PiBuddy 数据目录", action: () => void api.openPath(dataDir) },
    ],
    about: [
      { label: "关于 PiBuddy", action: onOpenAbout },
      { label: "设置", action: onOpenSettings },
    ],
  };

  const renderMenu = (key: string, label: string) => (
    <div className="titlebar-menu" key={key}>
      <button
        type="button"
        className={`titlebar-menu-btn ${openMenu === key ? "is-open" : ""}`}
        onClick={() => setOpenMenu(openMenu === key ? null : key)}
      >
        {label}
      </button>
      {openMenu === key && (
        <div className="titlebar-dropdown">
          {menus[key].map((item, index) =>
            item.divider ? (
              <div className="titlebar-dropdown-divider" key={`d${index}`} />
            ) : (
              <button
                type="button"
                className="titlebar-dropdown-item"
                key={item.label}
                onClick={() => {
                  item.action?.();
                  setOpenMenu(null);
                }}
              >
                {item.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="titlebar" ref={rootRef}>
      <div className="titlebar-left">
        <button type="button" className="titlebar-icon-btn" onClick={onToggleSidebar} title="切换侧栏">
          <PanelLeft size={14} />
        </button>
        <button type="button" className="titlebar-icon-btn" onClick={onOpenSearch} title="搜索会话">
          <Search size={14} />
        </button>
        <button type="button" className="titlebar-icon-btn" onClick={onOpenSearch} title="筛选会话">
          <Filter size={14} />
        </button>
        <div className="titlebar-menus">
          {renderMenu("edit", "编辑(E)")}
          {renderMenu("window", "窗口(W)")}
          {renderMenu("help", "帮助(H)")}
          {renderMenu("about", "关于(A)")}
        </div>
      </div>
      <div className="titlebar-drag" />
    </div>
  );
}
