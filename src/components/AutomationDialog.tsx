import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Clock, X } from "lucide-react";
import { api, unwrap } from "../bridge";
import type { ApprovalMode, Automation, AutomationAction, AutomationDraft, Toast } from "../types";
import {
  AUTOMATION_TEMPLATES,
  COMMON_TIMEZONES,
  WEEKDAY_LABELS,
  emptyScheduleForm,
  formToSchedule,
  fromLocalInputValue,
  scheduleToForm,
  toLocalInputValue,
  type ScheduleFormState,
} from "../lib/automations";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";

interface WorkspaceOption {
  path: string;
  label: string;
}

interface AutomationDialogProps {
  mode: "create" | "edit";
  automation?: Automation;
  workspaces: WorkspaceOption[];
  defaultWorkspace: string;
  defaultModel: string | null;
  approvalMode: ApprovalMode;
  systemTz: string;
  onClose: () => void;
  onSave: (draft: AutomationDraft) => Promise<void>;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

const APPROVAL_LABELS: Record<ApprovalMode, string> = {
  yolo: t("允许完全访问"),
  write: t("默认权限"),
  "always-ask": t("写入与执行前询问"),
  "always-ask-cached": t("记住授权的确认"),
};

export function AutomationDialog({
  mode,
  automation,
  workspaces,
  defaultWorkspace,
  defaultModel,
  approvalMode,
  systemTz,
  onClose,
  onSave,
  onToast,
}: AutomationDialogProps) {
  const [name, setName] = useState(automation?.name ?? "");
  const [actionKind, setActionKind] = useState<"prompt" | "shell">(automation?.action.kind ?? "prompt");
  const [prompt, setPrompt] = useState(automation?.action.kind === "prompt" ? automation.action.prompt : "");
  const [command, setCommand] = useState(automation?.action.kind === "shell" ? automation.action.command : "");
  const [model, setModel] = useState(automation?.action.kind === "prompt" ? (automation.action.model ?? "") : "");
  const [sessionMode, setSessionMode] = useState<"new" | "reuse">(
    automation?.action.kind === "prompt" ? automation.action.sessionMode : "new",
  );
  const [workspace, setWorkspace] = useState(automation?.workspace ?? defaultWorkspace);
  const [form, setForm] = useState<ScheduleFormState>(() =>
    automation ? scheduleToForm(automation.schedule) : emptyScheduleForm(),
  );
  const [timezone, setTimezone] = useState(automation?.timezone ?? systemTz);
  const [missedGrace, setMissedGrace] = useState(String(automation?.missedGraceMinutes ?? 60));
  const [expiresAt, setExpiresAt] = useState(
    automation?.expiresAt && automation.expiresAt > Date.now() ? toLocalInputValue(automation.expiresAt) : "",
  );
  const [precheckCommand, setPrecheckCommand] = useState(automation?.precheck?.command ?? "");
  const [precheckTimeout, setPrecheckTimeout] = useState(String(automation?.precheck?.timeoutSeconds ?? 60));
  const [enabled, setEnabled] = useState(automation ? automation.status !== "paused" : true);
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(automation?.precheck || automation?.expiresAt || (automation && automation.missedGraceMinutes !== 60)),
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [models, setModels] = useState<Array<{ value: string; label: string }>>([]);
  const [modelsError, setModelsError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const data = await unwrap(
          api.runOmpModels({ mode: "list", kind: "all", workspace: workspace || undefined }),
        );
        if (cancelled) return;
        if (!data.ok) {
          setModelsError(data.message ?? t("模型列表加载失败，将仅使用默认模型"));
          return;
        }
        const rows = data.models
          .filter((item) => (item.kind ?? "chat") === "chat")
          .map((item) => {
            const value = item.selector ?? `${item.provider}/${item.id}`;
            return { value, label: item.name ? t("{name}（{value}）", { name: item.name, value: value }) : value };
          });
        const deduped = new Map<string, { value: string; label: string }>();
        for (const row of rows) if (!deduped.has(row.value)) deduped.set(row.value, row);
        setModels([...deduped.values()]);
        setModelsError("");
      } catch (err) {
        if (cancelled) return;
        setModelsError(err instanceof Error ? err.message : t("模型列表加载失败，将仅使用默认模型"));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspace]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving && !isImeComposing(event)) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const timezones = useMemo(() => {
    const set = new Set<string>([systemTz, timezone, ...COMMON_TIMEZONES]);
    return [...set].filter(Boolean);
  }, [systemTz, timezone]);

  const workspaceOptions = useMemo(() => {
    const list = [...workspaces];
    if (workspace && !list.some((item) => item.path === workspace)) {
      list.unshift({ path: workspace, label: t("{workspace}（不存在）", { workspace: workspace }) });
    }
    return list;
  }, [workspaces, workspace]);

  const applyTemplate = (index: number) => {
    const template = AUTOMATION_TEMPLATES[index];
    if (!template) return;
    setName(template.name);
    setActionKind("prompt");
    if (template.action.kind === "prompt") setPrompt(template.action.prompt);
    setForm(scheduleToForm(template.schedule));
    setTimezone(systemTz);
    setError("");
  };

  const save = async () => {
    if (saving) return;
    setError("");
    try {
      const trimmedName = name.trim();
      if (!trimmedName) throw new Error(t("请填写名称"));
      if (trimmedName.length > 100) throw new Error(t("名称不能超过 100 个字符"));
      if (!workspace) throw new Error(t("请选择工作区"));
      let action: AutomationAction;
      if (actionKind === "prompt") {
        const text = prompt.trim();
        if (!text) throw new Error(t("请填写提示词"));
        if (text.length > 20000) throw new Error(t("提示词不能超过 20000 个字符"));
        action = { kind: "prompt", prompt: text, sessionMode, ...(model ? { model } : {}) };
      } else {
        const text = command.trim();
        if (!text) throw new Error(t("请填写命令"));
        if (text.length > 2000) throw new Error(t("命令不能超过 2000 个字符"));
        action = { kind: "shell", command: text };
      }
      const schedule = formToSchedule(form);
      if (schedule.kind === "once") {
        const keepPast = automation?.schedule.kind === "once" && automation.schedule.at === schedule.at;
        if (schedule.at <= Date.now() && !keepPast) throw new Error(t("单次执行时间必须晚于当前时间"));
      }
      if (schedule.kind === "interval" && (schedule.everyMinutes < 5 || schedule.everyMinutes > 10080)) {
        throw new Error(t("间隔必须在 5 到 10080 分钟之间"));
      }
      const grace = Number(missedGrace);
      if (!Number.isInteger(grace) || grace < 0 || grace > 1440) {
        throw new Error(t("错过宽限必须在 0 到 1440 分钟之间"));
      }
      let expires: number | null = null;
      if (expiresAt.trim()) {
        expires = fromLocalInputValue(expiresAt);
        if (!Number.isFinite(expires) || expires <= Date.now()) throw new Error(t("有效期结束时间必须晚于当前时间"));
      }
      let precheck: { command: string; timeoutSeconds?: number } | null = null;
      if (precheckCommand.trim()) {
        const timeout = Number(precheckTimeout);
        if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600) {
          throw new Error(t("预检超时必须在 1 到 600 秒之间"));
        }
        precheck = { command: precheckCommand.trim(), timeoutSeconds: timeout };
      }
      const draft: AutomationDraft = {
        ...(automation ? { id: automation.id } : {}),
        name: trimmedName,
        action,
        workspace,
        schedule,
        timezone: schedule.kind === "cron" ? timezone || systemTz : systemTz,
        precheck,
        missedGraceMinutes: grace,
        expiresAt: expires,
        status: enabled ? "active" : "paused",
      };
      setSaving(true);
      await onSave(draft);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      onToast("error", message);
      setSaving(false);
    }
  };

  const updateForm = (patch: Partial<ScheduleFormState>) => setForm((prev) => ({ ...prev, ...patch }));

  const isCron = form.kind === "daily" || form.kind === "weekly" || form.kind === "custom";

  return (
    <div
      className="dialog-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <div className="dialog-card cap-dialog automation-dialog" role="dialog" aria-modal="true" aria-label={mode === "create" ? t("新建自动化") : t("编辑自动化")}>
        <div className="dialog-head">
          <div className="dialog-title">
            <Clock size={16} /> {mode === "create" ? t("新建自动化") : t("编辑自动化")}
          </div>
          <button type="button" className="cap-icon-btn" onClick={onClose} disabled={saving} title={t("关闭")}>
            <X size={16} />
          </button>
        </div>
        <div className="cap-dialog-body cap-form">
          {mode === "create" && (
            <div className="automation-templates">
              <div className="cap-form-hint">{t("从模板开始：")}</div>
              <div className="automation-template-list">
                {AUTOMATION_TEMPLATES.map((template, index) => (
                  <button
                    key={template.id}
                    type="button"
                    className="automation-template-btn"
                    title={template.description}
                    onClick={() => applyTemplate(index)}
                  >
                    {template.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="cap-field">
            <span>{t("名称")}</span>
            <input
              type="text"
              value={name}
              maxLength={100}
              placeholder={t("例如：每日项目简报")}
              onChange={(event) => setName(event.target.value)}
            />
          </label>

          <div className="cap-field">
            <span>{t("动作类型")}</span>
            <div className="cap-tabs automation-seg" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={actionKind === "prompt"}
                className={`cap-tab ${actionKind === "prompt" ? "is-active" : ""}`}
                onClick={() => setActionKind("prompt")}
              >
                {t("发起对话")}</button>
              <button
                type="button"
                role="tab"
                aria-selected={actionKind === "shell"}
                className={`cap-tab ${actionKind === "shell" ? "is-active" : ""}`}
                onClick={() => setActionKind("shell")}
              >
                {t("执行命令")}</button>
            </div>
          </div>

          <label className="cap-field">
            <span>{t("工作区")}</span>
            <select value={workspace} onChange={(event) => setWorkspace(event.target.value)}>
              {workspaceOptions.map((item) => (
                <option key={item.path} value={item.path}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          {actionKind === "prompt" ? (
            <>
              <label className="cap-field">
                <span>{t("提示词")}</span>
                <textarea
                  className="cap-textarea automation-prompt"
                  value={prompt}
                  maxLength={20000}
                  placeholder={t("描述任务目标、范围、输出格式与保存位置…")}
                  onChange={(event) => setPrompt(event.target.value)}
                />
                <span className="cap-form-hint">
                  {t("自动化运行时没有当前对话的上下文，请写清目标、范围、输出格式与保存位置；涉及文件修改/命令执行的请先小范围试跑。")}</span>
              </label>
              <div className="cap-field-row">
                <label className="cap-field">
                  <span>{t("模型")}</span>
                  <select value={model} onChange={(event) => setModel(event.target.value)}>
                    <option value="">
                      {t("跟随默认模型（")}{defaultModel ?? t("未配置")}{t("）")}</option>
                    {models.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                    {model && !models.some((item) => item.value === model) && (
                      <option value={model}>{model}</option>
                    )}
                  </select>
                  {modelsError && <span className="cap-form-hint">{modelsError}</span>}
                </label>
                <label className="cap-field">
                  <span>{t("会话模式")}</span>
                  <select value={sessionMode} onChange={(event) => setSessionMode(event.target.value as "new" | "reuse")}>
                    <option value="new">{t("每次新建会话")}</option>
                    <option value="reuse">{t("复用同一会话")}</option>
                  </select>
                  {sessionMode === "reuse" && (
                    <span className="cap-form-hint">{t("跨运行保留上下文，运行记录中可打开同一会话。")}</span>
                  )}
                </label>
              </div>
            </>
          ) : (
            <label className="cap-field">
              <span>{t("命令")}</span>
              <input
                type="text"
                value={command}
                maxLength={2000}
                placeholder={t("例如：npm run build")}
                onChange={(event) => setCommand(event.target.value)}
              />
              <span className="cap-form-hint">
                {t("将在工作区通过系统 shell 执行（不经模型），输出与退出码记录到运行记录；请确认命令安全。")}</span>
            </label>
          )}

          <div className="cap-field">
            <span>{t("调度")}</span>
            <div className="cap-tabs automation-seg" role="tablist">
              {(
                [
                  ["once", t("单次")],
                  ["interval", t("间隔")],
                  ["daily", t("每天")],
                  ["weekly", t("每周")],
                  ["custom", t("自定义")],
                ] as Array<[ScheduleFormState["kind"], string]>
              ).map(([kind, label]) => (
                <button
                  key={kind}
                  type="button"
                  role="tab"
                  aria-selected={form.kind === kind}
                  className={`cap-tab ${form.kind === kind ? "is-active" : ""}`}
                  onClick={() => updateForm({ kind })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {form.kind === "once" && (
            <label className="cap-field">
              <span>{t("执行时间（本地时间）")}</span>
              <input
                type="datetime-local"
                value={form.onceAt}
                onChange={(event) => updateForm({ onceAt: event.target.value })}
              />
            </label>
          )}
          {form.kind === "interval" && (
            <div className="cap-field-row">
              <label className="cap-field">
                <span>{t("间隔")}</span>
                <input
                  type="number"
                  min={1}
                  value={form.intervalValue}
                  onChange={(event) => updateForm({ intervalValue: event.target.value })}
                />
              </label>
              <label className="cap-field">
                <span>{t("单位")}</span>
                <select
                  value={form.intervalUnit}
                  onChange={(event) => updateForm({ intervalUnit: event.target.value as "minutes" | "hours" })}
                >
                  <option value="minutes">{t("分钟")}</option>
                  <option value="hours">{t("小时")}</option>
                </select>
              </label>
            </div>
          )}
          {form.kind === "daily" && (
            <label className="cap-field">
              <span>{t("每天时间")}</span>
              <input type="time" value={form.dailyTime} onChange={(event) => updateForm({ dailyTime: event.target.value })} />
            </label>
          )}
          {form.kind === "weekly" && (
            <div className="cap-field">
              <span>{t("星期（至少选择一天）")}</span>
              <div className="automation-weekdays">
                {[1, 2, 3, 4, 5, 6, 0].map((day) => {
                  const active = form.weeklyDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={active}
                      className={`automation-weekday ${active ? "is-active" : ""}`}
                      onClick={() =>
                        updateForm({
                          weeklyDays: active
                            ? form.weeklyDays.filter((item) => item !== day)
                            : [...form.weeklyDays, day],
                        })
                      }
                    >
                      {WEEKDAY_LABELS[day]}
                    </button>
                  );
                })}
              </div>
              <input type="time" value={form.weeklyTime} onChange={(event) => updateForm({ weeklyTime: event.target.value })} />
            </div>
          )}
          {form.kind === "custom" && (
            <label className="cap-field">
              <span>{t("cron 表达式（分 时 日 月 周）")}</span>
              <input
                type="text"
                className="automation-mono"
                value={form.cron}
                maxLength={200}
                placeholder={t("例如：0 9 * * 1-5")}
                onChange={(event) => updateForm({ cron: event.target.value })}
              />
              <span className="cap-form-hint">{t("标准 5 字段 cron；保存时由主进程校验表达式是否合法与可触发。")}</span>
            </label>
          )}
          {isCron && (
            <label className="cap-field">
              <span>{t("时区")}</span>
              <select value={timezone} onChange={(event) => setTimezone(event.target.value)}>
                {timezones.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz === systemTz ? t("{tz}（系统）", { tz: tz }) : tz}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="cap-field">
            <button
              type="button"
              className="automation-advanced-toggle"
              onClick={() => setShowAdvanced((value) => !value)}
            >
              {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              {t("高级选项（有效期 / 预检 / 错过宽限）")}{(precheckCommand.trim() || expiresAt.trim() || missedGrace !== "60") && (
                <span className="cap-badge">{t("已设置")}</span>
              )}
            </button>
          </div>
          {showAdvanced && (
            <>
              <div className="cap-field-row">
                <label className="cap-field">
                  <span>{t("错过宽限（分钟，0..1440）")}</span>
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    value={missedGrace}
                    onChange={(event) => setMissedGrace(event.target.value)}
                  />
                </label>
                <label className="cap-field">
                  <span>{t("有效期至（可选）")}</span>
                  <input
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(event) => setExpiresAt(event.target.value)}
                  />
                </label>
              </div>
              <span className="cap-form-hint">
                {t("应用未运行时错过的计划：在宽限内启动会补跑一次，超过则记为已跳过；宽限为 0 表示不补跑。有效期过后自动完成。")}</span>
              <div className="cap-field-row">
                <label className="cap-field">
                  <span>{t("预检命令（可选，仅定时运行前执行）")}</span>
                  <input
                    type="text"
                    className="automation-mono"
                    value={precheckCommand}
                    maxLength={1000}
                    placeholder={t("例如：git diff --quiet")}
                    onChange={(event) => setPrecheckCommand(event.target.value)}
                  />
                </label>
                <label className="cap-field automation-precheck-timeout">
                  <span>{t("超时（秒）")}</span>
                  <input
                    type="number"
                    min={1}
                    max={600}
                    value={precheckTimeout}
                    onChange={(event) => setPrecheckTimeout(event.target.value)}
                  />
                </label>
              </div>
              <span className="cap-form-hint">{t("预检退出码为 0 才继续执行；否则跳过本次运行并记录预检结果。立即运行会跳过预检。")}</span>
            </>
          )}

          {actionKind === "prompt" && approvalMode !== "yolo" && (
            <div className="cap-banner cap-banner-warn automation-dialog-note">
              {t("当前审批模式为「")}{APPROVAL_LABELS[approvalMode]}{t("」：运行到需要确认的工具时会暂停并等待你在自动化页确认。 无人值守任务建议先在 设置 → 工具与权限 中切换为「允许完全访问」，或首次先「立即运行」试跑。")}</div>
          )}

          <div className="automation-dialog-enabled">
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={t("保存后启用")}
              className={`nt-switch ${enabled ? "is-on" : ""}`}
              onClick={() => setEnabled((value) => !value)}
            >
              <span className="nt-switch-knob" />
            </button>
            <span>{t("保存后启用")}</span>
          </div>

          {error && (
            <div className="cap-banner cap-banner-error automation-dialog-error" role="alert">
              {error}
            </div>
          )}
        </div>
        <div className="dialog-actions">
          <button type="button" className="ghost-btn" onClick={onClose} disabled={saving}>
            {t("取消")}</button>
          <button type="button" className="primary-btn" onClick={() => void save()} disabled={saving}>
            {saving ? t("保存中…") : t("保存")}
          </button>
        </div>
      </div>
    </div>
  );
}
