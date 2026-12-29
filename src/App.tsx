import { useCallback, useEffect, useRef, useState } from "react";
import { api, unwrap } from "./bridge";
import { ChatView } from "./components/ChatView";
import { Composer } from "./components/Composer";
import { ExtensionDialog } from "./components/ExtensionDialog";
import { NewTaskView } from "./components/NewTaskView";
import { SettingsModal, isSettingsSection, type SettingsSection } from "./components/SettingsModal";
import { Sidebar, type ViewMode } from "./components/Sidebar";
import { TitleBar } from "./components/TitleBar";
import { Toasts } from "./components/Toasts";
import { AssistantView, AutomationsView, DiscoverView, LibraryView, SkillsView } from "./components/Views";
import { deriveTitle, isRecord, normalizeRawMessage, toUiMessage } from "./lib/messages";
import type {
  AgentAssets,
  AppInfo,
  ApprovalMode,
  ExtensionUiRequest,
  ImageContentInput,
  KernelModel,
  KernelState,
  ModelPickerResult,
  NewTaskTextFile,
  OmpSettingChange,
  OmpSettingsSnapshot,
  PickerRow,
  RawMessage,
  SessionInfo,
  Settings,
  SlashCommand,
  Toast,
  ToolRunState,
  UiMessage,
} from "./types";

type KernelStatus = "idle" | "starting" | "ready" | "error";

function normalizePath(p: string | undefined): string {
  return (p ?? "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

function samePath(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && normalizePath(a) === normalizePath(b);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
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
    rows.push(row);
  }
  return {
    rows,
    recent: typeof data.recent === "number" ? data.recent : 0,
    total: typeof data.total === "number" ? data.total : rows.length,
  };
}

function parseUiRequest(frame: Record<string, unknown>): ExtensionUiRequest | null {
  if (typeof frame.id !== "string" || typeof frame.method !== "string") return null;
  const req: ExtensionUiRequest = { id: frame.id, method: frame.method, raw: frame };
  if (typeof frame.title === "string") req.title = frame.title;
  if (typeof frame.message === "string") req.message = frame.message;
  if (Array.isArray(frame.options)) req.options = frame.options.filter((x): x is string => typeof x === "string");
  if (typeof frame.initialIndex === "number") req.initialIndex = frame.initialIndex;
  if (typeof frame.selectionMarker === "string") req.selectionMarker = frame.selectionMarker;
  if (Array.isArray(frame.checkedIndices)) {
    req.checkedIndices = frame.checkedIndices.filter((x): x is number => typeof x === "number");
  }
  if (typeof frame.markableCount === "number") req.markableCount = frame.markableCount;
  if (typeof frame.approval === "boolean") req.approval = frame.approval;
  if (typeof frame.toolCallId === "string") req.toolCallId = frame.toolCallId;
  if (typeof frame.placeholder === "string") req.placeholder = frame.placeholder;
  if (typeof frame.secret === "boolean") req.secret = frame.secret;
  if (typeof frame.prefill === "string") req.prefill = frame.prefill;
  if (typeof frame.notifyType === "string") req.notifyType = frame.notifyType;
  if (Array.isArray(frame.optionDetails)) {
    req.optionDetails = frame.optionDetails.map((d) => {
      if (!isRecord(d)) return {};
      return {
        description: typeof d.description === "string" ? d.description : undefined,
        label: typeof d.label === "string" ? d.label : undefined,
      };
    });
  }
  return req;
}

interface CurrentSession {
  workspace: string;
  file?: string;
  id?: string;
  title: string;
}

export default function App() {
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState("");
  const [view, setView] = useState<ViewMode>("chat");
  const [current, setCurrent] = useState<CurrentSession>({ workspace: "", title: "" });
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [kernelState, setKernelState] = useState<KernelState | null>(null);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [toolStates, setToolStates] = useState<Record<string, ToolRunState>>({});
  const [running, setRunning] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [turnDuration, setTurnDuration] = useState<number | null>(null);
  const [kernelStatus, setKernelStatus] = useState<KernelStatus>("idle");
  const [kernelError, setKernelError] = useState("");
  const [loadingSession, setLoadingSession] = useState(false);
  const [pendingUi, setPendingUi] = useState<ExtensionUiRequest[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [input, setInput] = useState("");
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [sidebarSearch, setSidebarSearch] = useState(false);
  const [showInspector, setShowInspector] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>("general");
  const [newTaskInput, setNewTaskInput] = useState("");
  const [newTaskCategory, setNewTaskCategory] = useState<string | null>(null);
  const [newTaskWorkspace, setNewTaskWorkspace] = useState<string | null>(null);
  const [newTaskAsk, setNewTaskAsk] = useState(false);
  const [assets, setAssets] = useState<AgentAssets | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);

  const activeWorkspaceRef = useRef("");
  const currentRef = useRef<CurrentSession>({ workspace: "", title: "" });
  const settingsRef = useRef<Settings | null>(null);
  const kernelStateRef = useRef<KernelState | null>(null);
  const messagesRef = useRef<UiMessage[]>([]);
  const kernelStatusRef = useRef<KernelStatus>("idle");
  const turnStartRef = useRef<number | null>(null);
  const toastSeqRef = useRef(0);
  const sessionsTimerRef = useRef<number | null>(null);
  const restartingRef = useRef(false);
  const newTaskWorkspaceRef = useRef<string | null>(null);
  const newTaskAskRef = useRef(false);
  const isNewTaskViewRef = useRef(true);

  useEffect(() => {
    activeWorkspaceRef.current = activeWorkspace;
  }, [activeWorkspace]);
  useEffect(() => {
    currentRef.current = current;
  }, [current]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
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

  const isNewTaskView = view === "chat" && messages.length === 0 && !running && !loadingSession;
  useEffect(() => {
    isNewTaskViewRef.current = isNewTaskView;
  }, [isNewTaskView]);

  const refreshAssets = useCallback(async () => {
    try {
      const data = await unwrap(api.getAgentAssets());
      setAssets(data);
    } catch {
      /* assets stay as last loaded */
    }
  }, []);

  const pushToast = useCallback((kind: Toast["kind"], message: string, title?: string) => {
    if (kind === "error" || kind === "warning") setUnreadCount((c) => Math.min(c + 1, 99));
    const id = ++toastSeqRef.current;
    setToasts((prev) => [...prev.slice(-3), { id, kind, message, title }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6000);
  }, []);

  const refreshSessions = useCallback(async () => {
    try {
      const list = await unwrap(api.listSessions());
      setSessions(list);
    } catch {
      /* keep previous list */
    }
  }, []);

  const scheduleSessionsRefresh = useCallback(() => {
    if (sessionsTimerRef.current) window.clearTimeout(sessionsTimerRef.current);
    sessionsTimerRef.current = window.setTimeout(() => {
      sessionsTimerRef.current = null;
      void refreshSessions();
    }, 350);
  }, [refreshSessions]);

  const cmd = useCallback(async (ws: string, command: Record<string, unknown>): Promise<unknown> => {
    return unwrap(api.kernelCommand(ws, command));
  }, []);

  const ensureKernel = useCallback(async (ws: string): Promise<boolean> => {
    if (!ws) return false;
    setKernelStatus((prev) => (prev === "ready" ? "ready" : "starting"));
    try {
      await unwrap(api.ensureKernel(ws));
      setKernelStatus("ready");
      kernelStatusRef.current = "ready";
      setKernelError("");
      return true;
    } catch (err) {
      const msg = errorText(err);
      setKernelStatus("error");
      kernelStatusRef.current = "error";
      setKernelError(msg);
      pushToast("error", msg, "执行内核启动失败");
      return false;
    }
  }, [pushToast]);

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
    async (ws: string) => {
      const st = parseState(await cmd(ws, { type: "get_state" }));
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

  const loadSessionHistory = useCallback(
    async (ws: string) => {
      const [stData, msgData, cmdData] = await Promise.all([
        cmd(ws, { type: "get_state" }),
        cmd(ws, { type: "get_messages" }),
        cmd(ws, { type: "get_available_commands" }),
      ]);
      const st = parseState(stData);
      const list = parseMessages(msgData).map((m, i) => toUiMessage(m, `hist:${i}`));
      setKernelState(st);
      kernelStateRef.current = st;
      setMessages(list);
      messagesRef.current = list;
      setCommands(parseCommands(cmdData));
      setToolStates({});
      setRunning(!!st?.isStreaming);
      if (!st?.isStreaming) setTurnDuration(null);
      if (st) {
        setCurrent((prev) => {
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
    },
    [cmd],
  );

  const startNewTask = useCallback((requestedWorkspace?: string) => {
    const ws =
      requestedWorkspace ||
      activeWorkspaceRef.current ||
      settingsRef.current?.defaultWorkspace ||
      "";
    if (!ws) return;
    setActiveWorkspace(ws);
    activeWorkspaceRef.current = ws;
    setView("chat");
    setMessages([]);
    messagesRef.current = [];
    setToolStates({});
    setRunning(false);
    turnStartRef.current = null;
    setTurnDuration(null);
    setElapsedMs(0);
    setKernelState(null);
    kernelStateRef.current = null;
    setKernelError("");
    const blank: CurrentSession = { workspace: ws, title: "" };
    setCurrent(blank);
    currentRef.current = blank;
    setNewTaskWorkspace(null);
    newTaskWorkspaceRef.current = null;
  }, []);

  const openSession = useCallback(
    async (info: SessionInfo) => {
      setView("chat");
      setActiveWorkspace(info.cwd);
      activeWorkspaceRef.current = info.cwd;
      setLoadingSession(true);
      setMessages([]);
      messagesRef.current = [];
      setToolStates({});
      setRunning(false);
      turnStartRef.current = null;
      setTurnDuration(null);
      setElapsedMs(0);
      setKernelState(null);
      kernelStateRef.current = null;
      setCommands([]);
      setPendingUi([]);
      setKernelError("");
      const target: CurrentSession = { workspace: info.cwd, file: info.file, id: info.id, title: info.title };
      setCurrent(target);
      currentRef.current = target;
      setKernelStatus((prev) => (prev === "ready" ? "ready" : "idle"));
      try {
        const ok = await ensureKernel(info.cwd);
        if (!ok) return;
        await cmd(info.cwd, { type: "open_session", sessionDir: info.dir, sessionId: info.id });
        await loadSessionHistory(info.cwd);
      } catch (err) {
        pushToast("error", errorText(err), "打开会话失败");
      } finally {
        setLoadingSession(false);
      }
    },
    [cmd, ensureKernel, loadSessionHistory, pushToast],
  );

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

  useEffect(() => {
    const offFrame = api.onFrame(({ workspace: ws, frame }) => {
      const active = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!samePath(ws, active)) return;
      const type = typeof frame.type === "string" ? frame.type : "";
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
          if (status === "error" && err) pushToast("error", err, "请求失败");
          finishTurn();
          scheduleSessionsRefresh();
          break;
        }
        case "session_settled":
          finishTurn();
          scheduleSessionsRefresh();
          break;
        case "extension_ui_request": {
          const method = typeof frame.method === "string" ? frame.method : "";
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
            break;
          }
          if (method === "cancel") {
            const targetId = typeof frame.targetId === "string" ? frame.targetId : "";
            setPendingUi((prev) => prev.filter((r) => r.id !== targetId));
            break;
          }
          if (["select", "confirm", "input", "editor", "ask", "form"].includes(method)) {
            const req = parseUiRequest(frame);
            if (req) setPendingUi((prev) => (prev.some((p) => p.id === req.id) ? prev : [...prev, req]));
          }
          break;
        }
        case "notice": {
          const message = typeof frame.message === "string" ? frame.message : "";
          const level = typeof frame.level === "string" ? frame.level : "info";
          if (message) pushToast(level === "error" ? "error" : level === "warning" ? "warning" : "info", message, "omp");
          break;
        }
        case "auto_retry_start": {
          const attempt = typeof frame.attempt === "number" ? frame.attempt : 0;
          const maxAttempts = typeof frame.maxAttempts === "number" ? frame.maxAttempts : 0;
          pushToast("warning", `模型请求失败，正在重试（${attempt}/${maxAttempts}）…`, "自动重试");
          break;
        }
        case "auto_compaction_start":
          pushToast("info", "上下文接近上限，正在自动压缩…", "上下文压缩");
          break;
        case "extension_error": {
          const message = typeof frame.error === "string" ? frame.error : "扩展执行出错";
          pushToast("error", message, "扩展错误");
          break;
        }
        case "rpc_frame_error":
          pushToast("error", "omp 内核返回了超出传输限制的帧", "协议错误");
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
            if (err) pushToast("error", err);
            finishTurn();
          }
          break;
        }
        default:
          break;
      }
    });

    const offExit = api.onKernelExit(({ workspace: ws, code }) => {
      if (restartingRef.current) return;
      const active = currentRef.current.workspace || activeWorkspaceRef.current;
      if (!samePath(ws, active)) return;
      setKernelStatus("error");
      kernelStatusRef.current = "error";
      setKernelError(`omp 内核已退出（code ${code ?? "null"}）`);
      finishTurn();
      pushToast("error", `omp 内核已退出（code ${code ?? "null"}）`, "执行内核");
    });

    return () => {
      offFrame();
      offExit();
    };
  }, [applyMessageEvent, finishTurn, pushToast, scheduleSessionsRefresh]);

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
      const cur = currentRef.current;
      if (cur.file && cur.id) {
        const dir = cur.file.replace(/[\\/][^\\/]+$/, "");
        try {
          await cmd(ws, { type: "open_session", sessionDir: dir, sessionId: cur.id });
          await loadSessionHistory(ws);
          return;
        } catch {
          /* fall through to a fresh session */
        }
      }
      try {
        await cmd(ws, { type: "new_session" });
        await applyThinkingDefault(ws);
        await loadSessionHistory(ws);
      } catch {
        /* kernel error already surfaced */
      }
    },
    [applyThinkingDefault, cmd, loadSessionHistory],
  );

  useEffect(() => {
    const onFocus = () => void refreshAssets();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshAssets]);

  useEffect(() => {
    let canceled = false;
    void (async () => {
      try {
        const [info, loadedSettings, list, loadedAssets] = await Promise.all([
          unwrap(api.appInfo()),
          unwrap(api.getSettings()),
          unwrap(api.listSessions()),
          unwrap(api.getAgentAssets()),
        ]);
        if (canceled) return;
        setAppInfo(info);
        setSettings(loadedSettings);
        settingsRef.current = loadedSettings;
        setSessions(list);
        setAssets(loadedAssets);
        const ws = loadedSettings.defaultWorkspace || loadedSettings.workspaces[0] || "";
        setActiveWorkspace(ws);
        activeWorkspaceRef.current = ws;
        const blank: CurrentSession = { workspace: ws, title: "" };
        setCurrent(blank);
        currentRef.current = blank;
        if (ws && loadedSettings.defaultModel) {
          void (async () => {
            const ready = await ensureKernel(ws);
            if (!ready) return;
            try {
              await applyThinkingDefault(ws);
              await loadSessionHistory(ws);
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

  const sendPromptTo = useCallback(
    async (ws: string, text: string, images: ImageContentInput[]) => {
      const cur = currentRef.current;
      if (!cur.title && messagesRef.current.length === 0) {
        const title = deriveTitle(text || (images.length > 0 ? "图片任务" : ""));
        if (title) {
          try {
            await cmd(ws, { type: "set_session_name", name: title });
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
          finishTurn();
          await loadSessionHistory(ws);
          scheduleSessionsRefresh();
        }
      } catch (err) {
        finishTurn();
        pushToast("error", errorText(err), "发送失败");
      }
    },
    [cmd, finishTurn, loadSessionHistory, pushToast, scheduleSessionsRefresh],
  );

  const sendPrompt = useCallback(
    async (text: string, images: ImageContentInput[]) => {
      const cur = currentRef.current;
      const ws = cur.workspace || activeWorkspaceRef.current;
      if (!ws) return;
      const s = settingsRef.current;
      const hasModel = !!s?.defaultModel || !!kernelStateRef.current?.model;
      if (!hasModel) {
        setSettingsSection("models");
        setSettingsOpen(true);
        pushToast("warning", "请先在设置中配置模型服务");
        return;
      }
      const ready = await ensureKernel(ws);
      if (!ready) return;
      setInput("");
      await sendPromptTo(ws, text, images);
    },
    [ensureKernel, pushToast, sendPromptTo],
  );

  const handleNewTaskSend = useCallback(
    async (text: string, images: ImageContentInput[], files: NewTaskTextFile[]): Promise<boolean> => {
      const s = settingsRef.current;
      const ws =
        newTaskWorkspaceRef.current ||
        currentRef.current.workspace ||
        activeWorkspaceRef.current ||
        s?.defaultWorkspace ||
        "";
      if (!ws) return false;
      const hasModel = !!s?.defaultModel || !!kernelStateRef.current?.model;
      if (!hasModel) {
        setSettingsSection("models");
        setSettingsOpen(true);
        pushToast("warning", "请先在设置中配置模型服务");
        return false;
      }
      setActiveWorkspace(ws);
      activeWorkspaceRef.current = ws;
      const ready = await ensureKernel(ws);
      if (!ready) return false;
      const emptySession: CurrentSession = { workspace: ws, title: "" };
      setCurrent(emptySession);
      currentRef.current = emptySession;
      setMessages([]);
      messagesRef.current = [];
      setToolStates({});
      try {
        await cmd(ws, { type: "new_session" });
        const st = await refreshState(ws);
        const next: CurrentSession = { workspace: ws, file: st?.sessionFile, id: st?.sessionId, title: "" };
        setCurrent(next);
        currentRef.current = next;
        await applyThinkingDefault(ws);
        if (newTaskAskRef.current) {
          try {
            await cmd(ws, { type: "prompt", message: "/plan on" });
          } catch {
            /* plan mode is best-effort */
          }
        }
      } catch (err) {
        pushToast("error", errorText(err), "创建会话失败");
        return false;
      }
      setNewTaskInput("");
      const fileBlock = files.length
        ? `\n\n${files.map((f) => `<file name="${f.name}">\n${f.content}\n</file>`).join("\n\n")}`
        : "";
      const message = `${text}${fileBlock}`.trim();
      await sendPromptTo(ws, message || "请阅读附带的文件并说明内容。", images);
      return true;
    },
    [applyThinkingDefault, cmd, ensureKernel, pushToast, refreshState, sendPromptTo],
  );

  const handleNewTaskPickFolder = useCallback(async () => {
    try {
      const res = await unwrap(api.addWorkspace());
      setSettings(res.settings);
      settingsRef.current = res.settings;
      const folder = res.folder;
      if (!res.canceled && folder) {
        setNewTaskWorkspace(folder);
        newTaskWorkspaceRef.current = folder;
        setActiveWorkspace(folder);
        activeWorkspaceRef.current = folder;
        setCurrent((prev) => {
          const next = { ...prev, workspace: folder };
          currentRef.current = next;
          return next;
        });
      }
    } catch (err) {
      pushToast("error", errorText(err));
    }
  }, [pushToast]);

  const handleNewTaskCreateGroup = useCallback(
    async (name: string) => {
      const res = await unwrap(api.createWorkspace(name));
      setSettings(res.settings);
      settingsRef.current = res.settings;
      setNewTaskWorkspace(res.folder);
      newTaskWorkspaceRef.current = res.folder;
      setActiveWorkspace(res.folder);
      activeWorkspaceRef.current = res.folder;
      setCurrent((prev) => {
        const next = { ...prev, workspace: res.folder };
        currentRef.current = next;
        return next;
      });
      pushToast("success", `已新建分组「${name}」`);
    },
    [pushToast],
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
        const next = { ...prev, workspace: target };
        currentRef.current = next;
        return next;
      });
    }
  }, []);

  const handleToggleAsk = useCallback((enabled: boolean) => {
    setNewTaskAsk(enabled);
    newTaskAskRef.current = enabled;
  }, []);

  const stopRun = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (!ws) return;
    try {
      await cmd(ws, { type: "abort" });
    } catch (err) {
      pushToast("error", errorText(err));
    }
  }, [cmd, pushToast]);

  const queryModels = useCallback(async (): Promise<ModelPickerResult> => {
    const s = settingsRef.current;
    const ws =
      (isNewTaskViewRef.current ? newTaskWorkspaceRef.current : null) ||
      currentRef.current.workspace ||
      activeWorkspaceRef.current ||
      s?.defaultWorkspace ||
      "";
    if (!ws) return { rows: [], recent: 0, total: 0 };
    if (!s?.defaultModel && !kernelStateRef.current?.model) return { rows: [], recent: 0, total: 0 };
    const ready = await ensureKernel(ws);
    if (!ready) return { rows: [], recent: 0, total: 0 };
    const data = await cmd(ws, { type: "get_model_picker", query: "", limit: 60 });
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
        if (!s) return;
        const modelStr = `${row.provider}/${row.id}`;
        if (s.defaultModel === modelStr) return;
        restartingRef.current = true;
        try {
          const saved = await unwrap(api.saveSettings({ ...s, defaultModel: modelStr }));
          setSettings(saved);
          settingsRef.current = saved;
          setKernelStatus("idle");
          kernelStatusRef.current = "idle";
          setKernelState(null);
          kernelStateRef.current = null;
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
        pushToast("error", errorText(err), "切换模型失败");
      }
    },
    [cmd, ensureKernel, pushToast, refreshState],
  );

  const saveSettings = useCallback(
    async (next: Settings) => {
      const prev = settingsRef.current;
      const willRestart =
        !!prev &&
        (prev.defaultModel !== next.defaultModel ||
          prev.approvalMode !== next.approvalMode ||
          JSON.stringify(prev.providers) !== JSON.stringify(next.providers) ||
          JSON.stringify(prev.env) !== JSON.stringify(next.env));
      if (willRestart) restartingRef.current = true;
      try {
        const saved = await unwrap(api.saveSettings(next));
        setSettings(saved);
        settingsRef.current = saved;
        if (willRestart) {
          setKernelStatus("idle");
          kernelStatusRef.current = "idle";
          setKernelState(null);
          kernelStateRef.current = null;
          if (!isNewTaskViewRef.current) {
            const ws = currentRef.current.workspace || activeWorkspaceRef.current;
            if (ws && saved.defaultModel) {
              const ok = await ensureKernel(ws);
              if (ok) await reopenCurrent(ws);
            }
          }
        } else if (saved.thinkingLevel && saved.thinkingLevel !== "auto") {
          const ws = currentRef.current.workspace || activeWorkspaceRef.current;
          if (ws && kernelStatusRef.current === "ready") {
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
    [cmd, ensureKernel, refreshState, reopenCurrent],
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
        if (syncsApproval && prev && prev.approvalMode !== res.settings.approvalMode) {
          setKernelStatus("idle");
          kernelStatusRef.current = "idle";
          setKernelState(null);
          kernelStateRef.current = null;
          if (!isNewTaskViewRef.current) {
            const target = currentRef.current.workspace || activeWorkspaceRef.current;
            if (target && res.settings.defaultModel) {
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
    [ensureKernel, reopenCurrent],
  );

  const changeApproval = useCallback(
    async (mode: ApprovalMode) => {
      const s = settingsRef.current;
      if (!s) return;
      try {
        await saveSettings({ ...s, approvalMode: mode });
        pushToast("success", "权限模式已更新");
      } catch (err) {
        pushToast("error", errorText(err));
      }
    },
    [pushToast, saveSettings],
  );

  const handleAddWorkspace = useCallback(async () => {
    try {
      const res = await unwrap(api.addWorkspace());
      setSettings(res.settings);
      settingsRef.current = res.settings;
      const folder = res.folder;
      if (!res.canceled && folder) {
        setActiveWorkspace(folder);
        activeWorkspaceRef.current = folder;
        if (!currentRef.current.file && messagesRef.current.length === 0) {
          setCurrent((prev) => {
            const next = { ...prev, workspace: folder };
            currentRef.current = next;
            return next;
          });
        }
      }
    } catch (err) {
      pushToast("error", errorText(err));
    }
  }, [pushToast]);

  const handleSelectWorkspace = useCallback((ws: string) => {
    setActiveWorkspace(ws);
    activeWorkspaceRef.current = ws;
    if (!currentRef.current.file && messagesRef.current.length === 0) {
      setCurrent((prev) => {
        const next = { ...prev, workspace: ws };
        currentRef.current = next;
        return next;
      });
    }
  }, []);

  const handleExport = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (!ws) return;
    try {
      const data = await cmd(ws, { type: "export_html" });
      const filePath = isRecord(data) && typeof data.path === "string" ? data.path : "";
      if (filePath) {
        pushToast("success", `已导出到 ${filePath}`, "导出会话");
        await api.openPath(filePath);
      } else {
        pushToast("success", "会话已导出", "导出会话");
      }
    } catch (err) {
      pushToast("error", errorText(err), "导出失败");
    }
  }, [cmd, pushToast]);

  const handleRetryKernel = useCallback(async () => {
    const ws = currentRef.current.workspace || activeWorkspaceRef.current;
    if (!ws) return;
    setKernelError("");
    const ok = await ensureKernel(ws);
    if (!ok) return;
    await applyThinkingDefault(ws);
    await reopenCurrent(ws);
  }, [applyThinkingDefault, ensureKernel, reopenCurrent]);

  const openSettings = useCallback((section = "general") => {
    setSettingsSection(isSettingsSection(section) ? section : "general");
    setSettingsOpen(true);
  }, []);

  const openSearch = useCallback(() => {
    setSidebarVisible(true);
    setSidebarSearch(true);
  }, []);

  const handleInsertCommand = useCallback((command: string) => {
    if (!currentRef.current.workspace) {
      const ws = activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "";
      if (ws) {
        const next: CurrentSession = { workspace: ws, title: "" };
        setCurrent(next);
        currentRef.current = next;
      }
    }
    if (!currentRef.current.file && !currentRef.current.id) setNewTaskInput(command);
    else setInput(command);
    setView("chat");
  }, []);

  const handleSuggestion = useCallback((text: string) => {
    setInput(text);
  }, []);

  const modelConfigured = !!settings?.defaultModel || !!kernelState?.model;
  const defaultModelId = settings?.defaultModel ? settings.defaultModel.replace(/^[^/]+\//, "") : "";
  const newTaskModelLabel = defaultModelId || kernelState?.model?.id || "选择模型";
  const chatModel: KernelModel | undefined =
    kernelState?.model ??
    (settings?.defaultModel
      ? (() => {
          const slash = settings.defaultModel.indexOf("/");
          const provider = slash > 0 ? settings.defaultModel.slice(0, slash) : "";
          const id = slash > 0 ? settings.defaultModel.slice(slash + 1) : settings.defaultModel;
          return { provider, id, name: id };
        })()
      : undefined);
  const customProviderIds = settings?.providers.map((p) => p.id) ?? [];

  return (
    <div className="app">
      <TitleBar
        onToggleSidebar={() => setSidebarVisible((v) => !v)}
        onOpenSearch={openSearch}
        onOpenAbout={() => openSettings("about")}
        onOpenSettings={() => openSettings("general")}
        dataDir={appInfo?.userDataDir ?? ""}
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
            isNewTask={isNewTaskView}
            unreadCount={unreadCount}
            searchOpen={sidebarSearch}
            onBell={() => {
              setUnreadCount(0);
              pushToast("info", unreadCount > 0 ? "通知已清除" : "暂无新通知");
            }}
            onCloseSearch={() => setSidebarSearch(false)}
            onNewTask={(ws) => startNewTask(ws)}
            onOpenSession={(info) => void openSession(info)}
            onAddWorkspace={() => void handleAddWorkspace()}
            onSelectWorkspace={handleSelectWorkspace}
            onSetView={setView}
            onOpenSettings={openSettings}
            onOpenAbout={() => openSettings("about")}
            onOpenExternal={(url) => void api.openExternal(url)}
          />
        )}
        <main className="main-area">
          {view === "chat" ? (
            isNewTaskView ? (
              <NewTaskView
                settings={settings}
                commands={commands}
                kernelState={kernelState}
                approvalMode={settings?.approvalMode ?? "yolo"}
                currentModel={chatModel}
                modelLabel={newTaskModelLabel}
                workspace={newTaskWorkspace}
                selectedCategory={newTaskCategory}
                input={newTaskInput}
                askMode={newTaskAsk}
                showInspector={showInspector}
                assets={assets}
                onInputChange={setNewTaskInput}
                onSelectCategory={setNewTaskCategory}
                onSelectWorkspace={handleSelectNewTaskWorkspace}
                onPickFolder={handleNewTaskPickFolder}
                onCreateGroup={handleNewTaskCreateGroup}
                onToggleAsk={handleToggleAsk}
                onChangeApproval={changeApproval}
                onSend={handleNewTaskSend}
                onSelectModel={selectModel}
                queryModels={queryModels}
                onOpenSettings={openSettings}
                onOpenLibrary={() => setView("library")}
                onOpenSkillsView={() => {
                  setView("skills");
                  void refreshAssets();
                }}
                onToggleInspector={() => setShowInspector((v) => !v)}
                onToast={pushToast}
              />
            ) : (
              <ChatView
                title={current.title}
                messages={messages}
                toolStates={toolStates}
                state={kernelState}
                running={running}
                elapsedMs={elapsedMs}
                turnDuration={turnDuration}
                loading={loadingSession}
                kernelStatus={kernelStatus}
                kernelError={kernelError}
                modelConfigured={modelConfigured}
                showInspector={showInspector}
                sessionMeta={{ workspace: current.workspace, file: current.file, id: current.id, title: current.title }}
                onToggleInspector={() => setShowInspector((v) => !v)}
                onExport={() => void handleExport()}
                onOpenSearch={openSearch}
                onRetryKernel={() => void handleRetryKernel()}
                onOpenSettings={openSettings}
                onSuggestion={handleSuggestion}
              >
                <Composer
                  value={input}
                  onChange={setInput}
                  onSend={(text, images) => void sendPrompt(text, images)}
                  onStop={() => void stopRun()}
                  running={running}
                  kernelStatus={kernelStatus}
                  model={chatModel}
                  commands={commands}
                  customProviderIds={customProviderIds}
                  approvalMode={settings?.approvalMode ?? "yolo"}
                  onApprovalChange={changeApproval}
                  onPickImages={() => unwrap(api.pickImages())}
                  queryModels={queryModels}
                  onSelectModel={selectModel}
                  onOpenSettings={openSettings}
                  onToast={pushToast}
                />
              </ChatView>
            )
          ) : view === "assistant" ? (
            <AssistantView
              state={kernelState}
              onOpenSettings={openSettings}
              onPromptSuggestion={(text) => {
                setNewTaskInput(text);
                setView("chat");
              }}
            />
          ) : view === "skills" ? (
            <SkillsView
              commands={commands}
              appInfo={appInfo}
              onOpenPath={(p) => void api.openPath(p)}
              onOpenExternal={(url) => void api.openExternal(url)}
              onInsertCommand={handleInsertCommand}
            />
          ) : view === "automations" ? (
            <AutomationsView state={kernelState} onInsertCommand={handleInsertCommand} />
          ) : view === "library" ? (
            <LibraryView
              sessions={sessions}
              appInfo={appInfo}
              onOpenPath={(p) => void api.openPath(p)}
              onOpenExternal={(url) => void api.openExternal(url)}
              onOpenSession={(info) => void openSession(info)}
              onRefresh={() => void refreshSessions()}
            />
          ) : (
            <DiscoverView
              appInfo={appInfo}
              onOpenPath={(p) => void api.openPath(p)}
              onOpenExternal={(url) => void api.openExternal(url)}
              onOpenSettings={openSettings}
            />
          )}
        </main>
      </div>

      {settingsOpen && (
        <SettingsModal
          open={settingsOpen}
          section={settingsSection}
          workspace={current.workspace || activeWorkspace || settings?.defaultWorkspace || ""}
          settings={settings}
          appInfo={appInfo}
          onSelectSection={setSettingsSection}
          onClose={() => setSettingsOpen(false)}
          onSave={saveSettings}
          onSaveOmp={applyOmpSettings}
          onToast={pushToast}
          onOpenPath={(p) => void api.openPath(p)}
        />
      )}

      {pendingUi.length > 0 && (
        <ExtensionDialog
          workspace={current.workspace || activeWorkspace}
          request={pendingUi[0]}
          onDone={() => setPendingUi((prev) => prev.slice(1))}
          onToast={pushToast}
        />
      )}

      <Toasts toasts={toasts} onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))} />
    </div>
  );
}
