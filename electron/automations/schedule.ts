import * as path from "node:path";

export type AutomationSchedule =
  | { kind: "once"; at: number }
  | { kind: "interval"; everyMinutes: number; anchorAt: number }
  | { kind: "cron"; expression: string };

export type AutomationAction =
  | { kind: "prompt"; prompt: string; sessionMode: "new" | "reuse"; model?: string }
  | { kind: "shell"; command: string };

export interface AutomationPrecheck {
  command: string;
  timeoutSeconds: number;
}

export type AutomationStatus = "active" | "paused" | "done";
export type AutomationOutcome = "completed" | "failed" | "skipped" | "aborted";

export interface Automation {
  id: string;
  name: string;
  action: AutomationAction;
  workspace: string;
  schedule: AutomationSchedule;
  timezone: string;
  precheck?: AutomationPrecheck;
  missedGraceMinutes: number;
  expiresAt?: number;
  status: AutomationStatus;
  nextRunAt: number | null;
  lastRunAt?: number;
  lastOutcome?: AutomationOutcome;
  sessionId?: string;
  createdAt: number;
  updatedAt: number;
}

export type AutomationRunStatus =
  | "pending"
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "skipped"
  | "aborted";

export interface AutomationRunUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AutomationPrecheckResult {
  command: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  output?: string;
  error?: string;
}

export interface AutomationRun {
  id: string;
  automationId: string;
  trigger: "scheduled" | "manual";
  scheduledFor: number;
  status: AutomationRunStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  sessionId?: string;
  sessionFile?: string;
  error?: string;
  output?: string;
  usage?: AutomationRunUsage;
  precheck?: AutomationPrecheckResult;
}

export interface AutomationPendingUi {
  runId: string;
  automationId: string;
  workspace: string;
  frame: Record<string, unknown>;
}

export interface AutomationSnapshot {
  automations: Automation[];
  runs: AutomationRun[];
  pendingUi: AutomationPendingUi[];
  recoveryWarning?: string;
}

export interface AutomationDraft {
  id?: string;
  name: string;
  action: AutomationAction;
  workspace: string;
  schedule: AutomationSchedule;
  timezone?: string;
  precheck?: { command: string; timeoutSeconds?: number } | null;
  missedGraceMinutes?: number;
  expiresAt?: number | null;
  status?: "active" | "paused";
}

export const DEFAULT_MISSED_GRACE_MINUTES = 60;
export const MAX_MISSED_GRACE_MINUTES = 1440;
export const MIN_INTERVAL_MINUTES = 5;
export const MAX_INTERVAL_MINUTES = 10080;
export const MAX_CRON_LENGTH = 200;
export const MAX_OUTPUT_CHARS = 4000;
export const MAX_PRECHECK_OUTPUT_CHARS = 1000;
export const MAX_RUNS_PER_AUTOMATION = 100;
export const RUN_TIMEOUT_MS = 30 * 60_000;
export const DEFAULT_PRECHECK_TIMEOUT_SECONDS = 60;
export const MAX_NAME_LENGTH = 100;
export const MAX_PROMPT_LENGTH = 20000;
export const MAX_COMMAND_LENGTH = 2000;

export interface ParsedCron {
  expression: string;
  minutes: number[];
  hours: number[];
  daysOfMonth: Set<number>;
  months: Set<number>;
  daysOfWeek: Set<number>;
  domRestricted: boolean;
  dowRestricted: boolean;
}

function parseCronNumberList(field: string, min: number, max: number, label: string): Set<number> {
  const out = new Set<number>();
  if (!field) throw new Error(`${label}字段为空`);
  for (const part of field.split(",")) {
    if (!part) throw new Error(`${label}字段无效：${field}`);
    const [base, stepText, extra] = part.split("/");
    if (extra !== undefined) throw new Error(`${label}字段步长无效：${part}`);
    let step = 1;
    if (stepText !== undefined) {
      if (!/^\d+$/.test(stepText)) throw new Error(`${label}字段步长无效：${part}`);
      step = Number(stepText);
      if (!Number.isInteger(step) || step <= 0) throw new Error(`${label}字段步长必须为正整数：${part}`);
    }
    let start: number;
    let end: number;
    if (base === "*") {
      start = min;
      end = max;
    } else if (base.includes("-")) {
      const [a, b, rest] = base.split("-");
      if (rest !== undefined || !/^\d+$/.test(a) || !/^\d+$/.test(b)) {
        throw new Error(`${label}字段范围无效：${part}`);
      }
      start = Number(a);
      end = Number(b);
      if (start > end) throw new Error(`${label}字段范围倒置：${part}`);
    } else {
      if (!/^\d+$/.test(base)) throw new Error(`${label}字段无效：${part}`);
      start = Number(base);
      end = stepText !== undefined ? max : start;
    }
    if (start < min || end > max) throw new Error(`${label}字段越界：${part}`);
    for (let value = start; value <= end; value += step) out.add(value);
  }
  return out;
}

export function normalizeCronExpression(expression: string): string {
  return expression.trim().replace(/\s+/g, " ");
}

export function parseCron(expression: string): ParsedCron {
  const normalized = normalizeCronExpression(expression);
  if (!normalized) throw new Error("cron 表达式不能为空");
  if (Buffer.byteLength(normalized, "utf8") > MAX_CRON_LENGTH) {
    throw new Error(`cron 表达式不能超过 ${MAX_CRON_LENGTH} 字节`);
  }
  const fields = normalized.split(" ");
  if (fields.length !== 5) throw new Error(`cron 表达式需要 5 个字段（分 时 日 月 周），实际 ${fields.length} 个`);
  const [minuteField, hourField, domField, monthField, dowField] = fields;
  const minutes = parseCronNumberList(minuteField, 0, 59, "分钟");
  const hours = parseCronNumberList(hourField, 0, 23, "小时");
  const daysOfMonth = parseCronNumberList(domField, 1, 31, "日");
  const months = parseCronNumberList(monthField, 1, 12, "月");
  const dowRaw = parseCronNumberList(dowField, 0, 7, "星期");
  const daysOfWeek = new Set<number>();
  for (const value of dowRaw) daysOfWeek.add(value === 7 ? 0 : value);
  return {
    expression: normalized,
    minutes: [...minutes].sort((a, b) => a - b),
    hours: [...hours].sort((a, b) => a - b),
    daysOfMonth,
    months,
    daysOfWeek,
    domRestricted: domField !== "*",
    dowRestricted: dowField !== "*",
  };
}

export function isValidTimeZone(timezone: string): boolean {
  if (!timezone || typeof timezone !== "string") return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function systemTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

interface WallParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timezone: string): Intl.DateTimeFormat {
  let formatter = formatterCache.get(timezone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    formatterCache.set(timezone, formatter);
  }
  return formatter;
}

function wallPartsAt(utcMs: number, timezone: string): WallParts {
  const parts = zoneFormatter(timezone).formatToParts(new Date(utcMs));
  const read = (type: string): number => {
    const found = parts.find((part) => part.type === type);
    return found ? Number(found.value) : 0;
  };
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour: read("hour") % 24,
    minute: read("minute"),
  };
}

function zoneOffsetAt(utcMs: number, timezone: string): number {
  const base = Math.floor(utcMs / 60_000) * 60_000;
  const parts = wallPartsAt(base, timezone);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - base;
}

/** Convert a wall-clock time in `timezone` to epoch ms; returns null for a DST gap (nonexistent time). */
export function zonedWallTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timezone: string,
): number | null {
  const guess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let offset = zoneOffsetAt(guess, timezone);
  let utc = guess - offset;
  const second = zoneOffsetAt(utc, timezone);
  if (second !== offset) {
    offset = second;
    utc = guess - offset;
  }
  const check = wallPartsAt(utc, timezone);
  if (
    check.year !== year ||
    check.month !== month ||
    check.day !== day ||
    check.hour !== hour ||
    check.minute !== minute
  ) {
    return null;
  }
  return utc;
}

function cronDayMatches(parsed: ParsedCron, year: number, month: number, day: number): boolean {
  if (!parsed.months.has(month)) return false;
  const domOk = parsed.domRestricted ? parsed.daysOfMonth.has(day) : true;
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  const dowOk = parsed.dowRestricted ? parsed.daysOfWeek.has(weekday) : true;
  if (parsed.domRestricted && parsed.dowRestricted) return domOk || dowOk;
  return domOk && dowOk;
}

export function nextCronOccurrence(parsed: ParsedCron, after: number, timezone: string): number | null {
  const start = wallPartsAt(after, timezone);
  let year = start.year;
  let month = start.month;
  let day = start.day;
  const maxDays = 9 * 366 + 2;
  for (let i = 0; i < maxDays; i += 1) {
    if (cronDayMatches(parsed, year, month, day)) {
      for (const hour of parsed.hours) {
        for (const minute of parsed.minutes) {
          const utc = zonedWallTimeToUtc(year, month, day, hour, minute, timezone);
          if (utc !== null && utc > after) return utc;
        }
      }
    }
    const next = new Date(Date.UTC(year, month - 1, day + 1));
    year = next.getUTCFullYear();
    month = next.getUTCMonth() + 1;
    day = next.getUTCDate();
  }
  return null;
}

export function nextOccurrenceAfter(schedule: AutomationSchedule, after: number, timezone: string): number | null {
  if (schedule.kind === "once") {
    return schedule.at > after ? schedule.at : null;
  }
  if (schedule.kind === "interval") {
    const period = schedule.everyMinutes * 60_000;
    if (!Number.isFinite(period) || period <= 0) return null;
    const anchor = schedule.anchorAt;
    if (after < anchor) return anchor + period;
    const steps = Math.floor((after - anchor) / period) + 1;
    return anchor + steps * period;
  }
  try {
    const parsed = parseCron(schedule.expression);
    return nextCronOccurrence(parsed, after, timezone);
  } catch {
    return null;
  }
}

const WEEKDAY_NAMES = ["日", "一", "二", "三", "四", "五", "六"];

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatLocalDateTime(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function formatCronTime(hour: number, minute: number): string {
  return `${pad2(hour)}:${pad2(minute)}`;
}

function formatCronFriendly(parsed: ParsedCron): string | null {
  if (parsed.minutes.length !== 1 || parsed.hours.length !== 1) return null;
  const minute = parsed.minutes[0];
  const hour = parsed.hours[0];
  const time = formatCronTime(hour, minute);
  if (!parsed.domRestricted && !parsed.dowRestricted) return `每天 ${time}`;
  if (!parsed.domRestricted && parsed.dowRestricted) {
    const days = [...parsed.daysOfWeek].sort((a, b) => a - b);
    if (days.length === 7) return `每天 ${time}`;
    if (days.length === 5 && days.every((d) => d >= 1 && d <= 5)) return `工作日 ${time}`;
    if (days.length === 1) return `每周${WEEKDAY_NAMES[days[0]]} ${time}`;
    return `每周${days.map((d) => WEEKDAY_NAMES[d]).join("、")} ${time}`;
  }
  if (parsed.domRestricted && !parsed.dowRestricted) {
    const doms = [...parsed.daysOfMonth].sort((a, b) => a - b);
    if (doms.length === 1 && doms[0] === 1) return `每月 1 日 ${time}`;
    return `每月 ${doms.join("、")} 日 ${time}`;
  }
  return null;
}

export function formatScheduleLabel(schedule: AutomationSchedule, timezone?: string, systemTz?: string): string {
  if (schedule.kind === "once") {
    return `单次 ${formatLocalDateTime(schedule.at)}`;
  }
  if (schedule.kind === "interval") {
    if (schedule.everyMinutes % 60 === 0) return `每 ${schedule.everyMinutes / 60} 小时`;
    return `每 ${schedule.everyMinutes} 分钟`;
  }
  let base: string;
  try {
    const parsed = parseCron(schedule.expression);
    if (parsed.minutes.length === 1 && parsed.hours.length === 24 && !parsed.domRestricted && !parsed.dowRestricted) {
      base = `每小时第 ${parsed.minutes[0]} 分`;
    } else {
      base = formatCronFriendly(parsed) ?? `自定义 cron：${parsed.expression}`;
    }
  } catch {
    base = `自定义 cron：${schedule.expression}`;
  }
  const local = systemTz || systemTimeZone();
  if (timezone && timezone !== local) return `${base}（${timezone}）`;
  return base;
}

export interface NormalizedAutomationDraft {
  name: string;
  action: AutomationAction;
  workspace: string;
  schedule: AutomationSchedule;
  timezone: string;
  precheck?: AutomationPrecheck;
  missedGraceMinutes: number;
  expiresAt?: number;
  status: "active" | "paused";
}

export interface ValidateDraftOptions {
  now: number;
  systemTz: string;
  workspaceExists: (workspace: string) => boolean;
  existing?: Automation;
}

export function normalizeAutomationDraft(raw: unknown, options: ValidateDraftOptions): NormalizedAutomationDraft {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("自动化配置无效");
  const draft = raw as Record<string, unknown>;
  const now = options.now;

  const name = typeof draft.name === "string" ? draft.name.trim() : "";
  if (!name) throw new Error("名称不能为空");
  if (name.length > MAX_NAME_LENGTH) throw new Error(`名称不能超过 ${MAX_NAME_LENGTH} 个字符`);

  const rawAction = draft.action;
  if (!rawAction || typeof rawAction !== "object" || Array.isArray(rawAction)) throw new Error("动作配置无效");
  const actionRec = rawAction as Record<string, unknown>;
  let action: AutomationAction;
  if (actionRec.kind === "prompt") {
    const prompt = typeof actionRec.prompt === "string" ? actionRec.prompt.trim() : "";
    if (!prompt) throw new Error("提示词不能为空");
    if (prompt.length > MAX_PROMPT_LENGTH) throw new Error(`提示词不能超过 ${MAX_PROMPT_LENGTH} 个字符`);
    const sessionMode = actionRec.sessionMode === "reuse" ? "reuse" : "new";
    const rawModel = typeof actionRec.model === "string" ? actionRec.model.trim() : "";
    let model: string | undefined;
    if (rawModel) {
      if (!/^[^/\s]+\/[^/\s]+$/.test(rawModel)) throw new Error("模型格式应为 provider/model");
      model = rawModel;
    }
    action = { kind: "prompt", prompt, sessionMode, ...(model ? { model } : {}) };
  } else if (actionRec.kind === "shell") {
    const command = typeof actionRec.command === "string" ? actionRec.command.trim() : "";
    if (!command) throw new Error("命令不能为空");
    if (command.length > MAX_COMMAND_LENGTH) throw new Error(`命令不能超过 ${MAX_COMMAND_LENGTH} 个字符`);
    action = { kind: "shell", command };
  } else {
    throw new Error("动作类型无效");
  }

  const workspace = typeof draft.workspace === "string" ? draft.workspace.trim() : "";
  if (!workspace) throw new Error("请选择工作区");
  if (!path.isAbsolute(workspace)) throw new Error("工作区必须是绝对路径");
  if (!options.workspaceExists(workspace)) throw new Error(`工作区不存在：${workspace}`);

  const rawSchedule = draft.schedule;
  if (!rawSchedule || typeof rawSchedule !== "object" || Array.isArray(rawSchedule)) {
    throw new Error("调度配置无效");
  }
  const scheduleRec = rawSchedule as Record<string, unknown>;
  let schedule: AutomationSchedule;
  if (scheduleRec.kind === "once") {
    const at = Number(scheduleRec.at);
    if (!Number.isFinite(at) || at <= 0) throw new Error("单次执行时间无效");
    const keepPast =
      options.existing?.schedule.kind === "once" && options.existing.schedule.at === at;
    if (at <= now && !keepPast) throw new Error("单次执行时间必须晚于当前时间");
    schedule = { kind: "once", at: Math.floor(at) };
  } else if (scheduleRec.kind === "interval") {
    const everyMinutes = Number(scheduleRec.everyMinutes);
    if (!Number.isInteger(everyMinutes) || everyMinutes < MIN_INTERVAL_MINUTES || everyMinutes > MAX_INTERVAL_MINUTES) {
      throw new Error(`间隔必须在 ${MIN_INTERVAL_MINUTES} 到 ${MAX_INTERVAL_MINUTES} 分钟之间`);
    }
    const rawAnchor = Number(scheduleRec.anchorAt);
    const anchorAt =
      options.existing?.schedule.kind === "interval" && Number.isFinite(rawAnchor)
        ? Math.floor(rawAnchor)
        : Number.isFinite(rawAnchor) && rawAnchor > 0
          ? Math.floor(rawAnchor)
          : now;
    schedule = { kind: "interval", everyMinutes, anchorAt };
  } else if (scheduleRec.kind === "cron") {
    const expression = typeof scheduleRec.expression === "string" ? normalizeCronExpression(scheduleRec.expression) : "";
    if (!expression) throw new Error("cron 表达式不能为空");
    const parsed = parseCron(expression);
    schedule = { kind: "cron", expression: parsed.expression };
  } else {
    throw new Error("调度类型无效");
  }

  const rawTz = typeof draft.timezone === "string" ? draft.timezone.trim() : "";
  const timezone = rawTz || options.systemTz;
  if (!isValidTimeZone(timezone)) throw new Error(`无效的时区：${timezone}`);
  if (schedule.kind === "cron") {
    const next = nextOccurrenceAfter(schedule, now, timezone);
    if (next === null) throw new Error("该 cron 表达式永不触发");
  }

  let precheck: AutomationPrecheck | undefined;
  const rawPrecheck = draft.precheck;
  if (rawPrecheck && typeof rawPrecheck === "object" && !Array.isArray(rawPrecheck)) {
    const rec = rawPrecheck as Record<string, unknown>;
    const command = typeof rec.command === "string" ? rec.command.trim() : "";
    if (command) {
      if (command.length > 1000) throw new Error("预检命令不能超过 1000 个字符");
      const timeoutRaw = rec.timeoutSeconds === undefined || rec.timeoutSeconds === null ? DEFAULT_PRECHECK_TIMEOUT_SECONDS : Number(rec.timeoutSeconds);
      if (!Number.isInteger(timeoutRaw) || timeoutRaw < 1 || timeoutRaw > 600) {
        throw new Error("预检超时必须在 1 到 600 秒之间");
      }
      precheck = { command, timeoutSeconds: timeoutRaw };
    }
  }

  const missedRaw = draft.missedGraceMinutes === undefined || draft.missedGraceMinutes === null ? DEFAULT_MISSED_GRACE_MINUTES : Number(draft.missedGraceMinutes);
  if (!Number.isInteger(missedRaw) || missedRaw < 0 || missedRaw > MAX_MISSED_GRACE_MINUTES) {
    throw new Error(`错过宽限必须在 0 到 ${MAX_MISSED_GRACE_MINUTES} 分钟之间`);
  }

  let expiresAt: number | undefined;
  if (draft.expiresAt !== undefined && draft.expiresAt !== null && draft.expiresAt !== "") {
    const parsedExpires = Number(draft.expiresAt);
    if (!Number.isFinite(parsedExpires) || parsedExpires <= now) throw new Error("有效期结束时间必须晚于当前时间");
    expiresAt = Math.floor(parsedExpires);
  }

  const status: "active" | "paused" = draft.status === "paused" ? "paused" : "active";

  return {
    name,
    action,
    workspace,
    schedule,
    timezone,
    ...(precheck ? { precheck } : {}),
    missedGraceMinutes: missedRaw,
    ...(expiresAt !== undefined ? { expiresAt } : {}),
    status,
  };
}

function scheduleEqual(a: AutomationSchedule, b: AutomationSchedule): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "once" && b.kind === "once") return a.at === b.at;
  if (a.kind === "interval" && b.kind === "interval") {
    return a.everyMinutes === b.everyMinutes && a.anchorAt === b.anchorAt;
  }
  if (a.kind === "cron" && b.kind === "cron") return a.expression === b.expression;
  return false;
}

export interface ResolvedSaveState {
  status: AutomationStatus;
  nextRunAt: number | null;
}

export function resolveSaveState(input: {
  draft: NormalizedAutomationDraft;
  existing?: Automation;
  now: number;
}): ResolvedSaveState {
  const { draft, existing, now } = input;
  const scheduleChanged = !existing || !scheduleEqual(existing.schedule, draft.schedule);
  const timezoneChanged = !existing || existing.timezone !== draft.timezone;
  const statusChanged = !existing || existing.status !== draft.status;
  const wasDone = existing?.status === "done";

  if (draft.status === "paused") {
    const keepNext = existing?.nextRunAt ?? null;
    const nextRunAt = keepNext !== null && keepNext > now ? keepNext : nextOccurrenceAfter(draft.schedule, now, draft.timezone);
    return { status: "paused", nextRunAt };
  }

  const shouldRecompute =
    !existing ||
    scheduleChanged ||
    timezoneChanged ||
    statusChanged ||
    wasDone ||
    existing.status === "done" ||
    existing.nextRunAt === null ||
    existing.nextRunAt <= now;

  if (!shouldRecompute && existing) {
    const kept = existing.nextRunAt;
    if (draft.expiresAt !== undefined && (kept === null || kept > draft.expiresAt || draft.expiresAt <= now)) {
      return { status: "done", nextRunAt: null };
    }
    return { status: "active", nextRunAt: kept };
  }

  const next = nextOccurrenceAfter(draft.schedule, now, draft.timezone);
  if (draft.expiresAt !== undefined && (next === null || next > draft.expiresAt)) {
    return { status: "done", nextRunAt: null };
  }
  if (draft.schedule.kind === "once" && next === null) {
    return { status: "done", nextRunAt: null };
  }
  return { status: "active", nextRunAt: next };
}

export function outcomeForRunStatus(status: AutomationRunStatus): AutomationOutcome {
  if (status === "completed") return "completed";
  if (status === "failed") return "failed";
  if (status === "skipped") return "skipped";
  return "aborted";
}

export function isTerminalRunStatus(status: AutomationRunStatus): boolean {
  return status === "completed" || status === "failed" || status === "skipped" || status === "aborted";
}

const RUN_STATUSES: readonly AutomationRunStatus[] = ["pending", "running", "waiting", "completed", "failed", "skipped", "aborted"];

function normalizeSchedule(raw: unknown): AutomationSchedule | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.kind === "once") {
    const at = Number(rec.at);
    return Number.isFinite(at) && at > 0 ? { kind: "once", at: Math.floor(at) } : null;
  }
  if (rec.kind === "interval") {
    const everyMinutes = Number(rec.everyMinutes);
    const anchorAt = Number(rec.anchorAt);
    if (
      !Number.isInteger(everyMinutes) ||
      everyMinutes < MIN_INTERVAL_MINUTES ||
      everyMinutes > MAX_INTERVAL_MINUTES ||
      !Number.isFinite(anchorAt)
    ) {
      return null;
    }
    return { kind: "interval", everyMinutes, anchorAt: Math.floor(anchorAt) };
  }
  if (rec.kind === "cron") {
    const expression = typeof rec.expression === "string" ? normalizeCronExpression(rec.expression) : "";
    try {
      const parsed = parseCron(expression);
      return { kind: "cron", expression: parsed.expression };
    } catch {
      return null;
    }
  }
  return null;
}

function normalizeAction(raw: unknown): AutomationAction | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  if (rec.kind === "prompt") {
    const prompt = typeof rec.prompt === "string" ? rec.prompt.trim() : "";
    if (!prompt) return null;
    const sessionMode = rec.sessionMode === "reuse" ? "reuse" : "new";
    const rawModel = typeof rec.model === "string" ? rec.model.trim() : "";
    const model = rawModel && /^[^/\s]+\/[^/\s]+$/.test(rawModel) ? rawModel : undefined;
    return {
      kind: "prompt",
      prompt: prompt.slice(0, MAX_PROMPT_LENGTH),
      sessionMode,
      ...(model ? { model } : {}),
    };
  }
  if (rec.kind === "shell") {
    const command = typeof rec.command === "string" ? rec.command.trim() : "";
    if (!command) return null;
    return { kind: "shell", command: command.slice(0, MAX_COMMAND_LENGTH) };
  }
  return null;
}

export function normalizeAutomationRecord(raw: unknown): Automation | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  const name = typeof rec.name === "string" ? rec.name.trim() : "";
  const workspace = typeof rec.workspace === "string" ? rec.workspace.trim() : "";
  const action = normalizeAction(rec.action);
  const schedule = normalizeSchedule(rec.schedule);
  if (!id || !name || !workspace || !action || !schedule) return null;
  const createdAt = Number.isFinite(Number(rec.createdAt)) ? Number(rec.createdAt) : Date.now();
  const updatedAt = Number.isFinite(Number(rec.updatedAt)) ? Number(rec.updatedAt) : createdAt;
  const status: AutomationStatus =
    rec.status === "active" || rec.status === "paused" || rec.status === "done" ? rec.status : "paused";
  const timezone = typeof rec.timezone === "string" && isValidTimeZone(rec.timezone) ? rec.timezone : systemTimeZone();
  const rawNext = rec.nextRunAt;
  const nextRunAt =
    rawNext === null || rawNext === undefined
      ? null
      : Number.isFinite(Number(rawNext))
        ? Math.floor(Number(rawNext))
        : null;
  const missedRaw = Number(rec.missedGraceMinutes);
  const missedGraceMinutes = Number.isInteger(missedRaw) && missedRaw >= 0 && missedRaw <= MAX_MISSED_GRACE_MINUTES ? missedRaw : DEFAULT_MISSED_GRACE_MINUTES;
  let precheck: AutomationPrecheck | undefined;
  if (rec.precheck && typeof rec.precheck === "object" && !Array.isArray(rec.precheck)) {
    const p = rec.precheck as Record<string, unknown>;
    const command = typeof p.command === "string" ? p.command.trim() : "";
    if (command) {
      const timeoutRaw = Number(p.timeoutSeconds);
      const timeoutSeconds = Number.isInteger(timeoutRaw) && timeoutRaw >= 1 && timeoutRaw <= 600 ? timeoutRaw : DEFAULT_PRECHECK_TIMEOUT_SECONDS;
      precheck = { command: command.slice(0, 1000), timeoutSeconds };
    }
  }
  const lastOutcome =
    rec.lastOutcome === "completed" || rec.lastOutcome === "failed" || rec.lastOutcome === "skipped" || rec.lastOutcome === "aborted"
      ? rec.lastOutcome
      : undefined;
  const sessionId = typeof rec.sessionId === "string" && rec.sessionId.trim() ? rec.sessionId.trim() : undefined;
  return {
    id,
    name: name.slice(0, MAX_NAME_LENGTH),
    action,
    workspace,
    schedule,
    timezone,
    ...(precheck ? { precheck } : {}),
    missedGraceMinutes,
    ...(Number.isFinite(Number(rec.expiresAt)) && Number(rec.expiresAt) > 0 ? { expiresAt: Math.floor(Number(rec.expiresAt)) } : {}),
    status,
    nextRunAt: status === "done" ? null : nextRunAt,
    ...(Number.isFinite(Number(rec.lastRunAt)) ? { lastRunAt: Math.floor(Number(rec.lastRunAt)) } : {}),
    ...(lastOutcome ? { lastOutcome } : {}),
    ...(sessionId && action.kind === "prompt" && action.sessionMode === "reuse" ? { sessionId } : {}),
    createdAt: Math.floor(createdAt),
    updatedAt: Math.floor(updatedAt),
  };
}

export function normalizeRunRecord(raw: unknown): AutomationRun | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === "string" ? rec.id.trim() : "";
  const automationId = typeof rec.automationId === "string" ? rec.automationId.trim() : "";
  if (!id || !automationId) return null;
  const status = RUN_STATUSES.includes(rec.status as AutomationRunStatus) ? (rec.status as AutomationRunStatus) : null;
  if (!status) return null;
  const createdAt = Number.isFinite(Number(rec.createdAt)) ? Number(rec.createdAt) : Date.now();
  const scheduledFor = Number.isFinite(Number(rec.scheduledFor)) ? Number(rec.scheduledFor) : createdAt;
  const trigger = rec.trigger === "manual" ? "manual" : "scheduled";
  const run: AutomationRun = {
    id,
    automationId,
    trigger,
    scheduledFor: Math.floor(scheduledFor),
    status,
    createdAt: Math.floor(createdAt),
  };
  if (Number.isFinite(Number(rec.startedAt))) run.startedAt = Math.floor(Number(rec.startedAt));
  if (Number.isFinite(Number(rec.finishedAt))) run.finishedAt = Math.floor(Number(rec.finishedAt));
  if (typeof rec.sessionId === "string" && rec.sessionId.trim()) run.sessionId = rec.sessionId.trim();
  if (typeof rec.sessionFile === "string" && rec.sessionFile.trim()) run.sessionFile = rec.sessionFile.trim();
  if (typeof rec.error === "string" && rec.error.trim()) run.error = rec.error.slice(0, 2000);
  if (typeof rec.output === "string" && rec.output) run.output = rec.output.slice(0, MAX_OUTPUT_CHARS);
  if (rec.usage && typeof rec.usage === "object" && !Array.isArray(rec.usage)) {
    const u = rec.usage as Record<string, unknown>;
    const inputTokens = Number.isFinite(Number(u.inputTokens)) ? Math.max(0, Math.floor(Number(u.inputTokens))) : 0;
    const outputTokens = Number.isFinite(Number(u.outputTokens)) ? Math.max(0, Math.floor(Number(u.outputTokens))) : 0;
    const totalTokens = Number.isFinite(Number(u.totalTokens)) ? Math.max(0, Math.floor(Number(u.totalTokens))) : inputTokens + outputTokens;
    run.usage = { inputTokens, outputTokens, totalTokens };
  }
  if (rec.precheck && typeof rec.precheck === "object" && !Array.isArray(rec.precheck)) {
    const p = rec.precheck as Record<string, unknown>;
    if (typeof p.command === "string") {
      const result: AutomationPrecheckResult = {
        command: p.command.slice(0, 1000),
        exitCode: p.exitCode === null || p.exitCode === undefined ? null : Number.isFinite(Number(p.exitCode)) ? Math.floor(Number(p.exitCode)) : null,
        durationMs: Number.isFinite(Number(p.durationMs)) ? Math.max(0, Math.floor(Number(p.durationMs))) : 0,
        timedOut: p.timedOut === true,
      };
      if (typeof p.output === "string" && p.output) result.output = p.output.slice(0, MAX_PRECHECK_OUTPUT_CHARS);
      if (typeof p.error === "string" && p.error) result.error = p.error.slice(0, 1000);
      run.precheck = result;
    }
  }
  return run;
}
