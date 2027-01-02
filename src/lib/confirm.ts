import { useEffect, useState } from "react";
import { t } from "./i18n";

/**
 * In-app replacement for window.confirm / window.prompt.
 *
 * Native dialogs freeze the renderer event loop and look different on every OS
 * (NSAlert / Chromium / GTK), so they bypass the app's themed dialog system.
 * Every confirmation or single-line prompt goes through <ConfirmHost />, which
 * is mounted once at the app root and rendered above every other overlay.
 */
export interface ConfirmRequest {
  kind: "confirm" | "prompt";
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Only for kind === "prompt". */
  initialValue?: string;
  placeholder?: string;
  /** Optional validation for prompt input; return an error text to block submit. */
  validate?: (value: string) => string | null;
}

export type ConfirmResult =
  | { confirmed: true; value?: string }
  | { confirmed: false; value?: undefined };

export interface PendingConfirm {
  id: number;
  request: ConfirmRequest;
  resolve: (result: ConfirmResult) => void;
}

let nextId = 1;
let current: PendingConfirm | null = null;
const queue: PendingConfirm[] = [];
const listeners = new Set<(entry: PendingConfirm | null) => void>();

function emit(): void {
  for (const listener of listeners) listener(current);
}

function enqueue(request: ConfirmRequest): Promise<ConfirmResult> {
  return new Promise<ConfirmResult>((resolve) => {
    const entry: PendingConfirm = { id: nextId++, request, resolve };
    if (current) queue.push(entry);
    else {
      current = entry;
      emit();
    }
  });
}

/** Resolve the active request and show the next queued one, if any. */
export function settleConfirm(result: ConfirmResult): void {
  const entry = current;
  if (!entry) return;
  current = queue.shift() ?? null;
  entry.resolve(result);
  emit();
}

/** Ask the user to confirm an action; resolves true only on explicit confirmation. */
export function confirmDialog(options: Omit<ConfirmRequest, "kind">): Promise<boolean> {
  return enqueue({ ...options, kind: "confirm" }).then((result) => result.confirmed === true);
}

/** Ask the user for a single line of text; resolves null when cancelled. */
export function promptDialog(options: Omit<ConfirmRequest, "kind">): Promise<string | null> {
  return enqueue({ ...options, kind: "prompt" }).then((result) => (result.confirmed ? result.value ?? "" : null));
}

/** Drop pending requests without resolving them (tests only). */
export function resetConfirmQueue(): void {
  current = null;
  queue.length = 0;
  emit();
}

export function usePendingConfirm(): PendingConfirm | null {
  const [entry, setEntry] = useState<PendingConfirm | null>(current);
  useEffect(() => {
    listeners.add(setEntry);
    setEntry(current);
    return () => {
      listeners.delete(setEntry);
    };
  }, []);
  return entry;
}

export function confirmLabels(request: ConfirmRequest): { confirm: string; cancel: string } {
  return {
    confirm: request.confirmLabel ?? t("确定"),
    cancel: request.cancelLabel ?? t("取消"),
  };
}
