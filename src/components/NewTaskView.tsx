import {
  useCallback,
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
  BookOpen,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Cpu,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitFork,
  Info,
  LayoutGrid,
  Link2,
  Loader2,
  Mic,
  MoreHorizontal,
  PanelRight,
  Paperclip,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  AgentAssets,
  ApprovalMode,
  GitBranchInfo,
  GitDirtyAction,
  GitDirtyFile,
  GitInfo,
  ImageContentInput,
  KernelModel,
  KernelState,
  ModelPickerResult,
  NewTaskGitOptions,
  NewTaskTextFile,
  PickerRow,
  Settings as SettingsType,
  SlashCommand,
  Toast,
} from "../types";
import { getSuggestions, QUICK_CATEGORIES } from "../lib/newTaskData";
import { isRecord } from "../lib/messages";
import { groupLabel, normalizePath } from "../lib/workspaces";
import { ModelPicker } from "./ModelPicker";
import { PermissionControl } from "./PermissionControl";
import { PiMascot } from "./PiMascot";
import { BranchSwitchDialog } from "./BranchSwitchDialog";
import { WorktreeCleanupDialog } from "./WorktreeCleanupDialog";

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
  onOpenCreateGroup: () => void;
  onToggleAsk: (enabled: boolean) => void;
  onChangeApproval: (mode: ApprovalMode) => Promise<void> | void;
  onSend: (
    text: string,
    images: ImageContentInput[],
    files: NewTaskTextFile[],
    gitOptions?: NewTaskGitOptions,
  ) => Promise<boolean>;
  onSelectModel: (row: PickerRow) => Promise<void>;
  queryModels: () => Promise<ModelPickerResult>;
  onOpenSettings: (section?: string) => void;
  onOpenLibrary: () => void;
  onOpenSkillsView: () => void;
  onToggleInspector: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onRefreshSessions: () => void | Promise<void>;
}

interface Attachment {
  key: string;
  kind: "image" | "text";
  name: string;
  mimeType?: string;
  data?: string;
  content?: string;
}

const TAG_COLORS = ["#3F6AD8", "#3D8F5B", "#C26A3D", "#7A5AC8", "#B8506A", "#2F8F9D", "#8A6D3B"];

function tagColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return TAG_COLORS[Math.abs(hash) % TAG_COLORS.length];
}

function branchDisplayName(branch: GitBranchInfo): string {
  if (branch.type === "local") return branch.name;
  const slash = branch.name.indexOf("/");
  return slash >= 0 ? branch.name.slice(slash + 1) : branch.name;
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
  onOpenCreateGroup,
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
  onRefreshSessions,
}: NewTaskViewProps) {
  const [categoryPage, setCategoryPage] = useState(0);
  const [focused, setFocused] = useState(false);
  const [openPopup, setOpenPopup] = useState<"none" | "plus" | "model">("none");
  const [plusSub, setPlusSub] = useState<"none" | "files" | "mode" | "experts" | "skills" | "connectors">("none");
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupQuery, setGroupQuery] = useState("");
  const [skillQuery, setSkillQuery] = useState("");
  const [expertQuery, setExpertQuery] = useState("");
  const [connectorQuery, setConnectorQuery] = useState("");
  const [branchOpen, setBranchOpen] = useState(false);
  const [branchQuery, setBranchQuery] = useState("");
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null);
  const [gitLoading, setGitLoading] = useState(false);
  const [gitFetching, setGitFetching] = useState(false);
  const [switchingBranch, setSwitchingBranch] = useState(false);
  const [selectedBranch, setSelectedBranch] = useState<GitBranchInfo | null>(null);
  const [useWorktree, setUseWorktree] = useState(false);
  const [dirtySwitch, setDirtySwitch] = useState<{
    target: GitBranchInfo;
    targetLabel: string;
    files: GitDirtyFile[];
  } | null>(null);
  const [dirtyBusy, setDirtyBusy] = useState(false);
  const [worktreeCleanupOpen, setWorktreeCleanupOpen] = useState(false);
  const [worktreeMenuOpen, setWorktreeMenuOpen] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [sending, setSending] = useState(false);
  const [refreshSpin, setRefreshSpin] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const branchRef = useRef<HTMLDivElement>(null);
  const plusRef = useRef<HTMLDivElement>(null);
  const attachSeq = useRef(0);

  const suggestions = useMemo(() => getSuggestions(selectedCategory, categoryPage), [selectedCategory, categoryPage]);
  const hideSuggestions = focused && input.trim().length > 0;
  const workspaces = settings?.workspaces ?? [];
  const filteredWorkspaces = useMemo(() => {
    const q = groupQuery.trim().toLowerCase();
    if (!q) return workspaces;
    return workspaces.filter(
      (w) => groupLabel(settings, w).toLowerCase().includes(q) || w.toLowerCase().includes(q),
    );
  }, [settings, workspaces, groupQuery]);

  const skillCommands = useMemo(() => {
    const q = skillQuery.trim().toLowerCase();
    const list = commands.filter((c) => c.source === "skill" || c.source === "custom" || c.source === "extension" || c.source === "mcp_prompt");
    const base = list.length > 0 ? list : commands;
    if (!q) return base.slice(0, 40);
    return base
      .filter((c) => c.name.toLowerCase().includes(q) || (c.description ?? "").toLowerCase().includes(q))
      .slice(0, 40);
  }, [commands, skillQuery]);

  const filteredAgents = useMemo(() => {
    const list = assets?.agents ?? [];
    const q = expertQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((a) => a.name.toLowerCase().includes(q) || (a.description ?? "").toLowerCase().includes(q));
  }, [assets?.agents, expertQuery]);

  const filteredConnectors = useMemo(() => {
    const list = assets?.mcpServers ?? [];
    const q = connectorQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => c.name.toLowerCase().includes(q) || (c.detail ?? "").toLowerCase().includes(q));
  }, [assets?.mcpServers, connectorQuery]);

  const branchRows = useMemo(() => {
    const available = (gitInfo?.branches ?? []).filter((branch) => {
      const display = branchDisplayName(branch);
      return !display.startsWith("workbuddy/") && !branch.inWorktree;
    });
    const remoteCounts = new Map<string, number>();
    for (const branch of available) {
      if (branch.type !== "remote") continue;
      const key = branchDisplayName(branch);
      remoteCounts.set(key, (remoteCounts.get(key) ?? 0) + 1);
    }
    const filter = branchQuery.trim().toLowerCase();
    const rows = available
      .map((branch) => ({
        branch,
        label:
          branch.type === "remote" && (remoteCounts.get(branchDisplayName(branch)) ?? 0) > 1
            ? branch.name
            : branchDisplayName(branch),
      }))
      .filter(
        ({ branch, label }) =>
          !filter || branch.name.toLowerCase().includes(filter) || label.toLowerCase().includes(filter),
      );
    return {
      local: rows.filter((row) => row.branch.type === "local"),
      remote: rows.filter((row) => row.branch.type === "remote"),
    };
  }, [gitInfo, branchQuery]);

  const currentLocalRef = gitInfo?.currentBranch ? `refs/heads/${gitInfo.currentBranch}` : undefined;
  const baseBranchRef = selectedBranch?.ref ?? currentLocalRef;
  const effectiveBranchRef = useWorktree ? baseBranchRef : undefined;
  const effectiveBranchLabel = selectedBranch ? branchDisplayName(selectedBranch) : gitInfo?.currentBranch ?? "";
  const canUseWorktree = !!gitInfo?.isGit && !!baseBranchRef;
  const branchChipLabel = gitLoading
    ? "读取分支…"
    : gitInfo?.isGit
      ? switchingBranch
        ? "切换中…"
        : selectedBranch
          ? branchDisplayName(selectedBranch)
          : gitInfo.currentBranch || "选择分支"
      : gitInfo
        ? "非 Git 仓库"
        : "选择分支";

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
    let canceled = false;
    setGitInfo(null);
    setSelectedBranch(null);
    setUseWorktree(false);
    setBranchOpen(false);
    setBranchQuery("");
    setGitFetching(false);
    setSwitchingBranch(false);
    setDirtySwitch(null);
    setDirtyBusy(false);
    setWorktreeMenuOpen(false);
    setWorktreeCleanupOpen(false);
    if (!workspace) {
      setGitLoading(false);
      return;
    }
    setGitLoading(true);
    void api
      .gitInfo(workspace)
      .then((res) => {
        if (canceled) return;
        if (res.ok) setGitInfo(res.data);
        else {
          setGitInfo({ isGit: false, branches: [] });
          onToast("error", res.error, "读取 Git 分支失败");
        }
      })
      .catch((err) => {
        if (canceled) return;
        setGitInfo({ isGit: false, branches: [] });
        onToast("error", err instanceof Error ? err.message : String(err), "读取 Git 分支失败");
      })
      .finally(() => {
        if (!canceled) setGitLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [workspace, onToast]);

  useEffect(() => {
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (groupOpen && !groupRef.current?.contains(target)) setGroupOpen(false);
      if (branchOpen && !branchRef.current?.contains(target)) setBranchOpen(false);
      if (openPopup === "plus" && !plusRef.current?.contains(target)) {
        setOpenPopup("none");
        setPlusSub("none");
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (openPopup !== "none") {
        setOpenPopup("none");
        setPlusSub("none");
      }
      if (groupOpen) setGroupOpen(false);
      if (branchOpen) setBranchOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [groupOpen, branchOpen, openPopup]);

  const addAttachment = (item: Omit<Attachment, "key">) => {
    const key = `att-${++attachSeq.current}`;
    setAttachments((prev) => [...prev, { ...item, key }].slice(0, 6));
  };

  const pickFiles = useCallback(async () => {
    setOpenPopup("none");
    setPlusSub("none");
    try {
      const result = await unwrap(api.pickFiles());
      for (const item of result.items) {
        if (item.kind === "image" && item.data) {
          addAttachment({ kind: "image", name: item.name, mimeType: item.mimeType ?? "image/png", data: item.data });
        } else if (item.kind === "text" && typeof item.content === "string") {
          addAttachment({ kind: "text", name: item.name, content: item.content });
        }
      }
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "添加文件失败");
    }
  }, [onToast]);

  const captureScreen = useCallback(async () => {
    setOpenPopup("none");
    setPlusSub("none");
    try {
      const shot = await unwrap(api.captureScreen());
      addAttachment({ kind: "image", name: shot.name, mimeType: shot.mimeType, data: shot.data });
      onToast("success", "已截取当前屏幕并添加到输入框");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "截图失败");
    }
  }, [onToast]);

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
    const hasImages = attachments.some((a) => a.kind === "image" && a.data);
    if (!text && !hasImages) return;
    setSending(true);
    const images: ImageContentInput[] = attachments
      .filter((a) => a.kind === "image" && a.data)
      .map((a) => ({ type: "image", data: a.data as string, mimeType: a.mimeType || "image/png" }));
    const files: NewTaskTextFile[] = attachments
      .filter((a) => a.kind === "text" && typeof a.content === "string")
      .map((a) => ({ name: a.name, content: a.content as string }));
    let gitOptions: NewTaskGitOptions | undefined;
    if (useWorktree) {
      if (!effectiveBranchRef) {
        onToast("warning", "请选择 Worktree 的基础分支");
        return;
      }
      gitOptions = { useWorktree: true, baseBranch: effectiveBranchRef };
    }
    try {
      const ok = await onSend(text, images, files, gitOptions);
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

  const closePlus = () => {
    setOpenPopup("none");
    setPlusSub("none");
  };

  const selectGroup = (ws: string | null) => {
    onSelectWorkspace(ws);
    setGroupOpen(false);
    setGroupQuery("");
  };

  const toggleBranchMenu = () => {
    if (!gitInfo?.isGit || switchingBranch) return;
    const next = !branchOpen;
    setBranchOpen(next);
    setBranchQuery("");
    setWorktreeMenuOpen(false);
    if (next && workspace) {
      void api
        .gitInfo(workspace)
        .then((res) => {
          if (res.ok) setGitInfo(res.data);
        })
        .catch(() => undefined);
    }
  };

  const selectBranch = async (branch: GitBranchInfo) => {
    if (useWorktree) {
      setSelectedBranch(branch);
      setBranchOpen(false);
      setBranchQuery("");
      return;
    }
    if (branch.isCurrent) {
      setBranchOpen(false);
      setBranchQuery("");
      return;
    }
    if (!workspace || !gitInfo?.isGit || switchingBranch) return;
    setSwitchingBranch(true);
    try {
      const dirty = await unwrap(api.gitDirtyInfo(workspace));
      if (dirty.isGit && dirty.files.length > 0) {
        setDirtySwitch({ target: branch, targetLabel: branchDisplayName(branch), files: dirty.files });
        setBranchOpen(false);
        setBranchQuery("");
        return;
      }
      const info = await unwrap(api.gitCheckout(workspace, branch.name, branch.type, { policy: "abort" }));
      setGitInfo(info);
      setSelectedBranch(null);
      setBranchOpen(false);
      setBranchQuery("");
      onToast("success", `已切换到分支 ${branchDisplayName(branch)}`);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "切换分支失败");
    } finally {
      setSwitchingBranch(false);
    }
  };

  const confirmDirtySwitch = async (action: GitDirtyAction) => {
    if (!dirtySwitch || dirtyBusy || !workspace) return;
    setDirtyBusy(true);
    try {
      const info = await unwrap(
        api.gitCheckout(workspace, dirtySwitch.target.name, dirtySwitch.target.type, action),
      );
      setGitInfo(info);
      setSelectedBranch(null);
      onToast("success", `已切换到分支 ${dirtySwitch.targetLabel}`);
      setDirtySwitch(null);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "切换分支失败");
    } finally {
      setDirtyBusy(false);
    }
  };

  const toggleWorktree = () => {
    if (!canUseWorktree) return;
    setUseWorktree((prev) => {
      const next = !prev;
      if (!next) setSelectedBranch(null);
      return next;
    });
  };

  const fetchBranches = async () => {
    if (!workspace || !gitInfo?.isGit || gitFetching) return;
    setGitFetching(true);
    try {
      const info = await unwrap(api.gitFetchBranches(workspace));
      setGitInfo(info);
      onToast("success", "分支列表已更新");
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), "拉取分支失败");
    } finally {
      setGitFetching(false);
    }
  };

  const openSkillsDir = async () => {
    closePlus();
    try {
      await unwrap(api.openAgentSubdir("skills"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const openAgentsDir = async () => {
    closePlus();
    try {
      await unwrap(api.openAgentSubdir("agents"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const activeWorkspaceLabel = workspace ? groupLabel(settings, workspace) : "选择分组";
  const canSend =
    (input.trim().length > 0 || attachments.some((a) => a.kind === "image" && a.data)) && !switchingBranch;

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

                {sending && useWorktree && (
                  <div className="nt-worktree-progress">
                    <Loader2 size={14} className="spin" /> 正在创建独立工作区…
                  </div>
                )}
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
                          <div className="nt-plus-wrap" ref={plusRef}>
                            <button
                              type="button"
                              className={`nt-icon-btn ${openPopup === "plus" ? "is-active" : ""}`}
                              title="可添加文件、专家、技能、连接器"
                              onClick={() => {
                                if (openPopup === "plus") closePlus();
                                else {
                                  setOpenPopup("plus");
                                  setPlusSub("none");
                                }
                              }}
                            >
                              {openPopup === "plus" ? <X size={18} /> : <Plus size={18} />}
                            </button>

                            {openPopup === "plus" && (
                              <div className="nt-plus-menu">
                                <div className="nt-menu-rowwrap">
                                  <button
                                    type="button"
                                    className={`nt-menu-row ${plusSub === "files" ? "is-active" : ""}`}
                                    onClick={() => setPlusSub("files")}
                                    onMouseEnter={() => setPlusSub("files")}
                                  >
                                    <Paperclip size={16} />
                                    <span className="nt-menu-row-label">添加文件</span>
                                    <ChevronRight size={14} className="nt-menu-arrow" />
                                  </button>
                                  {plusSub === "files" && (
                                    <div className="nt-submenu nt-submenu-files">
                                      <button type="button" className="nt-menu-row" onClick={() => void pickFiles()}>
                                        <Upload size={15} />
                                        <span className="nt-menu-row-label">本地文件</span>
                                      </button>
                                      <button
                                        type="button"
                                        className="nt-menu-row"
                                        onClick={() => {
                                          closePlus();
                                          onOpenLibrary();
                                        }}
                                      >
                                        <BookOpen size={15} />
                                        <span className="nt-menu-row-label">资料库</span>
                                      </button>
                                      <div className="nt-menu-divider" />
                                      <button
                                        type="button"
                                        className="nt-menu-row"
                                        onClick={() => setPlusSub("skills")}
                                        onMouseEnter={() => setPlusSub("skills")}
                                      >
                                        <Sparkles size={15} />
                                        <span className="nt-menu-row-label">技能</span>
                                        <ChevronRight size={14} className="nt-menu-arrow" />
                                      </button>
                                      <button
                                        type="button"
                                        className="nt-menu-row"
                                        onClick={() => setPlusSub("connectors")}
                                        onMouseEnter={() => setPlusSub("connectors")}
                                      >
                                        <Link2 size={15} />
                                        <span className="nt-menu-row-label">连接器</span>
                                        <ChevronRight size={14} className="nt-menu-arrow" />
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <button type="button" className="nt-menu-row" onClick={() => void captureScreen()}>
                                  <Scissors size={16} />
                                  <span className="nt-menu-row-label">截图提问</span>
                                </button>

                                <div className="nt-menu-divider" />

                                <div className="nt-menu-rowwrap">
                                  <button
                                    type="button"
                                    className={`nt-menu-row ${plusSub === "mode" ? "is-active" : ""}`}
                                    onClick={() => setPlusSub("mode")}
                                    onMouseEnter={() => setPlusSub("mode")}
                                  >
                                    <LayoutGrid size={16} />
                                    <span className="nt-menu-row-label">模式</span>
                                    <ChevronRight size={14} className="nt-menu-arrow" />
                                  </button>
                                  {plusSub === "mode" && (
                                    <div className="nt-submenu nt-submenu-mode">
                                      <div className="nt-mode-desc">
                                        {askMode
                                          ? "当前为问答模式，适合问问题，找思路，无法做执行。"
                                          : "当前为默认模式，可高效执行并完成任务。"}
                                      </div>
                                      <div className="nt-menu-divider" />
                                      <div className="nt-mode-row">
                                        <span className="nt-mode-label">
                                          仅问答 <em>Ask</em>
                                        </span>
                                        <button
                                          type="button"
                                          role="switch"
                                          aria-checked={askMode}
                                          className={`nt-switch ${askMode ? "is-on" : ""}`}
                                          onClick={() => onToggleAsk(!askMode)}
                                        >
                                          <span className="nt-switch-knob" />
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="nt-menu-rowwrap">
                                  <button
                                    type="button"
                                    className={`nt-menu-row ${plusSub === "experts" ? "is-active" : ""}`}
                                    onClick={() => setPlusSub("experts")}
                                    onMouseEnter={() => setPlusSub("experts")}
                                  >
                                    <Bot size={16} />
                                    <span className="nt-menu-row-label">专家</span>
                                    <ChevronRight size={14} className="nt-menu-arrow" />
                                  </button>
                                  {plusSub === "experts" && (
                                    <div className="nt-submenu nt-submenu-experts">
                                      <div className="nt-sub-search">
                                        <Search size={14} />
                                        <input
                                          autoFocus
                                          value={expertQuery}
                                          placeholder="搜索专家"
                                          onChange={(e) => setExpertQuery(e.target.value)}
                                        />
                                      </div>
                                      <div className="nt-sub-list">
                                        {filteredAgents.map((agent) => (
                                          <button
                                            type="button"
                                            key={agent.name}
                                            className="nt-sub-row"
                                            title={agent.description || agent.name}
                                            onClick={() => {
                                              onInputChange(`请使用「${agent.name}」专家来完成以下任务：\n`);
                                              closePlus();
                                              requestAnimationFrame(() => textareaRef.current?.focus());
                                            }}
                                          >
                                            <span className="nt-sub-icon" style={{ background: tagColor(agent.name) }}>
                                              {agent.name.slice(0, 1).toUpperCase()}
                                            </span>
                                            <span className="nt-sub-name">{agent.name}</span>
                                          </button>
                                        ))}
                                        {filteredAgents.length === 0 && (
                                          <div className="nt-sub-empty">
                                            {expertQuery ? "未找到专家" : "暂无可用专家"}
                                          </div>
                                        )}
                                      </div>
                                      <div className="nt-sub-foot">
                                        <button type="button" className="nt-menu-row" onClick={() => void openAgentsDir()}>
                                          <FolderOpen size={15} />
                                          <span className="nt-menu-row-label">管理专家</span>
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="nt-menu-rowwrap">
                                  <button
                                    type="button"
                                    className={`nt-menu-row ${plusSub === "skills" ? "is-active" : ""}`}
                                    onClick={() => setPlusSub("skills")}
                                    onMouseEnter={() => setPlusSub("skills")}
                                  >
                                    <Sparkles size={16} />
                                    <span className="nt-menu-row-label">技能</span>
                                    <ChevronRight size={14} className="nt-menu-arrow" />
                                  </button>
                                  {plusSub === "skills" && (
                                    <div className="nt-submenu nt-submenu-skills">
                                      <div className="nt-sub-search">
                                        <Search size={14} />
                                        <input
                                          autoFocus
                                          value={skillQuery}
                                          placeholder="搜索技能"
                                          onChange={(e) => setSkillQuery(e.target.value)}
                                        />
                                      </div>
                                      <div className="nt-sub-list">
                                        {skillCommands.map((cmd) => (
                                          <button
                                            type="button"
                                            key={cmd.name}
                                            className="nt-sub-row nt-skill-row"
                                            onClick={() => {
                                              onInputChange(`/${cmd.name} `);
                                              closePlus();
                                              requestAnimationFrame(() => textareaRef.current?.focus());
                                            }}
                                          >
                                            <span className="nt-sub-icon" style={{ background: tagColor(cmd.name) }}>
                                              {cmd.name.slice(0, 1).toUpperCase()}
                                            </span>
                                            <span className="nt-skill-text">
                                              <span className="nt-sub-name">{cmd.name.replace(/^skill:/, "")}</span>
                                              <span className="nt-sub-desc">{cmd.description || "斜杠指令"}</span>
                                            </span>
                                          </button>
                                        ))}
                                        {skillCommands.length === 0 && (
                                          <div className="nt-sub-empty">{skillQuery ? "未找到技能" : "暂无可用技能"}</div>
                                        )}
                                      </div>
                                      <div className="nt-sub-foot">
                                        <button type="button" className="nt-menu-row" onClick={() => void openSkillsDir()}>
                                          <Upload size={15} />
                                          <span className="nt-menu-row-label">从本地添加技能</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="nt-menu-row"
                                          onClick={() => {
                                            closePlus();
                                            onOpenSkillsView();
                                          }}
                                        >
                                          <Settings size={15} />
                                          <span className="nt-menu-row-label">管理技能</span>
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <div className="nt-menu-rowwrap">
                                  <button
                                    type="button"
                                    className={`nt-menu-row ${plusSub === "connectors" ? "is-active" : ""}`}
                                    onClick={() => setPlusSub("connectors")}
                                    onMouseEnter={() => setPlusSub("connectors")}
                                  >
                                    <Link2 size={16} />
                                    <span className="nt-menu-row-label">连接器</span>
                                    <ChevronRight size={14} className="nt-menu-arrow" />
                                  </button>
                                  {plusSub === "connectors" && (
                                    <div className="nt-submenu nt-submenu-connectors">
                                      <div className="nt-sub-search">
                                        <Search size={14} />
                                        <input
                                          autoFocus
                                          value={connectorQuery}
                                          placeholder="搜索连接器"
                                          onChange={(e) => setConnectorQuery(e.target.value)}
                                        />
                                      </div>
                                      <div className="nt-sub-list">
                                        {filteredConnectors.map((server) => (
                                          <div className="nt-sub-row nt-connector-row" key={server.name}>
                                            <span className="nt-sub-icon" style={{ background: "#5E6F64" }}>
                                              <Link2 size={13} />
                                            </span>
                                            <span className="nt-skill-text">
                                              <span className="nt-sub-name">{server.name}</span>
                                              {server.detail && <span className="nt-sub-desc">{server.detail}</span>}
                                            </span>
                                            <button
                                              type="button"
                                              role="switch"
                                              aria-checked={true}
                                              className="nt-switch is-on"
                                              title="MCP 连接器在 mcp.json 中管理"
                                              onClick={() => onToast("info", "MCP 连接器请在 agent 目录的 mcp.json 中配置，重启内核后生效")}
                                            >
                                              <span className="nt-switch-knob" />
                                            </button>
                                          </div>
                                        ))}
                                        {filteredConnectors.length === 0 && (
                                          <div className="nt-sub-empty">
                                            {connectorQuery ? "未找到连接器" : "暂无可用连接器"}
                                          </div>
                                        )}
                                      </div>
                                      <div className="nt-sub-foot">
                                        <button
                                          type="button"
                                          className="nt-menu-row"
                                          onClick={() => {
                                            closePlus();
                                            onOpenSkillsView();
                                          }}
                                        >
                                          <Settings size={15} />
                                          <span className="nt-menu-row-label">管理连接器</span>
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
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
                            className={`nt-model-chip ${openPopup === "model" ? "is-open" : ""}`}
                            title="切换模型"
                            onClick={() => {
                              closePlus();
                              setOpenPopup(openPopup === "model" ? "none" : "model");
                            }}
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
                                  <span className="nt-group-name">{groupLabel(settings, ws)}</span>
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
                                onOpenCreateGroup();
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
                      <div className="branch-control" ref={branchRef}>
                        <button
                          type="button"
                          className={`nt-foot-btn nt-branch-btn ${gitInfo?.isGit ? "is-selected" : ""}`}
                          disabled={!gitInfo?.isGit || switchingBranch}
                          title={
                            gitLoading
                              ? "正在读取分支"
                              : !gitInfo
                                ? "选择分支"
                                : !gitInfo.isGit
                                  ? "当前分组不是 Git 仓库"
                                  : useWorktree
                                    ? `本次使用 Worktree（基础分支：${effectiveBranchLabel || "当前分支"}）`
                                    : "切换分支"
                          }
                          onClick={toggleBranchMenu}
                        >
                          <GitBranch size={15} />
                          <span>{branchChipLabel}</span>
                          {gitInfo?.isGit && <ChevronDown size={13} />}
                        </button>
                        {branchOpen && gitInfo?.isGit && (
                          <div className="nt-branch-popup">
                            <div className="nt-branch-search">
                              <Search size={14} />
                              <input
                                autoFocus
                                value={branchQuery}
                                placeholder="搜索分支"
                                onChange={(event) => setBranchQuery(event.target.value)}
                              />
                            </div>
                            {useWorktree && (
                              <div className="nt-branch-base-hint">
                                <span>基础分支</span>
                                <strong title={effectiveBranchLabel}>{effectiveBranchLabel || "未选择"}</strong>
                              </div>
                            )}
                            <div className="nt-branch-list">
                              {branchRows.local.length > 0 && (
                                <div className="nt-branch-group-title">本地分支</div>
                              )}
                              {branchRows.local.map(({ branch, label }) => {
                                const checked = useWorktree ? branch.ref === effectiveBranchRef : !!branch.isCurrent;
                                return (
                                  <button
                                    type="button"
                                    key={branch.ref}
                                    className={`nt-branch-item${checked ? " is-selected" : ""}`}
                                    title={branch.name}
                                    onClick={() => void selectBranch(branch)}
                                  >
                                    <GitBranch size={15} />
                                    <span className="nt-branch-name">{label}</span>
                                    {checked && <Check size={14} />}
                                  </button>
                                );
                              })}
                              {branchRows.remote.length > 0 && (
                                <div className="nt-branch-group-title">远程分支</div>
                              )}
                              {branchRows.remote.map(({ branch, label }) => {
                                const checked = useWorktree ? branch.ref === effectiveBranchRef : false;
                                return (
                                  <button
                                    type="button"
                                    key={branch.ref}
                                    className={`nt-branch-item${checked ? " is-selected" : ""}`}
                                    title={branch.name}
                                    onClick={() => void selectBranch(branch)}
                                  >
                                    <GitBranch size={15} />
                                    <span className="nt-branch-name">{label}</span>
                                    {checked && <Check size={14} />}
                                  </button>
                                );
                              })}
                              {branchRows.local.length === 0 && branchRows.remote.length === 0 && (
                                <div className="nt-sub-empty">{branchQuery.trim() ? "未找到分支" : "暂无可用分支"}</div>
                              )}
                            </div>
                            <div className="nt-branch-divider" />
                            <button
                              type="button"
                              className="nt-branch-fetch"
                              disabled={gitFetching}
                              onClick={() => void fetchBranches()}
                            >
                              <RefreshCw size={14} className={gitFetching ? "spin" : ""} />
                              <span>{gitFetching ? "拉取中…" : "拉取更新"}</span>
                            </button>
                            <div className="nt-branch-divider" />
                            <div className="nt-branch-worktree-head">
                              <span>
                                Worktree
                                {(gitInfo.worktreeCount ?? 0) > 0 ? ` (${gitInfo.worktreeCount})` : ""}
                              </span>
                              <button
                                type="button"
                                className="nt-worktree-more"
                                title="Worktree 操作"
                                aria-label="Worktree 操作"
                                aria-expanded={worktreeMenuOpen}
                                onClick={() => setWorktreeMenuOpen((prev) => !prev)}
                              >
                                <MoreHorizontal size={15} />
                              </button>
                              {worktreeMenuOpen && (
                                <div className="nt-worktree-menu">
                                  <button
                                    type="button"
                                    className="nt-worktree-menu-item"
                                    disabled={(gitInfo.worktreeCount ?? 0) === 0}
                                    onClick={() => {
                                      setWorktreeMenuOpen(false);
                                      setBranchOpen(false);
                                      setBranchQuery("");
                                      setWorktreeCleanupOpen(true);
                                    }}
                                  >
                                    <Trash2 size={14} />
                                    <span>清理 Worktree</span>
                                    <em>{gitInfo.worktreeCount ?? 0}</em>
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className="nt-branch-worktree-row">
                              <span className="nt-worktree-icon">
                                <GitFork size={15} />
                              </span>
                              <label className="nt-worktree-label" htmlFor="nt-worktree-toggle">
                                本次使用 Worktree
                              </label>
                              <span
                                className="nt-worktree-info"
                                title="启用后，PiBuddy 会基于所选分支为任务创建独立工作区，避免直接修改原工作目录中的文件。"
                              >
                                <Info size={14} />
                              </span>
                              <button
                                id="nt-worktree-toggle"
                                type="button"
                                role="switch"
                                aria-checked={useWorktree}
                                aria-label="本次使用 Worktree"
                                disabled={!canUseWorktree}
                                className={`nt-switch nt-worktree-switch${useWorktree ? " is-on" : ""}`}
                                onClick={toggleWorktree}
                              >
                                <span className="nt-switch-knob" />
                              </button>
                            </div>
                            {useWorktree && (
                              <div className="nt-branch-worktree-hint">
                                将基于 {effectiveBranchLabel || "当前分支"} 创建独立工作目录
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                      <PermissionControl approvalMode={approvalMode} onChange={onChangeApproval} onToast={onToast} />
                    </div>
                  </div>

                  {openPopup === "model" && (
                    <ModelPicker
                      className="mp-home"
                      currentModel={currentModel}
                      currentModelId={settings?.defaultModel}
                      customProviderIds={settings?.providers.map((p) => p.id) ?? []}
                      queryModels={queryModels}
                      onSelect={onSelectModel}
                      onOpenSettings={() => onOpenSettings("models")}
                      onClose={() => setOpenPopup("none")}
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

      {dirtySwitch && (
        <BranchSwitchDialog
          key={`${dirtySwitch.target.ref}:${dirtySwitch.files.map((file) => file.path).join("|")}`}
          currentBranch={gitInfo?.currentBranch ?? "当前分支"}
          target={dirtySwitch.target}
          targetLabel={dirtySwitch.targetLabel}
          files={dirtySwitch.files}
          busy={dirtyBusy}
          onCancel={() => {
            if (!dirtyBusy) setDirtySwitch(null);
          }}
          onConfirm={(action) => void confirmDirtySwitch(action)}
        />
      )}

      {workspace && worktreeCleanupOpen && (
        <WorktreeCleanupDialog
          workspace={workspace}
          worktreeCount={gitInfo?.worktreeCount ?? 0}
          onClose={() => setWorktreeCleanupOpen(false)}
          onCompleted={() => {
            void api
              .gitInfo(workspace)
              .then((res) => {
                if (res.ok) setGitInfo(res.data);
              })
              .catch(() => undefined);
            void onRefreshSessions();
          }}
          onToast={onToast}
        />
      )}
    </div>
  );
}
