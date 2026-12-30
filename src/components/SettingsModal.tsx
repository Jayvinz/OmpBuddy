import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Brain,
  Braces,
  Cpu,
  ExternalLink,
  FileText,
  FolderOpen,
  Info,
  Layers,
  ListChecks,
  MessageSquare,
  Palette,
  Plus,
  Server,
  Settings2,
  ShieldCheck,
  Terminal,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  AppInfo,
  ApprovalMode,
  CustomProvider,
  OmpSettingChange,
  OmpSettingsSnapshot,
  Settings,
  Toast,
} from "../types";
import { Logo } from "./Logo";
import { OMP_TABS, OmpSettingsPanel, type OmpTab } from "./OmpSettingsPanel";

const BASE_SECTIONS = ["general", "models", "permissions", "data", "about"] as const;

export type SettingsSection = (typeof BASE_SECTIONS)[number] | `omp:${OmpTab}`;

export function isSettingsSection(value: string): value is SettingsSection {
  if ((BASE_SECTIONS as readonly string[]).includes(value)) return true;
  return value.startsWith("omp:") && (OMP_TABS as readonly string[]).includes(value.slice(4));
}

interface SettingsModalProps {
  open: boolean;
  section: SettingsSection;
  workspace: string;
  settings: Settings | null;
  appInfo: AppInfo | null;
  onSelectSection: (section: SettingsSection) => void;
  onClose: () => void;
  onSave: (next: Settings) => Promise<void>;
  onSaveOmp: (changes: OmpSettingChange[]) => Promise<OmpSettingsSnapshot>;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onOpenPath: (target: string) => void;
}

const APPROVAL_COPY: Record<ApprovalMode, { label: string; description: string }> = {
  yolo: {
    label: "允许完全访问",
    description: "所有工具自动运行，无需逐次确认。适合可信任务与无人值守场景。",
  },
  write: {
    label: "默认权限",
    description: "读取与文件写入自动允许；命令执行、浏览器与子代理等操作会先询问。",
  },
  "always-ask": {
    label: "写入与执行前询问",
    description: "文件写入与命令执行前都会询问；读取保持自动允许。",
  },
  "always-ask-cached": {
    label: "记住授权的确认",
    description: "读取、写入与执行都会询问，并记住已批准的目录、文件与会话授权。",
  },
};

const SECTION_LIST: Array<{ id: SettingsSection; label: string; icon: ReactNode }> = [
  { id: "general", label: "通用", icon: <Settings2 size={15} /> },
  { id: "models", label: "模型与密钥", icon: <Cpu size={15} /> },
  { id: "permissions", label: "工具与权限", icon: <ShieldCheck size={15} /> },
  { id: "data", label: "数据与目录", icon: <FolderOpen size={15} /> },
  { id: "about", label: "关于", icon: <Info size={15} /> },
];

const OMP_SECTION_LIST: Array<{ id: SettingsSection; label: string; icon: ReactNode }> = [
  { id: "omp:appearance", label: "外观", icon: <Palette size={15} /> },
  { id: "omp:model", label: "模型", icon: <Cpu size={15} /> },
  { id: "omp:interaction", label: "交互", icon: <MessageSquare size={15} /> },
  { id: "omp:context", label: "上下文", icon: <Layers size={15} /> },
  { id: "omp:memory", label: "记忆", icon: <Brain size={15} /> },
  { id: "omp:files", label: "文件", icon: <FileText size={15} /> },
  { id: "omp:shell", label: "终端", icon: <Terminal size={15} /> },
  { id: "omp:tools", label: "工具", icon: <Wrench size={15} /> },
  { id: "omp:tasks", label: "任务", icon: <ListChecks size={15} /> },
  { id: "omp:providers", label: "服务商", icon: <Server size={15} /> },
  { id: "omp:advanced", label: "高级键", icon: <Braces size={15} /> },
];

function envToText(env: Record<string, string>): string {
  return Object.entries(env)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");
}

function textToEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && value) env[key] = value;
  }
  return env;
}

interface ProviderDraft {
  id: string;
  name: string;
  baseUrl: string;
  api: string;
  apiKey: string;
  modelsText: string;
}

function providersToDrafts(providers: CustomProvider[]): ProviderDraft[] {
  return providers.map((p) => ({
    id: p.id,
    name: p.name ?? "",
    baseUrl: p.baseUrl,
    api: p.api || "openai-completions",
    apiKey: p.apiKey ?? "",
    modelsText: (p.models ?? [])
      .map((m) =>
        [m.id, m.name ?? "", m.contextWindow ?? "", m.maxTokens ?? "", m.reasoning === false ? "false" : "true"]
          .join("|")
          .replace(/\|+$/, ""),
      )
      .join("\n"),
  }));
}

function draftsToProviders(drafts: ProviderDraft[]): CustomProvider[] {
  const providers: CustomProvider[] = [];
  for (const draft of drafts) {
    const id = draft.id.trim();
    const baseUrl = draft.baseUrl.trim();
    if (!id || !baseUrl) continue;
    const models = draft.modelsText
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [mId, mName, ctx, max, reasoning] = line.split("|").map((s) => s.trim());
        return {
          id: mId,
          name: mName || mId,
          reasoning: reasoning ? reasoning.toLowerCase() !== "false" : true,
          contextWindow: Number(ctx) > 0 ? Number(ctx) : 128000,
          maxTokens: Number(max) > 0 ? Number(max) : 16384,
        };
      })
      .filter((m) => m.id);
    providers.push({
      id,
      name: draft.name.trim() || id,
      baseUrl,
      api: draft.api || "openai-completions",
      apiKey: draft.apiKey.trim() || undefined,
      models,
    });
  }
  return providers;
}

export function SettingsModal({
  open,
  section,
  workspace,
  settings,
  appInfo,
  onSelectSection,
  onClose,
  onSave,
  onSaveOmp,
  onToast,
  onOpenPath,
}: SettingsModalProps) {
  const [draft, setDraft] = useState<Settings | null>(null);
  const [envText, setEnvText] = useState("");
  const [providerDrafts, setProviderDrafts] = useState<ProviderDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [ompSnapshot, setOmpSnapshot] = useState<OmpSettingsSnapshot | null>(null);
  const [ompLoading, setOmpLoading] = useState(false);
  const [ompError, setOmpError] = useState("");
  const [ompChanges, setOmpChanges] = useState<Record<string, OmpSettingChange>>({});
  const [ompReload, setOmpReload] = useState(0);
  const isOmpSection = section.startsWith("omp:");

  useEffect(() => {
    if (!open || !settings) return;
    setDraft({ ...settings, providers: [...settings.providers], env: { ...settings.env } });
    setEnvText(envToText(settings.env));
    setProviderDrafts(providersToDrafts(settings.providers));
  }, [open, settings]);

  useEffect(() => {
    if (!open) {
      setOmpChanges({});
      setOmpError("");
      return;
    }
    if (!isOmpSection) return;
    let canceled = false;
    setOmpLoading(true);
    setOmpError("");
    unwrap(api.listOmpSettings(workspace))
      .then((snapshot) => {
        if (!canceled) setOmpSnapshot(snapshot);
      })
      .catch((err) => {
        if (!canceled) setOmpError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!canceled) setOmpLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [open, isOmpSection, workspace, ompReload]);

  const workspaces = useMemo(() => draft?.workspaces ?? [], [draft]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open || !draft) return null;

  const sectionTitle =
    SECTION_LIST.find((s) => s.id === section)?.label ??
    OMP_SECTION_LIST.find((s) => s.id === section)?.label ??
    "";
  const ompPendingCount = Object.keys(ompChanges).length;
  const patchDraft = (patch: Partial<Settings>) => setDraft((prev) => (prev ? { ...prev, ...patch } : prev));
  const setOmpChange = (key: string, change: OmpSettingChange | null) =>
    setOmpChanges((prev) => {
      const next = { ...prev };
      if (change) next[key] = change;
      else delete next[key];
      return next;
    });

  const save = async () => {
    setSaving(true);
    try {
      const next: Settings = {
        ...draft,
        env: textToEnv(envText),
        providers: draftsToProviders(providerDrafts),
      };
      await onSave(next);
      const pending = Object.values(ompChanges);
      if (pending.length > 0) {
        const snapshot = await onSaveOmp(pending);
        setOmpSnapshot(snapshot);
        setOmpChanges({});
      }
      onToast("success", "设置已保存");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const updateProvider = (index: number, patch: Partial<ProviderDraft>) => {
    setProviderDrafts((prev) => prev.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  };

  const modelProviders = providerDrafts.flatMap((p) =>
    p.modelsText
      .split("\n")
      .map((l) => l.split("|")[0]?.trim())
      .filter(Boolean)
      .map((m) => `${p.id.trim()}/${m}`),
  );

  return (
    <div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="settings-modal">
        <aside className="settings-nav">
          <div className="settings-nav-title">
            <Logo size={22} /> 设置
          </div>
          {SECTION_LIST.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`settings-nav-item ${section === item.id ? "is-active" : ""}`}
              onClick={() => onSelectSection(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <div className="settings-nav-divider">omp 设置</div>
          {OMP_SECTION_LIST.map((item) => (
            <button
              type="button"
              key={item.id}
              className={`settings-nav-item ${section === item.id ? "is-active" : ""}`}
              onClick={() => onSelectSection(item.id)}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </aside>

        <div className="settings-content">
          <div className="settings-head">
            <div className="settings-title">{sectionTitle}</div>
            <button type="button" className="icon-plain" onClick={onClose}>
              <X size={18} />
            </button>
          </div>

          <div className="settings-body">
            {isOmpSection ? (
              <OmpSettingsPanel
                tab={section.slice(4)}
                snapshot={ompSnapshot}
                loading={ompLoading}
                error={ompError}
                changes={ompChanges}
                onDraft={setOmpChange}
                onRetry={() => setOmpReload((n) => n + 1)}
              />
            ) : (
              <>
            {section === "general" && (
              <>
                <div className="settings-group">
                  <div className="settings-row">
                    <div className="settings-row-label">
                      <div className="settings-label">默认工作区</div>
                      <div className="settings-desc">新建任务与会话分组默认使用的工作区目录。</div>
                    </div>
                    <select
                      className="settings-select"
                      value={draft.defaultWorkspace ?? ""}
                      onChange={(e) => patchDraft({ defaultWorkspace: e.target.value })}
                    >
                      {workspaces.map((ws) => (
                        <option key={ws} value={ws}>
                          {ws}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="settings-row">
                    <div className="settings-row-label">
                      <div className="settings-label">默认思考强度</div>
                      <div className="settings-desc">新会话启动时传给 omp 的思考等级。</div>
                    </div>
                    <select
                      className="settings-select"
                      value={draft.thinkingLevel ?? "auto"}
                      onChange={(e) => patchDraft({ thinkingLevel: e.target.value })}
                    >
                      {["auto", "off", "low", "medium", "high", "max"].map((level) => (
                        <option key={level} value={level}>
                          {level}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="settings-row">
                    <div className="settings-row-label">
                      <div className="settings-label">外观</div>
                      <div className="settings-desc">PiBuddy 当前采用 WorkBuddy 风格的浅色界面。</div>
                    </div>
                    <span className="settings-static">浅色</span>
                  </div>
                </div>
              </>
            )}

            {section === "models" && (
              <>
                <div className="settings-group">
                  <div className="settings-group-title">默认模型</div>
                  <div className="settings-row-column">
                    <input
                      className="settings-input"
                      list="pibuddy-model-options"
                      value={draft.defaultModel ?? ""}
                      placeholder="provider/model，例如 my-gateway/deepseek-v4.1-flash"
                      onChange={(e) => patchDraft({ defaultModel: e.target.value })}
                    />
                    <datalist id="pibuddy-model-options">
                      {modelProviders.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                    <div className="settings-desc">
                      保存后内核会以该模型重启。也可以留空，稍后在输入框的模型选择器里挑选。
                    </div>
                  </div>
                </div>

                <div className="settings-group">
                  <div className="settings-group-title">环境变量</div>
                  <div className="settings-row-column">
                    <textarea
                      className="settings-textarea mono"
                      rows={4}
                      value={envText}
                      placeholder={"DEEPSEEK_API_KEY=sk-...\nOPENAI_API_KEY=sk-..."}
                      onChange={(e) => setEnvText(e.target.value)}
                    />
                    <div className="settings-desc">
                      每行一个 <code>KEY=VALUE</code>，用于 omp 内置服务商的 API Key 等配置，会注入到内嵌内核进程。
                    </div>
                  </div>
                </div>

                <div className="settings-group">
                  <div className="settings-group-title settings-group-title-row">
                    <span>自定义模型服务</span>
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() =>
                        setProviderDrafts((prev) => [
                          ...prev,
                          { id: "", name: "", baseUrl: "", api: "openai-completions", apiKey: "", modelsText: "" },
                        ])
                      }
                    >
                      <Plus size={14} /> 添加服务
                    </button>
                  </div>
                  {providerDrafts.length === 0 && (
                    <div className="settings-empty">
                      还没有自定义服务。添加任意 OpenAI 兼容 / Anthropic 兼容网关后即可在内核中选用。
                    </div>
                  )}
                  {providerDrafts.map((p, index) => (
                    <div className="provider-card" key={index}>
                      <div className="provider-card-head">
                        <span className="provider-card-title">{p.id || "新的模型服务"}</span>
                        <button
                          type="button"
                          className="icon-plain"
                          title="删除服务"
                          onClick={() => setProviderDrafts((prev) => prev.filter((_, i) => i !== index))}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <div className="provider-grid">
                        <label className="field">
                          <span>服务 ID（provider）</span>
                          <input
                            className="settings-input"
                            value={p.id}
                            placeholder="my-gateway"
                            onChange={(e) => updateProvider(index, { id: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>显示名称</span>
                          <input
                            className="settings-input"
                            value={p.name}
                            placeholder="My Gateway"
                            onChange={(e) => updateProvider(index, { name: e.target.value })}
                          />
                        </label>
                        <label className="field field-wide">
                          <span>Base URL</span>
                          <input
                            className="settings-input"
                            value={p.baseUrl}
                            placeholder="https://api.example.com/v1"
                            onChange={(e) => updateProvider(index, { baseUrl: e.target.value })}
                          />
                        </label>
                        <label className="field">
                          <span>API 类型</span>
                          <select
                            className="settings-select"
                            value={p.api}
                            onChange={(e) => updateProvider(index, { api: e.target.value })}
                          >
                            <option value="openai-completions">openai-completions</option>
                            <option value="openai-responses">openai-responses</option>
                            <option value="anthropic-messages">anthropic-messages</option>
                            <option value="google-generative-ai">google-generative-ai</option>
                          </select>
                        </label>
                        <label className="field">
                          <span>API Key</span>
                          <input
                            className="settings-input"
                            type="password"
                            value={p.apiKey}
                            placeholder="留空则使用环境变量"
                            onChange={(e) => updateProvider(index, { apiKey: e.target.value })}
                          />
                        </label>
                        <label className="field field-wide">
                          <span>模型列表（每行：模型 ID | 名称 | 上下文窗口 | 最大输出 | 是否推理(true/false)）</span>
                          <textarea
                            className="settings-textarea mono"
                            rows={3}
                            value={p.modelsText}
                            placeholder={"deepseek-v4.1-flash|DeepSeek V4.1 Flash|562144|95536|true"}
                            onChange={(e) => updateProvider(index, { modelsText: e.target.value })}
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                  <div className="settings-desc">
                    保存后会写入 <code>{appInfo?.agentDir}/models.yml</code>，仅对 PiBuddy 内嵌内核生效。
                  </div>
                </div>
              </>
            )}

            {section === "permissions" && (
              <div className="settings-group">
                <div className="settings-group-title">工具审批模式</div>
                {(Object.keys(APPROVAL_COPY) as ApprovalMode[]).map((mode) => (
                  <button
                    type="button"
                    key={mode}
                    className={`permission-card ${draft.approvalMode === mode ? "is-selected" : ""}`}
                    onClick={() => patchDraft({ approvalMode: mode })}
                  >
                    <span className={`radio-dot ${draft.approvalMode === mode ? "is-on" : ""}`} />
                    <span className="permission-card-body">
                      <span className="permission-card-title">{APPROVAL_COPY[mode].label}</span>
                      <span className="permission-card-desc">{APPROVAL_COPY[mode].description}</span>
                    </span>
                  </button>
                ))}
                <div className="settings-desc">对应 omp 的 <code>--approval-mode</code>，修改后内核会自动重启。</div>
              </div>
            )}

            {section === "data" && (
              <div className="settings-group">
                <div className="settings-group-title">PiBuddy 数据目录</div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">运行变体 / Profile</div>
                    <div className="settings-desc mono break">
                      {appInfo ? `${appInfo.variant} · ${appInfo.profileName}` : "—"}
                    </div>
                  </div>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">配置文件（settings.json）</div>
                    <div className="settings-desc mono break">{appInfo?.configFile}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.userDataDir)}>
                    <FolderOpen size={14} /> 打开
                  </button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">omp 配置根目录（PI_CONFIG_ROOT）</div>
                    <div className="settings-desc mono break">{appInfo?.ompRoot}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.ompRoot)}>
                    <FolderOpen size={14} /> 打开
                  </button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">Agent 目录（PI_CODING_AGENT_DIR）</div>
                    <div className="settings-desc mono break">{appInfo?.agentDir}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.agentDir)}>
                    <FolderOpen size={14} /> 打开
                  </button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">PiBuddy 用户数据</div>
                    <div className="settings-desc mono break">{appInfo?.userDataDir}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.userDataDir)}>
                    <FolderOpen size={14} /> 打开
                  </button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">Worktree 存储目录</div>
                    <div className="settings-desc mono break">{appInfo?.worktreesDir}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.worktreesDir)}>
                    <FolderOpen size={14} /> 打开
                  </button>
                </div>
                <div className="path-row">
                  <div>
                    <div className="settings-label">默认工作区根目录</div>
                    <div className="settings-desc mono break">{appInfo?.workspaceRoot}</div>
                  </div>
                  <button type="button" className="ghost-btn" onClick={() => appInfo && onOpenPath(appInfo.workspaceRoot)}>
                    <FolderOpen size={14} /> 打开
                  </button>
                </div>
                <div className="settings-note">
                  debug 与 prod 使用独立的 profile 目录；PiBuddy 的 omp 内核使用独立的 <code>PI_CONFIG_ROOT</code> 与{" "}
                  <code>PI_CODING_AGENT_DIR</code>，不会读取或修改本机 <code>~/.omp</code> 中的 omp 安装状态。应用自身环境变量统一使用{" "}
                  <code>PB_*</code> 前缀。
                </div>
              </div>
            )}

            {section === "about" && (
              <div className="settings-group about-group">
                <Logo size={56} />
                <div className="about-title">PiBuddy</div>
                <div className="about-sub">WorkBuddy 风格的 omp 桌面版</div>
                <div className="about-table">
                  <div>
                    <span>PiBuddy 版本</span>
                    <strong>{appInfo?.version ?? "0.1.0"}</strong>
                  </div>
                  <div>
                    <span>omp 内核</span>
                    <strong>v{appInfo?.ompVersion ?? "unknown"}（源码内嵌）</strong>
                  </div>
                  <div>
                    <span>Electron</span>
                    <strong>{appInfo?.electronVersion ?? "—"}</strong>
                  </div>
                  <div>
                    <span>运行平台</span>
                    <strong>{appInfo?.platform ?? "—"}</strong>
                  </div>
                </div>
                <div className="about-links">
                  <button type="button" className="ghost-btn" onClick={() => void api.openExternal("https://github.com/can1357/oh-my-pi")}>
                    <ExternalLink size={14} /> oh-my-pi
                  </button>
                  <button type="button" className="ghost-btn" onClick={() => void api.openExternal("https://omp.sh/docs")}>
                    <ExternalLink size={14} /> omp 文档
                  </button>
                </div>
              </div>
            )}
              </>
            )}
          </div>

          {section !== "about" && (
            <div className="settings-foot">
              {ompPendingCount > 0 && <span className="settings-foot-note">omp 设置：{ompPendingCount} 项待保存</span>}
              <button type="button" className="ghost-btn" onClick={onClose}>
                取消
              </button>
              <button type="button" className="primary-btn" disabled={saving} onClick={() => void save()}>
                {saving ? "保存中…" : "保存"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
