import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Check, ChevronRight, Filter, Menu, PanelLeft, PanelLeftOpen, Search, SquarePen } from "lucide-react";
import { api } from "../bridge";
import type {
  EditCommand,
  SessionFilterDate,
  SessionFilterState,
  SessionStatus,
  Toast,
} from "../types";
import { t } from "../lib/i18n";
import { IS_MAC, MODIFIER_SYMBOL } from "../lib/platform";

interface TitleBarProps {
  sidebarVisible: boolean;
  filter: SessionFilterState;
  logsDir: string;
  onToggleSidebar: () => void;
  onNewTask: () => void;
  onOpenSearch: () => void;
  onOpenAbout: () => void;
  onOpenUpdate: () => void;
  onOpenSettings: () => void;
  onOpenSetupWizard?: () => void;
  onOpenDiagnostics: () => void;
  onOpenResourceMonitor: () => void;
  onOpenFeedback: () => void;
  onFilterChange: (next: SessionFilterState) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

type MenuId = "edit" | "window" | "help" | "settings" | "about";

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
  action?: () => void;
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
  { id: "settings", letter: "s" },
  { id: "about", letter: "a" },
];

const STATUS_OPTIONS: Array<{ value: SessionStatus | null; label: string }> = [
  { value: null, label: t("全部状态") },
  { value: "working", label: t("进行中") },
  { value: "completed", label: t("已完成") },
  { value: "failed", label: t("失败") },
  { value: "pending", label: t("待处理") },
  { value: "planning", label: t("规划中") },
];

const DATE_OPTIONS: Array<{ value: SessionFilterDate | null; label: string }> = [
  { value: null, label: t("全部时间") },
  { value: "Today", label: t("今天") },
  { value: "Last 7 days", label: t("最近 7 天") },
  { value: "Last 30 days", label: t("最近 30 天") },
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
  onOpenUpdate,
  onOpenSettings,
  onOpenSetupWizard,
  onOpenDiagnostics,
  onOpenResourceMonitor,
  onOpenFeedback,
  onFilterChange,
  onToast,
}: TitleBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openSubmenu, setOpenSubmenu] = useState<MenuId | null>(null);
  const [menuFocusIndex, setMenuFocusIndex] = useState(-1);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const [filterOpen, setFilterOpen] = useState(false);
  const [mnemonicsVisible, setMnemonicsVisible] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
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
    setMenuOpen(false);
    setOpenSubmenu(null);
    setMenuFocusIndex(-1);
    setFocusedIndex(-1);
    if (restoreFocus) restoreCapturedFocus();
    else capturedFocusRef.current = null;
  };

  const menus: MenuDefinition[] = [
    {
      id: "edit",
      label: t("编辑(&&E)"),
      items: [
        { id: "undo", label: t("撤销(&&U)"), accelerator: `${MODIFIER_SYMBOL}Z`, editCommand: "undo" },
        { id: "redo", label: t("重做(&&R)"), accelerator: IS_MAC ? `${MODIFIER_SYMBOL}Shift+Z` : "Ctrl+Y", editCommand: "redo" },
        { id: "edit-separator-1", label: "", divider: true },
        { id: "cut", label: t("剪切(&&T)"), accelerator: `${MODIFIER_SYMBOL}X`, editCommand: "cut" },
        { id: "copy", label: t("复制(&&C)"), accelerator: `${MODIFIER_SYMBOL}C`, editCommand: "copy" },
        { id: "paste", label: t("粘贴(&&P)"), accelerator: `${MODIFIER_SYMBOL}V`, editCommand: "paste" },
        { id: "edit-separator-2", label: "", divider: true },
        { id: "selectAll", label: t("全选(&&A)"), accelerator: `${MODIFIER_SYMBOL}A`, editCommand: "selectAll" },
      ],
    },
    {
      id: "window",
      label: t("窗口(&&W)"),
      items: [
        {
          id: "closeWindow",
          label: t("关闭窗口(&&C)"),
          accelerator: `${MODIFIER_SYMBOL}W`,
          action: () => void api.windowControl("close"),
        },
      ],
    },
    {
      id: "help",
      label: t("帮助(&&H)"),
      items: [
        { id: "documentation", label: t("使用文档"), action: () => void api.openExternal("https://omp.sh/docs") },
        { id: "selfCheck", label: t("诊断工具"), action: onOpenDiagnostics },
        { id: "resourceMonitor", label: t("资源占用"), action: onOpenResourceMonitor },
        {
          id: "openLogsFolder",
          label: t("打开日志目录(&&L)"),
          action: () => {
            if (!logsDir) {
              onToast("error", t("日志目录尚未就绪"), t("打开日志目录失败"));
              return;
            }
            void api.openPath(logsDir).then((result) => {
              if (!result.ok) onToast("error", result.error, t("打开日志目录失败"));
            });
          },
        },
        { id: "helpFeedback", label: t("意见反馈"), action: onOpenFeedback },
      ],
    },
    {
      id: "settings",
      label: t("设置(&&S)"),
      items: [
        ...(onOpenSetupWizard
          ? [{ id: "setupWizard", label: t("设置向导"), action: onOpenSetupWizard }]
          : []),
        { id: "openSettings", label: t("设置"), action: onOpenSettings },
      ],
    },
    {
      id: "about",
      label: t("关于(&&A)"),
      items: [
        { id: "about", label: t("关于 OmpBuddy"), action: onOpenAbout },
        { id: "checkUpdate", label: t("检查更新"), action: onOpenUpdate },
        { id: "app-separator", label: "", divider: true },
        {
          id: "quit",
          label: t("退出 OmpBuddy"),
          accelerator: IS_MAC ? `${MODIFIER_SYMBOL}Q` : "Alt+F4",
          action: () => void api.windowControl("quit"),
        },
      ],
    },
  ];

  useEffect(() => {
    if (!menuOpen) return;
    if (!openSubmenu) {
      panelRef.current?.focus();
      return;
    }
    const menu = menus.find((entry) => entry.id === openSubmenu);
    if (!menu) return;
    setFocusedIndex(menu.items.findIndex((item) => !item.divider && !item.disabled));
    submenuRef.current?.focus();
    // Only re-focus when the open menu changes; menu item data updates must not steal focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen, openSubmenu]);

  useEffect(() => {
    if (!menuOpen && !filterOpen) return;
    const onDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return;
      setMenuOpen(false);
      setOpenSubmenu(null);
      setMenuFocusIndex(-1);
      setFocusedIndex(-1);
      capturedFocusRef.current = null;
      setFilterOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      setOpenSubmenu(null);
      setMenuFocusIndex(-1);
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
  }, [menuOpen, filterOpen]);

  useEffect(() => {
    if (!sidebarVisible) setFilterOpen(false);
  }, [sidebarVisible]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as Element | null;
      if (target && typeof target.closest === "function" && target.closest(".xterm")) return;
      if (event.key === "Alt" && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        setMnemonicsVisible(true);
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey) {
        const target = MENU_MNEMONICS.find((entry) => entry.letter === event.key.toLowerCase());
        if (target) {
          event.preventDefault();
          event.stopPropagation();
          const menu = menus.find((entry) => entry.id === target.id);
          const action = menu?.action ??
            (menu?.id === "settings" ? menu.items.find((entry) => entry.id === "openSettings")?.action : undefined);
          if (action) {
            setMenuOpen(false);
            setOpenSubmenu(null);
            setMenuFocusIndex(-1);
            setFocusedIndex(-1);
            capturedFocusRef.current = null;
            action();
          } else {
            openPanel(target.id);
          }
        }
        return;
      }
      if (event.key === "F10" && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        event.preventDefault();
        menuButtonRef.current?.focus();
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

  const openPanel = (submenuId?: MenuId, keyboard = false) => {
    captureEditableFocus();
    setFilterOpen(false);
    setMenuOpen(true);
    if (submenuId) {
      setMenuFocusIndex(menus.findIndex((menu) => menu.id === submenuId));
      setOpenSubmenu(submenuId);
    } else {
      setMenuFocusIndex(keyboard ? 0 : -1);
      setOpenSubmenu(null);
    }
  };

  const openSubmenuById = (id: MenuId) => {
    setMenuFocusIndex(menus.findIndex((menu) => menu.id === id));
    setOpenSubmenu(id);
  };

  const cycleSubmenu = (current: MenuId, delta: number) => {
    const entries = menus.filter((menu) => !menu.action);
    const ids = entries.map((menu) => menu.id);
    const index = ids.indexOf(current);
    const nextIndex = (index + delta + ids.length) % ids.length;
    setMenuFocusIndex(menus.findIndex((menu) => menu.id === ids[nextIndex]));
    setOpenSubmenu(ids[nextIndex]);
  };

  const handleMenuButtonKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    switch (event.key) {
      case "Enter":
      case " ":
      case "ArrowDown":
        event.preventDefault();
        openPanel(undefined, true);
        break;
      case "Escape":
        event.preventDefault();
        closeMenu(true);
        break;
      default:
        break;
    }
  };

  const handlePanelKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    const count = menus.length;
    const position = menuFocusIndex;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setMenuFocusIndex(position < 0 ? 0 : (position + 1) % count);
        break;
      case "ArrowUp":
        event.preventDefault();
        setMenuFocusIndex(position < 0 ? count - 1 : (position - 1 + count) % count);
        break;
      case "Home":
        event.preventDefault();
        setMenuFocusIndex(0);
        break;
      case "End":
        event.preventDefault();
        setMenuFocusIndex(count - 1);
        break;
      case "Enter":
      case " ":
      case "ArrowRight": {
        event.preventDefault();
        const menu = menus[position];
        if (!menu) break;
        if (menu.action) handleItemActivate({ id: menu.id, label: menu.label, action: menu.action });
        else openSubmenuById(menu.id);
        break;
      }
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
      setMenuOpen(false);
      setOpenSubmenu(null);
      setMenuFocusIndex(-1);
      setFocusedIndex(-1);
      restoreCapturedFocus();
      void api.editCommand(command).then((result) => {
        if (!result.ok) onToast("error", result.error, t("编辑操作失败"));
      });
      return;
    }
    setMenuOpen(false);
    setOpenSubmenu(null);
    setMenuFocusIndex(-1);
    setFocusedIndex(-1);
    capturedFocusRef.current = null;
    item.action?.();
  };

  const handleSubmenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || !openSubmenu) return;
    const activeMenu = menus.find((menu) => menu.id === openSubmenu);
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
        setOpenSubmenu(null);
        break;
      }
      case "ArrowRight": {
        event.preventDefault();
        cycleSubmenu(activeMenu.id, 1);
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
        <div className="titlebar-menu-wrap">
          <button
            type="button"
            ref={menuButtonRef}
            className={`titlebar-icon-btn ${menuOpen ? "is-active" : ""}`}
            title={t("菜单")}
            aria-label={t("菜单")}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onMouseDown={(event) => {
              captureEditableFocus();
              event.preventDefault();
            }}
            onClick={() => {
              if (menuOpen) closeMenu(true);
              else openPanel();
            }}
            onKeyDown={handleMenuButtonKeyDown}
          >
            <Menu size={16} />
          </button>
          {menuOpen && (
            <div
              className={`titlebar-menu-panel ${mnemonicsVisible ? "mnemonics-visible" : ""}`}
              role="menu"
              tabIndex={-1}
              ref={panelRef}
              onKeyDown={handlePanelKeyDown}
            >
              <div className="titlebar-menu-heading">OmpBuddy</div>
              {menus.map((menu, menuIndex) => {
                const open = !menu.action && openSubmenu === menu.id;
                return (
                  <div className="titlebar-menu-entry" key={menu.id}>
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup={menu.action ? undefined : "menu"}
                      aria-expanded={menu.action ? undefined : open}
                      tabIndex={-1}
                      className={`titlebar-menu-row${open ? " is-open" : ""}${
                        menuFocusIndex === menuIndex ? " is-focused" : ""
                      }`}
                      onMouseDown={(event) => event.preventDefault()}
                      onMouseEnter={() => {
                        if (menu.action) {
                          if (openSubmenu !== null) setOpenSubmenu(null);
                          setMenuFocusIndex(menuIndex);
                          return;
                        }
                        if (openSubmenu !== menu.id) openSubmenuById(menu.id);
                      }}
                      onClick={() => {
                        if (menu.action) {
                          handleItemActivate({ id: menu.id, label: menu.label, action: menu.action });
                        } else {
                          openSubmenuById(menu.id);
                        }
                      }}
                    >
                      <span className="titlebar-menu-row-label">{formatMenuLabel(menu.label)}</span>
                      {!menu.action && <ChevronRight size={14} />}
                    </button>
                    {!menu.action && open && (
                      <div
                        className="titlebar-dropdown"
                        role="menu"
                        tabIndex={-1}
                        ref={submenuRef}
                        onKeyDown={handleSubmenuKeyDown}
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
          )}
        </div>
        {sidebarVisible ? (
          <>
            <button
              type="button"
              className="titlebar-icon-btn"
              title={t("收起侧边栏")}
              aria-label={t("收起侧边栏")}
              onClick={onToggleSidebar}
            >
              <PanelLeft size={16} />
            </button>
            <button
              type="button"
              className="titlebar-icon-btn"
              title={`${t("搜索")} (${MODIFIER_SYMBOL}K)`}
              aria-label={t("搜索")}
              onClick={onOpenSearch}
            >
              <Search size={16} />
            </button>
            <div className="titlebar-filter">
              <button
                type="button"
                className={`titlebar-icon-btn ${filterOpen ? "is-active" : ""}`}
                title={t("筛选")}
                aria-label={t("筛选")}
                aria-expanded={filterOpen}
                onClick={() => {
                  setMenuOpen(false);
                  setOpenSubmenu(null);
                  setMenuFocusIndex(-1);
                  setFocusedIndex(-1);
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
                  aria-label={t("筛选")}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      event.stopPropagation();
                      setFilterOpen(false);
                    }
                  }}
                >
                  <div className="titlebar-filter-section">
                    <div className="titlebar-filter-title">{t("筛选状态")}</div>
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
                    <div className="titlebar-filter-title">{t("筛选时间")}</div>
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
                    {t("重置筛选条件")}</button>
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              className="titlebar-icon-btn"
              title={t("展开侧边栏")}
              aria-label={t("展开侧边栏")}
              onClick={onToggleSidebar}
            >
              <PanelLeftOpen size={16} />
            </button>
            <button
              type="button"
              className="titlebar-icon-btn"
              title={t("新建任务")}
              aria-label={t("新建任务")}
              onClick={onNewTask}
            >
              <SquarePen size={16} />
            </button>
          </>
        )}
      </div>
      <div className="titlebar-drag" />
    </div>
  );
}
