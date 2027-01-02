import { useCallback, useEffect, useState } from "react";
import { FolderOpen, RefreshCw, Trash2 } from "lucide-react";
import { api, unwrap } from "../bridge";
import type { StorageItem, StorageItemId, StorageUsage, Toast } from "../types";
import { formatBackupBytes } from "../lib/fileVersions";
import { t } from "../lib/i18n";
import { confirmDialog } from "../lib/confirm";

interface StorageCleanupCardProps {
  userDataDir: string;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onOpenPath: (target: string) => void;
  onCleared?: () => void;
}

function formatOldest(ms: number): string {
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

export function StorageCleanupCard({ userDataDir, onToast, onOpenPath, onCleared }: StorageCleanupCardProps) {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [clearing, setClearing] = useState<StorageItemId | null>(null);
  const [itemErrors, setItemErrors] = useState<Partial<Record<StorageItemId, string[]>>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setUsage(await unwrap(api.storageUsage()));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const clearItem = async (item: StorageItem) => {
    if (clearing) return;
    if (item.confirm) {
      const confirmed = await confirmDialog({ title: t("清空全部文件备份？"), danger: true });
      if (!confirmed) return;
    }
    setClearing(item.id);
    setItemErrors((prev) => ({ ...prev, [item.id]: [] }));
    try {
      const result = await unwrap(api.clearStorage(item.id));
      onToast("success", t("已清理 {item}，释放 {size}", { item: item.label, size: formatBackupBytes(result.freedBytes) }));
      if (result.errors && result.errors.length > 0) {
        setItemErrors((prev) => ({ ...prev, [item.id]: result.errors ?? [] }));
        onToast("warning", result.errors.join("\n"), t("部分清理失败"));
      }
      onCleared?.();
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setItemErrors((prev) => ({ ...prev, [item.id]: [message] }));
      onToast("error", message, t("清理失败"));
    } finally {
      setClearing(null);
    }
  };

  const actionable = (item: StorageItem) =>
    item.id === "file-backups" ? (item.sessions ?? 0) > 0 || item.files > 0 : item.files > 0;

  return (
    <div className="settings-group storage-cleanup-card">
      <div className="settings-group-title">{t("存储清理")}</div>
      <div className="settings-desc">
        {t("统计并清理 OmpBuddy 自身产生的可安全删除数据；不会删除会话、任务目录、工作区或模型配置本体。")}
      </div>
      <div className="path-row storage-summary">
        <div>
          <div className="settings-label">{t("数据目录总占用")}</div>
          <div className="settings-desc storage-total">
            {loading && !usage ? t("正在统计…") : usage ? formatBackupBytes(usage.totalBytes) : "—"}
          </div>
        </div>
        <div className="settings-row-actions">
          <button type="button" className="ghost-btn" data-storage-refresh disabled={loading} onClick={() => void load()}>
            <RefreshCw size={14} /> {loading ? t("正在统计…") : t("刷新")}
          </button>
          <button
            type="button"
            className="ghost-btn"
            data-storage-open
            disabled={!userDataDir}
            onClick={() => userDataDir && onOpenPath(userDataDir)}
          >
            <FolderOpen size={14} /> {t("打开数据目录")}
          </button>
        </div>
      </div>
      {loadError && <div className="storage-error">{loadError}</div>}
      {usage?.items.map((item) => (
        <div className="path-row storage-item" data-storage-item={item.id} key={item.id}>
          <div className="storage-item-info">
            <div className="settings-label">{item.label}</div>
            <div className="settings-desc">{item.description}</div>
            <div className="settings-desc mono break" title={item.path}>
              {item.path}
            </div>
            <div className="storage-meta">
              {item.id === "file-backups"
                ? t("{sessions} 个会话 · {files} 个文件 · {bytes}", {
                    sessions: item.sessions ?? 0,
                    files: item.files,
                    bytes: formatBackupBytes(item.bytes),
                  })
                : t("{files} 个文件 · {bytes}", { files: item.files, bytes: formatBackupBytes(item.bytes) })}
              {item.oldestMs !== undefined && ` · ${t("最旧 {time}", { time: formatOldest(item.oldestMs) })}`}
            </div>
            {itemErrors[item.id]?.map((message, index) => (
              <div className="storage-error" key={index}>
                {message}
              </div>
            ))}
          </div>
          <button
            type="button"
            className="ghost-btn storage-clear-btn"
            data-storage-clear={item.id}
            disabled={clearing !== null || !actionable(item)}
            onClick={() => void clearItem(item)}
          >
            <Trash2 size={14} /> {clearing === item.id ? t("清理中…") : t("清理")}
          </button>
        </div>
      ))}
    </div>
  );
}
