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

export type TextEncoding = "utf8" | "gb18030";

export type MediaKind = "audio" | "video" | "pdf";

export type FsReadResult =
  | { kind: "text"; content: string; language: string; size: number; encoding: TextEncoding; mtimeMs: number }
  | { kind: "image"; dataUrl: string; mime: string; size: number; mtimeMs: number }
  | { kind: "media"; media: MediaKind; mime: string; size: number }
  | { kind: "binary"; size: number; mtimeMs: number }
  | { kind: "too-large"; size: number; limit: number; mtimeMs: number };

export interface FsMediaResult {
  url: string;
  media: MediaKind;
  mime: string;
}

export interface FsWriteResult {
  mtimeMs: number;
  size: number;
}

export interface FsRenameResult {
  path: string;
}

export function isEditableReadResult(result: FsReadResult | null | undefined): boolean {
  return !!result && result.kind === "text" && result.encoding === "utf8";
}

const WINDOWS_RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

/** Returns a user-facing error message when the name is invalid, or null when it is a valid file name. */
export function validateRenameName(name: string): string | null {
  const value = typeof name === "string" ? name : "";
  if (!value || !value.trim()) return t("名称不能为空");
  if (value.length > 255) return t("名称不能超过 255 个字符");
  if (/[\\/:*?"<>|]/.test(value)) return t("名称包含非法字符");
  if (value === "." || value === "..") return t("名称不能为 . 或 ..");
  if (WINDOWS_RESERVED_NAME.test(value.split(".")[0])) return t("名称是系统保留名，无法使用");
  return null;
}

const MEDIA_INFO: Record<string, { media: MediaKind; mime: string }> = {
  ".mp3": { media: "audio", mime: "audio/mpeg" },
  ".wav": { media: "audio", mime: "audio/wav" },
  ".ogg": { media: "audio", mime: "audio/ogg" },
  ".m4a": { media: "audio", mime: "audio/mp4" },
  ".flac": { media: "audio", mime: "audio/flac" },
  ".aac": { media: "audio", mime: "audio/aac" },
  ".opus": { media: "audio", mime: "audio/opus" },
  ".mp4": { media: "video", mime: "video/mp4" },
  ".webm": { media: "video", mime: "video/webm" },
  ".mov": { media: "video", mime: "video/quicktime" },
  ".m4v": { media: "video", mime: "video/mp4" },
  ".pdf": { media: "pdf", mime: "application/pdf" },
};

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

function decodeTextWithEncoding(buffer: Buffer): { text: string; encoding: TextEncoding } | null {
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
      if (sample.length === 0 || control / sample.length < 0.05) {
        return { text, encoding: encoding === "utf-8" ? "utf8" : "gb18030" };
      }
    } catch {
      /* try next encoding */
    }
  }
  return null;
}

/**
 * Decode text as UTF-8 first, then GB18030 for legacy Chinese files. Returns null when the bytes look
 * binary (invalid in both encodings or too many control characters).
 */
export function decodeTextBuffer(buffer: Buffer): string | null {
  return decodeTextWithEncoding(buffer)?.text ?? null;
}

export function languageForExt(ext: string): string {
  return LANGUAGE_BY_EXT[ext.toLowerCase()] ?? "plaintext";
}

export function imageMimeForExt(ext: string): string | undefined {
  return IMAGE_MIME[ext.toLowerCase()];
}

export function mediaKindForExt(ext: string): MediaKind | undefined {
  return MEDIA_INFO[ext.toLowerCase()]?.media;
}

export function mediaMimeForExt(ext: string): string | undefined {
  return MEDIA_INFO[ext.toLowerCase()]?.mime;
}

export function readWorkspaceFile(workspace: string, rel: string): FsReadResult {
  const root = path.resolve(workspace);
  const target = resolveWorkspacePath(root, rel);
  assertRealPathInside(root, target);
  const stat = fs.statSync(target);
  if (!stat.isFile()) throw new Error(t("不是文件"));
  const mtimeMs = Math.round(stat.mtimeMs);
  const ext = path.extname(target).toLowerCase();
  const mime = imageMimeForExt(ext);
  if (mime) {
    if (stat.size > MAX_IMAGE_BYTES) return { kind: "too-large", size: stat.size, limit: MAX_IMAGE_BYTES, mtimeMs };
    const buffer = fs.readFileSync(target);
    return { kind: "image", dataUrl: `data:${mime};base64,${buffer.toString("base64")}`, mime, size: stat.size, mtimeMs };
  }
  const media = mediaKindForExt(ext);
  if (media) {
    return { kind: "media", media, mime: mediaMimeForExt(ext) as string, size: stat.size };
  }
  if (stat.size > MAX_TEXT_BYTES) return { kind: "too-large", size: stat.size, limit: MAX_TEXT_BYTES, mtimeMs };
  const buffer = fs.readFileSync(target);
  const decoded = decodeTextWithEncoding(buffer);
  if (decoded === null) return { kind: "binary", size: stat.size, mtimeMs };
  return {
    kind: "text",
    content: decoded.text,
    language: languageForExt(ext),
    size: stat.size,
    encoding: decoded.encoding,
    mtimeMs,
  };
}

function ensureParentInside(root: string, parent: string): void {
  let existing = parent;
  while (!fs.existsSync(existing)) {
    const next = path.dirname(existing);
    if (next === existing) break;
    existing = next;
  }
  assertRealPathInside(root, existing);
  fs.mkdirSync(parent, { recursive: true });
  assertRealPathInside(root, parent);
}

export function writeWorkspaceFile(
  workspace: string,
  rel: string,
  content: string,
  expectedMtimeMs?: number,
): FsWriteResult {
  const root = path.resolve(workspace);
  const target = resolveWorkspacePath(root, rel);
  if (typeof content !== "string") throw new Error(t("文件内容格式不正确"));
  const buffer = Buffer.from(content, "utf8");
  if (buffer.byteLength > MAX_TEXT_BYTES) throw new Error(t("文件过大，无法保存"));
  ensureParentInside(root, path.dirname(target));
  let existing: fs.Stats | null = null;
  try {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink()) throw new Error(t("符号链接文件无法写入"));
    if (!stat.isFile()) throw new Error(t("不是文件"));
    assertRealPathInside(root, target);
    existing = stat;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  if (expectedMtimeMs !== undefined) {
    if (!existing) throw new Error(t("文件不存在"));
    const currentMtimeMs = Math.round(existing.mtimeMs);
    if (currentMtimeMs !== expectedMtimeMs) {
      const err = new Error(t("文件已被其他程序修改")) as Error & {
        code?: string;
        currentMtimeMs?: number;
        data?: Record<string, unknown>;
      };
      err.code = "mtime-conflict";
      err.currentMtimeMs = currentMtimeMs;
      err.data = { currentMtimeMs };
      throw err;
    }
  }
  const tmp = `${target}.ompbuddy-tmp-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    const preservedMode = existing ? existing.mode & 0o777 : undefined;
    fs.writeFileSync(tmp, buffer, preservedMode !== undefined ? { mode: preservedMode } : undefined);
    if (preservedMode !== undefined) {
      try {
        fs.chmodSync(tmp, preservedMode);
      } catch {
        /* best effort on platforms without chmod */
      }
    }
    try {
      fs.renameSync(tmp, target);
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (process.platform === "win32" && (code === "EEXIST" || code === "EPERM" || code === "EACCES")) {
        fs.rmSync(target, { force: true });
        fs.renameSync(tmp, target);
      } else {
        throw err;
      }
    }
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* ignore cleanup failure */
    }
    throw err;
  }
  const stat = fs.statSync(target);
  return { mtimeMs: Math.round(stat.mtimeMs), size: stat.size };
}

export function renameWorkspacePath(workspace: string, fromRel: string, toRel: string): FsRenameResult {
  const root = path.resolve(workspace);
  const from = resolveWorkspacePath(root, fromRel);
  const to = resolveWorkspacePath(root, toRel);
  let fromStat: fs.Stats;
  try {
    fromStat = fs.lstatSync(from);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") throw new Error(t("文件不存在"));
    throw err;
  }
  if (fromStat.isSymbolicLink()) throw new Error(t("符号链接文件无法重命名"));
  if (!fromStat.isFile()) throw new Error(t("不是文件"));
  assertRealPathInside(root, from);
  if (path.dirname(from) !== path.dirname(to)) throw new Error(t("不支持跨目录重命名"));
  const name = path.basename(to);
  const invalid = validateRenameName(name);
  if (invalid) throw new Error(invalid);
  assertRealPathInside(root, path.dirname(to));
  let targetExists = false;
  try {
    fs.lstatSync(to);
    targetExists = true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  if (targetExists) {
    const caseOnly = process.platform === "win32" && from.toLowerCase() === to.toLowerCase() && from !== to;
    if (!caseOnly) throw new Error(t("目标已存在"));
  }
  fs.renameSync(from, to);
  return { path: path.relative(root, to).replace(/\\/g, "/") };
}
