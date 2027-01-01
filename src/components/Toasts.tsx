import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from "lucide-react";
import type { Toast } from "../types";

interface ToastsProps {
  toasts: Toast[];
  onDismiss: (id: number) => void;
}

function ToastAction({ toast, onDismiss }: { toast: Toast; onDismiss: (id: number) => void }) {
  if (!toast.action) return null;
  return (
    <button type="button" className="toast-action" onClick={() => {
      toast.action!.onClick();
      onDismiss(toast.id);
    }}>{toast.action.label}</button>
  );
}

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-stack">
      {toasts.map((toast) => (
        <div className={`toast toast-${toast.kind}`} key={toast.id}>
          <span className="toast-icon">
            {toast.kind === "error" ? (
              <AlertCircle size={16} />
            ) : toast.kind === "success" ? (
              <CheckCircle2 size={16} />
            ) : toast.kind === "warning" ? (
              <TriangleAlert size={16} />
            ) : (
              <Info size={16} />
            )}
          </span>
          <div className="toast-body">
            {toast.title && <div className="toast-title">{toast.title}</div>}
            <div className="toast-message">{toast.message}</div>
            <ToastAction toast={toast} onDismiss={onDismiss} />
          </div>
          <button type="button" className="toast-close" onClick={() => onDismiss(toast.id)}>
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  );
}
