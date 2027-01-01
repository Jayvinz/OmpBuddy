import { useCallback, useEffect, useRef, useState } from "react";
import { pickNextTip } from "../lib/loadingTips";
import { t } from "../lib/i18n";

interface LoadingTipProps {
  tips: string[];
  /** Character rendered between the status text and the tip. */
  divider?: string;
  /** Quiet period before the first tip shows up. */
  initialDelayMs?: number;
  /** How often the tip rotates once visible. */
  rotationIntervalMs?: number;
  /** When provided, renders a hover-revealed "不再显示" button; parent persists the choice. */
  onDismiss?: () => void;
}

/**
 * Streaming status "小尾巴" replicated from WorkBuddy: stays quiet for
 * initialDelayMs, then shows a random tip and rotates it every
 * rotationIntervalMs. Rotation pauses while the tip is hovered/focused so
 * readers can finish the sentence.
 */
export function LoadingTip({
  tips,
  divider = "·",
  initialDelayMs = 4000,
  rotationIntervalMs = 10000,
  onDismiss,
}: LoadingTipProps) {
  const [tip, setTip] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const tipsRef = useRef(tips);
  const intervalMsRef = useRef(rotationIntervalMs);
  const currentTipRef = useRef<string | null>(null);
  const hoveringRef = useRef(false);
  tipsRef.current = tips;
  intervalMsRef.current = rotationIntervalMs;

  useEffect(() => {
    if (dismissed || tips.length === 0 || initialDelayMs < 0 || rotationIntervalMs <= 0) {
      currentTipRef.current = null;
      setTip(null);
      return;
    }
    let intervalId: number | undefined;
    const advance = () => {
      if (hoveringRef.current) return;
      const next = pickNextTip(tipsRef.current, currentTipRef.current);
      currentTipRef.current = next;
      setTip(next);
      setTick((value) => value + 1);
    };
    const timeoutId = window.setTimeout(() => {
      advance();
      intervalId = window.setInterval(advance, intervalMsRef.current);
    }, initialDelayMs);
    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId !== undefined) window.clearInterval(intervalId);
    };
  }, [dismissed, tips, initialDelayMs, rotationIntervalMs]);

  const handleDismiss = useCallback(() => {
    setDismissed(true);
    onDismiss?.();
  }, [onDismiss]);

  const pause = useCallback(() => {
    hoveringRef.current = true;
  }, []);
  const resume = useCallback(() => {
    hoveringRef.current = false;
  }, []);

  if (dismissed || tips.length === 0 || tip === null) return null;

  return (
    <span className="loading-tip" onMouseEnter={pause} onMouseLeave={resume} onFocus={pause} onBlur={resume}>
      <span className="loading-tip-divider" aria-hidden="true">
        {divider}
      </span>
      <span className="loading-tip-text" key={tick}>
        {tip}
      </span>
      {onDismiss && (
        <button type="button" className="loading-tip-dismiss" onClick={handleDismiss}>
          {t("不再显示")}
        </button>
      )}
    </span>
  );
}
