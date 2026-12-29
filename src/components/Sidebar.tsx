import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowUp,
  Bell,
  BookOpen,
  Bot,
  ChevronDown,
  ChevronRight,
  Clock3,
  Compass,
  Folder,
  FolderOpen,
  MessageSquareText,
  MoreHorizontal,
  Plus,
  Search,
  Settings as SettingsIcon,
  Sparkles,
  SquarePen,
  X,
} from "lucide-react";
import { api } from "../bridge";
import type { AppInfo, SessionInfo, Settings } from "../types";
import { formatRelative } from "../lib/messages";

export type ViewMode = "chat" | "assistant" | "skills" | "automations" | "library" | "discover";

interface SidebarProps {
  appInfo: AppInfo | null;
  settings: Settings | null;
  sessions: SessionInfo[];
  currentFile?: string;
  activeWorkspace: string;
  view: ViewMode;
  isNewTask: boolean;
  unreadCount: number;
  searchOpen: boolean;
  onBell: () => void;
  onCloseSearch: () => void;
  onNewTask: (workspace?: string) => void;
  onOpenSession: (session: SessionInfo) => void;
  onAddWorkspace: () => void;
  onSelectWorkspace: (workspace: string) => void;
  onSetView: (view: ViewMode) => void;
  onOpenSettings: (section?: string) => void;
  onOpenAbout: () => void;
  onOpenExternal: (url: string) => void;
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function samePath(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && normalizePath(a) === normalizePath(b);
}

function baseName(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || p;
}

export function Sidebar({
  appInfo,
  settings,
  sessions,
  currentFile,
  activeWorkspace,
  view,
  isNewTask,
  unreadCount,
  searchOpen,
  onBell,
  onCloseSearch,
  onNewTask,
  onOpenSession,
  onAddWorkspace,
  onSelectWorkspace,
  onSetView,
  onOpenSettings,
  onOpenAbout,
  onOpenExternal,
}: SidebarProps) {
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userMenuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!userMenuRef.current?.contains(event.target as Node)) setUserMenuOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [userMenuOpen]);

  const titledSessions = useMemo(() => sessions.filter((s) => s.title.trim()), [sessions]);
  const filteredSessions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return titledSessions;
    return sessions.filter((s) => s.title.toLowerCase().includes(q) || s.cwd.toLowerCase().includes(q));
  }, [sessions, titledSessions, query]);

  const recent = useMemo(() => filteredSessions.slice(0, 5), [filteredSessions]);

  const workspaces = settings?.workspaces ?? [];
  const sessionsByWorkspace = useMemo(() => {
    const map = new Map<string, SessionInfo[]>();
    for (const ws of workspaces) map.set(normalizePath(ws), []);
    for (const s of filteredSessions) {
      const key = normalizePath(s.cwd);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(s);
    }
    for (const list of map.values()) list.sort((a, b) => b.updatedAt - a.updatedAt);
    return map;
  }, [workspaces, filteredSessions]);

  const navItems: Array<{ id: ViewMode | "new"; label: string; icon: ReactNode; badge?: string; action: () => void }> = [
    { id: "new", label: "新建任务", icon: <SquarePen size={16} />, action: () => onNewTask(activeWorkspace) },
    { id: "assistant", label: "助理", badge: "BETA", icon: <Bot size={16} />, action: () => onSetView("assistant") },
    { id: "skills", label: "专家·技能·连接器", icon: <Sparkles size={16} />, action: () => onSetView("skills") },
    { id: "automations", label: "定时任务", icon: <Clock3 size={16} />, action: () => onSetView("automations") },
    { id: "library", label: "资料库", icon: <BookOpen size={16} />, action: () => onSetView("library") },
    { id: "discover", label: "发现", icon: <Compass size={16} />, action: () => onSetView("discover") },
  ];

  const username = appInfo?.username || "本地用户";
  const initial = username.slice(0, 1).toUpperCase();

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <div className="brand-block">
          <div className="brand-name">PiBuddy</div>
          <div className="brand-version">{appInfo?.version ?? "0.1.0"}</div>
        </div>
        <button type="button" className="discover-pill" onClick={() => onSetView("discover")}>
          发现应用 <ChevronDown size={12} />
        </button>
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

      {searchOpen && (
        <div className="sidebar-search">
          <Search size={13} />
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索会话"
          />
          <button
            type="button"
            className="icon-plain"
            onClick={() => {
              setQuery("");
              onCloseSearch();
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}

      <div className="sidebar-scroll">
        <section className="sidebar-section">
          <div className="section-label">最近</div>
          <div className="session-list">
            {recent.map((session) => (
              <button
                type="button"
                key={session.file}
                className={`session-row ${samePath(session.file, currentFile) ? "is-active" : ""}`}
                onClick={() => onOpenSession(session)}
                title={session.title}
              >
                <span className="session-title">{session.title}</span>
                {samePath(session.file, currentFile) ? (
                  <span
                    className="session-more"
                    title="在资料库中查看"
                    onClick={(event) => {
                      event.stopPropagation();
                      onSetView("library");
                    }}
                  >
                    <MoreHorizontal size={15} />
                  </span>
                ) : (
                  <span className="session-time">{formatRelative(session.updatedAt)}</span>
                )}
              </button>
            ))}
            {recent.length === 0 && <div className="empty-hint">还没有会话</div>}
          </div>
          {filteredSessions.length > 5 && (
            <button type="button" className="more-link" onClick={() => onSetView("library")}>
              查看更多 ({filteredSessions.length})
            </button>
          )}
        </section>

        <section className="sidebar-section">
          <div className="section-label section-label-row">
            <span>分组</span>
            <button type="button" className="icon-plain" title="添加工作区" onClick={onAddWorkspace}>
              <Plus size={14} />
            </button>
          </div>
          {workspaces.map((ws) => {
            const key = normalizePath(ws);
            const list = sessionsByWorkspace.get(key) ?? [];
            const isCollapsed = !!collapsed[key];
            const active = samePath(ws, activeWorkspace);
            return (
              <div className="group-block" key={ws}>
                <button
                  type="button"
                  className="group-row"
                  onClick={() => {
                    onSelectWorkspace(ws);
                    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
                  }}
                  title={ws}
                >
                  {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                  {isCollapsed ? <Folder size={15} /> : <FolderOpen size={15} />}
                  <span className="group-name">{baseName(ws)}</span>
                </button>
                {!isCollapsed && (
                  <div className="group-sessions">
                    {list.slice(0, 6).map((session) => (
                      <button
                        type="button"
                        key={session.file}
                        className={`session-row session-row-nested ${samePath(session.file, currentFile) ? "is-active" : ""}`}
                        onClick={() => onOpenSession(session)}
                        title={session.title || "新会话"}
                      >
                        <span className="session-title">{session.title || "新会话"}</span>
                        <span className="session-time">{formatRelative(session.updatedAt)}</span>
                      </button>
                    ))}
                    {list.length === 0 && (
                      <button type="button" className="group-new" onClick={() => onNewTask(ws)}>
                        <Plus size={12} /> 在此分组新建任务
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </div>

      <div className="sidebar-foot">
        <div className="user-wrap" ref={userMenuRef}>
          <button type="button" className="user-block" onClick={() => setUserMenuOpen((v) => !v)}>
            <div className="user-avatar">{initial}</div>
            <div className="user-name">{username}</div>
          </button>
          {userMenuOpen && (
            <div className="user-menu">
              <button
                type="button"
                className="user-menu-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenSettings();
                }}
              >
                设置
              </button>
              <button
                type="button"
                className="user-menu-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  onOpenAbout();
                }}
              >
                关于 PiBuddy
              </button>
              <div className="user-menu-divider" />
              <button
                type="button"
                className="user-menu-item"
                onClick={() => {
                  setUserMenuOpen(false);
                  if (appInfo?.userDataDir) void api.openPath(appInfo.userDataDir);
                }}
              >
                打开数据目录
              </button>
            </div>
          )}
        </div>
        <div className="foot-actions">
          <button type="button" className="foot-icon" title="通知" onClick={onBell}>
            <Bell size={17} />
            {unreadCount > 0 && <span className="foot-badge">{Math.min(unreadCount, 99)}</span>}
          </button>
          <button
            type="button"
            className="foot-icon"
            title="帮助与反馈"
            onClick={() => onOpenExternal("https://github.com/can1357/oh-my-pi/issues")}
          >
            <MessageSquareText size={17} />
          </button>
          <button type="button" className="new-task-fab" title="新建任务" onClick={() => onNewTask(activeWorkspace)}>
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </aside>
  );
}
