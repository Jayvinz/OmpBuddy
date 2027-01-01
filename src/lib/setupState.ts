import type { SetupState } from "../types";

export const CURRENT_SETUP_VERSION = 1;

export interface SetupSignals {
  hasCredentials: boolean;
  hasDefaultModel: boolean;
}

export type SetupDecision = "show" | "silent-complete" | "hide";

/** Mirror of `electron/setup-state.ts` `decideSetupAutoShow` for the renderer. */
export function decideSetupAutoShow(state: SetupState, signals: SetupSignals): SetupDecision {
  if (state.forced) return "show";
  if (state.suppressed) return "hide";
  if (state.completedVersion >= CURRENT_SETUP_VERSION) return "hide";
  if ((state.skippedVersion ?? 0) >= CURRENT_SETUP_VERSION) return "hide";
  if (signals.hasCredentials && signals.hasDefaultModel) return "silent-complete";
  return "show";
}

export type OnboardingStep = 1 | 2 | 3;

/** Adaptive entry step: already-connected users go straight to the default-model step. */
export function initialOnboardingStep(signals: SetupSignals): OnboardingStep {
  return signals.hasCredentials ? 3 : 1;
}
