import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Copy, RefreshCw, X, XCircle } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  AppInfo,
  DiagnosticItem,
  DiagnosticsReport,
  ResourceProcessCategory,
  ResourceSnapshot,
  Toast,
} from "../types";
import { getLanguage, t } from "../lib/i18n";
import { formatDateTime } from "../lib/locale";
import { isImeComposing } from "../lib/cliTerminal";

interface DialogShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}

const CATEGORY_LABELS: Record<ResourceProcessCategory, string> = {
  main: t("主程序"),
  window: t("界面"),
  gpu: t("图形加速"),
  utility: t("辅助进程"),
  other: t("其他"),
};

const DIAGNOSTIC_STATUS_LABELS: Record<DiagnosticItem["status"], string> = {
  pass: t("通过"),
  warn: t("警告"),
  fail: t("失败"),
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[index]}`;
}

function formatCpuPercent(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
}

function formatUptime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : minutes > 0 ? `${minutes}m ${total % 60}s` : `${total}s`;
}

function useEscapeClose(onClose: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

function DialogShell({ title, subtitle, onClose, children, footer, wide }: DialogShellProps) {
  useEscapeClose(onClose);
  return (
    <div
      className="modal-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={`topbar-dialog ${wide ? "is-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="topbar-dialog-head">
          <div className="topbar-dialog-heading">
            <div className="topbar-dialog-title">{title}</div>
            {subtitle && <div className="topbar-dialog-subtitle">{subtitle}</div>}
          </div>
          <button type="button" className="icon-plain" aria-label={t("关闭")} onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="topbar-dialog-body">{children}</div>
        {footer && <div className="topbar-dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function DiagnosticsDialog({ onClose }: { onClose: () => void }) {
  const [report, setReport] = useState<DiagnosticsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const run = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setReport(await unwrap(api.diagnostics()));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  const groups = useMemo(() => {
    const map = new Map<string, DiagnosticItem[]>();
    for (const item of report?.items ?? []) {
      const list = map.get(item.category) ?? [];
      list.push(item);
      map.set(item.category, list);
    }
    return [...map.entries()];
  }, [report]);

  const counts = useMemo(() => {
    const result = { pass: 0, warn: 0, fail: 0 };
    for (const item of report?.items ?? []) result[item.status] += 1;
    return result;
  }, [report]);

  return (
    <DialogShell
      title={t("诊断工具")}
      subtitle={loading ? t("检测中...") : error ? t("检测失败：{error}", { error: error }) : t("检测已完成")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ghost-btn" onClick={onClose}>
            {t("关闭")}</button>
          <button type="button" className="primary-btn" disabled={loading} onClick={() => void run()}>
            <RefreshCw size={14} className={loading ? "spin" : ""} /> {t("重新检测")}</button>
        </>
      }
    >
      {loading && !report && <div className="topbar-dialog-state">{t("正在检测...")}</div>}
      {error && !loading && <div className="topbar-dialog-error">{error}</div>}
      {report && (
        <>
          <div className="diag-summary">
            <span className="diag-badge diag-badge-pass">{counts.pass} {" "}{t("通过")}</span>
            {counts.warn > 0 && <span className="diag-badge diag-badge-warn">{counts.warn} {" "}{t("警告")}</span>}
            {counts.fail > 0 && <span className="diag-badge diag-badge-fail">{counts.fail} {" "}{t("失败")}</span>}
            <span className="diag-time">
              {formatDateTime(report.generatedAt, getLanguage(), { hour: "2-digit", minute: "2-digit", second: "2-digit" })}{" "}
              {t("· 耗时")} {(report.durationMs / 1000).toFixed(2)}s
            </span>
          </div>
          {groups.map(([category, items]) => (
            <section className="diag-group" key={category}>
              <div className="diag-group-title">{category}</div>
              {items.map((item) => (
                <div className={`diag-item diag-item-${item.status}`} key={item.id}>
                  <span className="diag-icon">
                    {item.status === "pass" ? (
                      <CheckCircle2 size={16} />
                    ) : item.status === "warn" ? (
                      <AlertTriangle size={16} />
                    ) : (
                      <XCircle size={16} />
                    )}
                  </span>
                  <div className="diag-item-body">
                    <div className="diag-item-row">
                      <span className="diag-item-label">{item.label}</span>
                      <span className="diag-item-status">{DIAGNOSTIC_STATUS_LABELS[item.status]}</span>
                    </div>
                    <div className="diag-item-summary">{item.summary}</div>
                    {item.detail && <pre className="diag-item-detail">{item.detail}</pre>}
                  </div>
                </div>
              ))}
            </section>
          ))}
        </>
      )}
    </DialogShell>
  );
}

function buildResourceReport(snapshot: ResourceSnapshot): string {
  const lines = [
    t("## OmpBuddy 资源占用诊断"),
    "",
    "```",
    `sampled_at   ${new Date(snapshot.sampledAt).toISOString()}`,
    `app_version  ${snapshot.appVersion}${snapshot.packaged ? "" : "  (dev build)"}`,
    `platform     ${snapshot.platform} · Electron ${snapshot.electronVersion}`,
    `uptime       ${formatUptime(snapshot.uptimeSeconds)}`,
    `cpu_cores    ${snapshot.cpuCount}`,
    `mem_total    ${formatBytes(snapshot.totalMemoryBytes)}`,
    `mem_ompbuddy  ${formatBytes(snapshot.totalRssBytes)}`,
    `cpu_ompbuddy  ${formatCpuPercent(snapshot.totalCpuPercent)}`,
    `processes    ${snapshot.processCount}`,
    "```",
    "",
    t("### 按模块"),
    "",
    t("模块\t进程\t内存\tCPU"),
    ...snapshot.modules.map(
      (item) =>
        `${CATEGORY_LABELS[item.category]}\t${item.processCount}\t${formatBytes(item.rssBytes)}\t${formatCpuPercent(item.cpuPercent)}`,
    ),
    "",
    t("### 进程明细"),
    "",
    ...snapshot.processes.map(
      (proc) =>
        `${proc.pid}\t${CATEGORY_LABELS[proc.category]}\t${proc.name}\t${formatBytes(proc.rssBytes)}\t${formatCpuPercent(proc.cpuPercent)}`,
    ),
  ];
  return lines.join("\n");
}

export function ResourceMonitorDialog({
  onClose,
  onToast,
}: {
  onClose: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}) {
  const [snapshot, setSnapshot] = useState<ResourceSnapshot | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const sample = useCallback(async () => {
    try {
      setSnapshot(await unwrap(api.resourceMonitor()));
      setError("");
    } catch (err) {
      setError(errorText(err));
    }
  }, []);

  useEffect(() => {
    void sample();
    const timer = window.setInterval(() => void sample(), 2000);
    return () => window.clearInterval(timer);
  }, [sample]);

  const copyDiagnostics = async () => {
    if (!snapshot) return;
    try {
      await unwrap(api.writeClipboard(buildResourceReport(snapshot)));
      setCopied(true);
      onToast("success", t("诊断信息已复制"));
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      onToast("error", t("复制失败，请重试"));
    }
  };

  const usedMemoryBytes = snapshot ? Math.max(0, snapshot.totalMemoryBytes - snapshot.freeMemoryBytes) : 0;
  const otherMemoryBytes = snapshot ? Math.max(0, usedMemoryBytes - snapshot.totalRssBytes) : 0;
  const memoryPercent = snapshot && snapshot.totalMemoryBytes > 0 ? snapshot.totalRssBytes / snapshot.totalMemoryBytes : 0;

  return (
    <DialogShell
      title={t("资源占用")}
      subtitle={t("实时统计 OmpBuddy 各模块的内存与 CPU 占用，仅在本页面打开时采样。")}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="ghost-btn" disabled={!snapshot} onClick={() => void copyDiagnostics()}>
            <Copy size={14} /> {copied ? t("已复制") : t("复制诊断信息")}
          </button>
          <button type="button" className="primary-btn" onClick={onClose}>
            {t("关闭")}</button>
        </>
      }
    >
      {error && !snapshot && <div className="topbar-dialog-error">{error}</div>}
      {!snapshot && !error && <div className="topbar-dialog-state">{t("正在读取…")}</div>}
      {snapshot && (
        <>
          <div className="res-overview">
            <div className="res-card">
              <div className="res-card-head">
                <span>{t("内存")}</span>
                <strong>{formatCpuPercent(memoryPercent * 100)}</strong>
              </div>
              <div className="res-card-main">{formatBytes(snapshot.totalRssBytes)}</div>
              <div className="res-bar" aria-label={t("内存占用占比")}>
                <span
                  className="res-bar-self"
                  style={{ width: `${Math.min(100, memoryPercent * 100)}%` }}
                />
                <span
                  className="res-bar-other"
                  style={{
                    width: `${Math.min(100 - memoryPercent * 100, snapshot.totalMemoryBytes > 0 ? (otherMemoryBytes / snapshot.totalMemoryBytes) * 100 : 0)}%`,
                  }}
                />
              </div>
              <div className="res-legend">
                {t("本程序")}{formatBytes(snapshot.totalRssBytes)} {" "}{t("/ 其他程序")}{" "}{formatBytes(otherMemoryBytes)} {" "}{t("/ 可用")}{" "}
                {formatBytes(snapshot.freeMemoryBytes)}
              </div>
            </div>
            <div className="res-card">
              <div className="res-card-head">
                <span>CPU</span>
                <strong>{formatCpuPercent(snapshot.totalCpuPercent)}</strong>
              </div>
              <div className="res-card-main">{t("{count} 个逻辑核心", { count: snapshot.cpuCount })}</div>
              <div className="res-card-sub">{t("运行时长")}{" "}{formatUptime(snapshot.uptimeSeconds)}</div>
            </div>
            <div className="res-card">
              <div className="res-card-head">
                <span>{t("进程")}</span>
                <strong>{t("{count} 个", { count: snapshot.processCount })}</strong>
              </div>
              <div className="res-card-main">{formatBytes(snapshot.totalMemoryBytes)}</div>
              <div className="res-card-sub">{t("系统内存总量")}</div>
            </div>
          </div>
          <div className="res-table" role="table" aria-label={t("按模块资源占用")}>
            <div className="res-row res-row-head" role="row">
              <span role="columnheader">{t("模块")}</span>
              <span role="columnheader">{t("进程")}</span>
              <span role="columnheader">{t("内存")}</span>
              <span role="columnheader">CPU</span>
            </div>
            {snapshot.modules.map((item) => (
              <div className="res-row" role="row" key={item.category}>
                <span className="res-cell-name" role="cell">
                  {CATEGORY_LABELS[item.category]}
                </span>
                <span className="res-cell-num" role="cell">
                  {t("{count} 个", { count: item.processCount })}</span>
                <span className="res-cell-num" role="cell">
                  {formatBytes(item.rssBytes)}
                </span>
                <span className="res-cell-num" role="cell">
                  {formatCpuPercent(item.cpuPercent)}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </DialogShell>
  );
}

export function FeedbackDialog({
  appInfo,
  onClose,
  onToast,
}: {
  appInfo: AppInfo | null;
  onClose: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}) {
  const [category, setCategory] = useState(t("问题反馈"));
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const text = content.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    try {
      const firstLine = text.split("\n")[0]?.trim() || t("反馈");
      const title = `[${category}] ${firstLine.slice(0, 60)}`;
      const body = [
        t("## 反馈内容"),
        "",
        text,
        "",
        t("## 环境信息"),
        "",
        `- OmpBuddy: ${appInfo?.version ?? "unknown"}`,
        `- omp: ${appInfo?.ompVersion ?? "unknown"}`,
        `- Electron: ${appInfo?.electronVersion ?? "unknown"}`,
        t("- 平台: {value}", { value: appInfo?.platform ?? "unknown" }),
      ].join("\n");
      const url = `https://github.com/Jayvinz/OmpBuddy/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
      await unwrap(api.openExternal(url));
      onToast("info", t("已在浏览器打开 GitHub Issue 页面，请继续提交反馈"));
      onClose();
    } catch (err) {
      onToast("error", errorText(err), t("提交反馈失败"));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DialogShell
      title={t("意见反馈")}
      subtitle={t("提交后会在浏览器打开预填好的 GitHub Issue 页面。")}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="ghost-btn" onClick={onClose}>
            {t("取消")}</button>
          <button type="button" className="primary-btn" disabled={!content.trim() || submitting} onClick={() => void submit()}>
            {submitting ? t("正在打开…") : t("提交反馈")}
          </button>
        </>
      }
    >
      <div className="topbar-form">
        <label className="topbar-field">
          <span>{t("反馈类型")}</span>
          <select className="settings-select" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value={t("问题反馈")}>{t("问题反馈")}</option>
            <option value={t("功能建议")}>{t("功能建议")}</option>
            <option value={t("其他")}>{t("其他")}</option>
          </select>
        </label>
        <label className="topbar-field">
          <span>{t("反馈内容")}</span>
          <textarea
            className="settings-textarea"
            rows={6}
            autoFocus
            value={content}
            onChange={(event) => setContent(event.target.value)}
            placeholder={t("描述你遇到的问题或希望新增的功能…")}
          />
        </label>
      </div>
    </DialogShell>
  );
}
