import { useEffect, useMemo, useState } from "react";
import hljs from "highlight.js/lib/common";
import { Copy, FolderOpen, History, Loader2 } from "lucide-react";
import { api, unwrap } from "../../bridge";
import type { FsReadResult, Toast } from "../../types";
import { ImageCanvas } from "./ImagePreviewTab";
import { t } from "../../lib/i18n";

interface FilePreviewTabProps {
  workspace: string;
  path: string;
  fsRevision?: number;
  onOpenVersions?: (path: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

export function FilePreviewTab({ workspace, path, fsRevision = 0, onOpenVersions, onToast }: FilePreviewTabProps) {
  const [result, setResult] = useState<FsReadResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!workspace || !path) return;
    let canceled = false;
    setLoading(true);
    setError("");
    setResult(null);
    unwrap(api.fsRead(workspace, path))
      .then((data) => {
        if (!canceled) setResult(data);
      })
      .catch((err) => {
        if (!canceled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!canceled) setLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [workspace, path, fsRevision]);

  const highlighted = useMemo(() => {
    if (!result || result.kind !== "text") return "";
    const language = result.language;
    if (language && language !== "plaintext" && hljs.getLanguage(language)) {
      try {
        return hljs.highlight(result.content, { language, ignoreIllegals: true }).value;
      } catch {
        /* fall back to escaped text */
      }
    }
    return result.content.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }, [result]);

  const copyPath = async () => {
    try {
      await api.writeClipboard(path);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };

  const reveal = async () => {
    try {
      await unwrap(api.fsReveal(workspace, path));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("打开失败"));
    }
  };

  return (
    <div className="rp-file-preview">
      <div className="rp-toolbar rp-file-toolbar">
        <span className="rp-toolbar-title rp-file-path" title={path}>
          {path}
        </span>
        <button type="button" className="rp-icon-btn" title={copied ? t("已复制") : t("复制文件路径")} onClick={() => void copyPath()}>
          <Copy size={14} />
        </button>
        <button type="button" className="rp-icon-btn" title={t("在资源管理器中显示")} onClick={() => void reveal()}>
          <FolderOpen size={14} />
        </button>
        <button
          type="button"
          className="rp-icon-btn"
          title={t("历史版本")}
          aria-label={t("历史版本")}
          onClick={() => onOpenVersions?.(path)}
        >
          <History size={14} />
        </button>
      </div>
      <div className="rp-file-body">
        {loading && (
          <div className="rp-empty">
            <Loader2 size={16} className="spin" /> {t("正在读取文件…")}</div>
        )}
        {!loading && error && <div className="rp-empty rp-error">{t("无法加载文件：")}{error}</div>}
        {!loading && result?.kind === "text" && (
          <>
            <div className="rp-file-meta">
              {result.language} · {formatBytes(result.size)}
            </div>
            <pre className="rp-code">
              <code className="hljs" dangerouslySetInnerHTML={{ __html: highlighted }} />
            </pre>
          </>
        )}
        {!loading && result?.kind === "image" && (
          <>
            <div className="rp-file-meta">{formatBytes(result.size)}</div>
            <ImageCanvas src={result.dataUrl} alt={path} />
          </>
        )}
        {!loading && result?.kind === "binary" && (
          <div className="rp-empty">{t("这是二进制文件，无法以文本方式预览（")}{formatBytes(result.size)}{t("）。")}</div>
        )}
        {!loading && result?.kind === "too-large" && (
          <div className="rp-empty">
            {t("文件过大（")}{formatBytes(result.size)}{t("，上限")}{" "}{formatBytes(result.limit)}{t("），请在系统中打开查看。")}</div>
        )}
      </div>
    </div>
  );
}
