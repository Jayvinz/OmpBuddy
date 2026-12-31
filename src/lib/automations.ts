import type {
  Automation,
  AutomationAction,
  AutomationDraft,
  AutomationOutcome,
  AutomationRunStatus,
  AutomationSchedule,
  AutomationStatus,
} from "../types";
import { t } from "./i18n";

export type Tone = "ok" | "err" | "warn" | "muted" | "info";

export interface StatusMeta {
  label: string;
  tone: Tone;
}

const RUN_STATUS_META: Record<AutomationRunStatus, StatusMeta> = {
  pending: { label: t("排队中"), tone: "muted" },
  running: { label: t("运行中"), tone: "info" },
  waiting: { label: t("等待确认"), tone: "warn" },
  completed: { label: t("成功"), tone: "ok" },
  failed: { label: t("失败"), tone: "err" },
  skipped: { label: t("已跳过"), tone: "muted" },
  aborted: { label: t("已中止"), tone: "muted" },
};

export function runStatusMeta(status: AutomationRunStatus): StatusMeta {
  return RUN_STATUS_META[status] ?? { label: status, tone: "muted" };
}

const OUTCOME_META: Record<AutomationOutcome, StatusMeta> = {
  completed: { label: t("成功"), tone: "ok" },
  failed: { label: t("失败"), tone: "err" },
  skipped: { label: t("已跳过"), tone: "muted" },
  aborted: { label: t("已中止"), tone: "muted" },
};

export function outcomeMeta(outcome: AutomationOutcome): StatusMeta {
  return OUTCOME_META[outcome] ?? { label: outcome, tone: "muted" };
}

const AUTOMATION_STATUS_META: Record<AutomationStatus, StatusMeta> = {
  active: { label: t("已启用"), tone: "ok" },
  paused: { label: t("已暂停"), tone: "muted" },
  done: { label: t("已完成"), tone: "muted" },
};

export function automationStatusMeta(status: AutomationStatus): StatusMeta {
  return AUTOMATION_STATUS_META[status] ?? { label: status, tone: "muted" };
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatShortDateTime(ts: number): string {
  const d = new Date(ts);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatAutomationRelative(ts: number, now = Date.now()): string {
  const diff = ts - now;
  const abs = Math.abs(diff);
  const suffix = diff >= 0 ? t("后") : t("前");
  const minutes = Math.round(abs / 60_000);
  if (minutes < 1) return diff >= 0 ? t("即将运行") : t("刚刚");
  if (minutes < 60) return t("{minutes} 分钟{suffix}", { minutes: minutes, suffix: suffix });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("{hours} 小时{suffix}", { hours: hours, suffix: suffix });
  const days = Math.floor(hours / 24);
  return t("{days} 天{suffix}", { days: days, suffix: suffix });
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return t("0 秒");
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return t("{totalSeconds} 秒", { totalSeconds: totalSeconds });
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) return seconds > 0 ? t("{minutes} 分 {seconds} 秒", { minutes: minutes, seconds: seconds }) : t("{minutes} 分钟", { minutes: minutes });
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? t("{hours} 小时 {rest} 分", { hours: hours, rest: rest }) : t("{hours} 小时", { hours: hours });
}

export function formatTokens(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}K` : String(count);
}

export function actionSummary(action: AutomationAction): string {
  return action.kind === "prompt" ? t("发起对话") : t("执行命令");
}

export function toLocalInputValue(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function fromLocalInputValue(value: string): number {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : NaN;
}

export const WEEKDAY_LABELS = [t("周日"), t("周一"), t("周二"), t("周三"), t("周四"), t("周五"), t("周六")];

function formatTime(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)}`;
}

export function scheduleLabel(schedule: AutomationSchedule, timezone?: string, systemTz?: string): string {
  if (schedule.kind === "once") return t("单次 {value}", { value: formatDateTime(schedule.at) });
  if (schedule.kind === "interval") {
    return schedule.everyMinutes % 60 === 0
      ? t("每 {value} 小时", { value: schedule.everyMinutes / 60 })
      : t("每 {everyMinutes} 分钟", { everyMinutes: schedule.everyMinutes });
  }
  const expression = schedule.expression.trim().replace(/\s+/g, " ");
  const parts = expression.split(" ");
  let base = t("自定义 cron：{expression}", { expression: expression });
  if (parts.length === 5 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
    const minute = Number(parts[0]);
    const hour = Number(parts[1]);
    const time = formatTime(hour, minute);
    if (parts[2] === "*" && parts[3] === "*") {
      if (parts[4] === "*") base = t("每天 {time}", { time: time });
      else if (parts[4] === "1-5") base = t("工作日 {time}", { time: time });
      else if (/^[0-6](,[0-6])*$/.test(parts[4])) {
        const days = parts[4].split(",").map(Number).sort((a, b) => a - b);
        if (days.length === 7) base = t("每天 {time}", { time: time });
        else base = t("每{value} {time}", { value: days.map((d) => WEEKDAY_LABELS[d]).join(t("、")), time: time });
      }
    } else if (parts[2] !== "*" && parts[3] === "*" && parts[4] === "*" && /^\d+(,\d+)*$/.test(parts[2])) {
      const doms = parts[2].split(",").map(Number).sort((a, b) => a - b);
      base = doms.length === 1 && doms[0] === 1 ? t("每月 1 日 {time}", { time: time }) : t("每月 {value} 日 {time}", { value: doms.join(t("、")), time: time });
    }
  } else if (parts.length === 5 && /^\d+$/.test(parts[0]) && parts[1] === "*" && parts[2] === "*" && parts[3] === "*" && parts[4] === "*") {
    base = t("每小时第 {value} 分", { value: Number(parts[0]) });
  }
  const local = systemTz || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  return timezone && timezone !== local ? t("{base}（{timezone}）", { base: base, timezone: timezone }) : base;
}

export interface ScheduleFormState {
  kind: "once" | "interval" | "daily" | "weekly" | "custom";
  onceAt: string;
  intervalValue: string;
  intervalUnit: "minutes" | "hours";
  dailyTime: string;
  weeklyDays: number[];
  weeklyTime: string;
  cron: string;
  anchorAt: number;
}

export function emptyScheduleForm(now = Date.now()): ScheduleFormState {
  const onceAt = toLocalInputValue(now + 10 * 60_000);
  return {
    kind: "daily",
    onceAt,
    intervalValue: "30",
    intervalUnit: "minutes",
    dailyTime: "09:00",
    weeklyDays: [1],
    weeklyTime: "09:00",
    cron: "",
    anchorAt: now,
  };
}

export function scheduleToForm(schedule: AutomationSchedule): ScheduleFormState {
  const form = emptyScheduleForm();
  form.anchorAt = Date.now();
  if (schedule.kind === "once") {
    form.kind = "once";
    form.onceAt = toLocalInputValue(schedule.at);
    return form;
  }
  if (schedule.kind === "interval") {
    form.kind = "interval";
    form.anchorAt = schedule.anchorAt;
    if (schedule.everyMinutes % 60 === 0) {
      form.intervalUnit = "hours";
      form.intervalValue = String(schedule.everyMinutes / 60);
    } else {
      form.intervalUnit = "minutes";
      form.intervalValue = String(schedule.everyMinutes);
    }
    return form;
  }
  const parts = schedule.expression.trim().replace(/\s+/g, " ").split(" ");
  if (parts.length === 5 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
    const time = formatTime(Number(parts[1]), Number(parts[0]));
    if (parts[2] === "*" && parts[3] === "*" && parts[4] === "*") {
      form.kind = "daily";
      form.dailyTime = time;
      return form;
    }
    if (parts[2] === "*" && parts[3] === "*" && parts[4] === "1-5") {
      form.kind = "weekly";
      form.weeklyDays = [1, 2, 3, 4, 5];
      form.weeklyTime = time;
      return form;
    }
    if (parts[2] === "*" && parts[3] === "*" && /^[0-6](,[0-6])*$/.test(parts[4])) {
      form.kind = "weekly";
      form.weeklyDays = parts[4].split(",").map(Number).sort((a, b) => a - b);
      form.weeklyTime = time;
      return form;
    }
  }
  form.kind = "custom";
  form.cron = schedule.expression;
  return form;
}

export function formToSchedule(form: ScheduleFormState): AutomationSchedule {
  if (form.kind === "once") {
    const at = fromLocalInputValue(form.onceAt);
    if (!Number.isFinite(at)) throw new Error(t("请选择单次执行时间"));
    return { kind: "once", at: Math.floor(at) };
  }
  if (form.kind === "interval") {
    const value = Number(form.intervalValue);
    if (!Number.isFinite(value) || value <= 0) throw new Error(t("请输入有效的间隔"));
    const everyMinutes = form.intervalUnit === "hours" ? Math.round(value * 60) : Math.round(value);
    return { kind: "interval", everyMinutes, anchorAt: form.anchorAt };
  }
  if (form.kind === "daily") {
    const [hour, minute] = parseTimeInput(form.dailyTime);
    return { kind: "cron", expression: `${minute} ${hour} * * *` };
  }
  if (form.kind === "weekly") {
    if (form.weeklyDays.length === 0) throw new Error(t("请至少选择一天"));
    const [hour, minute] = parseTimeInput(form.weeklyTime);
    const days = [...new Set(form.weeklyDays)].sort((a, b) => a - b).join(",");
    return { kind: "cron", expression: `${minute} ${hour} * * ${days}` };
  }
  const expression = form.cron.trim().replace(/\s+/g, " ");
  if (!expression) throw new Error(t("请输入 cron 表达式"));
  return { kind: "cron", expression };
}

function parseTimeInput(value: string): [number, number] {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) throw new Error(t("时间格式应为 HH:mm"));
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) throw new Error(t("时间超出范围"));
  return [hour, minute];
}

export interface AutomationTemplate {
  id: string;
  name: string;
  description: string;
  action: AutomationAction;
  schedule: AutomationSchedule;
}

export const AUTOMATION_TEMPLATES: AutomationTemplate[] = [
  {
    id: "daily-brief",
    name: t("每日项目简报"),
    description: t("每天 09:00 汇总项目进展与待办"),
    action: {
      kind: "prompt",
      sessionMode: "new",
      prompt:
        t("阅读当前工作区的 README、TODO、最近变更（git log 最近 24 小时如有）与未完成事项，整理一份简洁的项目简报：今日重点、进行中事项、阻塞风险、建议下一步。将结果保存到工作区 digest-YYYY-MM-DD.md（使用当天日期），不要修改其他文件。"),
    },
    schedule: { kind: "cron", expression: "0 9 * * *" },
  },
  {
    id: "weekly-report",
    name: t("每周工作周报"),
    description: t("每周五 17:00 生成周报"),
    action: {
      kind: "prompt",
      sessionMode: "new",
      prompt:
        t("汇总当前工作区本周的工作：查看最近 7 天的 git 提交与变更文件、未完成的 TODO 与已知问题，输出 Markdown 周报到工作区 weekly-YYYY-MM-DD.md（使用当天日期），包含已完成、进行中、风险与下周计划。不要修改其他文件，不要自动提交。"),
    },
    schedule: { kind: "cron", expression: "0 17 * * 5" },
  },
  {
    id: "todo-triage",
    name: t("每日待办整理"),
    description: t("每天 08:30 整理今日待办"),
    action: {
      kind: "prompt",
      sessionMode: "new",
      prompt:
        t("读取当前工作区内的 TODO、计划或任务文档（如有），整理今天最重要的 3 件事与完整待办清单，标注阻塞项与负责人（如有），输出简洁摘要。若没有相关文档，请基于工作区结构给出建议清单并说明依据。"),
    },
    schedule: { kind: "cron", expression: "30 8 * * *" },
  },
  {
    id: "code-review",
    name: t("定期代码巡检"),
    description: t("每天 18:00 检查明显问题"),
    action: {
      kind: "prompt",
      sessionMode: "new",
      prompt:
        t("检查当前工作区的未提交改动与明显问题：语法/类型错误、遗留 TODO、调试残留（console.log/print）、明显未处理异常。按 P0-P2 优先级列出问题与修复建议，不要修改文件或提交代码。"),
    },
    schedule: { kind: "cron", expression: "0 18 * * *" },
  },
];

export const COMMON_TIMEZONES = [
  "UTC",
  "Asia/Shanghai",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Europe/London",
  "Europe/Berlin",
  "Europe/Paris",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Australia/Sydney",
];

export function buildDraftFromAutomation(automation: Automation): AutomationDraft {
  return {
    id: automation.id,
    name: automation.name,
    action: automation.action,
    workspace: automation.workspace,
    schedule: automation.schedule,
    timezone: automation.timezone,
    precheck: automation.precheck ?? null,
    missedGraceMinutes: automation.missedGraceMinutes,
    expiresAt: automation.expiresAt ?? null,
    status: automation.status === "paused" ? "paused" : "active",
  };
}

export function isActiveRunStatus(status: AutomationRunStatus): boolean {
  return status === "pending" || status === "running" || status === "waiting";
}
