import { useCallback, useEffect, useState } from "react";
import { api, unwrap } from "../bridge";
import type { ShortcutActionId, ShortcutStatus, Toast } from "../types";
import { t } from "../lib/i18n";
import { confirmDialog } from "../lib/confirm";
import {
  SHORTCUT_ACTIONS,
  actionScope,
  bindingEquals,
  bindingFromEvent,
  findConflict,
  formatBinding,
  formatBindingText,
  parseBinding,
  resolveShortcuts,
  validateBinding,
  type ShortcutPlatform,
} from "../lib/shortcuts";

interface ShortcutsPanelProps {
  shortcuts?: Record<string, string>;
  platform: ShortcutPlatform;
  onChangeShortcuts: (next: Record<string, string> | undefined) => void;
  statusTick?: number;
  onToast?: (kind: Toast["kind"], message: string, title?: string) => void;
}

const MODIFIER_KEYS: Record<string, true> = { Control: true, Shift: true, Alt: true, Meta: true, OS: true, AltGraph: true };

export function ShortcutsPanel({ shortcuts, platform, onChangeShortcuts, statusTick = 0 }: ShortcutsPanelProps) {
  const [capturingId, setCapturingId] = useState<ShortcutActionId | null>(null);
  const [error, setError] = useState<{ actionId: ShortcutActionId; message: string } | null>(null);
  const [status, setStatus] = useState<ShortcutStatus | null>(null);
  const resolved = resolveShortcuts(shortcuts, platform);

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await unwrap(api.shortcutsStatus()));
    } catch {
      /* status is informational; keep the last known value */
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus, statusTick]);

  const capturing = capturingId !== null;
  useEffect(() => {
    if (!capturing) return;
    void api.setShortcutCapture(true).catch(() => undefined);
    return () => {
      void api.setShortcutCapture(false).catch(() => undefined);
    };
  }, [capturing]);

  const resetAction = useCallback(
    (actionId: ShortcutActionId) => {
      if (!shortcuts || !(actionId in shortcuts)) return;
      const next = { ...shortcuts };
      delete next[actionId];
      onChangeShortcuts(Object.keys(next).length > 0 ? next : undefined);
      setError(null);
    },
    [shortcuts, onChangeShortcuts],
  );

  useEffect(() => {
    if (!capturingId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (MODIFIER_KEYS[event.key]) return;
      const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
      if (event.key === "Escape" && plain) {
        setCapturingId(null);
        setError(null);
        return;
      }
      if ((event.key === "Backspace" || event.key === "Delete") && plain) {
        resetAction(capturingId);
        setCapturingId(null);
        setError(null);
        return;
      }
      const binding = bindingFromEvent(event, platform);
      if (!binding || !validateBinding(binding)) {
        setError({
          actionId: capturingId,
          message: t("无效的快捷键：至少需要一个修饰键（Ctrl/Cmd/Alt）或为 F1–F12"),
        });
        return;
      }
      const conflictId = findConflict(resolved, capturingId, binding, actionScope, platform);
      if (conflictId) {
        const other = SHORTCUT_ACTIONS.find((action) => action.id === conflictId);
        setError({
          actionId: capturingId,
          message: t("与「{name}」冲突", { name: other ? t(other.nameKey) : conflictId }),
        });
        return;
      }
      const action = SHORTCUT_ACTIONS.find((item) => item.id === capturingId);
      const defaultBinding = action ? parseBinding(action.default) : null;
      const next = { ...(shortcuts ?? {}) };
      if (defaultBinding && bindingEquals(binding, defaultBinding, platform)) {
        delete next[capturingId];
      } else {
        next[capturingId] = formatBindingText(binding);
      }
      onChangeShortcuts(Object.keys(next).length > 0 ? next : undefined);
      setCapturingId(null);
      setError(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [capturingId, platform, shortcuts, resolved, onChangeShortcuts, resetAction]);

  const resetAll = async () => {
    const confirmed = await confirmDialog({ title: t("确定恢复全部快捷键为默认值吗？"), danger: true });
    if (!confirmed) return;
    setCapturingId(null);
    setError(null);
    onChangeShortcuts(undefined);
  };

  const globalStatus = status?.toggleWindow;
  const statusText = !status
    ? t("正在读取全局快捷键状态…")
    : globalStatus?.registered
      ? globalStatus.accelerator
        ? `${t("全局快捷键已注册")} · ${globalStatus.accelerator}`
        : t("全局快捷键已注册")
      : globalStatus?.error || t("全局快捷键注册失败，可能被其他应用占用");

  return (
    <>
      <div className="settings-group">
        <div className="settings-group-title">{t("快捷键")}</div>
        <div className="settings-desc">
          {capturingId
            ? t("请按下新的快捷键…（Esc 取消，Backspace 清除）")
            : t("点击快捷键按钮后按下新的组合键；应用内快捷键在输入框聚焦时仍生效，终端除外。")}
        </div>
        <div className="shortcut-table" role="table" aria-label={t("快捷键")}>
          <div className="shortcut-row shortcut-row--head" role="row">
            <span role="columnheader">{t("动作")}</span>
            <span role="columnheader">{t("快捷键")}</span>
            <span role="columnheader">{t("范围")}</span>
            <span />
          </div>
          {SHORTCUT_ACTIONS.map((action) => {
            const binding = parseBinding(resolved[action.id]);
            const overridden = !!binding && !bindingEquals(binding, parseBinding(action.default), platform);
            const capturing = capturingId === action.id;
            const rowError = error?.actionId === action.id ? error.message : null;
            return (
              <div className="shortcut-row" role="row" key={action.id} data-shortcut-action={action.id}>
                <div className="shortcut-action">
                  <div className="settings-label">{t(action.nameKey)}</div>
                  <div className="settings-desc">{t(action.descriptionKey)}</div>
                  {rowError && (
                    <div className="shortcut-error" role="alert">
                      {rowError}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className={`shortcut-binding ${capturing ? "is-capturing" : ""}`}
                  aria-label={`${t(action.nameKey)} ${t("快捷键")}`}
                  aria-pressed={capturing}
                  onClick={() => {
                    setCapturingId(action.id);
                    setError(null);
                  }}
                >
                  {capturing ? "…" : binding ? formatBinding(binding, platform) : resolved[action.id]}
                </button>
                <span className={`shortcut-badge ${action.scope === "global" ? "is-global" : ""}`}>
                  {action.scope === "global" ? t("全局") : t("应用内")}
                </span>
                <button
                  type="button"
                  className="ghost-btn shortcut-reset"
                  disabled={!overridden}
                  onClick={() => resetAction(action.id)}
                >
                  {t("重置")}
                </button>
              </div>
            );
          })}
        </div>
        <div className={`shortcut-status settings-desc ${status && !globalStatus?.registered ? "is-error" : ""}`}>
          {statusText}
        </div>
      </div>
      <div className="shortcut-footer">
        <button type="button" className="ghost-btn" onClick={() => void resetAll()}>
          {t("全部恢复默认")}
        </button>
      </div>
    </>
  );
}
