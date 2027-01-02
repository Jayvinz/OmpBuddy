import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { api, unwrap } from "../../bridge";
import type { FsReadResult, Toast } from "../../types";
import { formatBytes, workspacePathForOpen } from "../../lib/filePreview";
import { t } from "../../lib/i18n";

type MediaReadResult = Extract<FsReadResult, { kind: "media" }>;

interface PreviewFallbackProps {
  workspace: string;
  path: string;
  reason: string;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

export function PreviewFallback({ workspace, path, reason, onToast }: PreviewFallbackProps) {
  const openInSystem = async () => {
    try {
      await unwrap(api.openPath(workspacePathForOpen(workspace, path)));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("打开失败"));
    }
  };
  return (
    <div className="rp-empty rp-error rp-preview-fallback">
      <span>{t("无法在应用内预览此文件（{reason}）。", { reason })}</span>
      <button type="button" className="rp-btn rp-open-system" onClick={() => void openInSystem()}>
        {t("在系统中打开")}
      </button>
    </div>
  );
}

interface MediaPreviewProps {
  workspace: string;
  path: string;
  result: MediaReadResult;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

export function MediaPreview({ workspace, path, result, onToast }: MediaPreviewProps) {
  const [mediaUrl, setMediaUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [fallback, setFallback] = useState<string | null>(null);
  const pdfLoadedRef = useRef(false);

  useEffect(() => {
    if (!workspace || !path) return;
    let canceled = false;
    setLoading(true);
    setFallback(null);
    setMediaUrl("");
    pdfLoadedRef.current = false;
    unwrap(api.fsMediaUrl(workspace, path))
      .then((data) => {
        if (!canceled) setMediaUrl(data.url);
      })
      .catch(() => {
        if (!canceled) setFallback(t("媒体加载失败"));
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [workspace, path]);

  useEffect(() => {
    if (result.media !== "pdf" || !mediaUrl || fallback) return;
    const timer = window.setTimeout(() => {
      if (!pdfLoadedRef.current) setFallback(t("PDF 加载失败"));
    }, 4000);
    return () => window.clearTimeout(timer);
  }, [result.media, mediaUrl, fallback]);

  if (fallback) return <PreviewFallback workspace={workspace} path={path} reason={fallback} onToast={onToast} />;
  if (loading || !mediaUrl) {
    return (
      <div className="rp-empty">
        <Loader2 size={16} className="spin" /> {t("正在读取文件…")}
      </div>
    );
  }
  if (result.media === "pdf") {
    return (
      <div className="rp-media-preview">
        <div className="rp-file-meta">
          PDF · {formatBytes(result.size)}
        </div>
        <iframe
          src={mediaUrl}
          title={path}
          className="rp-pdf-frame"
          onLoad={() => {
            pdfLoadedRef.current = true;
          }}
          onError={() => setFallback(t("PDF 加载失败"))}
        />
      </div>
    );
  }
  return (
    <div className="rp-media-preview">
      <div className="rp-file-meta">
        {result.mime} · {formatBytes(result.size)}
      </div>
      {result.media === "audio" ? (
        <audio
          className="rp-audio"
          controls
          preload="metadata"
          src={mediaUrl}
          onError={() => setFallback(t("媒体加载失败"))}
        />
      ) : (
        <video
          className="rp-video"
          controls
          preload="metadata"
          src={mediaUrl}
          onError={() => setFallback(t("媒体加载失败"))}
        />
      )}
    </div>
  );
}
