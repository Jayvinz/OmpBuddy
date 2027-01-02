import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import type { OmpKernel } from "../omp/kernel";
import { deferred, executeRun, type RunnerContext } from "./runner";
import { AutomationStore } from "./store";
import {
  RUN_TIMEOUT_MS,
  isTerminalRunStatus,
  nextOccurrenceAfter,
  normalizeAutomationDraft,
  outcomeForRunStatus,
  resolveSaveState,
  systemTimeZone,
  type Automation,
  type AutomationDraft,
  type AutomationPendingUi,
  type AutomationRun,
  type AutomationSnapshot,
} from "./schedule";
import { t } from "../i18n";

export interface AutomationNotification {
  kind: "completed" | "failed" | "waiting";
  title: string;
  body: string;
}

export interface AutomationServiceOptions {
  userDataDir: string;
  kernelFactory: (workspace: string) => OmpKernel;
  getDefaultModel: (workspace: string) => Promise<string | null>;
  statusStore: { set: (sessionId: string, status: "working" | "completed" | "failed", reason?: string) => void };
  onChange?: () => void;
  notify?: (notification: AutomationNotification) => void;
  tickMs?: number;
}

interface ActiveRun {
  runId: string;
  automationId: string;
  controller: AbortController;
  respond: ((response: Record<string, unknown>) => void) | null;
  kernel: OmpKernel | null;
}

function errorMessage(value: unknown): string {
  return value instanceof Error ? value.message : String(value);
}

function delay(ms: number): Promise<void> {
  const gate = deferred<void>();
  setTimeout(() => gate.resolve(), ms);
  return gate.promise;
}

export class AutomationService {
  private readonly store: AutomationStore;
  private readonly kernelFactory: (workspace: string) => OmpKernel;
  private readonly getDefaultModel: (workspace: string) => Promise<string | null>;
  private readonly statusStore: AutomationServiceOptions["statusStore"];
  private readonly onChange?: () => void;
  private readonly notify?: (notification: AutomationNotification) => void;
  private readonly tickMs: number;
  private readonly systemTz = systemTimeZone();
  private readonly pendingUi = new Map<string, AutomationPendingUi[]>();
  private queue: string[] = [];
  private active: ActiveRun | null = null;
  private activePromise: Promise<void> | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private ticking = false;

  constructor(options: AutomationServiceOptions) {
    this.store = new AutomationStore(options.userDataDir);
    this.kernelFactory = options.kernelFactory;
    this.getDefaultModel = options.getDefaultModel;
    this.statusStore = options.statusStore;
    this.onChange = options.onChange;
    this.notify = options.notify;
    this.tickMs = options.tickMs ?? 30_000;
  }

  start(): void {
    if (this.timer) return;
    this.reconcile();
    this.timer = setInterval(() => this.tick(), this.tickMs);
    this.tick();
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer ?? undefined);
    this.timer = null;
    this.queue = [];
    if (this.active) {
      this.active.controller.abort();
      this.active.respond = null;
      try {
        this.active.kernel?.kill();
      } catch {
        /* already gone */
      }
    }
    const now = Date.now();
    let changed = false;
    for (const run of this.store.runs) {
      if (!isTerminalRunStatus(run.status)) {
        run.status = "failed";
        run.error = t("应用退出，运行中断");
        run.finishedAt = now;
        changed = true;
      }
    }
    this.pendingUi.clear();
    if (changed) {
      this.syncLastOutcomeFromRuns();
      try {
        this.store.save();
      } catch {
        /* best-effort on shutdown */
      }
    }
  }

  snapshot(): AutomationSnapshot {
    return this.store.snapshot(
      [...this.pendingUi.values()].flat().map((item) => ({ ...item })),
    );
  }

  /** Read-only: true while any scheduled or manual run is queued/running/waiting. */
  hasActiveRuns(): boolean {
    return this.store.runs.some((run) => !isTerminalRunStatus(run.status));
  }

  private reconcile(): void {
    const now = Date.now();
    let changed = false;
    for (const run of this.store.runs) {
      if (!isTerminalRunStatus(run.status)) {
        run.status = "failed";
        run.error = t("应用退出，运行中断");
        run.finishedAt = now;
        changed = true;
      }
    }
    if (changed) {
      this.syncLastOutcomeFromRuns();
      try {
        this.store.save();
      } catch {
        /* keep startup alive even if the file is unwritable */
      }
    }
  }

  private syncLastOutcomeFromRuns(): void {
    for (const automation of this.store.automations) {
      let latest: AutomationRun | null = null;
      for (const run of this.store.runs) {
        if (run.automationId !== automation.id || !isTerminalRunStatus(run.status)) continue;
        const at = run.finishedAt ?? run.createdAt;
        if (!latest || at >= (latest.finishedAt ?? latest.createdAt)) latest = run;
      }
      if (latest) {
        automation.lastRunAt = latest.finishedAt ?? latest.createdAt;
        automation.lastOutcome = outcomeForRunStatus(latest.status);
      }
    }
  }

  private persist(): void {
    try {
      this.store.save();
    } catch (err) {
      console.warn(`[ompbuddy] 保存 automations.json 失败：${errorMessage(err)}`);
    }
    this.emit();
  }

  private persistStrict(): void {
    try {
      this.store.save();
    } catch (err) {
      throw new Error(t("保存 automations.json 失败：{value}", { value: errorMessage(err) }));
    }
    this.emit();
  }

  private emit(): void {
    try {
      this.onChange?.();
    } catch {
      /* renderer may be gone */
    }
  }

  private workspaceExists(workspace: string): boolean {
    try {
      return fs.statSync(workspace).isDirectory();
    } catch {
      return false;
    }
  }

  save(rawDraft: unknown): Automation {
    const draft = rawDraft as Partial<AutomationDraft> | null;
    const id = draft && typeof draft.id === "string" ? draft.id.trim() : "";
    const existing = id ? this.store.findAutomation(id) : undefined;
    if (id && !existing) throw new Error(t("自动化不存在或已删除"));
    const now = Date.now();
    const normalized = normalizeAutomationDraft(rawDraft, {
      now,
      systemTz: this.systemTz,
      workspaceExists: (workspace) => this.workspaceExists(workspace),
      existing,
    });
    const resolved = resolveSaveState({ draft: normalized, existing, now });
    const keepSessionId =
      normalized.action.kind === "prompt" &&
      normalized.action.sessionMode === "reuse" &&
      existing?.action.kind === "prompt" &&
      existing.action.sessionMode === "reuse"
        ? existing.sessionId
        : undefined;
    const automation: Automation = {
      id: existing?.id ?? randomUUID(),
      name: normalized.name,
      action: normalized.action,
      workspace: normalized.workspace,
      schedule: normalized.schedule,
      timezone: normalized.timezone,
      missedGraceMinutes: normalized.missedGraceMinutes,
      status: resolved.status,
      nextRunAt: resolved.nextRunAt,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      ...(normalized.precheck ? { precheck: normalized.precheck } : {}),
      ...(normalized.expiresAt !== undefined ? { expiresAt: normalized.expiresAt } : {}),
      ...(existing?.lastRunAt !== undefined ? { lastRunAt: existing.lastRunAt } : {}),
      ...(existing?.lastOutcome ? { lastOutcome: existing.lastOutcome } : {}),
      ...(keepSessionId ? { sessionId: keepSessionId } : {}),
    };
    const previous = this.store.automations.slice();
    if (existing) {
      const index = this.store.automations.findIndex((item) => item.id === existing.id);
      if (index >= 0) this.store.automations[index] = automation;
      else this.store.automations.push(automation);
    } else {
      this.store.automations.push(automation);
    }
    try {
      this.persistStrict();
    } catch (err) {
      this.store.automations = previous;
      throw err;
    }
    return automation;
  }

  setStatus(id: string, status: unknown): Automation {
    if (status !== "active" && status !== "paused") throw new Error(t("状态无效"));
    const automation = this.store.findAutomation(id);
    if (!automation) throw new Error(t("自动化不存在或已删除"));
    if (automation.status === "done") throw new Error(t("单次任务已完成，无法更改状态"));
    const now = Date.now();
    const before = { status: automation.status, nextRunAt: automation.nextRunAt, updatedAt: automation.updatedAt };
    automation.updatedAt = now;
    if (status === "paused") {
      automation.status = "paused";
    } else {
      const next = nextOccurrenceAfter(automation.schedule, now, automation.timezone);
      const expired =
        (automation.expiresAt !== undefined && (automation.expiresAt <= now || next === null || next > automation.expiresAt)) ||
        (automation.schedule.kind === "once" && next === null);
      if (expired) {
        automation.status = "done";
        automation.nextRunAt = null;
      } else {
        automation.status = "active";
        automation.nextRunAt = next;
      }
    }
    try {
      this.persistStrict();
    } catch (err) {
      Object.assign(automation, before);
      throw err;
    }
    return automation;
  }

  async delete(id: string): Promise<void> {
    const automation = this.store.findAutomation(id);
    if (!automation) throw new Error(t("自动化不存在或已删除"));
    const activeRun = this.store.runs.find(
      (run) => run.automationId === id && !isTerminalRunStatus(run.status),
    );
    if (activeRun) {
      if (this.active?.runId === activeRun.id) {
        this.active.controller.abort();
        if (this.activePromise) await Promise.race([this.activePromise, delay(10_000)]);
      } else {
        this.queue = this.queue.filter((runId) => runId !== activeRun.id);
      }
    }
    const previousAutomations = this.store.automations;
    const previousRuns = this.store.runs;
    const removedPending = new Map<string, AutomationPendingUi[]>();
    for (const run of this.store.runs) {
      if (run.automationId === id) {
        const pending = this.pendingUi.get(run.id);
        if (pending) removedPending.set(run.id, pending);
        this.pendingUi.delete(run.id);
      }
    }
    this.store.automations = this.store.automations.filter((item) => item.id !== id);
    this.store.runs = this.store.runs.filter((run) => run.automationId !== id);
    try {
      this.persistStrict();
    } catch (err) {
      this.store.automations = previousAutomations;
      this.store.runs = previousRuns;
      for (const [runId, pending] of removedPending) this.pendingUi.set(runId, pending);
      throw err;
    }
  }

  runNow(id: string): AutomationRun {
    const automation = this.store.findAutomation(id);
    if (!automation) throw new Error(t("自动化不存在或已删除"));
    if (automation.status === "done") throw new Error(t("单次任务已完成，无法再次运行"));
    const now = Date.now();
    if (automation.expiresAt !== undefined && automation.expiresAt <= now) {
      automation.status = "done";
      automation.nextRunAt = null;
      automation.updatedAt = now;
      this.persist();
      throw new Error(t("自动化已过期，无法立即运行"));
    }
    if (this.hasActiveRun(id)) throw new Error(t("该自动化正在运行中，请等待当前运行结束"));
    const run: AutomationRun = {
      id: randomUUID(),
      automationId: id,
      trigger: "manual",
      scheduledFor: now,
      status: "pending",
      createdAt: now,
    };
    this.store.runs.push(run);
    this.queue.push(run.id);
    try {
      this.persistStrict();
    } catch (err) {
      this.store.runs = this.store.runs.filter((item) => item.id !== run.id);
      this.queue = this.queue.filter((runId) => runId !== run.id);
      throw err;
    }
    this.drainQueue();
    return this.store.findRun(run.id) ?? run;
  }

  async cancelRun(runId: string): Promise<AutomationRun> {
    const run = this.store.findRun(runId);
    if (!run) throw new Error(t("运行记录不存在"));
    if (isTerminalRunStatus(run.status)) return run;
    if (this.active?.runId === runId) {
      this.active.controller.abort();
      if (this.activePromise) await Promise.race([this.activePromise, delay(10_000)]);
      if (this.pendingUi.delete(runId)) this.emit();
      return this.store.findRun(runId) ?? run;
    }
    const queueIndex = this.queue.indexOf(runId);
    this.queue = this.queue.filter((id) => id !== runId);
    const current = this.store.findRun(runId);
    if (current && !isTerminalRunStatus(current.status)) {
      const previousRun = { ...current };
      const automation = this.store.findAutomation(current.automationId);
      const previousAutomation = automation
        ? { lastRunAt: automation.lastRunAt, lastOutcome: automation.lastOutcome, updatedAt: automation.updatedAt }
        : null;
      current.status = "aborted";
      current.error = t("运行已取消");
      current.finishedAt = Date.now();
      if (automation) this.recordTerminal(automation, current);
      try {
        this.persistStrict();
      } catch (err) {
        Object.assign(current, previousRun);
        if (automation && previousAutomation) Object.assign(automation, previousAutomation);
        if (queueIndex >= 0) this.queue.splice(queueIndex, 0, runId);
        throw err;
      }
      this.pendingUi.delete(runId);
    }
    return this.store.findRun(runId) ?? run;
  }

  uiResponse(runId: string, rawResponse: unknown): void {
    if (!rawResponse || typeof rawResponse !== "object" || Array.isArray(rawResponse)) {
      throw new Error(t("响应无效"));
    }
    const response = rawResponse as Record<string, unknown>;
    const requestId = typeof response.id === "string" ? response.id : "";
    const list = this.pendingUi.get(runId);
    const pending = requestId ? list?.find((item) => item.requestId === requestId) : undefined;
    if (!pending) throw new Error(t("审批请求已失效或已处理"));
    if (!this.active || this.active.runId !== runId || !this.active.respond) {
      throw new Error(t("运行已结束，无法响应"));
    }
    const respond = this.active.respond;
    respond({ ...response, type: "extension_ui_response", id: pending.requestId });
    const remaining = (list ?? []).filter((item) => item !== pending);
    if (remaining.length) {
      this.pendingUi.set(runId, remaining);
      this.emit();
    } else {
      this.pendingUi.delete(runId);
      this.applyRunUpdate(runId, { status: "running" });
    }
  }

  private hasActiveRun(automationId: string): boolean {
    return this.store.runs.some((run) => run.automationId === automationId && !isTerminalRunStatus(run.status));
  }

  private recordTerminal(automation: Automation, run: AutomationRun): void {
    const finishedAt = run.finishedAt ?? Date.now();
    automation.lastRunAt = finishedAt;
    automation.lastOutcome = outcomeForRunStatus(run.status);
    automation.updatedAt = finishedAt;
  }

  private tick(): void {
    if (this.stopped || this.ticking) return;
    this.ticking = true;
    try {
      const now = Date.now();
      let changed = false;
      const due: Automation[] = [];
      for (const automation of this.store.automations) {
        if (automation.status === "done") continue;
        if (automation.expiresAt !== undefined && automation.expiresAt <= now) {
          automation.status = "done";
          automation.nextRunAt = null;
          automation.updatedAt = now;
          changed = true;
          continue;
        }
        if (automation.status !== "active") continue;
        if (automation.nextRunAt === null) {
          const next = nextOccurrenceAfter(automation.schedule, now, automation.timezone);
          if (
            next === null ||
            (automation.expiresAt !== undefined && next > automation.expiresAt) ||
            (automation.schedule.kind === "once" && next === null)
          ) {
            automation.status = "done";
            automation.nextRunAt = null;
            automation.updatedAt = now;
            changed = true;
            continue;
          }
          automation.nextRunAt = next;
          automation.updatedAt = now;
          changed = true;
        }
        if (automation.nextRunAt <= now) due.push(automation);
      }
      due.sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0));
      for (const automation of due) {
        if (automation.status !== "active" || automation.nextRunAt === null || automation.nextRunAt > now) continue;
        const occurrence = automation.nextRunAt;
        if (automation.schedule.kind === "once") {
          automation.status = "done";
          automation.nextRunAt = null;
        } else {
          const next = nextOccurrenceAfter(automation.schedule, Math.max(now, occurrence), automation.timezone);
          if (next === null || (automation.expiresAt !== undefined && next > automation.expiresAt)) {
            automation.status = "done";
            automation.nextRunAt = null;
          } else {
            automation.nextRunAt = next;
          }
        }
        automation.updatedAt = now;
        changed = true;
        const graceMs = automation.missedGraceMinutes * 60_000;
        const missed = now - occurrence > graceMs;
        const run: AutomationRun = {
          id: randomUUID(),
          automationId: automation.id,
          trigger: "scheduled",
          scheduledFor: occurrence,
          status: "pending",
          createdAt: now,
        };
        if (missed) {
          run.status = "skipped";
          run.finishedAt = now;
          run.error = t("错过执行时间（超出宽限）");
          this.recordTerminal(automation, run);
          this.store.runs.push(run);
        } else if (this.hasActiveRun(automation.id)) {
          run.status = "skipped";
          run.finishedAt = now;
          run.error = t("上一次运行尚未结束");
          this.recordTerminal(automation, run);
          this.store.runs.push(run);
        } else {
          this.store.runs.push(run);
          this.queue.push(run.id);
        }
      }
      if (changed) this.persist();
      this.drainQueue();
    } finally {
      this.ticking = false;
    }
  }

  private drainQueue(): void {
    if (this.stopped || this.active) return;
    while (this.queue.length > 0) {
      const runId = this.queue.shift();
      if (!runId) return;
      const run = this.store.findRun(runId);
      if (!run || isTerminalRunStatus(run.status)) continue;
      const automation = this.store.findAutomation(run.automationId);
      if (!automation) {
        run.status = "failed";
        run.error = t("自动化已删除");
        run.finishedAt = Date.now();
        this.persist();
        continue;
      }
      const active: ActiveRun = {
        runId,
        automationId: automation.id,
        controller: new AbortController(),
        respond: null,
        kernel: null,
      };
      this.active = active;
      const promise = this.execute(run, automation, active).finally(() => {
        if (this.active === active) this.active = null;
        this.activePromise = null;
        if (!this.stopped) this.drainQueue();
      });
      this.activePromise = promise;
      return;
    }
  }

  private async execute(run: AutomationRun, automation: Automation, active: ActiveRun): Promise<void> {
    const snapshot = structuredClone(automation);
    try {
      const ctx: RunnerContext = {
        automation: snapshot,
        run: structuredClone(run),
        kernelFactory: this.kernelFactory,
        getDefaultModel: this.getDefaultModel,
        statusStore: this.statusStore,
        update: (patch) => this.applyRunUpdate(run.id, patch),
        addPendingUi: (frame) => this.addPendingUi(run.id, automation, frame),
        removePendingUi: (requestId) => this.removePendingUi(run.id, requestId),
        clearPendingUi: () => this.clearPendingUi(run.id),
        registerRespond: (respond) => {
          if (this.active?.runId === run.id) this.active.respond = respond;
        },
        onSessionId: (sessionId) => {
          if (
            automation.action.kind === "prompt" &&
            automation.action.sessionMode === "reuse" &&
            automation.sessionId !== sessionId
          ) {
            automation.sessionId = sessionId;
            automation.updatedAt = Date.now();
            this.persist();
          }
        },
        trackKernel: (kernel) => {
          if (this.active?.runId === run.id) this.active.kernel = kernel;
        },
        signal: active.controller.signal,
        timeoutMs: RUN_TIMEOUT_MS,
      };
      const outcome = await executeRun(ctx);
      if (this.stopped) return;
      const finishedAt = Date.now();
      this.applyRunUpdate(run.id, {
        status: outcome.status,
        finishedAt,
        ...(outcome.error ? { error: outcome.error } : {}),
        ...(outcome.output ? { output: outcome.output } : {}),
        ...(outcome.usage ? { usage: outcome.usage } : {}),
        ...(outcome.precheck ? { precheck: outcome.precheck } : {}),
        ...(outcome.sessionId ? { sessionId: outcome.sessionId } : {}),
        ...(outcome.sessionFile ? { sessionFile: outcome.sessionFile } : {}),
      });
      const current = this.store.findAutomation(automation.id);
      if (current) {
        current.lastRunAt = finishedAt;
        current.lastOutcome = outcomeForRunStatus(outcome.status);
        current.updatedAt = finishedAt;
        this.persist();
      }
      if (outcome.status === "completed") {
        this.notify?.({
          kind: "completed",
          title: t("自动化运行完成：{name}", { name: automation.name }),
          body: outcome.output ? outcome.output.slice(0, 120) : t("运行已完成"),
        });
      } else if (outcome.status === "failed") {
        this.notify?.({
          kind: "failed",
          title: t("自动化运行失败：{name}", { name: automation.name }),
          body: outcome.error ?? t("运行失败"),
        });
      }
    } catch (err) {
      if (this.stopped) return;
      const finishedAt = Date.now();
      const error = errorMessage(err);
      this.applyRunUpdate(run.id, { status: "failed", error, finishedAt });
      const current = this.store.findAutomation(automation.id);
      if (current) {
        current.lastRunAt = finishedAt;
        current.lastOutcome = "failed";
        current.updatedAt = finishedAt;
        this.persist();
      }
      this.notify?.({ kind: "failed", title: t("自动化运行失败：{name}", { name: automation.name }), body: error });
    } finally {
      const hadPendingUi = this.pendingUi.delete(run.id);
      if (this.active?.runId === run.id) {
        this.active.respond = null;
        this.active.kernel = null;
      }
      if (hadPendingUi) this.emit();
    }
  }

  private addPendingUi(runId: string, automation: Automation, frame: Record<string, unknown>): void {
    if (this.stopped) return;
    const requestId = typeof frame.id === "string" ? frame.id : "";
    if (!requestId) return;
    const list = this.pendingUi.get(runId) ?? [];
    const existing = list.find((item) => item.requestId === requestId);
    if (existing) {
      existing.frame = frame;
      this.emit();
      return;
    }
    list.push({
      runId,
      automationId: automation.id,
      workspace: automation.workspace,
      requestId,
      frame,
    });
    this.pendingUi.set(runId, list);
    this.emit();
    this.notify?.({
      kind: "waiting",
      title: t("自动化等待确认：{name}", { name: automation.name }),
      body: typeof frame.title === "string" && frame.title ? frame.title : t("运行已暂停，等待你的确认"),
    });
  }

  private removePendingUi(runId: string, requestId: string): void {
    const list = this.pendingUi.get(runId);
    if (!list) return;
    const remaining = list.filter((item) => item.requestId !== requestId);
    if (remaining.length) this.pendingUi.set(runId, remaining);
    else this.pendingUi.delete(runId);
    this.emit();
  }

  private clearPendingUi(runId: string): void {
    if (!this.pendingUi.delete(runId)) return;
    this.emit();
  }

  private applyRunUpdate(runId: string, patch: Partial<AutomationRun>): void {
    if (this.stopped) return;
    const run = this.store.findRun(runId);
    if (!run) return;
    Object.assign(run, patch);
    this.persist();
  }
}
