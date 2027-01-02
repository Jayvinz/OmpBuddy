import * as fs from "node:fs";
import * as path from "node:path";

export type CloneUrlReason =
  | "请输入 Git 仓库地址"
  | "仓库地址过长（最多 2048 个字符）"
  | "仓库地址不能以 - 开头"
  | "仓库地址不能包含空白或换行"
  | "不支持的 Git 仓库地址（仅支持 https / http / ssh / git / file 或 git@host:path）"
  | "无效的 Git 仓库地址";
export type CloneUrlParseResult = { ok: true; url: string } | { ok: false; reason: CloneUrlReason };

const MAX_CLONE_URL_LENGTH = 2048;
const MAX_REPO_NAME_LENGTH = 100;
const ALLOWED_SCHEMES: Record<string, true> = { https: true, http: true, ssh: true, git: true, file: true };
const SCP_URL_PATTERN = /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+:[^\s]+$/;
const URL_USERINFO_PATTERN = /([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi;
const UNSUPPORTED_URL_REASON: CloneUrlReason = "不支持的 Git 仓库地址（仅支持 https / http / ssh / git / file 或 git@host:path）";
const INVALID_DESTINATION_REASON = "无效的目标目录";

export function parseCloneUrl(raw: string): CloneUrlParseResult {
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return { ok: false, reason: "请输入 Git 仓库地址" };
  if (trimmed.length > MAX_CLONE_URL_LENGTH) return { ok: false, reason: "仓库地址过长（最多 2048 个字符）" };
  if (trimmed.startsWith("-")) return { ok: false, reason: "仓库地址不能以 - 开头" };
  if (/ext::/i.test(trimmed)) return { ok: false, reason: UNSUPPORTED_URL_REASON };
  if (/[\s\u0000-\u001f\u007f]/.test(trimmed)) return { ok: false, reason: "仓库地址不能包含空白或换行" };
  if (SCP_URL_PATTERN.test(trimmed)) return { ok: true, url: trimmed };

  const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(trimmed);
  if (!schemeMatch) return { ok: false, reason: UNSUPPORTED_URL_REASON };
  const scheme = schemeMatch[1].toLowerCase();
  if (!ALLOWED_SCHEMES[scheme]) return { ok: false, reason: UNSUPPORTED_URL_REASON };

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: "无效的 Git 仓库地址" };
  }
  const pathname = parsed.pathname;
  if (!pathname || pathname === "/") return { ok: false, reason: "无效的 Git 仓库地址" };
  if (scheme !== "file" && !parsed.hostname) return { ok: false, reason: "无效的 Git 仓库地址" };
  return { ok: true, url: trimmed };
}

export function repoNameFromUrl(url: string): string | null {
  const text = typeof url === "string" ? url.trim() : "";
  if (!text) return null;

  let pathPart: string;
  const scp = /^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+:(.+)$/.exec(text);
  if (scp) {
    pathPart = scp[1].split(/[?#]/)[0];
  } else {
    const schemeUrl = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/([^/?#]*)([^?#]*)/.exec(text);
    if (schemeUrl) {
      pathPart = schemeUrl[2];
    } else {
      pathPart = text.split(/[?#]/)[0];
    }
  }

  const trimmedPath = pathPart.replace(/[\\/]+$/, "");
  if (!trimmedPath) return null;
  const segment = trimmedPath.split(/[\\/]/).pop() ?? "";
  const withoutGit = segment.replace(/\.git$/i, "");
  const cleaned = withoutGit.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[.-]+|[.-]+$/g, "");
  if (!cleaned || cleaned === "." || cleaned === "..") return null;
  if ([...cleaned].length > MAX_REPO_NAME_LENGTH) return null;
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(cleaned.split(".")[0])) return null;
  return cleaned;
}

function splitAbsolutePath(value: string): { root: string; rest: string[] } | null {
  const drive = /^([A-Za-z]):[\\/](.*)$/.exec(value);
  if (drive) return { root: `${drive[1]}:\\`, rest: drive[2].split(/[\\/]+/) };
  if (value.startsWith("\\\\")) {
    const unc = /^\\\\([^\\/]+)\\+([^\\/]+)(?:\\+(.*))?$/.exec(value);
    if (!unc) return null;
    return { root: `\\\\${unc[1]}\\${unc[2]}`, rest: (unc[3] ?? "").split(/[\\/]+/) };
  }
  if (value.startsWith("/")) return { root: "/", rest: value.slice(1).split("/") };
  return null;
}

export function cloneDestination(baseDir: string, name: string): string {
  const base = typeof baseDir === "string" ? baseDir.trim() : "";
  const clean = typeof name === "string" ? name.trim() : "";
  const invalid = () => new Error(INVALID_DESTINATION_REASON);
  if (!base || !clean) throw invalid();
  if (clean === "." || clean === ".." || /[\\/:*?"<>|\u0000-\u001f\u007f]/.test(clean)) throw invalid();
  const split = splitAbsolutePath(base);
  if (!split) throw invalid();

  const parts: string[] = [];
  for (const part of split.rest) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (parts.length > 0) parts.pop();
      continue;
    }
    parts.push(part);
  }
  const sep = split.root.includes("\\") ? "\\" : "/";
  const normalizedBase = split.root + parts.join(sep);
  const prefix = normalizedBase.endsWith(sep) ? normalizedBase : normalizedBase + sep;
  const target = prefix + clean;
  if (target.length > prefix.length && target.startsWith(prefix)) return target;
  throw invalid();
}

/** Remove a freshly cloned directory after the user cancels its trust prompt. */
export function discardClonedWorkspace(baseDir: string, folder: string): void {
  const base = typeof baseDir === "string" ? baseDir.trim() : "";
  const rawTarget = typeof folder === "string" ? folder.trim() : "";
  const invalid = () => new Error(INVALID_DESTINATION_REASON);
  if (!base || !rawTarget || !path.isAbsolute(base) || !path.isAbsolute(rawTarget)) throw invalid();
  const resolvedBase = path.resolve(base);
  const target = path.resolve(rawTarget);
  const parent = path.dirname(target);
  const sameParent =
    process.platform === "win32"
      ? parent.toLowerCase() === resolvedBase.toLowerCase()
      : parent === resolvedBase;
  if (!sameParent || target === resolvedBase) throw invalid();
  if (!fs.existsSync(target)) return;
  const stat = fs.lstatSync(target);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalid();
  if (!fs.existsSync(path.join(target, ".git"))) throw invalid();
  fs.rmSync(target, { recursive: true, force: true });
}

export function sanitizeCloneError(message: string, url = ""): string {
  let text = typeof message === "string" ? message.trim() : "";
  if (url) {
    const safeUrl = url.replace(URL_USERINFO_PATTERN, "$1");
    if (safeUrl !== url) text = text.split(url).join(safeUrl);
  }
  text = text.replace(URL_USERINFO_PATTERN, "$1");
  return text.length > 400 ? text.slice(-400) : text;
}
