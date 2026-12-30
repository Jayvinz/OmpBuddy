import { useMemo, useState } from "react";
import { FolderOpen, MessageSquare, RefreshCw, Search } from "lucide-react";
import type { AppInfo, SessionInfo, SlashCommand } from "../types";
import { formatRelative } from "../lib/messages";

export function SkillsView({
  commands,
  appInfo,
  onOpenPath,
  onInsertCommand,
}: {
  commands: SlashCommand[];
  appInfo: AppInfo | null;
  onOpenPath: (path: string) => void;
  onInsertCommand: (name: string) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.description ?? "").toLowerCase().includes(q) ||
        (c.source ?? "").toLowerCase().includes(q),
    );
  }, [commands, query]);

  return (
    <div className="page-view">
      <header className="page-header">
        <div className="page-title">技能与指令</div>
      </header>
      <div className="page-body">
        <div className="panel-card">
          <div className="panel-card-row">
            <div className="panel-card-title">omp 指令与技能（{commands.length}）</div>
            <div className="search-box">
              <Search size={14} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索技能与指令" />
            </div>
          </div>
          <div className="command-grid">
            {filtered.map((cmd) => (
              <button type="button" key={cmd.name} className="command-card" onClick={() => onInsertCommand(`/${cmd.name} `)}>
                <div className="command-card-head">
                  <span className="command-name">/{cmd.name}</span>
                  {cmd.source && <span className="command-source">{cmd.source}</span>}
                </div>
                <div className="command-desc">{cmd.description || cmd.input?.hint || "斜杠指令"}</div>
              </button>
            ))}
            {filtered.length === 0 && <div className="empty-hint">没有匹配的指令。</div>}
          </div>
        </div>
        <div className="panel-card">
          <div className="panel-card-title">MCP 连接器配置</div>
          <div className="info-text">
            omp 会从内嵌 Agent 目录读取 <code>mcp.json</code> 并在会话启动时连接 MCP 服务器。把配置文件放到下面的目录后重启 PiBuddy 生效。
          </div>
          <div className="path-inline">
            <code>{appInfo?.agentDir}/mcp.json</code>
            <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.agentDir)}>
              <FolderOpen size={14} /> 打开目录
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SessionsView({
  sessions,
  onOpenSession,
  onRefresh,
  appInfo,
  onOpenPath,
}: {
  sessions: SessionInfo[];
  onOpenSession: (session: SessionInfo) => void;
  onRefresh: () => void;
  appInfo: AppInfo | null;
  onOpenPath: (path: string) => void;
}) {
  return (
    <div className="page-view">
      <header className="page-header">
        <div className="page-title">全部会话</div>
        <button type="button" className="ghost-btn" onClick={onRefresh}>
          <RefreshCw size={14} /> 刷新
        </button>
      </header>
      <div className="page-body">
        <div className="panel-card">
          <div className="panel-card-row">
            <div className="panel-card-title">已保存会话（{sessions.length}）</div>
            <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.agentDir)}>
              <FolderOpen size={14} /> 打开 Agent 目录
            </button>
          </div>
          <div className="library-list">
            {sessions.map((session) => (
              <button
                type="button"
                key={session.file}
                className="library-row"
                onClick={() => onOpenSession(session)}
              >
                <span className="library-icon">
                  <MessageSquare size={15} />
                </span>
                <span className="library-main">
                  <span className="library-title">{session.title || "新会话"}</span>
                  <span className="library-path">{session.cwd}</span>
                </span>
                <span className="library-time">{formatRelative(session.updatedAt)}</span>
              </button>
            ))}
            {sessions.length === 0 && <div className="empty-hint">还没有已保存的会话。</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
