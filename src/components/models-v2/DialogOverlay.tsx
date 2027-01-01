import type { ReactNode } from "react";
import { useDialogA11y } from "./a11y";

/** Accessible modal shell with Esc, focus trap and focus restore (FR-63). */
export function DialogOverlay({ label, wide, onClose, children }: {
  label: string;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useDialogA11y(true, onClose);
  return (
    <div className="mdl-overlay" role="presentation">
      <div className={`mdl-modal${wide ? " mdl-modal--wide" : ""}`} ref={ref} role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  );
}
