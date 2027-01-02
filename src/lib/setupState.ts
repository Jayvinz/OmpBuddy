import type { SetupState } from "../types";

export const CURRENT_SETUP_VERSION = 1;
/** Stop auto-showing the wizard after this many consecutive unhandled days. */
export const SETUP_AUTO_SHOW_MAX_DAYS = 3;

export interface SetupSignals {
  hasCredentials: boolean;
  hasDefaultModel: boolean;
}

export type SetupDecision = "show" | "silent-complete" | "hide";

export function setupLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Mirror of `electron/setup-state.ts` auto-show rules for the renderer.
 * Auto-show at most once per local day and stop after 3 consecutive unhandled days.
 */
export function decideSetupAutoShow(state: SetupState, signals: SetupSignals, today?: string): SetupDecision {
  if (state.forced) return "show";
  if (state.suppressed) return "hide";
  if (state.completedVersion >= CURRENT_SETUP_VERSION) return "hide";
  if ((state.skippedVersion ?? 0) >= CURRENT_SETUP_VERSION) return "hide";
  if (signals.hasCredentials && signals.hasDefaultModel) return "silent-complete";
  const day = today ?? setupLocalDateKey();
  if ((state.autoShowStreak ?? 0) >= SETUP_AUTO_SHOW_MAX_DAYS) return "hide";
  if (state.autoShowDate && state.autoShowDate >= day) return "hide";
  return "show";
}

export type OnboardingStep = 1 | 2 | 3;

/** Adaptive entry step: already-connected users go straight to the default-model step. */
export function initialOnboardingStep(signals: SetupSignals): OnboardingStep {
  return signals.hasCredentials ? 3 : 1;
}
