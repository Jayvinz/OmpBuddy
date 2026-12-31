import type { Toast } from "../types";
import { parseInternalUrls } from "../lib/internalUrls";

interface InternalUrlProps {
  onOpenInternalUrl?: (url: string) => boolean;
  onToast?: (kind: Toast["kind"], message: string, title?: string) => void;
}

interface InternalUrlChipProps extends InternalUrlProps {
  url: string;
  className?: string;
}

export function InternalUrlChip({ url, className, onOpenInternalUrl, onToast }: InternalUrlChipProps) {
  const handleClick = () => {
    const opened = onOpenInternalUrl?.(url) === true;
    void navigator.clipboard
      .writeText(url)
      .then(() => {
        onToast?.("success", opened ? `已打开面板并复制 ${url}` : `已复制 ${url}`, "内部链接");
      })
      .catch((err) => {
        const message = err instanceof Error ? err.message : String(err);
        onToast?.("error", opened ? `已打开面板，但复制失败：${message}` : `复制失败：${message}`, "内部链接");
      });
  };
  return (
    <button
      type="button"
      className={`internal-url-chip ${className ?? ""}`.trim()}
      title={`内部链接 ${url}（点击复制；skill/memory/agent 会打开对应面板）`}
      onClick={handleClick}
    >
      {url}
    </button>
  );
}

interface InternalUrlTextProps extends InternalUrlProps {
  text: string;
  className?: string;
}

export function InternalUrlText({ text, className, onOpenInternalUrl, onToast }: InternalUrlTextProps) {
  const segments = parseInternalUrls(text);
  if (!segments.some((segment) => segment.type === "url")) return <>{text}</>;
  return (
    <span className={className}>
      {segments.map((segment, index) =>
        segment.type === "url" ? (
          <InternalUrlChip
            key={`${index}-${segment.url}`}
            url={segment.url}
            onOpenInternalUrl={onOpenInternalUrl}
            onToast={onToast}
          />
        ) : (
          <span key={index}>{segment.text}</span>
        ),
      )}
    </span>
  );
}
