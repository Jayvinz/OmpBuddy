import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Clock,
  Play,
  Plus,
  RefreshCw,
  Square,
  Trash2,
  Pencil,
  FolderOpen,
  RotateCcw,
} from "lucide-react";
import type {
  ApprovalMode,
  Automation,
  AutomationDraft,
  AutomationRun,
  AutomationRunStatus,
  AutomationSnapshot,
  Settings,
  Toast,
} from "../types";
import { baseName } from "../lib/workspaces";
import { parseUiRequest } from "../lib/uiRequest";
import {
  actionSummary,
  automationStatusMeta,
  formatAutomationRelative,
  formatDateTime,
  formatDuration,
  formatShortDateTime,
  formatTokens,
  isActiveRunStatus,
  outcomeMeta,
  runStatusMeta,
  scheduleLabel,
} from "../lib/automations";
import { AutomationDialog } from "./AutomationDialog";
import { ExtensionDialog } from "./ExtensionDialog";

interface AutomationsViewProps {
  snapshot: AutomationSnapshot | null;
  loading: boolean;
  settings: Settings | null;
  defaultModel: string | null;
  systemTz: string;
  onRefresh: () => unknown | Promise<unknown>;
  onSave: (draft: AutomationDraft) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onSetStatus: (id: string, status: "active" | "paused") => Promise<void>;
  onRunNow: (id: string) => Promise<void>;
  onCancelRun: (runId: string) => Promise<void>;
  onUiResponse: (runId: string, response: Record<string, unknown>) => Promise<void>;
  onOpenSession: (sessionId?: string, sessionFile?: string) => void | Promise<void>;
  onOpenSettings: (section?: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

type TaskFilter = "all" | "active" | "paused" | "done";
type RunFilter = "all" | AutomationRunStatus;

const APPROVAL_LABELS: Record<ApprovalMode, string> = {
  yolo: "允许完全访问",
  write: "默认权限",
  "always-ask": "写入与执行前询问",
  "always-ask-cached": "记住授权的确认",
};

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

interface RunRowProps {
  run: AutomationRun;
  automationName?: string;
  now: number;
  expanded: boolean;
  busy: boolean;
  onToggle: () => void;
  onOpenSession: () => void;
  onRunAgain?: () => void;
  onShowAutomation?: () => void;
}

function RunRow({
  run,
  automationName,
  now,
  expanded,
  busy,
  onToggle,
  onOpenSession,
  onRunAgain,
  onShowAutomation,
}: RunRowProps) {
  const meta = runStatusMeta(run.status);
  const duration =
    run.startedAt !== undefined
      ? (run.finishedAt ?? now) - run.startedAt
      : run.finishedAt !== undefined
        ? run.finishedAt - run.createdAt
        : 0;
  const canOpenSession = Boolean(run.sessionId || run.sessionFile);
  const canRunAgain = run.status === "failed" || run.status === "skipped" || run.status === "aborted";
  return (
    <div className={`automation-run ${expanded ? "is-expanded" : ""}`}>
      <div className="automation-run-line">
        <span className="automation-run-time" title={formatDateTime(run.createdAt)}>
          {formatShortDateTime(run.createdAt)}
        </span>
        {automationName && (
          <button
            type="button"
            className="automation-link-btn"
            onClick={onShowAutomation}
            title="查看该自动化的运行记录"
          >
            {automationName}
          </button>
        )}
        <span className="cap-badge">{run.trigger === "scheduled" ? "定时" : "手动"}</span>
        <span className={`cap-badge automation-badge-${meta.tone}`}>{meta.label}</span>
        {duration > 0 && <span className="automation-run-meta">耗时 {formatDuration(duration)}</span>}
        {run.usage && run.usage.totalTokens > 0 && (
          <span className="automation-run-meta">tokens {formatTokens(run.usage.totalTokens)}</span>
        )}
        {run.error && <span className="automation-run-error">{run.error}</span>}
        <span className="automation-run-actions">
          <button type="button" className="cap-text-btn" onClick={onToggle} disabled={busy}>
            {expanded ? "收起输出" : "输出"}
          </button>
          {canOpenSession && (
            <button type="button" className="cap-text-btn" onClick={onOpenSession} disabled={busy}>
              <FolderOpen size={12} /> 打开会话
            </button>
          )}
          {canRunAgain && onRunAgain && (
            <button type="button" className="cap-text-btn" onClick={onRunAgain} disabled={busy}>
              <RotateCcw size={12} /> 再次运行
            </button>
          )}
        </span>
      </div>
      {expanded && (
        <div className="automation-run-detail">
          {run.precheck && (
            <div className="automation-precheck">
              <div className="automation-precheck-head">
                预检：<span className="automation-mono">{run.precheck.command}</span> · 退出码{" "}
                {run.precheck.exitCode ?? "无"} · {formatDuration(run.precheck.durationMs)}
                {run.precheck.timedOut ? " · 超时" : ""}
                {run.precheck.error ? ` · ${run.precheck.error}` : ""}
              </div>
              {run.precheck.output && <pre className="automation-output">{run.precheck.output}</pre>}
            </div>
          )}
          <pre className="automation-output">{run.output || "无输出"}</pre>
        </div>
      )}
    </div>
  );
}

export function AutomationsView({
  snapshot,
  loading,
  settings,
  defaultModel,
  systemTz,
  onRefresh,
  onSave,
  onDelete,
  onSetStatus,
  onRunNow,
  onCancelRun,
  onUiResponse,
  onOpenSession,
  onOpenSettings,
  onToast,
}: AutomationsViewProps) {
  const [tab, setTab] = useState<"tasks" | "runs">("tasks");
  const [query, setQuery] = useState("");
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("all");
  const [runFilter, setRunFilter] = useState<RunFilter>("all");
  const [expandedTasks, setExpandedTasks] = useState<Set<string>>(() => new Set());
  const [expandedRuns, setExpandedRuns] = useState<Set<string>>(() => new Set());
  const [dialog, setDialog] = useState<{ mode: "create" | "edit"; automation?: Automation } | null>(null);
  const [busyKey, setBusyKey] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const automations = snapshot?.automations ?? [];
  const runs = snapshot?.runs ?? [];
  const pendingUi = snapshot?.pendingUi ?? [];
  const hasActiveRun = runs.some((run) => isActiveRunStatus(run.status));

  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), hasActiveRun ? 1000 : 30_000);
    return () => window.clearInterval(interval);
  }, [hasActiveRun]);

  const workspaceLabels = useMemo(() => {
    const map: Record<string, string> = {};
    for (const workspace of settings?.workspaces ?? []) map[workspace] = baseName(workspace);
    if (settings?.defaultWorkspace) map[settings.defaultWorkspace] = baseName(settings.defaultWorkspace);
    return map;
  }, [settings]);

  const workspaceOptions = useMemo(() => {
    const list: Array<{ path: string; label: string }> = [];
    const seen = new Set<string>();
    const add = (workspace: string | undefined) => {
      if (!workspace || seen.has(workspace)) return;
      seen.add(workspace);
      const label = workspaceLabels[workspace] ?? baseName(workspace);
      list.push({ path: workspace, label: label && label !== workspace ? `${label}（${workspace}）` : workspace });
    };
    add(settings?.defaultWorkspace);
    for (const workspace of settings?.workspaces ?? []) add(workspace);
    return list;
  }, [settings, workspaceLabels]);

  const runsByAutomation = useMemo(() => {
    const map = new Map<string, AutomationRun[]>();
    for (const run of runs) {
      const list = map.get(run.automationId);
      if (list) list.push(run);
      else map.set(run.automationId, [run]);
    }
    return map;
  }, [runs]);

  const automationById = useMemo(() => {
    const map = new Map<string, Automation>();
    for (const item of automations) map.set(item.id, item);
    return map;
  }, [automations]);

  const activeRunByAutomation = useMemo(() => {
    const map = new Map<string, AutomationRun>();
    for (const run of runs) {
      if (isActiveRunStatus(run.status)) map.set(run.automationId, run);
    }
    return map;
  }, [runs]);

  const runAction = async (key: string, fn: () => Promise<void>) => {
    if (busyKey) return;
    setBusyKey(key);
    try {
      await fn();
      await onRefresh();
    } catch (err) {
      onToast("error", errorText(err));
    } finally {
      setBusyKey("");
    }
  };

  const toggleSet = (setter: React.Dispatch<React.SetStateAction<Set<string>>>, id: string) => {
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const normalizedQuery = query.trim().toLowerCase();
  const filteredAutomations = automations.filter((automation) => {
    if (taskFilter !== "all" && automation.status !== taskFilter) return false;
    if (!normalizedQuery) return true;
    const actionText =
      automation.action.kind === "prompt" ? automation.action.prompt : automation.action.command;
    return (
      automation.name.toLowerCase().includes(normalizedQuery) ||
      actionText.toLowerCase().includes(normalizedQuery) ||
      automation.workspace.toLowerCase().includes(normalizedQuery)
    );
  });

  const filteredRuns = runs.filter((run) => {
    if (runFilter !== "all" && run.status !== runFilter) return false;
    if (!normalizedQuery) return true;
    const name = automationById.get(run.automationId)?.name ?? "";
    return (
      name.toLowerCase().includes(normalizedQuery) ||
      (run.output ?? "").toLowerCase().includes(normalizedQuery) ||
      (run.error ?? "").toLowerCase().includes(normalizedQuery) ||
      (run.precheck?.command ?? "").toLowerCase().includes(normalizedQuery)
    );
  });

  const waitingCount = pendingUi.length;
  const pending = pendingUi[0];
  const pendingRequest = pending ? parseUiRequest(pending.frame) : null;

  const handleOpenSession = (run: AutomationRun) => {
    void Promise.resolve(onOpenSession(run.sessionId, run.sessionFile)).catch((err: unknown) =>
      onToast("error", errorText(err)),
    );
  };

  const handleDelete = (automation: Automation) => {
    const ok = window.confirm(
      `确定删除自动化「${automation.name}」吗？其运行记录将一并删除，已产生的会话会保留。`,
    );
    if (!ok) return;
    void runAction(`delete:${automation.id}`, () => onDelete(automation.id));
  };

  const handleRunNow = (automation: Automation) => {
    void runAction(`run:${automation.id}`, () => onRunNow(automation.id));
  };

  const handleSetStatus = (automation: Automation, status: "active" | "paused") => {
    void runAction(`status:${automation.id}`, () => onSetStatus(automation.id, status));
  };

  const handleCancelRun = (run: AutomationRun) => {
    void runAction(`cancel:${run.id}`, () => onCancelRun(run.id));
  };

  const handleSave = async (draft: AutomationDraft) => {
    await onSave(draft);
    setDialog(null);
  };

  const showTaskRuns = (automationId: string) => {
    setTab("tasks");
    setExpandedTasks((prev) => new Set(prev).add(automationId));
  };

  return (
    <div className="page-view cap-page">
      <header className="page-header cap-header">
        <div>
          <div className="page-title">自动化</div>
          <div className="cap-subtitle">按计划在指定工作区自动发起任务；应用需保持运行</div>
        </div>
        <div className="cap-header-actions">
          <button type="button" className="ghost-btn" onClick={() => void onRefresh()} disabled={loading}>
            <RefreshCw size={14} /> 刷新
          </button>
          <button type="button" className="primary-btn" onClick={() => setDialog({ mode: "create" })}>
            <Plus size={14} /> 新建自动化
          </button>
        </div>
      </header>

      <div className="page-body cap-body">
        <div className="panel-card cap-panel">
          {settings && settings.approvalMode !== "yolo" && (
            <div className="cap-banner cap-banner-warn automation-banner">
              <span>
                当前审批模式为「{APPROVAL_LABELS[settings.approvalMode]}」：自动化运行到需要确认的工具时会暂停并等待你在这里确认。
                无人值守任务建议在 设置 → 工具与权限 中切换为「允许完全访问」。
              </span>
              <button type="button" className="cap-link-btn" onClick={() => onOpenSettings("permissions")}>
                打开设置
              </button>
            </div>
          )}
          {snapshot?.recoveryWarning && (
            <div className="cap-banner cap-banner-error automation-banner">
              <span>{snapshot.recoveryWarning}</span>
            </div>
          )}

          <div className="cap-toolbar">
            <div className="cap-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "tasks"}
                className={`cap-tab ${tab === "tasks" ? "is-active" : ""}`}
                onClick={() => setTab("tasks")}
              >
                任务 <span className="cap-tab-count">{automations.length}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "runs"}
                className={`cap-tab ${tab === "runs" ? "is-active" : ""}`}
                onClick={() => setTab("runs")}
              >
                运行记录 <span className="cap-tab-count">{runs.length}</span>
              </button>
            </div>
            <input
              type="search"
              className="settings-input cap-search"
              value={query}
              placeholder={tab === "tasks" ? "搜索名称、提示词、命令或工作区…" : "搜索自动化名、输出或错误…"}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="cap-actions">
              {tab === "tasks" ? (
                <select
                  className="settings-select automation-filter"
                  value={taskFilter}
                  onChange={(event) => setTaskFilter(event.target.value as TaskFilter)}
                >
                  <option value="all">全部状态</option>
                  <option value="active">已启用</option>
                  <option value="paused">已暂停</option>
                  <option value="done">已完成</option>
                </select>
              ) : (
                <select
                  className="settings-select automation-filter"
                  value={runFilter}
                  onChange={(event) => setRunFilter(event.target.value as RunFilter)}
                >
                  <option value="all">全部状态</option>
                  <option value="completed">成功</option>
                  <option value="failed">失败</option>
                  <option value="skipped">已跳过</option>
                  <option value="aborted">已中止</option>
                  <option value="running">运行中</option>
                  <option value="waiting">等待确认</option>
                  <option value="pending">排队中</option>
                </select>
              )}
              {waitingCount > 0 && (
                <span className="cap-badge cap-badge-warn automation-waiting-hint">
                  {waitingCount} 个任务等待确认
                </span>
              )}
            </div>
          </div>

          {tab === "tasks" ? (
            <div className="cap-list automation-list">
              {loading && automations.length === 0 && <div className="cap-state">加载中…</div>}
              {!loading && automations.length === 0 && (
                <div className="automation-empty">
                  <Clock size={28} />
                  <div className="automation-empty-title">还没有自动化任务</div>
                  <div className="automation-empty-desc">
                    按计划自动在指定工作区运行提示词或命令，例如每天生成项目简报、定期巡检代码。
                  </div>
                  <button type="button" className="primary-btn" onClick={() => setDialog({ mode: "create" })}>
                    <Plus size={14} /> 新建自动化
                  </button>
                </div>
              )}
              {automations.length > 0 && filteredAutomations.length === 0 && (
                <div className="cap-state">没有匹配的自动化任务</div>
              )}
              {filteredAutomations.map((automation) => {
                const activeRun = activeRunByAutomation.get(automation.id);
                const automationRuns = runsByAutomation.get(automation.id) ?? [];
                const expanded = expandedTasks.has(automation.id);
                const statusMeta = automationStatusMeta(automation.status);
                const hasActive = Boolean(activeRun);
                const runNowDisabled = hasActive || automation.status === "done" || busyKey === `run:${automation.id}`;
                const runNowTitle =
                  automation.status === "done"
                    ? "单次任务已完成"
                    : hasActive
                      ? "该自动化正在运行中"
                      : "立即运行";
                const nextLine =
                  automation.status === "done"
                    ? "已完成"
                    : automation.nextRunAt === null
                      ? automation.status === "paused"
                        ? "已暂停"
                        : "未计划"
                      : automation.nextRunAt <= now
                        ? `下次运行：即将运行（${formatDateTime(automation.nextRunAt)}）`
                        : `下次运行：${formatAutomationRelative(automation.nextRunAt, now)}（${formatDateTime(automation.nextRunAt)}）`;
                const lastLine = automation.lastRunAt
                  ? `上次运行：${outcomeMeta(automation.lastOutcome ?? "completed").label} · ${formatAutomationRelative(automation.lastRunAt, Math.max(now, Date.now()))}`
                  : "从未运行";
                return (
                  <div className={`automation-card ${automation.status === "paused" ? "is-paused" : ""}`} key={automation.id}>
                    <div className="automation-card-head">
                      <div className="automation-card-title">
                        <span className="automation-name">{automation.name}</span>
                        {activeRun ? (
                          <span className={`cap-badge automation-badge-${runStatusMeta(activeRun.status).tone}`}>
                            {runStatusMeta(activeRun.status).label}
                          </span>
                        ) : automation.status !== "active" ? (
                          <span className={`cap-badge automation-badge-${statusMeta.tone}`}>{statusMeta.label}</span>
                        ) : null}
                      </div>
                      <div className="automation-card-head-actions">
                        {automation.status !== "done" && (
                          <button
                            type="button"
                            role="switch"
                            aria-checked={automation.status === "active"}
                            aria-label={automation.status === "active" ? "暂停" : "启用"}
                            title={automation.status === "active" ? "暂停" : "启用"}
                            disabled={busyKey === `status:${automation.id}`}
                            className={`nt-switch ${automation.status === "active" ? "is-on" : ""}`}
                            onClick={() =>
                              handleSetStatus(automation, automation.status === "active" ? "paused" : "active")
                            }
                          >
                            <span className="nt-switch-knob" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="cap-text-btn"
                          disabled={runNowDisabled}
                          title={runNowTitle}
                          onClick={() => handleRunNow(automation)}
                        >
                          <Play size={12} /> 立即运行
                        </button>
                        <button
                          type="button"
                          className="cap-text-btn"
                          onClick={() => setDialog({ mode: "edit", automation })}
                        >
                          <Pencil size={12} /> 编辑
                        </button>
                        <button
                          type="button"
                          className="cap-text-btn automation-danger"
                          disabled={busyKey === `delete:${automation.id}`}
                          onClick={() => handleDelete(automation)}
                        >
                          <Trash2 size={12} /> 删除
                        </button>
                      </div>
                    </div>
                    <div className="automation-card-meta">
                      <span className="cap-badge">{scheduleLabel(automation.schedule, automation.timezone, systemTz)}</span>
                      <span className="cap-badge">{actionSummary(automation.action)}</span>
                      <span className="automation-meta-text">
                        {workspaceLabels[automation.workspace] ?? baseName(automation.workspace)}
                      </span>
                      {automation.action.kind === "prompt" && (
                        <span className="automation-meta-text">
                          {automation.action.model ?? `默认模型（${defaultModel ?? "未配置"}）`}
                        </span>
                      )}
                      {automation.action.kind === "prompt" && automation.action.sessionMode === "reuse" && (
                        <span className="cap-badge">复用同一会话</span>
                      )}
                      {automation.expiresAt !== undefined && (
                        <span className="automation-meta-text">有效期至 {formatDateTime(automation.expiresAt)}</span>
                      )}
                      {automation.precheck && (
                        <span className="automation-meta-text" title={automation.precheck.command}>
                          预检：{automation.precheck.command.slice(0, 30)}
                          {automation.precheck.command.length > 30 ? "…" : ""}
                        </span>
                      )}
                    </div>
                    <div className="automation-card-times">
                      <span>{nextLine}</span>
                      <span>{lastLine}</span>
                    </div>

                    {activeRun && (
                      <div className="automation-active">
                        <div className="automation-active-head">
                          <span className={`cap-badge automation-badge-${runStatusMeta(activeRun.status).tone}`}>
                            {runStatusMeta(activeRun.status).label}
                          </span>
                          <span className="automation-run-meta">
                            {activeRun.trigger === "scheduled" ? "定时触发" : "手动触发"}
                          </span>
                          {activeRun.startedAt !== undefined && isActiveRunStatus(activeRun.status) && (
                            <span className="automation-run-meta">已运行 {formatDuration(now - activeRun.startedAt)}</span>
                          )}
                          <button
                            type="button"
                            className="cap-text-btn automation-danger"
                            disabled={busyKey === `cancel:${activeRun.id}`}
                            onClick={() => handleCancelRun(activeRun)}
                          >
                            <Square size={12} /> 停止
                          </button>
                        </div>
                        {activeRun.status === "waiting" && (
                          <div className="automation-waiting-note">
                            {pending && pending.runId === activeRun.id
                              ? "等待你确认弹出的请求；等待确认期间计入运行超时（30 分钟）。"
                              : "等待确认中；等待确认期间计入运行超时（30 分钟）。"}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="automation-card-foot">
                      <button
                        type="button"
                        className="automation-link-btn"
                        onClick={() => toggleSet(setExpandedTasks, automation.id)}
                      >
                        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        运行记录（{automationRuns.length}）
                      </button>
                    </div>
                    {expanded && (
                      <div className="automation-runs">
                        {automationRuns.length === 0 && <div className="automation-runs-empty">暂无运行记录</div>}
                        {automationRuns.slice(0, 20).map((run) => (
                          <RunRow
                            key={run.id}
                            run={run}
                            now={now}
                            expanded={expandedRuns.has(run.id)}
                            busy={busyKey === `run:${automation.id}`}
                            onToggle={() => toggleSet(setExpandedRuns, run.id)}
                            onOpenSession={() => handleOpenSession(run)}
                            onRunAgain={() => handleRunNow(automation)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="cap-list automation-list">
              {filteredRuns.length === 0 && (
                <div className="cap-state">{runs.length === 0 ? "暂无运行记录" : "没有匹配的运行记录"}</div>
              )}
              {filteredRuns.map((run) => {
                const automation = automationById.get(run.automationId);
                return (
                  <RunRow
                    key={run.id}
                    run={run}
                    automationName={automation?.name ?? "（已删除）"}
                    now={now}
                    expanded={expandedRuns.has(run.id)}
                    busy={busyKey === `run:${run.automationId}`}
                    onToggle={() => toggleSet(setExpandedRuns, run.id)}
                    onOpenSession={() => handleOpenSession(run)}
                    onShowAutomation={automation ? () => showTaskRuns(automation.id) : undefined}
                    onRunAgain={
                      automation && automation.status !== "done"
                        ? () => handleRunNow(automation)
                        : undefined
                    }
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>

      {dialog && (
        <AutomationDialog
          mode={dialog.mode}
          automation={dialog.automation}
          workspaces={workspaceOptions}
          defaultWorkspace={settings?.defaultWorkspace ?? settings?.workspaces[0] ?? ""}
          defaultModel={defaultModel}
          approvalMode={settings?.approvalMode ?? "write"}
          systemTz={systemTz}
          onClose={() => setDialog(null)}
          onSave={handleSave}
          onToast={onToast}
        />
      )}

      {pending && pendingRequest && (
        <ExtensionDialog
          key={`${pending.runId}:${pendingRequest.id}`}
          workspace={pending.workspace}
          request={pendingRequest}
          respond={(response) => onUiResponse(pending.runId, response)}
          onDone={() => {
            void onRefresh();
          }}
          onToast={onToast}
        />
      )}
    </div>
  );
}
