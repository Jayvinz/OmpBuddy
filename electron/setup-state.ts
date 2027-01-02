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
  /** True when `OB_SKIP_SETUP` suppresses automatic display (does not block manual reset). */
  suppressed: boolean;
  /** Local calendar date (YYYY-MM-DD) of the last automatic wizard popup. */
  autoShowDate?: string;
  /** Consecutive days the wizard was auto-shown and left unresolved. */
  autoShowStreak?: number;
  updatedAt?: string;
}

function setupSkipEnvEnabled(value: string | undefined): boolean {
  if (value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  return normalized !== "" && normalized !== "0" && normalized !== "false" && normalized !== "no";
}

export function isSetupSuppressed(env: NodeJS.ProcessEnv = process.env): boolean {
  return setupSkipEnvEnabled(env.OB_SKIP_SETUP);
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
  const autoShowDate = typeof record.autoShowDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(record.autoShowDate)
    ? record.autoShowDate
    : undefined;
  const autoShowStreak = Number.isSafeInteger(record.autoShowStreak) && Number(record.autoShowStreak) >= 0
    ? Number(record.autoShowStreak)
    : undefined;
  return {
    version: 1,
    completedVersion: completed,
    ...(skipped !== undefined ? { skippedVersion: skipped } : {}),
    forced: record.forced === true,
    suppressed,
    ...(autoShowDate !== undefined ? { autoShowDate } : {}),
    ...(autoShowStreak !== undefined ? { autoShowStreak } : {}),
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
  autoShowDate?: string;
  autoShowStreak?: number;
  clearAutoShow?: boolean;
}

export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isNextCalendarDay(prev: string, today: string): boolean {
  const prevDate = new Date(`${prev}T00:00:00`);
  const todayDate = new Date(`${today}T00:00:00`);
  if (Number.isNaN(prevDate.getTime()) || Number.isNaN(todayDate.getTime())) return false;
  return Math.round((todayDate.getTime() - prevDate.getTime()) / 86_400_000) === 1;
}

/** Closing the wizard ("later"): clears a manual forced flag; legacy forced states get today stamped. */
export function closeSetupWizard(
  userDataDir: string,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): SetupState {
  const current = readSetupState(userDataDir, env);
  if (current.forced && !current.autoShowDate) {
    return writeSetupState(userDataDir, { autoShowDate: localDateKey(now) }, env);
  }
  return writeSetupState(userDataDir, {}, env);
}

/** Records one automatic wizard popup: at most once per local day, streak grows on consecutive days. */
export function recordSetupAutoShow(
  userDataDir: string,
  env: NodeJS.ProcessEnv = process.env,
  now: Date = new Date(),
): SetupState {
  const current = readSetupState(userDataDir, env);
  const today = localDateKey(now);
  if (current.autoShowDate === today) return current;
  const streak =
    current.autoShowDate && isNextCalendarDay(current.autoShowDate, today)
      ? (current.autoShowStreak ?? 0) + 1
      : 1;
  return writeSetupState(userDataDir, { autoShowDate: today, autoShowStreak: streak }, env);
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
  if (!patch.clearAutoShow) {
    const autoShowDate = patch.autoShowDate ?? current.autoShowDate;
    const autoShowStreak = patch.autoShowStreak ?? current.autoShowStreak;
    if (autoShowDate !== undefined) next.autoShowDate = autoShowDate;
    if (autoShowStreak !== undefined) next.autoShowStreak = autoShowStreak;
  }
  writeFileAtomicSync(setupStateFile(userDataDir), `${JSON.stringify(next, null, 2)}\n`);
  return next;
}
