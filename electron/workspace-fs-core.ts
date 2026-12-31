import * as fs from "node:fs";
import * as path from "node:path";
import { t } from "./i18n";

/** Only heavy VCS/dependency directories are hidden; everything else (including dotfiles and dist/out) stays visible. */
export const IGNORED_DIR_NAMES: Record<string, true> = {
  ".git": true,
  node_modules: true,
};

export const MAX_TEXT_BYTES = 2 * 1024 * 1024;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DIR_ENTRIES = 2000;

export interface FsEntry {
  name: string;
  path: string;
  kind: "dir" | "file";
  ext?: string;
}

export interface FsListResult {
  entries: FsEntry[];
  truncated: boolean;
}

export type FsReadResult =
  | { kind: "text"; content: string; language: string; size: number }
  | { kind: "image"; dataUrl: string; mime: string; size: number }
  | { kind: "binary"; size: number }
  | { kind: "too-large"; size: number; limit: number };

const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".svg": "image/svg+xml",
};

const LANGUAGE_BY_EXT: Record<string, string> = {
  ".js": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".jsx": "javascript",
  ".ts": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".tsx": "typescript",
  ".json": "json",
  ".jsonc": "json",
  ".css": "css",
  ".scss": "scss",
  ".less": "less",
  ".html": "xml",
  ".htm": "xml",
  ".xml": "xml",
  ".svg": "xml",
  ".md": "markdown",
  ".markdown": "markdown",
  ".py": "python",
  ".go": "go",
  ".rs": "rust",
  ".java": "java",
  ".c": "c",
  ".h": "c",
  ".cpp": "cpp",
  ".cc": "cpp",
  ".hpp": "cpp",
  ".cs": "csharp",
  ".php": "php",
  ".rb": "ruby",
  ".swift": "swift",
  ".kt": "kotlin",
  ".sh": "bash",
  ".bash": "bash",
  ".zsh": "bash",
  ".ps1": "powershell",
  ".yml": "yaml",
  ".yaml": "yaml",
  ".toml": "ini",
  ".ini": "ini",
  ".sql": "sql",
  ".dockerfile": "dockerfile",
};

function normalizeRelative(rel: string): string {
  const raw = String(rel ?? "").replace(/\\/g, "/").replace(/^\/+/, "");
  if (!raw || raw === ".") return "";
  if (raw.includes("\0")) throw new Error(t("非法路径"));
  if (/^[a-zA-Z]:/.test(raw)) throw new Error(t("路径超出工作区"));
  const parts = raw.split("/");
  if (parts.some((part) => part === "..")) throw new Error(t("路径超出工作区"));
  return parts.filter((part) => part && part !== ".").join("/");
}

/** Resolve a workspace-relative path or an absolute path inside the workspace; lexical escapes are rejected. */
export function resolveWorkspacePath(workspace: string, rel: string): string {
  const root = path.resolve(workspace);
  const raw = String(rel ?? "");
  if (raw.includes("\0")) throw new Error(t("非法路径"));
  const windowsAbsolute = /^[a-zA-Z]:[\\/]/.test(raw) || raw.startsWith("\\\\");
  if (path.isAbsolute(raw) || windowsAbsolute) {
    if (process.platform !== "win32" && windowsAbsolute && !path.isAbsolute(raw)) throw new Error(t("路径超出工作区"));
    const target = path.resolve(raw);
    const relative = path.relative(root, target);
    if (relative !== "" && (relative.startsWith("..") || path.isAbsolute(relative))) throw new Error(t("路径超出工作区"));
    return target;
  }
  const target = path.resolve(root, normalizeRelative(raw));
  const relative = path.relative(root, target);
  if (relative !== "" && (relative.startsWith("..") || path.isAbsolute(relative))) throw new Error(t("路径超出工作区"));
  return target;
}

/** Verify an existing path's real location (following symlinks/junctions) is still inside the workspace. */
export function assertRealPathInside(workspace: string, target: string): void {
  const rootReal = fs.realpathSync(path.resolve(workspace));
  const targetReal = fs.realpathSync(target);
  const relative = path.relative(rootReal, targetReal);
  if (relative !== "" && (relative.startsWith("..") || path.isAbsolute(relative))) throw new Error(t("路径超出工作区"));
}

export function listWorkspaceDir(workspace: string, rel: string): FsListResult {
  const root = path.resolve(workspace);
  const target = resolveWorkspacePath(root, rel);
  assertRealPathInside(root, target);
  const stat = fs.statSync(target);
  if (!stat.isDirectory()) throw new Error(t("不是目录"));
  const dirents = fs.readdirSync(target, { withFileTypes: true });
  const entries: FsEntry[] = [];
  let truncated = false;
  for (const dirent of dirents) {
    const name = dirent.name;
    if (IGNORED_DIR_NAMES[name]) continue;
    const full = path.join(target, name);
    let isDir = dirent.isDirectory();
    if (dirent.isSymbolicLink()) {
      try {
        const real = fs.statSync(full);
        isDir = real.isDirectory();
      } catch {
        continue;
      }
    }
    const relPath = path.relative(root, full).replace(/\\/g, "/");
    if (!relPath) continue;
    entries.push({
      name,
      path: relPath,
      kind: isDir ? "dir" : "file",
      ext: isDir ? undefined : path.extname(name).toLowerCase() || undefined,
    });
  }
  entries.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === "dir" ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" });
  });
  if (entries.length > MAX_DIR_ENTRIES) {
    truncated = true;
    entries.length = MAX_DIR_ENTRIES;
  }
  return { entries, truncated };
}

/** True when the buffer looks like binary data rather than UTF-8/GB18030 text. */
export function isBinaryBuffer(buffer: Buffer): boolean {
  const head = buffer.subarray(0, Math.min(buffer.length, 8192));
  if (head.includes(0)) return true;
  if (decodeTextBuffer(buffer) !== null) return false;
  return true;
}

/**
 * Decode text as UTF-8 first, then GB18030 for legacy Chinese files. Returns null when the bytes look
 * binary (invalid in both encodings or too many control characters).
 */
export function decodeTextBuffer(buffer: Buffer): string | null {
  if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) return null;
  for (const encoding of ["utf-8", "gb18030"] as const) {
    try {
      const text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
      const sample = text.slice(0, 8192);
      let control = 0;
      for (let i = 0; i < sample.length; i += 1) {
        const code = sample.charCodeAt(i);
        if (code === 0) return null;
        if (code < 9 || (code > 13 && code < 32 && code !== 27)) control += 1;
      }
      if (sample.length === 0 || control / sample.length < 0.05) return text;
    } catch {
      /* try next encoding */
    }
  }
  return null;
}

export function languageForExt(ext: string): string {
  return LANGUAGE_BY_EXT[ext.toLowerCase()] ?? "plaintext";
}

export function imageMimeForExt(ext: string): string | undefined {
  return IMAGE_MIME[ext.toLowerCase()];
}

export function readWorkspaceFile(workspace: string, rel: string): FsReadResult {
  const root = path.resolve(workspace);
  const target = resolveWorkspacePath(root, rel);
  assertRealPathInside(root, target);
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new Error(t("不是文件"));
  const ext = path.extname(target).toLowerCase();
  const mime = imageMimeForExt(ext);
  if (mime) {
    if (stat.size > MAX_IMAGE_BYTES) return { kind: "too-large", size: stat.size, limit: MAX_IMAGE_BYTES };
    const buffer = fs.readFileSync(target);
    return { kind: "image", dataUrl: `data:${mime};base64,${buffer.toString("base64")}`, mime, size: stat.size };
  }
  if (stat.size > MAX_TEXT_BYTES) return { kind: "too-large", size: stat.size, limit: MAX_TEXT_BYTES };
  const buffer = fs.readFileSync(target);
  const text = decodeTextBuffer(buffer);
  if (text === null) return { kind: "binary", size: stat.size };
  return { kind: "text", content: text, language: languageForExt(ext), size: stat.size };
}
