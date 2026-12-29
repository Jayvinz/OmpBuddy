import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Check, Filter, PanelLeft, PanelLeftOpen, Search, SquarePen } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  EditCommand,
  SessionFilterDate,
  SessionFilterState,
  SessionStatus,
  Toast,
} from "../types";

interface TitleBarProps {
  sidebarVisible: boolean;
  filter: SessionFilterState;
  logsDir: string;
  onToggleSidebar: () => void;
  onNewTask: () => void;
  onOpenSearch: () => void;
  onOpenAbout: () => void;
  onOpenSettings: () => void;
  onOpenDiagnostics: () => void;
  onOpenResourceMonitor: () => void;
  onOpenFeedback: () => void;
  onFilterChange: (next: SessionFilterState) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

type MenuId = "edit" | "window" | "help" | "about";
type UpdateState = "idle" | "checking" | "available";

interface MenuEntry {
  id: string;
  label: string;
  accelerator?: string;
  disabled?: boolean;
  divider?: boolean;
  editCommand?: EditCommand;
  action?: () => void;
}

interface MenuDefinition {
  id: MenuId;
  label: string;
  items: MenuEntry[];
}

interface CapturedFocus {
  element: HTMLElement;
  selectionStart?: number;
  selectionEnd?: number;
  selectionDirection?: "forward" | "backward" | "none" | null;
  ranges?: Range[];
}

const MENU_MNEMONICS: Array<{ id: MenuId; letter: string }> = [
  { id: "edit", letter: "e" },
  { id: "window", letter: "w" },
  { id: "help", letter: "h" },
  { id: "about", letter: "a" },
];

const STATUS_OPTIONS: Array<{ value: SessionStatus | null; label: string }> = [
  { value: null, label: "全部状态" },
  { value: "working", label: "进行中" },
  { value: "completed", label: "已完成" },
  { value: "failed", label: "失败" },
  { value: "pending", label: "待处理" },
  { value: "planning", label: "规划中" },
];

const DATE_OPTIONS: Array<{ value: SessionFilterDate | null; label: string }> = [
  { value: null, label: "全部时间" },
  { value: "Today", label: "今天" },
  { value: "Last 7 days", label: "最近 7 天" },
  { value: "Last 30 days", label: "最近 30 天" },
];

function formatMenuLabel(label: string): ReactNode {
  const index = label.indexOf("&&");
  if (index < 0) return label;
  return (
    <>
      {label.slice(0, index)}
      <span className="titlebar-mnemonic">{label.slice(index + 2, index + 3)}</span>
      {label.slice(index + 3)}
    </>
  );
}

function mnemonicOf(label: string): string {
  const match = label.match(/&&(.)/);
  return match ? match[1].toLowerCase() : "";
}

export function TitleBar({
  sidebarVisible,
  filter,
  logsDir,
  onToggleSidebar,
  onNewTask,
  onOpenSearch,
  onOpenAbout,
  onOpenSettings,
  onOpenDiagnostics,
  onOpenResourceMonitor,
  onOpenFeedback,
  onFilterChange,
  onToast,
}: TitleBarProps) {
  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [filterOpen, setFilterOpen] = useState(false);
  const [mnemonicsVisible, setMnemonicsVisible] = useState(false);
  const [updateState, setUpdateState] = useState<UpdateState>("idle");
  const [updateUrl, setUpdateUrl] = useState("");

  const rootRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuButtonRefs = useRef(new Map<MenuId, HTMLButtonElement>());
  const capturedFocusRef = useRef<CapturedFocus | null>(null);

  const hasFilter = filter.status !== null || filter.date !== null;

  const captureEditableFocus = () => {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) {
      capturedFocusRef.current = null;
      return;
    }
    if (rootRef.current?.contains(active)) return;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      try {
        capturedFocusRef.current = {
          element: active,
          selectionStart: active.selectionStart ?? undefined,
          selectionEnd: active.selectionEnd ?? undefined,
          selectionDirection: active.selectionDirection,
        };
      } catch {
        capturedFocusRef.current = { element: active };
      }
      return;
    }
    if (active.isContentEditable) {
      const ranges: Range[] = [];
      const selection = window.getSelection();
      if (selection && selection.rangeCount > 0) {
        for (let i = 0; i < selection.rangeCount; i++) {
          const range = selection.getRangeAt(i);
          if (active.contains(range.commonAncestorContainer)) ranges.push(range.cloneRange());
        }
      }
      capturedFocusRef.current = { element: active, ranges };
      return;
    }
    capturedFocusRef.current = { element: active };
  };

  const restoreCapturedFocus = () => {
    const captured = capturedFocusRef.current;
    capturedFocusRef.current = null;
    if (!captured || !document.contains(captured.element)) return;
    try {
      captured.element.focus({ preventScroll: true });
      if (captured.element instanceof HTMLInputElement || captured.element instanceof HTMLTextAreaElement) {
        if (typeof captured.selectionStart === "number" && typeof captured.selectionEnd === "number") {
          captured.element.setSelectionRange(
            captured.selectionStart,
            captured.selectionEnd,
            captured.selectionDirection ?? undefined,
          );
        }
      } else if (captured.ranges?.length) {
        const selection = window.getSelection();
        selection?.removeAllRanges();
        for (const range of captured.ranges) selection?.addRange(range);
      }
    } catch {
      /* element may reject selection restore for its input type */
    }
  };

  const closeMenu = (restoreFocus = false) => {
    setOpenMenu(null);
    setFocusedIndex(-1);
    if (restoreFocus) restoreCapturedFocus();
    else capturedFocusRef.current = null;
  };

  const handleUpdateClick = async () => {
    if (updateState === "checking") return;
    if (updateState === "available") {
      if (updateUrl) void api.openExternal(updateUrl);
      else onToast("info", "请前往 GitHub Releases 页面下载新版本", "检查更新");
      return;
    }
    setUpdateState("checking");
    try {
      const result = await unwrap(api.checkForUpdates());
      if (result.updateAvailable) {
        setUpdateState("available");
        setUpdateUrl(result.url ?? "");
        onToast("info", `发现新版本 v${result.latestVersion}，点击“下载更新”打开下载页面`, "检查更新");
      } else {
        setUpdateState("idle");
        onToast("success", `当前已是最新版本（v${result.currentVersion}）`, "检查更新");
      }
    } catch (err) {
      setUpdateState("idle");
      onToast("error", err instanceof Error ? err.message : String(err), "检查更新失败");
    }
  };

  const menus: MenuDefinition[] = [
    {
      id: "edit",
      label: "编辑(&&E)",
      items: [
        { id: "undo", label: "撤销(&&U)", accelerator: "Ctrl+Z", editCommand: "undo" },
        { id: "redo", label: "重做(&&R)", accelerator: "Ctrl+Y", editCommand: "redo" },
        { id: "edit-separator-1", label: "", divider: true },
        { id: "cut", label: "剪切(&&T)", accelerator: "Ctrl+X", editCommand: "cut" },
        { id: "copy", label: "复制(&&C)", accelerator: "Ctrl+C", editCommand: "copy" },
        { id: "paste", label: "粘贴(&&P)", accelerator: "Ctrl+V", editCommand: "paste" },
        { id: "edit-separator-2", label: "", divider: true },
        { id: "selectAll", label: "全选(&&A)", accelerator: "Ctrl+A", editCommand: "selectAll" },
      ],
    },
    {
      id: "window",
      label: "窗口(&&W)",
      items: [
        {
          id: "closeWindow",
          label: "关闭窗口(&&C)",
          accelerator: "Ctrl+W",
          action: () => void api.windowControl("close"),
        },
      ],
    },
    {
      id: "help",
      label: "帮助(&&H)",
      items: [
        { id: "documentation", label: "使用文档", action: () => void api.openExternal("https://omp.sh/docs") },
        { id: "selfCheck", label: "诊断工具", action: onOpenDiagnostics },
        { id: "resourceMonitor", label: "资源占用", action: onOpenResourceMonitor },
        {
          id: "openLogsFolder",
          label: "打开日志目录(&&L)",
          action: () => {
            if (!logsDir) {
              onToast("error", "日志目录尚未就绪", "打开日志目录失败");
              return;
            }
            void api.openPath(logsDir).then((result) => {
              if (!result.ok) onToast("error", result.error, "打开日志目录失败");
            });
          },
        },
        { id: "helpFeedback", label: "意见反馈", action: onOpenFeedback },
        { id: "openSettings", label: "设置", action: onOpenSettings },
      ],
    },
    {
      id: "about",
      label: "关于(&&A)",
      items: [
        { id: "about", label: "关于 PiBuddy", action: onOpenAbout },
        {
          id: "checkForUpdates",
          label:
            updateState === "checking"
              ? "正在检查更新..."
              : updateState === "available"
                ? "下载更新"
                : "检查更新...",
          disabled: updateState === "checking",
          action: () => void handleUpdateClick(),
        },
        { id: "app-separator", label: "", divider: true },
        { id: "quit", label: "退出 PiBuddy", accelerator: "Alt+F4", action: () => void api.windowControl("quit") },
      ],
    },
  ];

  const activeMenu = menus.find((menu) => menu.id === openMenu) ?? null;

  useEffect(() => {
    if (!openMenu) return;
    const menu = menus.find((entry) => entry.id === openMenu);
    if (!menu) return;
    setFocusedIndex(menu.items.findIndex((item) => !item.divider && !item.disabled));
    dropdownRef.current?.focus();
    // Only re-focus when the open menu changes; menu item data updates must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openMenu]);

  useEffect(() => {
    if (!openMenu && !filterOpen) return;
    const onDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setOpenMenu(null);
      setFocusedIndex(-1);
      capturedFocusRef.current = null;
      setFilterOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpenMenu(null);
      setFocusedIndex(-1);
      capturedFocusRef.current = null;
      setFilterOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [openMenu, filterOpen]);

  useEffect(() => {
    if (!sidebarVisible) setFilterOpen(false);
  }, [sidebarVisible]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Alt" && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        setMnemonicsVisible(true);
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        const target = MENU_MNEMONICS.find((entry) => entry.letter === event.key.toLowerCase());
        if (target) {
          event.preventDefault();
          event.stopPropagation();
          captureEditableFocus();
          setFilterOpen(false);
          setOpenMenu(target.id);
        }
        return;
      }
      if (event.key === "F10" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        menuButtonRefs.current.get("edit")?.focus();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === "Alt") setMnemonicsVisible(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  const openMenuById = (id: MenuId) => {
    captureEditableFocus();
    setFilterOpen(false);
    setOpenMenu(id);
  };

  const cycleMenuButton = (current: MenuId, delta: number, open: boolean) => {
    const ids = menus.map((menu) => menu.id);
    const index = ids.indexOf(current);
    const next = ids[(index + delta + ids.length) % ids.length];
    menuButtonRefs.current.get(next)?.focus();
    if (open) {
      setFilterOpen(false);
      setOpenMenu(next);
    }
  };

  const handleMenuButtonKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, menuId: MenuId) => {
    switch (event.key) {
      case "Enter":
      case " ":
      case "ArrowDown":
        event.preventDefault();
        openMenuById(menuId);
        break;
      case "ArrowLeft":
        event.preventDefault();
        cycleMenuButton(menuId, -1, openMenu !== null);
        break;
      case "ArrowRight":
        event.preventDefault();
        cycleMenuButton(menuId, 1, openMenu !== null);
        break;
      case "Escape":
        event.preventDefault();
        closeMenu(true);
        break;
      default:
        break;
    }
  };

  const handleItemActivate = (item: MenuEntry) => {
    if (item.divider || item.disabled) return;
    if (item.editCommand) {
      const command = item.editCommand;
      setOpenMenu(null);
      setFocusedIndex(-1);
      restoreCapturedFocus();
      void api.editCommand(command).then((result) => {
        if (!result.ok) onToast("error", result.error, "编辑操作失败");
      });
      return;
    }
    setOpenMenu(null);
    setFocusedIndex(-1);
    capturedFocusRef.current = null;
    item.action?.();
  };

  const handleDropdownKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!activeMenu) return;
    const items = activeMenu.items;
    const enabledIndices = items
      .map((item, index) => (!item.divider && !item.disabled ? index : -1))
      .filter((index) => index >= 0);
    if (enabledIndices.length === 0) return;
    const position = enabledIndices.indexOf(focusedIndex);

    switch (event.key) {
      case "ArrowDown": {
        event.preventDefault();
        setFocusedIndex(enabledIndices[(position + 1 + enabledIndices.length) % enabledIndices.length]);
        break;
      }
      case "ArrowUp": {
        event.preventDefault();
        setFocusedIndex(enabledIndices[(position - 1 + enabledIndices.length) % enabledIndices.length]);
        break;
      }
      case "Home": {
        event.preventDefault();
        setFocusedIndex(enabledIndices[0]);
        break;
      }
      case "End": {
        event.preventDefault();
        setFocusedIndex(enabledIndices[enabledIndices.length - 1]);
        break;
      }
      case "Enter":
      case " ": {
        event.preventDefault();
        const item = items[focusedIndex];
        if (item) handleItemActivate(item);
        break;
      }
      case "Escape": {
        event.preventDefault();
        closeMenu(true);
        break;
      }
      case "ArrowLeft": {
        event.preventDefault();
        cycleMenuButton(activeMenu.id, -1, true);
        break;
      }
      case "ArrowRight": {
        event.preventDefault();
        cycleMenuButton(activeMenu.id, 1, true);
        break;
      }
      default: {
        if (event.ctrlKey || event.altKey || event.metaKey || event.key.length !== 1) return;
        const letter = event.key.toLowerCase();
        const match = items.find((item) => !item.divider && !item.disabled && mnemonicOf(item.label) === letter);
        if (match) {
          event.preventDefault();
          handleItemActivate(match);
        }
        break;
      }
    }
  };

  const selectStatus = (value: SessionStatus | null) => {
    onFilterChange({
      ...filter,
      status: value === null ? null : filter.status === value ? null : value,
    });
  };

  const selectDate = (value: SessionFilterDate | null) => {
    onFilterChange({
      ...filter,
      date: value === null ? null : filter.date === value ? null : value,
    });
  };

  return (
    <div className="titlebar" ref={rootRef}>
      <div className="titlebar-left">
        {sidebarVisible ? (
          <>
            <button
              type="button"
              className="titlebar-icon-btn"
              title="收起侧边栏"
              aria-label="收起侧边栏"
              onClick={onToggleSidebar}
            >
              <PanelLeft size={16} />
            </button>
            <button
              type="button"
              className="titlebar-icon-btn"
              title="搜索"
              aria-label="搜索"
              onClick={onOpenSearch}
            >
              <Search size={16} />
            </button>
            <div className="titlebar-filter">
              <button
                type="button"
                className={`titlebar-icon-btn ${filterOpen ? "is-active" : ""}`}
                title="筛选"
                aria-label="筛选"
                aria-expanded={filterOpen}
                onClick={() => {
                  setOpenMenu(null);
                  capturedFocusRef.current = null;
                  setFilterOpen((open) => !open);
                }}
              >
                <Filter size={16} />
                {hasFilter && <span className="titlebar-filter-dot" />}
              </button>
              {filterOpen && (
                <div
                  className="titlebar-filter-popover"
                  role="dialog"
                  aria-label="筛选"
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      setFilterOpen(false);
                    }
                  }}
                >
                  <div className="titlebar-filter-section">
                    <div className="titlebar-filter-title">筛选状态</div>
                    {STATUS_OPTIONS.map((option) => {
                      const selected = filter.status === option.value;
                      return (
                        <button
                          type="button"
                          key={option.value ?? "all-status"}
                          className={`titlebar-filter-option ${selected ? "is-selected" : ""}`}
                          onClick={() => selectStatus(option.value)}
                        >
                          <span>{option.label}</span>
                          {selected && <Check size={14} />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="titlebar-filter-divider" />
                  <div className="titlebar-filter-section">
                    <div className="titlebar-filter-title">筛选时间</div>
                    {DATE_OPTIONS.map((option) => {
                      const selected = filter.date === option.value;
                      return (
                        <button
                          type="button"
                          key={option.value ?? "all-date"}
                          className={`titlebar-filter-option ${selected ? "is-selected" : ""}`}
                          onClick={() => selectDate(option.value)}
                        >
                          <span>{option.label}</span>
                          {selected && <Check size={14} />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="titlebar-filter-divider" />
                  <button
                    type="button"
                    className="titlebar-filter-reset"
                    disabled={!hasFilter}
                    onClick={() => onFilterChange({ status: null, date: null })}
                  >
                    重置筛选条件
                  </button>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className="titlebar-icon-btn"
              title="展开侧边栏"
              aria-label="展开侧边栏"
              onClick={onToggleSidebar}
            >
              <PanelLeftOpen size={16} />
            </button>
            <button
              type="button"
              className="titlebar-icon-btn"
              title="新建任务"
              aria-label="新建任务"
              onClick={onNewTask}
            >
              <SquarePen size={16} />
            </button>
          </>
        )}
      </div>

      <div className={`titlebar-menus ${mnemonicsVisible ? "mnemonics-visible" : ""}`} role="menubar">
        {menus.map((menu) => {
          const open = openMenu === menu.id;
          return (
            <div className="titlebar-menu" key={menu.id}>
              <button
                type="button"
                ref={(element) => {
                  if (element) menuButtonRefs.current.set(menu.id, element);
                  else menuButtonRefs.current.delete(menu.id);
                }}
                className={`titlebar-menu-btn ${open ? "is-open" : ""}`}
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open}
                onMouseDown={(event) => {
                  captureEditableFocus();
                  event.preventDefault();
                }}
                onClick={() => {
                  if (open) closeMenu(true);
                  else openMenuById(menu.id);
                }}
                onMouseEnter={() => {
                  if (openMenu && openMenu !== menu.id) {
                    setFilterOpen(false);
                    setOpenMenu(menu.id);
                  }
                }}
                onKeyDown={(event) => handleMenuButtonKeyDown(event, menu.id)}
              >
                {formatMenuLabel(menu.label)}
              </button>
              {open && (
                <div
                  className="titlebar-dropdown"
                  role="menu"
                  tabIndex={-1}
                  ref={dropdownRef}
                  onKeyDown={handleDropdownKeyDown}
                >
                  {menu.items.map((item, index) =>
                    item.divider ? (
                      <div className="titlebar-dropdown-divider" key={item.id} role="separator" />
                    ) : (
                      <button
                        type="button"
                        key={item.id}
                        role="menuitem"
                        disabled={item.disabled}
                        tabIndex={-1}
                        className={`titlebar-dropdown-item ${
                          focusedIndex === index ? "is-focused" : ""
                        }`}
                        onMouseDown={(event) => event.preventDefault()}
                        onMouseEnter={() => {
                          if (!item.disabled) setFocusedIndex(index);
                        }}
                        onClick={() => handleItemActivate(item)}
                      >
                        <span className="titlebar-dropdown-label">{formatMenuLabel(item.label)}</span>
                        {item.accelerator && (
                          <span className="titlebar-dropdown-keybinding">{item.accelerator}</span>
                        )}
                      </button>
                    ),
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="titlebar-drag" />
    </div>
  );
}
