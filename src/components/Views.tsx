import { FolderOpen, MessageSquare, RefreshCw } from "lucide-react";
import type { AppInfo, SessionInfo } from "../types";
import { formatRelative } from "../lib/messages";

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
