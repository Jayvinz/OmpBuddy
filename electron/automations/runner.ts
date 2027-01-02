import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import type { OmpKernel } from "../omp/kernel";
import { detachedProcessOption, killProcessTree } from "../process-tree";
import {
  MAX_OUTPUT_CHARS,
  MAX_PRECHECK_OUTPUT_CHARS,
  type Automation,
  type AutomationPrecheckResult,
  type AutomationRun,
  type AutomationRunUsage,
} from "./schedule";
import { t } from "../i18n";
import { recordFrameUsage, recordPromptUsage } from "../capability-usage";

export interface RunnerContext {
  automation: Automation;
  run: AutomationRun;
  kernelFactory: (workspace: string) => OmpKernel;
  getDefaultModel: (workspace: string) => Promise<string | null>;
  statusStore: { set: (sessionId: string, status: "working" | "completed" | "failed", reason?: string) => void };
  update: (patch: Partial<AutomationRun>) => void;
  addPendingUi: (frame: Record<string, unknown>) => void;
  removePendingUi: (requestId: string) => void;
  clearPendingUi: () => void;
  registerRespond: (respond: ((response: Record<string, unknown>) => void) | null) => void;
  onSessionId: (sessionId: string) => void;
  trackKernel?: (kernel: OmpKernel | null) => void;
  signal: AbortSignal;
  timeoutMs: number;
}

export interface RunnerOutcome {
  status: "completed" | "failed" | "skipped" | "aborted";
  error?: string;
  output?: string;
  usage?: AutomationRunUsage;
  precheck?: AutomationPrecheckResult;
  sessionId?: string;
  sessionFile?: string;
}

interface CommandResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  output: string;
  timedOut: boolean;
  aborted: boolean;
  error?: string;
}

interface PromptResultFrame {
  status: "completed" | "aborted" | "error";
  sessionSettled: boolean;
  errorMessage?: string;
}

export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  // shortcut: electron tsconfig lib is ES2022 (no Promise.withResolvers); replace when lib is raised.
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function errorMessage(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (typeof rec.message === "string" && rec.message) return rec.message;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
}

function numberOrZero(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function capTail(text: string, max: number): string {
  return text.length <= max ? text : text.slice(text.length - max);
}

function truncateHead(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function truncateTail(text: string, max: number): string {
  return text.length <= max ? text : `…${text.slice(text.length - max + 1)}`;
}

function formatShortStamp(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function runShellCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
  signal: AbortSignal,
  maxOutputChars: number,
): Promise<CommandResult> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve({ exitCode: null, stdout: "", stderr: "", output: "", timedOut: false, aborted: true });
      return;
    }
    let child: ChildProcess;
    try {
      child = spawn(command, {
        cwd,
        shell: true,
        windowsHide: true,
        env: process.env,
        stdio: ["ignore", "pipe", "pipe"],
        ...detachedProcessOption,
      });
    } catch (err) {
      resolve({ exitCode: null, stdout: "", stderr: "", output: "", timedOut: false, aborted: false, error: errorMessage(err) });
      return;
    }
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let spawnError: string | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      killProcessTree(child);
    }, Math.max(1, timeoutMs));
    const onAbort = () => {
      aborted = true;
      killProcessTree(child);
    };
    signal.addEventListener("abort", onAbort, { once: true });
    const finish = (exitCode: number | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      const combined = [stdout, stderr].filter((part) => part.trim()).join("\n").trim();
      resolve({
        exitCode,
        stdout,
        stderr,
        output: combined ? truncateTail(combined, maxOutputChars) : "",
        timedOut,
        aborted,
        ...(spawnError ? { error: spawnError } : {}),
      });
    };
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout = capTail(stdout + chunk.toString("utf8"), maxOutputChars * 2);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr = capTail(stderr + chunk.toString("utf8"), maxOutputChars * 2);
    });
    child.on("error", (err) => {
      spawnError = errorMessage(err);
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

function textOfMessageContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts: string[] = [];
  for (const block of content) {
    if (!block || typeof block !== "object" || Array.isArray(block)) continue;
    const rec = block as Record<string, unknown>;
    if (rec.type === "text" && typeof rec.text === "string") parts.push(rec.text);
  }
  return parts.join("\n");
}

function collectMessages(kernel: OmpKernel, startedAt: number): Promise<{ output?: string; usage?: AutomationRunUsage }> {
  return kernel
    .send<Record<string, unknown>>({ type: "get_messages" }, 15_000)
    .then((data) => {
      const messages = Array.isArray(data?.messages) ? data.messages : [];
      const assistants: Array<{ text: string; timestamp: number; usage: Record<string, unknown> | null }> = [];
      for (const raw of messages) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const msg = raw as Record<string, unknown>;
        if (msg.role !== "assistant") continue;
        const timestamp =
          typeof msg.timestamp === "number"
            ? msg.timestamp
            : typeof msg.timestamp === "string"
              ? Date.parse(msg.timestamp)
              : NaN;
        const usage =
          msg.usage && typeof msg.usage === "object" && !Array.isArray(msg.usage)
            ? (msg.usage as Record<string, unknown>)
            : null;
        assistants.push({ text: textOfMessageContent(msg.content).trim(), timestamp, usage });
      }
      const inWindow = assistants.filter((item) => Number.isFinite(item.timestamp) && item.timestamp >= startedAt - 1000);
      const selected = inWindow.length > 0 ? inWindow : assistants.slice(-1);
      let output = "";
      for (const item of selected) {
        if (item.text) output = item.text;
      }
      const usage: AutomationRunUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
      let anyUsage = false;
      for (const item of selected) {
        if (!item.usage) continue;
        const input = numberOrZero(item.usage.input);
        const out = numberOrZero(item.usage.output);
        const cacheRead = numberOrZero(item.usage.cacheRead);
        const cacheWrite = numberOrZero(item.usage.cacheWrite);
        const total = numberOrZero(item.usage.totalTokens) || input + out + cacheRead + cacheWrite;
        if (input || out || total) {
          anyUsage = true;
          usage.inputTokens += input;
          usage.outputTokens += out;
          usage.totalTokens += total;
        }
      }
      return {
        ...(output ? { output: truncateHead(output, MAX_OUTPUT_CHARS) } : {}),
        ...(anyUsage ? { usage } : {}),
      };
    })
    .catch(() => ({}));
}

function extractPromptError(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === "string") return value;
  if (typeof value !== "object" || Array.isArray(value)) return undefined;
  const rec = value as Record<string, unknown>;
  const message = typeof rec.message === "string" ? rec.message : "";
  const code = typeof rec.code === "string" && rec.code ? t("（{code}）", { code: rec.code }) : "";
  if (!message && !code) return undefined;
  return `${message}${code}`;
}

export async function executeRun(ctx: RunnerContext): Promise<RunnerOutcome> {
  const { automation, run } = ctx;
  let isDir = false;
  try {
    isDir = fs.statSync(automation.workspace).isDirectory();
  } catch {
    isDir = false;
  }
  if (!isDir) return { status: "failed", error: t("工作区不存在：{workspace}", { workspace: automation.workspace }) };
  if (ctx.signal.aborted) return { status: "aborted", error: t("运行已取消") };

  let precheckResult: AutomationPrecheckResult | undefined;
  if (run.trigger === "scheduled" && automation.precheck) {
    const startedAt = Date.now();
    const precheck = automation.precheck;
    const result = await runShellCommand(
      precheck.command,
      automation.workspace,
      precheck.timeoutSeconds * 1000,
      ctx.signal,
      MAX_PRECHECK_OUTPUT_CHARS,
    );
    precheckResult = {
      command: precheck.command,
      exitCode: result.exitCode,
      durationMs: Date.now() - startedAt,
      timedOut: result.timedOut,
      ...(result.output ? { output: result.output } : {}),
      ...(result.error ? { error: result.error } : {}),
    };
    if (result.aborted) return { status: "aborted", error: t("运行已取消"), precheck: precheckResult };
    if (result.timedOut) {
      return { status: "skipped", error: t("预检超时（{timeoutSeconds} 秒）", { timeoutSeconds: precheck.timeoutSeconds }), precheck: precheckResult };
    }
    if (result.exitCode !== 0) {
      const reason =
        result.exitCode === null
          ? t("预检执行失败：{value}", { value: result.error ?? t("未知错误") })
          : t("预检未通过（退出码 {exitCode}）", { exitCode: result.exitCode });
      return { status: "skipped", error: reason, precheck: precheckResult };
    }
  }

  if (automation.action.kind === "shell") {
    const startedAt = Date.now();
    ctx.update({ status: "running", startedAt });
    const result = await runShellCommand(
      automation.action.command,
      automation.workspace,
      ctx.timeoutMs,
      ctx.signal,
      MAX_OUTPUT_CHARS,
    );
    if (result.aborted) {
      return { status: "aborted", error: t("运行已取消"), ...(result.output ? { output: result.output } : {}), ...(precheckResult ? { precheck: precheckResult } : {}) };
    }
    if (result.timedOut) {
      return {
        status: "failed",
        error: t("运行超时（{value} 分钟）", { value: Math.round(ctx.timeoutMs / 60_000) }),
        ...(result.output ? { output: result.output } : {}),
        ...(precheckResult ? { precheck: precheckResult } : {}),
      };
    }
    if (result.exitCode === 0) {
      return { status: "completed", ...(result.output ? { output: result.output } : {}), ...(precheckResult ? { precheck: precheckResult } : {}) };
    }
    const reason =
      result.exitCode === null ? t("命令执行失败：{value}", { value: result.error ?? t("未知错误") }) : t("命令退出码 {exitCode}", { exitCode: result.exitCode });
    return {
      status: "failed",
      error: reason,
      ...(result.output ? { output: result.output } : {}),
      ...(precheckResult ? { precheck: precheckResult } : {}),
    };
  }

  return executePromptRun(ctx, precheckResult);
}

async function executePromptRun(
  ctx: RunnerContext,
  precheckResult: AutomationPrecheckResult | undefined,
): Promise<RunnerOutcome> {
  const { automation, run } = ctx;
  const action = automation.action;
  if (action.kind !== "prompt") return { status: "failed", error: t("动作类型无效") };
  const withPrecheck = (outcome: RunnerOutcome): RunnerOutcome =>
    precheckResult ? { ...outcome, precheck: precheckResult } : outcome;

  if (!action.model) {
    const defaultModel = await ctx.getDefaultModel(automation.workspace).catch(() => null);
    if (!defaultModel) {
      return withPrecheck({
        status: "failed",
        error: t("未配置模型，请先在设置 → 模型与密钥中配置默认模型，或为自动化指定模型"),
      });
    }
  }

  const kernel = ctx.kernelFactory(automation.workspace);
  ctx.trackKernel?.(kernel);
  const pendingIds = new Set<string>();
  let waiting = false;
  ctx.registerRespond((response) => {
    const responseId = typeof response.id === "string" ? response.id : "";
    if (responseId && pendingIds.delete(responseId) && pendingIds.size === 0 && waiting) {
      waiting = false;
      ctx.update({ status: "running" });
    }
    try {
      kernel.respondUi(response);
    } catch {
      /* kernel already gone */
    }
  });

  const promptId = `auto-${run.id}`;
  let promptResult: PromptResultFrame | null = null;
  let settled = false;
  let postAdmissionError: string | null = null;
  let exitInfo: { code: number | null; signal: string | null } | null = null;
  let wakePrompt: (() => void) | null = null;
  let wakeSettled: (() => void) | null = null;
  let abortReason: "cancel" | "timeout" | null = null;
  let abortSent = false;
  const commandOutputs: string[] = [];

  const wakePromptResult = () => {
    const wake = wakePrompt;
    wakePrompt = null;
    wake?.();
  };
  const wakeSettledWait = () => {
    const wake = wakeSettled;
    wakeSettled = null;
    wake?.();
  };

  const onFrame = (frame: unknown) => {
    if (!frame || typeof frame !== "object" || Array.isArray(frame)) return;
    const f = frame as Record<string, unknown>;
    try {
      recordFrameUsage(f);
    } catch {
      /* usage recording must never break automation frames */
    }
    const type = typeof f.type === "string" ? f.type : "";
    if (type === "prompt_result" && f.id === promptId) {
      promptResult = {
        status: f.status === "completed" || f.status === "aborted" ? f.status : "error",
        sessionSettled: f.sessionSettled === true,
        ...(f.status === "error" ? { errorMessage: extractPromptError(f.error) } : {}),
      };
      wakePromptResult();
      return;
    }
    if (type === "session_settled") {
      settled = true;
      wakeSettledWait();
      return;
    }
    if (type === "response" && f.success === false && f.id === promptId) {
      postAdmissionError = errorMessage(f.error ?? "prompt failed");
      wakePromptResult();
      return;
    }
    if (type === "extension_ui_request") {
      const method = typeof f.method === "string" ? f.method : "";
      if (["select", "confirm", "input", "editor", "ask", "form"].includes(method) && typeof f.id === "string" && f.id) {
        pendingIds.add(f.id);
        waiting = true;
        ctx.addPendingUi(f);
        ctx.update({ status: "waiting" });
      } else if (method === "cancel" && typeof f.targetId === "string" && pendingIds.has(f.targetId)) {
        pendingIds.delete(f.targetId);
        ctx.removePendingUi(f.targetId);
        if (pendingIds.size === 0 && waiting) {
          waiting = false;
          ctx.update({ status: "running" });
        }
      }
      return;
    }
    if (type === "command_output" && typeof f.text === "string" && f.text) {
      commandOutputs.push(f.text);
    }
  };
  const onExit = (code: number | null, signal: string | null) => {
    exitInfo = { code, signal };
    wakePromptResult();
    wakeSettledWait();
  };
  kernel.on("frame", onFrame);
  kernel.on("exit", onExit);

  const requestAbort = () => {
    if (abortSent) return;
    abortSent = true;
    if (kernel.isAlive) {
      void kernel.send({ type: "abort" }, 5000).catch(() => undefined);
    }
  };
  const onAbortSignal = () => {
    if (abortReason === null) abortReason = "cancel";
    requestAbort();
    wakePromptResult();
    wakeSettledWait();
  };
  ctx.signal.addEventListener("abort", onAbortSignal, { once: true });

  const readState = (): {
    promptResult: PromptResultFrame | null;
    postAdmissionError: string | null;
    exitInfo: { code: number | null; signal: string | null } | null;
    settled: boolean;
    abortReason: "cancel" | "timeout" | null;
  } => ({ promptResult, postAdmissionError, exitInfo, settled, abortReason });

  let timeoutTimer: NodeJS.Timeout | null = null;
  let sessionId: string | undefined;
  let sessionFile: string | undefined;
  let startedAt = 0;
  let statusStoreSessionId: string | undefined;

  try {
    if (ctx.signal.aborted) return withPrecheck({ status: "aborted", error: t("运行已取消") });
    try {
      await kernel.start();
    } catch (err) {
      return withPrecheck({ status: "failed", error: t("内核启动失败：{value}", { value: errorMessage(err) }) });
    }
    if (ctx.signal.aborted) return withPrecheck({ status: "aborted", error: t("运行已取消") });

    if (action.sessionMode === "reuse") {
      sessionId = automation.sessionId ?? randomUUID();
      let createdNew = false;
      if (automation.sessionId) {
        try {
          await kernel.send({ type: "switch_session", sessionId }, 60_000);
        } catch {
          await kernel.send({ type: "new_session", sessionId }, 60_000);
          createdNew = true;
        }
      } else {
        await kernel.send({ type: "new_session", sessionId }, 60_000);
        createdNew = true;
      }
      ctx.onSessionId(sessionId);
      if (createdNew) {
        await kernel.send({ type: "set_session_name", name: t("自动化：{name}", { name: automation.name }) }, 30_000).catch(() => undefined);
      }
    } else {
      sessionId = randomUUID();
      await kernel.send({ type: "new_session", sessionId }, 60_000);
      await kernel
        .send({ type: "set_session_name", name: t("自动化：{name} · {value}", { name: automation.name, value: formatShortStamp(Date.now()) }) }, 30_000)
        .catch(() => undefined);
    }
    if (action.model) {
      const slash = action.model.indexOf("/");
      const provider = action.model.slice(0, slash);
      const modelId = action.model.slice(slash + 1);
      await kernel.send({ type: "set_model", provider, modelId }, 60_000);
    }
    const state = await kernel.send<Record<string, unknown>>({ type: "get_state" }, 30_000);
    if (typeof state?.sessionFile === "string" && state.sessionFile) sessionFile = state.sessionFile;
    if (typeof state?.sessionId === "string" && state.sessionId) sessionId = state.sessionId;
    startedAt = Date.now();
    statusStoreSessionId = sessionId;
    ctx.update({
      status: "running",
      startedAt,
      ...(sessionId ? { sessionId } : {}),
      ...(sessionFile ? { sessionFile } : {}),
    });
    if (sessionId) ctx.statusStore.set(sessionId, "working");

    timeoutTimer = setTimeout(() => {
      if (abortReason === null) abortReason = "timeout";
      requestAbort();
      wakePromptResult();
      wakeSettledWait();
    }, Math.max(1, ctx.timeoutMs));

    let agentInvoked = true;
    try {
      void recordPromptUsage(action.prompt);
      const ack = await kernel.send<Record<string, unknown>>({ id: promptId, type: "prompt", message: action.prompt }, 60_000);
      agentInvoked = ack?.agentInvoked !== false;
    } catch (err) {
      if (abortReason === "timeout") return withPrecheck({ status: "failed", error: t("运行超时（30 分钟）") });
      if (abortReason === "cancel") return withPrecheck({ status: "aborted", error: t("运行已取消") });
      return withPrecheck({ status: "failed", error: t("提示词发送失败：{value}", { value: errorMessage(err) }) });
    }

    if (!agentInvoked) {
      const collected = await collectMessages(kernel, startedAt);
      const fallback = commandOutputs.join("\n").trim();
      const output = collected.output ?? (fallback ? truncateHead(fallback, MAX_OUTPUT_CHARS) : undefined);
      if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "completed");
      return withPrecheck({
        status: "completed",
        ...(output ? { output } : {}),
        ...(collected.usage ? { usage: collected.usage } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(sessionFile ? { sessionFile } : {}),
      });
    }

    const initial = readState();
    if (!initial.promptResult && !initial.postAdmissionError && !initial.exitInfo && !initial.abortReason) {
      const gate = deferred<void>();
      wakePrompt = gate.resolve;
      await gate.promise;
    }

    const afterAbort = readState();
    if (afterAbort.abortReason && !afterAbort.promptResult && !afterAbort.exitInfo) {
      const gate = deferred<void>();
      const timer = setTimeout(() => gate.resolve(), 8000);
      wakePrompt = () => {
        clearTimeout(timer);
        gate.resolve();
      };
      const nowState = readState();
      if (nowState.promptResult || nowState.exitInfo) {
        clearTimeout(timer);
        wakePrompt = null;
        gate.resolve();
      }
      await gate.promise;
    }

    const finishAborted = async (): Promise<RunnerOutcome> => {
      const reason = readState().abortReason;
      const collected = await collectMessages(kernel, startedAt);
      const fallback = commandOutputs.join("\n").trim();
      const output = collected.output ?? (fallback ? truncateHead(fallback, MAX_OUTPUT_CHARS) : undefined);
      if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "failed", "aborted");
      return withPrecheck({
        status: reason === "timeout" ? "failed" : "aborted",
        error: reason === "timeout" ? t("运行超时（30 分钟）") : t("运行已取消"),
        ...(output ? { output } : {}),
        ...(collected.usage ? { usage: collected.usage } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(sessionFile ? { sessionFile } : {}),
      });
    };

    const afterWait = readState();
    if (afterWait.abortReason === "timeout" || afterWait.abortReason === "cancel") {
      if (afterWait.promptResult?.status !== "completed") {
        return await finishAborted();
      }
    }

    if (afterWait.postAdmissionError) {
      const reason = afterWait.postAdmissionError;
      if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "failed", reason);
      return withPrecheck({
        status: "failed",
        error: reason,
        ...(sessionId ? { sessionId } : {}),
        ...(sessionFile ? { sessionFile } : {}),
      });
    }

    const resultFrame = afterWait.promptResult;
    if (!resultFrame) {
      const exit = afterWait.exitInfo;
      const reason = exit
        ? t("内核异常退出（{value}{value2}）", { value: exit.code ?? "null", value2: exit.signal ? `/${exit.signal}` : "" })
        : t("内核未返回运行结果");
      if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "failed", reason);
      return withPrecheck({
        status: "failed",
        error: reason,
        ...(sessionId ? { sessionId } : {}),
        ...(sessionFile ? { sessionFile } : {}),
      });
    }

    if (resultFrame.status === "error") {
      const reason = resultFrame.errorMessage ?? t("模型返回错误");
      if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "failed", reason);
      return withPrecheck({
        status: "failed",
        error: reason,
        ...(sessionId ? { sessionId } : {}),
        ...(sessionFile ? { sessionFile } : {}),
      });
    }
    if (resultFrame.status === "aborted") {
      const collected = await collectMessages(kernel, startedAt);
      if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "failed", "aborted");
      return withPrecheck({
        status: "aborted",
        error: t("运行已取消"),
        ...(collected.output ? { output: collected.output } : {}),
        ...(collected.usage ? { usage: collected.usage } : {}),
        ...(sessionId ? { sessionId } : {}),
        ...(sessionFile ? { sessionFile } : {}),
      });
    }

    if (!resultFrame.sessionSettled && !afterWait.settled && !afterWait.exitInfo) {
      const gate = deferred<void>();
      wakeSettled = gate.resolve;
      await gate.promise;
    }
    const finalState = readState();
    if (finalState.abortReason === "timeout" || finalState.abortReason === "cancel") {
      return await finishAborted();
    }
    if (finalState.exitInfo && !finalState.settled && !resultFrame.sessionSettled) {
      const exit = finalState.exitInfo;
      const reason = t("内核异常退出（{value}{value2}）", { value: exit.code ?? "null", value2: exit.signal ? `/${exit.signal}` : "" });
      if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "failed", reason);
      return withPrecheck({
        status: "failed",
        error: reason,
        ...(sessionId ? { sessionId } : {}),
        ...(sessionFile ? { sessionFile } : {}),
      });
    }

    const collected = await collectMessages(kernel, startedAt);
    const fallback = commandOutputs.join("\n").trim();
    const output = collected.output ?? (fallback ? truncateHead(fallback, MAX_OUTPUT_CHARS) : undefined);
    if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "completed");
    return withPrecheck({
      status: "completed",
      ...(output ? { output } : {}),
      ...(collected.usage ? { usage: collected.usage } : {}),
      ...(sessionId ? { sessionId } : {}),
      ...(sessionFile ? { sessionFile } : {}),
    });
  } catch (err) {
    const reason = errorMessage(err);
    if (statusStoreSessionId) ctx.statusStore.set(statusStoreSessionId, "failed", reason);
    const abortedBy = readState().abortReason;
    return withPrecheck({
      status: abortedBy === "timeout" ? "failed" : abortedBy === "cancel" ? "aborted" : "failed",
      error: abortedBy === "timeout" ? t("运行超时（30 分钟）") : abortedBy === "cancel" ? t("运行已取消") : t("运行失败：{reason}", { reason: reason }),
      ...(sessionId ? { sessionId } : {}),
      ...(sessionFile ? { sessionFile } : {}),
    });
  } finally {
    clearTimeout(timeoutTimer ?? undefined);
    ctx.signal.removeEventListener("abort", onAbortSignal);
    ctx.clearPendingUi();
    ctx.registerRespond(null);
    kernel.removeListener("frame", onFrame);
    kernel.removeListener("exit", onExit);
    try {
      await kernel.dispose(3000);
    } catch {
      kernel.kill();
    }
    ctx.trackKernel?.(null);
  }
}
