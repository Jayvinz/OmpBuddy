import * as fs from "node:fs";
import * as path from "node:path";
import { t } from "./i18n";

export type AppVariant = "debug" | "prod";

const PROFILE_NAMES: Record<AppVariant, string> = {
  debug: "OmpBuddy-debug",
  prod: "OmpBuddy",
};

const LEGACY_PROFILE_NAMES: Record<AppVariant, string> = {
  debug: "PiBuddy-debug",
  prod: "PiBuddy",
};

export interface AppPaths {
  variant: AppVariant;
  profileName: string;
  userDataDir: string;
  configFile: string;
  logsDir: string;
  ompRoot: string;
  agentDir: string;
  worktreesDir: string;
  workspaceRoot: string;
  defaultWorkspace: string;
  warnings: string[];
}

export interface ResolvePathsOptions {
  variant: AppVariant;
  packaged: boolean;
  appData: string;
  localAppData?: string;
  homeDir: string;
  env?: Record<string, string | undefined>;
}

/** Packaged builds are always prod; unpackaged builds must carry out/<variant>/variant.json. */
export function resolveVariant(options: { packaged: boolean; bundleDir: string }): AppVariant {
  if (options.packaged) return "prod";
  const file = path.join(options.bundleDir, "variant.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as { variant?: unknown };
    if (parsed.variant === "debug" || parsed.variant === "prod") return parsed.variant;
  } catch {
    /* fall through to error */
  }
  throw new Error(t("无法确定构建变体（缺少或损坏 {file}）。请运行 npm run build:debug 或 npm run build:prod", { file: file }));
}

/** Single source of truth for every directory OmpBuddy reads or writes. */
export function resolveAppPaths(options: ResolvePathsOptions): AppPaths {
  const env = options.env ?? {};
  const warnings: string[] = [];
  const profileName = PROFILE_NAMES[options.variant];

  // PB_HOME is a dev/smoke escape hatch only; packaged builds always use the real profile.
  let homeOverride: string | null = null;
  if (!options.packaged) {
    const rawHome = env.PB_HOME?.trim();
    if (rawHome) {
      if (path.isAbsolute(rawHome)) homeOverride = path.resolve(rawHome);
      else warnings.push(t("PB_HOME 必须是绝对路径，已忽略"));
    }
  }

  let userDataDir: string;
  let worktreesDir: string;
  let workspaceRoot: string;
  if (homeOverride) {
    userDataDir = homeOverride;
    worktreesDir = path.join(homeOverride, "worktrees");
    workspaceRoot = path.join(homeOverride, "workspaces");
  } else {
    userDataDir = path.join(options.appData, profileName);
    const local = options.localAppData?.trim();
    if (local && path.isAbsolute(local)) {
      worktreesDir = path.join(local, profileName, "worktrees");
    } else {
      if (local) warnings.push(t("LOCALAPPDATA 不是绝对路径，worktree 目录回退到用户数据目录"));
      worktreesDir = path.join(userDataDir, "worktrees");
    }
    workspaceRoot = path.join(options.homeDir, profileName, "workspaces");
  }

  let defaultWorkspace = workspaceRoot;
  if (!options.packaged) {
    const rawCwd = env.PB_DEFAULT_CWD?.trim();
    if (rawCwd) {
      if (path.isAbsolute(rawCwd)) defaultWorkspace = path.resolve(rawCwd);
      else warnings.push(t("PB_DEFAULT_CWD 必须是绝对路径，已忽略"));
    }
  }

  const ompRoot = path.join(userDataDir, "omp");
  return {
    variant: options.variant,
    profileName,
    userDataDir,
    configFile: path.join(userDataDir, "settings.json"),
    logsDir: path.join(userDataDir, "logs"),
    ompRoot,
    agentDir: path.join(ompRoot, "agent"),
    worktreesDir,
    workspaceRoot,
    defaultWorkspace,
    warnings,
  };
}

/**
 * Renames the legacy %APPDATA%/PiBuddy[-debug] profile to OmpBuddy[-debug] once.
 * Worktree/workspace paths saved inside the profile are left untouched so existing sessions keep working.
 */
export function migrateLegacyUserDataDir(options: ResolvePathsOptions, paths: AppPaths): string[] {
  const env = options.env ?? {};
  if (!options.packaged) {
    const rawHome = env.PB_HOME?.trim();
    if (rawHome && path.isAbsolute(rawHome)) return [];
  }
  const legacyDir = path.join(options.appData, LEGACY_PROFILE_NAMES[options.variant]);
  if (legacyDir === paths.userDataDir) return [];
  const warnings: string[] = [];
  if (!fs.existsSync(paths.userDataDir) && fs.existsSync(legacyDir)) {
    try {
      fs.mkdirSync(path.dirname(paths.userDataDir), { recursive: true });
      fs.renameSync(legacyDir, paths.userDataDir);
    } catch (err) {
      warnings.push(
        `无法迁移旧配置目录 ${legacyDir} → ${paths.userDataDir}：${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }
  return warnings;
}
