import { memo, useEffect, useState } from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { api, unwrap } from "../bridge";
import type { ImagePreviewInput, Toast } from "../types";
import { isInternalUrl, parseInternalUrls } from "../lib/internalUrls";
import { InternalUrlChip } from "./InternalUrl";
import { t } from "../lib/i18n";

interface MarkdownProps {
  text: string;
  searchScope?: string;
  workspace?: string;
  onOpenImage?: (image: ImagePreviewInput) => void;
  onOpenImagePath?: (path: string) => void;
  onOpenInternalUrl?: (url: string) => boolean;
  onToast?: (kind: Toast["kind"], message: string, title?: string) => void;
}

const IMAGE_PATH_RE = /\.(png|jpe?g|gif|webp|bmp|ico|svg)$/i;
const DIRECT_IMAGE_RE = /^data:/i;
const REMOTE_IMAGE_RE = /^https?:/i;

function childrenText(children: unknown): string {
  if (typeof children === "string") return children;
  if (Array.isArray(children)) return children.map((child) => (typeof child === "string" ? child : "")).join("");
  return "";
}

function isImagePath(text: string): boolean {
  const value = text.trim();
  if (!value || value.length > 500 || /[\r\n]/.test(value)) return false;
  if (/\s/.test(value) && !/[\\/]/.test(value)) return false;
  return IMAGE_PATH_RE.test(value);
}

function markdownUrlTransform(url: string, key: string): string | null {
  if (key === "src" && (isImagePath(url) || /^data:image\//i.test(url))) return url;
  if (key === "href" && isInternalUrl(url)) return url;
  return defaultUrlTransform(url);
}

interface MarkdownAstNode {
  type?: unknown;
  value?: unknown;
  url?: unknown;
  children?: MarkdownAstNode[];
}

function isMarkdownAstNode(value: unknown): value is MarkdownAstNode {
  return !!value && typeof value === "object";
}

function remarkInternalUrls() {
  return (tree: unknown) => {
    const visit = (node: MarkdownAstNode) => {
      if (!Array.isArray(node.children)) return;
      if (typeof node.type === "string" && ["code", "inlineCode", "link", "image", "html", "definition"].includes(node.type)) {
        return;
      }
      const next: MarkdownAstNode[] = [];
      for (const child of node.children) {
        if (child.type === "text" && typeof child.value === "string") {
          const segments = parseInternalUrls(child.value);
          if (segments.some((segment) => segment.type === "url")) {
            for (const segment of segments) {
              if (segment.type === "url") {
                next.push({ type: "link", url: segment.url, children: [{ type: "text", value: segment.url }] });
              } else if (segment.text) {
                next.push({ type: "text", value: segment.text });
              }
            }
            continue;
          }
        }
        visit(child);
        next.push(child);
      }
      node.children = next;
    };
    if (isMarkdownAstNode(tree)) visit(tree);
  };
}

function MarkdownImage({
  workspace,
  src,
  alt,
  onOpenImage,
}: {
  workspace?: string;
  src: string;
  alt: string;
  onOpenImage?: (image: ImagePreviewInput) => void;
}) {
  const direct = DIRECT_IMAGE_RE.test(src);
  const remote = REMOTE_IMAGE_RE.test(src);
  const [loaded, setLoaded] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setLoaded(null);
    if (direct || remote || !workspace) return;
    let canceled = false;
    unwrap(api.fsRead(workspace, src))
      .then((result) => {
        if (canceled) return;
        if (result.kind === "image") setLoaded(result.dataUrl);
        else setFailed(true);
      })
      .catch(() => {
        if (!canceled) setFailed(true);
      });
    return () => {
      canceled = true;
    };
  }, [direct, remote, workspace, src]);

  if (remote) {
    return (
      <a
        href={src}
        title={t("在浏览器中打开图片")}
        onClick={(event) => {
          event.preventDefault();
          void api.openExternal(src);
        }}
      >
        {alt || src}
      </a>
    );
  }
  if (!direct && !workspace) return <img src={src} alt={alt} />;
  if (failed && !direct) return <span className="markdown-image-missing">{alt || src}</span>;
  const finalSrc = direct ? src : loaded;
  if (!finalSrc) return null;

  const name = direct ? alt || t("图片") : src.replace(/\\/g, "/").split("/").pop() || alt || t("图片");
  const preview: ImagePreviewInput = {
    src: finalSrc,
    name,
    ...(direct ? {} : { path: src }),
  };
  const image = <img src={finalSrc} alt={alt} />;
  if (!onOpenImage) return image;
  return (
    <button
      type="button"
      className="markdown-image-button"
      title={t("点击在右侧栏预览")}
      onClick={() => onOpenImage(preview)}
    >
      {image}
    </button>
  );
}

export const Markdown = memo(function Markdown({
  text,
  searchScope,
  workspace,
  onOpenImage,
  onOpenImagePath,
  onOpenInternalUrl,
  onToast,
}: MarkdownProps) {
  return (
    <div className="markdown" data-chat-search-scope={searchScope}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkInternalUrls]}
        rehypePlugins={[rehypeHighlight]}
        urlTransform={markdownUrlTransform}
        components={{
          a: ({ href, children }) => {
            if (href && isInternalUrl(href)) {
              return <InternalUrlChip url={href} onOpenInternalUrl={onOpenInternalUrl} onToast={onToast} />;
            }
            return (
              <a
                href={href}
                onClick={(event) => {
                  event.preventDefault();
                  if (href) void api.openExternal(href);
                }}
              >
                {children}
              </a>
            );
          },
          code: ({ node: _node, className, children, ...rest }) => {
            const raw = childrenText(children);
            const isBlock = /\blanguage-/.test(className ?? "") || raw.includes("\n");
            const path = raw.trim();
            if (!isBlock && isInternalUrl(path)) {
              return <InternalUrlChip url={path} onOpenInternalUrl={onOpenInternalUrl} onToast={onToast} />;
            }
            if (!isBlock && onOpenImagePath && isImagePath(path)) {
              return (
                <button
                  type="button"
                  className="markdown-image-link"
                  title={t("点击预览 {path}", { path: path })}
                  onClick={() => onOpenImagePath(path)}
                >
                  <code className={className} {...rest}>
                    {children}
                  </code>
                </button>
              );
            }
            return (
              <code className={className} {...rest}>
                {children}
              </code>
            );
          },
          img: ({ node: _node, src, alt }) => {
            if (!src) return null;
            return <MarkdownImage workspace={workspace} src={src} alt={alt ?? ""} onOpenImage={onOpenImage} />;
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
});
