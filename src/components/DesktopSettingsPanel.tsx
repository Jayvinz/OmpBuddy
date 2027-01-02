import { useCallback, useEffect, useState } from "react";
import { api, unwrap } from "../bridge";
import type { CloseBehavior, DesktopStatus, Settings, Toast } from "../types";
import { t } from "../lib/i18n";

interface DesktopSettingsPanelProps {
  settings: Settings;
  onSave: (next: Settings) => Promise<void>;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

export function DesktopSettingsPanel({ settings, onSave, onToast }: DesktopSettingsPanelProps) {
  const [status, setStatus] = useState<DesktopStatus | null>(null);
  const [saving, setSaving] = useState(false);
  const closeBehavior: CloseBehavior = settings.closeBehavior === "tray" ? "tray" : "quit";
  const autoLaunch = settings.autoLaunch === true;
  const preventSleep = settings.preventSleepWhileRunning === true;
  const notificationsEnabled = settings.notifications?.enabled !== false;

  const refreshStatus = useCallback(async () => {
    try {
      setStatus(await unwrap(api.desktopStatus()));
    } catch {
      /* status is informational; keep the last known value */
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [
    refreshStatus,
    settings.closeBehavior,
    settings.autoLaunch,
    settings.preventSleepWhileRunning,
    settings.notifications?.enabled,
  ]);

  const update = async (patch: Partial<Settings>) => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave({ ...settings, ...patch });
      await refreshStatus();
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const autoLaunchStatus = !status
    ? t("正在读取桌面状态…")
    : autoLaunch
      ? status.autoLaunchEffective
        ? t("已启用")
        : t("需在系统启动项中允许")
      : t("未启用");
  const preventSleepStatus = !status
    ? t("正在读取桌面状态…")
    : preventSleep
      ? status.preventSleepActive
        ? t("已生效")
        : t("未生效")
      : t("未启用");
  const trayStatus = !status
    ? t("正在读取桌面状态…")
    : status.trayAvailable
      ? t("托盘图标可用")
      : t("当前环境不可用托盘，关闭到托盘将回退为最小化到任务栏");

  return (
    <>
      <div className="settings-group">
        <div className="settings-group-title">{t("关闭窗口与后台运行")}</div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("关闭窗口时")}</div>
            <div className="settings-desc">{t("任务运行中关闭窗口时会先询问")}</div>
          </div>
        </div>
        <div role="radiogroup" aria-label={t("关闭窗口时")}>
          {(["quit", "tray"] as const).map((behavior) => {
            const selected = closeBehavior === behavior;
            return (
              <button
                type="button"
                key={behavior}
                role="radio"
                aria-checked={selected}
                className={`permission-card ${selected ? "is-selected" : ""}`}
                disabled={saving}
                onClick={() => selected || void update({ closeBehavior: behavior })}
              >
                <span className={`radio-dot ${selected ? "is-on" : ""}`} />
                <span className="permission-card-body">
                  <span className="permission-card-title">
                    {behavior === "quit" ? t("退出应用") : t("最小化到托盘（后台继续运行）")}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("运行中关闭窗口的提示")}</div>
            <div className="settings-desc">
              {t("有任务运行时关闭窗口会弹出系统对话框，可选择「最小化到后台运行」「退出并停止任务」或「取消」；默认选择「最小化到后台运行」。")}
            </div>
            <div className="settings-desc">
              {t("任务正在运行")} · {t("最小化到后台运行")} / {t("退出并停止任务")} / {t("取消")}
            </div>
          </div>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t("后台与系统")}</div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("开机自启")}</div>
            <div className="settings-desc">{t("登录系统后自动启动 OmpBuddy")}</div>
            <div className="settings-desc">{autoLaunchStatus}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={autoLaunch}
            aria-label={t("开机自启")}
            disabled={saving}
            className={`nt-switch ${autoLaunch ? "is-on" : ""}`}
            onClick={() => void update({ autoLaunch: !autoLaunch })}
          >
            <span className="nt-switch-knob" />
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("运行任务时防止系统休眠")}</div>
            <div className="settings-desc">{t("任务运行期间阻止系统休眠（仍允许锁屏）")}</div>
            <div className="settings-desc">{preventSleepStatus}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preventSleep}
            aria-label={t("运行任务时防止系统休眠")}
            disabled={saving}
            className={`nt-switch ${preventSleep ? "is-on" : ""}`}
            onClick={() => void update({ preventSleepWhileRunning: !preventSleep })}
          >
            <span className="nt-switch-knob" />
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("桌面通知")}</div>
            <div className="settings-desc">{t("定时任务等后台通知会以系统通知弹出")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={notificationsEnabled}
            aria-label={t("桌面通知")}
            disabled={saving}
            className={`nt-switch ${notificationsEnabled ? "is-on" : ""}`}
            onClick={() => void update({ notifications: { enabled: !notificationsEnabled } })}
          >
            <span className="nt-switch-knob" />
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("托盘状态")}</div>
            <div className="settings-desc">{trayStatus}</div>
          </div>
        </div>
      </div>
    </>
  );
}
