import { useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronRight, ChevronUp, List, Loader2, X } from "lucide-react";
import type { SubagentInfo, SubagentStatus } from "../types";
import {
  isSubagentActive,
  subagentName,
  subagentRole,
  subagentStatusText,
  subagentTaskText,
} from "../lib/subagents";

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
  const kicker = activeCount > 0 ? "正在执行子任务" : "子任务已结束";

  return (
    <section className="subagent-dock" aria-label="子代理列表">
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
        <span>{subagents.length} 位团队成员</span>
        <span className="subagent-dock-toggle-chevron" aria-hidden="true">
          {open ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
        </span>
      </button>
      {open && (
        <div className="subagent-dock-list">
          {subagents.map((item) => {
            const role = subagentRole(item);
            const name = subagentName(item);
            const active = isSubagentActive(item.status);
            const StatusIcon = STATUS_ICONS[item.status];
            const task = subagentTaskText(item);
            const selected = selectedId === item.id;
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
                  {name && <span className="subagent-row-name">{name}</span>}
                </span>
                <span className={`subagent-row-status is-${item.status}`}>
                  <StatusIcon size={15} className={active ? "spin" : undefined} />
                  <span>{subagentStatusText(item.status)}</span>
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
