import { useEffect, useState } from "react";
import { Clock3, SquareTerminal, Trash2, X } from "lucide-react";
import { backgroundJobTitle } from "../lib/backgroundJobs";
import { formatClock } from "../lib/messages";
import type { BackgroundJob } from "../types";
import { t } from "../lib/i18n";
import { LoadingTip } from "./LoadingTip";

interface BackgroundTaskPanelProps {
  jobs: BackgroundJob[];
  onCancel: (jobId: string) => Promise<void> | void;
  /** Loading tips ("小尾巴") shown inside the expanded card; hidden when disabled. */
  tips?: string[];
  tipsEnabled?: boolean;
  onDismissTip?: () => void;
}

/** WorkBuddy background-task pill floating above the composer, expanding into a stoppable list. */
export function BackgroundTaskPanel({ jobs, onCancel, tips, tipsEnabled, onDismissTip }: BackgroundTaskPanelProps) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [stopping, setStopping] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (jobs.length === 0) {
      if (open) setOpen(false);
      return;
    }
    if (!open) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [jobs.length, open]);

  if (jobs.length === 0) return null;

  const stop = async (jobId: string) => {
    setStopping((prev) => ({ ...prev, [jobId]: true }));
    try {
      await onCancel(jobId);
    } finally {
      setStopping((prev) => {
        if (!prev[jobId]) return prev;
        const next = { ...prev };
        delete next[jobId];
        return next;
      });
    }
  };

  return (
    <div className="bg-task-wrap">
      {!open ? (
        <button
          type="button"
          className="bg-task-pill"
          aria-expanded={false}
          onClick={() => {
            setNow(Date.now());
            setOpen(true);
          }}
        >
          <Clock3 size={15} />
          <span>{t("{count} 个后台任务运行中", { count: jobs.length })}</span>
        </button>
      ) : (
        <div className="bg-task-card">
          <div className="bg-task-head">
            <span className="bg-task-head-title">
              <Clock3 size={15} />
              <span>{jobs.length} {" "}{t("个后台任务运行中，后台任务不消耗积分")}</span>
            </span>
            <button
              type="button"
              className="bg-task-close"
              aria-label={t("收起后台任务")}
              title={t("收起")}
              onClick={() => setOpen(false)}
            >
              <X size={16} />
            </button>
          </div>
          {tipsEnabled !== false && tips && tips.length > 0 && (
            <LoadingTip tips={tips} onDismiss={onDismissTip} />
          )}
          <div className="bg-task-list">
            {jobs.map((job) => {
              const title = backgroundJobTitle(job);
              return (
                <div className="bg-task-row" key={job.id}>
                  <span className="bg-task-icon" aria-hidden="true">
                    <SquareTerminal size={15} />
                  </span>
                  <span className="bg-task-name" title={job.label || title}>
                    {title}
                  </span>
                  <span className="bg-task-time">{t("已运行")}{" "}{formatClock(now - job.startTime, true)}</span>
                  <button
                    type="button"
                    className="bg-task-stop"
                    aria-label={t("停止后台任务 {title}", { title: title })}
                    title={t("停止后台任务")}
                    disabled={!!stopping[job.id]}
                    onClick={() => void stop(job.id)}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
