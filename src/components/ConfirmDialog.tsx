import { useEffect, useRef, useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { isImeComposing } from "../lib/cliTerminal";
import { t } from "../lib/i18n";
import { confirmLabels, settleConfirm, usePendingConfirm, type PendingConfirm } from "../lib/confirm";
import { useDialogA11y } from "./models-v2/a11y";

/**
 * Single host for all in-app confirm/prompt dialogs (replaces window.confirm / window.prompt).
 * Rendered at the app root; z-index sits above settings and extension overlays.
 */
export function ConfirmHost() {
  const entry = usePendingConfirm();
  if (!entry) return null;
  return <ConfirmCard key={entry.id} entry={entry} />;
}

function ConfirmCard({ entry }: { entry: PendingConfirm }) {
  const { request } = entry;
  const isPrompt = request.kind === "prompt";
  const [value, setValue] = useState(request.initialValue ?? "");
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const cancel = () => settleConfirm({ confirmed: false });
  const cardRef = useDialogA11y(true, cancel, { handleEscape: false });
  const labels = confirmLabels(request);

  useEffect(() => {
    const target = isPrompt ? inputRef.current : cardRef.current?.querySelector<HTMLElement>(".confirm-dialog-actions button:last-child");
    target?.focus();
    if (isPrompt) inputRef.current?.select();
  }, [cardRef, isPrompt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || isImeComposing(event)) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const submit = () => {
    if (isPrompt) {
      const validation = request.validate?.(value) ?? null;
      if (validation) {
        setError(validation);
        inputRef.current?.focus();
        return;
      }
      settleConfirm({ confirmed: true, value });
      return;
    }
    settleConfirm({ confirmed: true });
  };

  return (
    <div
      className="dialog-overlay confirm-dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) cancel();
      }}
    >
      <div
        className="confirm-dialog-card"
        role="alertdialog"
        aria-modal="true"
        aria-label={request.title}
        aria-describedby={request.message ? "confirm-dialog-message" : undefined}
        ref={cardRef}
      >
        <div className="confirm-dialog-head">
          <div className="confirm-dialog-title">
            {request.danger && <AlertTriangle size={16} aria-hidden="true" />}
            <span>{request.title}</span>
          </div>
          <button type="button" className="icon-plain" aria-label={t("取消")} onClick={cancel}>
            <X size={16} />
          </button>
        </div>
        {request.message && (
          <div id="confirm-dialog-message" className="confirm-dialog-message">{request.message}</div>
        )}
        {isPrompt && (
          <div className="confirm-dialog-field">
            <input
              ref={inputRef}
              className="mdl-input confirm-dialog-input"
              aria-label={request.title}
              aria-invalid={error ? true : undefined}
              value={value}
              placeholder={request.placeholder}
              onChange={(event) => {
                setValue(event.target.value);
                if (error) setError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !isImeComposing(event.nativeEvent)) {
                  event.preventDefault();
                  submit();
                }
              }}
            />
            {error && <div className="confirm-dialog-error" role="alert">{error}</div>}
          </div>
        )}
        <div className="confirm-dialog-actions">
          <button type="button" className="ghost-btn" onClick={cancel}>{labels.cancel}</button>
          <button
            type="button"
            className={request.danger ? "danger-btn" : "primary-btn"}
            onClick={submit}
          >
            {labels.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}
