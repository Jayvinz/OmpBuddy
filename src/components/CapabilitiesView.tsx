import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  Eye,
  FolderOpen,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  TimerReset,
  Trash2,
  Upload,
  Wrench,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  CapabilityDetail,
  CapabilityKind,
  CapabilityMutationResult,
  CapabilitySnapshot,
  CapabilityTemplateKind,
  ConnectorAsset,
  ConnectorTestResult,
  ConnectorToolInfo,
  ExpertAsset,
  SaveCapabilityInput,
  SkillAsset,
  Toast,
} from "../types";
import { CapabilityTemplateDialog } from "./CapabilityTemplateDialog";
import { ExtensionsPanel } from "./ExtensionsPanel";
import { IdleCapabilityDialog } from "./IdleCapabilityDialog";
import { t } from "../lib/i18n";
import { summarizeMcpToolUsage } from "../lib/mcpToolPolicy";

export type CapabilityTab = "skills" | "experts" | "connectors" | "extensions";

interface CapabilitiesViewProps {
  workspace: string;
  snapshot: CapabilitySnapshot | null;
  loading: boolean;
  error: string;
  focusTab: CapabilityTab;
  focusRequest?: { kind: CapabilityKind; name: string; nonce: number } | null;
  onFocusTab: (tab: CapabilityTab) => void;
  onRefresh: () => Promise<void> | void;
  onMutation: (result: CapabilityMutationResult) => Promise<void> | void;
  onSyncKernel: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onStartTaskWithPrompt?: (text: string) => void;
}

interface ContentModalState {
  kind: "skill" | "expert";
  mode: "create" | "edit";
  name?: string;
  content: string;
}

interface ConnectorFormState {
  mode: "create" | "edit";
  originalName?: string;
  name: string;
  description: string;
  transport: "stdio" | "http" | "sse";
  enabled: boolean;
  command: string;
  argsText: string;
  cwd: string;
  url: string;
  envText: string;
  headersText: string;
}

interface ConflictState {
  title: string;
  message: string;
  retry: () => Promise<void>;
}

interface ToolPanelState {
  name: string;
  loading: boolean;
  tools: ConnectorToolInfo[];
  updatedAt?: number;
  disabledRaw: string[];
  error: string;
}

interface DeleteState {
  kind: CapabilityKind;
  name: string;
  label: string;
  detail: string;
  ownedSkills?: string[];
}

const KIND_TITLES: Record<CapabilityKind, string> = {
  skill: t("技能"),
  expert: t("专家"),
  connector: t("连接器"),
};

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function conflictName(message: string): { kind: CapabilityKind; name: string } | null {
  const match = /^CONFLICT:(skill|expert|connector):(.+)$/.exec(message);
  if (!match) return null;
  return { kind: match[1] as CapabilityKind, name: match[2] };
}

function cleanError(message: string): string {
  return message.replace(/^(CONFLICT:[a-z]+:|UNSUPPORTED:)/, "");
}

function parseKeyValues(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const index = line.indexOf("=");
    if (index <= 0) throw new Error(t("键值格式应为 KEY=VALUE：{line}", { line: line }));
    const key = line.slice(0, index).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(key)) throw new Error(t("键名不合法：{key}", { key: key }));
    out[key] = line.slice(index + 1);
  }
  return out;
}

function keyValuesToText(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  return Object.entries(value as Record<string, unknown>)
    .map(([key, entry]) => `${key}=${String(entry ?? "")}`)
    .join("\n");
}

const SKILL_TEMPLATE = t("---\nname: \"my-skill\"\ndescription: \"说明这个技能在什么场景下使用。\"\n---\n\n# 技能说明\n\n写下执行步骤、注意事项和参考文件路径。\n");

function connectorTestSignature(connector: ConnectorAsset): string {
  return [connector.name, connector.command ?? "", connector.cwd ?? "", ...(connector.args ?? [])].join("\u0000");
}

const EXPERT_TEMPLATE = t("---\nname: \"my-expert\"\ndescription: \"一句话说明这个专家负责什么。\"\n---\n\n你是一位专注于该领域的专家。请按照用户目标给出清晰、可执行的结论。\n\n## 工作方式\n\n1. 先确认目标与约束。\n2. 给出方案与关键风险。\n3. 输出可执行结果。\n");

export function CapabilitiesView({
  workspace,
  snapshot,
  loading,
  error,
  focusTab,
  focusRequest,
  onFocusTab,
  onRefresh,
  onMutation,
  onSyncKernel,
  onToast,
  onStartTaskWithPrompt,
}: CapabilitiesViewProps) {
  const [tab, setTab] = useState<CapabilityTab>(focusTab);
  const [query, setQuery] = useState("");
  const [busyKey, setBusyKey] = useState("");
  const [detail, setDetail] = useState<{ kind: CapabilityKind; name: string; data: CapabilityDetail | null; loading: boolean } | null>(null);
  const [contentModal, setContentModal] = useState<ContentModalState | null>(null);
  const [connectorForm, setConnectorForm] = useState<ConnectorFormState | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<DeleteState | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ConnectorTestResult>>({});
  const [testing, setTesting] = useState("");
  const [pendingTest, setPendingTest] = useState<ConnectorAsset | null>(null);
  const [confirmedTests, setConfirmedTests] = useState<Record<string, boolean>>({});
  const [extensionsRefresh, setExtensionsRefresh] = useState(0);
  const [extensionsCount, setExtensionsCount] = useState<number | null>(null);
  const [toolPanel, setToolPanel] = useState<ToolPanelState | null>(null);
  const [toolBusy, setToolBusy] = useState(false);
  const [idleDialogOpen, setIdleDialogOpen] = useState(false);
  const [aiCreateKind, setAiCreateKind] = useState<CapabilityTemplateKind | null>(null);

  useEffect(() => {
    setTab(focusTab);
  }, [focusTab]);

  useEffect(() => {
    void onRefresh();
  }, [workspace, onRefresh]);

  const selectTab = (next: CapabilityTab) => {
    setTab(next);
    setQuery("");
    onFocusTab(next);
  };

  const skills = snapshot?.skills ?? [];
  const experts = snapshot?.experts ?? [];
  const connectors = snapshot?.connectors ?? [];
  const toolUsage = useMemo(() => summarizeMcpToolUsage(connectors), [connectors]);
  const detailConnector =
    detail && detail.kind === "connector" ? connectors.find((item) => item.name === detail.name) : undefined;

  const filteredSkills = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return skills;
    return skills.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.sourceLabel.toLowerCase().includes(q),
    );
  }, [skills, query]);

  const filteredExperts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return experts;
    return experts.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.displayName ?? "").toLowerCase().includes(q) ||
        (item.profession ?? "").toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q),
    );
  }, [experts, query]);

  const filteredConnectors = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return connectors;
    return connectors.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q) ||
        (item.command ?? "").toLowerCase().includes(q) ||
        (item.url ?? "").toLowerCase().includes(q),
    );
  }, [connectors, query]);

  const handleFailure = useCallback(
    (err: unknown, retry?: () => Promise<void>, title?: string) => {
      const message = errorMessage(err);
      const parsed = conflictName(message);
      if (parsed) {
        if (retry) {
          setConflict({
            title: t("已存在同名条目"),
            message: t("{value}「{name}」已经存在。继续将备份并覆盖原条目。", { value: KIND_TITLES[parsed.kind], name: parsed.name }),
            retry,
          });
          return;
        }
        onToast("error", t("{value}「{name}」已经存在，请直接编辑已有条目或更换名称", { value: KIND_TITLES[parsed.kind], name: parsed.name }), title);
        return;
      }
      onToast("error", cleanError(message), title);
    },
    [onToast],
  );

  const applyMutation = useCallback(
    async (result: CapabilityMutationResult, successMessage: string) => {
      await onMutation(result);
      onToast("success", successMessage);
    },
    [onMutation, onToast],
  );

  const disableForCleanup = useCallback(
    async (kind: CapabilityKind, name: string) => {
      const result = await unwrap(api.toggleCapability({ workspace, kind, name, enabled: false }));
      await onMutation(result);
    },
    [workspace, onMutation],
  );

  const toggle = useCallback(
    async (kind: CapabilityKind, name: string, patch: { enabled?: boolean; manualOnly?: boolean }) => {
      const key = `${kind}:${name}`;
      setBusyKey(key);
      try {
        const result = await unwrap(api.toggleCapability({ workspace, kind, name, ...patch }));
        await applyMutation(
          result,
          patch.manualOnly !== undefined
            ? t("技能「{name}」已{value}", { name: name, value: patch.manualOnly ? t("设为仅手动调用") : t("恢复自动触发") })
            : t("{value}「{name}」已{value2}", { value: KIND_TITLES[kind], name: name, value2: patch.enabled ? t("启用") : t("停用") }),
        );
      } catch (err) {
        handleFailure(err, undefined, t("切换失败"));
      } finally {
        setBusyKey("");
      }
    },
    [workspace, applyMutation, handleFailure],
  );

  const loadConnectorTools = useCallback(async (name: string) => {
    setToolPanel((prev) =>
      prev && prev.name === name
        ? { ...prev, loading: true, error: "" }
        : { name, loading: true, tools: [], disabledRaw: [], error: "" },
    );
    try {
      const [state, policy] = await Promise.all([unwrap(api.connectorTools(name)), unwrap(api.getToolPolicy())]);
      const disabledSet = new Set(policy.disabled);
      const disabledRaw = state.tools
        .map((tool) => tool.name)
        .filter((raw) => {
          const minted = state.toolNames?.[raw];
          return minted ? disabledSet.has(minted) : state.disabledRaw.includes(raw);
        });
      setToolPanel((prev) => {
        if (prev && prev.name !== name) return prev;
        return {
          name,
          loading: false,
          tools: state.tools,
          ...(state.updatedAt !== undefined ? { updatedAt: state.updatedAt } : {}),
          disabledRaw,
          error: "",
        };
      });
    } catch (err) {
      setToolPanel((prev) => (prev && prev.name === name ? { ...prev, loading: false, error: errorMessage(err) } : prev));
    }
  }, []);

  const updateToolPolicy = useCallback(
    async (name: string, disabledRaw: string[]) => {
      setToolBusy(true);
      try {
        await unwrap(api.setToolPolicy(name, disabledRaw));
        setToolPanel((prev) => (prev && prev.name === name ? { ...prev, disabledRaw } : prev));
        await onRefresh();
        onToast("success", t("下一个回合生效"), t("工具开关已更新"));
      } catch (err) {
        handleFailure(err, undefined, t("保存工具策略失败"));
      } finally {
        setToolBusy(false);
      }
    },
    [onRefresh, handleFailure, onToast],
  );

  const importSource = useCallback(
    async (kind: CapabilityKind, mode: "folder" | "zip") => {
      try {
        const picked = await unwrap(api.pickCapabilitySource(mode));
        if (picked.canceled || !picked.path) return;
        const sourcePath = picked.path;
        const run = async (overwrite: boolean): Promise<void> => {
          setBusyKey(`import:${kind}`);
          try {
            const result = await unwrap(api.installCapability({ workspace, kind, sourcePath, overwrite }));
            await applyMutation(result, t("{value}导入成功", { value: KIND_TITLES[kind] }));
          } finally {
            setBusyKey("");
          }
        };
        try {
          await run(false);
        } catch (err) {
          handleFailure(err, () => run(true), t("导入失败"));
        }
      } catch (err) {
        handleFailure(err, undefined, t("选择文件失败"));
      }
    },
    [workspace, applyMutation, handleFailure],
  );

  const remove = useCallback(
    async (state: DeleteState) => {
      setBusyKey(`remove:${state.kind}:${state.name}`);
      try {
        const result = await unwrap(api.removeCapability({ workspace, kind: state.kind, name: state.name }));
        await applyMutation(result, t("已删除{value}「{name}」", { value: KIND_TITLES[state.kind], name: state.name }));
        setConfirmDelete(null);
        if (detail && detail.kind === state.kind && detail.name === state.name) setDetail(null);
      } catch (err) {
        handleFailure(err, undefined, t("删除失败"));
      } finally {
        setBusyKey("");
      }
    },
    [workspace, applyMutation, handleFailure, detail],
  );

  const openDetail = useCallback(
    async (kind: CapabilityKind, name: string) => {
      setDetail({ kind, name, data: null, loading: true });
      try {
        const data = await unwrap(api.readCapabilityDetail(workspace, kind, name));
        setDetail({ kind, name, data, loading: false });
      } catch (err) {
        setDetail(null);
        handleFailure(err, undefined, t("读取详情失败"));
      }
    },
    [workspace, handleFailure],
  );

  const detailConnectorName = detail && detail.kind === "connector" ? detail.name : "";
  const detailTestStamp = detailConnectorName ? (testResults[detailConnectorName]?.testedAt ?? 0) : 0;
  useEffect(() => {
    if (!detailConnectorName) {
      setToolPanel(null);
      return;
    }
    void loadConnectorTools(detailConnectorName);
  }, [detailConnectorName, detailTestStamp, loadConnectorTools]);

  const handledFocusRequestRef = useRef<number | null>(null);
  useEffect(() => {
    if (!focusRequest) return;
    if (handledFocusRequestRef.current === focusRequest.nonce) return;
    handledFocusRequestRef.current = focusRequest.nonce;
    setTab(
      focusRequest.kind === "skill" ? "skills" : focusRequest.kind === "expert" ? "experts" : "connectors",
    );
    void openDetail(focusRequest.kind, focusRequest.name);
  }, [focusRequest, openDetail]);

  const openContentEditor = useCallback(
    async (kind: "skill" | "expert", mode: "create" | "edit", name?: string) => {
      if (mode === "create") {
        setContentModal({ kind, mode, content: kind === "skill" ? SKILL_TEMPLATE : EXPERT_TEMPLATE });
        return;
      }
      if (!name) return;
      try {
        const data = await unwrap(api.readCapabilityDetail(workspace, kind, name));
        setContentModal({ kind, mode, name, content: data.content ?? "" });
      } catch (err) {
        handleFailure(err, undefined, t("读取失败"));
      }
    },
    [workspace, handleFailure],
  );

  const saveContent = useCallback(async () => {
    if (!contentModal) return;
    const { kind, mode, name, content } = contentModal;
    const input: SaveCapabilityInput & { workspace: string } = {
      workspace,
      kind,
      ...(mode === "edit" && name ? { name } : {}),
      content,
    };
    setBusyKey(`save:${kind}`);
    try {
      const result = await unwrap(api.saveCapability(input));
      await applyMutation(result, t("{value}已{value2}", { value: KIND_TITLES[kind], value2: mode === "create" ? t("创建") : t("保存") }));
      setContentModal(null);
    } catch (err) {
      handleFailure(err, undefined, t("保存失败"));
    } finally {
      setBusyKey("");
    }
  }, [contentModal, workspace, applyMutation, handleFailure]);

  const openConnectorEditor = useCallback(
    async (mode: "create" | "edit", name?: string) => {
      if (mode === "create") {
        setConnectorForm({
          mode,
          name: "",
          description: "",
          transport: "stdio",
          enabled: true,
          command: "",
          argsText: "",
          cwd: "",
          url: "",
          envText: "",
          headersText: "",
        });
        return;
      }
      if (!name) return;
      try {
        const [data, current] = await Promise.all([
          unwrap(api.readCapabilityDetail(workspace, "connector", name)),
          Promise.resolve(connectors.find((item) => item.name === name)),
        ]);
        const config = data.config ?? {};
        const transport = config.type === "http" || config.type === "sse" ? config.type : "stdio";
        setConnectorForm({
          mode,
          originalName: name,
          name,
          description: data.description ?? current?.description ?? "",
          transport,
          enabled: current?.enabled ?? config.enabled !== false,
          command: typeof config.command === "string" ? config.command : "",
          argsText: Array.isArray(config.args) ? config.args.map(String).join("\n") : "",
          cwd: typeof config.cwd === "string" ? config.cwd : "",
          url: typeof config.url === "string" ? config.url : "",
          envText: keyValuesToText(config.env),
          headersText: keyValuesToText(config.headers),
        });
      } catch (err) {
        handleFailure(err, undefined, t("读取连接器失败"));
      }
    },
    [workspace, connectors, handleFailure],
  );

  const saveConnector = useCallback(async () => {
    if (!connectorForm) return;
    const name = connectorForm.name.trim();
    if (!name) {
      onToast("warning", t("请填写连接器名称"));
      return;
    }
    try {
      const config: Record<string, unknown> = { type: connectorForm.transport, enabled: connectorForm.enabled };
      if (connectorForm.transport === "stdio") {
        if (!connectorForm.command.trim()) throw new Error(t("stdio 连接器需要命令（command）"));
        config.command = connectorForm.command.trim();
        const args = connectorForm.argsText
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean);
        if (args.length > 0) config.args = args;
        if (connectorForm.cwd.trim()) config.cwd = connectorForm.cwd.trim();
        const env = parseKeyValues(connectorForm.envText);
        if (Object.keys(env).length > 0) config.env = env;
      } else {
        if (!connectorForm.url.trim()) throw new Error(t("{transport} 连接器需要 URL", { transport: connectorForm.transport }));
        config.url = connectorForm.url.trim();
        const headers = parseKeyValues(connectorForm.headersText);
        if (Object.keys(headers).length > 0) config.headers = headers;
      }
      setBusyKey("save:connector");
      const result = await unwrap(
        api.saveCapability({
          workspace,
          kind: "connector",
          name,
          config,
          description: connectorForm.description.trim(),
          enabled: connectorForm.enabled,
        }),
      );
      await applyMutation(result, t("连接器「{name}」已保存", { name: name }));
      setConnectorForm(null);
    } catch (err) {
      handleFailure(err, undefined, t("保存连接器失败"));
    } finally {
      setBusyKey("");
    }
  }, [connectorForm, workspace, applyMutation, handleFailure, onToast]);

  const runTest = useCallback(
    async (name: string): Promise<ConnectorTestResult | null> => {
      setTesting(name);
      try {
        const result = await unwrap(api.testConnector(workspace, name));
        setTestResults((prev) => ({ ...prev, [name]: result }));
        if (result.ok) {
          await onRefresh();
          onToast("success", t("连接成功，发现 {length} 个工具", { length: result.tools.length }), t("连接器测试"));
        } else {
          onToast("error", result.authRequired ? t("需要认证：{value}", { value: result.error ?? "" }) : (result.error ?? t("连接失败")), t("连接器测试"));
        }
        return result;
      } catch (err) {
        onToast("error", errorMessage(err), t("连接器测试失败"));
        return null;
      } finally {
        setTesting("");
      }
    },
    [workspace, onRefresh, onToast],
  );

  const requestTest = useCallback(
    (connector: ConnectorAsset) => {
      if (connector.transport !== "stdio") {
        void runTest(connector.name);
        return;
      }
      if (confirmedTests[connectorTestSignature(connector)]) {
        void runTest(connector.name);
        return;
      }
      setPendingTest(connector);
    },
    [confirmedTests, runTest],
  );

  const renderSkillRow = (skill: SkillAsset) => {
    const key = `skill:${skill.name}`;
    return (
      <div className={`cap-row ${skill.enabled ? "" : "is-disabled"}`} key={skill.name}>
        <span className="cap-row-icon">
          <Sparkles size={15} />
        </span>
        <div className="cap-row-main">
          <div className="cap-row-title">
            <span className="cap-row-name">{skill.name}</span>
            <span className="cap-badge">{skill.managed ? t("用户技能") : skill.sourceLabel}</span>
            {skill.manualOnly && <span className="cap-badge cap-badge-warn">{t("仅手动调用")}</span>}
            {!skill.managed && <span className="cap-badge cap-badge-muted">{t("只读来源")}</span>}
          </div>
          <div className="cap-row-desc">{skill.description || t("（无描述）")}</div>
        </div>
        <div className="cap-row-actions">
          <button
            type="button"
            role="switch"
            aria-checked={skill.enabled}
            title={skill.enabled ? t("停用") : t("启用")}
            disabled={busyKey === key}
            className={`nt-switch ${skill.enabled ? "is-on" : ""}`}
            onClick={() => void toggle("skill", skill.name, { enabled: !skill.enabled })}
          >
            <span className="nt-switch-knob" />
          </button>
          <button type="button" className="cap-icon-btn" title={t("查看")} onClick={() => void openDetail("skill", skill.name)}>
            <Eye size={15} />
          </button>
          {skill.managed && (
            <>
              <button type="button" className="cap-icon-btn" title={t("编辑")} onClick={() => void openContentEditor("skill", "edit", skill.name)}>
                <Pencil size={15} />
              </button>
              <button
                type="button"
                className="cap-icon-btn cap-icon-danger"
                title={t("删除")}
                onClick={() =>
                  setConfirmDelete({
                    kind: "skill",
                    name: skill.name,
                    label: skill.name,
                    detail: t("将删除该技能目录及其附属文件。"),
                  })
                }
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const renderExpertRow = (expert: ExpertAsset) => {
    const key = `expert:${expert.name}`;
    return (
      <div className={`cap-row ${expert.enabled ? "" : "is-disabled"}`} key={expert.name}>
        {expert.avatarDataUrl ? (
          <img className="cap-row-avatar" src={expert.avatarDataUrl} alt="" />
        ) : (
          <span className="cap-row-icon cap-row-icon-expert">
            <Bot size={15} />
          </span>
        )}
        <div className="cap-row-main">
          <div className="cap-row-title">
            <span className="cap-row-name">{expert.displayName ? t("{displayName}（{name}）", { displayName: expert.displayName, name: expert.name }) : expert.name}</span>
            {expert.profession && <span className="cap-badge">{expert.profession}</span>}
            {expert.version && <span className="cap-badge cap-badge-muted">v{expert.version}</span>}
            {!expert.managed && (
              <span className="cap-badge cap-badge-muted">
                {expert.source === "bundled" ? t("内置代理") : expert.source === "project" ? t("项目") : t("只读来源")}
              </span>
            )}
          </div>
          <div className="cap-row-desc">{expert.description || t("（无描述）")}</div>
          {expert.skills.length > 0 && <div className="cap-row-sub">{t("附带技能：")}{expert.skills.join(t("、"))}</div>}
        </div>
        <div className="cap-row-actions">
          <button
            type="button"
            role="switch"
            aria-checked={expert.enabled}
            title={expert.enabled ? t("停用") : t("启用")}
            disabled={busyKey === key}
            className={`nt-switch ${expert.enabled ? "is-on" : ""}`}
            onClick={() => void toggle("expert", expert.name, { enabled: !expert.enabled })}
          >
            <span className="nt-switch-knob" />
          </button>
          <button type="button" className="cap-icon-btn" title={t("查看")} onClick={() => void openDetail("expert", expert.name)}>
            <Eye size={15} />
          </button>
          {expert.managed && (
            <>
              <button type="button" className="cap-icon-btn" title={t("编辑")} onClick={() => void openContentEditor("expert", "edit", expert.name)}>
                <Pencil size={15} />
              </button>
              <button
                type="button"
                className="cap-icon-btn cap-icon-danger"
                title={t("删除")}
                onClick={() =>
                  setConfirmDelete({
                    kind: "expert",
                    name: expert.name,
                    label: expert.displayName || expert.name,
                    detail: t("将删除专家包、物化的专家定义以及随包安装的技能。"),
                    ownedSkills: expert.skills,
                  })
                }
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const renderConnectorRow = (connector: ConnectorAsset) => {
    const key = `connector:${connector.name}`;
    const test = testResults[connector.name];
    const summary =
      connector.transport === "stdio"
        ? [connector.command, ...(connector.args ?? [])].filter(Boolean).join(" ")
        : (connector.url ?? "");
    return (
      <div className={`cap-row ${connector.enabled ? "" : "is-disabled"}`} key={connector.name}>
        <span className="cap-row-icon cap-row-icon-connector">
          <Link2 size={15} />
        </span>
        <div className="cap-row-main">
          <div className="cap-row-title">
            <span className="cap-row-name">{connector.name}</span>
            <span className="cap-badge">{connector.transport}</span>
            {!connector.managed && <span className="cap-badge cap-badge-muted">{connector.sourceLabel}</span>}
            {connector.enabled ? (
              <span className="cap-badge cap-badge-ok">{t("已启用")}</span>
            ) : (
              <span className="cap-badge cap-badge-muted">{t("未启用")}</span>
            )}
            {connector.authNote && <span className="cap-badge cap-badge-warn">{t("需要本地凭据")}</span>}
            {connector.toolCount !== undefined && (
              <span className="cap-badge" data-connector-tool-count={connector.toolCount}>
                {t("{length} 个工具", { length: connector.toolCount })}
              </span>
            )}
            {connector.toolCount !== undefined && (connector.disabledToolCount ?? 0) > 0 && (
              <span className="cap-badge cap-badge-warn" data-disabled-tools-badge>
                {t("已禁用 {count} / {total}", { count: connector.disabledToolCount ?? 0, total: connector.toolCount })}
              </span>
            )}
          </div>
          <div className="cap-row-desc">{connector.description || summary || t("（无配置摘要）")}</div>
          <div className="cap-row-sub">
            {connector.description && summary && summary !== connector.description ? (
              <span className="cap-mono">{summary}</span>
            ) : null}
            {connector.envKeys.length > 0 && <span> env: {connector.envKeys.join(", ")}</span>}
            {connector.headerKeys.length > 0 && <span> headers: {connector.headerKeys.join(", ")}</span>}
          </div>
          {connector.warnings.length > 0 && <div className="cap-row-warn">{connector.warnings.join(t("；"))}</div>}
          {test && (
            <div className={`cap-test-line ${test.ok ? "is-ok" : "is-error"}`}>
              {test.ok
                ? t("测试成功 · {length} 个工具 · {value}ms", { length: test.tools.length, value: Math.round(test.durationMs) })
                : t("测试失败：{value}", { value: test.error ?? t("未知错误") })}
            </div>
          )}
          {connector.authNote && <div className="cap-row-warn">{connector.authNote}</div>}
        </div>
        <div className="cap-row-actions">
          <button
            type="button"
            role="switch"
            aria-checked={connector.enabled}
            title={connector.enabled ? t("停用") : t("启用")}
            disabled={busyKey === key}
            className={`nt-switch ${connector.enabled ? "is-on" : ""}`}
            onClick={() => void toggle("connector", connector.name, { enabled: !connector.enabled })}
          >
            <span className="nt-switch-knob" />
          </button>
          <button
            type="button"
            className="cap-text-btn"
            disabled={testing === connector.name}
            onClick={() => requestTest(connector)}
          >
            <Wrench size={13} />
            {testing === connector.name ? t("测试中…") : t("测试")}
          </button>
          <button type="button" className="cap-icon-btn" title={t("查看")} onClick={() => void openDetail("connector", connector.name)}>
            <Eye size={15} />
          </button>
          {connector.managed && (
            <>
              <button type="button" className="cap-icon-btn" title={t("编辑")} onClick={() => void openConnectorEditor("edit", connector.name)}>
                <Pencil size={15} />
              </button>
              <button
                type="button"
                className="cap-icon-btn cap-icon-danger"
                title={t("删除")}
                onClick={() =>
                  setConfirmDelete({
                    kind: "connector",
                    name: connector.name,
                    label: connector.name,
                    detail: t("将从 mcp.json 移除该连接器配置。"),
                  })
                }
              >
                <Trash2 size={15} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  const currentList =
    tab === "skills" ? filteredSkills.length : tab === "experts" ? filteredExperts.length : filteredConnectors.length;
  const aiCreateDisabled = !snapshot || !snapshot.dirs || !snapshot.dirs.agentDir;

  const setToolEnabled = (rawName: string, enabled: boolean) => {
    if (!toolPanel || toolBusy) return;
    const disabled = new Set(toolPanel.disabledRaw);
    if (enabled) disabled.delete(rawName);
    else disabled.add(rawName);
    const next = toolPanel.tools.map((tool) => tool.name).filter((name) => disabled.has(name));
    void updateToolPolicy(toolPanel.name, next);
  };

  const setAllToolsEnabled = (enabled: boolean) => {
    if (!toolPanel || toolBusy) return;
    void updateToolPolicy(toolPanel.name, enabled ? [] : toolPanel.tools.map((tool) => tool.name));
  };
  const detailTest = detail && detail.kind === "connector" ? testResults[detail.name] : undefined;

  return (
    <div className="page-view cap-page">
      <header className="page-header cap-header">
        <div>
          <div className="page-title">{t("能力中心")}</div>
          <div className="cap-subtitle">{t("管理 omp 的技能、专家（子代理）、MCP 连接器与扩展插件")}</div>
        </div>
        <div className="cap-header-actions">
          <button type="button" className="ghost-btn" onClick={onSyncKernel}>
            <RefreshCw size={14} /> {t("重启内核生效")}</button>
          <button
            type="button"
            className="ghost-btn"
            onClick={() => {
              void onRefresh();
              if (tab === "extensions") setExtensionsRefresh((n) => n + 1);
            }}
            disabled={loading && tab !== "extensions"}
          >
            <RefreshCw size={14} /> {t("刷新")}</button>
        </div>
      </header>
      <div className="page-body cap-body">
        <div className="panel-card cap-panel">
          <div className="cap-toolbar">
            <div className="cap-tabs" role="tablist">
              {(["skills", "experts", "connectors", "extensions"] as CapabilityTab[]).map((item) => (
                <button
                  type="button"
                  key={item}
                  role="tab"
                  aria-selected={tab === item}
                  className={`cap-tab ${tab === item ? "is-active" : ""}`}
                  onClick={() => selectTab(item)}
                >
                  {item === "skills" ? t("技能") : item === "experts" ? t("专家") : item === "connectors" ? t("连接器") : t("扩展")}
                  {item !== "extensions" ? (
                    <span className="cap-tab-count">
                      {item === "skills" ? skills.length : item === "experts" ? experts.length : connectors.length}
                    </span>
                  ) : (
                    extensionsCount !== null && <span className="cap-tab-count">{extensionsCount}</span>
                  )}
                </button>
              ))}
            </div>
            {tab !== "extensions" && (
              <>
            <div className="search-box cap-search">
              <Search size={14} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={tab === "skills" ? t("搜索技能") : tab === "experts" ? t("搜索专家") : t("搜索连接器")}
              />
            </div>
            <div className="cap-actions">
              <button
                type="button"
                className="ghost-btn"
                data-idle-cleanup
                disabled={!snapshot}
                onClick={() => setIdleDialogOpen(true)}
              >
                <TimerReset size={14} /> {t("闲置清理")}
              </button>
              {(tab === "skills" || tab === "experts") && (
                <button
                  type="button"
                  className="ghost-btn"
                  data-cap-ai-create
                  disabled={aiCreateDisabled}
                  title={aiCreateDisabled ? t("能力目录尚未加载") : t("用 AI 创建")}
                  onClick={() => setAiCreateKind(tab === "experts" ? "expert" : "skill")}
                >
                  <Sparkles size={14} /> {t("用 AI 创建")}
                </button>
              )}
              {tab === "skills" && (
                <>
                  <button type="button" className="ghost-btn" onClick={() => void importSource("skill", "folder")}>
                    <Upload size={14} /> {t("导入文件夹")}</button>
                  <button type="button" className="ghost-btn" onClick={() => void importSource("skill", "zip")}>
                    <Upload size={14} /> {t("导入 ZIP")}</button>
                  <button type="button" className="primary-btn" onClick={() => void openContentEditor("skill", "create")}>
                    <Plus size={14} /> {t("新建技能")}</button>
                </>
              )}
              {tab === "experts" && (
                <>
                  <button type="button" className="ghost-btn" onClick={() => void importSource("expert", "folder")}>
                    <Upload size={14} /> {t("导入文件夹")}</button>
                  <button type="button" className="ghost-btn" onClick={() => void importSource("expert", "zip")}>
                    <Upload size={14} /> {t("导入 ZIP")}</button>
                  <button type="button" className="primary-btn" onClick={() => void openContentEditor("expert", "create")}>
                    <Plus size={14} /> {t("新建专家")}</button>
                </>
              )}
              {tab === "connectors" && (
                <>
                  <button type="button" className="ghost-btn" onClick={() => void importSource("connector", "folder")}>
                    <Upload size={14} /> {t("导入文件夹")}</button>
                  <button type="button" className="ghost-btn" onClick={() => void importSource("connector", "zip")}>
                    <Upload size={14} /> {t("导入 ZIP")}</button>
                  <button type="button" className="primary-btn" onClick={() => void openConnectorEditor("create")}>
                    <Plus size={14} /> {t("自定义连接器")}</button>
                </>
              )}
            </div>
              </>
            )}
          </div>

          {tab === "extensions" ? (
            <ExtensionsPanel
              workspace={workspace}
              refreshNonce={extensionsRefresh}
              onToast={onToast}
              onCountChange={setExtensionsCount}
            />
          ) : (
            <>
          {snapshot && (
            <div className="cap-dirbar">
              <button type="button" className="cap-dir-link" onClick={() => void api.openPath(snapshot.dirs.skillsDir)}>
                <FolderOpen size={13} /> {t("技能目录")}</button>
              <button type="button" className="cap-dir-link" onClick={() => void api.openPath(snapshot.dirs.agentsDir)}>
                <FolderOpen size={13} /> {t("专家目录")}</button>
              <button type="button" className="cap-dir-link" onClick={() => void api.openPath(snapshot.dirs.mcpConfigPath)}>
                <FolderOpen size={13} /> mcp.json
              </button>
              <span className="cap-dir-hint">{t("连接器配置变更后需重启会话内核生效")}</span>
            </div>
          )}

          {error && (
            <div className="cap-banner cap-banner-error">
              <AlertTriangle size={14} /> {error}
              <button type="button" className="cap-link-btn" onClick={() => void onRefresh()}>
                {t("重试")}</button>
            </div>
          )}
          {snapshot && snapshot.warnings.length > 0 && (
            <div className="cap-banner cap-banner-warn">
              <AlertTriangle size={14} /> {snapshot.warnings.slice(0, 4).join(t("；"))}
            </div>
          )}

          {tab === "connectors" && snapshot && (
            <div
              className={`cap-tool-stats ${toolUsage.warning ? "is-warn" : ""}`}
              data-mcp-tool-stats
              data-mcp-tool-warning={toolUsage.warning ? "true" : undefined}
              data-mcp-tool-unknown={toolUsage.unknown ? "true" : undefined}
            >
              {toolUsage.warning ? <AlertTriangle size={14} /> : <Wrench size={14} />}
              <span>
                {toolUsage.warning
                  ? t(
                      "已启用 MCP 工具 {length} 个，占用上下文较多；建议关闭不用的工具或服务器（omp 设置 → 工具 → MCP 命名空间阈值可合并过多工具）",
                      { length: toolUsage.enabledCount },
                    )
                  : toolUsage.unknown
                    ? t("部分连接器尚未获取工具列表")
                    : t("已启用 MCP 工具 {length} 个", { length: toolUsage.enabledCount })}
              </span>
            </div>
          )}

          {loading && !snapshot ? (
            <div className="cap-state">{t("正在扫描技能、专家与连接器…")}</div>
          ) : currentList === 0 ? (
            <div className="cap-state">
              {query.trim()
                ? t("没有匹配的结果")
                : tab === "skills"
                  ? t("还没有技能。可导入包含 SKILL.md 的文件夹/ZIP，或新建技能。")
                  : tab === "experts"
                    ? t("还没有专家。可导入 .codebuddy-plugin/plugin.json 专家包或新建。")
                    : t("还没有连接器。可导入 mcp.json/连接器包，或自定义连接器。")}
            </div>
          ) : (
            <div className="cap-list">
              {tab === "skills" && filteredSkills.map(renderSkillRow)}
              {tab === "experts" && filteredExperts.map(renderExpertRow)}
              {tab === "connectors" && filteredConnectors.map(renderConnectorRow)}
            </div>
          )}
            </>
          )}
        </div>
      </div>

      {detail && (
        <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && setDetail(null)}>
          <div className="dialog-card cap-dialog">
            <div className="dialog-head">
              <div className="dialog-title">
                {KIND_TITLES[detail.kind]} · {detail.name}
              </div>
              <button type="button" className="icon-plain" onClick={() => setDetail(null)}>
                ×
              </button>
            </div>
            <div className="cap-dialog-body">
              {detail.loading ? (
                <div className="cap-state">{t("加载中…")}</div>
              ) : detail.data ? (
                <>
                  {detail.kind === "connector" && (
                    <div className="cap-detail-actions">
                      <button
                        type="button"
                        className="ghost-btn"
                        disabled={testing === detail.name}
                        onClick={() => {
                          const connector = connectors.find((item) => item.name === detail.name);
                          if (connector) requestTest(connector);
                          else void runTest(detail.name);
                        }}
                      >
                        <Wrench size={14} /> {testing === detail.name ? t("测试中…") : t("测试连接")}
                      </button>
                      {detailTest && (
                        <span className={`cap-test-line ${detailTest.ok ? "is-ok" : "is-error"}`}>
                          {detailTest.ok
                            ? t("成功 · {length} 个工具", { length: detailTest.tools.length })
                            : detailTest.authRequired
                              ? t("需要认证：{value}", { value: detailTest.error ?? "" })
                              : t("失败：{value}", { value: detailTest.error ?? "" })}
                        </span>
                      )}
                    </div>
                  )}
                  {detail.kind === "skill" && (
                    <div className="cap-detail-actions">
                      {(() => {
                        const skill = skills.find((item) => item.name === detail.name);
                        if (!skill) return null;
                        return (
                          <label className="cap-inline-switch">
                            <span>{t("仅手动调用（不进入模型提示）")}</span>
                            <button
                              type="button"
                              role="switch"
                              aria-checked={skill.manualOnly}
                              className={`nt-switch ${skill.manualOnly ? "is-on" : ""}`}
                              onClick={() => void toggle("skill", skill.name, { manualOnly: !skill.manualOnly })}
                            >
                              <span className="nt-switch-knob" />
                            </button>
                          </label>
                        );
                      })()}
                    </div>
                  )}
                  {detail.kind === "connector" && (
                    <div className="cap-tool-policy" data-connector-tools>
                      <div className="cap-tool-head">
                        <div className="cap-detail-label">
                          {t("工具（{length}）", {
                            length: toolPanel?.name === detail.name ? toolPanel.tools.length : (detailConnector?.toolCount ?? 0),
                          })}
                        </div>
                        <div className="cap-tool-actions">
                          <button
                            type="button"
                            className="cap-text-btn"
                            data-connector-tools-refresh
                            disabled={testing === detail.name || toolPanel?.loading}
                            onClick={() => void runTest(detail.name)}
                          >
                            <RefreshCw size={13} />
                            {testing === detail.name ? t("刷新中…") : t("刷新工具列表")}
                          </button>
                          <button
                            type="button"
                            className="cap-text-btn"
                            data-tool-policy-enable-all
                            disabled={!toolPanel || toolPanel.loading || toolBusy || toolPanel.disabledRaw.length === 0}
                            onClick={() => setAllToolsEnabled(true)}
                          >
                            {t("全部启用")}
                          </button>
                          <button
                            type="button"
                            className="cap-text-btn"
                            data-tool-policy-disable-all
                            disabled={!toolPanel || toolPanel.loading || toolBusy || toolPanel.tools.length === 0}
                            onClick={() => setAllToolsEnabled(false)}
                          >
                            {t("全部禁用")}
                          </button>
                        </div>
                      </div>
                      <div className="cap-tool-note">
                        {t("禁用的工具不会出现在模型工具列表中，也不会被调用；下一个回合生效。")}
                      </div>
                      {toolPanel?.error && <div className="cap-row-warn">{toolPanel.error}</div>}
                      {!toolPanel || (toolPanel.loading && toolPanel.tools.length === 0) ? (
                        <div className="cap-tool-empty">{t("加载中…")}</div>
                      ) : toolPanel.tools.length === 0 && toolPanel.updatedAt === undefined ? (
                        <div className="cap-tool-empty" data-connector-tools-empty>
                          {t("尚未获取工具列表")}
                        </div>
                      ) : toolPanel.tools.length === 0 ? (
                        <div className="cap-tool-empty">{t("未发现工具")}</div>
                      ) : (
                        <div className="cap-tool-list">
                          {toolPanel.tools.map((tool) => {
                            const disabled = toolPanel.disabledRaw.includes(tool.name);
                            return (
                              <label className={`cap-tool-item ${disabled ? "is-disabled" : ""}`} key={tool.name}>
                                <input
                                  type="checkbox"
                                  data-connector-tool={tool.name}
                                  checked={!disabled}
                                  disabled={toolBusy}
                                  onChange={(event) => setToolEnabled(tool.name, event.target.checked)}
                                />
                                <span className="cap-mono cap-tool-name">{tool.name}</span>
                                <span className="cap-tool-desc" title={tool.description}>
                                  {tool.description}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                  {detail.data.content !== undefined && (
                    <pre className="cap-code">{detail.data.content}</pre>
                  )}
                  {detail.data.config !== undefined && (
                    <pre className="cap-code">{JSON.stringify(detail.data.config, null, 2)}</pre>
                  )}
                  {detail.data.content === undefined && detail.data.config === undefined && (
                    <div className="cap-detail-desc">
                      {detail.data.description || t("该来源没有可显示的定义内容。")}
                    </div>
                  )}
                </>
              ) : null}
            </div>
            <div className="dialog-actions">
              {detail.kind === "expert" && experts.find((item) => item.name === detail.name)?.quickPrompts.length ? (
                <div className="cap-quick-prompts">
                  {experts
                    .find((item) => item.name === detail.name)!
                    .quickPrompts.map((prompt) => (
                      <span className="cap-badge" key={prompt} title={prompt}>
                        {prompt.slice(0, 28)}
                      </span>
                    ))}
                </div>
              ) : null}
              <button type="button" className="ghost-btn" onClick={() => setDetail(null)}>
                {t("关闭")}</button>
            </div>
          </div>
        </div>
      )}

      {contentModal && (
        <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && setContentModal(null)}>
          <div className="dialog-card cap-dialog cap-dialog-wide">
            <div className="dialog-head">
              <div className="dialog-title">
                {contentModal.mode === "create" ? t("新建") : t("编辑")}
                {KIND_TITLES[contentModal.kind]}
                {contentModal.name ? ` · ${contentModal.name}` : ""}
              </div>
              <button type="button" className="icon-plain" onClick={() => setContentModal(null)}>
                ×
              </button>
            </div>
            <div className="cap-dialog-body">
              <div className="cap-form-hint">
                {contentModal.kind === "skill"
                  ? t("SKILL.md 需要 YAML frontmatter，至少包含 name 和 description。保存前会由 omp 解析校验。")
                  : t("专家定义使用 Markdown + YAML frontmatter，至少包含 name、description 和角色正文。保存前会由 omp 解析校验。")}
              </div>
              <textarea
                className="dialog-editor cap-editor"
                value={contentModal.content}
                onChange={(event) => setContentModal({ ...contentModal, content: event.target.value })}
                spellCheck={false}
              />
            </div>
            <div className="dialog-actions">
              <button type="button" className="ghost-btn" onClick={() => setContentModal(null)}>
                {t("取消")}</button>
              <button
                type="button"
                className="primary-btn"
                disabled={busyKey.startsWith("save:")}
                onClick={() => void saveContent()}
              >
                {busyKey.startsWith("save:") ? t("保存中…") : t("保存")}
              </button>
            </div>
          </div>
        </div>
      )}

      {connectorForm && (
        <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && setConnectorForm(null)}>
          <div className="dialog-card cap-dialog cap-dialog-wide">
            <div className="dialog-head">
              <div className="dialog-title">
                {connectorForm.mode === "create" ? t("自定义连接器") : t("编辑连接器 · {value}", { value: connectorForm.originalName ?? connectorForm.name })}
              </div>
              <button type="button" className="icon-plain" onClick={() => setConnectorForm(null)}>
                ×
              </button>
            </div>
            <div className="cap-dialog-body cap-form">
              <label className="cap-field">
                <span>{t("名称")}</span>
                <input
                  value={connectorForm.name}
                  readOnly={connectorForm.mode === "edit"}
                  onChange={(event) => setConnectorForm({ ...connectorForm, name: event.target.value })}
                  placeholder={t("例如 vision-gateway")}
                />
              </label>
              <label className="cap-field">
                <span>{t("描述（可选）")}</span>
                <input
                  value={connectorForm.description}
                  onChange={(event) => setConnectorForm({ ...connectorForm, description: event.target.value })}
                  placeholder={t("显示在能力中心中的说明")}
                />
              </label>
              <div className="cap-field-row">
                <label className="cap-field">
                  <span>{t("传输方式")}</span>
                  <select
                    value={connectorForm.transport}
                    onChange={(event) =>
                      setConnectorForm({ ...connectorForm, transport: event.target.value as ConnectorFormState["transport"] })
                    }
                  >
                    <option value="stdio">{t("stdio（命令）")}</option>
                    <option value="http">{t("http（URL）")}</option>
                    <option value="sse">{t("sse（旧式 URL）")}</option>
                  </select>
                </label>
                <label className="cap-checkbox">
                  <input
                    type="checkbox"
                    checked={connectorForm.enabled}
                    onChange={(event) => setConnectorForm({ ...connectorForm, enabled: event.target.checked })}
                  />
                  <span>{t("启用")}</span>
                </label>
              </div>
              {connectorForm.transport === "stdio" ? (
                <>
                  <label className="cap-field">
                    <span>{t("命令 command")}</span>
                    <input
                      value={connectorForm.command}
                      onChange={(event) => setConnectorForm({ ...connectorForm, command: event.target.value })}
                      placeholder="node / python / npx"
                    />
                  </label>
                  <label className="cap-field">
                    <span>{t("参数 args（每行一个）")}</span>
                    <textarea
                      className="cap-textarea"
                      value={connectorForm.argsText}
                      onChange={(event) => setConnectorForm({ ...connectorForm, argsText: event.target.value })}
                    />
                  </label>
                  <label className="cap-field">
                    <span>{t("工作目录 cwd（可选）")}</span>
                    <input
                      value={connectorForm.cwd}
                      onChange={(event) => setConnectorForm({ ...connectorForm, cwd: event.target.value })}
                    />
                  </label>
                  <label className="cap-field">
                    <span>{t("环境变量 env（每行 KEY=VALUE，明文保存于 mcp.json）")}</span>
                    <textarea
                      className="cap-textarea"
                      value={connectorForm.envText}
                      onChange={(event) => setConnectorForm({ ...connectorForm, envText: event.target.value })}
                      placeholder="API_KEY=..."
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="cap-field">
                    <span>URL</span>
                    <input
                      value={connectorForm.url}
                      onChange={(event) => setConnectorForm({ ...connectorForm, url: event.target.value })}
                      placeholder="https://example.com/mcp"
                    />
                  </label>
                  <label className="cap-field">
                    <span>{t("请求头 headers（每行 KEY=VALUE，明文保存于 mcp.json）")}</span>
                    <textarea
                      className="cap-textarea"
                      value={connectorForm.headersText}
                      onChange={(event) => setConnectorForm({ ...connectorForm, headersText: event.target.value })}
                      placeholder="Authorization=Bearer ..."
                    />
                  </label>
                </>
              )}
            </div>
            <div className="dialog-actions">
              <button type="button" className="ghost-btn" onClick={() => setConnectorForm(null)}>
                {t("取消")}</button>
              <button
                type="button"
                className="primary-btn"
                disabled={busyKey.startsWith("save:")}
                onClick={() => void saveConnector()}
              >
                {busyKey.startsWith("save:") ? t("保存中…") : t("保存")}
              </button>
            </div>
          </div>
        </div>
      )}

      {confirmDelete && (
        <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && setConfirmDelete(null)}>
          <div className="dialog-card dialog-small">
            <div className="dialog-head">
              <div className="dialog-title">{t("删除")}{KIND_TITLES[confirmDelete.kind]}{t("？")}</div>
            </div>
            <div className="dialog-message">
              <p>
                {t("将删除「")}{confirmDelete.label}{t("」。")}{confirmDelete.detail}
              </p>
              {confirmDelete.ownedSkills && confirmDelete.ownedSkills.length > 0 && (
                <p className="cap-warn-text">{t("将同时移除随包安装的技能：")}{confirmDelete.ownedSkills.join(t("、"))}</p>
              )}
            </div>
            <div className="dialog-actions">
              <button type="button" className="ghost-btn" onClick={() => setConfirmDelete(null)}>
                {t("取消")}</button>
              <button
                type="button"
                className="primary-btn primary-danger"
                disabled={busyKey.startsWith("remove:")}
                onClick={() => void remove(confirmDelete)}
              >
                {busyKey.startsWith("remove:") ? t("删除中…") : t("删除")}
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingTest && (
        <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && setPendingTest(null)}>
          <div className="dialog-card dialog-small">
            <div className="dialog-head">
              <div className="dialog-title">{t("运行连接器测试？")}</div>
            </div>
            <div className="dialog-message">
              <p>{t("测试将启动以下本地进程：")}</p>
              <pre className="cap-code cap-code-compact">
                {[pendingTest.command ?? "", ...(pendingTest.args ?? [])].filter(Boolean).join(" ")}
              </pre>
              {pendingTest.cwd && <p className="cap-row-sub">{t("工作目录：")}{pendingTest.cwd}</p>}
              {pendingTest.envKeys.length > 0 && (
                <p className="cap-row-sub">{t("传入环境变量：")}{pendingTest.envKeys.join(", ")}</p>
              )}
            </div>
            <div className="dialog-actions">
              <button type="button" className="ghost-btn" onClick={() => setPendingTest(null)}>
                {t("取消")}</button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  const connector = pendingTest;
                  setConfirmedTests((prev) => ({ ...prev, [connectorTestSignature(connector)]: true }));
                  setPendingTest(null);
                  void runTest(connector.name);
                }}
              >
                {t("确认测试")}</button>
            </div>
          </div>
        </div>
      )}

      {idleDialogOpen && snapshot && (
        <IdleCapabilityDialog
          snapshot={snapshot}
          onDisable={disableForCleanup}
          onRefresh={onRefresh}
          onClose={() => setIdleDialogOpen(false)}
          onToast={onToast}
        />
      )}

      {aiCreateKind && snapshot && snapshot.dirs && snapshot.dirs.agentDir && (
        <CapabilityTemplateDialog
          kind={aiCreateKind}
          dirs={snapshot.dirs}
          onClose={() => setAiCreateKind(null)}
          onToast={onToast}
          onStartTaskWithPrompt={onStartTaskWithPrompt}
        />
      )}

      {conflict && (
        <div className="modal-overlay" onMouseDown={(event) => event.target === event.currentTarget && setConflict(null)}>
          <div className="dialog-card dialog-small">
            <div className="dialog-head">
              <div className="dialog-title">{conflict.title}</div>
            </div>
            <div className="dialog-message">{conflict.message}</div>
            <div className="dialog-actions">
              <button type="button" className="ghost-btn" onClick={() => setConflict(null)}>
                {t("取消")}</button>
              <button
                type="button"
                className="primary-btn"
                onClick={() => {
                  const retry = conflict.retry;
                  setConflict(null);
                  void retry().catch((err) => handleFailure(err, undefined, t("操作失败")));
                }}
              >
                {t("覆盖")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
