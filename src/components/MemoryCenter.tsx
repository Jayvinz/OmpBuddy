import { useState } from "react";
import { Eye, List, Play, RefreshCw, Trash2 } from "lucide-react";
import type { OmpSettingChange, OmpSettingsSnapshot, Toast } from "../types";
import { OmpSettingsPanel } from "./OmpSettingsPanel";
import { ompT } from "../lib/ompI18n";
import { getLanguage, t } from "../lib/i18n";
import { formatDateTime } from "../lib/locale";
import { confirmDialog } from "../lib/confirm";

const MEMORY_BACKEND_EXCLUDE = new Set(["memory.backend"]);

const BACKEND_COPY: Record<string, { label: string; description: string }> = {
  off: { label: t("关闭"), description: t("不运行记忆子系统。") },
  local: {
    label: t("本地摘要"),
    description: t("从历史会话提取并整合到 MEMORY.md / memory_summary.md / learned.md，会话启动时注入摘要与经验。"),
  },
  hindsight: { label: t("Hindsight 远程记忆"), description: t("需要可访问的 Hindsight 服务与 hindsight.* 配置。") },
  mnemopi: { label: "Mnemopi SQLite", description: t("本地 SQLite recall/retain 记忆后端，支持结构化检索。") },
  sharpshooter: { label: "Sharpshooter", description: t("项目决策文件（architecture/product/style），后台整合。") },
};

interface MemoryCenterProps {
  snapshot: OmpSettingsSnapshot | null;
  loading: boolean;
  error: string;
  changes: Record<string, OmpSettingChange>;
  onDraft: (key: string, change: OmpSettingChange | null) => void;
  onRetry: () => void;
  kernelReady: boolean;
  onRunMemoryCommand: (command: string) => Promise<string>;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

interface MemoryOutput {
  label: string;
  text: string;
  at: string;
}

export function MemoryCenter({
  snapshot,
  loading,
  error,
  changes,
  onDraft,
  onRetry,
  kernelReady,
  onRunMemoryCommand,
  onToast,
}: MemoryCenterProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [output, setOutput] = useState<MemoryOutput | null>(null);
  const entry = snapshot?.entries.find((candidate) => candidate.id === "memory.backend");
  const pending = changes["memory.backend"];
  const rawValue = pending
    ? pending.reset
      ? entry?.defaultValue
      : pending.value !== undefined
        ? pending.value
        : entry?.value
    : entry?.value;
  const backend = typeof rawValue === "string" && rawValue ? rawValue : "off";
  const optionValues = entry?.options?.map((option) => option.value) ?? Object.keys(BACKEND_COPY);
  const hasCurrent = !optionValues.includes(backend);

  const setBackend = (next: string) => {
    if (!entry) return;
    const base = typeof entry.value === "string" && entry.value ? entry.value : "off";
    if (next === base) onDraft("memory.backend", null);
    else onDraft("memory.backend", { key: "memory.backend", value: next });
  };

  const run = async (verb: string, label: string) => {
    if (!kernelReady) {
      onToast("warning", t("请先打开一个会话后再操作记忆"), t("记忆中心"));
      return;
    }
    if (busy) return;
    if (verb === "clear") {
      const ok = await confirmDialog({
        title: t("清空记忆"),
        message: t("确定清空当前项目的记忆数据吗？local 会删除 memory 文件与整理状态，此操作不可撤销。"),
        confirmLabel: t("清空"),
        danger: true,
      });
      if (!ok) return;
    }
    setBusy(verb);
    try {
      const text = await onRunMemoryCommand(`/memory ${verb}`);
      setOutput({
        label: `${label} · /memory ${verb}`,
        text: text || t("（无输出）"),
        at: formatDateTime(Date.now(), getLanguage(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      });
      if (verb === "clear") onToast("success", t("已执行 /memory clear"), t("记忆已清空"));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setOutput({
        label: `${label} · /memory ${verb}`,
        text: t("执行失败：{message}", { message: message }),
        at: formatDateTime(Date.now(), getLanguage(), { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      });
      onToast("error", message, t("记忆操作失败"));
    } finally {
      setBusy(null);
    }
  };

  const disabled = !kernelReady || busy !== null;

  return (
    <div className="memory-center">
      <div className="omp-note">
        {snapshot ? (
          <>
            {t("记忆会在会话启动时注入摘要/经验，属于启发式上下文；配置写入")}<code>{snapshot.configPath}</code>{t("，保存后内核热重载。")}</>
        ) : (
          t("记忆配置写入隔离的 config.yml；保存后内核热重载。")
        )}
      </div>

      <section className="memory-card">
        <div className="memory-card-head">
          <div>
            <div className="memory-card-title">{t("记忆中心")}</div>
            <p className="settings-desc">
              {t("选择记忆后端（")}<code>memory.backend</code>{t("）。修改后点击弹层右下角「保存」生效；下方维护操作使用当前已保存的后端。")}</p>
          </div>
          {pending && <span className="omp-badge is-pending">{t("待保存")}</span>}
        </div>
        {entry ? (
          <>
            <div className="memory-backend-row">
              <label className="memory-backend-label" htmlFor="memory-backend-select">
                {t("记忆后端")}<code>memory.backend</code>
              </label>
              <select
                id="memory-backend-select"
                className="settings-select memory-backend-select"
                value={backend}
                onChange={(event) => setBackend(event.target.value)}
              >
                {hasCurrent && <option value={backend}>{backend}{t("（当前值）")}</option>}
                {optionValues.map((value) => (
                  <option key={value} value={value}>
                    {BACKEND_COPY[value]?.label ?? value}{t("（")}{value}{t("）")}</option>
                ))}
              </select>
            </div>
            <div className="settings-desc">{BACKEND_COPY[backend]?.description ?? ompT(entry.description)}</div>
            {backend === "local" && (() => {
              const autolearn = snapshot?.entries.find((item) => item.id === "autolearn.enabled");
              const enabled = autolearn ? (autolearn.effective ?? autolearn.value) === true : false;
              return enabled ? null : (
                <div className="omp-warning">
                  {t("local 后端下模型写入长期记忆依赖 learn 工具：请在下方「高级记忆设置」开启 autolearn.enabled，保存后新会话即可让模型记住经验（写入 learned.md）。")}
                </div>
              );
            })()}
            {entry.provenance === "project" && (
              <div className="omp-warning">{t("当前生效值来自项目配置；此处保存的是全局值，可能不会覆盖项目配置。")}</div>
            )}
            {entry.provenance === "env" && (
              <div className="omp-warning">
                {t("当前生效值来自环境变量")}{entry.envName ? ` ${entry.envName}` : ""}{t("；此处保存全局值不会覆盖环境变量。")}</div>
            )}
            {pending && (
              <div className="omp-warning">{t("后端已修改但尚未保存；保存后 /memory 命令才会使用新后端。")}</div>
            )}
            {entry.hasGlobal && !pending && (
              <div className="settings-desc">
                {t("全局值：")}<code>{typeof entry.globalValue === "string" ? entry.globalValue : t("（未设置）")}</code>
              </div>
            )}
          </>
        ) : (
          <div className="settings-desc">{loading ? t("正在读取 omp 设置…") : t("未找到 memory.backend 设置项。")}</div>
        )}
      </section>

      <section className="memory-card">
        <div className="memory-card-head">
          <div>
            <div className="memory-card-title">{t("记忆内容与维护")}</div>
            <p className="settings-desc">
              {t("通过内置")}<code>/memory</code> {" "}{t("命令读取当前注入内容、统计与队列，或执行整理/清空。local 的「查看记忆内容」等价于")}{" "}
              <code>memory://root</code>{t("（")}<code>memory_summary.md</code> + <code>learned.md</code>{t("）。")}</p>
          </div>
        </div>
        {!kernelReady && (
          <div className="omp-warning">{t("请先打开一个会话；记忆查看与维护通过当前会话的内核执行。")}</div>
        )}
        <div className="memory-actions">
          <button type="button" className="ghost-btn memory-action-btn" disabled={disabled} onClick={() => void run("view", t("查看记忆内容"))}>
            <Eye size={13} /> {t("查看记忆内容")}</button>
          <button type="button" className="ghost-btn memory-action-btn" disabled={disabled} onClick={() => void run("stats", t("刷新统计"))}>
            <RefreshCw size={13} /> {t("刷新统计")}</button>
          <button type="button" className="ghost-btn memory-action-btn" disabled={disabled} onClick={() => void run("queue", t("查看队列"))}>
            <List size={13} /> {t("查看队列")}</button>
          <button type="button" className="ghost-btn memory-action-btn" disabled={disabled} onClick={() => void run("sync", t("立即整理"))}>
            <Play size={13} /> {t("立即整理")}</button>
          <button
            type="button"
            className="ghost-btn memory-action-btn is-danger"
            disabled={disabled}
            onClick={() => void run("clear", t("清空记忆"))}
          >
            <Trash2 size={13} /> {t("清空记忆")}</button>
        </div>
        {busy && <div className="settings-desc">{t("正在执行 /memory")}{" "}{busy}…</div>}
        {output ? (
          <div className="memory-output-card">
            <div className="memory-output-head">
              <span>{output.label}</span>
              <span className="memory-output-time">{output.at}</span>
            </div>
            <pre className="memory-output">{output.text}</pre>
          </div>
        ) : (
          <div className="settings-empty memory-output-empty">{t("尚未读取记忆内容；点击上方按钮开始。")}</div>
        )}
      </section>

      {error && !snapshot ? (
        <div className="settings-empty omp-error">
          <span>{t("读取 omp 设置失败：")}{error}</span>
          <button type="button" className="ghost-btn" onClick={onRetry}>
            {t("重试")}</button>
        </div>
      ) : (
        <div className="memory-advanced">
          <div className="omp-group-title">{t("高级记忆设置")}</div>
          <OmpSettingsPanel
            tab="memory"
            snapshot={snapshot}
            loading={loading}
            error={error}
            changes={changes}
            onDraft={onDraft}
            onRetry={onRetry}
            excludeIds={MEMORY_BACKEND_EXCLUDE}
          />
        </div>
      )}
    </div>
  );
}
