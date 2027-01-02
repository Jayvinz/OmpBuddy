import { useEffect, useRef, useState } from "react";
import { AlertCircle, Check, ChevronDown, Folder, Globe, ShieldAlert, ShieldCheck, Terminal, X } from "lucide-react";
import type { ApprovalMode, Toast } from "../types";
import { t } from "../lib/i18n";

interface PermissionControlProps {
  approvalMode: ApprovalMode;
  onChange: (mode: ApprovalMode) => Promise<void> | void;
  onToast?: (kind: Toast["kind"], message: string) => void;
}

const COPY_FULL =
  t("当前权限为允许完全访问，请注意数据安全，建议执行可信任的任务。");
const NON_FULL_COPY: Record<Exclude<ApprovalMode, "yolo">, string> = {
  write: t("当前为默认权限：读取与文件写入自动允许，命令执行等更高风险操作会先请求确认。"),
  "always-ask": t("写入与执行前询问：读取自动允许，文件写入与命令执行会先请求确认。"),
  "always-ask-cached": t("记住授权的确认：读取自动允许，写入与命令执行会先询问，并记住已批准的目录、文件与会话授权。"),
};
const NON_FULL_LABEL: Record<Exclude<ApprovalMode, "yolo">, string> = {
  write: t("默认权限"),
  "always-ask": t("写入与执行前询问"),
  "always-ask-cached": t("记住授权的确认"),
};

const CAPABILITIES = [
  {
    icon: <Folder size={15} />,
    title: t("文件操作"),
    desc: t("读取、创建、修改、上传或删除此计算机上任意位置的文件"),
  },
  {
    icon: <Terminal size={15} />,
    title: t("终端命令"),
    desc: t("运行命令、安装软件和更改系统设置"),
  },
  {
    icon: <Globe size={15} />,
    title: t("访问互联网"),
    desc: t("访问网站、发送数据并使用已启用的连接器"),
  },
];

export function PermissionControl({ approvalMode, onChange, onToast }: PermissionControlProps) {
  const full = approvalMode === "yolo";
  const modeLabel = full ? t("允许完全访问") : NON_FULL_LABEL[approvalMode];
  const [open, setOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  useEffect(() => {
    if (!confirmOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setConfirmOpen(false);
        setAgreed(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  const apply = async (mode: ApprovalMode) => {
    setBusy(true);
    try {
      await onChange(mode);
    } catch (err) {
      onToast?.("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const chooseMode = (mode: ApprovalMode) => {
    if (busy) return;
    if (mode === approvalMode) {
      setOpen(false);
      return;
    }
    if (mode === "yolo") {
      setOpen(false);
      setAgreed(false);
      setConfirmOpen(true);
      return;
    }
    setOpen(false);
    void apply(mode);
  };

  return (
    <div className="perm-control" ref={rootRef}>
      <button
        type="button"
        className={`perm-trigger ${full ? "is-full" : ""}`}
        onClick={() => setOpen((v) => !v)}
      >
        {full ? <ShieldAlert size={15} /> : <ShieldCheck size={15} />}
        <span>{modeLabel}</span>
        <ChevronDown size={13} />
      </button>

      {open && (
        <div className="perm-popup">
          <div className="perm-popup-list" role="radiogroup" aria-label={t("工具审批模式")}>
            {(["write", "always-ask", "always-ask-cached", "yolo"] as ApprovalMode[]).map((mode) => {
              const active = approvalMode === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`perm-mode-item${active ? " is-active" : ""}`}
                  disabled={busy}
                  onClick={() => chooseMode(mode)}
                >
                  <span className="perm-mode-item-label">
                    {mode === "yolo" ? t("允许完全访问") : NON_FULL_LABEL[mode]}
                  </span>
                  <span className="perm-mode-item-desc">
                    {mode === "yolo" ? COPY_FULL : NON_FULL_COPY[mode]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {confirmOpen && (
        <div className="dialog-overlay">
          <div className="confirm-full-card">
            <div className="confirm-full-head">
              <div className="confirm-full-title">
                <AlertCircle size={17} />
                <span>{t("确认允许完全访问？")}</span>
              </div>
              <button
                type="button"
                className="icon-plain"
                onClick={() => {
                  setConfirmOpen(false);
                  setAgreed(false);
                }}
              >
                <X size={16} />
              </button>
            </div>
            <div className="confirm-full-lead">
              {t("开启完全访问后，所有任务将减少确认步骤并直接操作您的电脑，请谨慎操作。包括以下内容：")}</div>
            <div className="confirm-full-caps">
              {CAPABILITIES.map((cap) => (
                <div className="confirm-full-cap" key={cap.title}>
                  <span className="confirm-full-cap-icon">{cap.icon}</span>
                  <span className="confirm-full-cap-body">
                    <span className="confirm-full-cap-title">{cap.title}</span>
                    <span className="confirm-full-cap-desc">{cap.desc}</span>
                  </span>
                </div>
              ))}
            </div>
            <button
              type="button"
              className="confirm-full-agree"
              onClick={() => setAgreed((v) => !v)}
            >
              <span className={`perm-checkbox ${agreed ? "is-on" : ""}`}>
                {agreed && <Check size={12} />}
              </span>
              <span>{t("我已了解风险，并对自己的数据安全负责")}</span>
            </button>
            <div className="confirm-full-actions">
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  setConfirmOpen(false);
                  setAgreed(false);
                }}
              >
                {t("取消")}</button>
              <button
                type="button"
                className="danger-btn"
                disabled={!agreed || busy}
                onClick={() => {
                  setConfirmOpen(false);
                  setAgreed(false);
                  void apply("yolo");
                }}
              >
                {t("允许完全访问")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
