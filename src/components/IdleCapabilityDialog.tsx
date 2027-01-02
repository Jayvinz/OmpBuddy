import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { api } from "../bridge";
import type {
  CapabilityKind,
  CapabilitySnapshot,
  CapabilityUsageMap,
  IdleCapability,
  Toast,
} from "../types";
import { getLanguage, t } from "../lib/i18n";
import { formatDateTime } from "../lib/locale";
import { classifyIdle, formatIdleDays, IDLE_DAY_OPTIONS } from "../lib/capabilityIdle";
import { isImeComposing } from "../lib/cliTerminal";

interface IdleCapabilityDialogProps {
  snapshot: CapabilitySnapshot;
  onDisable: (kind: CapabilityKind, name: string) => Promise<void>;
  onRefresh: () => Promise<void> | void;
  onClose: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

const KIND_LABELS: Record<CapabilityKind, string> = {
  skill: t("技能"),
  connector: t("连接器"),
  expert: t("专家"),
};

function formatIdleDate(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) return t("未知");
  return formatDateTime(ts, getLanguage(), { year: "numeric", month: "2-digit", day: "2-digit" });
}

function statusText(item: IdleCapability): string {
  if (item.neverUsed) {
    return t("安装后未使用：{date}", { date: formatIdleDate(item.lastUsedAt) });
  }
  return t("最近使用：{date}", { date: formatIdleDate(item.lastUsedAt) });
}

export function IdleCapabilityDialog({ snapshot, onDisable, onRefresh, onClose, onToast }: IdleCapabilityDialogProps) {
  const [threshold, setThreshold] = useState<number>(30);
  const [usage, setUsage] = useState<CapabilityUsageMap | null>(null);
  const [usageError, setUsageError] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .capabilityUsage()
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setUsage(result.data?.usage ?? {});
        } else {
          setUsage({});
          setUsageError(t("读取使用记录失败：{message}", { message: result.error || t("未知错误") }));
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setUsage({});
        setUsageError(t("读取使用记录失败：{message}", { message: err instanceof Error ? err.message : String(err) }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const items = useMemo(
    () => (usage ? classifyIdle(snapshot, usage, nowMs, threshold) : []),
    [snapshot, usage, nowMs, threshold],
  );
  const selectedItems = items.filter((item) => checked[`${item.kind}:${item.name}`] !== false);

  const changeThreshold = (days: number) => {
    if (busy) return;
    setThreshold(days);
    setNowMs(Date.now());
    setChecked({});
    setConfirming(false);
  };

  const disableSelected = async () => {
    if (busy) return;
    const targets = items.filter((item) => checked[`${item.kind}:${item.name}`] !== false);
    if (targets.length === 0) return;
    setBusy(true);
    setConfirming(false);
    setProgress({ done: 0, total: targets.length });
    let ok = 0;
    let failed = 0;
    for (let i = 0; i < targets.length; i += 1) {
      const target = targets[i];
      try {
        await onDisable(target.kind, target.name);
        ok += 1;
      } catch {
        failed += 1;
      }
      setProgress({ done: i + 1, total: targets.length });
    }
    try {
      await onRefresh();
    } catch {
      /* snapshot refresh is best-effort; successful mutations already applied */
    }
    onToast(failed > 0 ? "warning" : "success", t("已停用 {ok} 项，失败 {fail} 项", { ok, fail: failed }), t("闲置清理"));
    setBusy(false);
    setProgress(null);
    onClose();
  };

  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div className="dialog-card cap-dialog idle-dialog" role="dialog" aria-modal="true" aria-label={t("闲置清理")} data-idle-dialog>
        <div className="dialog-head">
          <div className="dialog-title">{t("闲置清理")}</div>
          <button type="button" className="icon-plain" data-idle-close title={t("关闭")} disabled={busy} onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="idle-thresholds" role="group" aria-label={t("闲置天数")}>
          {IDLE_DAY_OPTIONS.map((days) => (
            <button
              key={days}
              type="button"
              className={`ghost-btn idle-threshold ${threshold === days ? "is-active" : ""}`}
              data-idle-threshold={days}
              aria-pressed={threshold === days}
              disabled={busy}
              onClick={() => changeThreshold(days)}
            >
              {days === 30 ? t("{days} 天（默认）", { days }) : t("{days} 天", { days })}
            </button>
          ))}
        </div>
        <div className="idle-note">
          {t("最近使用时间来自 OmpBuddy 记录：技能按 /skill: 调用，连接器按 MCP 工具调用；从未记录的以安装时间为准")}
        </div>
        {usageError && (
          <div className="cap-row-warn" data-idle-usage-error>
            {usageError}
          </div>
        )}
        <div className="cap-dialog-body idle-body">
          {usage === null ? (
            <div className="cap-state">{t("加载中…")}</div>
          ) : items.length === 0 ? (
            <div className="idle-empty" data-idle-empty>
              {t("没有闲置超过 {days} 天的已启用能力", { days: threshold })}
            </div>
          ) : (
            <div className="idle-list">
              {items.map((item) => {
                const key = `${item.kind}:${item.name}`;
                const isChecked = checked[key] !== false;
                return (
                  <label className={`idle-row ${isChecked ? "" : "is-unchecked"}`} key={key} data-idle-row={key}>
                    <input
                      type="checkbox"
                      data-idle-checkbox={key}
                      checked={isChecked}
                      disabled={busy}
                      onChange={(event) => setChecked((prev) => ({ ...prev, [key]: event.target.checked }))}
                    />
                    <span className="idle-row-main">
                      <span className="idle-row-title">
                        <span className="idle-row-name">{item.name}</span>
                        <span className="cap-badge">{KIND_LABELS[item.kind]}</span>
                      </span>
                      <span className="idle-row-status">{statusText(item)}</span>
                    </span>
                    <span className="idle-row-days" data-idle-days>
                      {formatIdleDays(item.lastUsedAt, nowMs)}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>
        {busy && progress && (
          <div className="idle-progress" data-idle-progress>
            {t("正在停用 {done}/{total}…", { done: progress.done, total: progress.total })}
          </div>
        )}
        {confirming ? (
          <div className="idle-confirm" data-idle-confirm-box>
            <div>{t("将停用 {count} 项能力，可随时在能力中心重新启用。继续？", { count: selectedItems.length })}</div>
            <div className="idle-confirm-actions">
              <button type="button" className="ghost-btn" data-idle-cancel-confirm onClick={() => setConfirming(false)}>
                {t("取消")}
              </button>
              <button type="button" className="danger-btn" data-idle-confirm onClick={() => void disableSelected()}>
                {t("确认停用")}
              </button>
            </div>
          </div>
        ) : (
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" data-idle-cancel disabled={busy} onClick={onClose}>
              {t("取消")}
            </button>
            <button
              type="button"
              className="primary-btn"
              data-idle-disable
              disabled={busy || usage === null || selectedItems.length === 0}
              onClick={() => setConfirming(true)}
            >
              {t("停用选中的 {count} 项", { count: selectedItems.length })}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
