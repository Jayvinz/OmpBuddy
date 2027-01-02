import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Link2, QrCode, RefreshCw, Smartphone, Trash2 } from "lucide-react";
import { api, unwrap } from "../bridge";
import type { RemoteDeviceInfo, RemoteStatus, Toast } from "../types";
import { confirmDialog } from "../lib/confirm";
import { t } from "../lib/i18n";

interface RemoteControlPanelProps {
  onToast: (kind: Toast["kind"], message: string, title?: string, action?: Toast["action"]) => void;
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}

function formatTime(ts: number | undefined): string {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return String(ts);
  }
}

export function RemoteControlPanel({ onToast }: RemoteControlPanelProps) {
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [relayInput, setRelayInput] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const relayDirtyRef = useRef(false);

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));

  useEffect(() => {
    let canceled = false;
    unwrap(api.remoteStatus())
      .then((next) => {
        if (canceled) return;
        setStatus(next);
        if (!relayDirtyRef.current) setRelayInput(next.relayUrl);
      })
      .catch((err) => {
        if (!canceled) onToast("error", errorText(err), t("远程控制"));
      });
    const off = api.onRemoteChanged((next) => {
      setStatus(next);
      if (!relayDirtyRef.current) setRelayInput(next.relayUrl);
    });
    return () => {
      canceled = true;
      off();
    };
  }, [onToast]);

  useEffect(() => {
    if (!status?.pairing || status.pairing.expiresAt <= Date.now()) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [status?.pairing]);

  const run = useCallback(
    async (name: string, task: () => Promise<RemoteStatus | null>) => {
      setBusy(name);
      try {
        const next = await task();
        if (next) setStatus(next);
        return next;
      } catch (err) {
        onToast("error", errorText(err), t("操作失败"));
        return null;
      } finally {
        setBusy(null);
      }
    },
    [onToast],
  );

  const toggleEnabled = async () => {
    if (!status || busy) return;
    const next = await run("toggle", async () => unwrap(api.remoteSetEnabled(!status.enabled)));
    if (next && !relayDirtyRef.current) setRelayInput(next.relayUrl);
  };

  const saveRelay = async () => {
    if (busy) return;
    const next = await run("relay", async () =>
      unwrap(api.remoteSetConfig({ relayUrl: relayInput.trim() })),
    );
    if (next) {
      relayDirtyRef.current = false;
      setRelayInput(next.relayUrl);
      onToast("success", t("设置已保存"));
    }
  };

  const saveKey = async () => {
    if (busy) return;
    const value = keyInput.trim();
    if (!value) {
      onToast("info", t("请输入注册密钥"));
      return;
    }
    const next = await run("key", async () => unwrap(api.remoteSetConfig({ registrationKey: value })));
    if (next) {
      setKeyInput("");
      onToast("success", t("设置已保存"));
    }
  };

  const clearKey = async () => {
    if (busy) return;
    const next = await run("key", async () => unwrap(api.remoteSetConfig({ registrationKey: "" })));
    if (next) {
      setKeyInput("");
      onToast("success", t("设置已保存"));
    }
  };

  const createPairing = async () => {
    if (busy) return;
    setBusy("pairing");
    try {
      const pairing = await unwrap(api.remoteCreatePairing());
      setNow(Date.now());
      setStatus((prev) => (prev ? { ...prev, pairing } : prev));
    } catch (err) {
      onToast("error", errorText(err), t("操作失败"));
    } finally {
      setBusy(null);
    }
  };

  const copyLink = async (url: string) => {
    try {
      await api.writeClipboard(url).then((result) => {
        if (!result.ok) throw new Error(result.error);
      });
      onToast("success", t("已复制链接"));
    } catch {
      onToast("error", t("复制失败"));
    }
  };

  const revokeDevice = async (device: RemoteDeviceInfo) => {
    if (busy) return;
    if (
      !(await confirmDialog({
        title: t("远程控制"),
        message: t("确定撤销设备 {name} 吗？撤销后该设备将立即断开且无法重连。", { name: device.name }),
        confirmLabel: t("撤销"),
        danger: true,
      }))
    ) return;
    const next = await run(`revoke:${device.id}`, async () => unwrap(api.remoteRevokeDevice(device.id)));
    if (next) onToast("success", t("设备已撤销"));
  };

  const regenerate = async () => {
    if (busy) return;
    if (
      !(await confirmDialog({
        title: t("重新生成"),
        message: t("将断开所有已配对设备并更换房间，确定继续吗？"),
        confirmLabel: t("重新生成"),
        danger: true,
      }))
    ) return;
    const next = await run("regenerate", async () => unwrap(api.remoteRegenerate()));
    if (next) onToast("success", t("配对信息已重新生成"));
  };

  if (!status) {
    return (
      <div className="settings-group">
        <div className="settings-desc">{t("加载中…")}</div>
      </div>
    );
  }

  const pairing = status.pairing;
  const pairingRemaining = pairing ? pairing.expiresAt - now : 0;
  const pairingExpired = !!pairing && pairingRemaining <= 0;
  const pairingDisabled = !!busy || !status.relayUrl;

  const connectionLabel = status.connected
    ? t("已连接")
    : status.connecting
      ? t("连接中…")
      : t("未连接");

  return (
    <>
      <div className="settings-group">
        <div className="settings-group-title">{t("远程控制")}</div>
        <div className="settings-desc">
          {t("通过中继从手机远程查看会话、发送消息并处理审批。")} {t("桌面名称")}：{status.desktopName}
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("启用远程控制")}</div>
            <div className="settings-desc">
              {t("中继连接状态")}：{connectionLabel}
              {status.lastError ? ` · ${t("最后错误")}：${status.lastError}` : ""}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={status.enabled}
            aria-label={t("启用远程控制")}
            disabled={!!busy}
            className={`nt-switch ${status.enabled ? "is-on" : ""}`}
            onClick={() => void toggleEnabled()}
          >
            <span className="nt-switch-knob" />
          </button>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("中继地址")}</div>
            <div className="settings-desc">{t("填写 wss:// 或 ws:// 中继地址；保存后自动重连。")}</div>
          </div>
          <div className="settings-row-actions">
            <input
              className="settings-input"
              type="text"
              value={relayInput}
              placeholder="wss://relay.example.com"
              onChange={(e) => {
                relayDirtyRef.current = true;
                setRelayInput(e.target.value);
              }}
            />
            <button type="button" className="ghost-btn" disabled={!!busy} onClick={() => void saveRelay()}>
              {t("保存")}
            </button>
          </div>
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("注册密钥")}</div>
            <div className="settings-desc">
              {status.hasRegistrationKey ? t("已设置，留空保持不变") : t("未设置注册密钥")}
            </div>
          </div>
          <div className="settings-row-actions">
            <input
              className="settings-input"
              type="password"
              value={keyInput}
              placeholder={status.hasRegistrationKey ? t("已设置，留空保持不变") : t("未设置注册密钥")}
              onChange={(e) => setKeyInput(e.target.value)}
            />
            <button type="button" className="ghost-btn" disabled={!!busy} onClick={() => void saveKey()}>
              {t("保存")}
            </button>
            {status?.hasRegistrationKey && (
              <button type="button" className="ghost-btn" disabled={!!busy} onClick={() => void clearKey()}>
                {t("清空")}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t("配对新设备")}</div>
        <div className="settings-desc">
          {t("配对码 5 分钟内有效且仅可使用一次；重新生成会使旧码失效。")}
        </div>
        {!status.enabled && <div className="settings-note">{t("请先启用远程控制")}</div>}
        {!status.relayUrl && <div className="settings-note">{t("请先配置中继地址")}</div>}
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("配对二维码")}</div>
            <div className="settings-desc">
              {pairing && !pairingExpired
                ? t("配对码将在 {time} 后过期", { time: formatClock(pairingRemaining) })
                : pairingExpired
                  ? t("配对码已过期，请重新生成")
                  : t("点击按钮生成二维码与配对链接。")}
            </div>
          </div>
          <button
            type="button"
            className="primary-btn"
            disabled={pairingDisabled}
            onClick={() => void createPairing()}
          >
            <QrCode size={14} /> {t("配对新设备")}
          </button>
        </div>
        {pairing && !pairingExpired && (
          <div className="settings-row" style={{ alignItems: "flex-start" }}>
            <img
              src={pairing.qrDataUrl}
              alt={t("配对二维码")}
              width={220}
              height={220}
              style={{ borderRadius: 12, background: "#fff", padding: 8 }}
            />
            <div className="settings-row-label" style={{ minWidth: 0, flex: 1 }}>
              <div className="settings-label">
                <Link2 size={14} /> {t("配对链接")}
              </div>
              <div className="settings-desc mono break">{pairing.url}</div>
              <div className="settings-row-actions" style={{ marginTop: 8 }}>
                <button type="button" className="ghost-btn" onClick={() => void copyLink(pairing.url)}>
                  <Copy size={14} /> {t("复制配对链接")}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t("已配对设备")}</div>
        {status.devices.length === 0 ? (
          <div className="settings-desc">{t("暂无已配对设备")}</div>
        ) : (
          status.devices.map((device) => (
            <div className="path-row" key={device.id}>
              <div>
                <div className="settings-label">
                  <Smartphone size={14} /> {device.name}
                </div>
                <div className="settings-desc mono break">{device.id}</div>
                <div className="settings-desc">
                  {t("配对时间")}：{formatTime(device.pairedAt)} · {t("最近连接")}：{formatTime(device.lastSeenAt)}
                </div>
              </div>
              <button
                type="button"
                className="ghost-btn"
                disabled={!!busy}
                onClick={() => void revokeDevice(device)}
              >
                <Trash2 size={14} /> {t("撤销")}
              </button>
            </div>
          ))
        )}
      </div>

      <div className="settings-group">
        <div className="settings-group-title">{t("重新生成配对信息")}</div>
        <div className="settings-desc">
          {t("更换房间与桌面密钥，并断开所有已配对设备。")}
        </div>
        <div className="settings-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("重新生成")}</div>
            <div className="settings-desc">{t("将断开所有已配对设备并更换房间，确定继续吗？")}</div>
          </div>
          <button type="button" className="danger-btn" disabled={!!busy} onClick={() => void regenerate()}>
            <RefreshCw size={14} /> {t("重新生成")}
          </button>
        </div>
      </div>
    </>
  );
}
