import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { History, Loader2, RefreshCw, RotateCcw, ExternalLink } from "lucide-react";
import { api, unwrap } from "../../bridge";
import type { BackupEntry, BackupReadResult, Toast } from "../../types";
import {
  buildBackupDiff,
  filterBackupEntries,
  formatBackupBytes,
  formatBackupTime,
  workspaceFilePath,
} from "../../lib/fileVersions";
import { DiffView } from "./DiffView";
import { t } from "../../lib/i18n";
import { confirmDialog } from "../../lib/confirm";

interface FileVersionsTabProps {
  workspace: string;
  sessionId: string | null;
  path: string;
  active: boolean;
  fsRevision: number;
  busy?: boolean;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

interface VersionGroup {
  relPath: string;
  entries: BackupEntry[];
}

function groupByPath(entries: BackupEntry[]): VersionGroup[] {
  const groups = new Map<string, VersionGroup>();
  for (const entry of entries) {
    const existing = groups.get(entry.relPath);
    if (existing) existing.entries.push(entry);
    else groups.set(entry.relPath, { relPath: entry.relPath, entries: [entry] });
  }
  return [...groups.values()];
}

export function FileVersionsTab({ workspace, sessionId, path, active, fsRevision, busy, onToast }: FileVersionsTabProps) {
  const [entries, setEntries] = useState<BackupEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [readResult, setReadResult] = useState<BackupReadResult | null>(null);
  const [readLoading, setReadLoading] = useState(false);
  const [readError, setReadError] = useState("");
  const [restoring, setRestoring] = useState(false);
  const listSeq = useRef(0);
  const readSeq = useRef(0);

  const loadEntries = useCallback(
    async (preserveSelection: boolean) => {
      const seq = ++listSeq.current;
      if (!sessionId) {
        setEntries([]);
        setLoading(false);
        setListError("");
        return;
      }
      setLoading(true);
      setListError("");
      try {
        const data = await unwrap(api.listBackups(sessionId, path || undefined));
        if (seq !== listSeq.current) return;
        const next = path ? filterBackupEntries(data.entries, path) : data.entries;
        setEntries(next);
        setSelectedId((current) => {
          if (!preserveSelection || !current) return null;
          return next.some((entry) => entry.id === current) ? current : null;
        });
      } catch (err) {
        if (seq !== listSeq.current) return;
        const message = err instanceof Error ? err.message : String(err);
        setEntries([]);
        setListError(message);
        onToast("error", message, t("读取备份列表失败"));
      } finally {
        if (seq === listSeq.current) setLoading(false);
      }
    },
    [sessionId, path, onToast],
  );

  const loadRead = useCallback(
    async (id: string | null) => {
      const seq = ++readSeq.current;
      setReadError("");
      setReadResult(null);
      if (!sessionId || !id || !workspace) {
        setReadLoading(false);
        return;
      }
      setReadLoading(true);
      try {
        const data = await unwrap(api.readBackup(sessionId, id, workspace));
        if (seq !== readSeq.current) return;
        setReadResult(data);
      } catch (err) {
        if (seq !== readSeq.current) return;
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("备份已清理") || message.includes("已被清理")) {
          setReadError("");
          void loadEntries(true);
          return;
        }
        setReadError(message);
        onToast("error", message, t("读取备份失败"));
      } finally {
        if (seq === readSeq.current) setReadLoading(false);
      }
    },
    [sessionId, workspace, onToast, loadEntries],
  );

  useEffect(() => {
    setSelectedId(null);
    setReadResult(null);
    setReadError("");
    setEntries([]);
    void loadEntries(false);
  }, [workspace, sessionId, path, loadEntries]);

  useEffect(() => {
    if (!active || fsRevision === 0) return;
    void loadEntries(true);
  }, [active, fsRevision, loadEntries]);

  const selectedEntry = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );

  useEffect(() => {
    if (!selectedId || selectedEntry?.pruned) {
      readSeq.current += 1;
      setReadResult(null);
      setReadError("");
      setReadLoading(false);
      return;
    }
    void loadRead(selectedId);
  }, [selectedId, selectedEntry?.pruned, loadRead, fsRevision]);

  const selectEntry = (entry: BackupEntry) => {
    if (entry.pruned) return;
    setSelectedId(entry.id);
  };

  const openInSystem = async (relPath: string) => {
    try {
      await unwrap(api.openPath(workspaceFilePath(workspace, relPath)));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("打开失败"));
    }
  };

  const restore = async () => {
    if (!sessionId || !selectedEntry || restoring) return;
    const relPath = selectedEntry.relPath;
    const promptText = selectedEntry.existed
      ? t("将用该备份覆盖当前文件 {path}，继续？", { path: relPath })
      : t("将删除当前文件 {path}，继续？", { path: relPath });
    const confirmed = await confirmDialog({ title: promptText, danger: true });
    if (!confirmed) return;
    setRestoring(true);
    try {
      const result = await unwrap(api.restoreBackup(workspace, sessionId, selectedEntry.id));
      onToast("success", result.deleted ? t("已删除新建文件") : t("已恢复文件版本"));
      await loadEntries(true);
      await loadRead(selectedEntry.id);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setReadError(message);
      onToast("error", message, t("恢复文件失败"));
    } finally {
      setRestoring(false);
    }
  };

  const groups = useMemo(() => (path ? [] : groupByPath(entries)), [entries, path]);
  const hasEntries = entries.length > 0;

  const renderRow = (entry: BackupEntry, showPath: boolean) => {
    const isSelected = entry.id === selectedId;
    return (
      <button
        key={entry.id}
        type="button"
        className={`rp-version-row${isSelected ? " is-selected" : ""}${entry.pruned ? " is-pruned" : ""}`}
        disabled={entry.pruned}
        title={entry.pruned ? t("该备份已清理，无法查看或恢复") : entry.relPath}
        onClick={() => selectEntry(entry)}
      >
        <span className="rp-version-time">{formatBackupTime(entry.ts)}</span>
        <span className="rp-version-tool">{entry.toolName}</span>
        {showPath && <span className="rp-version-path">{entry.relPath}</span>}
        <span className="rp-version-size">{formatBackupBytes(entry.size)}</span>
        {!entry.existed && <span className="rp-badge is-new">{t("新文件")}</span>}
        {entry.pruned && <span className="rp-badge is-pruned">{t("已清理")}</span>}
      </button>
    );
  };

  return (
    <div className="rp-versions">
      <div className="rp-toolbar">
        <span className="rp-toolbar-title" title={path || t("历史版本")}>
          <History size={14} /> {path ? `${t("历史版本")} · ${path}` : t("历史版本")}
        </span>
        <button
          type="button"
          className="rp-icon-btn"
          title={t("刷新")}
          aria-label={t("刷新")}
          disabled={loading}
          onClick={() => void loadEntries(true)}
        >
          <RefreshCw size={14} className={loading ? "spin" : undefined} />
        </button>
      </div>
      <div className="rp-versions-body">
        {loading && !hasEntries && (
          <div className="rp-empty">
            <Loader2 size={16} className="spin" /> {t("正在加载文件版本…")}
          </div>
        )}
        {!loading && listError && <div className="rp-error rp-versions-error">{t("无法读取备份：")}{listError}</div>}
        {!loading && !listError && !hasEntries && (
          <div className="rp-empty rp-versions-empty">
            <div>{t("本会话暂无文件备份")}</div>
            <div className="rp-versions-empty-hint">{t("代理通过 write/edit 修改文件前会自动备份")}</div>
          </div>
        )}
        {hasEntries && (
          <div className="rp-version-list">
            {path
              ? entries.map((entry) => renderRow(entry, false))
              : groups.map((group) => (
                  <div className="rp-version-group" key={group.relPath}>
                    <div className="rp-version-group-path" title={group.relPath}>
                      {group.relPath}
                    </div>
                    {group.entries.map((entry) => renderRow(entry, true))}
                  </div>
                ))}
          </div>
        )}
        {hasEntries && (
          <div className="rp-version-detail">
            {readLoading && (
              <div className="rp-empty">
                <Loader2 size={16} className="spin" /> {t("正在读取备份…")}
              </div>
            )}
            {!readLoading && readError && <div className="rp-error">{t("读取备份失败：")}{readError}</div>}
            {!readLoading && !readError && selectedEntry?.pruned && (
              <div className="rp-empty">{t("该备份已清理，无法查看或恢复")}</div>
            )}
            {!readLoading && !readError && !selectedEntry && (
              <div className="rp-empty">{t("选择一条备份查看与当前文件的差异")}</div>
            )}
            {!readLoading && !readError && selectedEntry && !selectedEntry.pruned && readResult && (
              <>
                {readResult.tooLarge || readResult.binary ? (
                  <div className="rp-empty rp-version-meta">
                    <div>
                      {readResult.binary
                        ? t("文件为二进制内容，无法显示差异。")
                        : t("文件超过读取上限，无法显示差异。")}
                    </div>
                    <div className="rp-version-meta-path">{selectedEntry.relPath}</div>
                    <div className="rp-version-meta-size">{formatBackupBytes(selectedEntry.size)}</div>
                    <button
                      type="button"
                      className="rp-small-btn"
                      onClick={() => void openInSystem(selectedEntry.relPath)}
                    >
                      <ExternalLink size={12} /> {t("在系统中打开")}
                    </button>
                  </div>
                ) : (
                  <div className="rp-version-diff">
                    <DiffView
                      files={buildBackupDiff(
                        selectedEntry.relPath,
                        readResult.backupText ?? "",
                        readResult.currentText ?? "",
                      )}
                      mode="unified"
                      wordWrap={false}
                    />
                  </div>
                )}
                <div className="rp-version-actions">
                  <span className="rp-version-actions-note">
                    {selectedEntry.existed
                      ? t("左侧为备份内容，右侧为当前文件")
                      : t("新文件条目：当前文件将被删除")}
                  </span>
                  <button
                    type="button"
                    className="rp-small-btn is-primary"
                    disabled={restoring || !!busy || selectedEntry.pruned}
                    title={busy ? t("任务运行中，无法恢复文件") : undefined}
                    onClick={() => void restore()}
                  >
                    <RotateCcw size={12} /> {restoring ? t("恢复中…") : t("恢复此版本")}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
