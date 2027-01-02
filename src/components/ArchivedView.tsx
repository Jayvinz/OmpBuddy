import { useMemo, useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import type { SessionInfo, Settings, Toast } from "../types";
import { archivedSessions } from "../lib/sessionArchive";
import { groupLabel } from "../lib/workspaces";
import { formatDateTime } from "../lib/automations";
import { formatRelative } from "../lib/messages";
import { t } from "../lib/i18n";

interface ArchivedViewProps {
  sessions: SessionInfo[];
  settings: Settings | null;
  onOpenSession: (session: SessionInfo) => void | Promise<void>;
  onUnarchive: (sessions: SessionInfo[]) => Promise<void> | void;
  onDeleteSessions: (sessions: SessionInfo[]) => Promise<void> | void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

export function ArchivedView({
  sessions,
  settings,
  onOpenSession,
  onUnarchive,
  onDeleteSessions,
  onToast,
}: ArchivedViewProps) {
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmSession, setConfirmSession] = useState<SessionInfo | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const archived = useMemo(() => archivedSessions(sessions), [sessions]);
  const keyword = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!keyword) return archived;
    return archived.filter((session) => {
      const workspace = groupLabel(settings, session.groupCwd || session.cwd);
      return (
        (session.title || t("新会话")).toLowerCase().includes(keyword) ||
        workspace.toLowerCase().includes(keyword) ||
        (session.groupCwd || session.cwd).toLowerCase().includes(keyword)
      );
    });
  }, [archived, keyword, settings]);

  const unarchive = async (session: SessionInfo) => {
    if (busyId) return;
    setBusyId(session.id);
    try {
      await onUnarchive([session]);
    } catch {
      /* App already surfaced the failure through a toast */
    } finally {
      setBusyId(null);
    }
  };

  const open = async (session: SessionInfo) => {
    try {
      await onOpenSession(session);
    } catch {
      onToast("error", t("打开会话失败"));
    }
  };

  const runDelete = async () => {
    if (!confirmSession || confirmBusy) return;
    const target = confirmSession;
    setConfirmBusy(true);
    try {
      await onDeleteSessions([target]);
      setConfirmSession(null);
    } catch {
      /* App already surfaced the failure through a toast */
    } finally {
      setConfirmBusy(false);
    }
  };

  return (
    <div className="page-view archived-view">
      <header className="page-header archived-header">
        <div className="page-title">
          {t("已归档任务")}
          {archived.length > 0 && <span className="archived-count">{archived.length}</span>}
        </div>
      </header>
      <div className="page-body archived-body">
        <div className="archived-toolbar">
          <input
            type="search"
            className="settings-input archived-search"
            value={query}
            placeholder={t("搜索已归档任务…")}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        {archived.length === 0 ? (
          <div className="archived-empty">{t("暂无已归档任务")}</div>
        ) : filtered.length === 0 ? (
          <div className="archived-empty">{t("没有符合条件的会话")}</div>
        ) : (
          <div className="archived-list">
            {filtered.map((session) => {
              const workspace = groupLabel(settings, session.groupCwd || session.cwd);
              const busy = busyId === session.id;
              return (
                <div key={session.id} className="archived-row">
                  <div className="archived-row-main">
                    <div className="archived-row-title">{session.title || t("新会话")}</div>
                    <div className="archived-row-meta">
                      <span className="archived-workspace" title={session.groupCwd || session.cwd}>
                        {workspace}
                      </span>
                      <span className="archived-time">
                        {t("归档时间")}：{formatDateTime(session.archivedAt ?? session.updatedAt)}
                      </span>
                      <span className="archived-updated" title={formatDateTime(session.updatedAt)}>
                        {t("最后更新")}：{formatRelative(session.updatedAt)}
                      </span>
                    </div>
                  </div>
                  <div className="archived-actions">
                    <button
                      type="button"
                      className="ghost-btn archived-action"
                      disabled={busy}
                      onClick={() => void open(session)}
                    >
                      {t("打开")}
                    </button>
                    <button
                      type="button"
                      className="ghost-btn archived-action"
                      disabled={busy}
                      onClick={() => void unarchive(session)}
                    >
                      <RotateCcw size={13} />
                      <span>{t("取消归档")}</span>
                    </button>
                    <button
                      type="button"
                      className="ghost-btn archived-action is-danger"
                      disabled={busy}
                      onClick={() => setConfirmSession(session)}
                    >
                      <Trash2 size={13} />
                      <span>{t("永久删除")}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {confirmSession && (
        <div
          className="dialog-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !confirmBusy) setConfirmSession(null);
          }}
        >
          <div className="confirm-card" role="alertdialog" aria-modal="true">
            <div className="confirm-card-title">{t("永久删除该任务？")}</div>
            <div className="confirm-card-text">{t("删除后，该任务将从本地移除，且无法恢复。")}</div>
            <div className="confirm-card-actions">
              <button
                type="button"
                className="ghost-btn"
                disabled={confirmBusy}
                onClick={() => setConfirmSession(null)}
              >
                {t("取消")}
              </button>
              <button
                type="button"
                className="danger-btn"
                autoFocus
                disabled={confirmBusy}
                onClick={() => void runDelete()}
              >
                {confirmBusy ? t("处理中…") : t("删除")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
