import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Loader2,
  Mic,
  PanelRight,
  RefreshCw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type {
  AgentAssets,
  ApprovalMode,
  ImageContentInput,
  KernelModel,
  KernelState,
  ModelPickerResult,
  NewTaskTextFile,
  PickerRow,
  Settings as SettingsType,
  SlashCommand,
  Toast,
} from "../types";
import { getSuggestions, QUICK_CATEGORIES } from "../lib/newTaskData";
import { isRecord } from "../lib/messages";
import { ModelPicker } from "./ModelPicker";
import { PermissionControl } from "./PermissionControl";
import { PiMascot } from "./PiMascot";
import { PlusMenu, type InputAttachment } from "./PlusMenu";

interface NewTaskViewProps {
  settings: SettingsType | null;
  commands: SlashCommand[];
  kernelState: KernelState | null;
  approvalMode: ApprovalMode;
  currentModel?: KernelModel;
  modelLabel: string;
  workspace: string | null;
  selectedCategory: string | null;
  input: string;
  askMode: boolean;
  showInspector: boolean;
  assets: AgentAssets | null;
  onInputChange: (value: string) => void;
  onSelectCategory: (categoryId: string | null) => void;
  onSelectWorkspace: (workspace: string | null) => void;
  onPickFolder: () => Promise<void>;
  onCreateGroup: (name: string) => Promise<void>;
  onToggleAsk: (enabled: boolean) => void;
  onChangeApproval: (mode: ApprovalMode) => Promise<void> | void;
  onSend: (text: string, images: ImageContentInput[], files: NewTaskTextFile[]) => Promise<boolean>;
  onSelectModel: (row: PickerRow) => Promise<void>;
  queryModels: () => Promise<ModelPickerResult>;
  onOpenSettings: (section?: string) => void;
  onOpenLibrary: () => void;
  onOpenSkillsView: () => void;
  onToggleInspector: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

interface Attachment extends InputAttachment {
  key: string;
}

function normalizePath(p: string | undefined): string {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function baseName(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || p;
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export function NewTaskView({
  settings,
  commands,
  kernelState,
  approvalMode,
  currentModel,
  modelLabel,
  workspace,
  selectedCategory,
  input,
  askMode,
  showInspector,
  assets,
  onInputChange,
  onSelectCategory,
  onSelectWorkspace,
  onPickFolder,
  onCreateGroup,
  onToggleAsk,
  onChangeApproval,
  onSend,
  onSelectModel,
  queryModels,
  onOpenSettings,
  onOpenLibrary,
  onOpenSkillsView,
  onToggleInspector,
  onToast,
}: NewTaskViewProps) {
  const [categoryPage, setCategoryPage] = useState(0);
  const [focused, setFocused] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupQuery, setGroupQuery] = useState("");
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupBusy, setNewGroupBusy] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const [refreshSpin, setRefreshSpin] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const attachSeq = useRef(0);

  const suggestions = useMemo(() => getSuggestions(selectedCategory, categoryPage), [selectedCategory, categoryPage]);
  const hideSuggestions = focused && input.trim().length > 0;
  const workspaces = settings?.workspaces ?? [];
  const filteredWorkspaces = useMemo(() => {
    const q = groupQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter((w) => baseName(w).toLowerCase().includes(q) || w.toLowerCase().includes(q));
  }, [workspaces, groupQuery]);

  useEffect(() => {
    setCategoryPage(0);
  }, [selectedCategory]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 78), 252)}px`;
  }, [input]);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (groupOpen && !groupRef.current?.contains(target)) setGroupOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && groupOpen) setGroupOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [groupOpen]);

  const addAttachment = (item: Omit<Attachment, "key">) => {
    const key = `att-${++attachSeq.current}`;
    setAttachments((prev) => [...prev, { ...item, key }].slice(0, 6));
  };

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files.slice(0, 3)) {
      try {
        const data = await readFileBase64(file);
        addAttachment({ kind: "image", name: file.name || "粘贴的图片", mimeType: file.type || "image/png", data });
      } catch {
        onToast("error", "无法读取粘贴的图片");
      }
    }
  };

  const submit = async () => {
    if (sending) return;
    const text = input.trim();
    if (!text && attachments.length === 0) return;
    setSending(true);
    const images: ImageContentInput[] = attachments
      .filter((a) => a.kind === "image" && a.data)
      .map((a) => ({ type: "image", data: a.data as string, mimeType: a.mimeType || "image/png" }));
    const files: NewTaskTextFile[] = attachments
      .filter((a) => a.kind === "text" && typeof a.content === "string")
      .map((a) => ({ name: a.name, content: a.content as string }));
    try {
      const ok = await onSend(text, images, files);
      if (ok) setAttachments([]);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const chooseSuggestion = (prompt: string) => {
    onInputChange(prompt);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(prompt.length, prompt.length);
    });
  };

  const refreshSuggestions = () => {
    setCategoryPage((p) => p + 1);
    setRefreshSpin(true);
    window.setTimeout(() => setRefreshSpin(false), 450);
  };

  const polishPrompt = () => {
    const raw = input.trim();
    if (!raw) return;
    if (raw.includes("\n\n要求：")) {
      onToast("info", "提示词已经包含任务要求");
      return;
    }
    onInputChange(
      `${raw}\n\n要求：\n1. 先理解需求与当前上下文，必要时先阅读相关文件\n2. 给出简要计划后直接实施\n3. 完成后运行相关验证并汇报结果`,
    );
    onToast("success", "已为任务补充执行要求", "提示词整理");
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const submitNewGroup = async () => {
    const name = newGroupName.trim();
    if (!name || newGroupBusy) return;
    setNewGroupBusy(true);
    try {
      await onCreateGroup(name);
      setNewGroupOpen(false);
      setNewGroupName("");
      setGroupOpen(false);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "新建分组失败");
    } finally {
      setNewGroupBusy(false);
    }
  };

  const selectGroup = (ws: string | null) => {
    onSelectWorkspace(ws);
    setGroupOpen(false);
    setGroupQuery("");
  };

  const activeWorkspaceLabel = workspace ? baseName(workspace) : "选择分组";
  const canSend = input.trim().length > 0 || attachments.length > 0;

  return (
    <div className="new-task-shell">
      <div className="new-task-topbar">
        <button
          type="button"
          className={`header-icon-btn ${showInspector ? "is-active" : ""}`}
          title="会话信息"
          onClick={onToggleInspector}
        >
          <PanelRight size={17} />
        </button>
      </div>

      <div className="chat-main">
        <div className="new-task-scroll">
          <div className="new-task-page">
            <div className="new-task-main">
              <h1 className="new-task-title">PiBuddy，我帮你</h1>

              <div className="home-composer">
                <div className="home-chips-row">
                  <div className="home-chips-scroll" ref={chipsRef}>
                    {QUICK_CATEGORIES.map((cat) => (
                      <button
                        type="button"
                        key={cat.id}
                        className={`home-chip ${selectedCategory === cat.id ? "is-selected" : ""}`}
                        onClick={() => onSelectCategory(selectedCategory === cat.id ? null : cat.id)}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="home-chip-next"
                    title="查看更多分类"
                    onClick={() => chipsRef.current?.scrollBy({ left: 180, behavior: "smooth" })}
                  >
                    <ChevronRight size={15} />
                  </button>
                </div>

                <div className="nt-input-wrap">
                  <PiMascot />
                  <div className={`nt-input-card ${focused ? "is-focused" : ""}`}>
                    <div className="nt-input-main">
                      {attachments.length > 0 && (
                        <div className="nt-attachments">
                          {attachments.map((att) => (
                            <div className="nt-attachment" key={att.key} title={att.name}>
                              {att.kind === "image" && att.data ? (
                                <img src={`data:${att.mimeType || "image/png"};base64,${att.data}`} alt={att.name} />
                              ) : (
                                <span className="nt-attachment-file">
                                  <FileText size={14} />
                                  <span>{att.name}</span>
                                </span>
                              )}
                              <button
                                type="button"
                                className="nt-attachment-remove"
                                onClick={() => setAttachments((prev) => prev.filter((x) => x.key !== att.key))}
                              >
                                <X size={10} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      <textarea
                        ref={textareaRef}
                        className="nt-textarea"
                        value={input}
                        placeholder="今天帮你做些什么？@ 添加上下文，/调用技能与指令"
                        onChange={(e) => onInputChange(e.target.value)}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                        onKeyDown={handleKeyDown}
                        onPaste={(e) => void handlePaste(e)}
                      />
                      <div className="nt-toolbar">
                        <div className="nt-toolbar-left">
                          <PlusMenu
                            commands={commands}
                            assets={assets}
                            askMode={askMode}
                            onToggleAsk={onToggleAsk}
                            onAddAttachment={addAttachment}
                            onInsertText={(text) => {
                              onInputChange(text);
                              requestAnimationFrame(() => textareaRef.current?.focus());
                            }}
                            onOpenLibrary={onOpenLibrary}
                            onOpenSkillsView={onOpenSkillsView}
                            onToast={onToast}
                            buttonClassName="nt-icon-btn"
                          />
                        </div>

                        <div className="nt-toolbar-right">
                          {input.trim().length > 0 && (
                            <button
                              type="button"
                              className="nt-icon-btn"
                              title="整理提示词"
                              onClick={polishPrompt}
                            >
                              <Sparkles size={17} />
                            </button>
                          )}
                          <button
                            type="button"
                            className={`nt-model-chip ${modelOpen ? "is-open" : ""}`}
                            title="切换模型"
                            onClick={() => setModelOpen((v) => !v)}
                          >
                            <Cpu size={16} />
                            <span className="nt-model-label">{modelLabel}</span>
                            <ChevronDown size={13} className="nt-model-chevron" />
                          </button>
                          <button
                            type="button"
                            className="nt-icon-btn"
                            title="语音输入"
                            onClick={() => onToast("info", "omp 语音输入需要先配置 STT，可在设置中通过环境变量开启。")}
                          >
                            <Mic size={17} />
                          </button>
                          <button
                            type="button"
                            className={`nt-send-btn ${canSend ? "is-ready" : ""}`}
                            title="发送"
                            disabled={!canSend || sending}
                            onClick={() => void submit()}
                          >
                            {sending ? <Loader2 size={16} className="spin" /> : <ArrowUp size={17} />}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="nt-input-footer">
                      <div className="group-control" ref={groupRef}>
                        <button
                          type="button"
                          className={`nt-foot-btn ${workspace ? "is-selected" : ""}`}
                          onClick={() => setGroupOpen((v) => !v)}
                        >
                          <Folder size={15} />
                          <span>{activeWorkspaceLabel}</span>
                          <ChevronDown size={13} />
                        </button>
                        {groupOpen && (
                          <div className="nt-group-popup">
                            <div className="nt-group-search">
                              <Search size={14} />
                              <input
                                autoFocus
                                value={groupQuery}
                                placeholder="搜索分组"
                                onChange={(e) => setGroupQuery(e.target.value)}
                              />
                            </div>
                            <div className="nt-group-list">
                              {filteredWorkspaces.map((ws) => (
                                <button
                                  type="button"
                                  key={ws}
                                  className={`nt-group-item ${workspace && normalizePath(workspace) === normalizePath(ws) ? "is-selected" : ""}`}
                                  title={ws}
                                  onClick={() => selectGroup(ws)}
                                >
                                  <Folder size={15} />
                                  <span className="nt-group-name">{baseName(ws)}</span>
                                  {workspace && normalizePath(workspace) === normalizePath(ws) && <Check size={14} />}
                                </button>
                              ))}
                              {filteredWorkspaces.length === 0 && <div className="nt-sub-empty">未找到分组</div>}
                            </div>
                            <div className="nt-menu-divider" />
                            <button
                              type="button"
                              className="nt-group-item"
                              onClick={() => {
                                setGroupOpen(false);
                                setNewGroupName("");
                                setNewGroupOpen(true);
                              }}
                            >
                              <FolderPlus size={15} />
                              <span className="nt-group-name">新建分组</span>
                            </button>
                            <button
                              type="button"
                              className="nt-group-item"
                              onClick={() => {
                                setGroupOpen(false);
                                void onPickFolder();
                              }}
                            >
                              <FolderOpen size={15} />
                              <span className="nt-group-name">选择本地文件夹</span>
                            </button>
                          </div>
                        )}
                      </div>
                      <PermissionControl approvalMode={approvalMode} onChange={onChangeApproval} onToast={onToast} />
                    </div>
                  </div>

                  {modelOpen && (
                    <ModelPicker
                      className="mp-home"
                      currentModel={currentModel}
                      currentModelId={settings?.defaultModel}
                      customProviderIds={settings?.providers.map((p) => p.id) ?? []}
                      queryModels={queryModels}
                      onSelect={onSelectModel}
                      onOpenSettings={() => onOpenSettings("models")}
                      onClose={() => setModelOpen(false)}
                    />
                  )}
                </div>

                <div className={`home-prompt-list ${hideSuggestions ? "is-hidden" : ""}`}>
                  {suggestions.map((s) => (
                    <button
                      type="button"
                      key={s.label}
                      className="home-prompt-row"
                      onClick={() => chooseSuggestion(s.prompt)}
                    >
                      <span className="home-prompt-text">{s.label}</span>
                      <ArrowUpRight size={15} />
                    </button>
                  ))}
                  <button type="button" className="home-prompt-refresh" onClick={refreshSuggestions}>
                    <span className={`home-prompt-refresh-icon ${refreshSpin ? "is-spinning" : ""}`}>
                      <RefreshCw size={14} />
                    </span>
                    <span>换一批</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {showInspector && (
          <aside className="inspector">
            <div className="inspector-head">
              <span>会话信息</span>
              <button type="button" className="icon-plain" onClick={onToggleInspector}>
                <X size={14} />
              </button>
            </div>
            <div className="inspector-body">
              <div className="inspector-field">
                <div className="inspector-label">工作区</div>
                <div className="inspector-value" title={workspace ?? settings?.defaultWorkspace ?? ""}>
                  {workspace ?? settings?.defaultWorkspace ?? "—"}
                </div>
              </div>
              <div className="inspector-field">
                <div className="inspector-label">模型</div>
                <div className="inspector-value">{modelLabel}</div>
              </div>
              <div className="inspector-field">
                <div className="inspector-label">权限模式</div>
                <div className="inspector-value">{approvalMode === "yolo" ? "允许完全访问" : "默认权限"}</div>
              </div>
              <div className="inspector-field">
                <div className="inspector-label">模式</div>
                <div className="inspector-value">{askMode ? "仅问答 Ask（映射 omp 计划模式）" : "默认模式"}</div>
              </div>
              <div className="inspector-field">
                <div className="inspector-label">内核状态</div>
                <div className="inspector-value">{kernelState?.model ? "已就绪" : "首次发送时启动"}</div>
              </div>
            </div>
          </aside>
        )}
      </div>

      <div className="new-task-disclaimer">内容由 AI 生成，请核实重要信息</div>

      {newGroupOpen && (
        <div
          className="dialog-overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !newGroupBusy) setNewGroupOpen(false);
          }}
        >
          <div className="newgroup-card">
            <div className="newgroup-head">
              <div className="newgroup-title">新建分组</div>
              <button type="button" className="icon-plain" onClick={() => setNewGroupOpen(false)}>
                <X size={17} />
              </button>
            </div>
            <input
              className="newgroup-input"
              autoFocus
              value={newGroupName}
              placeholder="输入分组名称"
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitNewGroup();
              }}
            />
            <div className="newgroup-desc">
              分组可用于整理你的任务列表，本地会自动创建同名文件夹，让 PiBuddy 参考其中的资料并优先将产物保存到该文件夹内。
            </div>
            <div className="newgroup-actions">
              <button type="button" className="ghost-btn" onClick={() => setNewGroupOpen(false)}>
                取消
              </button>
              <button
                type="button"
                className="primary-btn primary-dark"
                disabled={!newGroupName.trim() || newGroupBusy}
                onClick={() => void submitNewGroup()}
              >
                {newGroupBusy ? "创建中…" : "保存"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
