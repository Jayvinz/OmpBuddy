import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { api, unwrap } from "./bridge";
import { ChatView } from "./components/ChatView";
import { CliSessionView, type CliRuntimeState } from "./components/CliSessionView";
import { Composer } from "./components/Composer";
import { ExtensionDialog } from "./components/ExtensionDialog";
import { ExtensionPresentation } from "./components/ExtensionPresentation";
import { GlobalSearch } from "./components/GlobalSearch";
import { GoalLoopBar } from "./components/GoalLoopBar";
import { AutoresearchPanel } from "./components/AutoresearchPanel";
import { compactionEndMessage, parseQueueSnapshot, type QueueKind } from "./lib/contextQueue";
import { normalizeRunningSendMode, queuedSendCommand } from "./lib/runningSendMode";
import { localizeOmpText } from "./lib/ompText";
import { GroupDialog } from "./components/GroupDialog";
import { ModeSwitchDialog } from "./components/ModeSwitchDialog";
import { NewTaskView } from "./components/NewTaskView";
import { WorkspaceTrustDialog } from "./components/WorkspaceTrustDialog";
import { SettingsModal, isSettingsSection, type SettingsSection } from "./components/SettingsModal";
import { OnboardingWizard } from "./components/OnboardingWizard";
import { decideSetupAutoShow, initialOnboardingStep, type OnboardingStep } from "./lib/setupState";
import { Sidebar, type ViewMode } from "./components/Sidebar";
import { ArchivedView } from "./components/ArchivedView";
import { SubagentDock } from "./components/SubagentDock";
import { SubagentPanel } from "./components/SubagentPanel";
import { TitleBar } from "./components/TitleBar";
import { Toasts } from "./components/Toasts";
import { ConfirmHost } from "./components/ConfirmDialog";
import { confirmDialog } from "./lib/confirm";
import { CapabilitiesView, type CapabilityTab } from "./components/CapabilitiesView";
import { AutomationsView } from "./components/AutomationsView";
import { DiagnosticsDialog, FeedbackDialog, ResourceMonitorDialog } from "./components/TopbarDialogs";
import { UpdateDialog } from "./components/UpdateDialog";
import { RightPanel } from "./components/RightPanel";
import { parseBackgroundJobs, sameBackgroundJobs } from "./lib/backgroundJobs";
import { getLanguage, setLanguage, t } from "./lib/i18n";
import { resolveLanguage } from "./lib/locale";
import { buildContextUsageDetails } from "./lib/contextUsage";
import {
  continuationModesWithRpc,
  isGoalCreateCommand,
  parseGoalUpdatedFrame,
  parseLoopUpdatedFrame,
} from "./lib/goalLoop";
import { mergeTtsrRules, parseTtsrTriggeredFrame } from "./lib/ttsr";
import { buildSessionSummary, extractShareUrl } from "./lib/sessionOps";
import type { EditResolution } from "./lib/editReview";
import { clampPanelWidth, RIGHT_PANEL_DEFAULT_WIDTH } from "./lib/rightPanel";
import { deriveTitle, isRecord, normalizeRawMessage, todoPhasesFromFrame, toUiMessage } from "./lib/messages";
import { assignBranchEntryIds, filterBranchMessages, parseNavigateTreeResult, rewindErrorText } from "./lib/messageRewind";
import { parseUiRequest } from "./lib/uiRequest";
import { applyPresentationFrame, emptyPresentation, type ExtensionPresentationState } from "./lib/extensionPresentation";
import { parseOpenUrlFrame } from "./lib/openUrl";
import { resolveRoleAssignments } from "./lib/modelRoles";
import {
  isSubagentActive,
  mergeSubagentInfo,
  mergeSubagentMessages,
  parseSubagentEventPayload,
  parseSubagentLifecycle,
  parseSubagentProgress,
  parseSubagentSnapshot,
  reduceSubagentEvent,
  subagentInfoFromTranscript,
} from "./lib/subagents";
import { CliStartToken } from "./lib/cliStartToken";
import { readTerminalTheme } from "./lib/terminalTheme";
import { normalizeTheme, resolveTheme, rollbackTheme } from "./lib/themes";
import { applyAppearanceDataset, normalizeFontSize, type FontSizeLevel } from "./lib/appearanceScale";
import { PLATFORM } from "./lib/platform";
import { SHORTCUT_ACTIONS, matchesShortcutEvent, parseBinding, resolveShortcuts } from "./lib/shortcuts";
import {
  groupLabel,
  groupLabels,
  normalizePath,
  samePath,
  shouldGenerateTaskDir,
  validateGroupName,
} from "./lib/workspaces";
import { isRestricted, trustForWorkspace } from "./lib/workspaceTrust";
import type {
  AppInfo,
  ApprovalMode,
  AutoresearchSnapshot,
  AutomationDraft,
  AutomationSnapshot,
  BranchMessage,
  CapabilityKind,
  CapabilityMutationResult,
  CapabilitySnapshot,
  BackgroundJob,
  ContextUsageDetails,
  DraftAttachment,
  ExtensionUiRequest,
  GoalModeState,
  ImageContentInput,
  ImagePreviewInput,
  KernelModel,
  KernelState,
  LoopState,
  ModelPickerResult,
  NewTaskGitOptions,
  NewTaskTextFile,
  OmpSettingChange,
  OmpSettingsSnapshot,
  PickerRow,
  RawMessage,
  RoleMatrixData,
  SearchResult,
  SessionActionBusy,
  SessionFilterState,
  SessionInfo,
  SessionMode,
  SessionShareResult,
  SessionStatus,
  SessionWorktreeInfo,
  Settings,
  SlashCommand,
  SubagentInfo,
  ThemeId,
  Toast,
  ToolRunState,
  TtsrEvent,
  TtsrRule,
  UiMessage,
  WorktreeCreateResult,
  WorkspaceTrust,
} from "./types";

type KernelStatus = "idle" | "starting" | "ready" | "error";

const SIDEBAR_EXPANDED_WIDTH = 196;
const SIDEBAR_MIN_WIDTH = 168;
const SIDEBAR_MAX_WIDTH = 252;
const SIDEBAR_COLLAPSE_THRESHOLD = 120;
const SIDEBAR_EXPAND_THRESHOLD = 150;
const CLI_START_CANCELED = t("CLI 启动已取消");
const EMPTY_PRESENTATION = emptyPresentation();

type NewTaskWorkspaceResult =
  | {
      ok: true;
      runWs: string;
      worktree?: SessionWorktreeInfo;
      taskDir?: string;
      rollback: () => Promise<void>;
    }
  | { ok: false; kind: "warning" | "error"; message: string; title?: string };

function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

interface GroupDialogState {
  mode: "create" | "rename";
  workspace?: string;
  initialName: string;
  selectAfterCreate: boolean;
}

interface PendingTrustState {
  workspace: string;
  isNew: boolean;
  discardOnCancel?: boolean;
  onConfirmed?: () => void;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function randomSessionId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function parseState(data: unknown): KernelState | null {
  // Trusted local kernel RPC payload; fields are read defensively by consumers.
  return isRecord(data) ? (data as unknown as KernelState) : null;
}

function parseCommands(data: unknown): SlashCommand[] {
  const source = isRecord(data) && Array.isArray(data.commands) ? data.commands : Array.isArray(data) ? data : [];
  const out: SlashCommand[] = [];
  for (const item of source) {
    if (!isRecord(item) || typeof item.name !== "string") continue;
    const cmd: SlashCommand = { name: item.name };
    if (typeof item.description === "string") cmd.description = item.description;
    if (typeof item.source === "string") cmd.source = item.source;
    if (Array.isArray(item.aliases)) cmd.aliases = item.aliases.filter((a): a is string => typeof a === "string");
    if (isRecord(item.input) && typeof item.input.hint === "string") cmd.input = { hint: item.input.hint };
    if (Array.isArray(item.subcommands)) {
      cmd.subcommands = item.subcommands
        .filter((sub): sub is Record<string, unknown> => isRecord(sub) && typeof sub.name === "string")
        .map((sub) => ({
          name: String(sub.name),
          ...(typeof sub.description === "string" ? { description: sub.description } : {}),
          ...(typeof sub.usage === "string" ? { usage: sub.usage } : {}),
        }));
    }
    out.push(cmd);
  }
  return out;
}

function parseMessages(data: unknown): RawMessage[] {
  if (!isRecord(data) || !Array.isArray(data.messages)) return [];
  const out: RawMessage[] = [];
  for (const item of data.messages) {
    const msg = normalizeRawMessage(item);
    if (msg) out.push(msg);
  }
  return out;
}

function parseBranchMessages(data: unknown): BranchMessage[] {
  if (!isRecord(data) || !Array.isArray(data.messages)) return [];
  const out: BranchMessage[] = [];
  for (const item of data.messages) {
    if (!isRecord(item) || typeof item.entryId !== "string" || typeof item.text !== "string") continue;
    out.push({ entryId: item.entryId, text: item.text });
  }
  return out;
}

function parsePicker(data: unknown): ModelPickerResult {
  if (!isRecord(data) || !Array.isArray(data.rows)) return { rows: [], recent: 0, total: 0 };
  const rows: PickerRow[] = [];
  for (const item of data.rows) {
    if (!isRecord(item) || typeof item.provider !== "string" || typeof item.id !== "string") continue;
    const row: PickerRow = {
      provider: item.provider,
      id: item.id,
      name: typeof item.name === "string" ? item.name : item.id,
    };
    if (typeof item.role === "string") row.role = item.role;
    if (typeof item.thinkingLevel === "string") row.thinkingLevel = item.thinkingLevel;
    if (typeof item.overContext === "boolean") row.overContext = item.overContext;
    if (typeof item.current === "boolean") row.current = item.current;
    if (Array.isArray(item.thinking)) row.thinking = item.thinking.filter((x): x is string => typeof x === "string");
    if (Array.isArray(item.roles)) {
      const roles = item.roles
        .filter(isRecord)
        .map((chip) => {
          const role = typeof chip.role === "string" ? chip.role : "";
          return {
            role,
            label: typeof chip.label === "string" && chip.label ? chip.label : role,
            ...(chip.auto === true ? { auto: true } : {}),
          };
        })
        .filter((chip) => chip.role);
      if (roles.length > 0) row.roles = roles;
    }
    rows.push(row);
  }
  return {
    rows,
    recent: typeof data.recent === "number" ? data.recent : 0,
    total: typeof data.total === "number" ? data.total : rows.length,
  };
}

function parseAvailableModels(data: unknown): KernelModel[] {
  if (!isRecord(data) || !Array.isArray(data.models)) return [];
  const out: KernelModel[] = [];
  for (const item of data.models) {
    if (!isRecord(item) || typeof item.provider !== "string" || typeof item.id !== "string") continue;
    const model: KernelModel = { provider: item.provider, id: item.id };
    if (typeof item.name === "string") model.name = item.name;
    if (typeof item.api === "string") model.api = item.api;
    if (typeof item.reasoning === "boolean") model.reasoning = item.reasoning;
    if (typeof item.contextWindow === "number") model.contextWindow = item.contextWindow;
    if (typeof item.maxTokens === "number") model.maxTokens = item.maxTokens;
    if (Array.isArray(item.input)) model.input = item.input.filter((x): x is string => typeof x === "string");
    if (typeof item.kind === "string") model.kind = item.kind;
    if (item.webSearch !== undefined) model.webSearch = item.webSearch;
    out.push(model);
  }
  return out;
}

interface CurrentSession {
  workspace: string;
  groupWorkspace: string;
  file?: string;
  id?: string;
  title: string;
  worktree?: SessionWorktreeInfo;
  archivedAt?: number;
}

interface ActiveTurnStatus {
  sessionId: string;
  planning: boolean;
}

interface PendingUiRequest {
  workspace: string;
  request: ExtensionUiRequest;
}

interface SubagentEntry extends SubagentInfo {
  messages: UiMessage[];
  toolStates: Record<string, ToolRunState>;
  openKey: string | null;
  transcriptLoaded: boolean;
  transcriptLoading: boolean;
}

export default function App() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [defaultModel, setDefaultModel] = useState<string | null>(null);
  const [automationSnapshot, setAutomationSnapshot] = useState<AutomationSnapshot | null>(null);
  const [automationsLoading, setAutomationsLoading] = useState(false);
  const automationRefreshTimerRef = useRef<number | null>(null);
  const notifiedAutomationPendingRef = useRef<Set<string>>(new Set());
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState("");
  const [view, setView] = useState<ViewMode>("chat");
  const [current, setCurrent] = useState<CurrentSession>({ workspace: "", groupWorkspace: "", title: "" });
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [branchEntryIds, setBranchEntryIds] = useState<Record<string, string>>({});
  const [kernelState, setKernelState] = useState<KernelState | null>(null);
  const [advisorCatchup, setAdvisorCatchup] = useState(false);
  const [ttsrEvents, setTtsrEvents] = useState<TtsrEvent[]>([]);
  const [sessionActionBusy, setSessionActionBusy] = useState<SessionActionBusy | null>(null);
  const [sessionExport, setSessionExport] = useState<string | null>(null);
  const [sessionShare, setSessionShare] = useState<SessionShareResult | null>(null);
  const [editResolutions, setEditResolutions] = useState<Record<string, EditResolution>>({});
  const [resolvingEditId, setResolvingEditId] = useState<string | null>(null);
  const [backgroundJobs, setBackgroundJobs] = useState<BackgroundJob[]>([]);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [toolStates, setToolStates] = useState<Record<string, ToolRunState>>({});
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [turnDuration, setTurnDuration] = useState<number | null>(null);
  const [kernelStatus, setKernelStatus] = useState<KernelStatus>("idle");
  const [kernelError, setKernelError] = useState("");
  const [loadingSession, setLoadingSession] = useState(false);
  const [pendingUi, setPendingUi] = useState<PendingUiRequest[]>([]);
  const [presentationByWorkspace, setPresentationByWorkspace] = useState<Record<string, ExtensionPresentationState>>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [input, setInput] = useState("");
  const [newTaskAttachments, setNewTaskAttachments] = useState<DraftAttachment[]>([]);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const raw = window.localStorage.getItem("ompbuddy:sidebarWidth");
    if (!raw) return SIDEBAR_EXPANDED_WIDTH;
    const saved = Number(raw);
    return Number.isFinite(saved) ? clampSidebarWidth(saved) : SIDEBAR_EXPANDED_WIDTH;
  });
  const [sidebarResizing, setSidebarResizing] = useState(false);
  const [sidebarExpandToken, setSidebarExpandToken] = useState<{ workspace: string; nonce: number } | null>(null);
  const [sessionFilter, setSessionFilter] = useState<SessionFilterState>({ status: null, date: null });
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [chatSearchSeed, setChatSearchSeed] = useState<{ keyword: string; nonce: number } | null>(null);
  const [rightPanelOpenFileRequest, setRightPanelOpenFileRequest] = useState<{ path: string; nonce: number } | null>(null);
  const [rightPanelVersionsRequest, setRightPanelVersionsRequest] = useState<{ path: string; nonce: number } | null>(null);
  const [autoresearchSnapshot, setAutoresearchSnapshot] = useState<AutoresearchSnapshot | null>(null);
  const [autoresearchLoading, setAutoresearchLoading] = useState(false);
  const [autoresearchError, setAutoresearchError] = useState("");
  const [capabilityFocusRequest, setCapabilityFocusRequest] = useState<{
    kind: CapabilityKind;
    name: string;
    nonce: number;
  } | null>(null);
  const [topbarDialog, setTopbarDialog] = useState<"diagnostics" | "resources" | "feedback" | "update" | null>(null);
  const [sessionMenuOpen, setSessionMenuOpen] = useState(false);
  const [sessionInfoOpen, setSessionInfoOpen] = useState(false);
  const [rightPanelOpen, setRightPanelOpen] = useState(() => window.localStorage.getItem("ompbuddy:rightPanelOpen") === "1");
  const [rightPanelWidth, setRightPanelWidth] = useState(() => {
    const raw = window.localStorage.getItem("ompbuddy:rightPanelWidth");
    return raw ? clampPanelWidth(Number(raw)) : RIGHT_PANEL_DEFAULT_WIDTH;
  });
  const [panelImageRequest, setPanelImageRequest] = useState<{
    id: number;
    workspace: string;
    image: ImagePreviewInput;
  } | null>(null);
  const [fsRevision, setFsRevision] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState<OnboardingStep>(1);
  const [systemDark, setSystemDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  const [newTaskInput, setNewTaskInput] = useState("");
  const [newTaskCategory, setNewTaskCategory] = useState<string | null>(null);
  const [newTaskWorkspace, setNewTaskWorkspace] = useState<string | null>(null);
  const [newTaskAsk, setNewTaskAsk] = useState(false);
  const [newTaskMode, setNewTaskMode] = useState<SessionMode>("chat");
  const [newTaskActive, setNewTaskActive] = useState(true);
  const [sessionMode, setSessionMode] = useState<SessionMode>("chat");
  const [cliRuntime, setCliRuntime] = useState<CliRuntimeState | null>(null);
  const [cliStarting, setCliStarting] = useState(false);
  const [cliError, setCliError] = useState("");
  const [modeSwitching, setModeSwitching] = useState(false);
  const [pendingModeSwitch, setPendingModeSwitch] = useState<"cli" | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilitySnapshot | null>(null);
  const [capabilitiesLoading, setCapabilitiesLoading] = useState(false);
  const [capabilitiesError, setCapabilitiesError] = useState("");
  const [capabilitiesTab, setCapabilitiesTab] = useState<CapabilityTab>("skills");
  const [groupDialog, setGroupDialog] = useState<GroupDialogState | null>(null);
  const [groupBusy, setGroupBusy] = useState(false);
  const [pendingTrust, setPendingTrust] = useState<PendingTrustState | null>(null);
  const [trustBusy, setTrustBusy] = useState(false);
  const [subagents, setSubagents] = useState<Record<string, SubagentEntry>>({});
  const [selectedSubagentId, setSelectedSubagentId] = useState<string | null>(null);

  const activeWorkspaceRef = useRef("");
  const currentRef = useRef<CurrentSession>({ workspace: "", groupWorkspace: "", title: "" });
  const panelImageSeqRef = useRef(0);
  const settingsRef = useRef<Settings | null>(null);
  const defaultModelRef = useRef<string | null>(null);
  const prefSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const kernelStateRef = useRef<KernelState | null>(null);
  const advisorRefreshTimerRef = useRef<number | null>(null);
  const ttsrSeqRef = useRef(0);
  const commandCaptureRef = useRef<string[] | null>(null);
  const messagesRef = useRef<UiMessage[]>([]);
  const kernelStatusRef = useRef<KernelStatus>("idle");
  const turnStartRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);
  const sessionsTimerRef = useRef<number | null>(null);
  const restartingRef = useRef(false);
  const newTaskWorkspaceRef = useRef<string | null>(null);
  const newTaskAskRef = useRef(false);
  const newTaskModeRef = useRef<SessionMode>("chat");
  const sessionModeRef = useRef<SessionMode>("chat");
  const cliRuntimeRef = useRef<CliRuntimeState | null>(null);
  const cliPendingStartRef = useRef<Promise<CliRuntimeState> | null>(null);
  const cliPendingTitleRef = useRef<{ sessionId: string; title: string } | null>(null);
  const cliStoppingRef = useRef<Set<string>>(new Set());
  const cliStartTokenRef = useRef(new CliStartToken());
  const modeBusyRef = useRef(false);
  const isNewTaskViewRef = useRef(true);
  const activeTurnsRef = useRef(new Map<string, ActiveTurnStatus>());
  const statusWriteRef = useRef<Promise<void>>(Promise.resolve());
  const switchSeqRef = useRef(0);
  const pendingUiRef = useRef<PendingUiRequest[]>([]);
  const loadingSessionRef = useRef(false);
  const disposingWorkspacesRef = useRef<Set<string>>(new Set());
  const subagentsRef = useRef<Record<string, SubagentEntry>>({});
  const subagentEpochRef = useRef(0);
  const subagentLiveSeqRef = useRef(0);
  const pendingCapabilitySyncRef = useRef<{ workspace: string; mode: "reload" | "restart" } | null>(null);
  const runningRef = useRef(false);
  const capabilitiesRequestSeqRef = useRef(0);
  const themeRequestRef = useRef(0);
  const persistedThemeRef = useRef<ThemeId>("light");
  const fontSizeRequestRef = useRef(0);
  const persistedFontSizeRef = useRef<FontSizeLevel>(2);
  const compactRequestRef = useRef(0);
  const persistedCompactRef = useRef(false);

  useEffect(() => {
    activeWorkspaceRef.current = activeWorkspace;
  }, [activeWorkspace]);
  useEffect(() => {
    return api.onFsChanged((payload) => {
      if (!payload?.workspace) return;
      setFsRevision((value) => value + 1);
    });
  }, []);
  useEffect(() => {
    currentRef.current = current;
  }, [current]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    defaultModelRef.current = defaultModel;
  }, [defaultModel]);
  useEffect(() => {
    kernelStateRef.current = kernelState;
  }, [kernelState]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    kernelStatusRef.current = kernelStatus;
  }, [kernelStatus]);
  useEffect(() => {
    newTaskWorkspaceRef.current = newTaskWorkspace;
  }, [newTaskWorkspace]);
  useEffect(() => {
    newTaskAskRef.current = newTaskAsk;
  }, [newTaskAsk]);
  useEffect(() => {
    newTaskModeRef.current = newTaskMode;
  }, [newTaskMode]);
  useEffect(() => {
    sessionModeRef.current = sessionMode;
  }, [sessionMode]);
  useEffect(() => {
    cliRuntimeRef.current = cliRuntime;
  }, [cliRuntime]);
  useEffect(() => {
    pendingUiRef.current = pendingUi;
  }, [pendingUi]);
  useEffect(() => {
    loadingSessionRef.current = loadingSession;
  }, [loadingSession]);
  useEffect(() => {
    runningRef.current = running;
  }, [running]);

  const isNewTaskView =
    view === "chat" &&
    sessionMode === "chat" &&
    newTaskActive &&
    messages.length === 0 &&
    !running &&
    !loadingSession;
  useEffect(() => {
    isNewTaskViewRef.current = isNewTaskView;
  }, [isNewTaskView]);

  const refreshCapabilities = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "";
    if (!ws) return;
    const seq = ++capabilitiesRequestSeqRef.current;
    setCapabilitiesLoading(true);
    try {
      const data = await unwrap(api.listCapabilities(ws));
      if (seq !== capabilitiesRequestSeqRef.current) return;
      setCapabilities(data);
      setCapabilitiesError("");
    } catch (err) {
      if (seq !== capabilitiesRequestSeqRef.current) return;
      setCapabilitiesError(errorText(err));
    } finally {
      if (seq === capabilitiesRequestSeqRef.current) setCapabilitiesLoading(false);
    }
  }, []);

  const pushToast = useCallback((kind: Toast["kind"], message: string, title?: string, action?: Toast["action"]) => {
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message, title, action }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6000);
  }, []);

  const copyText = useCallback(
    async (text: string, okMessage: string) => {
      try {
        await unwrap(api.writeClipboard(text));
        pushToast("success", okMessage);
      } catch (err) {
        pushToast("error", errorText(err), t("复制失败"));
      }
    },
    [pushToast],
  );

  const clearPresentation = useCallback((ws: string) => {
    if (!ws) return;
    const key = normalizePath(ws);
    setPresentationByWorkspace((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const clearAllPresentation = useCallback(() => {
    setPresentationByWorkspace((prev) => (Object.keys(prev).length > 0 ? {} : prev));
  }, []);

  const activeTheme = normalizeTheme(settings?.theme);
  const appearanceMode = resolveTheme(activeTheme, systemDark).mode;
  const activeFontSize = normalizeFontSize(settings?.fontSize);
  const compactMode = settings?.compactMode === true;
  const settingsLoaded = settings !== null;

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(media.matches);
    onChange();
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!settingsLoaded) return;
    const root = document.documentElement;
    root.dataset.theme = activeTheme;
    root.dataset.mode = appearanceMode;
    root.style.colorScheme = appearanceMode;
    void api.setAppearance(activeTheme).catch(() => undefined);
  }, [settingsLoaded, activeTheme, appearanceMode]);

  useEffect(() => {
    if (!settingsLoaded) return;
    applyAppearanceDataset(document.documentElement, activeFontSize, compactMode);
  }, [settingsLoaded, activeFontSize, compactMode]);

  const selectTheme = useCallback(
    async (nextTheme: ThemeId) => {
      const prev = settingsRef.current;
      if (!prev || prev.theme === nextTheme) return;
      const requestId = ++themeRequestRef.current;
      const optimistic: Settings = { ...prev, theme: nextTheme };
      settingsRef.current = optimistic;
      setSettings(optimistic);
      try {
        const saved = await unwrap(api.saveSettings({ theme: nextTheme }));
        persistedThemeRef.current = normalizeTheme(saved.theme);
        if (themeRequestRef.current !== requestId) return;
        const current = settingsRef.current;
        const merged: Settings = { ...(current ?? saved), theme: normalizeTheme(saved.theme) };
        settingsRef.current = merged;
        setSettings(merged);
      } catch (err) {
        if (themeRequestRef.current !== requestId) return;
        const current = settingsRef.current;
        if (current) {
          const reverted = rollbackTheme(current, persistedThemeRef.current);
          settingsRef.current = reverted;
          setSettings(reverted);
        }
        pushToast("error", errorText(err), t("保存外观失败"));
      }
    },
    [pushToast],
  );

  const selectFontSize = useCallback(
    async (nextFontSize: FontSizeLevel) => {
      const level = normalizeFontSize(nextFontSize);
      const prev = settingsRef.current;
      if (!prev || normalizeFontSize(prev.fontSize) === level) return;
      const requestId = ++fontSizeRequestRef.current;
      const optimistic: Settings = { ...prev, fontSize: level };
      settingsRef.current = optimistic;
      setSettings(optimistic);
      try {
        const saved = await unwrap(api.saveSettings({ fontSize: level }));
        persistedFontSizeRef.current = normalizeFontSize(saved.fontSize);
        if (fontSizeRequestRef.current !== requestId) return;
        const current = settingsRef.current;
        const merged: Settings = { ...(current ?? saved), fontSize: normalizeFontSize(saved.fontSize) };
        settingsRef.current = merged;
        setSettings(merged);
      } catch (err) {
        if (fontSizeRequestRef.current !== requestId) return;
        const current = settingsRef.current;
        if (current) {
          const reverted: Settings = { ...current, fontSize: persistedFontSizeRef.current };
          settingsRef.current = reverted;
          setSettings(reverted);
        }
        pushToast("error", errorText(err), t("保存外观失败"));
      }
    },
    [pushToast],
  );

  const toggleCompact = useCallback(
    async (enabled: boolean) => {
      const next = enabled === true;
      const prev = settingsRef.current;
      if (!prev || (prev.compactMode === true) === next) return;
      const requestId = ++compactRequestRef.current;
      const optimistic: Settings = { ...prev, compactMode: next };
      settingsRef.current = optimistic;
      setSettings(optimistic);
      try {
        const saved = await unwrap(api.saveSettings({ compactMode: next }));
        persistedCompactRef.current = saved.compactMode === true;
        if (compactRequestRef.current !== requestId) return;
        const current = settingsRef.current;
        const merged: Settings = { ...(current ?? saved), compactMode: saved.compactMode === true };
        settingsRef.current = merged;
        setSettings(merged);
      } catch (err) {
        if (compactRequestRef.current !== requestId) return;
        const current = settingsRef.current;
        if (current) {
          const reverted: Settings = { ...current, compactMode: persistedCompactRef.current };
          settingsRef.current = reverted;
          setSettings(reverted);
        }
        pushToast("error", errorText(err), t("保存外观失败"));
      }
    },
    [pushToast],
  );

  const disableLoadingTips = useCallback(() => {
    const current = settingsRef.current;
    if (!current || current.loadingTips === false) return;
    const optimistic: Settings = { ...current, loadingTips: false };
    settingsRef.current = optimistic;
    setSettings(optimistic);
    void unwrap(api.saveSettings({ loadingTips: false }))
      .then((saved) => {
        const merged: Settings = { ...(settingsRef.current ?? saved), loadingTips: saved.loadingTips !== false };
        settingsRef.current = merged;
        setSettings(merged);
      })
      .catch((err) => {
        const reverted = settingsRef.current;
        if (reverted) {
          const restored: Settings = { ...reverted, loadingTips: true };
          settingsRef.current = restored;
          setSettings(restored);
        }
        pushToast("error", errorText(err), t("保存设置失败"));
      });
  }, [pushToast]);

  const refreshSessions = useCallback(async (): Promise<SessionInfo[] | null> => {
    try {
      const titleAtStart = currentRef.current.title;
      const list = await unwrap(api.listSessions());
      setSessions(list);
      const cur = currentRef.current;
      const found = cur.id ? list.find((session) => session.id === cur.id) : undefined;
      if (cur.title === titleAtStart && found?.title && found.title !== cur.title) {
        const updated = { ...cur, title: found.title };
        currentRef.current = updated;
        setCurrent((prev) => (prev.id === cur.id ? { ...prev, title: found.title } : prev));
      }
      return list;
    } catch {
      return null;
    }
  }, []);

  const scheduleSessionsRefresh = useCallback(() => {
    if (sessionsTimerRef.current) window.clearTimeout(sessionsTimerRef.current);
    sessionsTimerRef.current = window.setTimeout(() => {
      sessionsTimerRef.current = null;
      void refreshSessions();
    }, 350);
  }, [refreshSessions]);

  const viewRef = useRef<ViewMode>(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  const refreshAutomations = useCallback(async (): Promise<AutomationSnapshot | null> => {
    setAutomationsLoading(true);
    try {
      const snapshot = await unwrap(api.listAutomations());
      setAutomationSnapshot(snapshot);
      scheduleSessionsRefresh();
      const seen = notifiedAutomationPendingRef.current;
      const currentIds = new Set(snapshot.pendingUi.map((item) => item.runId));
      for (const id of [...seen]) if (!currentIds.has(id)) seen.delete(id);
      for (const item of snapshot.pendingUi) {
        if (seen.has(item.runId)) continue;
        seen.add(item.runId);
        if (viewRef.current !== "automations") {
          pushToast("info", t("有自动化任务等待确认"), t("自动化"));
        }
      }
      return snapshot;
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : String(err), t("自动化"));
      return null;
    } finally {
      setAutomationsLoading(false);
    }
  }, [pushToast, scheduleSessionsRefresh]);

  useEffect(() => {
    void refreshAutomations();
    const unsubscribe = api.onAutomationsChanged(() => {
      if (automationRefreshTimerRef.current) window.clearTimeout(automationRefreshTimerRef.current);
      automationRefreshTimerRef.current = window.setTimeout(() => {
        automationRefreshTimerRef.current = null;
        void refreshAutomations();
      }, 200);
    });
    return () => {
      unsubscribe();
      if (automationRefreshTimerRef.current) window.clearTimeout(automationRefreshTimerRef.current);
    };
  }, [refreshAutomations]);

  const persistSessionStatus = useCallback(
    (sessionId: string | undefined, status: SessionStatus, reason?: string): Promise<void> => {
      if (!sessionId) return Promise.resolve();
      setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, status } : s)));
      const write = async () => {
        try {
          await api.setSessionStatus(sessionId, status, reason);
        } catch {
          /* status persistence must not break a turn */
        }
      };
      statusWriteRef.current = statusWriteRef.current.then(write, write);
      return statusWriteRef.current;
    },
    [],
  );

  const cmd = useCallback(async (ws: string, command: Record<string, unknown>): Promise<unknown> => {
    return unwrap(api.kernelCommand(ws, command));
  }, []);

  const runAutoresearchCommand = useCallback(
    async (command: string): Promise<string> => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!ws || kernelStatusRef.current !== "ready") {
        throw new Error(t("请先打开一个会话后再操作 Autoresearch"));
      }
      const capture: string[] = [];
      commandCaptureRef.current = capture;
      try {
        await cmd(ws, { type: "prompt", message: command });
        await sleep(200);
        return capture.join("\n").trim();
      } finally {
        if (commandCaptureRef.current === capture) commandCaptureRef.current = null;
      }
    },
    [cmd],
  );

  const refreshAutoresearch = useCallback(async (): Promise<void> => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (!ws) {
      setAutoresearchSnapshot(null);
      setAutoresearchError("");
      return;
    }
    setAutoresearchLoading(true);
    try {
      const data = await unwrap(api.autoresearchSnapshot(ws, currentRef.current.file));
      if ((currentRef.current.workspace || activeWorkspaceRef.current) !== ws) return;
      setAutoresearchSnapshot(data);
      setAutoresearchError("");
    } catch (err) {
      setAutoresearchError(errorText(err));
    } finally {
      setAutoresearchLoading(false);
    }
  }, []);

  useEffect(() => {
    if (running) return;
    void refreshAutoresearch();
  }, [current.file, current.workspace, activeWorkspace, kernelStatus, running, refreshAutoresearch]);

  const runMemoryCommand = useCallback(
    async (command: string): Promise<string> => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!ws || kernelStatusRef.current !== "ready") {
        throw new Error(t("请先打开一个会话后再操作记忆"));
      }
      const capture: string[] = [];
      commandCaptureRef.current = capture;
      try {
        await cmd(ws, { type: "prompt", message: command });
        await sleep(150);
        return capture.join("\n").trim();
      } finally {
        if (commandCaptureRef.current === capture) commandCaptureRef.current = null;
      }
    },
    [cmd],
  );

  const loadRoleData = useCallback(
    async (ws: string): Promise<RoleMatrixData> => {
      const active = currentRef.current.workspace || activeWorkspaceRef.current || "";
      if (kernelStatusRef.current !== "ready" || !active || !samePath(ws, active)) {
        return { models: [], assignments: {}, source: "none" };
      }
      try {
        const [available, picker] = await Promise.all([
          cmd(ws, { type: "get_available_models" }),
          cmd(ws, { type: "get_model_picker", query: "", limit: 500 }),
        ]);
        return {
          models: parseAvailableModels(available),
          assignments: resolveRoleAssignments(parsePicker(picker).rows),
          source: "kernel",
        };
      } catch {
        return { models: [], assignments: {}, source: "none" };
      }
    },
    [cmd],
  );

  const loadContextUsageDetails = useCallback(async (): Promise<ContextUsageDetails | null> => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (!ws) return null;
    const seq = switchSeqRef.current;
    const [stData, msgData] = await Promise.all([
      cmd(ws, { type: "get_state" }),
      cmd(ws, { type: "get_messages" }),
    ]);
    if (seq !== switchSeqRef.current) return null;
    const st = parseState(stData);
    if (!st?.contextUsage) return null;
    const messages = isRecord(msgData) && Array.isArray(msgData.messages) ? msgData.messages : [];
    return buildContextUsageDetails({
      systemPrompt: st.systemPrompt,
      tools: st.dumpTools,
      messages,
      tokens: st.contextUsage.tokens,
      contextWindow: st.contextUsage.contextWindow,
    });
  }, [cmd]);

  const commitSubagents = useCallback((next: Record<string, SubagentEntry>) => {
    subagentsRef.current = next;
    setSubagents(next);
  }, []);

  const resetSubagents = useCallback(() => {
    subagentEpochRef.current += 1;
    subagentLiveSeqRef.current = 0;
    subagentsRef.current = {};
    setSubagents({});
    setSelectedSubagentId(null);
  }, []);

  const upsertSubagentInfo = useCallback(
    (info: SubagentInfo) => {
      const prev = subagentsRef.current[info.id];
      const merged = mergeSubagentInfo(prev, info);
      const base: SubagentEntry = prev ?? {
        ...merged,
        messages: [],
        toolStates: {},
        openKey: null,
        transcriptLoaded: false,
        transcriptLoading: false,
      };
      commitSubagents({
        ...subagentsRef.current,
        [info.id]: { ...base, ...merged },
      });
    },
    [commitSubagents],
  );

  const seedSubagentsFromKernel = useCallback(
    async (ws: string, expectedSeq?: number) => {
      try {
        const data = await cmd(ws, { type: "get_subagents" });
        if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return;
        if (!isRecord(data) || !Array.isArray(data.subagents)) return;
        for (const item of data.subagents) {
          const info = parseSubagentSnapshot(item);
          if (info) upsertSubagentInfo(info);
        }
      } catch {
        /* subagent event frames remain the fallback */
      }
    },
    [cmd, upsertSubagentInfo],
  );

  const loadSessionSubagents = useCallback(
    async (file: string | undefined, expectedSeq?: number) => {
      if (!file) return;
      try {
        const transcripts = await unwrap(api.getSessionSubagents(file));
        if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return;
        if (transcripts.length === 0) return;
        const next: Record<string, SubagentEntry> = { ...subagentsRef.current };
        transcripts.forEach((transcript, index) => {
          const info = subagentInfoFromTranscript(transcript, index);
          const existing = next[info.id];
          if (existing) {
            next[info.id] = { ...existing, ...mergeSubagentInfo(info, existing) };
          } else {
            next[info.id] = {
              ...info,
              messages: [],
              toolStates: {},
              openKey: null,
              transcriptLoaded: false,
              transcriptLoading: false,
            };
          }
        });
        commitSubagents(next);
      } catch {
        /* historical subagent roster is optional */
      }
    },
    [commitSubagents],
  );

  const refreshSubagentTranscript = useCallback(
    async (id: string) => {
      const entry = subagentsRef.current[id];
      if (!entry || entry.transcriptLoaded || entry.transcriptLoading) return;
      const epoch = subagentEpochRef.current;
      commitSubagents({
        ...subagentsRef.current,
        [id]: { ...entry, transcriptLoading: true },
      });
      try {
        let data: unknown;
        if (entry.sessionFile) {
          const history = await unwrap(api.getSessionSubagentMessages(entry.sessionFile));
          data = { messages: history };
        } else {
          const ws = currentRef.current.workspace || activeWorkspaceRef.current;
          if (!ws) throw new Error(t("当前没有可用的工作区"));
          data = await cmd(ws, { type: "get_subagent_messages", subagentId: id });
        }
        if (epoch !== subagentEpochRef.current) return;
        const history = parseMessages(data);
        const cur = subagentsRef.current[id];
        if (!cur) return;
        commitSubagents({
          ...subagentsRef.current,
          [id]: {
            ...cur,
            messages: mergeSubagentMessages(history, cur.messages, id),
            transcriptLoaded: true,
            transcriptLoading: false,
          },
        });
      } catch {
        if (epoch !== subagentEpochRef.current) return;
        const cur = subagentsRef.current[id];
        if (!cur) return;
        commitSubagents({
          ...subagentsRef.current,
          [id]: { ...cur, transcriptLoading: false },
        });
      }
    },
    [cmd, commitSubagents],
  );

  const selectSubagent = useCallback(
    (id: string) => {
      if (!subagentsRef.current[id]) return;
      setSelectedSubagentId(id);
      setSessionMenuOpen(false);
      setSessionInfoOpen(false);
      void refreshSubagentTranscript(id);
    },
    [refreshSubagentTranscript],
  );

  const closeSubagent = useCallback(() => {
    setSelectedSubagentId(null);
  }, []);

  const applySubagentEvent = useCallback(
    (payload: unknown) => {
      const parsed = parseSubagentEventPayload(payload);
      if (!parsed) return;
      const { id, event } = parsed;
      const cur = subagentsRef.current[id];
      if (!cur) return;
      if (event.type === "agent_start") {
        if (cur.status !== "running") {
          commitSubagents({
            ...subagentsRef.current,
            [id]: { ...cur, status: "running", lastUpdate: Date.now() },
          });
        }
        return;
      }
      const state = { messages: cur.messages, toolStates: cur.toolStates, openKey: cur.openKey };
      const updated = reduceSubagentEvent(state, event, () => `sub:${id}:live:${++subagentLiveSeqRef.current}`);
      if (updated === state) return;
      commitSubagents({
        ...subagentsRef.current,
        [id]: {
          ...cur,
          messages: updated.messages,
          toolStates: updated.toolStates,
          openKey: updated.openKey,
        },
      });
    },
    [commitSubagents],
  );

  const markSubagentsInterrupted = useCallback(() => {
    const current = subagentsRef.current;
    let changed = false;
    const next: Record<string, SubagentEntry> = {};
    for (const [id, entry] of Object.entries(current)) {
      if (isSubagentActive(entry.status)) {
        next[id] = { ...entry, status: "failed", lastUpdate: Date.now() };
        changed = true;
      } else {
        next[id] = entry;
      }
    }
    if (changed) commitSubagents(next);
  }, [commitSubagents]);

  const ensureKernel = useCallback(async (ws: string): Promise<boolean> => {
    if (!ws) return false;
    setKernelStatus((prev) => (prev === "ready" ? "ready" : "starting"));
    try {
      await unwrap(api.ensureKernel(ws));
      try {
        await cmd(ws, { type: "set_subagent_subscription", level: "events" });
      } catch {
        /* kernels without subagent events still serve transcript reads */
      }
      setKernelStatus("ready");
      kernelStatusRef.current = "ready";
      setKernelError("");
      return true;
    } catch (err) {
      const msg = errorText(err);
      setKernelStatus("error");
      kernelStatusRef.current = "error";
      setKernelError(msg);
      pushToast("error", msg, t("执行内核启动失败"));
      return false;
    }
  }, [cmd, pushToast]);

  const applyThinkingDefault = useCallback(
    async (ws: string) => {
      const level = settingsRef.current?.thinkingLevel;
      if (!level || level === "auto") return;
      try {
        await cmd(ws, { type: "set_thinking_level", level });
      } catch {
        /* session keeps its own level */
      }
    },
    [cmd],
  );

  const refreshState = useCallback(
    async (ws: string, expectedSeq?: number) => {
      const st = parseState(await cmd(ws, { type: "get_state" }));
      if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return null;
      setKernelState(st);
      kernelStateRef.current = st;
      if (st) {
        setCurrent((prev) => {
          if (!samePath(prev.workspace, ws)) return prev;
          const next = {
            ...prev,
            file: st.sessionFile ?? prev.file,
            id: st.sessionId ?? prev.id,
            title: st.sessionName || prev.title,
          };
          currentRef.current = next;
          return next;
        });
      }
      return st;
    },
    [cmd],
  );

  const scheduleAdvisorStateRefresh = useCallback(
    (ws: string) => {
      if (advisorRefreshTimerRef.current != null) window.clearTimeout(advisorRefreshTimerRef.current);
      advisorRefreshTimerRef.current = window.setTimeout(() => {
        advisorRefreshTimerRef.current = null;
        if (kernelStatusRef.current !== "ready") return;
        void refreshState(ws, switchSeqRef.current).catch(() => undefined);
      }, 350);
    },
    [refreshState],
  );

  const applyGoalState = useCallback((next: GoalModeState | null) => {
    const prev = kernelStateRef.current;
    if (!prev) return;
    const updated = { ...prev, goal: next };
    kernelStateRef.current = updated;
    setKernelState(updated);
  }, []);

  const applyLoopState = useCallback((next: LoopState | null) => {
    const prev = kernelStateRef.current;
    if (!prev) return;
    const updated = { ...prev, loop: next };
    kernelStateRef.current = updated;
    setKernelState(updated);
  }, []);

  const appendTtsrEvent = useCallback((rules: TtsrRule[]) => {
    const sessionId = currentRef.current.id || "";
    const now = Date.now();
    setTtsrEvents((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.sessionId === sessionId && now - last.timestamp < 1500) {
        return [...prev.slice(0, -1), { ...last, timestamp: now, rules: mergeTtsrRules(last.rules, rules) }];
      }
      const next = [...prev, { id: `ttsr-${++ttsrSeqRef.current}`, sessionId, timestamp: now, rules }];
      return next.slice(-20);
    });
  }, []);

  useEffect(() => {
    if (kernelStatus !== "ready") setAdvisorCatchup(false);
  }, [kernelStatus]);

  useEffect(
    () => () => {
      if (advisorRefreshTimerRef.current != null) {
        window.clearTimeout(advisorRefreshTimerRef.current);
        advisorRefreshTimerRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    if (view !== "chat" || isNewTaskView || loadingSession || kernelStatus !== "ready") {
      setBackgroundJobs((prev) => (prev.length > 0 ? [] : prev));
      return;
    }
    const ws = current.workspace;
    const sessionId = current.id;
    if (!ws) return;
    let canceled = false;
    const refreshJobs = async () => {
      try {
        const data = await cmd(ws, { type: "get_jobs" });
        if (canceled) return;
        const cur = currentRef.current;
        if (!samePath(cur.workspace, ws) || (sessionId && cur.id && cur.id !== sessionId)) return;
        const jobs = parseBackgroundJobs(data);
        setBackgroundJobs((prev) => (sameBackgroundJobs(prev, jobs) ? prev : jobs));
      } catch {
        /* keep the last known list; a dead kernel clears through its status */
      }
    };
    void refreshJobs();
    // Fast while a turn or job is active; slower polling still finds jobs after a renderer reload.
    const pollMs = running || backgroundJobs.length > 0 ? 1000 : 5000;
    const timer = window.setInterval(() => void refreshJobs(), pollMs);
    return () => {
      canceled = true;
      window.clearInterval(timer);
    };
  }, [cmd, current.id, current.workspace, backgroundJobs.length, isNewTaskView, kernelStatus, loadingSession, running, view]);

  const refreshBranchEntryIds = useCallback(
    async (ws: string, expectedSeq?: number) => {
      try {
        const [data, entriesData] = await Promise.all([
          cmd(ws, { type: "get_branch_messages" }),
          cmd(ws, { type: "get_entries" }).catch(() => null),
        ]);
        if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return;
        const branchMessages = parseBranchMessages(data);
        const filtered =
          isRecord(entriesData) && Array.isArray(entriesData.entries)
            ? filterBranchMessages(branchMessages, entriesData.entries, entriesData.leafId)
            : branchMessages;
        setBranchEntryIds(assignBranchEntryIds(messagesRef.current, filtered));
      } catch {
        /* branch mapping is optional; message actions stay hidden when unavailable */
      }
    },
    [cmd],
  );

  const loadSessionHistory = useCallback(
    async (ws: string, expectedSeq?: number) => {
      clearAllPresentation();
      setAdvisorCatchup(false);
      setSessionExport(null);
      setSessionShare(null);
      setEditResolutions({});
      setBranchEntryIds({});
      const [stData, msgData, cmdData, branchData, entriesData] = await Promise.all([
        cmd(ws, { type: "get_state" }),
        cmd(ws, { type: "get_messages" }),
        cmd(ws, { type: "get_available_commands" }),
        cmd(ws, { type: "get_branch_messages" }).catch(() => null),
        cmd(ws, { type: "get_entries" }).catch(() => null),
      ]);
      if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return;
      const st = parseState(stData);
      const list = parseMessages(msgData).map((m, i) => toUiMessage(m, `hist:${i}`));
      setKernelState(st);
      kernelStateRef.current = st;
      setMessages(list);
      messagesRef.current = list;
      const branchMessages = parseBranchMessages(branchData);
      const currentBranchMessages =
        isRecord(entriesData) && Array.isArray(entriesData.entries)
          ? filterBranchMessages(branchMessages, entriesData.entries, entriesData.leafId)
          : branchMessages;
      setBranchEntryIds(assignBranchEntryIds(list, currentBranchMessages));
      setCommands(parseCommands(cmdData));
      setToolStates({});
      setRunning(!!st?.isStreaming);
      if (!st?.isStreaming) {
        setTurnDuration(null);
        turnStartRef.current = null;
      } else if (!turnStartRef.current) {
        turnStartRef.current = Date.now();
        setElapsedMs(0);
      }
      if (st) {
        setCurrent((prev) => {
          if (!samePath(prev.workspace, ws)) return prev;
          const next = {
            ...prev,
            file: st.sessionFile ?? prev.file,
            id: st.sessionId ?? prev.id,
            title: st.sessionName || prev.title,
          };
          currentRef.current = next;
          return next;
        });
      }
      if (st?.isStreaming && st.sessionId) {
        const planning = st.planModeEnabled === true;
        activeTurnsRef.current.set(normalizePath(ws), { sessionId: st.sessionId, planning });
        void persistSessionStatus(st.sessionId, planning ? "planning" : "working", "streaming_resumed");
        scheduleSessionsRefresh();
      }
    },
    [clearAllPresentation, cmd, persistSessionStatus, scheduleSessionsRefresh],
  );

  const updatePendingUi = useCallback(
    (updater: (prev: PendingUiRequest[]) => PendingUiRequest[]) => {
      const next = updater(pendingUiRef.current);
      pendingUiRef.current = next;
      setPendingUi(next);
    },
    [],
  );

  const cancelPendingUiForWorkspace = useCallback(
    (workspace: string) => {
      if (!workspace) return;
      const items = pendingUiRef.current.filter((item) => samePath(item.workspace, workspace));
      if (items.length === 0) return;
      updatePendingUi((prev) => prev.filter((item) => !samePath(item.workspace, workspace)));
      for (const item of items) {
        void api
          .uiResponse(item.workspace, { type: "extension_ui_response", id: item.request.id, cancelled: true })
          .catch(() => undefined);
      }
    },
    [updatePendingUi],
  );

  const markDisposing = useCallback((key: string) => {
    disposingWorkspacesRef.current.add(key);
    window.setTimeout(() => disposingWorkspacesRef.current.delete(key), 3000);
  }, []);

  const prepareNewTaskWorkspace = useCallback(
    async (groupWs: string, gitOptions?: NewTaskGitOptions): Promise<NewTaskWorkspaceResult> => {
      if (!gitOptions?.useWorktree) {
        if (!shouldGenerateTaskDir(settingsRef.current, groupWs, false)) {
          return { ok: true, runWs: groupWs, rollback: async () => undefined };
        }
        let created: string | undefined;
        try {
          const result = await unwrap(api.generateTaskDir());
          created = result.path;
          return {
            ok: true,
            runWs: result.path,
            taskDir: result.path,
            rollback: async () => {
              if (!created) return;
              const current = created;
              created = undefined;
              markDisposing(normalizePath(current));
              await api.disposeKernel(current).catch(() => undefined);
              await api.discardTaskDir(current).catch(() => undefined);
            },
          };
        } catch (err) {
          return { ok: false, kind: "error", title: t("无法创建任务文件夹"), message: errorText(err) };
        }
      }
      if (!gitOptions.baseBranch) {
        return { ok: false, kind: "warning", message: t("请选择 Worktree 的基础分支") };
      }
      let created: WorktreeCreateResult | undefined;
      try {
        const result = await unwrap(api.gitCreateWorktree(groupWs, gitOptions.baseBranch));
        created = result;
        const worktree: SessionWorktreeInfo = {
          path: result.worktreePath,
          branch: result.taskBranch,
          baseBranch: result.baseBranch,
          repoCwd: result.repoCwd,
          ...(result.baseRef ? { baseRef: result.baseRef } : {}),
        };
        return {
          ok: true,
          runWs: result.worktreePath,
          worktree,
          rollback: async () => {
            if (!created) return;
            const current = created;
            created = undefined;
            markDisposing(normalizePath(current.worktreePath));
            await api.disposeKernel(current.worktreePath).catch(() => undefined);
            await api
              .gitRemoveWorktree(current.repoCwd, current.worktreePath, current.taskBranch)
              .catch(() => undefined);
          },
        };
      } catch (err) {
        return { ok: false, kind: "error", title: t("无法创建 Worktree"), message: errorText(err) };
      }
    },
    [markDisposing],
  );

  const resetChatForCli = useCallback(() => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (ws) cancelPendingUiForWorkspace(ws);
    clearAllPresentation();
    resetSubagents();
    setBranchEntryIds({});
    setSessionActionBusy(null);
    setInput("");
    setMessages([]);
    messagesRef.current = [];
    setBackgroundJobs([]);
    setToolStates({});
    setRunning(false);
    runningRef.current = false;
    turnStartRef.current = null;
    setTurnDuration(null);
    setElapsedMs(0);
    setKernelState(null);
    kernelStateRef.current = null;
    setCommands([]);
    setKernelError("");
    setKernelStatus("idle");
    kernelStatusRef.current = "idle";
    setSessionMenuOpen(false);
    setSessionInfoOpen(false);
  }, [cancelPendingUiForWorkspace, clearAllPresentation, resetSubagents]);

  const stopCli = useCallback(async () => {
    const token = cliStartTokenRef.current.next();
    const pending = cliPendingStartRef.current;
    if (pending) {
      try {
        await pending;
      } catch {
        /* failed starts leave nothing to stop */
      }
    }
    const rt = cliRuntimeRef.current;
    if (!rt) {
      if (cliStartTokenRef.current.isCurrent(token)) setCliStarting(false);
      return;
    }
    let sessionFile = rt.file;
    const stopping = !rt.exited;
    if (stopping) cliStoppingRef.current.add(rt.id);
    try {
      const result = await unwrap(api.cliStop(rt.id));
      if (result.sessionFile) sessionFile = result.sessionFile;
    } catch {
      /* stop is best-effort; the PTY exits on its own if the id is gone */
    } finally {
      if (stopping) cliStoppingRef.current.delete(rt.id);
    }
    const latest = currentRef.current;
    if (sessionFile && latest.id === rt.sessionId && latest.file !== sessionFile) {
      const updated = { ...latest, file: sessionFile };
      currentRef.current = updated;
      setCurrent((prev) => (prev.id === rt.sessionId ? { ...prev, file: sessionFile } : prev));
    }
    if (sessionFile && latest.id === rt.sessionId && latest.title) {
      try {
        await unwrap(api.updateSessionTitleSlot(sessionFile, latest.title));
        scheduleSessionsRefresh();
      } catch {
        /* title is optional */
      }
    }
    if (cliRuntimeRef.current?.id === rt.id) {
      cliRuntimeRef.current = null;
      setCliRuntime(null);
    }
    if (cliStartTokenRef.current.isCurrent(token)) setCliStarting(false);
  }, [scheduleSessionsRefresh]);

  const rememberSessionMode = useCallback(async (sessionId: string | undefined, mode: SessionMode) => {
    if (!sessionId) return;
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, mode } : s)));
    try {
      await api.setSessionMode(sessionId, mode);
    } catch {
      /* session mode persistence is best-effort */
    }
  }, []);

  const startCliSession = useCallback(
    async (request: {
      workspace: string;
      sessionId: string;
      sessionFile?: string;
      prompt?: string;
    }): Promise<CliRuntimeState> => {
      const token = cliStartTokenRef.current.next();
      const previous = cliPendingStartRef.current;
      setCliError("");
      setCliStarting(true);
      const startTask = (async (): Promise<CliRuntimeState> => {
        if (previous) {
          try {
            await previous;
          } catch {
            /* previous start failed or was canceled */
          }
        }
        if (!cliStartTokenRef.current.isCurrent(token)) throw new Error(CLI_START_CANCELED);
        const existing = cliRuntimeRef.current;
        if (existing && !existing.exited) {
          cliStoppingRef.current.add(existing.id);
          try {
            await api.cliStop(existing.id);
          } catch {
            /* ignore */
          }
          cliStoppingRef.current.delete(existing.id);
          if (cliRuntimeRef.current?.id === existing.id) {
            cliRuntimeRef.current = null;
            setCliRuntime(null);
          }
        }
        // An exited runtime stays mounted (exit overlay) until the new runtime replaces it.
        if (!cliStartTokenRef.current.isCurrent(token)) throw new Error(CLI_START_CANCELED);
        const data = await unwrap(
          api.cliStart({
            workspace: request.workspace,
            sessionId: request.sessionId,
            ...(request.sessionFile ? { sessionFile: request.sessionFile } : {}),
            ...(request.prompt?.trim() ? { prompt: request.prompt } : {}),
            cols: 120,
            rows: 36,
            theme: readTerminalTheme().isDark ? "dark" : "light",
          }),
        );
        if (!cliStartTokenRef.current.isCurrent(token)) {
          await api.cliStop(data.id).catch(() => undefined);
          throw new Error(CLI_START_CANCELED);
        }
        const runtime: CliRuntimeState = {
          id: data.id,
          sessionId: data.sessionId,
          workspace: request.workspace,
          ...(data.sessionFile ? { file: data.sessionFile } : {}),
          exited: false,
          exitCode: null,
        };
        const latest = currentRef.current;
        if (data.sessionFile && latest.id === data.sessionId && latest.file !== data.sessionFile) {
          const updated = { ...latest, file: data.sessionFile };
          currentRef.current = updated;
          setCurrent((prev) => (prev.id === data.sessionId ? { ...prev, file: data.sessionFile } : prev));
        }
        cliRuntimeRef.current = runtime;
        setCliRuntime(runtime);
        return runtime;
      })();
      cliPendingStartRef.current = startTask;
      try {
        return await startTask;
      } finally {
        if (cliPendingStartRef.current === startTask) cliPendingStartRef.current = null;
        if (cliStartTokenRef.current.isCurrent(token)) setCliStarting(false);
      }
    },
    [],
  );

  const restartCliSession = useCallback(async () => {
    const cur = currentRef.current;
    const ws = cur.workspace || activeWorkspaceRef.current;
    if (!ws || !cur.id) return;
    try {
      await startCliSession({ workspace: ws, sessionId: cur.id, ...(cur.file ? { sessionFile: cur.file } : {}) });
    } catch (err) {
      if (errorText(err) === CLI_START_CANCELED) return;
      const msg = errorText(err);
      setCliError(msg);
      pushToast("error", msg, t("重启 CLI 会话失败"));
    }
  }, [pushToast, startCliSession]);

  const switchKernelToCurrent = useCallback(
    async (ws: string, cur: CurrentSession, seq: number): Promise<boolean> => {
      let switched = false;
      if (cur.file) {
        try {
          await cmd(ws, { type: "switch_session", sessionPath: cur.file });
          switched = true;
        } catch {
          switched = false;
        }
      }
      if (!switched) {
        if (!cur.id) throw new Error(t("缺少当前会话标识"));
        await cmd(ws, { type: "new_session", sessionId: cur.id });
      }
      if (seq !== switchSeqRef.current) return false;
      await loadSessionHistory(ws, seq);
      if (seq !== switchSeqRef.current) return false;
      void loadSessionSubagents(cur.file, seq);
      void seedSubagentsFromKernel(ws, seq);
      return true;
    },
    [cmd, loadSessionHistory, loadSessionSubagents, seedSubagentsFromKernel],
  );

  const switchCliToChat = useCallback(async () => {
    if (sessionModeRef.current !== "cli" || modeBusyRef.current) return;
    modeBusyRef.current = true;
    const seq = ++switchSeqRef.current;
    setModeSwitching(true);
    try {
      await stopCli();
      const cur = currentRef.current;
      const ws = cur.workspace || activeWorkspaceRef.current;
      if (!ws) return;
      setNewTaskActive(false);
      setSessionMode("chat");
      sessionModeRef.current = "chat";
      setLoadingSession(true);
      const ok = await ensureKernel(ws);
      if (!ok || seq !== switchSeqRef.current) return;
      const loaded = await switchKernelToCurrent(ws, cur, seq);
      if (!loaded || seq !== switchSeqRef.current) return;
      await rememberSessionMode(cur.id, "chat");
      scheduleSessionsRefresh();
    } catch (err) {
      if (seq === switchSeqRef.current && errorText(err) !== CLI_START_CANCELED) {
        pushToast("error", errorText(err), t("切换对话模式失败"));
      }
    } finally {
      if (seq === switchSeqRef.current) setLoadingSession(false);
      setModeSwitching(false);
      modeBusyRef.current = false;
    }
  }, [
    ensureKernel,
    pushToast,
    rememberSessionMode,
    scheduleSessionsRefresh,
    stopCli,
    switchKernelToCurrent,
  ]);

  const switchChatToCli = useCallback(async () => {
    if (sessionModeRef.current !== "chat" || modeBusyRef.current) return;
    const cur = currentRef.current;
    const ws = cur.workspace || activeWorkspaceRef.current;
    if (!ws || !cur.id) {
      pushToast("warning", t("请先启动或打开一个会话，再切换到 CLI 模式"));
      return;
    }
    modeBusyRef.current = true;
    const seq = ++switchSeqRef.current;
    setModeSwitching(true);
    setPendingModeSwitch(null);
    try {
      if (runningRef.current) {
        try {
          await cmd(ws, { type: "abort" });
        } catch {
          /* the kernel is disposed below regardless */
        }
        const deadline = Date.now() + 1500;
        while (runningRef.current && Date.now() < deadline) await sleep(50);
        const key = normalizePath(ws);
        const turn = activeTurnsRef.current.get(key);
        if (turn) {
          activeTurnsRef.current.delete(key);
          void persistSessionStatus(turn.sessionId, "failed", "aborted");
        }
      }
      const key = normalizePath(ws);
      activeTurnsRef.current.delete(key);
      markDisposing(key);
      await api.disposeKernel(ws).catch(() => undefined);
      if (seq !== switchSeqRef.current) return;
      resetChatForCli();
      setNewTaskActive(false);
      setSessionMode("cli");
      sessionModeRef.current = "cli";
      let started: CliRuntimeState;
      try {
        started = await startCliSession({
          workspace: ws,
          sessionId: cur.id,
          ...(cur.file ? { sessionFile: cur.file } : {}),
        });
      } catch (err) {
        if (seq === switchSeqRef.current && errorText(err) !== CLI_START_CANCELED) {
          const msg = errorText(err);
          setCliError(msg);
          pushToast("error", msg, t("启动 CLI 会话失败"));
        }
        return;
      }
      if (seq !== switchSeqRef.current) {
        if (cliRuntimeRef.current?.id === started.id) await stopCli();
        return;
      }
      await rememberSessionMode(cur.id, "cli");
      scheduleSessionsRefresh();
    } finally {
      if (seq === switchSeqRef.current) setModeSwitching(false);
      modeBusyRef.current = false;
    }
  }, [
    cmd,
    markDisposing,
    persistSessionStatus,
    pushToast,
    rememberSessionMode,
    resetChatForCli,
    scheduleSessionsRefresh,
    startCliSession,
    stopCli,
  ]);

  const requestModeChange = useCallback(
    (target: SessionMode) => {
      if (modeBusyRef.current || target === sessionModeRef.current) return;
      if (target === "cli") {
        if (runningRef.current) {
          setPendingModeSwitch("cli");
          return;
        }
        void switchChatToCli();
        return;
      }
      void switchCliToChat();
    },
    [switchChatToCli, switchCliToChat],
  );

  const startNewTask = useCallback(
    async (requestedWorkspace?: string) => {
      switchSeqRef.current += 1;
      setBranchEntryIds({});
      setSessionActionBusy(null);
      modeBusyRef.current = false;
      setModeSwitching(false);
      setPendingModeSwitch(null);
      setCliError("");
      await stopCli();
      const oldWs = currentRef.current.workspace || activeWorkspaceRef.current;
      const oldKey = oldWs ? normalizePath(oldWs) : "";
      const ws =
        requestedWorkspace ||
        activeWorkspaceRef.current ||
        settingsRef.current?.defaultWorkspace ||
        "";
      const activeTurn = oldKey ? activeTurnsRef.current.get(oldKey) : undefined;
      if (oldWs && (activeTurn || running)) {
        if (activeTurn) {
          void persistSessionStatus(activeTurn.sessionId, "failed", "aborted");
          activeTurnsRef.current.delete(oldKey);
        }
        markDisposing(oldKey);
        await api.disposeKernel(oldWs).catch(() => undefined);
      }
      if (oldWs) cancelPendingUiForWorkspace(oldWs);
      if (ws) cancelPendingUiForWorkspace(ws);
      clearAllPresentation();
      resetSubagents();
      if (!ws) return;
      setActiveWorkspace(ws);
      activeWorkspaceRef.current = ws;
      setView("chat");
      setInput("");
      setMessages([]);
      messagesRef.current = [];
      setBackgroundJobs([]);
      setToolStates({});
      setRunning(false);
      runningRef.current = false;
      turnStartRef.current = null;
      setTurnDuration(null);
      setElapsedMs(0);
      setKernelState(null);
      kernelStateRef.current = null;
      setKernelError("");
      setKernelStatus("idle");
      kernelStatusRef.current = "idle";
      setLoadingSession(false);
      setSessionMode("chat");
      sessionModeRef.current = "chat";
      setNewTaskMode("chat");
      newTaskModeRef.current = "chat";
      setNewTaskActive(true);
      const blank: CurrentSession = { workspace: ws, groupWorkspace: ws, title: "" };
      setCurrent(blank);
      currentRef.current = blank;
      setNewTaskWorkspace(ws);
      newTaskWorkspaceRef.current = ws;
      isNewTaskViewRef.current = true;
    },
    [cancelPendingUiForWorkspace, clearAllPresentation, markDisposing, persistSessionStatus, resetSubagents, running, stopCli],
  );

  const startNewTaskRef = useRef(startNewTask);
  useEffect(() => {
    startNewTaskRef.current = startNewTask;
  }, [startNewTask]);
  const startTaskWithPrompt = useCallback(
    (text: string) => {
      if (!isNewTaskViewRef.current) {
        void startNewTask(activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "");
      }
      setNewTaskInput(text);
      setView("chat");
    },
    [startNewTask],
  );
  useEffect(() => {
    return api.onTrayNewTask(() => {
      void startNewTaskRef.current(activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "");
    });
  }, []);

  const openSession = useCallback(
    async (info: SessionInfo) => {
      const seq = ++switchSeqRef.current;
      setBranchEntryIds({});
      setSessionActionBusy(null);
      modeBusyRef.current = false;
      setModeSwitching(false);
      setPendingModeSwitch(null);
      setCliError("");
      await stopCli();
      if (seq !== switchSeqRef.current) return;
      const targetMode: SessionMode = info.mode === "cli" ? "cli" : "chat";
      const groupCwd = info.groupCwd || info.cwd;
      const s = settingsRef.current;
      const groupWorkspace = s?.workspaces.find((ws) => samePath(ws, groupCwd)) ?? s?.defaultWorkspace ?? groupCwd;
      const targetKey = normalizePath(info.cwd);
      if (activeTurnsRef.current.has(targetKey) || (samePath(info.cwd, currentRef.current.workspace) && running)) {
        const turn = activeTurnsRef.current.get(targetKey);
        if (turn) {
          void persistSessionStatus(turn.sessionId, "failed", "aborted");
          activeTurnsRef.current.delete(targetKey);
        }
        markDisposing(targetKey);
        await api.disposeKernel(info.cwd).catch(() => undefined);
      }
      if (seq !== switchSeqRef.current) return;
      setView("chat");
      setActiveWorkspace(groupWorkspace);
      activeWorkspaceRef.current = groupWorkspace;
      setLoadingSession(targetMode === "chat");
      setInput("");
      setMessages([]);
      messagesRef.current = [];
      setBackgroundJobs([]);
      setToolStates({});
      setRunning(false);
      runningRef.current = false;
      turnStartRef.current = null;
      setTurnDuration(null);
      setElapsedMs(0);
      setKernelState(null);
      kernelStateRef.current = null;
      setCommands([]);
      cancelPendingUiForWorkspace(currentRef.current.workspace || activeWorkspaceRef.current);
      cancelPendingUiForWorkspace(info.cwd);
      clearAllPresentation();
      resetSubagents();
      setKernelError("");
      setSessionMode(targetMode);
      sessionModeRef.current = targetMode;
      setNewTaskActive(false);
      const target: CurrentSession = {
        workspace: info.cwd,
        groupWorkspace: groupCwd,
        file: info.file,
        id: info.id,
        title: info.title,
        worktree: info.worktree,
        archivedAt: info.archivedAt,
      };
      setCurrent(target);
      currentRef.current = target;
      if (targetMode === "cli") {
        setKernelStatus("idle");
        kernelStatusRef.current = "idle";
        setSessionMenuOpen(false);
        setSessionInfoOpen(false);
        const pendingTurn = activeTurnsRef.current.get(targetKey);
        if (pendingTurn) {
          void persistSessionStatus(pendingTurn.sessionId, "failed", "aborted");
          activeTurnsRef.current.delete(targetKey);
        }
        try {
          markDisposing(targetKey);
          await api.disposeKernel(info.cwd).catch(() => undefined);
          if (seq !== switchSeqRef.current) return;
          const started = await startCliSession({
            workspace: info.cwd,
            sessionId: info.id,
            sessionFile: info.file,
          });
          if (seq !== switchSeqRef.current) {
            if (cliRuntimeRef.current?.id === started.id) await stopCli();
            return;
          }
          await rememberSessionMode(info.id, "cli");
          setFsRevision((value) => value + 1);
          scheduleSessionsRefresh();
        } catch (err) {
          if (seq === switchSeqRef.current && errorText(err) !== CLI_START_CANCELED) {
            const msg = errorText(err);
            setCliError(msg);
            pushToast("error", msg, t("打开 CLI 会话失败"));
          }
        }
        return;
      }
      setKernelStatus((prev) => (prev === "ready" ? "ready" : "idle"));
      try {
        const ok = await ensureKernel(info.cwd);
        if (!ok || seq !== switchSeqRef.current) return;
        await cmd(info.cwd, { type: "open_session", sessionDir: info.dir, sessionId: info.id });
        if (seq !== switchSeqRef.current) return;
        await loadSessionHistory(info.cwd, seq);
        if (seq !== switchSeqRef.current) return;
        void loadSessionSubagents(info.file, seq);
        void seedSubagentsFromKernel(info.cwd, seq);
      } catch (err) {
        if (seq === switchSeqRef.current) pushToast("error", errorText(err), t("打开会话失败"));
      } finally {
        if (seq === switchSeqRef.current) setLoadingSession(false);
      }
    },
    [
      cancelPendingUiForWorkspace,
      clearAllPresentation,
      cmd,
      ensureKernel,
      loadSessionHistory,
      loadSessionSubagents,
      markDisposing,
      persistSessionStatus,
      pushToast,
      rememberSessionMode,
      resetSubagents,
      running,
      scheduleSessionsRefresh,
      seedSubagentsFromKernel,
      startCliSession,
      stopCli,
    ],
  );

  useEffect(() => {
    const offResolved = api.onRemoteUiResolved(({ requestId }) => {
      updatePendingUi((prev) => prev.filter((item) => item.request.id !== requestId));
    });
    const offOpened = api.onRemoteSessionOpened(({ workspace, session }) => {
      const currentSession = currentRef.current;
      const sameWorkspace = samePath(currentSession.workspace, session.cwd);
      const sameSession = currentSession.id === session.id;
      if (!sameWorkspace || !sameSession) {
        if (runningRef.current) {
          pushToast("info", t("远程已切换会话"));
          return;
        }
        void openSession(session);
        return;
      }
      void loadSessionHistory(workspace || session.cwd, switchSeqRef.current);
    });
    return () => {
      offResolved();
      offOpened();
    };
  }, [loadSessionHistory, openSession, pushToast, updatePendingUi]);

  const finishTurn = useCallback(() => {
    setRunning(false);
    const start = turnStartRef.current;
    if (start) {
      const duration = Date.now() - start;
      setTurnDuration(duration);
      setElapsedMs(duration);
      turnStartRef.current = null;
    }
  }, []);

  const applyMessageEvent = useCallback((kind: "start" | "update" | "end", frame: Record<string, unknown>) => {
    const raw = normalizeRawMessage(frame.message);
    if (!raw) return;
    const streaming = kind !== "end";
    const messageId = typeof frame.messageId === "string" ? frame.messageId : undefined;
    setMessages((prev) => {
      if (messageId) {
        const key = `live:${messageId}`;
        const index = prev.findIndex((m) => m.key === key);
        const next = [...prev];
        if (index >= 0) next[index] = toUiMessage(raw, key, streaming);
        else next.push(toUiMessage(raw, key, streaming));
        return next;
      }
      if (raw.role === "assistant") {
        for (let i = prev.length - 1; i >= 0; i--) {
          if (prev[i].role === "assistant" && prev[i].streaming) {
            const next = [...prev];
            next[i] = toUiMessage(raw, prev[i].key, streaming);
            return next;
          }
        }
      }
      return [...prev, toUiMessage(raw, `live:m-${Date.now()}-${prev.length}`, streaming)];
    });
  }, []);

  const markAgentStarted = useCallback(
    (ws: string) => {
      const turn = activeTurnsRef.current.get(normalizePath(ws));
      if (!turn) return;
      void persistSessionStatus(
        turn.sessionId,
        turn.planning ? "planning" : "working",
        turn.planning ? "plan_mode" : "agent_started",
      );
      scheduleSessionsRefresh();
    },
    [persistSessionStatus, scheduleSessionsRefresh],
  );

  const finalizePromptResult = useCallback(
    (ws: string, frame: Record<string, unknown>) => {
      const key = normalizePath(ws);
      const turn = activeTurnsRef.current.get(key);
      if (!turn) return;
      const result = typeof frame.status === "string" ? frame.status : "";
      if (result === "completed") {
        if (frame.sessionSettled !== false) {
          activeTurnsRef.current.delete(key);
          void persistSessionStatus(turn.sessionId, "completed", "prompt_completed");
          scheduleSessionsRefresh();
        }
        return;
      }
      activeTurnsRef.current.delete(key);
      void persistSessionStatus(turn.sessionId, "failed", result === "aborted" ? "aborted" : "prompt_error");
      scheduleSessionsRefresh();
    },
    [persistSessionStatus, scheduleSessionsRefresh],
  );

  const settleActiveTurn = useCallback(
    (ws: string) => {
      const key = normalizePath(ws);
      const turn = activeTurnsRef.current.get(key);
      if (!turn) return;
      activeTurnsRef.current.delete(key);
      void persistSessionStatus(turn.sessionId, "completed", "session_settled");
      scheduleSessionsRefresh();
    },
    [persistSessionStatus, scheduleSessionsRefresh],
  );

  const failActiveTurn = useCallback(
    (ws: string, reason: string) => {
      const key = normalizePath(ws);
      const turn = activeTurnsRef.current.get(key);
      if (!turn) return;
      activeTurnsRef.current.delete(key);
      void persistSessionStatus(turn.sessionId, "failed", reason);
      scheduleSessionsRefresh();
    },
    [persistSessionStatus, scheduleSessionsRefresh],
  );

  useEffect(() => {
    const offFrame = api.onFrame(({ workspace: ws, frame }) => {
      if (disposingWorkspacesRef.current.has(normalizePath(ws))) return;
      const type = typeof frame.type === "string" ? frame.type : "";
      if (type === "extension_ui_request") {
        const method = typeof frame.method === "string" ? frame.method : "";
        if (method === "setStatus" || method === "setWidget") {
          if (viewRef.current !== "chat" || isNewTaskViewRef.current || sessionModeRef.current !== "chat") return;
          const active = currentRef.current.workspace || activeWorkspaceRef.current;
          if (!active || !samePath(ws, active)) return;
          setPresentationByWorkspace((prev) => {
            const key = normalizePath(ws);
            const currentState = prev[key] ?? emptyPresentation();
            const nextState = applyPresentationFrame(currentState, frame);
            if (nextState === currentState && prev[key]) return prev;
            return { ...prev, [key]: nextState };
          });
          return;
        }
        if (method === "set_editor_text") {
          if (typeof frame.text !== "string") return;
          if (viewRef.current !== "chat" || isNewTaskViewRef.current || sessionModeRef.current !== "chat" || loadingSessionRef.current) return;
          const active = currentRef.current.workspace || activeWorkspaceRef.current;
          if (!active || !samePath(ws, active)) return;
          setInput(frame.text);
          return;
        }
        if (method === "setTitle" || method === "setWorkingMessage") return;
        if (method === "notify") {
          const message = typeof frame.message === "string" ? frame.message : "";
          const notifyType = typeof frame.notifyType === "string" ? frame.notifyType : "info";
          if (message) {
            pushToast(
              notifyType === "error" ? "error" : notifyType === "warning" ? "warning" : "info",
              message,
              "omp",
            );
          }
          return;
        }
        if (method === "open_url") {
          const info = parseOpenUrlFrame(frame);
          if (!info) return;
          if (info.canOpen) {
            void unwrap(api.openExternal(info.copyTarget)).catch((err: unknown) => {
              pushToast("warning", errorText(err), t("打开失败"));
            });
          }
          pushToast("info", info.instructions || info.copyTarget, t("授权链接"), {
            label: t("复制链接"),
            onClick: () => {
              void copyText(info.copyTarget, t("已复制链接"));
            },
          });
          return;
        }
        if (method === "cancel") {
          const targetId = typeof frame.targetId === "string" ? frame.targetId : "";
          updatePendingUi((prev) => prev.filter((item) => item.request.id !== targetId));
          return;
        }
        if (["select", "confirm", "input", "editor", "ask", "form"].includes(method)) {
          const req = parseUiRequest(frame);
          if (req) {
            updatePendingUi((prev) =>
              prev.some((item) => item.request.id === req.id) ? prev : [...prev, { workspace: ws, request: req }],
            );
          }
        }
        return;
      }
      if (type === "agent_start") markAgentStarted(ws);
      else if (type === "prompt_result") finalizePromptResult(ws, frame);
      else if (type === "session_settled") settleActiveTurn(ws);
      else if (
        type === "response" &&
        frame.success === false &&
        (frame.command === "prompt" || frame.command === "abort_and_prompt")
      ) {
        failActiveTurn(ws, "prompt_failed");
      }
      const active = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!samePath(ws, active)) return;
      if (type === "advisor_catchup_start" || type === "advisor_catchup_end" || type === "advisor_yielded" || type === "advisor_cost_changed") {
        if (type === "advisor_catchup_start") setAdvisorCatchup(true);
        else if (type === "advisor_catchup_end") setAdvisorCatchup(false);
        scheduleAdvisorStateRefresh(ws);
        return;
      }
      if (type === "goal_updated") {
        const next = parseGoalUpdatedFrame(frame);
        if (next !== undefined) {
          applyGoalState(next);
          if (next === null || next.goal.status === "complete" || next.goal.status === "dropped") {
            void refreshState(ws, switchSeqRef.current).catch(() => {});
          }
        }
        return;
      }
      if (type === "loop_updated") {
        const next = parseLoopUpdatedFrame(frame);
        if (next !== undefined) applyLoopState(next);
        return;
      }
      if (type === "ttsr_triggered") {
        const rules = parseTtsrTriggeredFrame(frame);
        if (rules) appendTtsrEvent(rules);
        return;
      }
      if (type === "command_output") {
        const text = typeof frame.text === "string" ? frame.text : "";
        if (!text) return;
        if (commandCaptureRef.current) commandCaptureRef.current.push(text);
        else pushToast("info", localizeOmpText(text), t("命令"));
        return;
      }
      if (type === "subagent_lifecycle") {
        const info = parseSubagentLifecycle(frame.payload);
        if (info) upsertSubagentInfo(info);
        return;
      }
      if (type === "subagent_progress") {
        const info = parseSubagentProgress(frame.payload);
        if (info) upsertSubagentInfo(info);
        return;
      }
      if (type === "subagent_event") {
        applySubagentEvent(frame.payload);
        return;
      }
      if (type === "message_end" || type === "todo_updated") {
        const phases = todoPhasesFromFrame(frame);
        if (phases) {
          setKernelState((prev) => (prev ? { ...prev, todoPhases: phases } : prev));
          if (kernelStateRef.current) kernelStateRef.current = { ...kernelStateRef.current, todoPhases: phases };
        }
      }
      switch (type) {
        case "message_start":
          applyMessageEvent("start", frame);
          break;
        case "message_update":
          applyMessageEvent("update", frame);
          break;
        case "message_end":
          applyMessageEvent("end", frame);
          break;
        case "agent_start":
          setRunning(true);
          turnStartRef.current = Date.now();
          setElapsedMs(0);
          setTurnDuration(null);
          setToolStates({});
          break;
        case "tool_execution_start": {
          const id = typeof frame.toolCallId === "string" ? frame.toolCallId : "";
          if (!id) break;
          setToolStates((prev) => ({
            ...prev,
            [id]: {
              toolCallId: id,
              toolName: typeof frame.toolName === "string" ? frame.toolName : "tool",
              args: frame.args,
              status: "running",
              intent: typeof frame.intent === "string" ? frame.intent : undefined,
            },
          }));
          break;
        }
        case "tool_execution_update": {
          const id = typeof frame.toolCallId === "string" ? frame.toolCallId : "";
          if (!id) break;
          setToolStates((prev) => {
            const existing = prev[id];
            if (!existing) return prev;
            return { ...prev, [id]: { ...existing, partialResult: frame.partialResult } };
          });
          break;
        }
        case "tool_execution_end": {
          const id = typeof frame.toolCallId === "string" ? frame.toolCallId : "";
          if (!id) break;
          setToolStates((prev) => {
            const existing = prev[id];
            const isError = frame.isError === true;
            return {
              ...prev,
              [id]: {
                toolCallId: id,
                toolName: existing?.toolName ?? (typeof frame.toolName === "string" ? frame.toolName : "tool"),
                args: existing?.args,
                status: isError ? "error" : "done",
                result: frame.result,
                isError,
              },
            };
          });
          break;
        }
        case "available_commands_update":
          setCommands(parseCommands(frame));
          break;
        case "prompt_result": {
          const status = typeof frame.status === "string" ? frame.status : "";
          const err = isRecord(frame.error) && typeof frame.error.message === "string" ? frame.error.message : "";
          if (status === "error" && err) pushToast("error", localizeOmpText(err), t("请求失败"));
          finishTurn();
          scheduleSessionsRefresh();
          setFsRevision((value) => value + 1);
          void refreshState(ws, switchSeqRef.current).catch(() => {});
          void refreshBranchEntryIds(ws, switchSeqRef.current);
          break;
        }
        case "session_settled":
          finishTurn();
          scheduleSessionsRefresh();
          setFsRevision((value) => value + 1);
          void refreshState(ws, switchSeqRef.current).catch(() => {});
          void refreshBranchEntryIds(ws, switchSeqRef.current);
          break;
        case "notice": {
          const message = typeof frame.message === "string" ? frame.message : "";
          const level = typeof frame.level === "string" ? frame.level : "info";
          if (message) pushToast(level === "error" ? "error" : level === "warning" ? "warning" : "info", message, "omp");
          break;
        }
        case "auto_retry_start": {
          const attempt = typeof frame.attempt === "number" ? frame.attempt : 0;
          const maxAttempts = typeof frame.maxAttempts === "number" ? frame.maxAttempts : 0;
          pushToast("warning", t("模型请求失败，正在重试（{attempt}/{maxAttempts}）…", { attempt: attempt, maxAttempts: maxAttempts }), t("自动重试"));
          break;
        }
        case "queue_update": {
          const queued = parseQueueSnapshot({ steering: frame.steering, followUp: frame.followUp });
          setKernelState((prev) => {
            if (!prev) return prev;
            const updated = { ...prev, queuedMessages: queued, queuedMessageCount: queued.steering.length + queued.followUp.length };
            kernelStateRef.current = updated;
            return updated;
          });
          break;
        }
        case "auto_compaction_start":
          pushToast("info", t("上下文接近上限，正在自动压缩…"), t("上下文压缩"));
          break;
        case "auto_compaction_end":
          void refreshState(ws, switchSeqRef.current).catch(() => undefined);
          break;
        case "manual_compaction_start":
          pushToast("info", t("正在压缩上下文…"), t("上下文压缩"));
          break;
        case "manual_compaction_end": {
          // `/compact` reports its outcome via command_output; only aborts need this event's toast
          // because the command handler returns silently when interrupted.
          if (frame.aborted === true) pushToast("info", compactionEndMessage(frame).message, t("上下文压缩"));
          void refreshState(ws, switchSeqRef.current).catch(() => undefined);
          break;
        }
        case "extension_error": {
          const message = typeof frame.error === "string" ? frame.error : t("扩展执行出错");
          pushToast("error", message, t("扩展错误"));
          break;
        }
        case "rpc_frame_error":
          pushToast("error", t("omp 内核返回了超出传输限制的帧"), t("协议错误"));
          break;
        case "session_info_update": {
          if (typeof frame.title === "string" && frame.title.trim()) {
            setCurrent((prev) => {
              const next = { ...prev, title: String(frame.title) };
              currentRef.current = next;
              return next;
            });
          }
          break;
        }
        case "response": {
          // Late failure responses after prompt admission.
          if (frame.success === false) {
            const err = typeof frame.error === "string" ? frame.error : isRecord(frame.error) && typeof frame.error.message === "string" ? frame.error.message : "";
            if (err) pushToast("error", localizeOmpText(err));
            finishTurn();
          }
          break;
        }
        default:
          break;
      }
    });

    const offExit = api.onKernelExit(({ workspace: ws, code }) => {
      const key = normalizePath(ws);
      clearPresentation(ws);
      if (disposingWorkspacesRef.current.has(key)) {
        disposingWorkspacesRef.current.delete(key);
        updatePendingUi((prev) => prev.filter((item) => !samePath(item.workspace, ws)));
        return;
      }
      failActiveTurn(ws, "kernel_exit");
      updatePendingUi((prev) => prev.filter((item) => !samePath(item.workspace, ws)));
      if (samePath(ws, currentRef.current.workspace)) setBackgroundJobs([]);
      if (restartingRef.current) return;
      const active = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!samePath(ws, active)) return;
      setKernelStatus("error");
      kernelStatusRef.current = "error";
      setKernelError(t("omp 内核已退出（code {value}）", { value: code ?? "null" }));
      finishTurn();
      markSubagentsInterrupted();
      pushToast("error", t("omp 内核已退出（code {value}）", { value: code ?? "null" }), t("执行内核"));
    });

    return () => {
      offFrame();
      offExit();
    };
  }, [
    appendTtsrEvent,
    applyGoalState,
    applyLoopState,
    applyMessageEvent,
    applySubagentEvent,
    clearPresentation,
    copyText,
    failActiveTurn,
    finalizePromptResult,
    finishTurn,
    markAgentStarted,
    markSubagentsInterrupted,
    pushToast,
    refreshBranchEntryIds,
    refreshState,
    scheduleAdvisorStateRefresh,
    scheduleSessionsRefresh,
    settleActiveTurn,
    updatePendingUi,
    upsertSubagentInfo,
  ]);

  useEffect(() => {
    const offExit = api.onCliExit((payload) => {
      const rt = cliRuntimeRef.current;
      if (!rt || rt.id !== payload.id) return;
      if (cliStoppingRef.current.has(payload.id)) return;
      const next: CliRuntimeState = {
        ...rt,
        exited: true,
        exitCode: payload.exitCode,
        ...(payload.signal !== undefined ? { signal: payload.signal } : {}),
      };
      cliRuntimeRef.current = next;
      setCliRuntime(next);
      if (payload.exitCode !== null && payload.exitCode !== 0) {
        pushToast("warning", t("CLI 会话已结束（退出码 {exitCode}）", { exitCode: payload.exitCode }), "CLI");
      }
      void refreshSessions().then((list) => {
        if (!list) return;
        const latest = currentRef.current;
        if (!latest.id) return;
        const found = list.find((session) => session.id === latest.id);
        if (!found) return;
        if (!found.title && latest.title) {
          void unwrap(api.updateSessionTitleSlot(found.file, latest.title))
            .then(() => scheduleSessionsRefresh())
            .catch(() => undefined);
        }
        const title = found.title || latest.title;
        if (latest.file === found.file && latest.title === title) return;
        const updated = { ...latest, file: found.file, title };
        currentRef.current = updated;
        setCurrent((prev) => (prev.id === found.id ? { ...prev, file: found.file, title: found.title || prev.title } : prev));
      });
    });
    const offSessionFile = api.onCliSessionFile((payload) => {
      const rt = cliRuntimeRef.current;
      if (!rt || rt.id !== payload.id) return;
      if (!rt.file || rt.file !== payload.file) {
        const next = { ...rt, file: payload.file };
        cliRuntimeRef.current = next;
        setCliRuntime(next);
      }
      const latest = currentRef.current;
      if (latest.id === payload.sessionId && latest.file !== payload.file) {
        const updated = { ...latest, file: payload.file };
        currentRef.current = updated;
        setCurrent((prev) => (prev.id === payload.sessionId ? { ...prev, file: payload.file } : prev));
      }
      const pendingTitle = cliPendingTitleRef.current;
      if (pendingTitle && pendingTitle.sessionId === payload.sessionId) {
        cliPendingTitleRef.current = null;
        void unwrap(api.updateSessionTitleSlot(payload.file, pendingTitle.title))
          .then(() => scheduleSessionsRefresh())
          .catch(() => undefined);
      }
      scheduleSessionsRefresh();
    });
    const offFile = api.onCliFile((payload) => {
      const rt = cliRuntimeRef.current;
      if (!rt || rt.id !== payload.id) return;
      scheduleSessionsRefresh();
    });
    return () => {
      offExit();
      offSessionFile();
      offFile();
    };
  }, [pushToast, refreshSessions, scheduleSessionsRefresh]);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      const start = turnStartRef.current;
      if (start) setElapsedMs(Date.now() - start);
    }, 500);
    return () => window.clearInterval(timer);
  }, [running]);

  const reopenCurrent = useCallback(
    async (ws: string) => {
      const seq = ++switchSeqRef.current;
      const cur = currentRef.current;
      resetSubagents();
      if (cur.file && cur.id) {
        const dir = cur.file.replace(/[\\/][^\\/]+$/, "");
        try {
          await cmd(ws, { type: "open_session", sessionDir: dir, sessionId: cur.id });
          if (seq !== switchSeqRef.current) return;
          await loadSessionHistory(ws, seq);
          if (seq !== switchSeqRef.current) return;
          void loadSessionSubagents(cur.file, seq);
          return;
        } catch {
          /* fall through to a fresh session */
        }
      }
      try {
        await cmd(ws, { type: "new_session" });
        if (seq !== switchSeqRef.current) return;
        await applyThinkingDefault(ws);
        await loadSessionHistory(ws, seq);
      } catch {
        /* kernel error already surfaced */
      }
    },
    [applyThinkingDefault, cmd, loadSessionHistory, loadSessionSubagents, resetSubagents],
  );

  const applyCapabilityKernelSync = useCallback(
    async (ws: string, mode: "reload" | "restart") => {
      if (!ws) return;
      await api.syncCapabilityKernels(ws, mode).catch(() => undefined);
      if (sessionModeRef.current === "cli") {
        if (cliRuntimeRef.current && !cliRuntimeRef.current.exited) {
          await restartCliSession();
          pushToast("success", t("CLI 会话已重启，配置已生效"));
        } else {
          pushToast("info", t("配置将在下次启动 CLI 会话时生效"));
        }
        return;
      }
      const isCurrent = samePath(ws, currentRef.current.workspace || activeWorkspaceRef.current);
      if (!isCurrent || kernelStatusRef.current !== "ready") return;
      if (runningRef.current || activeTurnsRef.current.has(normalizePath(ws))) {
        pendingCapabilitySyncRef.current = { workspace: ws, mode };
        pushToast("info", mode === "restart" ? t("连接器配置已保存，当前任务结束后将重启内核使其生效") : t("能力配置已保存，当前任务结束后将重载技能与专家"));
        return;
      }
      if (mode === "reload") {
        try {
          await cmd(ws, { type: "prompt", message: "/reload" });
          const [cmdData, stData] = await Promise.all([
            cmd(ws, { type: "get_available_commands" }),
            cmd(ws, { type: "get_state" }),
          ]);
          setCommands(parseCommands(cmdData));
          const st = parseState(stData);
          setKernelState(st);
          kernelStateRef.current = st;
          pushToast("success", t("技能与专家已重载"));
        } catch (err) {
          pushToast("error", t("重载失败：{value}", { value: errorText(err) }), t("能力中心"));
        }
        return;
      }
      const key = normalizePath(ws);
      disposingWorkspacesRef.current.add(key);
      restartingRef.current = true;
      try {
        await api.disposeKernel(ws).catch(() => undefined);
        setKernelStatus("idle");
        kernelStatusRef.current = "idle";
        setKernelState(null);
        kernelStateRef.current = null;
        const modelSetting = defaultModelRef.current;
        if (!isNewTaskViewRef.current && modelSetting) {
          const ready = await ensureKernel(ws);
          if (ready) await reopenCurrent(ws);
        }
        pushToast("success", t("内核已重启，连接器配置已生效"));
      } catch (err) {
        pushToast("error", errorText(err), t("重启内核失败"));
      } finally {
        window.setTimeout(() => {
          restartingRef.current = false;
        }, 600);
      }
    },
    [cmd, ensureKernel, pushToast, reopenCurrent, restartCliSession],
  );

  const onCapabilityMutation = useCallback(
    async (result: CapabilityMutationResult) => {
      capabilitiesRequestSeqRef.current += 1;
      setCapabilities(result.snapshot);
      setCapabilitiesError("");
      setCapabilitiesLoading(false);
      if (result.reload !== "none") {
        const ws = currentRef.current.workspace || activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "";
        await applyCapabilityKernelSync(ws, result.reload);
      }
    },
    [applyCapabilityKernelSync],
  );

  useEffect(() => {
    if (running) return;
    const pending = pendingCapabilitySyncRef.current;
    if (!pending) return;
    pendingCapabilitySyncRef.current = null;
    if (!samePath(pending.workspace, currentRef.current.workspace || activeWorkspaceRef.current)) {
      void api.disposeKernel(pending.workspace).catch(() => undefined);
      return;
    }
    void applyCapabilityKernelSync(pending.workspace, pending.mode);
  }, [running, applyCapabilityKernelSync]);

  useEffect(() => {
    const off = api.onCapabilitiesChanged(() => {
      void refreshCapabilities();
    });
    return off;
  }, [refreshCapabilities]);

  useEffect(() => {
    const onFocus = () => void refreshCapabilities();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshCapabilities]);

  useEffect(() => {
    let canceled = false;
    const seq = ++switchSeqRef.current;
    void (async () => {
      try {
        const [info, loadedSettings, list, defaultRes] = await Promise.all([
          unwrap(api.appInfo()),
          unwrap(api.getSettings()),
          unwrap(api.listSessions()),
          unwrap(
            api
              .getDefaultModel()
              .then((res) => (res.ok ? res : { ok: true as const, data: { defaultModel: null } }))
              .catch(() => ({ ok: true as const, data: { defaultModel: null } })),
          ),
        ]);
        if (canceled || seq !== switchSeqRef.current) return;
        const targetLanguage = resolveLanguage(loadedSettings.language, navigator.language);
        if (targetLanguage !== getLanguage()) {
          setLanguage(targetLanguage);
          window.location.reload();
          return;
        }
        setAppInfo(info);
        if (info.settingsRecoveryWarning) pushToast("warning", info.settingsRecoveryWarning);
        const normalizedSettings: Settings = {
          ...loadedSettings,
          theme: normalizeTheme(loadedSettings.theme),
          fontSize: normalizeFontSize(loadedSettings.fontSize),
          compactMode: loadedSettings.compactMode === true,
        };
        persistedThemeRef.current = normalizedSettings.theme;
        persistedFontSizeRef.current = normalizeFontSize(normalizedSettings.fontSize);
        persistedCompactRef.current = normalizedSettings.compactMode === true;
        setSettings(normalizedSettings);
        settingsRef.current = normalizedSettings;
        setDefaultModel(defaultRes.defaultModel);
        defaultModelRef.current = defaultRes.defaultModel;
        setSessions(list);
        const ws = loadedSettings.defaultWorkspace || loadedSettings.workspaces[0] || "";
        void (async () => {
          try {
            const state = await unwrap(api.setupGetState());
            if (canceled) return;
            const quickSignals = {
              hasCredentials: loadedSettings.providers.length > 0 || Object.keys(loadedSettings.env).length > 0,
              hasDefaultModel: !!defaultRes.defaultModel,
            };
            const quick = decideSetupAutoShow(state, quickSignals);
            if (quick === "silent-complete") {
              await unwrap(api.setupMarkComplete());
              return;
            }
            if (quick !== "show") return;
            // Record today's auto-show (or consume a manual forced flag) so the wizard pops at most
            // once a day and stops after 3 consecutive unhandled days.
            const recordShown = async () => {
              try {
                await unwrap(state.forced ? api.setupMarkSkipped(false) : api.setupRecordAutoShow());
              } catch {
                /* Showing the wizard matters more than persisting the popup counter. */
              }
            };
            const immediate = !quickSignals.hasCredentials && !quickSignals.hasDefaultModel;
            // Fresh install with no local credentials: show immediately instead of waiting for the
            // cold catalog query below (which can take ~10s on first launch).
            if (immediate) {
              setOnboardingStep(initialOnboardingStep(quickSignals));
              setOnboardingOpen(true);
              await recordShown();
              if (canceled) return;
            }
            // Helper-based catalog query: checks OAuth/other credentials without spawning a kernel.
            const modelsRes = await unwrap(api.runOmpModels({ mode: "list", kind: "chat", workspace: ws }));
            if (canceled) return;
            const signals = {
              hasCredentials: quickSignals.hasCredentials || (modelsRes.models?.length ?? 0) > 0,
              hasDefaultModel: quickSignals.hasDefaultModel,
            };
            if (signals.hasCredentials && signals.hasDefaultModel && !state.forced) {
              await unwrap(api.setupMarkComplete());
              setOnboardingOpen(false);
            } else if (!immediate) {
              await recordShown();
              if (canceled) return;
              setOnboardingStep(initialOnboardingStep(signals));
              setOnboardingOpen(true);
            }
          } catch (err) {
            pushToast("error", errorText(err));
          }
        })();
        setActiveWorkspace(ws);
        activeWorkspaceRef.current = ws;
        setNewTaskWorkspace(ws);
        void refreshCapabilities();
        newTaskWorkspaceRef.current = ws;
        const blank: CurrentSession = { workspace: ws, groupWorkspace: ws, title: "" };
        setCurrent(blank);
        currentRef.current = blank;
        if (ws && defaultRes.defaultModel) {
          void (async () => {
            const ready = await ensureKernel(ws);
            if (!ready || canceled || seq !== switchSeqRef.current) return;
            try {
              await applyThinkingDefault(ws);
              if (canceled || seq !== switchSeqRef.current) return;
              await loadSessionHistory(ws, seq);
            } catch {
              /* surfaced through frames */
            }
          })();
        }
      } catch (err) {
        pushToast("error", errorText(err));
      }
    })();
    return () => {
      canceled = true;
    };
  }, [applyThinkingDefault, ensureKernel, loadSessionHistory, pushToast]);

  const ensureGoalRpcContinuation = useCallback(async (ws: string): Promise<boolean> => {
    const snapshot = await unwrap(api.listOmpSettings(ws));
    const enabledEntry = snapshot.entries.find((entry) => entry.id === "goal.enabled");
    if (enabledEntry && (enabledEntry.effective === false || enabledEntry.value === false)) {
      throw new Error(t("目标模式已在 omp 设置中关闭（goal.enabled=false），请先在 omp 设置 → 任务 中开启 Goal Mode"));
    }
    const entry = snapshot.entries.find((item) => item.id === "goal.continuationModes");
    const next = continuationModesWithRpc(entry?.effective, entry?.globalValue);
    if (next === null) return false;
    const applied = await unwrap(api.applyOmpSettings(ws, [{ key: "goal.continuationModes", value: next }]));
    const appliedEntry = applied.snapshot.entries.find((item) => item.id === "goal.continuationModes");
    if (Array.isArray(appliedEntry?.effective) && !appliedEntry.effective.includes("rpc")) {
      throw new Error(t("goal.continuationModes 已写入全局配置，但当前工作区覆盖了该设置，无法启用 RPC 自动续跑"));
    }
    return true;
  }, []);

  const sendPromptTo = useCallback(
    async (
      ws: string,
      text: string,
      images: ImageContentInput[],
      options?: { planning?: boolean },
      expectedSeq?: number,
    ): Promise<boolean> => {
      const cur = currentRef.current;
      if (cur.archivedAt && cur.id) {
        try {
          await unwrap(api.setSessionArchived(cur.id, false));
          setCurrent((prev) => {
            const next = { ...prev };
            delete next.archivedAt;
            currentRef.current = next;
            return next;
          });
          await refreshSessions();
        } catch {
          /* keep sending even if unarchiving fails */
        }
        if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return false;
      }
      if (isGoalCreateCommand(text)) {
        try {
          const changed = await ensureGoalRpcContinuation(ws);
          if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return false;
          if (changed) {
            // shortcut: omp reloads config after a 200ms debounce and 500ms stat poll; wait one second so the
            // newly written goal.continuationModes reaches the live session before /goal runs, upgrade if omp
            // exposes a config-reload event.
            await sleep(1000);
            if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return false;
          }
        } catch (err) {
          pushToast("error", errorText(err), t("目标模式配置失败"));
          return false;
        }
      }
      if (!cur.title && messagesRef.current.length === 0) {
        const title = deriveTitle(text || (images.length > 0 ? t("图片任务") : ""));
        if (title) {
          try {
            await cmd(ws, { type: "set_session_name", name: title });
            if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return false;
            scheduleSessionsRefresh();
            setCurrent((prev) => {
              const next = { ...prev, title };
              currentRef.current = next;
              return next;
            });
          } catch {
            /* title is optional */
          }
        }
      }
      const workspaceKey = normalizePath(ws);
      let sessionId = currentRef.current.id;
      if (!sessionId) {
        try {
          const st = await refreshState(ws, expectedSeq);
          if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return false;
          sessionId = currentRef.current.id ?? st?.sessionId;
        } catch {
          /* status tracking needs the session id; the prompt still runs without it */
        }
      }
      if (expectedSeq !== undefined && expectedSeq !== switchSeqRef.current) return false;
      if (sessionId) {
        const planning = options?.planning === true || kernelStateRef.current?.planModeEnabled === true;
        activeTurnsRef.current.set(workspaceKey, { sessionId, planning });
        await persistSessionStatus(sessionId, "pending", "prompt_submitted");
        scheduleSessionsRefresh();
      }
      setRunning(true);
      setTurnDuration(null);
      setElapsedMs(0);
      turnStartRef.current = Date.now();
      try {
        const response = await cmd(ws, {
          type: "prompt",
          message: text,
          ...(images.length > 0 ? { images } : {}),
        });
        if (isRecord(response) && response.agentInvoked === false) {
          activeTurnsRef.current.delete(workspaceKey);
          if (sessionId) {
            await persistSessionStatus(sessionId, "completed", "local_command");
            scheduleSessionsRefresh();
          }
          finishTurn();
          await loadSessionHistory(ws, expectedSeq);
          scheduleSessionsRefresh();
        }
        return true;
      } catch (err) {
        activeTurnsRef.current.delete(workspaceKey);
        if (sessionId) {
          await persistSessionStatus(sessionId, "failed", "send_failed");
          scheduleSessionsRefresh();
        }
        finishTurn();
        pushToast("error", errorText(err), t("发送失败"));
        return false;
      }
    },
    [
      cmd,
      ensureGoalRpcContinuation,
      finishTurn,
      loadSessionHistory,
      persistSessionStatus,
      pushToast,
      refreshSessions,
      refreshState,
      scheduleSessionsRefresh,
    ],
  );

  const queuePrompt = useCallback(
    async (text: string, images: ImageContentInput[] = []): Promise<boolean> => {
      const seq = switchSeqRef.current;
      const cur = currentRef.current;
      const ws = cur.workspace || activeWorkspaceRef.current;
      if (!ws || (!text.trim() && images.length === 0)) return false;
      const ready = await ensureKernel(ws);
      if (!ready || seq !== switchSeqRef.current) return false;
      const mode = normalizeRunningSendMode(settingsRef.current?.runningSendMode);
      try {
        await cmd(ws, queuedSendCommand(mode, text, images));
        if (seq !== switchSeqRef.current) return false;
        setInput("");
        return true;
      } catch (err) {
        pushToast("error", errorText(err), mode === "steer" ? t("插话失败") : t("排队失败"));
        return false;
      }
    },
    [cmd, ensureKernel, pushToast],
  );

  const removeQueued = useCallback(
    async (queue: QueueKind, message: string) => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!ws || kernelStatusRef.current !== "ready") return;
      try {
        const res = await cmd(ws, { type: "remove_queued_message", message, queue });
        if (isRecord(res) && res.removed === false) pushToast("warning", t("队列中已无该消息"), t("消息队列"));
      } catch (err) {
        pushToast("error", errorText(err), t("移除队列消息失败"));
      } finally {
        void refreshState(ws).catch(() => undefined);
      }
    },
    [cmd, pushToast, refreshState],
  );

  const promoteQueued = useCallback(
    async (message: string) => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!ws || kernelStatusRef.current !== "ready") return;
      try {
        const res = await cmd(ws, { type: "promote_queued_message", message });
        if (isRecord(res) && res.promoted === false) pushToast("warning", t("没有可提升的排队消息"), t("消息队列"));
      } catch (err) {
        pushToast("error", errorText(err), t("提升队列消息失败"));
      } finally {
        void refreshState(ws).catch(() => undefined);
      }
    },
    [cmd, pushToast, refreshState],
  );

  const sendPrompt = useCallback(
    async (text: string, images: ImageContentInput[]) => {
      const seq = switchSeqRef.current;
      const cur = currentRef.current;
      const ws = cur.workspace || activeWorkspaceRef.current;
      if (!ws) return false;
      const hasModel = !!defaultModelRef.current || !!kernelStateRef.current?.model;
      if (!hasModel) {
        setSettingsSection("models");
        setSettingsOpen(true);
        pushToast("warning", t("请先在设置中配置模型服务"));
        return false;
      }
      const ready = await ensureKernel(ws);
      if (!ready || seq !== switchSeqRef.current) return false;
      const sent = await sendPromptTo(ws, text, images, undefined, seq);
      if (sent) setInput("");
      return sent;
    },
    [ensureKernel, pushToast, sendPromptTo],
  );

  const handleNewTaskCliSend = useCallback(
    async (
      text: string,
      _images: ImageContentInput[],
      _files: NewTaskTextFile[],
      gitOptions?: NewTaskGitOptions,
    ): Promise<boolean> => {
      const s = settingsRef.current;
      const groupWs =
        newTaskWorkspaceRef.current ||
        currentRef.current.groupWorkspace ||
        currentRef.current.workspace ||
        activeWorkspaceRef.current ||
        s?.defaultWorkspace ||
        "";
      if (!groupWs) return false;
      const seq = ++switchSeqRef.current;
      modeBusyRef.current = false;
      setPendingModeSwitch(null);
      const prepared = await prepareNewTaskWorkspace(groupWs, gitOptions);
      if (!prepared.ok) {
        pushToast(prepared.kind, prepared.message, prepared.title);
        return false;
      }
      const runWs = prepared.runWs;
      const worktree = prepared.worktree;
      const taskDir = prepared.taskDir;
      const rollbackPrepared = prepared.rollback;
      if (seq !== switchSeqRef.current) {
        await rollbackPrepared();
        return false;
      }
      await stopCli();
      markDisposing(normalizePath(runWs));
      await api.disposeKernel(runWs).catch(() => undefined);
      if (seq !== switchSeqRef.current) {
        await rollbackPrepared();
        return false;
      }
      const derivedTitle = text.trim() ? deriveTitle(text) : "";
      const sessionId = randomSessionId();
      resetChatForCli();
      setView("chat");
      setActiveWorkspace(groupWs);
      activeWorkspaceRef.current = groupWs;
      setSessionMode("cli");
      sessionModeRef.current = "cli";
      setNewTaskActive(false);
      setCliError("");
      setLoadingSession(false);
      const next: CurrentSession = {
        workspace: runWs,
        groupWorkspace: groupWs,
        id: sessionId,
        title: derivedTitle,
        ...(worktree ? { worktree } : {}),
      };
      setCurrent(next);
      currentRef.current = next;
      cliPendingTitleRef.current = derivedTitle ? { sessionId, title: derivedTitle } : null;
      setNewTaskInput("");
      try {
        const started = await startCliSession({
          workspace: runWs,
          sessionId,
          ...(text.trim() ? { prompt: text } : {}),
        });
        if (seq !== switchSeqRef.current) {
          if (cliPendingTitleRef.current?.sessionId === sessionId) cliPendingTitleRef.current = null;
          if (cliRuntimeRef.current?.id === started.id) await stopCli();
          await rollbackPrepared();
          return false;
        }
        if (worktree) {
          await unwrap(
            api.setSessionWorktree({
              sessionId,
              groupCwd: groupWs,
              ...worktree,
              createdAt: Date.now(),
            }),
          );
        } else if (taskDir) {
          await unwrap(api.setSessionGroup(sessionId, groupWs));
        }
        await rememberSessionMode(sessionId, "cli");
        scheduleSessionsRefresh();
        return true;
      } catch (err) {
        if (cliPendingTitleRef.current?.sessionId === sessionId) cliPendingTitleRef.current = null;
        if (seq === switchSeqRef.current) {
          if (errorText(err) !== CLI_START_CANCELED) {
            pushToast("error", errorText(err), worktree ? t("创建 Worktree CLI 会话失败") : t("启动 CLI 会话失败"));
          }
          await stopCli();
          setCliError("");
          setSessionMode("chat");
          sessionModeRef.current = "chat";
          resetChatForCli();
          const blank: CurrentSession = { workspace: groupWs, groupWorkspace: groupWs, title: "" };
          setCurrent(blank);
          currentRef.current = blank;
          setNewTaskActive(true);
        }
        await rollbackPrepared();
        return false;
      }
    },
    [
      markDisposing,
      prepareNewTaskWorkspace,
      pushToast,
      rememberSessionMode,
      resetChatForCli,
      scheduleSessionsRefresh,
      startCliSession,
      stopCli,
    ],
  );

  const handleNewTaskSend = useCallback(
    async (
      text: string,
      images: ImageContentInput[],
      files: NewTaskTextFile[],
      gitOptions?: NewTaskGitOptions,
    ): Promise<boolean> => {
      if (newTaskModeRef.current === "cli") return handleNewTaskCliSend(text, images, files, gitOptions);
      const s = settingsRef.current;
      const groupWs =
        newTaskWorkspaceRef.current ||
        currentRef.current.groupWorkspace ||
        currentRef.current.workspace ||
        activeWorkspaceRef.current ||
        s?.defaultWorkspace ||
        "";
      if (!groupWs) return false;
      const hasModel = !!defaultModelRef.current || !!kernelStateRef.current?.model;
      if (!hasModel) {
        setSettingsSection("models");
        setSettingsOpen(true);
        pushToast("warning", t("请先在设置中配置模型服务"));
        return false;
      }

      const seq = ++switchSeqRef.current;
      let rollbackSessionFile: string | undefined;
      const prepared = await prepareNewTaskWorkspace(groupWs, gitOptions);
      if (!prepared.ok) {
        pushToast(prepared.kind, prepared.message, prepared.title);
        return false;
      }
      const runWs = prepared.runWs;
      const worktree = prepared.worktree;
      const taskDir = prepared.taskDir;
      const rollbackPrepared = prepared.rollback;
      const rollbackNewTask = async () => {
        if (rollbackSessionFile) {
          try {
            await unwrap(api.deleteSession(rollbackSessionFile));
          } catch {
            /* best-effort rollback */
          }
        }
        await rollbackPrepared();
      };
      const resetBlankSession = () => {
        const blank: CurrentSession = { workspace: groupWs, groupWorkspace: groupWs, title: "" };
        setCurrent(blank);
        currentRef.current = blank;
        setNewTaskActive(true);
        setBranchEntryIds({});
        setMessages([]);
        messagesRef.current = [];
        setToolStates({});
        setKernelState(null);
        kernelStateRef.current = null;
        resetSubagents();
      };

      const desiredModel = defaultModelRef.current;
      const existingKernelModel = kernelStateRef.current?.model;
      const sameWorkspace = samePath(runWs, activeWorkspaceRef.current || currentRef.current.workspace);
      if (
        desiredModel &&
        existingKernelModel &&
        sameWorkspace &&
        `${existingKernelModel.provider}/${existingKernelModel.id}` !== desiredModel
      ) {
        disposingWorkspacesRef.current.add(normalizePath(runWs));
        await api.disposeKernel(runWs).catch(() => undefined);
        setKernelStatus("idle");
        kernelStatusRef.current = "idle";
        setKernelState(null);
        kernelStateRef.current = null;
      }
      setActiveWorkspace(groupWs);
      activeWorkspaceRef.current = groupWs;
      const ready = await ensureKernel(runWs);
      if (!ready) {
        await rollbackNewTask();
        return false;
      }
      if (seq !== switchSeqRef.current) {
        await rollbackNewTask();
        return false;
      }
      const emptySession: CurrentSession = {
        workspace: runWs,
        groupWorkspace: groupWs,
        title: "",
        worktree,
      };
      resetSubagents();
      setCurrent(emptySession);
      currentRef.current = emptySession;
      setMessages([]);
      messagesRef.current = [];
      setToolStates({});
      let planEnabled = false;
      try {
        await cmd(runWs, { type: "new_session" });
        const st = await refreshState(runWs, seq);
        if (seq !== switchSeqRef.current) {
          await rollbackNewTask();
          return false;
        }
        if (!st?.sessionId) throw new Error(t("内核未返回会话 ID"));
        rollbackSessionFile = st.sessionFile;
        const next: CurrentSession = {
          workspace: runWs,
          groupWorkspace: groupWs,
          file: st.sessionFile,
          id: st.sessionId,
          title: "",
          worktree,
        };
        setCurrent(next);
        currentRef.current = next;
        if (worktree) {
          await unwrap(
            api.setSessionWorktree({
              sessionId: st.sessionId,
              groupCwd: groupWs,
              ...worktree,
              createdAt: Date.now(),
            }),
          );
        } else if (taskDir) {
          await unwrap(api.setSessionGroup(st.sessionId, groupWs));
        }
        await applyThinkingDefault(runWs);
        if (newTaskAskRef.current) {
          try {
            await cmd(runWs, { type: "prompt", message: "/plan on" });
            const planState = await refreshState(runWs, seq);
            planEnabled = planState?.planModeEnabled === true;
          } catch {
            /* plan mode is best-effort */
          }
        }
      } catch (err) {
        pushToast("error", errorText(err), worktree ? t("创建 Worktree 会话失败") : t("创建会话失败"));
        await rollbackNewTask();
        resetBlankSession();
        return false;
      }
      if (seq !== switchSeqRef.current) {
        await rollbackNewTask();
        return false;
      }
      const fileBlock = files.length
        ? `\n\n${files.map((f) => `<file name="${f.name}">\n${f.content}\n</file>`).join("\n\n")}`
        : "";
      const message = `${text}${fileBlock}`.trim();
      const sent = await sendPromptTo(runWs, message || t("请阅读附带的文件并说明内容。"), images, { planning: planEnabled }, seq);
      if (!sent) {
        if (worktree || taskDir) await rollbackNewTask();
        resetBlankSession();
        return false;
      }
      setNewTaskActive(false);
      setNewTaskInput("");
      return true;
    },
    [
      applyThinkingDefault,
      cmd,
      ensureKernel,
      handleNewTaskCliSend,
      prepareNewTaskWorkspace,
      pushToast,
      refreshState,
      resetSubagents,
      sendPromptTo,
    ],
  );

  const addWorkspaceWithTrust = useCallback(
    async (select: (folder: string) => void) => {
      const prev = settingsRef.current;
      try {
        const res = await unwrap(api.addWorkspace());
        if (res.canceled || !res.folder) return;
        const folder = res.folder;
        setSettings(res.settings);
        settingsRef.current = res.settings;
        const existed =
          !!prev && (prev.workspaces.some((ws) => samePath(ws, folder)) || samePath(prev.defaultWorkspace, folder));
        if (!existed) {
          setPendingTrust({ workspace: folder, isNew: true, onConfirmed: () => select(folder) });
          return;
        }
        select(folder);
      } catch (err) {
        pushToast("error", errorText(err));
      }
    },
    [pushToast],
  );

  const handleNewTaskPickFolder = useCallback(async () => {
    await addWorkspaceWithTrust((folder) => {
      setNewTaskWorkspace(folder);
      newTaskWorkspaceRef.current = folder;
      setActiveWorkspace(folder);
      activeWorkspaceRef.current = folder;
      setCurrent((prev) => {
        const next = { ...prev, workspace: folder, groupWorkspace: folder };
        currentRef.current = next;
        return next;
      });
    });
  }, [addWorkspaceWithTrust]);

  const openCreateGroup = useCallback((selectAfterCreate: boolean) => {
    setGroupDialog({ mode: "create", initialName: "", selectAfterCreate });
  }, []);

  const openRenameGroup = useCallback((workspace: string) => {
    const s = settingsRef.current;
    setGroupDialog({
      mode: "rename",
      workspace,
      initialName: s ? groupLabel(s, workspace) : "",
      selectAfterCreate: false,
    });
  }, []);

  const submitGroupDialog = useCallback(
    async (name: string) => {
      if (!groupDialog || groupBusy) return;
      setGroupBusy(true);
      try {
        if (groupDialog.mode === "create") {
          const s = settingsRef.current;
          const invalid = validateGroupName(name, groupLabels(s));
          if (invalid) throw new Error(invalid);
          const selectAfterCreate = groupDialog.selectAfterCreate;
          const res = await unwrap(api.createWorkspace(name));
          setSettings(res.settings);
          settingsRef.current = res.settings;
          const finishCreate = () => {
            if (!selectAfterCreate) return;
            setNewTaskWorkspace(res.folder);
            newTaskWorkspaceRef.current = res.folder;
            setActiveWorkspace(res.folder);
            activeWorkspaceRef.current = res.folder;
            setCurrent((prev) => {
              const next = { ...prev, workspace: res.folder, groupWorkspace: res.folder };
              currentRef.current = next;
              return next;
            });
          };
          const selectNewGroup = () => {
            finishCreate();
            pushToast("success", t("已新建分组「{name}」", { name: name }));
          };
          const existed = !!s && s.workspaces.some((ws) => samePath(ws, res.folder));
          if (!existed) {
            setPendingTrust({ workspace: res.folder, isNew: true, onConfirmed: selectNewGroup });
          } else {
            selectNewGroup();
          }
        } else {
          const ws = groupDialog.workspace;
          const s = settingsRef.current;
          if (!s) throw new Error(t("设置尚未加载"));
          if (!ws) throw new Error(t("未找到要重命名的分组"));
          const invalid = validateGroupName(name, groupLabels(s, ws));
          if (invalid) throw new Error(invalid);
          const workspaceNames = { ...(s.workspaceNames ?? {}) };
          for (const key of Object.keys(workspaceNames)) {
            if (samePath(key, ws)) delete workspaceNames[key];
          }
          workspaceNames[ws] = name;
          const saved = await unwrap(api.saveSettings({ ...s, workspaceNames }));
          setSettings(saved);
          settingsRef.current = saved;
          pushToast("success", t("分组已重命名"));
        }
        setGroupDialog(null);
      } catch (err) {
        pushToast("error", errorText(err), groupDialog.mode === "create" ? t("新建分组失败") : t("重命名分组失败"));
      } finally {
        setGroupBusy(false);
      }
    },
    [groupBusy, groupDialog, pushToast],
  );

  const handleSelectNewTaskWorkspace = useCallback((ws: string | null) => {
    setNewTaskWorkspace(ws);
    newTaskWorkspaceRef.current = ws;
    const target = ws || activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "";
    if (ws) {
      setActiveWorkspace(ws);
      activeWorkspaceRef.current = ws;
    }
    if (target) {
      setCurrent((prev) => {
        const next = { ...prev, workspace: target, groupWorkspace: target };
        currentRef.current = next;
        return next;
      });
    }
  }, []);

  const handleCloneWorkspace = useCallback(
    async (url: string): Promise<string> => {
      const res = await unwrap(api.cloneWorkspace(url));
      setSettings(res.settings);
      settingsRef.current = res.settings;
      setPendingTrust({
        workspace: res.folder,
        isNew: true,
        discardOnCancel: true,
        onConfirmed: () => handleSelectNewTaskWorkspace(res.folder),
      });
      pushToast("success", t("已克隆并添加工作区"));
      return res.folder;
    },
    [handleSelectNewTaskWorkspace, pushToast],
  );

  const handleToggleAsk = useCallback((enabled: boolean) => {
    setNewTaskAsk(enabled);
    newTaskAskRef.current = enabled;
  }, []);

  const handleSessionToggleAsk = useCallback(
    async (enabled: boolean) => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!ws) return;
      try {
        const ready = await ensureKernel(ws);
        if (!ready) return;
        await cmd(ws, { type: "prompt", message: enabled ? "/plan on" : "/plan off" });
        await refreshState(ws);
      } catch (err) {
        pushToast("error", errorText(err), t("切换模式失败"));
      }
    },
    [cmd, ensureKernel, pushToast, refreshState],
  );

  const stopRun = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (!ws) return;
    try {
      await cmd(ws, { type: "abort" });
    } catch (err) {
      pushToast("error", errorText(err));
    }
  }, [cmd, pushToast]);

  const goalOp = useCallback(
    async (op: "pause" | "resume" | "drop") => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      const seq = switchSeqRef.current;
      if (!ws) return;
      try {
        const response = await cmd(ws, { type: "goal", op });
        if (seq !== switchSeqRef.current) return;
        const state = isRecord(response) && isRecord(response.state) ? (response.state as unknown as GoalModeState) : null;
        if (samePath(currentRef.current.workspace || activeWorkspaceRef.current, ws)) applyGoalState(state);
        await refreshState(ws, seq).catch(() => undefined);
      } catch (err) {
        pushToast("error", errorText(err), t("目标操作失败"));
      }
    },
    [applyGoalState, cmd, pushToast, refreshState],
  );

  const pauseLoop = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    const seq = switchSeqRef.current;
    if (!ws) return;
    try {
      await cmd(ws, { type: "abort" });
      if (seq !== switchSeqRef.current) return;
      await refreshState(ws, seq).catch(() => undefined);
    } catch (err) {
      pushToast("error", errorText(err), t("暂停循环失败"));
    }
  }, [cmd, pushToast, refreshState]);

  const stopLoop = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    const seq = switchSeqRef.current;
    if (!ws) return;
    try {
      await cmd(ws, { type: "prompt", message: "/loop off" });
      if (seq !== switchSeqRef.current) return;
      await refreshState(ws, seq).catch(() => undefined);
    } catch (err) {
      pushToast("error", errorText(err), t("结束循环失败"));
    }
  }, [cmd, pushToast, refreshState]);

  const rewindToMessage = useCallback(
    async (entryId: string, mode: "rewind" | "resend") => {
      const cur = currentRef.current;
      const ws = cur.workspace || activeWorkspaceRef.current;
      if (!ws || !entryId) return;
      if (kernelStatusRef.current !== "ready" || runningRef.current || sessionActionBusy) return;
      const seq = switchSeqRef.current;
      setSessionActionBusy(mode === "resend" ? "resend" : "rewind");
      try {
        const response = await cmd(ws, { type: "navigate_tree", entryId });
        if (seq !== switchSeqRef.current) return;
        const result = parseNavigateTreeResult(response);
        if (!result) throw new Error(t("omp 返回了无法识别的回退结果"));
        if (result.cancelled || result.aborted) {
          pushToast("info", t("操作已取消"));
          return;
        }
        await loadSessionHistory(ws, seq);
        if (seq !== switchSeqRef.current) return;
        if (result.editorText) {
          setInput(result.editorText);
          requestAnimationFrame(() => {
            document.querySelector<HTMLTextAreaElement>(".composer-input")?.focus();
          });
        }
        if (mode === "resend") {
          if (result.editorText) {
            const sent = await sendPromptTo(ws, result.editorText, [], undefined, seq);
            if (sent && seq === switchSeqRef.current) setInput("");
          } else {
            pushToast("info", t("当前消息没有可重新发送的文本"));
          }
        }
      } catch (err) {
        if (seq !== switchSeqRef.current) return;
        pushToast("error", rewindErrorText(err), mode === "resend" ? t("重新生成失败") : t("回退失败"));
      } finally {
        if (seq === switchSeqRef.current) setSessionActionBusy(null);
      }
    },
    [cmd, loadSessionHistory, pushToast, sendPromptTo, sessionActionBusy],
  );

  const forkFromMessage = useCallback(
    async (entryId: string) => {
      const cur = currentRef.current;
      const ws = cur.workspace || activeWorkspaceRef.current;
      if (!ws || !entryId) return;
      if (kernelStatusRef.current !== "ready" || runningRef.current || sessionActionBusy) return;
      const seq = switchSeqRef.current;
      setSessionActionBusy("forkMessage");
      try {
        const response = await cmd(ws, { type: "fork", entryId });
        if (seq !== switchSeqRef.current) return;
        if (isRecord(response) && response.cancelled === true) {
          pushToast("warning", t("操作已取消"));
          return;
        }
        await loadSessionHistory(ws, seq);
        if (seq !== switchSeqRef.current) return;
        await refreshSessions();
        if (seq === switchSeqRef.current) pushToast("success", t("已从此消息分叉"), t("分叉会话"));
      } catch (err) {
        if (seq !== switchSeqRef.current) return;
        pushToast("error", errorText(err), t("分叉会话失败"));
      } finally {
        if (seq === switchSeqRef.current) setSessionActionBusy(null);
      }
    },
    [cmd, loadSessionHistory, pushToast, refreshSessions, sessionActionBusy],
  );

  const forkSession = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    const seq = switchSeqRef.current;
    if (!ws || sessionActionBusy) return;
    setSessionActionBusy("fork");
    try {
      const response = await cmd(ws, { type: "fork" });
      if (seq !== switchSeqRef.current) return;
      if (isRecord(response) && response.cancelled === true) {
        pushToast("warning", t("会话当前忙碌或被取消，无法分叉"), t("分叉会话"));
        return;
      }
      await loadSessionHistory(ws, seq);
      await refreshSessions();
      if (seq === switchSeqRef.current) pushToast("success", t("已分叉为新会话"), t("分叉会话"));
    } catch (err) {
      const message = errorText(err);
      pushToast("error", /busy|session_busy/i.test(message) ? t("会话正忙，请等待当前轮次结束后再分叉") : message, t("分叉会话失败"));
    } finally {
      setSessionActionBusy(null);
    }
  }, [cmd, loadSessionHistory, pushToast, refreshSessions, sessionActionBusy]);

  const exportSession = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    const seq = switchSeqRef.current;
    if (!ws || sessionActionBusy) return;
    setSessionActionBusy("export");
    try {
      const response = await cmd(ws, { type: "export_html" });
      if (seq !== switchSeqRef.current) return;
      const path = isRecord(response) && typeof response.path === "string" ? response.path : "";
      if (!path) throw new Error(t("omp 未返回导出文件路径"));
      setSessionExport(path);
      pushToast("success", t("已导出：{path}", { path: path }), t("导出 HTML"));
    } catch (err) {
      pushToast("error", errorText(err), t("导出 HTML 失败"));
    } finally {
      setSessionActionBusy(null);
    }
  }, [cmd, pushToast, sessionActionBusy]);

  const shareSession = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    const seq = switchSeqRef.current;
    if (!ws || sessionActionBusy) return;
    if (
      !(await confirmDialog({
        title: t("分享会话"),
        message: t("将生成端到端加密的分享链接并上传会话快照（默认脱敏），确定继续吗？"),
        confirmLabel: t("继续"),
        danger: true,
      }))
    ) return;
    setSessionActionBusy("share");
    const capture: string[] = [];
    commandCaptureRef.current = capture;
    try {
      await cmd(ws, { type: "prompt", message: "/share" });
      await sleep(200);
      if (seq !== switchSeqRef.current) return;
      const text = capture.join("\n").trim();
      const url = extractShareUrl(text);
      if (!url) {
        pushToast("error", text || t("未获取到分享链接"), t("分享失败"));
        return;
      }
      setSessionShare({ url, text });
      try {
        await navigator.clipboard.writeText(url);
        pushToast("success", t("分享链接已复制到剪贴板"), t("分享成功"));
      } catch {
        pushToast("warning", t("分享链接已生成，但复制到剪贴板失败"), t("分享成功"));
      }
    } catch (err) {
      pushToast("error", errorText(err), t("分享失败"));
    } finally {
      commandCaptureRef.current = null;
      setSessionActionBusy(null);
    }
  }, [cmd, pushToast, sessionActionBusy]);

  const copySessionSummary = useCallback(async () => {
    const cur = currentRef.current;
    const state = kernelStateRef.current;
    const model = state?.model ? `${state.model.provider}/${state.model.id}` : defaultModelRef.current ?? undefined;
    const summary = buildSessionSummary({
      title: cur.title,
      workspace: cur.workspace || activeWorkspaceRef.current,
      model,
      sessionId: state?.sessionId ?? cur.id,
      sessionFile: state?.sessionFile ?? cur.file,
      messages: messagesRef.current,
    });
    try {
      await navigator.clipboard.writeText(summary);
      pushToast("success", t("会话摘要已复制到剪贴板"), t("复制摘要"));
    } catch (err) {
      pushToast("error", errorText(err), t("复制摘要失败"));
    }
  }, [pushToast]);

  const resolveEdit = useCallback(
    async (toolCallId: string, action: "apply" | "discard") => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      const seq = switchSeqRef.current;
      if (!ws || resolvingEditId) return;
      setResolvingEditId(toolCallId);
      try {
        const response = await cmd(ws, {
          type: "resolve_pending",
          action,
          reason: action === "apply" ? "Accepted in OmpBuddy" : "Rejected in OmpBuddy",
        });
        if (seq !== switchSeqRef.current) return;
        const text = isRecord(response) && typeof response.text === "string" ? response.text : "";
        const isError = isRecord(response) && response.isError === true;
        if (isError) {
          pushToast("error", text || t("无法完成该操作"), action === "apply" ? t("接受改动失败") : t("拒绝改动失败"));
          return;
        }
        setEditResolutions((prev) => ({
          ...prev,
          [toolCallId]: action === "apply" ? "applied" : "discarded",
        }));
        pushToast("success", text || (action === "apply" ? t("已应用 AST 改写") : t("已放弃 AST 改写")), action === "apply" ? t("接受改动") : t("拒绝改动"));
        if (action === "apply") setFsRevision((value) => value + 1);
      } catch (err) {
        pushToast("error", errorText(err), action === "apply" ? t("接受改动失败") : t("拒绝改动失败"));
      } finally {
        setResolvingEditId(null);
      }
    },
    [cmd, pushToast, resolvingEditId],
  );

  const cancelBackgroundJob = useCallback(
    async (jobId: string) => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!ws) return;
      setBackgroundJobs((prev) => prev.filter((job) => job.id !== jobId));
      try {
        await cmd(ws, { type: "cancel_job", jobId });
      } catch (err) {
        pushToast("error", errorText(err), t("停止后台任务失败"));
      }
      if (!samePath(currentRef.current.workspace, ws)) return;
      try {
        const data = await cmd(ws, { type: "get_jobs" });
        const jobs = parseBackgroundJobs(data);
        if (samePath(currentRef.current.workspace, ws)) {
          setBackgroundJobs((prev) => (sameBackgroundJobs(prev, jobs) ? prev : jobs));
        }
      } catch {
        /* the poll loop refreshes next tick */
      }
    },
    [cmd, pushToast],
  );

  const refreshDefaultModel = useCallback(async (workspace?: string): Promise<string | null> => {
    try {
      const res = await unwrap(api.getDefaultModel(workspace));
      setDefaultModel(res.defaultModel);
      defaultModelRef.current = res.defaultModel;
      return res.defaultModel;
    } catch {
      return defaultModelRef.current;
    }
  }, []);

  const saveDefaultModel = useCallback(async (selector: string | null, workspace?: string): Promise<string | null> => {
    const res = await unwrap(api.setDefaultModel(workspace, selector));
    setDefaultModel(res.defaultModel);
    defaultModelRef.current = res.defaultModel;
    return res.defaultModel;
  }, []);

  const applyDefaultModelFromSettings = useCallback(
    async (selector: string | null): Promise<string | null> => {
      const ws = currentRef.current.workspace || activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace;
      const before = defaultModelRef.current ?? null;
      const next = await saveDefaultModel(selector, ws);
      if (before !== next && ws && !runningRef.current) {
        restartingRef.current = true;
        try {
          if (sessionModeRef.current === "cli") {
            if (cliRuntimeRef.current && !cliRuntimeRef.current.exited) await restartCliSession();
          } else {
            await api.disposeKernel(ws).catch(() => undefined);
            setKernelStatus("idle");
            kernelStatusRef.current = "idle";
            setKernelState(null);
            kernelStateRef.current = null;
            if (!isNewTaskViewRef.current && currentRef.current.id) {
              const ok = await ensureKernel(ws);
              if (ok) await reopenCurrent(ws);
            }
          }
        } finally {
          window.setTimeout(() => {
            restartingRef.current = false;
          }, 600);
        }
      }
      return next;
    },
    [ensureKernel, reopenCurrent, restartCliSession, saveDefaultModel],
  );

  const queryModels = useCallback(async (query = ""): Promise<ModelPickerResult> => {
    const s = settingsRef.current;
    const ws =
      (isNewTaskViewRef.current ? newTaskWorkspaceRef.current : null) ||
      currentRef.current.workspace ||
      activeWorkspaceRef.current ||
      s?.defaultWorkspace ||
      "";
    if (!ws) return { rows: [], recent: 0, total: 0 };
    if (
      !defaultModelRef.current &&
      !kernelStateRef.current?.model &&
      (s?.providers.length ?? 0) === 0 &&
      Object.keys(s?.env ?? {}).length === 0
    ) {
      return { rows: [], recent: 0, total: 0 };
    }
    const ready = await ensureKernel(ws);
    if (!ready) return { rows: [], recent: 0, total: 0 };
    const data = await cmd(ws, { type: "get_model_picker", query, limit: 200 });
    return parsePicker(data);
  }, [cmd, ensureKernel]);

  const selectModel = useCallback(
    async (row: PickerRow) => {
      const s = settingsRef.current;
      const ws =
        (isNewTaskViewRef.current ? newTaskWorkspaceRef.current : null) ||
        currentRef.current.workspace ||
        activeWorkspaceRef.current ||
        s?.defaultWorkspace ||
        "";
      if (!ws) return;
      if (isNewTaskViewRef.current) {
        const modelStr = `${row.provider}/${row.id}`;
        if (defaultModelRef.current === modelStr) return;
        restartingRef.current = true;
        try {
          await saveDefaultModel(modelStr, ws);
          await api.disposeKernel(ws).catch(() => undefined);
          setKernelStatus("idle");
          kernelStatusRef.current = "idle";
          setKernelState(null);
          kernelStateRef.current = null;
        } catch (err) {
          pushToast("error", errorText(err), t("设置默认模型失败"));
        } finally {
          window.setTimeout(() => {
            restartingRef.current = false;
          }, 600);
        }
        return;
      }
      try {
        const ready = await ensureKernel(ws);
        if (!ready) return;
        const command: Record<string, unknown> = row.role
          ? { type: "set_model", provider: row.provider, modelId: row.id, role: row.role }
          : { type: "set_model", provider: row.provider, modelId: row.id };
        await cmd(ws, command);
        await refreshState(ws);
      } catch (err) {
        pushToast("error", errorText(err), t("切换模型失败"));
      }
    },
    [cmd, ensureKernel, pushToast, refreshState, saveDefaultModel],
  );

  const setModelThinkingLevel = useCallback(
    async (level: string) => {
      const ws =
        currentRef.current.workspace ||
        activeWorkspaceRef.current ||
        settingsRef.current?.defaultWorkspace ||
        "";
      if (!ws || isNewTaskViewRef.current) return;
      try {
        const ready = await ensureKernel(ws);
        if (!ready) return;
        await cmd(ws, { type: "set_thinking_level", level });
        const prev = kernelStateRef.current;
        const st = parseState(await cmd(ws, { type: "get_state" }).catch(() => null));
        if (prev && st) {
          const updated = { ...prev, thinkingLevel: st.thinkingLevel, configuredThinkingLevel: st.configuredThinkingLevel };
          kernelStateRef.current = updated;
          setKernelState(updated);
        }
      } catch (err) {
        pushToast("error", errorText(err), t("操作失败"));
      }
    },
    [cmd, ensureKernel, pushToast],
  );

  const saveSettings = useCallback(
    async (next: Settings) => {
      const prev = settingsRef.current;
      const nextWithTheme: Settings = { ...next, theme: prev?.theme ?? normalizeTheme(next.theme) };
      const willRestart =
        !!prev &&
        (prev.approvalMode !== nextWithTheme.approvalMode ||
          JSON.stringify(prev.providers) !== JSON.stringify(nextWithTheme.providers) ||
          JSON.stringify(prev.env) !== JSON.stringify(nextWithTheme.env));
      if (willRestart) restartingRef.current = true;
      try {
        const saved = await unwrap(api.saveSettings(nextWithTheme));
        persistedThemeRef.current = normalizeTheme(saved.theme);
        persistedFontSizeRef.current = normalizeFontSize(saved.fontSize);
        persistedCompactRef.current = saved.compactMode === true;
        setSettings(saved);
        settingsRef.current = saved;
        const defaultChanged =
          !!prev && !!saved.defaultWorkspace && !samePath(prev.defaultWorkspace, saved.defaultWorkspace);
        if (defaultChanged && saved.defaultWorkspace && samePath(activeWorkspaceRef.current, prev.defaultWorkspace)) {
          const defaultWs = saved.defaultWorkspace;
          setActiveWorkspace(defaultWs);
          activeWorkspaceRef.current = defaultWs;
          if (
            isNewTaskViewRef.current &&
            (!newTaskWorkspaceRef.current || samePath(newTaskWorkspaceRef.current, prev.defaultWorkspace))
          ) {
            setNewTaskWorkspace(defaultWs);
            newTaskWorkspaceRef.current = defaultWs;
            setCurrent((cur) => {
              const next = { ...cur, workspace: defaultWs, groupWorkspace: defaultWs };
              currentRef.current = next;
              return next;
            });
          }
        }
        if (willRestart) {
          setKernelStatus("idle");
          kernelStatusRef.current = "idle";
          setKernelState(null);
          kernelStateRef.current = null;
          if (sessionModeRef.current === "cli") {
            if (cliRuntimeRef.current && !cliRuntimeRef.current.exited) await restartCliSession();
          } else if (!isNewTaskViewRef.current) {
            const ws = currentRef.current.workspace || activeWorkspaceRef.current;
            if (ws) {
              const ok = await ensureKernel(ws);
              if (ok) await reopenCurrent(ws);
            }
          }
        } else if (saved.thinkingLevel && saved.thinkingLevel !== "auto") {
          const ws = currentRef.current.workspace || activeWorkspaceRef.current;
          if (sessionModeRef.current === "cli") {
            if (
              prev &&
              prev.thinkingLevel !== saved.thinkingLevel &&
              cliRuntimeRef.current &&
              !cliRuntimeRef.current.exited
            ) {
              await restartCliSession();
            }
          } else if (ws && kernelStatusRef.current === "ready") {
            try {
              await cmd(ws, { type: "set_thinking_level", level: saved.thinkingLevel });
              await refreshState(ws);
            } catch {
              /* applied next launch */
            }
          }
        }
      } finally {
        window.setTimeout(() => {
          restartingRef.current = false;
        }, 600);
      }
    },
    [cmd, ensureKernel, refreshState, reopenCurrent, restartCliSession],
  );

  const applyOmpSettings = useCallback(
    async (changes: OmpSettingChange[]): Promise<OmpSettingsSnapshot> => {
      const prev = settingsRef.current;
      const ws = currentRef.current.workspace || activeWorkspaceRef.current || prev?.defaultWorkspace || "";
      // Main disposes kernels before responding when tools.approvalMode changes; suppress the exit toast.
      const syncsApproval = changes.some((change) => change.key === "tools.approvalMode");
      if (syncsApproval) restartingRef.current = true;
      try {
        const res = await unwrap(api.applyOmpSettings(ws, changes));
        setSettings(res.settings);
        settingsRef.current = res.settings;
        if (changes.some((change) => change.key === "modelRoles" || change.key === "disabledProviders")) {
          await refreshDefaultModel(ws);
        }
        if (
          changes.some(
            (change) =>
              change.key === "modelRoles" ||
              change.key === "advisor.enabled" ||
              change.key === "retry.fallbackChains" ||
              change.key === "memory.backend" ||
              change.key.startsWith("prewalk."),
          )
        ) {
          if (kernelStatusRef.current === "ready") {
            void refreshState(ws, switchSeqRef.current).catch(() => undefined);
            window.setTimeout(() => {
              if (kernelStatusRef.current === "ready") {
                void refreshState(ws, switchSeqRef.current).catch(() => undefined);
              }
            }, 800);
          }
        }
        if (syncsApproval && prev && prev.approvalMode !== res.settings.approvalMode) {
          setKernelStatus("idle");
          kernelStatusRef.current = "idle";
          setKernelState(null);
          kernelStateRef.current = null;
          if (sessionModeRef.current === "cli") {
            if (cliRuntimeRef.current && !cliRuntimeRef.current.exited) await restartCliSession();
          } else if (!isNewTaskViewRef.current) {
            const target = currentRef.current.workspace || activeWorkspaceRef.current;
            if (target) {
              const ready = await ensureKernel(target);
              if (ready) await reopenCurrent(target);
            }
          }
        }
        return res.snapshot;
      } finally {
        if (syncsApproval) {
          window.setTimeout(() => {
            restartingRef.current = false;
          }, 600);
        }
      }
    },
    [ensureKernel, refreshState, reopenCurrent, refreshDefaultModel, restartCliSession],
  );

  const changeApproval = useCallback(
    async (mode: ApprovalMode) => {
      const s = settingsRef.current;
      if (!s) return;
      try {
        await saveSettings({ ...s, approvalMode: mode });
        pushToast("success", t("权限模式已更新"));
      } catch (err) {
        pushToast("error", errorText(err));
      }
    },
    [pushToast, saveSettings],
  );

  const applyWorkspaceTrust = useCallback(
    async (workspace: string, trust: WorkspaceTrust) => {
      const prev = settingsRef.current;
      if (!prev) throw new Error(t("设置尚未加载"));
      if (trustForWorkspace(prev, workspace) === trust) return;
      const activeWs = currentRef.current.workspace || activeWorkspaceRef.current;
      const affectsCurrent = samePath(workspace, activeWs);
      const key = normalizePath(workspace);
      const cliId =
        affectsCurrent && sessionModeRef.current === "cli" && cliRuntimeRef.current && !cliRuntimeRef.current.exited
          ? cliRuntimeRef.current.id
          : null;
      if (affectsCurrent) {
        markDisposing(key);
        restartingRef.current = true;
        if (cliId) cliStoppingRef.current.add(cliId);
      }
      try {
        const res = await unwrap(api.setWorkspaceTrust(workspace, trust));
        setSettings(res.settings);
        settingsRef.current = res.settings;
        if (affectsCurrent) {
          setKernelStatus("idle");
          kernelStatusRef.current = "idle";
          setKernelState(null);
          kernelStateRef.current = null;
          finishTurn();
          if (sessionModeRef.current === "cli") {
            if (cliRuntimeRef.current && !cliRuntimeRef.current.exited) await restartCliSession();
          } else if (!isNewTaskViewRef.current) {
            const ok = await ensureKernel(workspace);
            if (ok) await reopenCurrent(workspace);
          }
        }
        pushToast("success", trust === "restricted" ? t("已切换为受限模式") : t("已解除受限模式"));
      } catch (err) {
        pushToast("error", errorText(err), t("切换信任模式失败"));
        throw err;
      } finally {
        if (cliId) cliStoppingRef.current.delete(cliId);
        if (affectsCurrent) {
          window.setTimeout(() => {
            restartingRef.current = false;
          }, 600);
        }
      }
    },
    [ensureKernel, finishTurn, markDisposing, pushToast, reopenCurrent, restartCliSession],
  );

  const requestWorkspaceTrustChange = useCallback(
    async (workspace: string, trust: WorkspaceTrust) => {
      const prev = settingsRef.current;
      if (!prev || trustForWorkspace(prev, workspace) === trust) return;
      const activeWs = currentRef.current.workspace || activeWorkspaceRef.current;
      if (runningRef.current && samePath(workspace, activeWs)) {
        const confirmed = await confirmDialog({
          title: t("切换工作区信任模式？"),
          message: t("当前任务正在运行，切换后将重启内核并中止当前回合。继续？"),
          danger: true,
        });
        if (!confirmed) return;
      }
      await applyWorkspaceTrust(workspace, trust);
    },
    [applyWorkspaceTrust],
  );

  const confirmPendingTrust = useCallback(
    async (trust: WorkspaceTrust) => {
      const pending = pendingTrust;
      if (!pending || trustBusy) return;
      setTrustBusy(true);
      try {
        await applyWorkspaceTrust(pending.workspace, trust);
        setPendingTrust(null);
        pending.onConfirmed?.();
      } catch {
        /* applyWorkspaceTrust already surfaced the failure */
      } finally {
        setTrustBusy(false);
      }
    },
    [applyWorkspaceTrust, pendingTrust, trustBusy],
  );

  const cancelPendingTrust = useCallback(async () => {
    const pending = pendingTrust;
    if (!pending || trustBusy) return;
    setTrustBusy(true);
    try {
      if (pending.isNew) {
        const saved = await unwrap(api.removeWorkspace(pending.workspace));
        setSettings(saved);
        settingsRef.current = saved;
        if (pending.discardOnCancel) {
          try {
            await unwrap(api.discardClonedWorkspace(pending.workspace));
          } catch (err) {
            pushToast("error", errorText(err), t("操作失败"));
          }
        }
      }
      setPendingTrust(null);
    } catch (err) {
      pushToast("error", errorText(err), t("操作失败"));
    } finally {
      setTrustBusy(false);
    }
  }, [pendingTrust, trustBusy, pushToast]);

  const handleAddWorkspace = useCallback(() => {
    return addWorkspaceWithTrust((folder) => {
      setActiveWorkspace(folder);
      activeWorkspaceRef.current = folder;
      if (isNewTaskViewRef.current) {
        setNewTaskWorkspace(folder);
        newTaskWorkspaceRef.current = folder;
        setCurrent((prev) => {
          const next = { ...prev, workspace: folder, groupWorkspace: folder };
          currentRef.current = next;
          return next;
        });
      }
    });
  }, [addWorkspaceWithTrust]);

  const handleSelectWorkspace = useCallback((ws: string) => {
    setActiveWorkspace(ws);
    activeWorkspaceRef.current = ws;
    if (isNewTaskViewRef.current) {
      setNewTaskWorkspace(ws);
      newTaskWorkspaceRef.current = ws;
      setCurrent((prev) => {
        const next = { ...prev, workspace: ws, groupWorkspace: ws };
        currentRef.current = next;
        return next;
      });
    }
  }, []);

  const handleRemoveWorkspace = useCallback(
    async (workspace: string) => {
      const s = settingsRef.current;
      if (!s) throw new Error(t("设置尚未加载"));
      if (s.workspaces.length <= 1) throw new Error(t("至少保留一个分组"));
      const label = groupLabel(s, workspace);
      try {
        const saved = await unwrap(api.removeWorkspace(workspace));
        setSettings(saved);
        settingsRef.current = saved;
        const fallback = saved.defaultWorkspace || saved.workspaces[0] || "";
        if (samePath(activeWorkspaceRef.current, workspace)) {
          setActiveWorkspace(fallback);
          activeWorkspaceRef.current = fallback;
        }
        if (newTaskWorkspaceRef.current && samePath(newTaskWorkspaceRef.current, workspace)) {
          setNewTaskWorkspace(fallback);
          newTaskWorkspaceRef.current = fallback;
        }
        const cur = currentRef.current;
        if (isNewTaskViewRef.current) {
          const next = { ...cur, workspace: fallback, groupWorkspace: fallback };
          setCurrent(next);
          currentRef.current = next;
        }
        pushToast("success", t("已移除分组「{label}」", { label: label }));
      } catch (err) {
        pushToast("error", errorText(err), t("移除分组失败"));
        throw err;
      }
    },
    [pushToast],
  );

  const handleRenameSession = useCallback(
    async (session: SessionInfo, rawTitle: string) => {
      const title = rawTitle.trim();
      if (!title) throw new Error(t("会话名称不能为空"));
      if (title === session.title) return;
      try {
        if (
          samePath(currentRef.current.file, session.file) &&
          sessionModeRef.current === "cli" &&
          cliRuntimeRef.current &&
          !cliRuntimeRef.current.exited
        ) {
          throw new Error(t("CLI 会话运行中，请先在终端退出或切回对话模式后再重命名"));
        }
        let renamedByKernel = false;
        if (samePath(currentRef.current.file, session.file) && sessionModeRef.current === "chat") {
          try {
            await cmd(session.cwd, { type: "set_session_name", name: title });
            renamedByKernel = true;
          } catch {
            /* fall back to rewriting the session file */
          }
        }
        if (!renamedByKernel) await unwrap(api.renameSession(session.file, title));
        setSessions((prev) => prev.map((s) => (samePath(s.file, session.file) ? { ...s, title } : s)));
        setCurrent((prev) => {
          if (!samePath(prev.file, session.file)) return prev;
          const next = { ...prev, title };
          currentRef.current = next;
          return next;
        });
      } catch (err) {
        pushToast("error", errorText(err), t("重命名失败"));
        throw err;
      }
    },
    [cmd, pushToast],
  );

  const handleDeleteSessions = useCallback(
    async (targets: SessionInfo[]) => {
      if (targets.length === 0) return;
      const activeTarget = targets.find(
        (session) =>
          samePath(currentRef.current.file, session.file) ||
          (!!currentRef.current.id && session.id === currentRef.current.id),
      );
      const deleted: SessionInfo[] = [];
      const orphanArtifacts: string[] = [];
      try {
        if (activeTarget && sessionModeRef.current === "cli") await stopCli();
        if (activeTarget && sessionModeRef.current === "chat" && running) {
          try {
            await cmd(activeTarget.cwd, { type: "abort" });
          } catch {
            /* deleting below still stops the UI session */
          }
          finishTurn();
        }
        for (const target of targets) {
          const result = await unwrap(api.deleteSession(target.file));
          if (result.orphanArtifacts) orphanArtifacts.push(result.orphanArtifacts);
          deleted.push(target);
          setSessions((prev) => prev.filter((s) => !samePath(s.file, target.file)));
        }
        if (activeTarget) {
          const groupWs =
            currentRef.current.groupWorkspace || currentRef.current.workspace || activeWorkspaceRef.current;
          await startNewTask(groupWs);
        }
        if (targets.length === 1) {
          pushToast("success", t("已删除任务「{value}」", { value: targets[0].title || t("新会话") }));
        } else {
          pushToast("success", t("已删除 {length} 项任务", { length: targets.length }));
        }
        if (orphanArtifacts.length > 0) {
          pushToast("error", t("子代理记录仍保留在：{value}", { value: orphanArtifacts.join(t("、")) }), t("子代理记录未清理"));
        }
      } catch (err) {
        if (deleted.length > 0) await refreshSessions();
        pushToast("error", errorText(err), t("删除失败"));
        throw err;
      }
    },
    [cmd, finishTurn, pushToast, refreshSessions, running, startNewTask, stopCli],
  );

  const handleArchiveSessions = useCallback(
    async (targets: SessionInfo[], archived: boolean) => {
      if (targets.length === 0) return;
      const isBlocked = (session: SessionInfo) =>
        archived &&
        (session.status === "working" || (running && samePath(session.file, currentRef.current.file)));
      const blockedCount = targets.filter(isBlocked).length;
      const allowed = targets.filter((session) => !isBlocked(session));
      if (allowed.length === 0) {
        if (blockedCount > 0) pushToast("info", t("已跳过 {count} 个运行中的任务", { count: blockedCount }));
        return;
      }
      try {
        for (const session of allowed) {
          const result = await unwrap(api.setSessionArchived(session.id, archived));
          setSessions((prev) =>
            prev.map((s) => {
              if (s.id !== session.id) return s;
              if (archived && result.archivedAt !== undefined) return { ...s, archivedAt: result.archivedAt };
              const next = { ...s };
              delete next.archivedAt;
              return next;
            }),
          );
          if (samePath(currentRef.current.file, session.file)) {
            setCurrent((prev) => {
              const next = { ...prev };
              if (archived && result.archivedAt !== undefined) next.archivedAt = result.archivedAt;
              else delete next.archivedAt;
              currentRef.current = next;
              return next;
            });
          }
        }
        await refreshSessions();
        if (archived) {
          pushToast("success", t("已归档"));
          if (blockedCount > 0) {
            pushToast("info", t("已跳过 {count} 个运行中的任务", { count: blockedCount }));
          }
        }
      } catch (err) {
        await refreshSessions();
        pushToast("error", errorText(err), archived ? t("归档失败") : t("取消归档失败"));
        throw err;
      }
    },
    [pushToast, refreshSessions, running],
  );

  const handleMoveSession = useCallback(
    async (session: SessionInfo, groupCwd: string | null) => {
      try {
        await unwrap(api.setSessionGroup(session.id, groupCwd));
        const nextGroup = groupCwd ?? "";
        setSessions((prev) => prev.map((s) => (s.id === session.id ? { ...s, groupCwd: nextGroup } : s)));
        if (groupCwd) pushToast("success", t("已移动到「{value}」", { value: groupLabel(settingsRef.current, groupCwd) }));
        else pushToast("success", t("已移出分组"));
      } catch (err) {
        pushToast("error", errorText(err), t("移动任务失败"));
        throw err;
      }
    },
    [pushToast],
  );

  const savePreferences = useCallback(
    (patch: Partial<Settings>): Promise<void> => {
      const task = prefSaveQueueRef.current
        .catch(() => undefined)
        .then(async () => {
          const prev = settingsRef.current;
          if (!prev) return;
          try {
            const saved = await unwrap(api.saveSettings({ ...prev, ...patch }));
            setSettings(saved);
            settingsRef.current = saved;
          } catch (err) {
            pushToast("error", errorText(err), t("保存设置失败"));
            throw err;
          }
        });
      prefSaveQueueRef.current = task.catch(() => undefined);
      return task;
    },
    [pushToast],
  );

  const handleRetryKernel = useCallback(async () => {
    if (sessionModeRef.current === "cli") {
      await restartCliSession();
      return;
    }
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (!ws) return;
    setKernelError("");
    const ok = await ensureKernel(ws);
    if (!ok) return;
    await applyThinkingDefault(ws);
    await reopenCurrent(ws);
  }, [applyThinkingDefault, ensureKernel, reopenCurrent, restartCliSession]);

  const openAutomationSession = useCallback(
    async (sessionId?: string, sessionFile?: string) => {
      const list = (await refreshSessions()) ?? [];
      const found = list.find(
        (session) =>
          (sessionId && session.id === sessionId) || (sessionFile && session.file === sessionFile),
      );
      if (!found) {
        pushToast("warning", t("会话不存在或已被删除"), t("自动化"));
        return;
      }
      await openSession(found);
      setView("chat");
    },
    [openSession, pushToast, refreshSessions],
  );

  const openSettings = useCallback((section = "general") => {
    setSettingsSection(isSettingsSection(section) ? section : "general");
    setSettingsOpen(true);
  }, []);

  const openSetupWizard = useCallback(async () => {
    try {
      await unwrap(api.setupReset());
      const s = settingsRef.current;
      const signals = {
        hasCredentials: (s?.providers.length ?? 0) > 0 || Object.keys(s?.env ?? {}).length > 0 || !!defaultModelRef.current,
        hasDefaultModel: !!defaultModelRef.current,
      };
      setOnboardingStep(initialOnboardingStep(signals));
      setSettingsOpen(false);
      setOnboardingOpen(true);
    } catch (err) {
      pushToast("error", errorText(err));
    }
  }, [pushToast]);

  const completeSetup = useCallback(async () => {
    try {
      await unwrap(api.setupMarkComplete());
      setOnboardingOpen(false);
    } catch (err) {
      pushToast("error", errorText(err));
    }
  }, [pushToast]);

  const skipSetup = useCallback(async (skipAll: boolean) => {
    try {
      await unwrap(api.setupMarkSkipped(skipAll));
      setOnboardingOpen(false);
    } catch (err) {
      pushToast("error", errorText(err));
    }
  }, [pushToast]);

  const openInternalUrl = useCallback(
    (url: string): boolean => {
      const scheme = url.slice(0, Math.max(0, url.indexOf("://"))).toLowerCase();
      if (scheme === "skill") {
        setCapabilitiesTab("skills");
        setView("skills");
        void refreshCapabilities();
        return true;
      }
      if (scheme === "memory") {
        openSettings("omp:memory");
        return true;
      }
      if (scheme === "agent") {
        const id = url.slice("agent://".length).split(/[/?#]/)[0] ?? "";
        if (id && subagentsRef.current[id]) {
          selectSubagent(id);
          return true;
        }
      }
      return false;
    },
    [openSettings, refreshCapabilities, selectSubagent],
  );

  const handleSidebarResizeStart = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = sidebarWidth;
      const previousUserSelect = document.body.style.userSelect;
      const previousCursor = document.body.style.cursor;
      let collapsed = false;
      let latestWidth = startWidth;
      setSidebarResizing(true);
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";
      const finish = (commit: boolean) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        document.body.style.userSelect = previousUserSelect;
        document.body.style.cursor = previousCursor;
        setSidebarResizing(false);
        if (!commit) return;
        if (collapsed) {
          setSidebarVisible(false);
          return;
        }
        setSidebarVisible(true);
        setSidebarWidth(latestWidth);
        window.localStorage.setItem("ompbuddy:sidebarWidth", String(latestWidth));
      };
      const applyWidth = (clientX: number) => {
        const raw = startWidth + clientX - startX;
        if (collapsed) {
          if (raw > SIDEBAR_EXPAND_THRESHOLD) {
            collapsed = false;
            latestWidth = clampSidebarWidth(raw);
            setSidebarVisible(true);
            setSidebarWidth(latestWidth);
          }
          return;
        }
        if (raw < SIDEBAR_COLLAPSE_THRESHOLD) {
          collapsed = true;
          setSidebarVisible(false);
          return;
        }
        latestWidth = clampSidebarWidth(raw);
        setSidebarWidth(latestWidth);
      };
      const onMove = (moveEvent: PointerEvent) => applyWidth(moveEvent.clientX);
      const onUp = (upEvent: PointerEvent) => {
        applyWidth(upEvent.clientX);
        finish(true);
      };
      const onCancel = () => finish(false);
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
    },
    [sidebarWidth],
  );

  const openGlobalSearch = useCallback(() => {
    setGlobalSearchOpen(true);
  }, []);

  const handleInsertCommand = useCallback((command: string) => {
    const goesToNewTask = isNewTaskViewRef.current;
    if (goesToNewTask) {
      if (!currentRef.current.workspace) {
        const ws = activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "";
        if (ws) {
          const next: CurrentSession = { workspace: ws, groupWorkspace: ws, title: "" };
          setCurrent(next);
          currentRef.current = next;
        }
      }
      setNewTaskInput(command);
    } else {
      setInput(command);
    }
    setView("chat");
  }, []);

  const handleSuggestion = useCallback((text: string) => {
    setInput(text);
  }, []);

  const toggleRightPanel = useCallback(() => {
    setRightPanelOpen((value) => {
      const next = !value;
      window.localStorage.setItem("ompbuddy:rightPanelOpen", next ? "1" : "0");
      return next;
    });
  }, []);

  useEffect(() => {
    const resolved = resolveShortcuts(settings?.shortcuts, PLATFORM);
    const bindings = SHORTCUT_ACTIONS.filter((action) => action.scope === "app").map((action) => ({
      id: action.id,
      binding: parseBinding(resolved[action.id]),
    }));
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const target = event.target as Element | null;
      if (target && typeof target.closest === "function" && target.closest(".xterm")) return;
      for (const item of bindings) {
        if (!item.binding || !matchesShortcutEvent(event, item.binding, PLATFORM)) continue;
        event.preventDefault();
        if (item.id === "globalSearch") openGlobalSearch();
        else if (item.id === "toggleSidebar") setSidebarVisible((visible) => !visible);
        else if (item.id === "toggleRightPanel") toggleRightPanel();
        else if (item.id === "openSettings") openSettings("general");
        else if (item.id === "newTask") void startNewTask();
        else if (item.id === "closeWindow") void api.windowControl("close");
        return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [settings?.shortcuts, openGlobalSearch, openSettings, toggleRightPanel, startNewTask]);

  const toggleSessionMenu = useCallback(() => {
    setSessionMenuOpen((value) => !value);
    setSessionInfoOpen(false);
  }, []);

  const openSessionInfo = useCallback(() => {
    setSessionMenuOpen(false);
    setSessionInfoOpen(true);
  }, []);

  const closeSessionInfo = useCallback(() => {
    setSessionInfoOpen(false);
  }, []);

  const updateRightPanelWidth = useCallback((width: number) => {
    const next = clampPanelWidth(width);
    setRightPanelWidth(next);
    window.localStorage.setItem("ompbuddy:rightPanelWidth", String(next));
  }, []);

  const closeRightPanel = useCallback(() => {
    setRightPanelOpen(false);
    window.localStorage.setItem("ompbuddy:rightPanelOpen", "0");
  }, []);

  const openFileVersionsPanel = useCallback(() => {
    setSessionMenuOpen(false);
    setSessionInfoOpen(false);
    setRightPanelOpen(true);
    window.localStorage.setItem("ompbuddy:rightPanelOpen", "1");
    setRightPanelVersionsRequest({ path: "", nonce: Date.now() });
  }, []);

  const openImageInPanel = useCallback((image: ImagePreviewInput) => {
    const workspace = currentRef.current.workspace || activeWorkspaceRef.current || "";
    if (!workspace) return;
    panelImageSeqRef.current += 1;
    setSessionMenuOpen(false);
    setSessionInfoOpen(false);
    setPanelImageRequest({ id: panelImageSeqRef.current, workspace, image });
    setRightPanelOpen(true);
    window.localStorage.setItem("ompbuddy:rightPanelOpen", "1");
  }, []);

  const openImagePathInPanel = useCallback(
    (rawPath: string) => {
      const path = rawPath.trim();
      const workspace = currentRef.current.workspace || activeWorkspaceRef.current || "";
      if (!workspace || !path) return;
      void (async () => {
        try {
          const result = await unwrap(api.fsRead(workspace, path));
          if (result.kind === "image") {
            openImageInPanel({
              src: result.dataUrl,
              name: path.replace(/\\/g, "/").split("/").pop() || path,
              path,
            });
            return;
          }
          if (result.kind === "too-large") {
            pushToast("warning", t("图片过大，无法预览"), t("无法预览图片"));
          } else {
            pushToast("info", t("该文件不是可预览的图片"), t("无法预览图片"));
          }
        } catch (err) {
          pushToast("error", err instanceof Error ? err.message : String(err), t("无法预览图片"));
        }
      })();
    },
    [openImageInPanel, pushToast],
  );

  const modelConfigured = !!defaultModel || !!kernelState?.model;
  const defaultModelId = defaultModel ? defaultModel.replace(/^[^/]+\//, "") : "";
  const newTaskModelLabel = defaultModelId || kernelState?.model?.id || t("选择模型");
  const chatModel: KernelModel | undefined =
    kernelState?.model ??
    (defaultModel
      ? (() => {
          const slash = defaultModel.indexOf("/");
          const provider = slash > 0 ? defaultModel.slice(0, slash) : "";
          const id = slash > 0 ? defaultModel.slice(slash + 1) : defaultModel;
          return { provider, id, name: id };
        })()
      : undefined);
  const customProviderIds = settings?.providers.map((p) => p.id) ?? [];
  const subagentList = Object.values(subagents).sort((a, b) => a.index - b.index || a.id.localeCompare(b.id));
  const selectedSubagent = selectedSubagentId ? subagents[selectedSubagentId] : undefined;
  const groupDialogExistingNames =
    groupDialog && settings
      ? groupLabels(settings, groupDialog.mode === "rename" ? groupDialog.workspace : undefined)
      : [];
  const panelWorkspace =
    view === "chat"
      ? isNewTaskView
        ? newTaskWorkspace || activeWorkspace || settings?.defaultWorkspace || ""
        : current.workspace || activeWorkspace || ""
      : current.workspace || activeWorkspace || "";
  const panelSessionId = view === "chat" && !isNewTaskView ? current.id ?? null : null;
  const currentPresentation =
    presentationByWorkspace[normalizePath(current.workspace || activeWorkspace || "")] ?? EMPTY_PRESENTATION;
  const activePendingUi =
    view === "chat" && sessionMode === "chat" && !isNewTaskView && !loadingSession
      ? pendingUi.find((item) => samePath(item.workspace, current.workspace || activeWorkspace || ""))
      : undefined;
  const changeNewTaskMode = useCallback((mode: SessionMode) => {
    setNewTaskMode(mode);
    newTaskModeRef.current = mode;
  }, []);

  const handleGlobalSearchOpenResult = useCallback(
    async (result: SearchResult) => {
      if (result.category === "task") {
        const sessionId = result.anchor.sessionId ?? result.id;
        let session = sessions.find((item) => item.id === sessionId);
        if (!session) {
          try {
            const list = await unwrap(api.listSessions());
            setSessions(list);
            session = list.find((item) => item.id === sessionId);
          } catch {
            /* fall through to error toast */
          }
        }
        if (!session) {
          pushToast("error", t("会话不存在或已被删除"), t("打开失败"));
          return;
        }
        setChatSearchSeed(null);
        await openSession(session);
        if (currentRef.current.id === session.id && result.anchor.matchKeyword) {
          setChatSearchSeed({ keyword: result.anchor.matchKeyword, nonce: Date.now() });
        }
        return;
      }
      if (result.category === "group") {
        const workspace = result.anchor.workspace ?? result.id;
        setSidebarVisible(true);
        handleSelectWorkspace(workspace);
        setSidebarExpandToken({ workspace, nonce: Date.now() });
        return;
      }
      if (result.category === "file") {
        const workspace = result.anchor.workspace ?? "";
        const relPath = result.anchor.path ?? "";
        if (!workspace || !relPath) return;
        if (!samePath(workspace, panelWorkspace)) {
          pushToast("info", t("请在对应工作区中打开该文件"), t("打开文件"));
          return;
        }
        if (view !== "chat") setView("chat");
        setRightPanelOpen(true);
        window.localStorage.setItem("ompbuddy:rightPanelOpen", "1");
        setRightPanelOpenFileRequest({ path: relPath, nonce: Date.now() });
        return;
      }
      if (result.category === "capability") {
        const kind = result.anchor.capabilityKind;
        const name = result.anchor.name;
        if (!kind || !name) return;
        setCapabilitiesTab(kind === "skill" ? "skills" : kind === "expert" ? "experts" : "connectors");
        setCapabilityFocusRequest({ kind, name, nonce: Date.now() });
        setView("skills");
        void refreshCapabilities();
      }
    },
    [sessions, openSession, pushToast, handleSelectWorkspace, panelWorkspace, view, refreshCapabilities],
  );

  const activeChatWorkspace = current.workspace || activeWorkspace || settings?.defaultWorkspace || "";

  return (
    <div
      className="app"
      style={
        {
          "--wb-sidebar-width": `${sidebarWidth}px`,
          "--session-left-offset": `${sidebarVisible ? sidebarWidth : 0}px`,
        } as CSSProperties
      }
    >
      <TitleBar
        sidebarVisible={sidebarVisible}
        filter={sessionFilter}
        logsDir={appInfo?.logsDir ?? ""}
        onToggleSidebar={() => setSidebarVisible((v) => !v)}
        onNewTask={() => startNewTask()}
        onOpenSearch={openGlobalSearch}
        onOpenAbout={() => openSettings("about")}
        onOpenUpdate={() => setTopbarDialog("update")}
        onOpenSettings={() => openSettings("general")}
        onOpenSetupWizard={() => void openSetupWizard()}
        onOpenDiagnostics={() => setTopbarDialog("diagnostics")}
        onOpenResourceMonitor={() => setTopbarDialog("resources")}
        onOpenFeedback={() => setTopbarDialog("feedback")}
        onFilterChange={setSessionFilter}
        onToast={pushToast}
      />
      <div className="app-body">
        {sidebarVisible && (
          <Sidebar
            appInfo={appInfo}
            settings={settings}
            sessions={sessions}
            currentFile={current.file}
            activeWorkspace={activeWorkspace}
            view={view}
            automationWaitingCount={automationSnapshot?.pendingUi.length ?? 0}
            isNewTask={isNewTaskView}
            running={running || (sessionMode === "cli" && !!cliRuntime && !cliRuntime.exited)}
            filter={sessionFilter}
            expandWorkspaceToken={sidebarExpandToken}
            onNewTask={(ws) => startNewTask(ws)}
            onOpenSession={(info) => void openSession(info)}
            onAddWorkspace={() => void handleAddWorkspace()}
            onOpenCreateGroup={() => openCreateGroup(false)}
            onOpenRenameGroup={openRenameGroup}
            onRemoveWorkspace={handleRemoveWorkspace}
            onSetWorkspaceTrust={applyWorkspaceTrust}
            onRenameSession={handleRenameSession}
            onDeleteSessions={handleDeleteSessions}
            onArchiveSessions={handleArchiveSessions}
            onMoveSession={handleMoveSession}
            onSavePreferences={savePreferences}
            onSelectWorkspace={handleSelectWorkspace}
            onToast={pushToast}
            onSetView={setView}
          />
        )}
        {sidebarVisible && (
          <div
            className={`sidebar-resizer${sidebarResizing ? " is-dragging" : ""}`}
            role="separator"
            aria-orientation="vertical"
            aria-label={t("调整侧边栏宽度")}
            aria-valuemin={SIDEBAR_MIN_WIDTH}
            aria-valuemax={SIDEBAR_MAX_WIDTH}
            aria-valuenow={sidebarWidth}
            onPointerDown={handleSidebarResizeStart}
            onDoubleClick={() => {
              setSidebarWidth(SIDEBAR_EXPANDED_WIDTH);
              window.localStorage.setItem("ompbuddy:sidebarWidth", String(SIDEBAR_EXPANDED_WIDTH));
            }}
          />
        )}
        <main className="main-area">
          {view === "chat" ? (
            isNewTaskView ? (
              <NewTaskView
                settings={settings}
                commands={commands}
                kernelState={kernelState}
                approvalMode={settings?.approvalMode ?? "write"}
                currentModel={chatModel}
                defaultModelId={defaultModel}
                modelLabel={newTaskModelLabel}
                workspace={newTaskWorkspace || activeWorkspace || null}
                selectedCategory={newTaskCategory}
                input={newTaskInput}
                askMode={newTaskAsk}
                mode={newTaskMode}
                onModeChange={changeNewTaskMode}
                sessionMenuOpen={sessionMenuOpen}
                sessionInfoOpen={sessionInfoOpen}
                rightPanelOpen={rightPanelOpen}
                onToggleRightPanel={toggleRightPanel}
                capabilities={capabilities}
                attachments={newTaskAttachments}
                onAttachmentsChange={setNewTaskAttachments}
                onInputChange={setNewTaskInput}
                onSelectCategory={setNewTaskCategory}
                workspaceRoot={appInfo?.workspaceRoot ?? ""}
                onSelectWorkspace={handleSelectNewTaskWorkspace}
                onPickFolder={handleNewTaskPickFolder}
                onOpenCreateGroup={() => openCreateGroup(true)}
                onCloneWorkspace={handleCloneWorkspace}
                onToggleAsk={handleToggleAsk}
                onChangeApproval={changeApproval}
                onSend={handleNewTaskSend}
                onSelectModel={selectModel}
                queryModels={queryModels}
                onOpenSettings={openSettings}
                onOpenCapabilities={(tab) => {
                  setCapabilitiesTab(tab);
                  setView("skills");
                  void refreshCapabilities();
                }}
                onToggleSessionMenu={toggleSessionMenu}
                onOpenSessionInfo={openSessionInfo}
                onCloseSessionInfo={closeSessionInfo}
                onOpenFileVersions={openFileVersionsPanel}
                onToast={pushToast}
                onRefreshSessions={async () => {
                  await refreshSessions();
                }}
              />
            ) : sessionMode === "cli" ? (
              <CliSessionView
                title={current.title}
                sessionMeta={{
                  workspace: current.workspace,
                  groupWorkspace: current.groupWorkspace,
                  file: current.file,
                  id: current.id,
                  title: current.title,
                  worktree: current.worktree,
                }}
                runtime={cliRuntime}
                starting={cliStarting || modeSwitching}
                startError={cliError}
                modeBusy={modeSwitching || cliStarting}
                rightPanelOpen={rightPanelOpen}
                onToggleRightPanel={toggleRightPanel}
                onToggleMode={requestModeChange}
                onRetry={() => void restartCliSession()}
                onToast={pushToast}
              />
            ) : (
              <ChatView
                title={current.title}
                messages={messages}
                toolStates={toolStates}
                state={kernelState}
                advisorCatchup={advisorCatchup}
                ttsrEvents={ttsrEvents.filter(
                  (event) => event.sessionId === (current.id ?? "") || (!event.sessionId && !current.id),
                )}
                sessionActionBusy={sessionActionBusy}
                sessionExport={sessionExport}
                sessionShare={sessionShare}
                branchEntryIds={branchEntryIds}
                onRewindMessage={rewindToMessage}
                onForkFromMessage={forkFromMessage}
                onForkSession={forkSession}
                onExportSession={exportSession}
                onShareSession={shareSession}
                onCopySessionSummary={copySessionSummary}
                editResolutions={editResolutions}
                 resolvingEditId={resolvingEditId}
                 onResolveEdit={resolveEdit}
                 onOpenInternalUrl={openInternalUrl}
                 running={running}
                elapsedMs={elapsedMs}
                turnDuration={turnDuration}
                loading={loadingSession}
                kernelStatus={kernelStatus}
                kernelError={kernelError}
                modelConfigured={modelConfigured}
                sessionMenuOpen={sessionMenuOpen}
                sessionInfoOpen={sessionInfoOpen}
                rightPanelOpen={rightPanelOpen}
                onToggleRightPanel={toggleRightPanel}
                backgroundJobs={backgroundJobs}
                onCancelBackgroundJob={cancelBackgroundJob}
                sessionMeta={{
                  workspace: current.workspace,
                  groupWorkspace: current.groupWorkspace,
                  file: current.file,
                  id: current.id,
                  title: current.title,
                  worktree: current.worktree,
                }}
                onOpenImage={openImageInPanel}
                onOpenImagePath={openImagePathInPanel}
                onToggleSessionMenu={toggleSessionMenu}
                onOpenSessionInfo={openSessionInfo}
                onCloseSessionInfo={closeSessionInfo}
                onOpenFileVersions={openFileVersionsPanel}
                onToggleMode={requestModeChange}
                modeBusy={modeSwitching || cliStarting || loadingSession}
                onToast={pushToast}
                chatSearchSeed={chatSearchSeed}
                loadingTipsEnabled={settings?.loadingTips !== false}
                onDisableLoadingTips={disableLoadingTips}
                restrictedWorkspace={isRestricted(settings, activeChatWorkspace)}
                onClearWorkspaceRestriction={() => applyWorkspaceTrust(activeChatWorkspace, "trusted")}
                onRetryKernel={() => void handleRetryKernel()}
                onOpenSettings={openSettings}
                onSuggestion={handleSuggestion}
                subagentDock={
                  subagentList.length > 0 ? (
                    <SubagentDock
                      subagents={subagentList}
                      selectedId={selectedSubagentId}
                      onSelect={selectSubagent}
                    />
                  ) : null
                }
                subagentPanel={
                  selectedSubagent ? (
                    <SubagentPanel
                      key={selectedSubagent.id}
                      subagent={selectedSubagent}
                      messages={selectedSubagent.messages}
                      toolStates={selectedSubagent.toolStates}
                      loading={selectedSubagent.transcriptLoading}
                      workspace={current.workspace || activeWorkspace || ""}
                      onOpenImage={openImageInPanel}
                      onOpenImagePath={openImagePathInPanel}
                      onClose={closeSubagent}
                    />
                  ) : null
                }
              >
                <AutoresearchPanel
                  snapshot={autoresearchSnapshot}
                  loading={autoresearchLoading}
                  error={autoresearchError}
                  kernelReady={kernelStatus === "ready" && !loadingSession}
                  onRefresh={() => void refreshAutoresearch()}
                  onCommand={runAutoresearchCommand}
                  onToast={pushToast}
                />
                <ExtensionPresentation state={currentPresentation} placement="above" />
                <GoalLoopBar
                  key={`goal-${current.file ?? current.id ?? current.workspace}`}
                  goal={kernelState?.goal ?? null}
                  loop={kernelState?.loop ?? null}
                  kernelStatus={kernelStatus}
                  running={running}
                  onGoalOp={goalOp}
                  onPauseLoop={pauseLoop}
                  onStopLoop={stopLoop}
                />
                <Composer
                  key={current.file ?? current.id ?? current.workspace}
                  value={input}
                  workspace={current.workspace || activeWorkspace || ""}
                  onChange={setInput}
                  onSend={sendPrompt}
                  onStop={() => void stopRun()}
                  running={running}
                  kernelStatus={kernelStatus}
                  model={chatModel}
                  commands={commands}
                  customProviderIds={customProviderIds}
                  approvalMode={settings?.approvalMode ?? "write"}
                  onApprovalChange={changeApproval}
                  capabilities={capabilities}
                  askMode={kernelState?.planModeEnabled === true}
                  onToggleAsk={(enabled) => void handleSessionToggleAsk(enabled)}
                  contextUsage={kernelState?.contextUsage}
                  onLoadContextUsage={loadContextUsageDetails}
                  queryModels={queryModels}
                  onSelectModel={selectModel}
                  onSetThinkingLevel={setModelThinkingLevel}
                  onOpenSettings={openSettings}
                  onOpenCapabilities={(tab) => {
                    setCapabilitiesTab(tab);
                    setView("skills");
                    void refreshCapabilities();
                  }}
                  onToast={pushToast}
                  queuedMessages={kernelState?.queuedMessages}
                  runningSendMode={normalizeRunningSendMode(settings?.runningSendMode)}
                  onQueue={queuePrompt}
                  onRemoveQueued={(queue, message) => void removeQueued(queue, message)}
                  onPromoteQueued={(message) => void promoteQueued(message)}
                />
                <ExtensionPresentation state={currentPresentation} placement="below" />
              </ChatView>
            )
          ) : view === "archived" ? (
            <ArchivedView
              sessions={sessions}
              settings={settings}
              onOpenSession={(session) => void openSession(session)}
              onUnarchive={(targets) => handleArchiveSessions(targets, false)}
              onDeleteSessions={handleDeleteSessions}
              onToast={pushToast}
            />
          ) : view === "skills" ? (
            <CapabilitiesView
              workspace={current.workspace || activeWorkspace || settings?.defaultWorkspace || ""}
              snapshot={capabilities}
              loading={capabilitiesLoading}
              error={capabilitiesError}
              focusTab={capabilitiesTab}
              focusRequest={capabilityFocusRequest}
              onFocusTab={setCapabilitiesTab}
              onRefresh={refreshCapabilities}
              onMutation={onCapabilityMutation}
              onSyncKernel={() =>
                void applyCapabilityKernelSync(
                  current.workspace || activeWorkspace || settings?.defaultWorkspace || "",
                  "restart",
                )
              }
              onToast={pushToast}
              onStartTaskWithPrompt={startTaskWithPrompt}
            />
          ) : (
            <AutomationsView
              snapshot={automationSnapshot}
              loading={automationsLoading}
              settings={settings}
              defaultModel={defaultModel}
              systemTz={Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"}
              onRefresh={refreshAutomations}
              onSave={async (draft: AutomationDraft) => {
                await unwrap(api.saveAutomation(draft));
                pushToast("success", t("自动化已保存"), t("自动化"));
                await refreshAutomations();
              }}
              onDelete={async (id: string) => {
                await unwrap(api.deleteAutomation(id));
                pushToast("success", t("自动化已删除"), t("自动化"));
                await refreshAutomations();
              }}
              onSetStatus={async (id: string, status: "active" | "paused") => {
                await unwrap(api.setAutomationStatus(id, status));
                await refreshAutomations();
              }}
              onRunNow={async (id: string) => {
                await unwrap(api.runAutomationNow(id));
                await refreshAutomations();
              }}
              onCancelRun={async (runId: string) => {
                await unwrap(api.cancelAutomationRun(runId));
                await refreshAutomations();
              }}
              onUiResponse={async (runId: string, response: Record<string, unknown>) => {
                await unwrap(api.automationUiResponse(runId, response));
                await refreshAutomations();
              }}
              onOpenSession={openAutomationSession}
              onOpenSettings={openSettings}
              onToast={pushToast}
            />
          )}
        </main>
        <RightPanel
          workspace={panelWorkspace}
          open={rightPanelOpen}
          visible={view === "chat"}
          width={rightPanelWidth}
          sessionId={panelSessionId}
          kernelReady={kernelStatus === "ready" && !loadingSession && sessionMode !== "cli"}
          fsRevision={fsRevision}
          imageRequest={panelImageRequest}
          openFileRequest={rightPanelOpenFileRequest}
          versionsRequest={rightPanelVersionsRequest}
          sessionBusy={running}
          onClose={closeRightPanel}
          onWidthChange={updateRightPanelWidth}
          onToast={pushToast}
        />
      </div>

      <GlobalSearch
        open={globalSearchOpen}
        onClose={() => setGlobalSearchOpen(false)}
        currentWorkspace={panelWorkspace}
        currentSessionId={panelSessionId ?? undefined}
        onOpenResult={handleGlobalSearchOpenResult}
      />

      {settingsOpen && (
        <SettingsModal
          open={settingsOpen}
          section={settingsSection}
          workspace={current.workspace || activeWorkspace || settings?.defaultWorkspace || ""}
          settings={settings}
          theme={activeTheme}
          effectiveMode={appearanceMode}
          fontSize={activeFontSize}
          compactMode={compactMode}
          appInfo={appInfo}
          defaultModel={defaultModel}
          kernelState={kernelState}
          loadRoleData={loadRoleData}
          onSelectSection={setSettingsSection}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettings}
          onSelectTheme={selectTheme}
          onSelectFontSize={selectFontSize}
          onToggleCompact={toggleCompact}
          onSaveDefaultModel={async (selector) => {
            await applyDefaultModelFromSettings(selector);
          }}
          onSaveOmp={applyOmpSettings}
          onRunMemoryCommand={runMemoryCommand}
          kernelReady={kernelStatus === "ready" && !loadingSession && sessionMode !== "cli"}
          onToast={pushToast}
          onOpenPath={(p) => void api.openPath(p)}
          onOpenSetupWizard={() => void openSetupWizard()}
          onClearWorkspaceRestriction={(workspace) => requestWorkspaceTrustChange(workspace, "trusted")}
        />
      )}

      {onboardingOpen && settings && (
        <OnboardingWizard
          hidden={settingsOpen}
          workspace={current.workspace || activeWorkspace || settings.defaultWorkspace || ""}
          settings={settings}
          defaultModel={defaultModel}
          initialStep={onboardingStep}
          queryModels={queryModels}
          onApplySettings={saveSettings}
          onDefaultModelChange={async (selector) => {
            await applyDefaultModelFromSettings(selector);
          }}
          onToast={pushToast}
          onOpenSettings={openSettings}
          onComplete={completeSetup}
          onSkip={skipSetup}
        />
      )}

      {pendingModeSwitch === "cli" && (
        <ModeSwitchDialog
          onCancel={() => setPendingModeSwitch(null)}
          onConfirm={() => void switchChatToCli()}
        />
      )}

      {groupDialog && (
        <GroupDialog
          key={`${groupDialog.mode}:${groupDialog.workspace ?? ""}`}
          mode={groupDialog.mode}
          initialName={groupDialog.initialName}
          existingNames={groupDialogExistingNames}
          busy={groupBusy}
          onClose={() => {
            if (!groupBusy) setGroupDialog(null);
          }}
          onSubmit={(name) => void submitGroupDialog(name)}
        />
      )}

      {pendingTrust && (
        <WorkspaceTrustDialog
          workspace={pendingTrust.workspace}
          busy={trustBusy}
          onCancel={() => void cancelPendingTrust()}
          onConfirm={(trust) => void confirmPendingTrust(trust)}
        />
      )}

      {activePendingUi && (
        <ExtensionDialog
          key={activePendingUi.request.id}
          workspace={activePendingUi.workspace}
          request={activePendingUi.request}
          onDone={(requestId) =>
            updatePendingUi((prev) => prev.filter((item) => item.request.id !== requestId))
          }
          onToast={pushToast}
        />
      )}

      {topbarDialog === "diagnostics" && <DiagnosticsDialog onClose={() => setTopbarDialog(null)} />}
      {topbarDialog === "resources" && (
        <ResourceMonitorDialog onClose={() => setTopbarDialog(null)} onToast={pushToast} />
      )}
      {topbarDialog === "feedback" && (
        <FeedbackDialog appInfo={appInfo} onClose={() => setTopbarDialog(null)} onToast={pushToast} />
      )}
      {topbarDialog === "update" && <UpdateDialog onClose={() => setTopbarDialog(null)} />}

      <Toasts toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
      <ConfirmHost />
    </div>
  );
}
