import { useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronRight, ChevronUp, List, Loader2, X } from "lucide-react";
import type { SubagentInfo, SubagentStatus } from "../types";
import {
  isSubagentActive,
  subagentName,
  subagentRole,
  subagentStatusText,
  subagentTaskText,
  vibeStateText,
  vibeTierOf,
} from "../lib/subagents";
import { t } from "../lib/i18n";

interface SubagentDockProps {
  subagents: SubagentInfo[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

const STATUS_ICONS: Record<SubagentStatus, typeof Loader2> = {
  pending: Loader2,
  running: Loader2,
  completed: Check,
  failed: AlertCircle,
  aborted: X,
};

export function SubagentDock({ subagents, selectedId, onSelect }: SubagentDockProps) {
  const [open, setOpen] = useState(true);
  const activeCount = subagents.filter((item) => isSubagentActive(item.status)).length;
  const vibeCount = subagents.filter((item) => vibeTierOf(item) !== null).length;
  const kicker =
    vibeCount > 0
      ? activeCount > 0
        ? t("Vibe 常驻 worker 运行中 · 只读")
        : t("Vibe 常驻 worker · 只读")
      : activeCount > 0
        ? t("正在执行子任务")
        : t("子任务已结束");

  return (
    <section className="subagent-dock" aria-label={t("子代理列表")}>
      <div className="subagent-dock-kicker">{kicker}</div>
      <button
        type="button"
        className="subagent-dock-toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="subagent-dock-toggle-icon" aria-hidden="true">
          <List size={13} />
        </span>
        <span>{t("{count} 位团队成员", { count: subagents.length })}</span>
        <span className="subagent-dock-toggle-chevron" aria-hidden="true">
          {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </button>
       {vibeCount > 0 && (
        <div className="vibe-readonly-note" role="note">
          {t("RPC 未暴露 /vibe 切换与 vibe_send / vibe_kill 控制；此处只读展示 worker 状态与输出，控制请在 omp TUI/CLI 中使用 /vibe。")}</div>
      )}
      {open && (
        <div className="subagent-dock-list">
          {subagents.map((item) => {
            const tier = vibeTierOf(item);
            const role = tier ? "Vibe worker" : subagentRole(item);
            const name = subagentName(item);
            const active = isSubagentActive(item.status);
            const StatusIcon = STATUS_ICONS[item.status];
            const task = subagentTaskText(item);
            const selected = selectedId === item.id;
            const statusLabel = tier ? vibeStateText(item.vibeState) || subagentStatusText(item.status) : subagentStatusText(item.status);
            return (
              <button
                key={item.id}
                type="button"
                className={`subagent-row ${selected ? "is-selected" : ""}`}
                title={task || item.description || role}
                aria-pressed={selected}
                onClick={() => onSelect(item.id)}
              >
                <span className="subagent-avatar" aria-hidden="true">
                  <List size={13} />
                </span>
                <span className="subagent-row-label">
                  <span className="subagent-row-role">{role}</span>
                  {tier && <span className={`vibe-tier-badge is-${tier}`}>{tier}</span>}
                  {name && <span className="subagent-row-name">{name}</span>}
                </span>
                <span className={`subagent-row-status is-${item.status}`}>
                  <StatusIcon size={15} className={active ? "spin" : undefined} />
                  <span>{statusLabel}</span>
                </span>
                <ChevronRight size={16} className="subagent-row-chevron" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
