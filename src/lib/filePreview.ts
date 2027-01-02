import type { FsReadResult } from "../types";

export type PreviewKind =
  | "markdown"
  | "html"
  | "audio"
  | "video"
  | "pdf"
  | "text"
  | "image"
  | "binary"
  | "too-large"
  | "media";

function extOf(path: string): string {
  const name = String(path ?? "").replace(/\\/g, "/").split("/").pop() ?? "";
  const index = name.lastIndexOf(".");
  return index > 0 ? name.slice(index).toLowerCase() : "";
}

export function previewKindFor(path: string, result: FsReadResult | null | undefined): PreviewKind {
  if (!result) return "media";
  switch (result.kind) {
    case "text": {
      const ext = extOf(path);
      if (ext === ".md" || ext === ".markdown") return "markdown";
      if (ext === ".html" || ext === ".htm") return "html";
      return "text";
    }
    case "image":
      return "image";
    case "binary":
      return "binary";
    case "too-large":
      return "too-large";
    case "media":
      return result.media === "audio" || result.media === "video" || result.media === "pdf" ? result.media : "media";
    default:
      return "media";
  }
}

export function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(1)} MB`;
}

/** Apply the original file's line-ending style to textarea output (DOM normalizes CRLF to LF). */
export function matchEditorLineEndings(text: string, original: string): string {
  if (original.includes("\r\n")) return text.replace(/\r?\n/g, "\r\n");
  if (!original.includes("\r")) return text.replace(/\r\n?/g, "\n");
  return text;
}

/** Build the target path handed to api.openPath from a workspace root and workspace-relative path. */
export function workspacePathForOpen(workspace: string, rel: string): string {
  const value = String(rel ?? "");
  if (/^[a-zA-Z]:[\\/]/.test(value) || value.startsWith("\\\\") || value.startsWith("/")) return value;
  const root = String(workspace ?? "").replace(/[\\/]+$/, "");
  return `${root}/${value.replace(/\\/g, "/")}`;
}
