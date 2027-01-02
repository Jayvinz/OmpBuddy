import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  Archive,
  Check,
  ChevronDown,
  Clock,
  ChevronRight,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  GitFork,
  ListChecks,
  Loader2,
  MessageSquarePlus,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Shield,
  ShieldCheck,
  Sparkles,
  SquarePen,
  Trash2,
} from "lucide-react";
import { api } from "../bridge";
import { Logo } from "./Logo";
import type { AppInfo, PinnedItem, SessionFilterState, SessionInfo, Settings, Toast, WorkspaceTrust } from "../types";
import { formatRelative } from "../lib/messages";
import { baseName, groupLabel, groupWorkspaces as listGroupWorkspaces, normalizePath, samePath } from "../lib/workspaces";
import { isRestricted } from "../lib/workspaceTrust";
import { effectiveZoom, placeMenu, placeSubmenu } from "../lib/menu";
import { archivedSessions, filterVisibleSessions } from "../lib/sessionArchive";
import { t } from "../lib/i18n";

export type ViewMode = "chat" | "skills" | "automations" | "archived";

const GROUP_PREVIEW_COUNT = 5;
const SUBMENU_CLOSE_DELAY = 160;

interface SidebarProps {
  appInfo: AppInfo | null;
  settings: Settings | null;
  sessions: SessionInfo[];
  currentFile?: string;
  activeWorkspace: string;
  view: ViewMode;
  automationWaitingCount: number;
  isNewTask: boolean;
  running: boolean;
  filter: SessionFilterState;
  expandWorkspaceToken?: { workspace: string; nonce: number } | null;
  onNewTask: (workspace?: string) => void;
  onOpenSession: (session: SessionInfo) => void;
  onAddWorkspace: () => void;
  onOpenCreateGroup: () => void;
  onOpenRenameGroup: (workspace: string) => void;
  onRemoveWorkspace: (workspace: string) => Promise<void> | void;
  onSetWorkspaceTrust: (workspace: string, trust: WorkspaceTrust) => Promise<void> | void;
  onRenameSession: (session: SessionInfo, title: string) => Promise<void> | void;
  onDeleteSessions: (sessions: SessionInfo[]) => Promise<void> | void;
  onArchiveSessions: (sessions: SessionInfo[], archived: boolean) => Promise<void> | void;
  onMoveSession: (session: SessionInfo, groupCwd: string | null) => Promise<void> | void;
  onSavePreferences: (patch: Partial<Settings>) => Promise<void> | void;
  onSelectWorkspace: (workspace: string) => void;
  onSetView: (view: ViewMode) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

type MenuPayload =
  | { kind: "group"; key: string; workspace: string; label: string }
  | { kind: "session"; key: string; scope: string; session: SessionInfo }
  | { kind: "group-sort"; key: string }
  | { kind: "batch-move"; key: string };

type MenuState = MenuPayload & { left: number; top: number; bottom: number; above?: boolean };

type ConfirmState =
  | { kind: "group"; workspace: string; label: string; count: number }
  | { kind: "trust"; workspace: string; label: string; next: WorkspaceTrust }
  | { kind: "session"; session: SessionInfo; running: boolean }
  | { kind: "batch"; sessions: SessionInfo[] };

export function Sidebar({
  appInfo,
  settings,
  sessions,
  currentFile,
  activeWorkspace,
  view,
  automationWaitingCount,
  isNewTask,
  running,
  filter,
  expandWorkspaceToken,
  onNewTask,
  onOpenSession,
  onAddWorkspace,
  onOpenCreateGroup,
  onOpenRenameGroup,
  onRemoveWorkspace,
  onSetWorkspaceTrust,
  onRenameSession,
  onDeleteSessions,
  onArchiveSessions,
  onMoveSession,
  onSavePreferences,
  onSelectWorkspace,
  onSetView,
  onToast,
}: SidebarProps) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
  useEffect(() => {
    if (!expandWorkspaceToken) return;
    const key = normalizePath(expandWorkspaceToken.workspace);
    setCollapsed((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
    setExpandedGroups((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  }, [expandWorkspaceToken]);
  const [pinnedCollapsed, setPinnedCollapsed] = useState(false);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [menuPane, setMenuPane] = useState<"main" | "move">("main");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [renaming, setRenaming] = useState<{ file: string; scope: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [batchMode, setBatchMode] = useState(false);
  const [batchSelected, setBatchSelected] = useState<Record<string, true>>({});
  const [draggedSession, setDraggedSession] = useState<SessionInfo | null>(null);
  const [draggedPinnedIndex, setDraggedPinnedIndex] = useState<number | null>(null);
  const [draggedGroup, setDraggedGroup] = useState<string | null>(null);
  const [dropPinnedIndex, setDropPinnedIndex] = useState<number | null>(null);
  const [dropGroup, setDropGroup] = useState<{ key: string; position: "before" | "after" } | null>(null);
  const [sessionDropTarget, setSessionDropTarget] = useState<string | null>(null);
  const cancelRenameRef = useRef(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const moveItemRef = useRef<HTMLButtonElement>(null);
  const submenuCloseTimerRef = useRef<number | null>(null);
  const cancelSubmenuClose = () => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
  };
  const scheduleSubmenuClose = () => {
    cancelSubmenuClose();
    submenuCloseTimerRef.current = window.setTimeout(() => {
      submenuCloseTimerRef.current = null;
      setMenuPane("main");
    }, SUBMENU_CLOSE_DELAY);
  };

  useEffect(() => {
    if (!activeWorkspace) return;
    const key = normalizePath(activeWorkspace);
    setCollapsed((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
  }, [activeWorkspace]);

  useEffect(() => {
    if (!renaming) return;
    const frame = requestAnimationFrame(() => {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [renaming]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (event: MouseEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      if (submenuRef.current?.contains(event.target as Node)) return;
      if ((event.target as Element | null)?.closest?.("[data-sidebar-menu-trigger]")) return;
      setMenu(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenu(null);
    };
    const close = () => setMenu(null);
    window.addEventListener("mousedown", onDown, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("mousedown", onDown, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      cancelSubmenuClose();
    };
  }, [menu]);

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    if (!el) return;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const zoom = effectiveZoom(el);
    const pos = placeMenu(menu, el.getBoundingClientRect(), viewport, zoom);
    el.style.left = `${pos.left}px`;
    el.style.top = `${pos.top}px`;

    const sub = submenuRef.current;
    const item = moveItemRef.current;
    if (!sub || !item || menu.kind !== "session" || menuPane !== "move") return;
    const subPos = placeSubmenu(
      el.getBoundingClientRect(),
      item.getBoundingClientRect(),
      sub.getBoundingClientRect(),
      viewport,
      zoom,
    );
    sub.style.left = `${subPos.left}px`;
    sub.style.top = `${subPos.top}px`;
  }, [menu, menuPane]);

  useEffect(() => {
    if (!confirm) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !confirmBusy) setConfirm(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, confirmBusy]);

  const hasActiveFilter = filter.status !== null || filter.date !== null;
  const visibleSessions = useMemo(() => filterVisibleSessions(sessions), [sessions]);
  const archivedCount = useMemo(() => archivedSessions(sessions).length, [sessions]);
  const statusDateFilteredSessions = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const minUpdatedAt =
      filter.date === "Today"
        ? startOfToday.getTime()
        : filter.date === "Last 7 days"
          ? now - 7 * 24 * 60 * 60 * 1000
          : filter.date === "Last 30 days"
            ? now - 30 * 24 * 60 * 60 * 1000
            : 0;
    return visibleSessions.filter((session) => {
      if (filter.status && session.status !== filter.status) return false;
      if (minUpdatedAt > 0 && session.updatedAt < minUpdatedAt) return false;
      return true;
    });
  }, [visibleSessions, filter]);
  const workspaces = settings?.workspaces ?? [];
  // The default workspace is implicit: its tasks render as flat (first-level) rows, never as a group.
  const groupWorkspaces = useMemo(() => listGroupWorkspaces(settings), [settings]);
  const workspaceKeys = useMemo(() => new Set(groupWorkspaces.map((ws) => normalizePath(ws))), [groupWorkspaces]);
  const ungroupedSessions = useMemo(
    () => statusDateFilteredSessions.filter((s) => !s.groupCwd || !workspaceKeys.has(normalizePath(s.groupCwd))),
    [statusDateFilteredSessions, workspaceKeys],
  );
  const recent = useMemo(() => ungroupedSessions.slice(0, 5), [ungroupedSessions]);
  const pinnedItems = settings?.pinnedItems ?? [];
  const groupSortMode = settings?.groupSortMode ?? "updatedAt";

  const sessionsByWorkspace = useMemo(() => {
    const map = new Map<string, SessionInfo[]>();
    for (const ws of groupWorkspaces) map.set(normalizePath(ws), []);
    for (const s of statusDateFilteredSessions) {
      const groupKey = s.groupCwd ? normalizePath(s.groupCwd) : "";
      if (!groupKey || !map.has(groupKey)) continue;
      map.get(groupKey)!.push(s);
    }
    for (const list of map.values()) list.sort((a, b) => b.updatedAt - a.updatedAt);
    return map;
  }, [groupWorkspaces, statusDateFilteredSessions]);

  const orderedWorkspaces = useMemo(() => {
    const wsIndex = new Map(groupWorkspaces.map((ws, index) => [normalizePath(ws), index]));
    const manual = settings?.groupOrder ?? [];
    const manualIndex = new Map<string, number>();
    manual.forEach((ws, index) => {
      const key = normalizePath(ws);
      if (!manualIndex.has(key)) manualIndex.set(key, index);
    });
    const groupLatest = new Map<string, number>();
    if (groupSortMode === "updatedAt") {
      for (const session of statusDateFilteredSessions) {
        if (!session.groupCwd) continue;
        const key = normalizePath(session.groupCwd);
        groupLatest.set(key, Math.max(groupLatest.get(key) ?? 0, session.updatedAt));
      }
    }
    const next = [...groupWorkspaces];
    next.sort((a, b) => {
      const ak = normalizePath(a);
      const bk = normalizePath(b);
      if (groupSortMode === "manual") {
        const ai = manualIndex.get(ak) ?? manual.length + (wsIndex.get(ak) ?? 0);
        const bi = manualIndex.get(bk) ?? manual.length + (wsIndex.get(bk) ?? 0);
        return ai - bi;
      }
      const diff = (groupLatest.get(bk) ?? 0) - (groupLatest.get(ak) ?? 0);
      if (diff !== 0) return diff;
      return (wsIndex.get(ak) ?? 0) - (wsIndex.get(bk) ?? 0);
    });
    return next;
  }, [groupWorkspaces, groupSortMode, statusDateFilteredSessions, settings?.groupOrder]);

  const pinnedGroupKeys = useMemo(
    () => new Set(pinnedItems.filter((item) => item.kind === "group").map((item) => normalizePath(item.id))),
    [pinnedItems],
  );

  const visibleWorkspaces = hasActiveFilter
    ? orderedWorkspaces.filter((ws) => (sessionsByWorkspace.get(normalizePath(ws)) ?? []).length > 0)
    : orderedWorkspaces;
  const unpinnedVisibleWorkspaces = visibleWorkspaces.filter(
    (ws) => !pinnedGroupKeys.has(normalizePath(ws)),
  );

  const sessionById = useMemo(() => new Map(statusDateFilteredSessions.map((s) => [s.id, s])), [statusDateFilteredSessions]);
  const pinnedEntries = useMemo(() => {
    const result: Array<
      | { kind: "group"; token: string; workspace: string; index: number }
      | { kind: "session"; token: string; session: SessionInfo; index: number }
    > = [];
    pinnedItems.forEach((item, index) => {
      if (item.kind === "group") {
        const workspace = groupWorkspaces.find((ws) => samePath(ws, item.id));
        if (!workspace) return;
        const key = normalizePath(workspace);
        if (hasActiveFilter && (sessionsByWorkspace.get(key) ?? []).length === 0) return;
        result.push({ kind: "group", token: `group:${normalizePath(workspace)}`, workspace, index });
      } else {
        const session = sessionById.get(item.id);
        if (!session) return;
        result.push({ kind: "session", token: `session:${session.id}`, session, index });
      }
    });
    return result;
  }, [pinnedItems, groupWorkspaces, hasActiveFilter, sessionsByWorkspace, sessionById]);

  const isSessionRunning = (session: SessionInfo) => running && samePath(session.file, currentFile);
  const isSessionArchivable = (session: SessionInfo) =>
    session.status !== "working" && !isSessionRunning(session);
  const selectableSessions = useMemo(
    () => statusDateFilteredSessions.filter((s) => !(running && samePath(s.file, currentFile))),
    [statusDateFilteredSessions, running, currentFile],
  );
  const selectedSessions = useMemo(
    () => statusDateFilteredSessions.filter((s) => batchSelected[s.id]),
    [statusDateFilteredSessions, batchSelected],
  );
  const allSelectableSelected =
    selectableSessions.length > 0 && selectableSessions.every((s) => !!batchSelected[s.id]);
  const allSelectedPinned =
    selectedSessions.length > 0 &&
    selectedSessions.every((s) => pinnedItems.some((item) => item.kind === "session" && item.id === s.id));

  const navItems: Array<{ id: ViewMode | "new"; label: string; icon: ReactNode; badge?: string; action: () => void }> = [
    { id: "new", label: t("新建任务"), icon: <SquarePen size={16} />, action: () => onNewTask(activeWorkspace) },
    { id: "skills", label: t("能力中心"), icon: <Sparkles size={16} />, action: () => onSetView("skills") },
    {
      id: "automations",
      label: t("自动化"),
      icon: <Clock size={16} />,
      badge: automationWaitingCount > 0 ? String(automationWaitingCount) : undefined,
      action: () => onSetView("automations"),
    },
    {
      id: "archived",
      label: t("已归档"),
      icon: <Archive size={16} />,
      badge: archivedCount > 0 ? String(archivedCount) : undefined,
      action: () => onSetView("archived"),
    },
  ];

  const clearDragState = () => {
    setDraggedSession(null);
    setDraggedPinnedIndex(null);
    setDraggedGroup(null);
    setDropPinnedIndex(null);
    setDropGroup(null);
    setSessionDropTarget(null);
  };

  const exitBatchMode = () => {
    setBatchMode(false);
    setBatchSelected({});
    setSessionDropTarget(null);
  };

  const openMenuAt = (payload: MenuPayload, anchor: Omit<MenuState, keyof MenuPayload>, toggle = false) => {
    const next: MenuState = { ...payload, ...anchor };
    setMenuPane("main");
    setMenu((prev) => (toggle && prev?.kind === payload.kind && prev.key === payload.key ? null : next));
  };

  const openGroupMenuFromButton = (event: ReactMouseEvent<HTMLElement>, workspace: string, label: string) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    openMenuAt(
      { kind: "group", key: normalizePath(workspace), workspace, label },
      { left: rect.left, top: rect.top, bottom: rect.bottom },
      true,
    );
  };

  const openGroupMenuFromContext = (event: ReactMouseEvent<HTMLElement>, workspace: string, label: string) => {
    event.preventDefault();
    event.stopPropagation();
    openMenuAt(
      { kind: "group", key: normalizePath(workspace), workspace, label },
      { left: event.clientX, top: event.clientY, bottom: event.clientY },
    );
  };

  const openSessionMenuFromButton = (event: ReactMouseEvent<HTMLElement>, session: SessionInfo, scope: string) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    openMenuAt(
      { kind: "session", key: `${scope}:${normalizePath(session.file)}`, scope, session },
      { left: rect.left, top: rect.top, bottom: rect.bottom },
      true,
    );
  };

  const openSessionMenuFromContext = (event: ReactMouseEvent<HTMLElement>, session: SessionInfo, scope: string) => {
    event.preventDefault();
    event.stopPropagation();
    openMenuAt(
      { kind: "session", key: `${scope}:${normalizePath(session.file)}`, scope, session },
      { left: event.clientX, top: event.clientY, bottom: event.clientY },
    );
  };

  const openGroupSortMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    // WorkBuddy anchors the section-header menu at bottom-start with a 16px left shift.
    openMenuAt(
      { kind: "group-sort", key: "group-sort" },
      { left: rect.left - 16, top: rect.top, bottom: rect.bottom },
      true,
    );
  };

  const openBatchMoveMenu = (event: ReactMouseEvent<HTMLElement>) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    openMenuAt({ kind: "batch-move", key: "batch-move" }, { left: rect.left, top: rect.top, bottom: rect.top, above: true }, true);
  };

  const savePinnedItems = (next: PinnedItem[]) => {
    void Promise.resolve(onSavePreferences({ pinnedItems: next })).catch(() => undefined);
  };

  const isPinnedSession = (session: SessionInfo) =>
    pinnedItems.some((item) => item.kind === "session" && item.id === session.id);

  const isPinnedGroup = (workspace: string) =>
    pinnedItems.some((item) => item.kind === "group" && samePath(item.id, workspace));

  const togglePinnedSession = (session: SessionInfo) => {
    const next: PinnedItem[] = isPinnedSession(session)
      ? pinnedItems.filter((item) => !(item.kind === "session" && item.id === session.id))
      : [...pinnedItems, { kind: "session", id: session.id }];
    savePinnedItems(next);
  };

  const togglePinnedGroup = (workspace: string) => {
    const next: PinnedItem[] = isPinnedGroup(workspace)
      ? pinnedItems.filter((item) => !(item.kind === "group" && samePath(item.id, workspace)))
      : [...pinnedItems, { kind: "group", id: workspace }];
    savePinnedItems(next);
  };

  const reorderPinned = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= pinnedItems.length || to >= pinnedItems.length) return;
    const next = [...pinnedItems];
    const [moved] = next.splice(from, 1);
    if (!moved) return;
    next.splice(to, 0, moved);
    savePinnedItems(next);
  };

  const reorderGroup = (fromWorkspace: string, toWorkspace: string, position: "before" | "after") => {
    if (samePath(fromWorkspace, toWorkspace)) return;
    const base = [...orderedWorkspaces];
    const fromIndex = base.findIndex((ws) => samePath(ws, fromWorkspace));
    if (fromIndex < 0) return;
    const [moved] = base.splice(fromIndex, 1);
    if (!moved) return;
    const targetIndex = base.findIndex((ws) => samePath(ws, toWorkspace));
    if (targetIndex < 0) return;
    const insertAt = position === "after" ? targetIndex + 1 : targetIndex;
    base.splice(insertAt, 0, moved);
    void Promise.resolve(onSavePreferences({ groupOrder: base })).catch(() => undefined);
  };

  const moveSessionsTo = async (targets: SessionInfo[], groupCwd: string | null) => {
    if (targets.length === 0) return;
    try {
      for (const session of targets) await onMoveSession(session, groupCwd);
      if (batchMode) setBatchSelected({});
    } catch {
      /* App already surfaced the failure through a toast */
    }
  };

  const moveSessionSingle = (session: SessionInfo, groupCwd: string | null) => {
    const grouped = !!session.groupCwd && workspaceKeys.has(normalizePath(session.groupCwd));
    if (groupCwd === null ? !grouped : samePath(session.groupCwd, groupCwd)) return;
    void moveSessionsTo([session], groupCwd);
  };

  const toggleBatchSelection = (session: SessionInfo) => {
    if (isSessionRunning(session)) return;
    setBatchSelected((prev) => {
      const next = { ...prev };
      if (next[session.id]) delete next[session.id];
      else next[session.id] = true;
      return next;
    });
  };

  const toggleSelectAll = () => {
    const ids = selectableSessions.map((s) => s.id);
    if (ids.length === 0) return;
    if (allSelectableSelected) {
      setBatchSelected({});
      return;
    }
    setBatchSelected(Object.fromEntries(ids.map((id) => [id, true])));
  };

  const archiveSelected = () => {
    if (selectedSessions.length === 0) return;
    const targets = selectedSessions;
    void Promise.resolve(onArchiveSessions(targets, true))
      .then(() => exitBatchMode())
      .catch(() => undefined);
  };

  const batchTogglePin = () => {
    if (selectedSessions.length === 0) return;
    const selectedIds = new Set(selectedSessions.map((s) => s.id));
    let next: PinnedItem[];
    if (allSelectedPinned) {
      next = pinnedItems.filter((item) => !(item.kind === "session" && selectedIds.has(item.id)));
    } else {
      next = [...pinnedItems];
      for (const session of selectedSessions) {
        if (!next.some((item) => item.kind === "session" && item.id === session.id)) {
          next.push({ kind: "session", id: session.id });
        }
      }
    }
    savePinnedItems(next);
  };

  const handlePinnedDragOver = (event: ReactDragEvent<HTMLDivElement>, index: number) => {
    if (draggedPinnedIndex === null) return;
    event.preventDefault();
    event.stopPropagation();
    setDropPinnedIndex(index);
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  };

  const handlePinnedDrop = (event: ReactDragEvent<HTMLDivElement>, index: number) => {
    if (draggedPinnedIndex === null) return;
    event.preventDefault();
    event.stopPropagation();
    const from = draggedPinnedIndex;
    clearDragState();
    reorderPinned(from, index);
  };

  const handleGroupDragOver = (event: ReactDragEvent<HTMLDivElement>, workspace: string, inPinned: boolean) => {
    if (draggedPinnedIndex !== null) return;
    const key = normalizePath(workspace);
    if (draggedGroup) {
      if (inPinned || groupSortMode !== "manual") return;
      event.preventDefault();
      event.stopPropagation();
      const rect = event.currentTarget.getBoundingClientRect();
      const position = event.clientY < rect.top + rect.height / 2 ? "before" : "after";
      setDropGroup({ key, position });
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      return;
    }
    if (draggedSession) {
      event.preventDefault();
      event.stopPropagation();
      setSessionDropTarget(key);
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    }
  };

  const handleGroupDrop = (event: ReactDragEvent<HTMLDivElement>, workspace: string, inPinned: boolean) => {
    if (draggedPinnedIndex !== null) return;
    if (draggedGroup) {
      if (inPinned || groupSortMode !== "manual") return;
      event.preventDefault();
      event.stopPropagation();
      const from = draggedGroup;
      const position = dropGroup?.key === normalizePath(workspace) ? dropGroup.position : "before";
      clearDragState();
      reorderGroup(from, workspace, position);
      return;
    }
    if (draggedSession) {
      event.preventDefault();
      event.stopPropagation();
      const session = draggedSession;
      clearDragState();
      moveSessionSingle(session, workspace);
    }
  };

  const commitSessionRename = (session: SessionInfo) => {
    setRenaming(null);
    const next = renameValue.trim();
    if (!next || next === session.title) return;
    void Promise.resolve(onRenameSession(session, next)).catch(() => undefined);
  };

  const setGroupSort = (mode: "updatedAt" | "manual") => {
    const patch: Partial<Settings> = { groupSortMode: mode };
    if (mode === "manual") patch.groupOrder = orderedWorkspaces;
    void Promise.resolve(onSavePreferences(patch)).catch(() => undefined);
    setMenu(null);
  };

  const runConfirm = async () => {
    if (!confirm || confirmBusy) return;
    const target = confirm;
    setConfirmBusy(true);
    try {
      if (target.kind === "group") {
        await onRemoveWorkspace(target.workspace);
      } else if (target.kind === "trust") {
        await onSetWorkspaceTrust(target.workspace, target.next);
      } else if (target.kind === "session") {
        await onDeleteSessions([target.session]);
      } else {
        await onDeleteSessions(target.sessions);
        exitBatchMode();
      }
      setConfirm(null);
    } catch {
      /* App already surfaced the failure through a toast */
    } finally {
      setConfirmBusy(false);
    }
  };

  useEffect(() => {
    if (!batchMode) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "Escape") {
        if (confirm) return;
        if (Object.keys(batchSelected).length > 0) setBatchSelected({});
        else {
          setBatchMode(false);
          setSessionDropTarget(null);
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
        event.preventDefault();
        const ids = selectableSessions.map((s) => s.id);
        if (ids.length === 0) return;
        if (allSelectableSelected) setBatchSelected({});
        else setBatchSelected(Object.fromEntries(ids.map((id) => [id, true])));
        return;
      }
      if ((event.key === "Delete" || event.key === "Backspace") && selectedSessions.length > 0) {
        event.preventDefault();
        setConfirm({ kind: "batch", sessions: selectedSessions });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [batchMode, confirm, batchSelected, selectableSessions, selectedSessions, allSelectableSelected]);

  const renderSessionRow = (
    session: SessionInfo,
    nested: boolean,
    scope: string,
    options?: { pinnedIndex?: number },
  ) => {
    const active = samePath(session.file, currentFile);
    const isRunning = running && active;
    const isRenaming = renaming?.file === session.file && renaming.scope === scope;
    const menuOpen = menu?.kind === "session" && menu.scope === scope && menu.session.file === session.file;
    const title = session.title || t("新会话");
    const pinnedIndex = options?.pinnedIndex;
    const batchSelectedFlag = !!batchSelected[session.id];
    return (
      <div
        key={session.file}
        className={`session-row${nested ? " session-row-nested" : ""}${active ? " is-active" : ""}${
          menuOpen ? " is-menu-open" : ""
        }${isRenaming ? " is-renaming" : ""}${batchMode ? " is-batch" : ""}${
          batchSelectedFlag ? " is-batch-selected" : ""
        }${isRunning ? " is-running" : ""}${draggedSession?.id === session.id ? " is-dragging" : ""}`}
        role="button"
        tabIndex={0}
        draggable={!batchMode && !isRenaming}
        onDragStart={(event) => {
          if (batchMode || isRenaming) {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", session.id);
          if (pinnedIndex !== undefined) setDraggedPinnedIndex(pinnedIndex);
          setDraggedSession(session);
        }}
        onDragEnd={clearDragState}
        onClick={() => {
          if (isRenaming) return;
          if (batchMode) toggleBatchSelection(session);
          else onOpenSession(session);
        }}
        onContextMenu={(event) => {
          if (isRenaming || batchMode) return;
          openSessionMenuFromContext(event, session, scope);
        }}
        onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
          if (isRenaming || event.target !== event.currentTarget) return;
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (batchMode) toggleBatchSelection(session);
            else onOpenSession(session);
          }
        }}
        title={
          batchMode && isRunning
            ? t("运行中的任务无法勾选")
            : session.worktree
              ? `${title} · ${session.worktree.branch}`
              : title
        }
      >
        {batchMode && (
          <span
            className={`batch-check${batchSelectedFlag ? " is-checked" : ""}${isRunning ? " is-disabled" : ""}`}
            aria-hidden="true"
          >
            {batchSelectedFlag && <Check size={12} />}
          </span>
        )}
        {isRenaming ? (
          <input
            ref={renameInputRef}
            className="session-rename-input"
            value={renameValue}
            maxLength={200}
            onFocus={(event) => event.currentTarget.select()}
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onChange={(event) => setRenameValue(event.target.value)}
            onBlur={() => {
              if (cancelRenameRef.current) {
                cancelRenameRef.current = false;
                return;
              }
              commitSessionRename(session);
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === "Escape") {
                event.preventDefault();
                cancelRenameRef.current = true;
                setRenaming(null);
              }
            }}
          />
        ) : (
          <span className="session-title">{title}</span>
        )}
        {!isRenaming && (
          <span className="session-trailing">
            {session.worktree && (
              <span
                className="session-worktree-mark"
                aria-label={t("Worktree 任务")}
                title={t("Worktree 分支：{branch}", { branch: session.worktree.branch })}
              >
                <GitFork size={13} />
              </span>
            )}
            {!batchMode &&
              (isRunning ? (
                <Loader2 size={14} className="session-running spin" aria-label={t("正在执行")} />
              ) : (
                <span className="session-time">{formatRelative(session.updatedAt)}</span>
              ))}
            {batchMode && isRunning && <Loader2 size={14} className="session-running spin" aria-label={t("正在执行")} />}
            {!batchMode && (
              <button
                type="button"
                className="session-more-btn"
                data-sidebar-menu-trigger="true"
                title={t("更多")}
                aria-label={t("更多")}
                onClick={(event) => openSessionMenuFromButton(event, session, scope)}
              >
                <MoreHorizontal size={15} />
              </button>
            )}
          </span>
        )}
      </div>
    );
  };

  const renderGroupBlock = (ws: string, inPinned: boolean, pinnedIndex?: number) => {
    const key = normalizePath(ws);
    const label = groupLabel(settings, ws);
    const list = sessionsByWorkspace.get(key) ?? [];
    const isCollapsed = !!collapsed[key];
    const isExpanded = !!expandedGroups[key];
    const visibleSessions = isExpanded ? list : list.slice(0, GROUP_PREVIEW_COUNT);
    const hasMore = list.length > GROUP_PREVIEW_COUNT;
    const menuOpen = menu?.kind === "group" && menu.key === key;
    const dropClass = dropGroup?.key === key && !inPinned ? ` is-drop-${dropGroup.position}` : "";
    const scopePrefix = inPinned ? "pinned-group" : "group";
    return (
      <div
        key={`${inPinned ? "pin" : "group"}:${ws}`}
        className={`group-block${menuOpen ? " is-menu-open" : ""}${
          sessionDropTarget === key ? " is-drop-target" : ""
        }${dropClass}`}
        onDragOver={(event) => handleGroupDragOver(event, ws, inPinned)}
        onDrop={(event) => handleGroupDrop(event, ws, inPinned)}
      >
        <div
          className={`group-row${inPinned ? " is-pinned-group" : ""}`}
          role="button"
          tabIndex={0}
          title={label === baseName(ws) ? ws : `${label}\n${ws}`}
          draggable={!batchMode}
          onDragStart={(event) => {
            if (batchMode) {
              event.preventDefault();
              return;
            }
            if (inPinned && pinnedIndex !== undefined) {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", `pinned:${pinnedIndex}`);
              setDraggedPinnedIndex(pinnedIndex);
              return;
            }
            if (groupSortMode === "manual") {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", `group:${key}`);
              setDraggedGroup(ws);
              return;
            }
            event.preventDefault();
            onToast("info", t("当前按更新时间排序，切换到手动排序后可拖动分组调整顺序"), t("分组排序"));
          }}
          onDragEnd={clearDragState}
          onClick={() => {
            onSelectWorkspace(ws);
            setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
          }}
          onContextMenu={(event) => openGroupMenuFromContext(event, ws, label)}
          onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelectWorkspace(ws);
              setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
            }
          }}
        >
          <span className="group-icon">{isCollapsed ? <Folder size={16} /> : <FolderOpen size={16} />}</span>
          <span className="group-name">{label}</span>
          {isRestricted(settings, ws) && (
            <span
              className="group-trust-icon"
              title={t("受限模式 · 已忽略项目配置，Bash 已禁用")}
              aria-label={t("受限模式")}
            >
              <Shield size={13} />
            </span>
          )}
          <span className="group-actions" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="group-action-btn"
              title={t("新建任务")}
              aria-label={t("新建任务")}
              onClick={() => {
                setCollapsed((prev) => (prev[key] ? { ...prev, [key]: false } : prev));
                onNewTask(ws);
              }}
            >
              <MessageSquarePlus size={16} />
            </button>
            <button
              type="button"
              className="group-action-btn"
              data-sidebar-menu-trigger="true"
              title={t("更多")}
              aria-label={t("更多")}
              onClick={(event) => openGroupMenuFromButton(event, ws, label)}
            >
              <MoreHorizontal size={16} />
            </button>
          </span>
        </div>
        {!isCollapsed && (
          <div className="group-sessions">
            {visibleSessions.map((session) => renderSessionRow(session, true, `${scopePrefix}:${key}`))}
            {list.length === 0 && <div className="group-empty">{t("暂无任务")}</div>}
            {hasMore && (
              <button
                type="button"
                className="group-more-link"
                onClick={(event) => {
                  event.stopPropagation();
                  setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
                }}
              >
                {isExpanded ? t("收起") : t("查看更多 ({value})", { value: list.length - GROUP_PREVIEW_COUNT })}
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <aside className={`sidebar${batchMode ? " is-batch-mode" : ""}`}>
      <div className="sidebar-head">
        <div className="brand-block">
          <div className="brand-row">
            <Logo size={20} />
            <div className="brand-name">OmpBuddy</div>
          </div>
          <div className="brand-version">{appInfo?.version ?? "0.1.0"}</div>
        </div>
      </div>

      <nav className="sidebar-nav">
        {navItems.map((item) => (
          <button
            type="button"
            key={item.id}
            className={`nav-item ${item.id === "new" ? (isNewTask ? "is-active" : "") : view === item.id ? "is-active" : ""}`}
            onClick={item.action}
          >
            <span className="nav-icon">{item.icon}</span>
            <span className="nav-label">{item.label}</span>
            {item.badge && <span className="nav-badge">{item.badge}</span>}
          </button>
        ))}
      </nav>

      <div className="sidebar-scroll" onScroll={() => setMenu(null)}>
        {pinnedEntries.length > 0 && (
          <section className="sidebar-section pinned-section">
            <div className="section-label section-label-row">
              <button
                type="button"
                className="section-label-toggle"
                onClick={() => setPinnedCollapsed((prev) => !prev)}
              >
                {pinnedCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                <span>{t("置顶")}</span>
                <span className="section-count">{pinnedEntries.length}</span>
              </button>
            </div>
            {!pinnedCollapsed && (
              <div className="pinned-list">
                {pinnedEntries.map((entry) => (
                  <div
                    key={entry.token}
                    className={`pinned-item${dropPinnedIndex === entry.index ? " is-drop-target" : ""}${
                      draggedPinnedIndex === entry.index ? " is-dragging" : ""
                    }`}
                    onDragOver={(event) => handlePinnedDragOver(event, entry.index)}
                    onDrop={(event) => handlePinnedDrop(event, entry.index)}
                  >
                    {entry.kind === "group"
                      ? renderGroupBlock(entry.workspace, true, entry.index)
                      : renderSessionRow(entry.session, false, "pinned", { pinnedIndex: entry.index })}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        <section
          className={`sidebar-section${sessionDropTarget === "recent" ? " is-drop-target" : ""}`}
          onDragOver={(event) => {
            if (!draggedSession) return;
            event.preventDefault();
            setSessionDropTarget("recent");
            if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
          }}
          onDrop={(event) => {
            if (!draggedSession) return;
            event.preventDefault();
            const session = draggedSession;
            clearDragState();
            moveSessionSingle(session, null);
          }}
        >
          <div className="section-label">{t("最近")}</div>
          <div className="session-list">
            {recent.map((session) => renderSessionRow(session, false, "recent"))}
            {recent.length === 0 && (
              <div className="empty-hint">
                {hasActiveFilter ? t("没有符合条件的会话") : t("没有未分组会话")}
              </div>
            )}
          </div>
        </section>

        <section className="sidebar-section">
          <div className="section-label section-label-row">
            <span>{t("分组")}</span>
            <span className="section-actions">
              <button
                type="button"
                className="icon-plain"
                data-sidebar-menu-trigger="true"
                title={t("分组排序：{value}", { value: groupSortMode === "manual" ? t("手动排序") : t("更新时间排序") })}
                aria-label={t("分组排序")}
                onClick={openGroupSortMenu}
              >
                <ChevronDown size={14} />
              </button>
              <button type="button" className="icon-plain" title={t("新建分组")} onClick={onOpenCreateGroup}>
                <FolderPlus size={14} />
              </button>
              {groupWorkspaces.length > 0 && (
                <button type="button" className="icon-plain" title={t("关联本地文件夹")} onClick={onAddWorkspace}>
                  <FolderOpen size={14} />
                </button>
              )}
            </span>
          </div>
          {unpinnedVisibleWorkspaces.map((ws) => renderGroupBlock(ws, false))}
          {unpinnedVisibleWorkspaces.length === 0 && (
            <div className="empty-hint">{hasActiveFilter ? t("没有匹配的分组") : t("暂无分组")}</div>
          )}
        </section>
      </div>

      {batchMode && (
        <div className="batch-bar">
          <div className="batch-bar-head">
            <span className="batch-count">{t("已选择 {count} 项", { count: selectedSessions.length })}</span>
            <button type="button" className="batch-link" onClick={toggleSelectAll}>
              {allSelectableSelected ? t("取消全选") : t("全选")}
            </button>
            <button type="button" className="batch-link" onClick={exitBatchMode}>
              {t("退出")}</button>
          </div>
          <div className="batch-bar-actions">
            <button
              type="button"
              className="batch-action"
              disabled={selectedSessions.length === 0}
              onClick={batchTogglePin}
            >
              {allSelectedPinned ? <PinOff size={14} /> : <Pin size={14} />}
              <span>{allSelectedPinned ? t("取消置顶") : t("置顶")}</span>
            </button>
            <button
              type="button"
              className="batch-action"
              data-sidebar-menu-trigger="true"
              disabled={selectedSessions.length === 0}
              onClick={openBatchMoveMenu}
            >
              <FolderInput size={14} />
              <span>{t("移动到分组")}</span>
            </button>
            <button
              type="button"
              className="batch-action"
              disabled={selectedSessions.length === 0}
              onClick={archiveSelected}
            >
              <Archive size={14} />
              <span>{t("归档")}</span>
            </button>
            <button
              type="button"
              className="batch-action is-danger"
              disabled={selectedSessions.length === 0}
              onClick={() => {
                if (selectedSessions.length > 0) setConfirm({ kind: "batch", sessions: selectedSessions });
              }}
            >
              <Trash2 size={14} />
              <span>{t("删除")}</span>
            </button>
          </div>
        </div>
      )}

      {menu && (
        <>
        <div ref={menuRef} className="sidebar-menu" role="menu" style={{ left: menu.left, top: menu.bottom + 4 }}>
          {menu.kind === "group" && (
            <>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const workspace = menu.workspace;
                  setMenu(null);
                  void api.openPath(workspace);
                }}
              >
                <FolderOpen size={15} />
                <span>{t("打开文件夹")}</span>
              </button>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const workspace = menu.workspace;
                  setMenu(null);
                  onOpenRenameGroup(workspace);
                }}
              >
                <Pencil size={15} />
                <span>{t("重命名分组")}</span>
              </button>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const workspace = menu.workspace;
                  setMenu(null);
                  togglePinnedGroup(workspace);
                }}
              >
                {isPinnedGroup(menu.workspace) ? <PinOff size={15} /> : <Pin size={15} />}
                <span>{isPinnedGroup(menu.workspace) ? t("取消置顶") : t("置顶分组")}</span>
              </button>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const workspace = menu.workspace;
                  const next: WorkspaceTrust = isRestricted(settings, workspace) ? "trusted" : "restricted";
                  setMenu(null);
                  if (running && samePath(workspace, activeWorkspace)) {
                    setConfirm({ kind: "trust", workspace, label: menu.label, next });
                  } else {
                    void Promise.resolve(onSetWorkspaceTrust(workspace, next)).catch(() => undefined);
                  }
                }}
              >
                {isRestricted(settings, menu.workspace) ? <ShieldCheck size={15} /> : <Shield size={15} />}
                <span>{isRestricted(settings, menu.workspace) ? t("解除受限模式") : t("切换为受限模式")}</span>
              </button>
              <div className="sidebar-menu-divider" />
              <button
                type="button"
                className="sidebar-menu-item is-danger"
                role="menuitem"
                disabled={workspaces.length <= 1}
                title={workspaces.length <= 1 ? t("至少保留一个分组") : undefined}
                onClick={() => {
                  const workspace = menu.workspace;
                  const label = menu.label;
                  const count = statusDateFilteredSessions.filter((s) => s.groupCwd && samePath(s.groupCwd, workspace)).length;
                  setMenu(null);
                  setConfirm({ kind: "group", workspace, label, count });
                }}
              >
                <Trash2 size={15} />
                <span>{t("移除分组")}</span>
              </button>
            </>
          )}

          {menu.kind === "session" && (
            <>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const session = menu.session;
                  const scope = menu.scope;
                  setMenu(null);
                  cancelRenameRef.current = false;
                  setRenaming({ file: session.file, scope });
                  setRenameValue(session.title || t("新会话"));
                }}
              >
                <Pencil size={15} />
                <span>{t("重命名")}</span>
              </button>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                disabled={!isSessionArchivable(menu.session)}
                title={!isSessionArchivable(menu.session) ? t("运行中的任务无法归档") : undefined}
                onClick={() => {
                  const session = menu.session;
                  setMenu(null);
                  void Promise.resolve(onArchiveSessions([session], true)).catch(() => undefined);
                }}
              >
                <Archive size={15} />
                <span>{t("归档")}</span>
              </button>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const session = menu.session;
                  setMenu(null);
                  togglePinnedSession(session);
                }}
              >
                {isPinnedSession(menu.session) ? <PinOff size={15} /> : <Pin size={15} />}
                <span>{isPinnedSession(menu.session) ? t("取消置顶") : t("置顶")}</span>
              </button>
              {groupWorkspaces.length > 0 && (
                <button
                  ref={moveItemRef}
                  type="button"
                  className="sidebar-menu-item"
                  role="menuitem"
                  aria-haspopup="menu"
                  aria-expanded={menuPane === "move"}
                  onMouseEnter={() => {
                    cancelSubmenuClose();
                    setMenuPane("move");
                  }}
                  onMouseLeave={scheduleSubmenuClose}
                  onClick={() => setMenuPane("move")}
                >
                  <FolderInput size={15} />
                  <span className="sidebar-menu-label">{t("移动到分组")}</span>
                  <ChevronRight size={14} />
                </button>
              )}
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const session = menu.session;
                  setMenu(null);
                  void api.openPath(session.cwd);
                }}
              >
                <FolderOpen size={15} />
                <span>{t("打开文件夹")}</span>
              </button>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  setBatchMode(true);
                  setBatchSelected({});
                }}
              >
                <ListChecks size={15} />
                <span>{t("批量操作")}</span>
              </button>
              <div className="sidebar-menu-divider" />
              <button
                type="button"
                className="sidebar-menu-item is-danger"
                role="menuitem"
                onClick={() => {
                  const session = menu.session;
                  setMenu(null);
                  setConfirm({
                    kind: "session",
                    session,
                    running: running && samePath(session.file, currentFile),
                  });
                }}
              >
                <Trash2 size={15} />
                <span>{t("永久删除")}</span>
              </button>
            </>
          )}


          {menu.kind === "group-sort" && (
            <>
              <div className="sidebar-menu-label">{t("分组排序")}</div>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => setGroupSort("updatedAt")}
              >
                <span className="sidebar-menu-check">{groupSortMode === "updatedAt" && <Check size={14} />}</span>
                <span>{t("更新时间排序")}</span>
              </button>
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => setGroupSort("manual")}
              >
                <span className="sidebar-menu-check">{groupSortMode === "manual" && <Check size={14} />}</span>
                <span>{t("手动排序")}</span>
              </button>
              <div className="sidebar-menu-divider" />
              <div className="sidebar-menu-hint">{t("手动排序下可拖动分组调整顺序")}</div>
            </>
          )}

          {menu.kind === "batch-move" && (
            <>
              <div className="sidebar-menu-label">{t("移动到分组")}</div>
              {groupWorkspaces.map((ws) => (
                <button
                  key={ws}
                  type="button"
                  className="sidebar-menu-item"
                  role="menuitem"
                  onClick={() => {
                    const targets = selectedSessions;
                    setMenu(null);
                    void moveSessionsTo(targets, ws);
                  }}
                >
                  <Folder size={15} />
                  <span className="sidebar-menu-label">{groupLabel(settings, ws)}</span>
                </button>
              ))}
              <div className="sidebar-menu-divider" />
              <button
                type="button"
                className="sidebar-menu-item"
                role="menuitem"
                onClick={() => {
                  const targets = selectedSessions;
                  setMenu(null);
                  void moveSessionsTo(targets, null);
                }}
              >
                <FolderInput size={15} />
                <span>{t("移出分组")}</span>
              </button>
            </>
          )}
        </div>
        {menu.kind === "session" && menuPane === "move" && groupWorkspaces.length > 0 && (
          <div
            ref={submenuRef}
            className="sidebar-menu sidebar-submenu"
            role="menu"
            onMouseEnter={cancelSubmenuClose}
            onMouseLeave={scheduleSubmenuClose}
          >
            {groupWorkspaces.map((ws) => {
              const current = samePath(menu.session.groupCwd, ws);
              return (
                <button
                  key={ws}
                  type="button"
                  className={`sidebar-menu-item${current ? " is-checked" : ""}`}
                  role="menuitem"
                  onClick={() => {
                    const session = menu.session;
                    setMenu(null);
                    if (!current) void moveSessionsTo([session], ws);
                  }}
                >
                  <Folder size={15} />
                  <span className="sidebar-menu-label">{groupLabel(settings, ws)}</span>
                  {current && <Check size={14} />}
                </button>
              );
            })}
            {menu.session.groupCwd && workspaceKeys.has(normalizePath(menu.session.groupCwd)) && (
              <>
                <div className="sidebar-menu-divider" />
                <button
                  type="button"
                  className="sidebar-menu-item"
                  role="menuitem"
                  onClick={() => {
                    const session = menu.session;
                    setMenu(null);
                    void moveSessionsTo([session], null);
                  }}
                >
                  <FolderInput size={15} />
                  <span>{t("移出分组")}</span>
                </button>
              </>
            )}
          </div>
        )}
        </>
      )}

      {confirm && (
        <div
          className="dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !confirmBusy) setConfirm(null);
          }}
        >
          <div className="confirm-card" role="alertdialog" aria-modal="true">
            <div className="confirm-card-title">
              {confirm.kind === "group"
                ? t("移除分组")
                : confirm.kind === "trust"
                  ? t("切换工作区信任模式？")
                  : confirm.kind === "batch"
                    ? t("永久删除选中的 {length} 项任务？", { length: confirm.sessions.length })
                    : confirm.running
                      ? t("停止并删除？")
                      : t("永久删除该任务？")}
            </div>
            <div className="confirm-card-text">
              {confirm.kind === "group"
                ? confirm.count > 0
                  ? t("该分组下有 {count} 个任务。移除分组后这些任务将保留，可在「最近」中继续查看。", { count: confirm.count })
                  : t("确认后将从列表中移除该分组，请确认是否移除？")
                : confirm.kind === "trust"
                  ? t("当前任务正在运行，切换后将重启内核并中止当前回合。继续？")
                  : confirm.kind === "batch"
                    ? t("删除后，这些任务将从本地移除，且无法恢复。")
                    : confirm.running
                      ? t("该任务正在执行中，删除将立即终止运行，且无法恢复。")
                      : t("删除后，该任务将从本地移除，且无法恢复。")}
            </div>
            <div className="confirm-card-actions">
              <button type="button" className="ghost-btn" disabled={confirmBusy} onClick={() => setConfirm(null)}>
                {t("取消")}</button>
              <button type="button" className="danger-btn" autoFocus disabled={confirmBusy} onClick={() => void runConfirm()}>
                {confirmBusy
                  ? t("处理中…")
                  : confirm.kind === "group"
                    ? t("确认移除")
                    : confirm.kind === "trust"
                      ? confirm.next === "restricted"
                        ? t("切换为受限模式")
                        : t("解除受限模式")
                      : confirm.kind === "session" && confirm.running
                        ? t("停止并删除")
                        : t("删除")}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
