import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type SetStateAction,
} from "react";
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GitFork,
  History,
  House,
  Info,
  Loader2,
  Menu,
  MoreHorizontal,
  PanelRightOpen,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  CapabilitySnapshot,
  ApprovalMode,
  DraftAttachment,
  GitBranchInfo,
  GitDirtyAction,
  GitDirtyFile,
  GitInfo,
  ImageContentInput,
  InputAttachment,
  KernelModel,
  KernelState,
  ModelPickerResult,
  NewTaskGitOptions,
  NewTaskTextFile,
  PickerRow,
  SessionMode,
  Settings as SettingsType,
  SlashCommand,
  Toast,
} from "../types";
import { api, unwrap } from "../bridge";
import { applyMention, type MentionSuggestion } from "../lib/fileMentions";
import { getSuggestions, QUICK_CATEGORIES } from "../lib/newTaskData";
import { insertMagicKeywordAtCaret } from "../lib/magicKeywords";
import { isRecord } from "../lib/messages";
import { parseCloneUrl, repoNameFromUrl } from "../lib/gitClone";
import {
  groupLabel,
  groupWorkspaces,
  isDefaultWorkspace,
  mentionPathForTaskDir,
  normalizePath,
  shouldGenerateTaskDir,
} from "../lib/workspaces";
import { BranchSwitchDialog } from "./BranchSwitchDialog";
import { CloneRepoDialog } from "./CloneRepoDialog";
import { ModeToggle } from "./ModeToggle";
import { ModelPicker } from "./ModelPicker";
import { ModelVendorIcon } from "./ModelVendorIcon";
import { PermissionControl } from "./PermissionControl";
import { MentionMenu, useMentionCompletion } from "./MentionMenu";
import { PlusMenu } from "./PlusMenu";
import { SessionInfoPopover } from "./SessionInfoPopover";
import { SlashMenu, useSlashCompletion } from "./SlashMenu";
import { SessionMenu } from "./SessionMenu";
import { WorktreeCleanupDialog } from "./WorktreeCleanupDialog";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/cliTerminal";

interface NewTaskViewProps {
  settings: SettingsType | null;
  commands: SlashCommand[];
  kernelState: KernelState | null;
  approvalMode: ApprovalMode;
  currentModel?: KernelModel;
  defaultModelId?: string | null;
  modelLabel: string;
  workspace: string | null;
  selectedCategory: string | null;
  input: string;
  askMode: boolean;
  mode: SessionMode;
  onModeChange: (mode: SessionMode) => void;
  modeBusy?: boolean;
  sessionMenuOpen: boolean;
  sessionInfoOpen: boolean;
  rightPanelOpen: boolean;
  onToggleRightPanel: () => void;
  capabilities: CapabilitySnapshot | null;
  attachments: DraftAttachment[];
  onAttachmentsChange: Dispatch<SetStateAction<DraftAttachment[]>>;
  onInputChange: (value: string) => void;
  onSelectCategory: (categoryId: string | null) => void;
  workspaceRoot?: string;
  onSelectWorkspace: (workspace: string | null) => void;
  onPickFolder: () => Promise<void>;
  onOpenCreateGroup: () => void;
  onCloneWorkspace: (url: string) => Promise<string>;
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
  onOpenCapabilities: (tab: "skills" | "experts" | "connectors") => void;
  onToggleSessionMenu: () => void;
  onOpenSessionInfo: () => void;
  onCloseSessionInfo: () => void;
  onOpenFileVersions?: () => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  onRefreshSessions: () => void | Promise<void>;
}

type Attachment = DraftAttachment;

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
    reader.onerror = () => reject(reader.error ?? new Error(t("读取图片失败")));
    reader.readAsDataURL(file);
  });
}

export function NewTaskView({
  settings,
  commands,
  kernelState,
  approvalMode,
  currentModel,
  defaultModelId,
  modelLabel,
  workspace,
  selectedCategory,
  input,
  askMode,
  mode,
  onModeChange,
  modeBusy,
  sessionMenuOpen,
  sessionInfoOpen,
  rightPanelOpen,
  onToggleRightPanel,
  capabilities,
  attachments,
  onAttachmentsChange,
  onInputChange,
  onSelectCategory,
  workspaceRoot,
  onSelectWorkspace,
  onPickFolder,
  onOpenCreateGroup,
  onCloneWorkspace,
  onToggleAsk,
  onChangeApproval,
  onSend,
  onSelectModel,
  queryModels,
  onOpenSettings,
  onOpenCapabilities,
  onToggleSessionMenu,
  onOpenSessionInfo,
  onCloseSessionInfo,
  onOpenFileVersions,
  onToast,
  onRefreshSessions,
}: NewTaskViewProps) {
  const cliMode = mode === "cli";
  const [categoryPage, setCategoryPage] = useState(0);
  const [focused, setFocused] = useState(false);
  const [mentionCaret, setMentionCaret] = useState(input.length);
  const [modelOpen, setModelOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupQuery, setGroupQuery] = useState("");
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneBusy, setCloneBusy] = useState(false);
  const [cloneError, setCloneError] = useState("");
  const [branchOpen, setBranchOpen] = useState(false);
  const [branchQuery, setBranchQuery] = useState("");
  const [gitInfo, setGitInfo] = useState<GitInfo | null>(null);
  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [newBranchName, setNewBranchName] = useState("");
  const [creatingBranch, setCreatingBranch] = useState(false);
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
  const setAttachments = onAttachmentsChange;
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [refreshSpin, setRefreshSpin] = useState(false);
  const [chipNav, setChipNav] = useState({ left: false, right: false });
  const [chipDragging, setChipDragging] = useState(false);
  const chipDragRef = useRef<{
    pointerId: number;
    startX: number;
    startScroll: number;
    dragging: boolean;
  } | null>(null);
  const chipSuppressClickRef = useRef(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<HTMLDivElement>(null);
  const branchRef = useRef<HTMLDivElement>(null);
  const cloneOpenRef = useRef(false);
  const cloneBusyRef = useRef(false);
  const cloneTokenRef = useRef(0);
  const cloneMountedRef = useRef(true);
  const attachSeq = useRef(0);
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;
  cloneOpenRef.current = cloneOpen;
  const slash = useSlashCompletion(input, commands);
  const mention = useMentionCompletion(
    input,
    mentionCaret,
    workspace,
    !cliMode && !slash.open,
    textareaRef,
  );

  const updateChipNav = useCallback(() => {
    const el = chipsRef.current;
    const left = !!el && el.scrollLeft > 1;
    const right = !!el && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setChipNav((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useLayoutEffect(() => {
    updateChipNav();
  }, [cliMode, updateChipNav]);

  useEffect(() => {
    const el = chipsRef.current;
    if (!el) return;
    const observer = new ResizeObserver(updateChipNav);
    observer.observe(el);
    for (const child of Array.from(el.children)) observer.observe(child);
    window.addEventListener("resize", updateChipNav);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateChipNav);
    };
  }, [cliMode, updateChipNav]);

  const onChipsPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch" || event.button !== 0) return;
    const el = chipsRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 1) return;
    chipDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startScroll: el.scrollLeft,
      dragging: false,
    };
  };

  const onChipsPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = chipDragRef.current;
    const el = chipsRef.current;
    if (!drag || !el || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    if (!drag.dragging) {
      if (Math.abs(dx) < 4) return;
      drag.dragging = true;
      setChipDragging(true);
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture can fail if the pointer already ended */
      }
    }
    el.scrollLeft = drag.startScroll - dx;
  };

  const endChipDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = chipDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (drag.dragging) {
      chipSuppressClickRef.current = true;
      window.setTimeout(() => {
        chipSuppressClickRef.current = false;
      }, 0);
      try {
        chipsRef.current?.releasePointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
      setChipDragging(false);
    }
    chipDragRef.current = null;
    updateChipNav();
  };

  const onChipsClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!chipSuppressClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const suggestions = useMemo(() => getSuggestions(selectedCategory, categoryPage), [selectedCategory, categoryPage]);
  const hideSuggestions = focused && input.trim().length > 0;
  const filteredWorkspaces = useMemo(() => {
    const q = groupQuery.trim().toLowerCase();
    const groups = groupWorkspaces(settings);
    if (!q) return groups;
    return groups.filter(
      (w) => groupLabel(settings, w).toLowerCase().includes(q) || w.toLowerCase().includes(q),
    );
  }, [settings, groupQuery]);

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
    ? t("读取分支…")
    : gitInfo?.isGit
      ? switchingBranch
        ? t("切换中…")
        : selectedBranch
          ? branchDisplayName(selectedBranch)
          : gitInfo.currentBranch || t("选择分支")
          : gitInfo
            ? t("非 Git 仓库")
            : t("选择分支");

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
          onToast("error", res.error, t("读取 Git 分支失败"));
        }
      })
      .catch((err) => {
        if (canceled) return;
        setGitInfo({ isGit: false, branches: [] });
        onToast("error", err instanceof Error ? err.message : String(err), t("读取 Git 分支失败"));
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
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (groupOpen) setGroupOpen(false);
      if (branchOpen) setBranchOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [groupOpen, branchOpen]);

  const insertKeyword = (word: string) => {
    insertMagicKeywordAtCaret(textareaRef.current, input, word, onInputChange);
  };

  const chooseSlash = (cmd: SlashCommand | undefined) => {
    if (!cmd) return;
    const next = `/${cmd.name} `;
    onInputChange(next);
    setMentionCaret(next.length);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.length, next.length);
    });
  };

  const chooseMention = (item: MentionSuggestion | undefined) => {
    if (!item || !mention.trigger) return;
    const relativePath = mentionPathForTaskDir(
      item.relativePath,
      shouldGenerateTaskDir(settings, workspace, useWorktree),
    );
    const next = applyMention(input, mention.trigger.start, mentionCaret, relativePath);
    onInputChange(next.value);
    setMentionCaret(next.caret);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  const addAttachment = (item: Omit<Attachment, "key">) => {
    const key = `att-${++attachSeq.current}`;
    setAttachments((prev) => [...prev, { ...item, key }].slice(0, 6));
  };

  const handlePaste = async (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (cliMode) return;
    const files = Array.from(event.clipboardData.files).filter((f) => f.type.startsWith("image/"));
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files.slice(0, 3)) {
      try {
        const data = await readFileBase64(file);
        addAttachment({ kind: "image", name: file.name || t("粘贴的图片"), mimeType: file.type || "image/png", data });
      } catch {
        onToast("error", t("无法读取粘贴的图片"));
      }
    }
  };

  const submit = async () => {
    if (sending || sendingRef.current) return;
    const text = input.trim();
    if (!cliMode && !text && attachments.length === 0) return;
    let gitOptions: NewTaskGitOptions | undefined;
    if (useWorktree) {
      if (!effectiveBranchRef) {
        onToast("warning", t("请选择 Worktree 的基础分支"));
        return;
      }
      gitOptions = { useWorktree: true, baseBranch: effectiveBranchRef };
    }
    const images: ImageContentInput[] = cliMode
      ? []
      : attachments
          .filter((a) => a.kind === "image" && a.data)
          .map((a) => ({ type: "image", data: a.data as string, mimeType: a.mimeType || "image/png" }));
    const files: NewTaskTextFile[] = cliMode
      ? []
      : attachments
          .filter((a) => a.kind === "text" && typeof a.content === "string")
          .map((a) => ({ name: a.name, content: a.content as string }));
    sendingRef.current = true;
    setSending(true);
    try {
      const ok = await onSend(text, images, files, gitOptions);
      if (ok) setAttachments([]);
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (!cliMode && slash.open) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        slash.setActiveIndex((i) => (i + 1) % slash.items.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        slash.setActiveIndex((i) => (i - 1 + slash.items.length) % slash.items.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        chooseSlash(slash.items[slash.activeIndex]);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        onInputChange("");
        return;
      }
    }
    if (!cliMode && mention.open) {
      if (event.key === "Escape") {
        event.preventDefault();
        mention.handleEscape();
        return;
      }
      if (mention.loading && (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter")) {
        event.preventDefault();
        return;
      }
      if (event.key === "Tab") {
        mention.dismiss();
        return;
      }
      if (mention.items.length > 0) {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          mention.setActiveIndex((i) => (i < mention.items.length - 1 ? i + 1 : 0));
          return;
        }
        if (event.key === "ArrowUp") {
          event.preventDefault();
          mention.setActiveIndex((i) => (i > 0 ? i - 1 : mention.items.length - 1));
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          chooseMention(mention.items[mention.activeIndex]);
          return;
        }
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  const chooseSuggestion = (prompt: string) => {
    onInputChange(prompt);
    setMentionCaret(prompt.length);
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

  useEffect(() => {
    cloneMountedRef.current = true;
    return () => {
      cloneMountedRef.current = false;
      cloneOpenRef.current = false;
    };
  }, []);

  const openCloneDialog = () => {
    cloneTokenRef.current += 1;
    setCloneError("");
    setCloneOpen(true);
  };

  const closeCloneDialog = () => {
    cloneTokenRef.current += 1;
    setCloneOpen(false);
    setCloneError("");
  };

  const submitCloneUrl = async (rawUrl: string) => {
    if (cloneBusyRef.current) return;
    const parsed = parseCloneUrl(rawUrl);
    if (!parsed.ok) {
      setCloneError(t(parsed.reason));
      return;
    }
    const name = repoNameFromUrl(parsed.url);
    if (!name) {
      setCloneError(t("无法从地址推断仓库名"));
      return;
    }
    const token = cloneTokenRef.current;
    cloneBusyRef.current = true;
    setCloneBusy(true);
    setCloneError("");
    try {
      await onCloneWorkspace(parsed.url);
      if (cloneMountedRef.current && cloneOpenRef.current && cloneTokenRef.current === token) {
        closeCloneDialog();
      }
    } catch (err) {
      if (cloneMountedRef.current && cloneOpenRef.current && cloneTokenRef.current === token) {
        setCloneError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      cloneBusyRef.current = false;
      if (cloneMountedRef.current) setCloneBusy(false);
    }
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
    setNewBranchOpen(false);
    setNewBranchName("");
    setWorktreeMenuOpen(false);
    if (next && workspace) {
      const target = workspace;
      void api
        .gitInfo(target)
        .then((res) => {
          if (res.ok && workspaceRef.current === target) setGitInfo(res.data);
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
    const target = workspace;
    setSwitchingBranch(true);
    try {
      const dirty = await unwrap(api.gitDirtyInfo(target));
      if (workspaceRef.current !== target) return;
      if (dirty.isGit && dirty.files.length > 0) {
        setDirtySwitch({ target: branch, targetLabel: branchDisplayName(branch), files: dirty.files });
        setBranchOpen(false);
        setBranchQuery("");
        return;
      }
      const info = await unwrap(api.gitCheckout(target, branch.name, branch.type, { policy: "abort" }));
      if (workspaceRef.current !== target) return;
      setGitInfo(info);
      setSelectedBranch(null);
      setBranchOpen(false);
      setBranchQuery("");
      onToast("success", t("已切换到分支 {value}", { value: branchDisplayName(branch) }));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("切换分支失败"));
    } finally {
      setSwitchingBranch(false);
    }
  };

  const createBranch = async () => {
    if (!workspace || !gitInfo?.isGit || creatingBranch) return;
    const name = newBranchName.trim();
    if (!name) return;
    const target = workspace;
    setCreatingBranch(true);
    try {
      const base = useWorktree ? effectiveBranchRef : undefined;
      const info = await unwrap(api.gitCreateBranch(target, name, base, !useWorktree));
      if (workspaceRef.current !== target) return;
      setGitInfo(info);
      setNewBranchName("");
      setNewBranchOpen(false);
      if (useWorktree) {
        const created = info.branches.find((branch) => branch.type === "local" && branch.name === name);
        if (created) setSelectedBranch(created);
      } else {
        setSelectedBranch(null);
      }
      setBranchOpen(false);
      setBranchQuery("");
      onToast("success", t("已创建分支 {value}", { value: name }));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("创建分支失败"));
    } finally {
      setCreatingBranch(false);
    }
  };

  const confirmDirtySwitch = async (action: GitDirtyAction) => {
    if (!dirtySwitch || dirtyBusy || !workspace) return;
    const target = workspace;
    setDirtyBusy(true);
    try {
      const info = await unwrap(
        api.gitCheckout(target, dirtySwitch.target.name, dirtySwitch.target.type, action),
      );
      if (workspaceRef.current !== target) return;
      setGitInfo(info);
      setSelectedBranch(null);
      onToast("success", t("已切换到分支 {targetLabel}", { targetLabel: dirtySwitch.targetLabel }));
      setDirtySwitch(null);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("切换分支失败"));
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
    const target = workspace;
    setGitFetching(true);
    try {
      const info = await unwrap(api.gitFetchBranches(target));
      if (workspaceRef.current !== target) return;
      setGitInfo(info);
      onToast("success", t("分支列表已更新"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("拉取分支失败"));
    } finally {
      setGitFetching(false);
    }
  };

  const workspaceIsDefault = isDefaultWorkspace(settings, workspace);
  const defaultSelected = !workspace || workspaceIsDefault;
  const activeWorkspaceLabel = !workspace
    ? t("选择分组")
    : workspaceIsDefault
      ? t("默认工作区")
      : groupLabel(settings, workspace);
  const canSend = (cliMode ? true : input.trim().length > 0 || attachments.length > 0) && !switchingBranch;
  const customModel =
    !!currentModel && (settings?.providers.some((p) => p.id.toLowerCase() === currentModel.provider.toLowerCase()) ?? false);

  return (
    <div className="new-task-shell">
      <div className="new-task-topbar">
        <ModeToggle mode={mode} disabled={modeBusy || sending} onChange={onModeChange} />
        <button
          type="button"
          className={`header-icon-btn ${sessionMenuOpen ? "is-active" : ""}`}
          title={t("会话菜单")}
          aria-haspopup="menu"
          aria-expanded={sessionMenuOpen}
          data-session-info-trigger
          onClick={onToggleSessionMenu}
        >
          <Menu size={17} />
        </button>
        <button
          type="button"
          className={`header-icon-btn ${rightPanelOpen ? "is-active" : ""}`}
          title={t("右侧面板")}
          onClick={onToggleRightPanel}
        >
          <PanelRightOpen size={17} />
        </button>
        <SessionMenu open={sessionMenuOpen} onClose={onToggleSessionMenu}>
          <div className="session-actions">
            <button
              type="button"
              className="session-action-btn"
              title={t("查看会话信息")}
              onClick={onOpenSessionInfo}
            >
              <Info size={13} />
              <span>{t("会话信息")}</span>
            </button>
          </div>
        </SessionMenu>
        <SessionInfoPopover open={sessionInfoOpen} onClose={onCloseSessionInfo}>
          <div className="inspector-field">
            <div className="inspector-label">{t("工作区")}</div>
            <div className="inspector-value" title={workspace ?? settings?.defaultWorkspace ?? ""}>
              {workspace ?? settings?.defaultWorkspace ?? "—"}
            </div>
          </div>
          <div className="inspector-field">
            <div className="inspector-label">{t("模型")}</div>
            <div className="inspector-value">{modelLabel}</div>
          </div>
          <div className="inspector-field">
            <div className="inspector-label">{t("权限模式")}</div>
            <div className="inspector-value">{approvalMode === "yolo" ? t("允许完全访问") : t("默认权限")}</div>
          </div>
          <div className="inspector-field">
            <div className="inspector-label">{t("模式")}</div>
            <div className="inspector-value">{askMode ? t("仅问答 Ask（映射 omp 计划模式）") : t("默认模式")}</div>
          </div>
          <div className="inspector-field">
            <div className="inspector-label">{t("内核状态")}</div>
            <div className="inspector-value">
              {cliMode ? t("启动后进入内嵌 CLI 终端") : kernelState?.model ? t("已就绪") : t("首次发送时启动")}
            </div>
          </div>
          {onOpenFileVersions && (
            <div className="inspector-field">
              <div className="inspector-label">{t("文件版本")}</div>
              <button type="button" className="ghost-btn" onClick={onOpenFileVersions}>
                <History size={14} /> {t("查看文件版本")}
              </button>
            </div>
          )}
        </SessionInfoPopover>
      </div>

      <div className="chat-main">
        <div className="new-task-scroll">
          <div className="new-task-page">
            <div className="new-task-main">
              <h1 className="new-task-title">{t("开始新任务")}</h1>

              <div className="home-composer">
                {!cliMode && (
                  <div className="home-chips-row">
                    <button
                      type="button"
                      className={`home-chip-nav home-chip-prev ${chipNav.left ? "is-visible" : ""}`}
                      title={t("上一个")}
                      aria-label={t("上一个")}
                      aria-hidden={!chipNav.left}
                      tabIndex={chipNav.left ? 0 : -1}
                      onClick={() => chipsRef.current?.scrollBy({ left: -180, behavior: "smooth" })}
                    >
                      <ChevronLeft size={15} />
                    </button>
                    <div
                      className={`home-chips-scroll ${chipDragging ? "is-dragging" : ""}`}
                      ref={chipsRef}
                      onScroll={updateChipNav}
                      onPointerDown={onChipsPointerDown}
                      onPointerMove={onChipsPointerMove}
                      onPointerUp={endChipDrag}
                      onPointerCancel={endChipDrag}
                      onClickCapture={onChipsClickCapture}
                    >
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
                      className={`home-chip-nav home-chip-next ${chipNav.right ? "is-visible" : ""}`}
                      title={t("查看更多分类")}
                      aria-label={t("查看更多分类")}
                      aria-hidden={!chipNav.right}
                      tabIndex={chipNav.right ? 0 : -1}
                      onClick={() => chipsRef.current?.scrollBy({ left: 180, behavior: "smooth" })}
                    >
                      <ChevronRight size={15} />
                    </button>
                  </div>
                )}

                {sending && useWorktree && (
                  <div className="nt-worktree-progress">
                    <Loader2 size={14} className="spin" /> {t("正在创建独立工作区…")}</div>
                )}
                <div className="nt-input-wrap">
                  {!cliMode && slash.open && (
                    <SlashMenu
                      groups={slash.groups}
                      activeIndex={slash.activeIndex}
                      onHover={slash.setActiveIndex}
                      onPick={chooseSlash}
                    />
                  )}
                  {!cliMode && mention.open && (
                    <MentionMenu
                      menuRef={mention.menuRef}
                      groups={mention.groups}
                      expanded={mention.expanded}
                      drilldownTitle={mention.drilldownTitle}
                      query={mention.query}
                      loading={mention.loading}
                      incomplete={mention.incomplete}
                      emptyText={mention.emptyText}
                      activeIndex={mention.activeIndex}
                      onHover={mention.setActiveIndex}
                      onPick={chooseMention}
                      onTitleClick={mention.toggleDrilldown}
                    />
                  )}
                  <div className={`nt-input-card ${focused ? "is-focused" : ""}`}>
                    <div className="nt-input-main">
                      {!cliMode && attachments.length > 0 && (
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
                        placeholder={
                          cliMode
                            ? t("可选：输入启动 CLI 后立即发送的初始指令，留空直接进入终端")
                            : t("今天帮你做些什么？/ 调用技能与指令")
                        }
                        onChange={(e) => {
                          onInputChange(e.target.value);
                          setMentionCaret(e.target.selectionStart ?? e.target.value.length);
                        }}
                        onSelect={(e) => setMentionCaret(e.currentTarget.selectionStart ?? e.currentTarget.value.length)}
                        onFocus={() => setFocused(true)}
                        onBlur={() => setFocused(false)}
                        onKeyDown={handleKeyDown}
                        onPaste={(e) => void handlePaste(e)}
                      />
                      <div className="nt-toolbar">
                        <div className="nt-toolbar-left">
                          {!cliMode && (
                            <PlusMenu
                              commands={commands}
                              capabilities={capabilities}
                              askMode={askMode}
                              onToggleAsk={onToggleAsk}
                              onAddAttachment={addAttachment}
                              onInsertText={(text) => {
                                onInputChange(text);
                                setMentionCaret(text.length);
                                requestAnimationFrame(() => {
                                  const el = textareaRef.current;
                                  if (!el) return;
                                  el.focus();
                                  setMentionCaret(el.selectionStart ?? el.value.length);
                                });
                              }}
                              onInsertMagicKeyword={insertKeyword}
                              onOpenCapabilities={onOpenCapabilities}
                              onFocusInput={() => requestAnimationFrame(() => textareaRef.current?.focus())}
                              onToast={onToast}
                              buttonClassName="nt-icon-btn"
                            />
                          )}
                        </div>

                        <div className="nt-toolbar-right">
                          {!cliMode && (
                            <div className="model-chip-wrap">
                              <button
                                type="button"
                                className={`nt-model-chip ${modelOpen ? "is-open" : ""}`}
                                title={t("切换模型")}
                                onClick={() => setModelOpen((v) => !v)}
                              >
                                <ModelVendorIcon
                                  provider={currentModel?.provider}
                                  id={currentModel?.id}
                                  name={currentModel?.name}
                                  custom={customModel}
                                  size={16}
                                />
                                <span className="nt-model-label">{modelLabel}</span>
                                <ChevronDown size={13} className="nt-model-chevron" />
                              </button>
                              {modelOpen && (
                                <ModelPicker
                                  currentModel={currentModel}
                                  currentModelId={defaultModelId ?? undefined}
                                  customProviderIds={settings?.providers.map((p) => p.id) ?? []}
                                  queryModels={queryModels}
                                  onSelect={onSelectModel}
                                  onOpenSettings={() => onOpenSettings("models")}
                                  onClose={() => setModelOpen(false)}
                                />
                              )}
                            </div>
                          )}
                          <button
                            type="button"
                            className={`nt-send-btn ${canSend ? "is-ready" : ""}`}
                            title={cliMode ? t("启动 CLI 会话") : t("发送")}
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
                          className={`nt-foot-btn ${workspace && !workspaceIsDefault ? "is-selected" : ""}`}
                          data-workspace-picker-trigger="true"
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
                                placeholder={t("搜索分组")}
                                onChange={(e) => setGroupQuery(e.target.value)}
                              />
                            </div>
                            <div className="nt-group-list">
                              <button
                                type="button"
                                className={`nt-group-item ${defaultSelected ? "is-selected" : ""}`}
                                title={settings?.defaultWorkspace ?? ""}
                                onClick={() => selectGroup(settings?.defaultWorkspace ?? null)}
                              >
                                <House size={15} />
                                <span className="nt-group-name">{t("默认工作区")}</span>
                                {defaultSelected && <Check size={14} />}
                              </button>
                              {filteredWorkspaces.map((ws) => {
                                const selected =
                                  !!workspace && !workspaceIsDefault && normalizePath(workspace) === normalizePath(ws);
                                return (
                                  <button
                                    type="button"
                                    key={ws}
                                    className={`nt-group-item ${selected ? "is-selected" : ""}`}
                                    title={ws}
                                    onClick={() => selectGroup(ws)}
                                  >
                                    <Folder size={15} />
                                    <span className="nt-group-name">{groupLabel(settings, ws)}</span>
                                    {selected && <Check size={14} />}
                                  </button>
                                );
                              })}
                              {filteredWorkspaces.length === 0 && (
                                <div className="nt-sub-empty">{groupQuery.trim() ? t("未找到分组") : t("暂无分组")}</div>
                              )}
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
                              <span className="nt-group-name">{t("新建分组")}</span>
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
                              <span className="nt-group-name">{t("选择本地文件夹")}</span>
                            </button>
                            <button
                              type="button"
                              className="nt-group-item"
                              data-clone-workspace-entry="true"
                              onClick={() => {
                                setGroupOpen(false);
                                openCloneDialog();
                              }}
                            >
                              <GitBranch size={15} />
                              <span className="nt-group-name">{t("从 Git URL 克隆…")}</span>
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
                              ? t("正在读取分支")
                              : !gitInfo
                                ? t("选择分支")
                                : !gitInfo.isGit
                                  ? t("当前分组不是 Git 仓库")
                                  : useWorktree
                                    ? t("本次使用 Worktree（基础分支：{value}）", { value: effectiveBranchLabel || t("当前分支") })
                                    : t("切换分支")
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
                                placeholder={t("搜索分支")}
                                onChange={(event) => setBranchQuery(event.target.value)}
                              />
                            </div>
                            {useWorktree && (
                              <div className="nt-branch-base-hint">
                                <span>{t("基础分支")}</span>
                                <strong title={effectiveBranchLabel}>{effectiveBranchLabel || t("未选择")}</strong>
                              </div>
                            )}
                            <div className="nt-branch-create">
                              {newBranchOpen ? (
                                <>
                                  <input
                                    autoFocus
                                    className="nt-branch-create-input"
                                    value={newBranchName}
                                    placeholder={t("新分支名称")}
                                    onChange={(event) => setNewBranchName(event.target.value)}
                                    onKeyDown={(event) => {
                                      if (event.key === "Enter" && !isImeComposing(event.nativeEvent)) {
                                        event.preventDefault();
                                        void createBranch();
                                      }
                                    }}
                                  />
                                  <button
                                    type="button"
                                    className="nt-branch-create-ok"
                                    disabled={!newBranchName.trim() || creatingBranch}
                                    onClick={() => void createBranch()}
                                  >
                                    {creatingBranch ? t("创建中…") : t("创建")}
                                  </button>
                                  <button
                                    type="button"
                                    className="nt-branch-create-cancel"
                                    onClick={() => {
                                      setNewBranchOpen(false);
                                      setNewBranchName("");
                                    }}
                                  >
                                    {t("取消")}
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  className="nt-branch-create-btn"
                                  onClick={() => setNewBranchOpen(true)}
                                >
                                  <Plus size={14} />
                                  <span>{useWorktree ? t("新建分支作为基础") : t("新建分支")}</span>
                                </button>
                              )}
                            </div>
                            <div className="nt-branch-list">
                              {branchRows.local.length > 0 && (
                                <div className="nt-branch-group-title">{t("本地分支")}</div>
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
                                <div className="nt-branch-group-title">{t("远程分支")}</div>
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
                                <div className="nt-sub-empty">{branchQuery.trim() ? t("未找到分支") : t("暂无可用分支")}</div>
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
                              <span>{gitFetching ? t("拉取中…") : t("拉取更新")}</span>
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
                                title={t("Worktree 操作")}
                                aria-label={t("Worktree 操作")}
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
                                    <span>{t("清理 Worktree")}</span>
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
                                {t("本次使用 Worktree")}</label>
                              <span
                                className="nt-worktree-info"
                                title={t("启用后，OmpBuddy 会基于所选分支为任务创建独立工作区，避免直接修改原工作目录中的文件。")}
                              >
                                <Info size={14} />
                              </span>
                              <button
                                id="nt-worktree-toggle"
                                type="button"
                                role="switch"
                                aria-checked={useWorktree}
                                aria-label={t("本次使用 Worktree")}
                                disabled={!canUseWorktree}
                                className={`nt-switch nt-worktree-switch${useWorktree ? " is-on" : ""}`}
                                onClick={toggleWorktree}
                              >
                                <span className="nt-switch-knob" />
                              </button>
                            </div>
                            {useWorktree && (
                              <div className="nt-branch-worktree-hint">
                                {t("将基于")}{effectiveBranchLabel || t("当前分支")} {t("创建独立工作目录")}</div>
                            )}
                          </div>
                        )}
                      </div>
                      <PermissionControl approvalMode={approvalMode} onChange={onChangeApproval} onToast={onToast} />
                    </div>
                  </div>

                </div>

                {!cliMode && (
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
                      <span>{t("换一批")}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

      </div>

      {cloneOpen && (
        <CloneRepoDialog
          workspaceRoot={workspaceRoot ?? ""}
          busy={cloneBusy}
          error={cloneError}
          onClose={closeCloneDialog}
          onClearError={() => setCloneError("")}
          onSubmit={(url) => void submitCloneUrl(url)}
        />
      )}

      {dirtySwitch && (
        <BranchSwitchDialog
          key={`${dirtySwitch.target.ref}:${dirtySwitch.files.map((file) => file.path).join("|")}`}
          currentBranch={gitInfo?.currentBranch ?? t("当前分支")}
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
            const target = workspace;
            void api
              .gitInfo(target)
              .then((res) => {
                if (res.ok && workspaceRef.current === target) setGitInfo(res.data);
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
