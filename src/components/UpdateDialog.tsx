import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { api } from "../bridge";
import type { UpdateCheckResult } from "../types";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";
import { Logo } from "./Logo";

export function UpdateDialog({ onClose }: { onClose: () => void }) {
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [error, setError] = useState("");
  const [openError, setOpenError] = useState("");
  const [download, setDownload] = useState<{ received: number; total: number } | null>(null);
  const [downloaded, setDownloaded] = useState<{ path: string; folder: string } | null>(null);
  const [downloadError, setDownloadError] = useState("");
  const downloadingRef = useRef(false);

  useEffect(() => {
    let alive = true;
    void api.checkForUpdates().then((response) => {
      if (!alive) return;
      if (response.ok) setResult(response.data);
      else setError(response.error);
    });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    return api.onUpdateDownloadProgress((payload) => {
      setDownload((current) => (current ? { received: payload.received, total: payload.total } : current));
    });
  }, []);

  useEffect(() => {
    return () => {
      if (downloadingRef.current) void api.cancelUpdateDownload();
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const openRelease = () => {
    if (!result?.releaseUrl) return;
    setOpenError("");
    void api.openExternal(result.releaseUrl).then((response) => {
      if (response.ok) onClose();
      else setOpenError(response.error);
    });
  };

  const startDownload = async () => {
    if (!result?.downloadUrl || !result.assetName || download) return;
    downloadingRef.current = true;
    setDownload({ received: 0, total: 0 });
    setDownloadError("");
    setOpenError("");
    setDownloaded(null);
    const response = await api.downloadUpdate(result.downloadUrl, result.assetName);
    downloadingRef.current = false;
    setDownload(null);
    if (!response.ok) {
      setDownloadError(response.error);
      return;
    }
    if (!response.data.canceled && response.data.path && response.data.folder) {
      setDownloaded({ path: response.data.path, folder: response.data.folder });
    }
  };

  const cancelDownload = () => {
    void api.cancelUpdateDownload();
  };

  const openFolder = () => {
    if (downloaded) void api.openPath(downloaded.folder);
  };

  const hasUpdate = !!result?.hasUpdate && !!result.releaseUrl;
  const canDownload = !!result?.downloadUrl && !!result.assetName;
  let message: ReactNode;
  if (error) {
    message = <span className="update-dialog-error">{t("检查更新失败：{message}", { message: error })}</span>;
  } else if (!result) {
    message = <span className="update-dialog-muted">{t("正在检查更新…")}</span>;
  } else if (download) {
    const percent = download.total > 0 ? ` ${Math.min(100, Math.round((download.received / download.total) * 100))}%` : "";
    message = (
      <span className="update-dialog-muted">
        {t("正在下载…")}
        {percent}
      </span>
    );
  } else if (downloaded) {
    message = <span className="update-dialog-downloaded">{t("已下载到 {path}", { path: downloaded.path })}</span>;
  } else if (downloadError) {
    message = <span className="update-dialog-error">{t("下载失败：{message}", { message: downloadError })}</span>;
  } else if (openError) {
    message = <span className="update-dialog-error">{t("打开链接失败：{message}", { message: openError })}</span>;
  } else if (result.hasUpdate) {
    message = t("发现新版本 {version}", { version: result.latestVersion ?? "" });
  } else {
    message = t("OmpBuddy {version} 已是最新版", { version: result.currentVersion });
  }

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="update-dialog" role="dialog" aria-modal="true" aria-label={t("软件更新")}>
        <div className="update-dialog-head">
          <div className="update-dialog-title">{t("软件更新")}</div>
          <button type="button" className="icon-plain update-dialog-close" aria-label={t("关闭")} onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="update-dialog-body">
          <Logo size={56} />
          <div className="update-dialog-text">{message}</div>
        </div>
        <div className="update-dialog-foot">
          {downloaded ? (
            <>
              <button type="button" className="ghost-btn" onClick={onClose}>
                {t("我知道啦")}
              </button>
              <button type="button" className="primary-btn" onClick={openFolder}>
                {t("打开文件夹")}
              </button>
            </>
          ) : download ? (
            <>
              <button type="button" className="ghost-btn" onClick={cancelDownload}>
                {t("取消下载")}
              </button>
              <button type="button" className="primary-btn" disabled>
                {t("正在下载…")}
              </button>
            </>
          ) : hasUpdate ? (
            <>
              <button type="button" className="ghost-btn" onClick={onClose}>
                {t("我知道啦")}
              </button>
              {canDownload ? (
                <button type="button" className="primary-btn" onClick={() => void startDownload()}>
                  {t("立即下载")}
                </button>
              ) : (
                <button type="button" className="primary-btn" onClick={openRelease}>
                  {t("前往下载")}
                </button>
              )}
            </>
          ) : (
            <button type="button" className="primary-btn" onClick={onClose}>
              {t("我知道啦")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
