import { AlertTriangle, X } from "lucide-react";
import { t } from "../../lib/i18n";
import type { ReferenceHit } from "../../lib/modelReferences";
import { useDialogA11y } from "./a11y";

export function ReferenceConfirmModal({
  title,
  description,
  hits,
  confirmLabel,
  onCancel,
  onConfirm,
  onConfirmClear,
}: {
  title: string;
  description: string;
  hits: ReferenceHit[];
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  onConfirmClear?: () => void;
}) {
  const ref = useDialogA11y(true, onCancel);
  const hasRefs = hits.length > 0;
  return (
    <div className="mdl-overlay" role="presentation">
      <div className="mdl-modal" ref={ref} role="dialog" aria-modal="true" aria-label={title}>
        <div className="mdl-modal-head">
          <h3>{title}</h3>
          <button type="button" className="mdl-icon-btn" aria-label={t("关闭")} onClick={onCancel}><X size={15} /></button>
        </div>
        <p>{description}</p>
        {hasRefs && (
          <div className="mdl-alert is-warn" role="alert">
            <strong><AlertTriangle size={13} /> {t("该配置仍被角色或备用链引用，直接删除会导致配置失效")}</strong>
            <ul className="mdl-ref-list">
              {hits.map((hit, index) => (
                <li key={`${hit.kind}-${hit.location}-${hit.selector}-${index}`}>
                  <code>{hit.location}</code> → <code>{hit.selector}</code>
                </li>
              ))}
            </ul>
            <p className="mdl-hint">{t("请先在其他位置更换引用，或选择「同时清空引用」后继续。")}</p>
          </div>
        )}
        <div className="mdl-actions">
          <button type="button" className="mdl-btn" onClick={onCancel}>{t("取消")}</button>
          {hasRefs && onConfirmClear
            ? <button type="button" className="mdl-btn is-danger" onClick={onConfirmClear}>{t("同时清空引用并继续")}</button>
            : <button type="button" className="mdl-btn is-danger" onClick={onConfirm}>{confirmLabel}</button>}
        </div>
      </div>
    </div>
  );
}
