import { useEffect, useRef, useState, type RefObject } from "react";

/** Debounce a search value (FR-64: <= 120ms). */
export function useDebouncedValue<T>(value: T, delayMs = 120): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

interface DialogA11yOptions<T extends HTMLElement> {
  ref?: RefObject<T>;
  initialFocus?: boolean;
  handleEscape?: boolean;
}

/** Focus trap + Esc + focus restore for modal dialogs and drawers (FR-63). */
export function useDialogA11y<T extends HTMLElement = HTMLDivElement>(
  active: boolean,
  onClose: () => void,
  options: DialogA11yOptions<T> = {},
) {
  const internalRef = useRef<T>(null);
  const ref = options.ref ?? internalRef;
  const initialFocus = options.initialFocus ?? true;
  const handleEscape = options.handleEscape ?? true;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    const prev = document.activeElement as HTMLElement | null;
    const root = ref.current;
    const focusables = () =>
      Array.from(root?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter((el) => el.offsetParent !== null);
    if (initialFocus) focusables()[0]?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Escape") {
        if (!handleEscape) return;
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const activeElement = document.activeElement;
      if (!root?.contains(activeElement)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const current = document.activeElement;
      if (!current || current === document.body || root?.contains(current)) prev?.focus?.();
    };
  }, [active, initialFocus, handleEscape, ref]);

  return ref;
}

/** Slice a long list into pages; returns visible items and a "load more" control state (FR-64). */
export function usePagedCount(total: number, pageSize = 80) {
  const [limit, setLimit] = useState(pageSize);
  useEffect(() => setLimit(pageSize), [total, pageSize]);
  return {
    visible: Math.min(total, limit),
    hasMore: total > limit,
    more: () => setLimit((prev) => prev + pageSize),
  };
}
