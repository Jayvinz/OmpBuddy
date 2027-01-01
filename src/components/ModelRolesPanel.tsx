import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronUp, Plus, RefreshCw, Trash2 } from "lucide-react";
import type { KernelModel, KernelState, OmpSettingChange, OmpSettingEntry, OmpSettingsSnapshot, RoleMatrixData } from "../types";
import {
  CHAT_ROLE_IDS,
  KIND_ROLE_IDS,
  PREWALK_AUTO_MODES,
  PREWALK_DEFAULTS,
  ROLE_DEFS,
  ROLE_DEF_BY_ID,
  addFallbackItem,
  advisorStatusMeta,
  advisorSummary,
  applyFallbackChain,
  applyRoleDraft,
  isKnownRole,
  mergeRoleModels,
  modelsForRole,
  moveFallbackItem,
  parseFallbackChains,
  parseRoleSelector,
  sameFallbackChains,
  sameRoleRecord,
  type RoleDef,
} from "../lib/modelRoles";
import { t } from "../lib/i18n";

interface ModelRolesPanelProps {
  workspace: string;
  snapshot: OmpSettingsSnapshot | null;
  loading: boolean;
  error: string;
  changes: Record<string, OmpSettingChange>;
  onDraftChange: (key: string, change: OmpSettingChange | null) => void;
  defaultModel: string;
  onDefaultModelChange: (selector: string) => void;
  kernelState: KernelState | null;
  loadRoleData: (workspace: string) => Promise<RoleMatrixData>;
  catalogModels: KernelModel[];
  catalogLoading: boolean;
  catalogError: string;
  onRefreshCatalog: () => void;
  disabledProviders?: string[];
  env?: Record<string, string>;
  systemEnvVars?: string[];
  enabledModels?: string[];
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === "string" && entry.trim()) out[key] = entry.trim();
  }
  return out;
}

function optionLabel(model: KernelModel, reason?: string): string {
  const selector = `${model.provider}/${model.id}`;
  const base = model.name && model.name !== model.id ? `${selector} · ${model.name}` : selector;
  return reason ? `${base}（${reason}）` : base;
}

interface PrewalkStringSetting {
  value: string;
  global: string;
  set: (next: string) => void;
}

function optionGroup(role: string): string {
  if (role === "tiny" || role === "memory") return "tiny";
  if (role === "image" || role === "speech" || role === "dictation" || role === "judge" || role === "web") return role;
  return "chat";
}

export function ModelRolesPanel({
  workspace,
  snapshot,
  loading,
  error,
  changes,
  onDraftChange,
  defaultModel,
  onDefaultModelChange,
  kernelState,
  loadRoleData,
  catalogModels,
  catalogLoading,
  catalogError,
  onRefreshCatalog,
  disabledProviders = [],
  env = {},
  systemEnvVars = [],
  enabledModels = [],
}: ModelRolesPanelProps) {
  const [roleQuery, setRoleQuery] = useState("");
  const [kernelData, setKernelData] = useState<RoleMatrixData>({ models: [], assignments: {}, source: "none" });
  const [kernelLoading, setKernelLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const [rawEdits, setRawEdits] = useState<Record<string, boolean>>({});
  const [expandedFallbacks, setExpandedFallbacks] = useState<Record<string, boolean>>({});
  const [fallbackSelection, setFallbackSelection] = useState<Record<string, string>>({});

  const modelRolesEntry = snapshot?.entries.find((entry) => entry.id === "modelRoles");
  const fallbackEntry = snapshot?.entries.find((entry) => entry.id === "retry.fallbackChains");
  const globalFallbacks = useMemo(() => parseFallbackChains(fallbackEntry?.globalValue), [fallbackEntry]);
  const effectiveFallbacks = useMemo(() => parseFallbackChains(fallbackEntry?.value), [fallbackEntry]);
  const pendingFallbackChange = changes["retry.fallbackChains"];
  const pendingFallbacks = useMemo(() => parseFallbackChains(pendingFallbackChange?.value), [pendingFallbackChange]);
  const draftFallbacks = pendingFallbackChange ? pendingFallbacks : globalFallbacks;
  const fallbackProjectOverride = !!fallbackEntry && !sameFallbackChains(globalFallbacks, effectiveFallbacks);
  const globalRoles = useMemo(() => stringRecord(modelRolesEntry?.globalValue), [modelRolesEntry]);
  const effectiveRoles = useMemo(() => stringRecord(modelRolesEntry?.value), [modelRolesEntry]);
  const advisorEntry = snapshot?.entries.find((entry) => entry.id === "advisor.enabled");
  const storageEntry = snapshot?.entries.find((entry) => entry.id === "modelRoleStorage");

  const pendingRolesChange = changes.modelRoles;
  const pendingRoles = useMemo(() => stringRecord(pendingRolesChange?.value), [pendingRolesChange]);
  // A pending modelRoles change is already the full next record, including removed keys.
  const draftRoles = useMemo(() => (pendingRolesChange ? pendingRoles : globalRoles), [pendingRolesChange, pendingRoles, globalRoles]);

  const projectOverrides = useMemo(() => {
    const ids = new Set([...Object.keys(effectiveRoles), ...Object.keys(globalRoles)]);
    return [...ids].filter((id) => effectiveRoles[id] !== globalRoles[id]);
  }, [effectiveRoles, globalRoles]);

  useEffect(() => {
    let canceled = false;
    setKernelLoading(true);
    loadRoleData(workspace)
      .then((next) => {
        if (!canceled) setKernelData(next);
      })
      .catch(() => {
        if (!canceled) setKernelData({ models: [], assignments: {}, source: "none" });
      })
      .finally(() => {
        if (!canceled) setKernelLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [
    workspace,
    loadRoleData,
    snapshot,
    kernelState?.sessionId,
    kernelState?.model?.provider,
    kernelState?.model?.id,
    kernelState?.advisorEnabled,
    reloadTick,
  ]);

  const catalogOptions = useMemo(
    () => catalogModels.filter((model) => typeof model.provider === "string" && typeof model.id === "string" && model.provider && model.id),
    [catalogModels],
  );

  const data = useMemo<RoleMatrixData>(() => {
    if (kernelData.source === "kernel") {
      return {
        models: mergeRoleModels(kernelData.models, catalogOptions),
        assignments: kernelData.assignments,
        source: "kernel",
      };
    }
    if (catalogOptions.length > 0) return { models: catalogOptions, assignments: {}, source: "catalog" };
    return { models: [], assignments: {}, source: "none" };
  }, [kernelData, catalogOptions]);

  const dataLoading = kernelLoading || catalogLoading;

  const unavailableReason = (model: KernelModel): string | undefined => {
    if (disabledProviders.includes(model.provider)) return t("已停用");
    if (enabledModels.length > 0 && !enabledModels.includes(`${model.provider}/${model.id}`) && !enabledModels.includes(model.provider)) {
      return t("被 enabledModels 排除");
    }
    return undefined;
  };

  const visibleModels = useMemo(() => {
    const q = roleQuery.trim().toLowerCase();
    if (!q) return data.models;
    return data.models.filter((model) => `${model.provider}/${model.id} ${model.name ?? ""}`.toLowerCase().includes(q));
  }, [data.models, roleQuery]);

  const roleOptions = useMemo(() => {
    const groups: Record<string, { values: string[]; nodes: ReactNode[] }> = {};
    const byRole: Record<string, { values: string[]; nodes: ReactNode[] }> = {};
    for (const def of ROLE_DEFS) {
      const group = optionGroup(def.id);
      if (!groups[group]) {
        const models = modelsForRole(def.id, visibleModels, { webSearchUnknown: data.source === "catalog" });
        const byProvider = new Map<string, KernelModel[]>();
        for (const model of models) {
          const list = byProvider.get(model.provider) ?? [];
          list.push(model);
          byProvider.set(model.provider, list);
        }
        groups[group] = {
          values: models.map((model) => `${model.provider}/${model.id}`),
          nodes: [...byProvider.entries()].map(([provider, list]) => (
            <optgroup label={provider} key={provider}>
              {list.map((model) => {
                const selector = `${model.provider}/${model.id}`;
                const reason = unavailableReason(model);
                return (
                  <option key={selector} value={selector} disabled={!!reason}>
                    {optionLabel(model, reason)}
                  </option>
                );
              })}
            </optgroup>
          )),
        };
      }
      byRole[def.id] = groups[group];
    }
    return byRole;
  }, [visibleModels, data.source, disabledProviders, enabledModels]);

  const setRoleValue = (role: string, next: string | null) => {
    if (role === "default") {
      onDefaultModelChange(next ?? "");
      return;
    }
    const record = applyRoleDraft(draftRoles, { [role]: next });
    if (sameRoleRecord(record, globalRoles)) onDraftChange("modelRoles", null);
    else onDraftChange("modelRoles", { key: "modelRoles", value: record });
  };

  const setFallbackChain = (role: string, chain: readonly string[]) => {
    const record = applyFallbackChain(draftFallbacks, role, chain);
    if (sameFallbackChains(record, globalFallbacks)) onDraftChange("retry.fallbackChains", null);
    else onDraftChange("retry.fallbackChains", { key: "retry.fallbackChains", value: record });
  };

  const prewalkOptionNodes = useMemo(() => {
    const roleNodes = CHAT_ROLE_IDS.map((id) => (
      <option key={`@${id}`} value={`@${id}`}>
        @{id} · {ROLE_DEF_BY_ID[id].label}
      </option>
    ));
    const modelNodes = modelsForRole("default", visibleModels).map((model) => (
      <option key={`${model.provider}/${model.id}`} value={`${model.provider}/${model.id}`} disabled={!!unavailableReason(model)}>
        {optionLabel(model, unavailableReason(model))}
      </option>
    ));
    return [...roleNodes, ...modelNodes];
  }, [visibleModels, disabledProviders, enabledModels]);
  const prewalkOptionValues = useMemo(
    () => [
      ...CHAT_ROLE_IDS.map((id) => `@${id}`),
      ...modelsForRole("default", data.models).map((model) => `${model.provider}/${model.id}`),
    ],
    [data.models],
  );

  const effectiveText = (role: string): { text: string; auto: boolean; missing: boolean } => {
    const assignment = data.assignments[role];
    if (assignment) {
      return { text: `${assignment.provider}/${assignment.id}`, auto: assignment.auto, missing: false };
    }
    const configured = role === "default" ? defaultModel : (draftRoles[role] ?? "");
    if (configured && data.source === "kernel" && !dataLoading) {
      return { text: t("未解析到可用模型"), auto: false, missing: true };
    }
    if (dataLoading) return { text: t("读取中…"), auto: false, missing: false };
    if (configured) return { text: t("启动会话后解析"), auto: false, missing: false };
    return { text: data.source === "none" ? t("启动会话后解析") : "—", auto: false, missing: false };
  };

  const renderRoleControl = (def: RoleDef) => {
    const role = def.id;
    const controlLabel = t("{role} · {label} 模型", { role: role, label: def.label });
    if (role === "default") {
      const options = roleOptions[role] ?? { values: [], nodes: [] };
      const current = defaultModel;
      const hasCurrent = current !== "" && !options.values.includes(current);
      return (
        <select
          className="mdl-select mr-select"
          aria-label={controlLabel}
          value={current}
          onChange={(event) => setRoleValue(role, event.target.value || null)}
        >
          <option value="">{t("（未设置，由 omp 自动选择）")}</option>
          {hasCurrent && <option value={current}>{current}{t("（当前值）")}</option>}
          {options.nodes}
        </select>
      );
    }

    const current = draftRoles[role] ?? "";
    const parsed = parseRoleSelector(current);
    const rawFlag = rawEdits[role];
    const raw = rawFlag === true || (rawFlag !== false && parsed.complex);

    if (raw) {
      return (
        <div className="mr-control-row">
          <input
            className="mdl-input mono mr-select"
            aria-label={t("{role} · {label} 原始 selector", { role: role, label: def.label })}
            value={current}
            placeholder={t("provider/model 或原始 selector（@role、逗号列表…）")}
            spellCheck={false}
            onChange={(event) => {
              setRawEdits((prev) => ({ ...prev, [role]: true }));
              setRoleValue(role, event.target.value || null);
            }}
          />
          <button
            type="button"
            className="mr-link"
            onClick={() => setRawEdits((prev) => ({ ...prev, [role]: false }))}
          >
            {t("选择模型")}</button>
          <button
            type="button"
            className="mr-link"
            onClick={() => {
              setRoleValue(role, null);
              setRawEdits((prev) => ({ ...prev, [role]: false }));
            }}
          >
            {t("清空")}</button>
        </div>
      );
    }

    const options = roleOptions[role] ?? { values: [], nodes: [] };
    const hasCurrent = current !== "" && !options.values.includes(current);
    const autoOptionSuffix = data.assignments[role] ? t("，自动解析：{provider}/{id}", { provider: data.assignments[role].provider, id: data.assignments[role].id }) : "";
    return (
      <div className="mr-control-row">
        <select
          className="mdl-select mr-select"
          aria-label={controlLabel}
          value={current}
          onChange={(event) => setRoleValue(role, event.target.value || null)}
        >
          <option value="">{t("（未设置")}{autoOptionSuffix}{t("）")}</option>
          {hasCurrent && (
            <option value={current}>
              {current}
              {parsed.thinking ? t("（当前值 · thinking {thinking}）", { thinking: parsed.thinking }) : t("（当前值）")}
            </option>
          )}
          {options.nodes}
        </select>
        <button type="button" className="mr-link" onClick={() => setRawEdits((prev) => ({ ...prev, [role]: true }))}>
          {t("手动输入")}</button>
        {current !== "" && (
          <button
            type="button"
            className="mr-link"
            title={t("删除该角色配置，恢复 omp 自动解析")}
            onClick={() => setRoleValue(role, null)}
          >
            {t("清空")}</button>
        )}
      </div>
    );
  };

  const nonRoleChainKeys = Object.keys(draftFallbacks).filter((id) => !isKnownRole(id));

  const renderRoleRow = (def: RoleDef) => {
    const role = def.id;
    const current = role === "default" ? defaultModel : (draftRoles[role] ?? "");
    const parsed = parseRoleSelector(current);
    const effective = effectiveText(role);
    const pending =
      role === "default"
        ? defaultModel.trim() !== (globalRoles.default ?? "")
        : pendingRolesChange !== undefined && draftRoles[role] !== globalRoles[role];
    const project = projectOverrides.includes(role);
    const fallbackExpanded = expandedFallbacks[role] === true;
    const fallbackChain = draftFallbacks[role] ?? [];
    const globalChain = globalFallbacks[role] ?? [];
    const fallbackPending =
      pendingFallbackChange !== undefined &&
      (fallbackChain.length !== globalChain.length || fallbackChain.some((value, index) => value !== globalChain[index]));
    const fallbackOptions = roleOptions[role] ?? roleOptions.default ?? { values: [], nodes: [] };
    const fallbackSelected = fallbackSelection[role] ?? "";
    return (
      <div className="mr-row" key={role}>
        <div className="mr-role">
          <div className="mr-role-head">
            <span className="mr-role-id" title={`@${def.tag.toLowerCase()}`}>
              {role}
            </span>
            <span className="mr-role-label">{def.label}</span>
          </div>
          <div className="mr-role-desc">{def.description}</div>
        </div>
        <div className="mr-control">
          {renderRoleControl(def)}
          <div className="mr-badges">
            {pending && <span className="mr-badge is-warn">{t("待保存")}</span>}
            {project && <span className="mr-badge is-warn">{t("项目覆盖")}</span>}
            {current && parsed.thinking && !parsed.complex && (
              <span className="mr-badge">thinking {parsed.thinking}</span>
            )}
            {current && parsed.complex && role !== "default" && <span className="mr-badge">{t("原始 selector")}</span>}
            {current ? (
              effective.missing ? (
                <span className="mr-badge is-err">{t("不可用")}</span>
              ) : (
                <span className="mr-badge is-ok">{t("已配置")}</span>
              )
            ) : (
              <span className="mr-badge">{t("未设置")}</span>
            )}
            <button
              type="button"
              className="mr-link mr-fallback-toggle"
              aria-expanded={fallbackExpanded}
              onClick={() => setExpandedFallbacks((prev) => ({ ...prev, [role]: !fallbackExpanded }))}
            >
              {fallbackExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              <span>
                {t("备用链")}{fallbackChain.length > 0 ? ` · ${fallbackChain.length}` : ""}
              </span>
            </button>
          </div>
        </div>
        <div className="mr-effective">
          <span>{effective.auto ? t("自动解析") : effective.missing ? t("解析结果") : t("生效模型")}</span>
          <code>{effective.text}</code>
        </div>
        {fallbackExpanded && (
          <div className="mr-fallback-panel">
            <div className="mr-fallback-head">
              <span>{t("备用模型链（失败时按顺序切换）")}</span>
              {fallbackPending && <span className="mr-badge is-warn">{t("待保存")}</span>}
              {fallbackChain.length > 0 && (
                <button type="button" className="mr-link" onClick={() => setFallbackChain(role, [])}>
                  {t("清空（恢复默认）")}</button>
              )}
            </div>
            {fallbackChain.length === 0 ? (
              <div className="mdl-hint">
                {t("未配置：使用 omp 内置链")}{role === "default" ? t("（default 链同时作为聊天回退）") : ""}{t("。")}</div>
            ) : (
              <ol className="mr-fallback-list">
                {fallbackChain.map((selector, index) => (
                  <li key={`${selector}-${index}`} className="mr-fallback-item">
                    <code>{selector}</code>
                    <div className="mr-fallback-actions">
                      <button
                        type="button"
                        className="mr-icon-btn"
                        title={t("上移")}
                        disabled={index === 0}
                        onClick={() => setFallbackChain(role, moveFallbackItem(fallbackChain, index, -1))}
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="mr-icon-btn"
                        title={t("下移")}
                        disabled={index === fallbackChain.length - 1}
                        onClick={() => setFallbackChain(role, moveFallbackItem(fallbackChain, index, 1))}
                      >
                        <ArrowDown size={12} />
                      </button>
                      <button
                        type="button"
                        className="mr-icon-btn"
                        title={t("删除")}
                        onClick={() => setFallbackChain(role, fallbackChain.filter((_, itemIndex) => itemIndex !== index))}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <div className="mr-fallback-add">
              <select
                className="mdl-select mr-select"
                aria-label={t("{role} 添加备用模型", { role: role })}
                value={fallbackSelected}
                onChange={(event) =>
                  setFallbackSelection((prev) => ({ ...prev, [role]: event.target.value }))
                }
              >
                <option value="">{t("选择备用模型…")}</option>
                {fallbackOptions.nodes}
              </select>
              <button
                type="button"
                className="mr-link"
                disabled={!fallbackSelected}
                onClick={() => {
                  setFallbackChain(role, addFallbackItem(fallbackChain, fallbackSelected));
                  setFallbackSelection((prev) => ({ ...prev, [role]: "" }));
                }}
              >
                <Plus size={12} /> {t("添加")}</button>
            </div>
            <div className="mdl-hint">
              {t("清空会删除")}<code>retry.fallbackChains.{role}</code> {t("并恢复 omp 默认链；其它键保持不变。")}</div>
            {nonRoleChainKeys.length > 0 && (
              <div className="mdl-hint">
                {t("保留其它键：")}<code>{nonRoleChainKeys.join(", ")}</code>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const customRoleIds = Object.keys(draftRoles).filter((id) => !isKnownRole(id));
  const chatRoles = CHAT_ROLE_IDS.filter((id) => id !== "advisor").map((id) => ROLE_DEF_BY_ID[id]);
  const kindRoles = KIND_ROLE_IDS.map((id) => ROLE_DEF_BY_ID[id]);

  const advisorHasGlobal = advisorEntry?.hasGlobal === true;
  const advisorGlobal = advisorEntry?.globalValue === true;
  const advisorEffective = advisorEntry?.value === true;
  const advisorProjectOverride = !!advisorEntry && (advisorEntry.provenance === "project" || advisorEffective !== advisorGlobal);
  const advisorPending = changes["advisor.enabled"];
  const advisorReset = advisorPending?.reset === true;
  const advisorValue = advisorReset ? false : advisorPending?.value !== undefined ? Boolean(advisorPending.value) : advisorGlobal;
  const setAdvisorValue = (next: boolean) => {
    if (advisorHasGlobal && next === advisorGlobal) {
      onDraftChange("advisor.enabled", null);
      return;
    }
    if (!advisorHasGlobal && next === false) {
      onDraftChange("advisor.enabled", null);
      return;
    }
    onDraftChange("advisor.enabled", { key: "advisor.enabled", value: next });
  };
  const summary = advisorSummary(kernelState);
  const storageValue = typeof storageEntry?.value === "string" ? storageEntry.value : "";
  const advisorModelDef = ROLE_DEF_BY_ID.advisor;

  const prewalkEntries = {
    enabled: snapshot?.entries.find((entry) => entry.id === "prewalk.enabled"),
    from: snapshot?.entries.find((entry) => entry.id === "prewalk.from"),
    into: snapshot?.entries.find((entry) => entry.id === "prewalk.into"),
    auto: snapshot?.entries.find((entry) => entry.id === "prewalk.auto"),
  };
  const prewalkEnabledHasGlobal = prewalkEntries.enabled?.hasGlobal === true;
  const prewalkEnabledGlobal = prewalkEntries.enabled?.globalValue === true;
  const prewalkEnabledPending = changes["prewalk.enabled"];
  const prewalkEnabledValue = prewalkEnabledPending?.reset
    ? false
    : prewalkEnabledPending?.value !== undefined
      ? Boolean(prewalkEnabledPending.value)
      : prewalkEnabledGlobal;
  const setPrewalkEnabled = (next: boolean) => {
    if (!next) {
      if (prewalkEnabledHasGlobal) onDraftChange("prewalk.enabled", { key: "prewalk.enabled", reset: true });
      else onDraftChange("prewalk.enabled", null);
      return;
    }
    if (prewalkEnabledHasGlobal && prewalkEnabledGlobal) onDraftChange("prewalk.enabled", null);
    else onDraftChange("prewalk.enabled", { key: "prewalk.enabled", value: true });
  };
  const prewalkStringSetting = (
    key: string,
    entry: OmpSettingEntry | undefined,
    defaultValue: string,
  ): PrewalkStringSetting => {
    const hasGlobal = entry?.hasGlobal === true;
    const global =
      typeof entry?.globalValue === "string" && entry.globalValue.trim() ? entry.globalValue.trim() : defaultValue;
    const pending = changes[key];
    const value =
      pending?.reset ? defaultValue : typeof pending?.value === "string" ? pending.value : global;
    const set = (next: string) => {
      if (next === defaultValue) {
        if (hasGlobal) onDraftChange(key, { key, reset: true });
        else onDraftChange(key, null);
        return;
      }
      if (hasGlobal && next === global) onDraftChange(key, null);
      else onDraftChange(key, { key, value: next });
    };
    return { value, set, global };
  };
  const prewalkFrom = prewalkStringSetting("prewalk.from", prewalkEntries.from, PREWALK_DEFAULTS.from);
  const prewalkInto = prewalkStringSetting("prewalk.into", prewalkEntries.into, PREWALK_DEFAULTS.into);
  const prewalkAuto = prewalkStringSetting("prewalk.auto", prewalkEntries.auto, PREWALK_DEFAULTS.auto);
  const prewalkPending = ["prewalk.enabled", "prewalk.from", "prewalk.into", "prewalk.auto"].some(
    (key) => changes[key] !== undefined,
  );
  const prewalkOverrides = (["enabled", "from", "into", "auto"] as const).filter((key) => {
    const entry = prewalkEntries[key];
    return !!entry && (entry.provenance === "project" || (entry.hasGlobal && entry.value !== entry.globalValue));
  });

  const sourceLabel =
    data.source === "kernel"
      ? t("内核 RPC（可用 chat 模型与角色解析）+ omp models --kind all（模型种类）")
      : data.source === "catalog"
        ? t("omp models --json --kind all（启动会话后显示自动解析）")
        : t("不可用");

  const prewalkResolvedText = (value: string): string => {
    if (!value.startsWith("@")) return "";
    const role = value.slice(1);
    const assignment = data.assignments[role];
    return assignment ? `${assignment.provider}/${assignment.id}${assignment.auto ? t("（自动）") : ""}` : "";
  };
  const renderPrewalkSelect = (key: string, label: string, setting: PrewalkStringSetting) => {
    const hasCurrent = setting.value !== "" && !prewalkOptionValues.includes(setting.value);
    const resolved = prewalkResolvedText(setting.value);
    return (
      <label className="prewalk-field" key={key}>
        <span>{label}</span>
        <select
          className="mdl-select mr-select"
          aria-label={label}
          value={setting.value}
          onChange={(event) => setting.set(event.target.value)}
        >
          {hasCurrent && <option value={setting.value}>{setting.value}{t("（当前值）")}</option>}
          {prewalkOptionNodes}
        </select>
        {resolved && <small className="prewalk-resolved">{t("当前解析：")}{resolved}</small>}
      </label>
    );
  };
  const prewalkAutoHasCurrent = !PREWALK_AUTO_MODES.some((mode) => mode === prewalkAuto.value);
  const prewalkAutoLabels: Record<string, string> = {
    off: t("off · 关闭"),
    suggest: t("suggest · 仅建议"),
    on: t("on · 自动启用"),
    escalate: t("escalate · 升级规划"),
  };

  return (
    <>
      <section className="mdl-card">
        <div className="mdl-card-head">
          <div>
            <div className="mdl-card-title">{t("模型角色")}</div>
            <p className="mdl-hint">
              {t("每个功能位单独配模型，写入")}<code>config.yml</code> {" "}{t("的")}{" "}<code>modelRoles</code>{t("；保存后后续子代理与回退立即生效， 不切换当前会话正在使用的模型。未设置的角色由 omp 按内置优先级自动解析；Advisor 的审稿模型在下方卡片配置。")}</p>
          </div>
          <div className="mr-head-actions">
            {pendingRolesChange && <span className="mr-badge is-warn">{t("待保存")}</span>}
            <button
              type="button"
              className="mdl-btn mdl-btn-outline"
              disabled={dataLoading}
              onClick={() => {
                onRefreshCatalog();
                setReloadTick((tick) => tick + 1);
              }}
            >
              <RefreshCw size={13} className={dataLoading ? "mdl-spin" : ""} /> {t("刷新模型列表")}</button>
          </div>
        </div>
        <div className="mdl-search" style={{ margin: "0 16px 8px" }}>
          <input className="mdl-input" value={roleQuery} placeholder={t("搜索角色候选模型（provider/id 或名称）")}
            onChange={(e) => setRoleQuery(e.target.value)} />
        </div>
        {error && <div className="mdl-alert is-error">{error}</div>}
        {loading && !snapshot && <div className="mdl-hint">{t("正在读取 omp 设置…")}</div>}
        {catalogError && <div className="mdl-alert is-warn">{t("模型目录读取失败：")}{catalogError}</div>}
        {projectOverrides.length > 0 && (
          <div className="mdl-alert is-warn">
            {t("项目")}<code>.omp/config.yml</code> {" "}{t("覆盖了以下角色：")}<code>{projectOverrides.join(", ")}</code>
            {t("；此处保存写入全局 config.yml，被项目层覆盖的角色不会改变生效值。")}</div>
        )}
        {fallbackProjectOverride && (
          <div className="mdl-alert is-warn">
            {t("项目")}<code>.omp/config.yml</code> {" "}{t("覆盖了")}{" "}<code>retry.fallbackChains</code>{t("；此处保存写入全局 config.yml，生效值以项目层为准。")}</div>
        )}
        {(storageValue === "project" || storageValue === "session") && (
          <div className="mdl-alert is-warn">
            {t("omp 角色存储策略为")}<code>{storageValue}</code>{t("：OmpBuddy 固定写全局 config.yml，项目/会话层覆盖以上方提示为准。")}</div>
        )}
        {snapshot ? (
          <>
            <div className="mr-list">{chatRoles.map(renderRoleRow)}</div>
            {kindRoles.length > 0 && (
              <details className="mr-kind-group">
                <summary>{t("模型种类角色（生图 / 搜索 / 语音 / 转写 / 判定）·")}{" "}{kindRoles.length}</summary>
                <div className="mr-list">{kindRoles.map(renderRoleRow)}</div>
              </details>
            )}
            {customRoleIds.length > 0 && (
              <details className="mr-kind-group">
                <summary>{t("未识别角色（保留原值不修改）·")}{" "}{customRoleIds.length}</summary>
                <div className="mr-list">
                  {customRoleIds.map((id) => (
                    <div className="mr-row" key={id}>
                      <div className="mr-role">
                        <div className="mr-role-head">
                          <span className="mr-role-id">{id}</span>
                        </div>
                      </div>
                      <div className="mr-control">
                        <code>{draftRoles[id]}</code>
                      </div>
                      <div className="mr-effective" />
                    </div>
                  ))}
                </div>
              </details>
            )}
          </>
        ) : (
          !loading && <div className="mdl-hint">{t("omp 设置暂不可用，无法编辑模型角色。")}</div>
        )}
        <p className="mdl-hint mdl-hint-foot">
          {t("数据源：")}{sourceLabel}
          {data.source === "catalog" && t("；未启动会话时无法识别联网搜索能力，web 角色列出全部 chat/search 模型")}
          {t("· 思考后缀（如")}<code>:high</code>{t("）保留展示；改选模型时清空后缀。")}</p>
      </section>

      <section className="mdl-card">
        <div className="mdl-card-head">
          <div>
            <div className="mdl-card-title">{t("Advisor 审稿")}</div>
            <p className="mdl-hint">
              {t("第二模型每轮审阅主对话并注入建议。开关写入")}<code>advisor.enabled</code>{t("；RPC 会话默认关闭，这里显式开启。")}</p>
          </div>
          <div className="mr-head-actions">
            {changes["advisor.enabled"] && <span className="mr-badge is-warn">{t("待保存")}</span>}
            <button
              type="button"
              role="switch"
              aria-checked={advisorValue}
              aria-label={t("启用 Advisor")}
              className={`omp-switch ${advisorValue ? "is-on" : ""}`}
              onClick={() => setAdvisorValue(!advisorValue)}
            >
              <span className="omp-switch-knob" />
            </button>
          </div>
        </div>
        {advisorEntry ? (
          <>
            {advisorProjectOverride && (
              <div className="mdl-alert is-warn">
                {t("项目/覆盖层设置了")}<code>advisor.enabled = {String(advisorEffective)}</code>{t("；此处保存写入全局 config.yml，生效值以覆盖层为准。")}</div>
            )}
            <div className="advisor-status">
              <div className="advisor-status-row">
                <span className={`advisor-dot is-${summary.tone}`} />
                <strong>{t("Advisor：")}{summary.label}</strong>
                {advisorValue !== advisorGlobal && <span className="mr-badge is-warn">{t("保存后生效")}</span>}
              </div>
              {summary.entries.map((entry) => {
                const meta = advisorStatusMeta(entry.status);
                return (
                  <div className="advisor-status-row" key={entry.name}>
                    <span className={`advisor-dot is-${meta.tone}`} />
                    <span>{entry.name}</span>
                    <span className="mr-badge">{meta.label}</span>
                    {entry.model && (
                      <code>
                        {entry.model.provider}/{entry.model.id}
                      </code>
                    )}
                  </div>
                );
              })}
              {summary.kind === "pending" && (
                <div className="mdl-hint">{t("已开启但未解析到可用 advisor 模型：请选择审稿模型或检查凭据 / slow 角色。")}</div>
              )}
              {summary.kind === "no_model" && (
                <div className="mdl-hint">{t("显式配置的 advisor 角色不可用时不会静默回退，请检查模型可用性。")}</div>
              )}
              {kernelState && (
                <div className="mdl-hint">{t("运行中修改由 omp 配置热重载生效，无需重启内核。")}</div>
              )}
            </div>
            <div className="mdl-hint mr-advisor-model-title">{t("审稿模型（advisor 角色）")}</div>
            <div className="mr-list">{renderRoleRow(advisorModelDef)}</div>
            {!advisorHasGlobal && !advisorValue && (
              <div className="mdl-hint">{t("当前未开启。点击右上角开关开启后保存。")}</div>
            )}
            {advisorHasGlobal && (
              <div className="mr-reset-row">
                {advisorReset ? (
                  <>
                    <span className="mdl-hint">{t("已恢复默认（RPC 会话默认关闭）")}</span>
                    <button type="button" className="mr-link" onClick={() => onDraftChange("advisor.enabled", null)}>
                      {t("撤销")}</button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="mr-link"
                    onClick={() => onDraftChange("advisor.enabled", { key: "advisor.enabled", reset: true })}
                  >
                    {t("恢复默认（RPC 会话默认关闭）")}</button>
                )}
              </div>
            )}
            {advisorValue && !draftRoles.advisor && (
              <div className="mdl-hint">{t("未显式配置 advisor 角色：omp 将按 slow 角色 / 内置优先级解析；显式配置不可用时显示「无可用模型」。")}</div>
            )}
          </>
        ) : (
          <div className="mdl-hint">{loading ? t("正在读取 omp 设置…") : t("未找到 advisor.enabled 设置项。")}</div>
        )}
      </section>

      <section className="mdl-card">
        <div className="mdl-card-head">
          <div>
            <div className="mdl-card-title">{t("省钱模式 · Prewalk")}</div>
            <p className="mdl-hint">
              {t("强模型先规划并开始实现，在 todo 建立后的首个 edit/write 交接给便宜模型；开关与角色写入")}{" "}
              <code>config.yml</code> {" "}{t("的")}{" "}<code>prewalk.*</code>{t("，保存后由 omp 配置监听热重载，不切换当前会话已选的模型。")}</p>
          </div>
          <div className="mr-head-actions">
            {prewalkPending && <span className="mr-badge is-warn">{t("待保存")}</span>}
            <button
              type="button"
              role="switch"
              aria-checked={prewalkEnabledValue}
              aria-label={t("启用 Prewalk")}
              className={`omp-switch ${prewalkEnabledValue ? "is-on" : ""}`}
              onClick={() => setPrewalkEnabled(!prewalkEnabledValue)}
            >
              <span className="omp-switch-knob" />
            </button>
          </div>
        </div>
        {prewalkOverrides.length > 0 && (
          <div className="mdl-alert is-warn">
            {t("项目/覆盖层设置了")}<code>prewalk.{prewalkOverrides.join(", prewalk.")}</code>{t("；此处保存写入全局 config.yml， 生效值以覆盖层为准。")}</div>
        )}
        {snapshot ? (
          <>
            <div className="prewalk-grid">
              {renderPrewalkSelect("prewalk.from", t("规划模型 · prewalk.from"), prewalkFrom)}
              {renderPrewalkSelect("prewalk.into", t("交接目标 · prewalk.into"), prewalkInto)}
              <label className="prewalk-field">
                <span>{t("自动判断 · prewalk.auto")}</span>
                <select
                  className="mdl-select mr-select"
                  aria-label={t("自动判断 · prewalk.auto")}
                  value={prewalkAuto.value}
                  onChange={(event) => prewalkAuto.set(event.target.value)}
                >
                  {prewalkAutoHasCurrent && <option value={prewalkAuto.value}>{prewalkAuto.value}{t("（当前值）")}</option>}
                  {PREWALK_AUTO_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {prewalkAutoLabels[mode] ?? mode}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="mdl-hint">
              {t("auto：")}<code>off</code> {" "}{t("关闭；")}<code>suggest</code> {" "}{t("仅报告判断；")}<code>on</code> {t("对适合任务自动启用；")}<code>escalate</code> {" "}{t("先切到规划模型再交接（需要可用的 judge 原生模型）。from/into 接受角色（如")}{" "}
              <code>@default</code> / <code>@smol</code>{t("）或模型 selector；交接发生在 todo 建立后的首个 edit/write。")}</div>
            <div className="mdl-hint">
              {t("当前状态：")}{prewalkEnabledValue ? t("Prewalk 已启用") : t("Prewalk 未启用")}{t("；清空/选回默认值时保存会恢复 omp 默认值。auto 的目标使用")}<code>prewalk.autoTarget</code>{t("（默认 @smol），可在 omp 高级设置中修改。")}</div>
          </>
        ) : (
          <div className="mdl-hint">{loading ? t("正在读取 omp 设置…") : t("未找到 prewalk 设置项。")}</div>
        )}
      </section>
    </>
  );
}