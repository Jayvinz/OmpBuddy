import * as fs from "node:fs";
import * as path from "node:path";
import { writeFileAtomicSync } from "./store";

/** Bump when a new onboarding step is added; mirrors CLI `setupVersion`. */
export const CURRENT_SETUP_VERSION = 1;

export interface SetupState {
  version: 1;
  completedVersion: number;
  skippedVersion?: number;
  /** Set by `setup:reset` to force-show the wizard regardless of completion/skip/env. */
  forced: boolean;
  /** True when `PB_SKIP_SETUP` suppresses automatic display (does not block manual reset). */
  suppressed: boolean;
  updatedAt?: string;
}

function setupSkipEnvEnabled(value: string | undefined): boolean {
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  return normalized !== "" && normalized !== "0" && normalized !== "false" && normalized !== "no";
}

export function isSetupSuppressed(env: NodeJS.ProcessEnv = process.env): boolean {
  return setupSkipEnvEnabled(env.PB_SKIP_SETUP);
}

export function defaultSetupState(suppressed = isSetupSuppressed()): SetupState {
  return { version: 1, completedVersion: 0, forced: false, suppressed };
}

export function setupStateFile(userDataDir: string): string {
  return path.join(userDataDir, "setup-state.json");
}

function normalizeSetupState(raw: unknown, suppressed: boolean): SetupState | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const completed = Number.isSafeInteger(record.completedVersion) && Number(record.completedVersion) >= 0
    ? Number(record.completedVersion)
    : 0;
  const skipped = Number.isSafeInteger(record.skippedVersion) && Number(record.skippedVersion) >= 0
    ? Number(record.skippedVersion)
    : undefined;
  return {
    version: 1,
    completedVersion: completed,
    ...(skipped !== undefined ? { skippedVersion: skipped } : {}),
    forced: record.forced === true,
    suppressed,
    ...(typeof record.updatedAt === "string" ? { updatedAt: record.updatedAt } : {}),
  };
}

export function readSetupState(userDataDir: string, env: NodeJS.ProcessEnv = process.env): SetupState {
  const suppressed = isSetupSuppressed(env);
  const file = setupStateFile(userDataDir);
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
    const normalized = normalizeSetupState(raw, suppressed);
    if (normalized) return normalized;
    throw new Error("invalid setup state");
  } catch {
    if (fs.existsSync(file)) {
      try {
        fs.renameSync(file, `${file}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`);
      } catch {
        /* best-effort preservation */
      }
    }
    return defaultSetupState(suppressed);
  }
}

export interface SetupStatePatch {
  completedVersion?: number;
  skippedVersion?: number;
  forced?: boolean;
  /** Explicitly remove a previous skip marker (used by manual reopen). */
  clearSkipped?: boolean;
}

export function writeSetupState(
  userDataDir: string,
  patch: SetupStatePatch,
  env: NodeJS.ProcessEnv = process.env,
): SetupState {
  const current = readSetupState(userDataDir, env);
  const next: SetupState = {
    version: 1,
    completedVersion: patch.completedVersion ?? current.completedVersion,
    suppressed: current.suppressed,
    forced: patch.forced ?? false,
    updatedAt: new Date().toISOString(),
  };
  if (patch.clearSkipped || patch.completedVersion !== undefined) {
    // Completion or explicit reset supersedes an older skip marker.
  } else if (patch.skippedVersion !== undefined) next.skippedVersion = patch.skippedVersion;
  else if (current.skippedVersion !== undefined) next.skippedVersion = current.skippedVersion;
  writeFileAtomicSync(setupStateFile(userDataDir), `${JSON.stringify(next, null, 2)}\n`);
  return next;
}
