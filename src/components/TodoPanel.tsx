import { Fragment, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, SquareTerminal, X } from "lucide-react";
import type { TodoPhase, TodoTask } from "../types";
import { t } from "../lib/i18n";

type PanelTaskStatus = "pending" | "in_progress" | "completed" | "cancelled";

const DEFAULT_PHASE_NAMES: Record<string, true> = { Tasks: true, Todos: true };

function panelStatus(status: string | undefined): PanelTaskStatus {
  if (status === "completed") return "completed";
  if (status === "in_progress") return "in_progress";
  if (status === "abandoned" || status === "cancelled") return "cancelled";
  return "pending";
}

function taskText(task: TodoTask, status: PanelTaskStatus): string {
  const raw = status === "in_progress" && typeof task.activeForm === "string" && task.activeForm.trim() ? task.activeForm : task.content;
  return typeof raw === "string" ? raw.trim() : "";
}

interface TodoPanelProps {
  phases: TodoPhase[];
  active?: boolean;
  className?: string;
}

/** WorkBuddy plan-task card: expanded while active, collapsed to the header otherwise. */
export function TodoPanel({ phases, active = false, className }: TodoPanelProps) {
  const [open, setOpen] = useState(active);
  const prevActive = useRef(active);

  useEffect(() => {
    if (prevActive.current === active) return;
    prevActive.current = active;
    setOpen(active);
  }, [active]);

  const groups = phases
    .map((phase) => ({
      name: phase.name,
      tasks: (Array.isArray(phase.tasks) ? phase.tasks : [])
        .map((task, index) => {
          const status = panelStatus(task?.status);
          const text = task ? taskText(task, status) : "";
          return { key: `${text}-${index}`, text, status };
        })
        .filter((task) => task.text),
    }))
    .filter((phase) => phase.tasks.length > 0);

  if (groups.length === 0) return null;

  const showPhaseNames = groups.length > 1 || !DEFAULT_PHASE_NAMES[groups[0].name];

  const toggle = () => {
    window.getSelection()?.removeAllRanges();
    setOpen((value) => !value);
  };

  return (
    <div className={["todo-panel", open ? "is-open" : "", className].filter(Boolean).join(" ")}>
      <button type="button" className="todo-panel-head" aria-expanded={open} onClick={toggle}>
        <span className="todo-panel-head-icon" aria-hidden="true">
          <SquareTerminal size={14} />
        </span>
        <span className="todo-panel-head-main">
          <span className="todo-panel-head-title">{t("任务列表")}</span>
        </span>
        <span className="todo-panel-head-chevron" aria-hidden="true">
          <ChevronDown size={16} />
        </span>
      </button>
      {open && (
        <div className="todo-panel-detail">
          {groups.map((group, groupIndex) => (
            <Fragment key={`${group.name}-${groupIndex}`}>
              {showPhaseNames && group.name && <div className="todo-panel-phase">{group.name}</div>}
              {group.tasks.map((task) => (
                <div className={`todo-panel-item is-${task.status}`} key={task.key}>
                  <span className={`todo-panel-icon is-${task.status}`} aria-hidden="true">
                    {task.status === "completed" && <Check size={16} />}
                    {task.status === "in_progress" && <Loader2 size={16} className="todo-panel-spinner" />}
                    {task.status === "cancelled" && <X size={16} />}
                    {task.status === "pending" && <span className="todo-panel-wait" />}
                  </span>
                  <span className="todo-panel-content">
                    <span className="todo-panel-text" title={task.text}>
                      {task.text}
                    </span>
                  </span>
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
