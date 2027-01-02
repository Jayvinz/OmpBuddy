import * as fs from "node:fs";
import * as path from "node:path";
import { t } from "./i18n";

export const MAX_PERSONALIZATION_BYTES = 64 * 1024;

export type PersonalizationKind = "personality" | "append";

export interface PersonalizationFileState {
  exists: boolean;
  content: string;
  path: string;
  tooLarge?: boolean;
  error?: string;
}

export interface PersonalizationProjectState {
  exists: boolean;
  path: string;
}

export interface PersonalizationState {
  personalityFile: PersonalizationFileState;
  appendSystem: PersonalizationFileState;
  appendSystemProject: PersonalizationProjectState;
}

export const PERSONALITY_OPTIONS = [
  {
    value: "default",
    label: "默认（简洁、证据优先的工程师）",
    description: "默认风格：回答简洁直接，先给结论与证据，少客套。",
  },
  {
    value: "friendly",
    label: "亲和友善",
    description: "语气更温暖友好，愿意解释背景并给出鼓励。",
  },
  {
    value: "pragmatic",
    label: "高效务实",
    description: "聚焦结果与可执行步骤，减少铺垫与铺陈。",
  },
  {
    value: "none",
    label: "关闭风格块",
    description: "不向系统提示词加入任何风格预设，PERSONALITY.md 也不会生效。",
  },
] as const;

function personalizationPath(agentDir: string, kind: PersonalizationKind): string {
  if (kind !== "personality" && kind !== "append") throw new Error(t("非法的个性化文件类型"));
  const file = kind === "personality" ? "PERSONALITY.md" : "APPEND_SYSTEM.md";
  return path.join(path.resolve(agentDir), file);
}

export function validatePersonalizationText(text: unknown): string | null {
  if (typeof text !== "string") return t("个性化内容格式不正确");
  if (Buffer.byteLength(text, "utf8") > MAX_PERSONALIZATION_BYTES) return t("个性化内容超过 64 KiB 上限");
  return null;
}

export function appendSystemProjectPath(cwd: string): string {
  return path.join(cwd, ".omp", "APPEND_SYSTEM.md");
}

function readFileState(filePath: string): PersonalizationFileState {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { exists: false, content: "", path: filePath };
    return {
      exists: false,
      content: "",
      path: filePath,
      error: t("读取文件失败：{error}", { error: err instanceof Error ? err.message : String(err) }),
    };
  }
  if (stat.isFile() && stat.size > MAX_PERSONALIZATION_BYTES) {
    return {
      exists: true,
      content: "",
      path: filePath,
      tooLarge: true,
      error: t("文件超过 64 KiB，无法在界面中编辑，请恢复默认或手动编辑"),
    };
  }
  try {
    return { exists: true, content: fs.readFileSync(filePath, "utf8"), path: filePath };
  } catch (err) {
    return {
      exists: true,
      content: "",
      path: filePath,
      error: t("读取文件失败：{error}", { error: err instanceof Error ? err.message : String(err) }),
    };
  }
}

export function readPersonalization(agentDir: string, workspace: string): PersonalizationState {
  const personalityPath = personalizationPath(agentDir, "personality");
  const appendPath = personalizationPath(agentDir, "append");
  const workspaceDir = typeof workspace === "string" ? workspace.trim() : "";
  const projectPath = workspaceDir ? appendSystemProjectPath(workspaceDir) : "";
  let projectExists = false;
  if (projectPath) {
    try {
      projectExists = fs.statSync(projectPath).isFile();
    } catch {
      projectExists = false;
    }
  }
  return {
    personalityFile: readFileState(personalityPath),
    appendSystem: readFileState(appendPath),
    appendSystemProject: { exists: projectExists, path: projectPath },
  };
}

function deleteFile(filePath: string): PersonalizationFileState {
  try {
    fs.rmSync(filePath, { force: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
  }
  return { exists: false, content: "", path: filePath };
}

export function writePersonalizationFile(
  agentDir: string,
  kind: PersonalizationKind,
  content: unknown,
): PersonalizationFileState {
  const target = personalizationPath(agentDir, kind);
  const validation = validatePersonalizationText(content);
  if (validation) throw new Error(validation);
  const text = content as string;
  if (text.trim() === "") return deleteFile(target);

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.ompbuddy-tmp-${process.pid}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    fs.writeFileSync(tmp, text, "utf8");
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
  return { exists: true, content: text, path: target };
}

export function resetPersonalizationFile(agentDir: string, kind: PersonalizationKind): PersonalizationFileState {
  return deleteFile(personalizationPath(agentDir, kind));
}
