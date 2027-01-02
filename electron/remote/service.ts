import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as QRCode from "qrcode";
import { createResponder, type KeyPair, type NoiseTransport, type ResponderHandshake } from "./crypto";
import {
  deriveTitle,
  normalizeForRemote,
  parseUiRequestForRemote,
  truncateWithEllipsis,
  truncateToolPayload,
  type RemoteUiMessage,
  type RemoteUiRequest,
} from "./normalize";
import { fitFormForRemote, hasFormContent, parseFormHtmlForRemote } from "./html-form";
import {
  base64urlDecodeStrict,
  ChunkAssembler,
  createPairingOffer,
  DEFAULT_REMOTE_RELAY_URL,
  deviceIdFor,
  encodeApplicationMessage,
  isRecord,
  parseEnvelope,
  REMOTE_PROTO,
  RemoteProtocolError,
  sessionKey,
  UI_RESPONSE_KEYS,
  validateRequestMethod,
  workspaceIdFor,
  workspacePathKey,
  type PairingOffer,
  type RemoteEnvelope,
  type RemoteMethod,
} from "./protocol";
import { RelayClient, type RelayClientOptions, type RelayStatus } from "./relay-client";
import { RemoteStore, type RemoteDeviceRecord, type RemoteIdentity } from "./store";
import type {
  Automation,
  AutomationRun,
  AutomationSchedule,
  AutomationSnapshot,
} from "../automations/schedule";
import type {
  RemoteAutomation,
  RemoteAutomationAction,
  RemoteAutomationDeps,
  RemoteAutomationNotice,
  RemoteAutomationPendingUi,
  RemoteAutomationRun,
  RemoteAutomationSchedule,
  RemoteDeps,
  RemoteDeviceInfo,
  RemotePairingInfo,
  RemotePresentation,
  RemotePresentationWidget,
  RemoteSessionInfo,
  RemoteSnapshot,
  RemoteStatus,
  RemoteWorkspace,
} from "./types";

const STREAM_MAX_EVENTS = 1000;
const STREAM_TTL_MS = 5 * 60 * 1000;
const STREAM_CLEANUP_DELAY_MS = 5 * 60 * 1000;
const SNAPSHOT_PAGE_SIZE = 30;
const DEFAULT_HISTORY_LIMIT = 30;
const DEFAULT_DESKTOP_NAME = "OmpBuddy Desktop";
const MAX_PLAN_CONTENT_CHARS = 32 * 1024;
const MAX_AUTOMATION_PENDING_UI = 10;
const MAX_AUTOMATION_PENDING_BYTES = 512 * 1024;
const MAX_AUTOMATION_LIST = 100;
const MAX_AUTOMATION_LIST_BYTES = 1024 * 1024;
const MAX_AUTOMATION_PROMPT_CHARS = 4000;
const MAX_AUTOMATION_COMMAND_CHARS = 2000;
const DEFAULT_AUTOMATION_RUNS_LIMIT = 20;
const MAX_AUTOMATION_RUNS_LIMIT = 50;
const MAX_AUTOMATION_RUNS_BYTES = 1536 * 1024;
const MAX_AUTOMATION_OUTPUT_CHARS = 4000;
const MAX_AUTOMATION_ERROR_CHARS = 4000;
const MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS = 1000;
const AUTOMATION_TERMINAL_STATUSES = new Set(["completed", "failed", "skipped", "aborted"]);

function isTerminalAutomationRun(status: string): boolean {
  return AUTOMATION_TERMINAL_STATUSES.has(status);
}

export interface RemoteServiceOptions {
  now?: () => number;
  relayFactory?: (options: RelayClientOptions) => RelayClient;
  qrcodeToDataURL?: (text: string, options: { margin: number; width: number }) => Promise<string>;
  coalesceMs?: number;
  sessionsChangedThrottleMs?: number;
  pairingTtlMs?: number;
  streamCleanupDelayMs?: number;
  pairFile?: string;
  officialRegistrationKey?: string;
  readPlanFile?: (filePath: string) => string | null;
}

function loadOfficialRegistrationKey(): string | undefined {
  try {
    const file = path.join(__dirname, "official-config.js");
    if (!fs.existsSync(file)) return undefined;
    const mod = require(file) as { OFFICIAL_REMOTE_REGISTRATION_KEY?: unknown };
    return typeof mod.OFFICIAL_REMOTE_REGISTRATION_KEY === "string" && mod.OFFICIAL_REMOTE_REGISTRATION_KEY.trim()
      ? mod.OFFICIAL_REMOTE_REGISTRATION_KEY.trim()
      : undefined;
  } catch {
    return undefined;
  }
}

function defaultReadPlanFile(filePath: string): string | null {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return null;
    const maxBytes = Math.min(stat.size, MAX_PLAN_CONTENT_CHARS * 4 + 4);
    const fd = fs.openSync(filePath, "r");
    try {
      const buf = Buffer.alloc(maxBytes);
      const read = fs.readSync(fd, buf, 0, maxBytes, 0);
      return buf.subarray(0, read).toString("utf8");
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

interface DevOverride {
  enabled: boolean;
  relayUrl?: string;
  registrationKey?: string;
}

interface OfferState {
  offer: PairingOffer;
  url: string;
  expiresAt: number;
  qrDataUrl: string;
  timer?: NodeJS.Timeout;
}

interface PendingUiEntry {
  key: string;
  workspaceKey: string;
  workspaceId: string;
  sessionId: string;
  request: RemoteUiRequest;
}

interface StreamEvent {
  seq: number;
  event: string;
  data: unknown;
  ts: number;
}

interface StreamState {
  seq: number;
  events: StreamEvent[];
  timer?: NodeJS.Timeout;
}

interface CoalescedEntry {
  timer: NodeJS.Timeout;
  workspaceId: string;
  sessionId: string;
  event: "message" | "tool";
  data: Record<string, unknown>;
}

interface ClientConn {
  connId: string;
  phase: "handshake" | "ready" | "closed";
  responder: ResponderHandshake | null;
  transport: NoiseTransport | null;
  assembler: ChunkAssembler;
  deviceId?: string;
  attachedSession?: string;
  requestChain: Promise<void>;
}

function normalizeRelayUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (url.protocol === "http:") url.protocol = "ws:";
    else if (url.protocol === "https:") url.protocol = "wss:";
    else if (url.protocol !== "ws:" && url.protocol !== "wss:") return "";
    if (!url.hostname) return "";
    return `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return "";
  }
}

function modelString(state: Record<string, unknown>): string | null {
  const model = state.model;
  if (typeof model === "string" && model.trim()) return model;
  if (isRecord(model) && typeof model.provider === "string" && typeof model.id === "string") {
    return `${model.provider}/${model.id}`;
  }
  if (isRecord(model) && typeof model.id === "string") return model.id;
  if (typeof state.provider === "string" && typeof state.modelId === "string") return `${state.provider}/${state.modelId}`;
  return null;
}

const MAX_PRESENTATION_ENTRIES = 20;
const MAX_PRESENTATION_LINES = 100;
const MAX_PRESENTATION_LINE_CHARS = 2000;
const MAX_PRESENTATION_BYTES = 256 * 1024;
const MAX_PENDING_PRESENTATION_FRAMES = 50;

function clonePresentation(presentation?: RemotePresentation): RemotePresentation {
  if (!presentation) return { statuses: {}, widgets: {} };
  const widgets: Record<string, RemotePresentationWidget> = {};
  for (const [key, widget] of Object.entries(presentation.widgets)) {
    widgets[key] = { placement: widget.placement, lines: [...widget.lines] };
  }
  return {
    statuses: { ...presentation.statuses },
    widgets,
    ...(presentation.title ? { title: presentation.title } : {}),
    ...(presentation.editorText ? { editorText: { ...presentation.editorText } } : {}),
    ...(presentation.openUrl ? { openUrl: { ...presentation.openUrl } } : {}),
  };
}

function presentationCoreBytes(presentation: RemotePresentation): number {
  const core = {
    statuses: presentation.statuses,
    widgets: presentation.widgets,
    ...(presentation.title ? { title: presentation.title } : {}),
  };
  return Buffer.byteLength(JSON.stringify(core), "utf8");
}

function queueSnapshot(value: unknown): { steering: string[]; followUp: string[]; liveSteered: number } {
  if (!isRecord(value)) return { steering: [], followUp: [], liveSteered: 0 };
  const strings = (item: unknown) => (Array.isArray(item) ? item.filter((x): x is string => typeof x === "string") : []);
  const steering = strings(value.steering);
  const rawLive = typeof value.liveSteered === "number" && Number.isFinite(value.liveSteered) ? Math.floor(value.liveSteered) : 0;
  const liveSteered = Math.max(0, Math.min(steering.length, rawLive));
  return { steering, followUp: strings(value.followUp), liveSteered };
}

export class RemoteService {
  private readonly deps: RemoteDeps;
  private readonly options: RemoteServiceOptions;
  private readonly remoteStore: RemoteStore;
  private readonly now: () => number;
  private readonly coalesceMs: number;
  private readonly throttleMs: number;
  private readonly pairingTtlMs: number;
  private readonly streamCleanupDelayMs: number;
  private readonly officialRegistrationKey: string | undefined;
  private readonly readPlanFile: (filePath: string) => string | null;
  private identity: RemoteIdentity;
  private devices: RemoteDeviceRecord[];
  private relayClient: RelayClient | null = null;
  private relayConfigKey = "";
  private relayState: RelayStatus | "idle" = "idle";
  private lastError: string | null = null;
  private stopped = true;
  private devOverride: DevOverride | null = null;
  private offer: OfferState | null = null;
  private readonly conns = new Map<string, ClientConn>();
  private readonly streams = new Map<string, StreamState>();
  private readonly pendingUi = new Map<string, PendingUiEntry>();
  private readonly presentations = new Map<string, RemotePresentation>();
  private readonly pendingPresentation = new Map<string, Record<string, unknown>[]>();
  private readonly knownSessions = new Map<string, RemoteSessionInfo>();
  private readonly workspaceCurrentSession = new Map<string, string>();
  private readonly turnOpen = new Map<string, boolean>();
  private readonly currentMessageId = new Map<string, string>();
  private readonly coalesce = new Map<string, CoalescedEntry>();
  private sessionsChangedTimer: NodeJS.Timeout | undefined;
  private sessionsChangedReason: string | null = null;
  private messageCounter = 0;
  private pairFileBusy = false;
  onChanged: ((status: RemoteStatus) => void) | null = null;

  constructor(deps: RemoteDeps, options: RemoteServiceOptions = {}) {
    this.deps = deps;
    this.options = options;
    this.now = options.now ?? Date.now;
    this.coalesceMs = options.coalesceMs ?? 50;
    this.throttleMs = options.sessionsChangedThrottleMs ?? 500;
    this.pairingTtlMs = options.pairingTtlMs ?? 5 * 60 * 1000;
    this.streamCleanupDelayMs = options.streamCleanupDelayMs ?? STREAM_CLEANUP_DELAY_MS;
    this.readPlanFile = options.readPlanFile ?? defaultReadPlanFile;
    const injectedKey =
      options.officialRegistrationKey !== undefined ? options.officialRegistrationKey : loadOfficialRegistrationKey();
    this.officialRegistrationKey = injectedKey?.trim() || undefined;
    this.remoteStore = new RemoteStore(deps.userDataDir);
    this.identity = this.remoteStore.loadIdentity();
    this.devices = this.remoteStore.loadDevices();
  }

  get identityKeys(): KeyPair {
    return {
      publicKey: Buffer.from(this.identity.publicKey, "base64"),
      privateKey: Buffer.from(this.identity.privateKey, "base64"),
    };
  }

  getStatus(): RemoteStatus {
    const devices: RemoteDeviceInfo[] = this.devices.map((d) => ({
      id: d.id,
      name: d.name,
      pairedAt: d.pairedAt,
      ...(d.lastSeenAt !== undefined ? { lastSeenAt: d.lastSeenAt } : {}),
    }));
    return {
      enabled: this.isEnabled(),
      relayUrl: this.resolvedRelayUrl(),
      connected: this.relayState === "registered" && this.relayClient?.connected === true,
      connecting: this.relayState === "connecting",
      lastError: this.lastError,
      hasRegistrationKey: this.effectiveRegistrationKey(this.resolvedRelayUrl()) !== undefined,
      devices,
      pairing: this.offer
        ? { url: this.offer.url, expiresAt: this.offer.expiresAt, qrDataUrl: this.offer.qrDataUrl }
        : null,
      desktopName: this.desktopName(),
    };
  }

  setDevOverride(override: DevOverride | null): void {
    this.devOverride = override;
  }

  start(): void {
    this.stopped = false;
    this.applySettings();
  }

  stop(): void {
    this.stopped = true;
    this.relayClient?.stop();
    this.relayClient = null;
    this.relayConfigKey = "";
    this.relayState = "idle";
    this.cleanupAllConns();
    this.clearOffer();
    for (const stream of this.streams.values()) {
      clearTimeout(stream.timer);
      stream.timer = undefined;
    }
    this.streams.clear();
    this.pendingUi.clear();
    this.cancelAllCoalesce();
    this.cancelSessionsChanged();
  }

  setRegistrationKey(key: string | null | undefined): void {
    this.remoteStore.setRegistrationKey(key);
    this.emitChanged();
  }

  applySettings(): void {
    const enabled = this.isEnabled();
    const url = this.resolvedRelayUrl();
    const registrationKey = this.effectiveRegistrationKey(url);
    if (enabled && url) {
      const configKey = `${url}\n${this.identity.room}\n${registrationKey ?? ""}`;
      if (!this.relayClient) {
        this.relayConfigKey = configKey;
        const factory = this.options.relayFactory ?? ((opts: RelayClientOptions) => new RelayClient(opts));
        this.relayClient = factory({
          url,
          room: this.identity.room,
          registrationKey,
          onText: (msg) => this.handleRelayText(msg),
          onBinary: (data) => this.handleRelayBinary(data),
          onClose: () => this.handleRelayClosed(),
          onStatus: (status, error) => this.handleRelayStatus(status, error),
        });
        this.relayClient.start();
      } else if (configKey !== this.relayConfigKey) {
        this.relayConfigKey = configKey;
        this.relayClient.reconfigure({ url, room: this.identity.room, registrationKey });
      }
    } else if (this.relayClient) {
      this.relayClient.stop();
      this.relayClient = null;
      this.relayConfigKey = "";
      this.relayState = "idle";
      this.lastError = null;
      this.cleanupAllConns();
    }
    this.emitChanged();
  }

  async createPairing(): Promise<RemotePairingInfo> {
    const urlBase = this.resolvedRelayUrl();
    if (!urlBase) throw new Error("请先配置中继地址");
    const now = this.now();
    const created = createPairingOffer({
      relay: urlBase,
      room: this.identity.room,
      desktopKey: Buffer.from(this.identity.publicKey, "base64"),
      name: this.desktopName(),
      now,
      expiresAt: now + this.pairingTtlMs,
    });
    const toDataURL =
      this.options.qrcodeToDataURL ?? ((text: string, opts: { margin: number; width: number }) => QRCode.toDataURL(text, opts));
    const qrDataUrl = await toDataURL(created.url, { margin: 1, width: 320 });
    this.clearOffer();
    const state: OfferState = {
      offer: created.offer,
      url: created.url,
      expiresAt: created.offer.expiresAt,
      qrDataUrl,
    };
    state.timer = setTimeout(() => {
      if (this.offer === state) {
        this.offer = null;
        this.emitChanged();
      }
    }, Math.max(0, created.offer.expiresAt - this.now()));
    state.timer.unref?.();
    this.offer = state;
    this.emitChanged();
    return { url: state.url, expiresAt: state.expiresAt, qrDataUrl };
  }

  revokeDevice(deviceId: string): void {
    const index = this.devices.findIndex((d) => d.id === deviceId);
    if (index < 0) return;
    this.devices.splice(index, 1);
    try {
      this.remoteStore.saveDevices(this.devices);
    } catch (err) {
      this.log(`save devices failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    for (const conn of [...this.conns.values()]) {
      if (conn.deviceId !== deviceId) continue;
      this.sendDrop(conn.connId, "revoked");
      this.cleanupConn(conn.connId);
    }
    this.emitChanged();
  }

  async regenerate(): Promise<void> {
    for (const conn of [...this.conns.values()]) {
      this.sendDrop(conn.connId, "regenerated");
    }
    this.cleanupAllConns();
    this.clearOffer();
    this.pendingUi.clear();
    for (const stream of this.streams.values()) {
      clearTimeout(stream.timer);
      stream.timer = undefined;
    }
    this.streams.clear();
    this.workspaceCurrentSession.clear();
    this.turnOpen.clear();
    this.currentMessageId.clear();
    this.cancelAllCoalesce();
    this.cancelSessionsChanged();
    this.identity = this.remoteStore.resetIdentityAndDevices();
    this.devices = this.remoteStore.loadDevices();
    this.relayConfigKey = "";
    this.applySettings();
    this.emitChanged();
  }

  handleUiResponseFromDesktop(workspace: string, requestId: string): void {
    if (!requestId) return;
    const resolved = path.resolve(workspace);
    const workspaceKey = workspacePathKey(resolved);
    const key = `${workspaceKey}:${requestId}`;
    const entry = this.pendingUi.get(key);
    if (entry) this.pendingUi.delete(key);
    const workspaceId = entry?.workspaceId ?? this.workspaceIdForPath(resolved);
    const sessionId = entry?.sessionId || this.workspaceCurrentSession.get(workspaceKey) || "";
    const data = { workspaceId, sessionId, requestId, by: "desktop" };
    if (sessionId) this.appendEvent(workspaceId, sessionId, "ui.resolved", data);
    else this.broadcastEvent("ui.resolved", data);
  }

  private setWorkspaceCurrentSession(workspaceKey: string, workspaceId: string, sessionId: string): void {
    this.workspaceCurrentSession.set(workspaceKey, sessionId);
    this.flushPendingPresentation(workspaceId, sessionId);
  }

  handleAutomationsChanged(reason = "changed"): void {
    if (this.stopped) return;
    this.broadcastEvent("automations.changed", { reason, ts: this.now() });
  }

  handleAutomationNotice(notification: RemoteAutomationNotice): void {
    if (this.stopped) return;
    this.broadcastEvent("automation.notice", { ...notification, ts: this.now() });
  }

  async handleKernelCommand(
    workspace: string,
    command: Record<string, unknown>,
    response: unknown,
  ): Promise<void> {
    if (!isRecord(command)) return;
    const type = typeof command.type === "string" ? command.type : "";
    const resolved = path.resolve(workspace);
    const workspaceKey = workspacePathKey(resolved);
    const workspaceId = this.workspaceIdForPath(resolved);
    if (type === "get_state") {
      if (isRecord(response) && typeof response.sessionId === "string" && response.sessionId) {
        const previous = this.workspaceCurrentSession.get(workspaceKey);
        this.setWorkspaceCurrentSession(workspaceKey, workspaceId, response.sessionId);
        if (previous !== response.sessionId) {
          this.broadcastEvent("session.changed", { workspaceId, sessionId: response.sessionId, reason: type });
        }
      }
      return;
    }
    if (type === "open_session" || type === "new_session" || type === "switch_session" || type === "fork") {
      const state = await this.deps.getKernelState(resolved).catch(() => null);
      const sessionId = state && typeof state.sessionId === "string" ? state.sessionId : "";
      if (!sessionId) return;
      this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
      this.broadcastEvent("session.changed", { workspaceId, sessionId, reason: type });
      this.scheduleSessionsChanged(type);
      return;
    }
    if (type === "prompt" || type === "follow_up" || type === "steer") {
      if (this.workspaceCurrentSession.has(workspaceKey)) return;
      const state = await this.deps.getKernelState(resolved).catch(() => null);
      const sessionId = state && typeof state.sessionId === "string" ? state.sessionId : "";
      if (sessionId) this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
    }
  }

  handleKernelExit(workspace: string, _code: number | null, _signal: string | null): void {
    const resolved = path.resolve(workspace);
    const workspaceKey = workspacePathKey(resolved);
    const workspaceId = this.workspaceIdForPath(resolved);
    const sessionId = this.workspaceCurrentSession.get(workspaceKey);
    if (sessionId) {
      this.appendEvent(workspaceId, sessionId, "turn.finished", {
        workspaceId,
        sessionId,
        status: "failed",
        error: "kernel exited",
      });
      this.safeSetSessionStatus(sessionId, "failed", "kernel_exit");
    }
    for (const [key, entry] of [...this.pendingUi.entries()]) {
      if (entry.workspaceKey !== workspaceKey) continue;
      this.pendingUi.delete(key);
      this.resolvePendingUi(entry, "cancelled", resolved);
    }
    this.workspaceCurrentSession.delete(workspaceKey);
    this.turnOpen.delete(workspaceKey);
    this.currentMessageId.delete(workspaceKey);
    for (const key of [...this.presentations.keys()]) {
      if (key.startsWith(`${workspaceId}:`)) this.presentations.delete(key);
    }
    this.pendingPresentation.delete(workspaceId);
    for (const [key, entry] of [...this.coalesce.entries()]) {
      if (entry.workspaceId === workspaceId) this.cancelCoalesced(key);
    }
    this.scheduleSessionsChanged("kernel_exit");
  }

  handleKernelFrame(workspace: string, frame: Record<string, unknown>): void {
    if (!isRecord(frame)) return;
    const workspaceKey = workspacePathKey(workspace);
    const workspaceId = this.workspaceIdForPath(workspace);
    const sessionId = this.workspaceCurrentSession.get(workspaceKey);
    const type = typeof frame.type === "string" ? frame.type : "";
    if (type === "extension_ui_request") {
      this.handleExtensionUiRequest(workspaceKey, workspaceId, sessionId, frame);
      return;
    }
    if (!sessionId) return;
    switch (type) {
      case "agent_start":
        this.turnOpen.set(workspaceKey, true);
        this.appendEvent(workspaceId, sessionId, "turn.started", { workspaceId, sessionId });
        this.safeSetSessionStatus(sessionId, "working", "agent_started");
        break;
      case "prompt_result": {
        const status = typeof frame.status === "string" ? frame.status : "";
        if (status === "completed") {
          if (frame.sessionSettled === false) {
            this.turnOpen.set(workspaceKey, true);
            break;
          }
          this.turnOpen.set(workspaceKey, false);
          this.appendEvent(workspaceId, sessionId, "turn.finished", { workspaceId, sessionId, status: "completed" });
          this.safeSetSessionStatus(sessionId, "completed", "prompt_completed");
        } else if (status === "error") {
          this.turnOpen.set(workspaceKey, false);
          const error =
            isRecord(frame.error) && typeof frame.error.message === "string"
              ? frame.error.message
              : typeof frame.error === "string"
                ? frame.error
                : "prompt failed";
          this.appendEvent(workspaceId, sessionId, "turn.finished", {
            workspaceId,
            sessionId,
            status: "failed",
            error,
          });
          this.safeSetSessionStatus(sessionId, "failed", "prompt_error");
        } else if (status === "aborted") {
          this.turnOpen.set(workspaceKey, false);
          this.appendEvent(workspaceId, sessionId, "turn.finished", { workspaceId, sessionId, status: "aborted" });
          this.safeSetSessionStatus(sessionId, "failed", "aborted");
        }
        this.scheduleSessionsChanged("turn");
        break;
      }
      case "session_settled":
        if (this.turnOpen.get(workspaceKey) === true) {
          this.turnOpen.set(workspaceKey, false);
          this.appendEvent(workspaceId, sessionId, "turn.finished", { workspaceId, sessionId, status: "completed" });
          this.safeSetSessionStatus(sessionId, "completed", "session_settled");
          this.scheduleSessionsChanged("turn");
        }
        break;
      case "message_start":
      case "message_update":
      case "message_end":
        this.handleMessageFrame(workspaceKey, workspaceId, sessionId, type, frame);
        break;
      case "tool_execution_start":
      case "tool_execution_update":
      case "tool_execution_end":
        this.handleToolFrame(workspaceKey, workspaceId, sessionId, type, frame);
        break;
      case "queue_update":
        this.appendEvent(workspaceId, sessionId, "queue.updated", {
          workspaceId,
          sessionId,
          ...queueSnapshot(frame),
        });
        break;
      case "notice": {
        const message = typeof frame.message === "string" ? frame.message : "";
        if (!message) break;
        const level = typeof frame.level === "string" ? frame.level : "info";
        this.appendEvent(workspaceId, sessionId, "notice", { workspaceId, sessionId, level, message });
        break;
      }
      case "extension_error": {
        const message =
          typeof frame.error === "string" ? frame.error : typeof frame.message === "string" ? frame.message : "";
        if (message) {
          this.appendEvent(workspaceId, sessionId, "notice", {
            workspaceId,
            sessionId,
            level: "error",
            message,
          });
        }
        break;
      }
      case "session_info_update":
        if (typeof frame.title === "string" && frame.title.trim()) {
          const known = this.knownSessions.get(sessionId);
          if (known) known.title = frame.title.trim();
          this.appendEvent(workspaceId, sessionId, "session.title", {
            workspaceId,
            sessionId,
            title: frame.title.trim(),
          });
          this.scheduleSessionsChanged("title");
        }
        break;
      default:
        break;
    }
  }

  handleRelayText(msg: string): void {
    let value: unknown;
    try {
      value = JSON.parse(msg);
    } catch {
      return;
    }
    if (!isRecord(value)) return;
    if (value.t === "open" && typeof value.connId === "string") this.handleRelayOpen(value.connId);
    else if (value.t === "close" && typeof value.connId === "string") this.handleRelayClose(value.connId);
  }

  handleRelayOpen(connId: string): void {
    if (!connId || connId.length > 64) return;
    if (this.conns.has(connId)) this.cleanupConn(connId);
    this.conns.set(connId, {
      connId,
      phase: "handshake",
      responder: null,
      transport: null,
      assembler: new ChunkAssembler(this.now),
      requestChain: Promise.resolve(),
    });
  }

  handleRelayClose(connId: string): void {
    this.cleanupConn(connId);
  }

  handleRelayBinary(data: Buffer): void {
    if (!Buffer.isBuffer(data) || data.length < 2 || data[0] !== 0x01) return;
    const len = data[1];
    if (len < 1 || len > 64 || data.length <= 2 + len) return;
    const connId = data.subarray(2, 2 + len).toString("ascii");
    if (!/^[A-Za-z0-9_-]+$/.test(connId)) return;
    const conn = this.conns.get(connId);
    if (!conn) return;
    const payload = Buffer.from(data.subarray(2 + len));
    if (payload.length === 0) {
      this.dropConn(connId, "protocol");
      return;
    }
    this.handleClientPayload(conn, payload);
  }

  private handleClientPayload(conn: ClientConn, payload: Buffer): void {
    if (conn.phase === "handshake") {
      this.handleHandshakePayload(conn, payload);
      return;
    }
    if (conn.phase !== "ready" || !conn.transport) return;
    let plaintext: Buffer;
    try {
      plaintext = conn.transport.decrypt(payload);
    } catch {
      this.dropConn(conn.connId, "auth");
      return;
    }
    let envelope: RemoteEnvelope;
    try {
      envelope = parseEnvelope(plaintext);
      if (envelope.kind === "chunk") {
        const full = conn.assembler.push(envelope);
        if (!full) return;
        envelope = parseEnvelope(full);
        if (envelope.kind === "chunk") throw new RemoteProtocolError("BAD_REQUEST", "nested chunk");
      }
    } catch {
      this.dropConn(conn.connId, "protocol");
      return;
    }
    if (envelope.kind !== "req") return;
    this.enqueueRequest(conn, envelope.id, envelope.method, envelope.params);
  }

  private handleHandshakePayload(conn: ClientConn, payload: Buffer): void {
    const keys = this.identityKeys;
    if (!conn.responder) {
      if (payload.length !== 32) {
        this.dropConn(conn.connId, "protocol");
        return;
      }
      try {
        const responder = createResponder(keys, payload);
        conn.responder = responder;
        this.sendBinaryFrame(conn.connId, responder.msg2);
      } catch (err) {
        this.log(`msg1 failed: ${err instanceof Error ? err.message : String(err)}`);
        this.dropConn(conn.connId, "protocol");
      }
      return;
    }
    let result: { remoteStatic: Buffer; payload: Buffer };
    try {
      result = conn.responder.processMessage3(payload);
    } catch (err) {
      this.log(`msg3 failed: ${err instanceof Error ? err.message : String(err)}`);
      this.dropConn(conn.connId, "auth");
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(result.payload.toString("utf8"));
    } catch {
      this.dropConn(conn.connId, "auth");
      return;
    }
    if (!isRecord(parsed) || parsed.proto !== REMOTE_PROTO) {
      this.dropConn(conn.connId, "auth");
      return;
    }
    const deviceName = typeof parsed.deviceName === "string" ? parsed.deviceName.trim().slice(0, 64) : "";
    const publicKey = result.remoteStatic.toString("base64");
    const deviceId = deviceIdFor(result.remoteStatic);
    const now = this.now();
    let device = this.devices.find((d) => d.publicKey === publicKey);
    if (!device) {
      const offer = this.offer;
      const candidate = typeof parsed.pairSecret === "string" ? parsed.pairSecret : "";
      const paired =
        !!offer &&
        now < offer.expiresAt &&
        this.pairSecretMatches(offer.offer.pairSecret, candidate);
      if (!paired) {
        this.dropConn(conn.connId, "auth");
        return;
      }
      device = {
        id: deviceId,
        name: deviceName || "Android",
        publicKey,
        pairedAt: now,
        lastSeenAt: now,
      };
      this.devices.push(device);
      this.clearOffer();
    } else {
      if (deviceName) device.name = deviceName;
      device.lastSeenAt = now;
    }
    let transport: NoiseTransport;
    try {
      transport = conn.responder.finalize();
    } catch {
      this.dropConn(conn.connId, "auth");
      return;
    }
    conn.transport = transport;
    conn.responder = null;
    conn.phase = "ready";
    conn.deviceId = device.id;
    try {
      this.remoteStore.saveDevices(this.devices);
    } catch (err) {
      this.log(`save devices failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    this.emitChanged();
    this.sendEnvelope(conn, {
      v: 1,
      kind: "evt",
      event: "server.ready",
      data: {
        desktopName: this.desktopName(),
        appVersion: this.deps.appVersion,
        proto: REMOTE_PROTO,
        workspaces: this.deps.listWorkspaces().map(({ id, name }) => ({ id, name })),
      },
    });
  }

  private enqueueRequest(conn: ClientConn, id: string, method: string, params: Record<string, unknown>): void {
    conn.requestChain = conn.requestChain
      .then(async () => {
        if (conn.phase !== "ready") return;
        try {
          const validated = validateRequestMethod(method, params);
          const result = await this.handleRequest(conn, validated.method, validated.params);
          this.sendResponseEnvelope(conn, id, result);
        } catch (err) {
          const code = err instanceof RemoteProtocolError ? err.code : "INTERNAL";
          const message = err instanceof Error ? err.message : String(err);
          this.sendEnvelope(conn, { v: 1, kind: "res", id, error: { code, message } });
        }
      })
      .catch(() => undefined);
  }

  private async handleRequest(
    conn: ClientConn,
    method: RemoteMethod,
    params: Record<string, unknown>,
  ): Promise<unknown> {
    switch (method) {
      case "ping":
        return { pong: true, ts: this.now() };
      case "workspaces.list":
        return { workspaces: this.deps.listWorkspaces().map(({ id, name }) => ({ id, name })) };
      case "sessions.list": {
        const sessions = await this.deps.listSessions();
        const seen = new Set(sessions.map((session) => session.id));
        const merged = [...sessions];
        for (const known of this.knownSessions.values()) {
          if (!seen.has(known.id)) merged.push(known);
        }
        return {
          sessions: merged
            .map((session) => ({
              id: session.id,
              workspaceId: workspaceIdFor(session.cwd),
              title: session.title || "",
              status: session.status || "completed",
              mode: session.mode,
              updatedAt: session.updatedAt,
              running: ["working", "planning", "pending"].includes(session.status),
            }))
            .sort((a, b) => b.updatedAt - a.updatedAt),
        };
      }
      case "session.open":
        return this.openSessionFlow(conn, params.workspaceId as string, params.sessionId as string);
      case "session.history":
        return this.sessionHistory(
          params.workspaceId as string,
          params.sessionId as string,
          typeof params.beforeIndex === "number" ? params.beforeIndex : 0,
          typeof params.limit === "number" ? params.limit : DEFAULT_HISTORY_LIMIT,
        );
      case "session.new":
        return this.sessionNew(conn, params.workspaceId as string, typeof params.title === "string" ? params.title : "");
      case "session.send":
        return this.sessionSend(
          params.workspaceId as string,
          params.sessionId as string,
          params.text as string,
          (params.mode as string) || "prompt",
        );
      case "session.abort":
        return this.sessionAbort(params.workspaceId as string, params.sessionId as string);
      case "session.queue.remove":
        return this.sessionQueueRemove(
          params.workspaceId as string,
          params.sessionId as string,
          params.queue as "steering" | "followUp",
          params.message as string,
        );
      case "session.queue.promote":
        return this.sessionQueuePromote(params.workspaceId as string, params.sessionId as string, params.message as string);
      case "session.presentation.dismiss":
        return this.sessionPresentationDismiss(
          params.workspaceId as string,
          params.sessionId as string,
          params.kind as "openUrl" | "editorText",
          params.id as string,
        );
      case "ui.respond":
        return this.uiRespond(
          params.workspaceId as string,
          typeof params.sessionId === "string" ? params.sessionId : undefined,
          params.requestId as string,
          params.response as Record<string, unknown>,
        );
      case "session.resume":
        return this.sessionResume(
          conn,
          params.workspaceId as string,
          params.sessionId as string,
          params.lastSeq as number,
        );
      case "automations.list":
        return this.automationsList();
      case "automations.runs":
        return this.automationsRuns(
          params.automationId as string,
          typeof params.before === "number" ? params.before : 0,
          typeof params.limit === "number" ? params.limit : DEFAULT_AUTOMATION_RUNS_LIMIT,
        );
      case "automations.setStatus":
        return this.automationSetStatus(params.id as string, params.status as "active" | "paused");
      case "automations.runNow":
        return this.automationRunNow(params.id as string);
      case "automations.cancelRun":
        return this.automationCancelRun(params.runId as string);
      case "automations.ui.respond":
        return this.automationUiRespond(
          params.runId as string,
          params.requestId as string,
          params.response as Record<string, unknown>,
        );
    }
  }

  private resolveWorkspace(workspaceId: string): RemoteWorkspace {
    const workspace = this.deps.listWorkspaces().find((w) => w.id === workspaceId);
    if (!workspace) throw new RemoteProtocolError("NOT_FOUND", "workspace not found");
    return workspace;
  }

  private async requireSession(workspaceId: string, sessionId: string): Promise<RemoteSessionInfo> {
    const sessions = await this.deps.listSessions();
    let session = sessions.find((s) => s.id === sessionId);
    if (session) {
      this.knownSessions.set(session.id, { ...session });
    } else {
      // Newly created sessions have no messages yet, so listSessions hides them until the first turn.
      session = this.knownSessions.get(sessionId);
    }
    if (!session || workspaceIdFor(session.cwd) !== workspaceId) {
      throw new RemoteProtocolError("NOT_FOUND", "session not found");
    }
    if (session.mode === "cli") throw new RemoteProtocolError("UNSUPPORTED_SESSION", "CLI sessions are not supported");
    return session;
  }

  private async openSessionFlow(conn: ClientConn, workspaceId: string, sessionId: string): Promise<RemoteSnapshot> {
    const workspace = this.resolveWorkspace(workspaceId);
    const session = await this.requireSession(workspaceId, sessionId);
    await this.deps.ensureKernel(workspace.path);
    let state = (await this.deps.getKernelState(workspace.path)) ?? {};
    if (state.isStreaming === true && state.sessionId !== sessionId) {
      throw new RemoteProtocolError("BUSY", "kernel is busy with another session");
    }
    const workspaceKey = workspacePathKey(workspace.path);
    if (state.sessionId !== sessionId) {
      const previousSession = this.workspaceCurrentSession.get(workspaceKey);
      this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
      try {
        await this.deps.sendKernelCommand(
          workspace.path,
          { type: "open_session", sessionDir: session.dir, sessionId },
          30_000,
        );
      } catch (err) {
        if (previousSession) this.workspaceCurrentSession.set(workspaceKey, previousSession);
        else this.workspaceCurrentSession.delete(workspaceKey);
        throw err;
      }
      this.deps.notifyRenderer("ompbuddy:remote:session-opened", { workspace: workspace.path, session });
      state = (await this.deps.getKernelState(workspace.path).catch(() => null)) ?? state;
      this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
    } else if (this.workspaceCurrentSession.get(workspaceKey) !== sessionId) {
      this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
    }
    return this.snapshotFor(conn, workspace, workspaceId, session, state);
  }

  private async snapshotFor(
    conn: ClientConn,
    workspace: RemoteWorkspace,
    workspaceId: string,
    session: RemoteSessionInfo,
    state: Record<string, unknown>,
  ): Promise<RemoteSnapshot> {
    const messageData = await this.deps.sendKernelCommand(workspace.path, { type: "get_messages" }, 30_000);
    const rawMessages = isRecord(messageData) && Array.isArray(messageData.messages) ? messageData.messages : [];
    const normalized = rawMessages
      .map((raw, index) => normalizeForRemote(raw, `hist:${index}`))
      .filter((m): m is RemoteUiMessage => !!m);
    const total = normalized.length;
    const pageStart = Math.max(0, total - SNAPSHOT_PAGE_SIZE);
    const messages = normalized.slice(pageStart);
    const hasMore = pageStart > 0;
    const workspaceKey = workspacePathKey(workspace.path);
    const pendingUi = [...this.pendingUi.values()]
      .filter((entry) => entry.workspaceKey === workspaceKey && entry.workspaceId === workspaceId && entry.sessionId === session.id)
      .map((entry) => entry.request);
    const key = sessionKey(workspaceId, session.id);
    const stream = this.ensureStream(workspaceId, session.id);
    this.attachConnToSession(conn, key);
    return {
      session: {
        id: session.id,
        workspaceId,
        title: session.title || "",
        status: session.status || "completed",
        mode: session.mode,
        updatedAt: session.updatedAt,
      },
      running: state.isStreaming === true,
      model: modelString(state),
      messages,
      hasMore,
      nextBefore: hasMore ? total - pageStart : null,
      pendingUi,
      queue: queueSnapshot(state.queuedMessages),
      presentation: this.presentationFor(key),
      lastSeq: stream.seq,
    };
  }

  private async sessionHistory(
    workspaceId: string,
    sessionId: string,
    beforeIndex: number,
    limit: number,
  ): Promise<{ messages: RemoteUiMessage[]; nextBefore: number | null }> {
    const workspace = this.resolveWorkspace(workspaceId);
    await this.requireSession(workspaceId, sessionId);
    const state = (await this.deps.getKernelState(workspace.path).catch(() => null)) ?? {};
    if (state.sessionId !== sessionId) {
      throw new RemoteProtocolError("BUSY", "session is not current");
    }
    const data = await this.deps.sendKernelCommand(workspace.path, { type: "get_messages" }, 30_000);
    const rawMessages = isRecord(data) && Array.isArray(data.messages) ? data.messages : [];
    const normalized = rawMessages
      .map((raw, index) => normalizeForRemote(raw, `hist:${index}`))
      .filter((m): m is RemoteUiMessage => !!m);
    const total = normalized.length;
    const end = Math.max(0, total - beforeIndex);
    const start = Math.max(0, end - limit);
    return { messages: normalized.slice(start, end), nextBefore: start > 0 ? total - start : null };
  }

  private async sessionNew(conn: ClientConn, workspaceId: string, rawTitle: string): Promise<RemoteSnapshot> {
    const workspace = this.resolveWorkspace(workspaceId);
    await this.deps.ensureKernel(workspace.path);
    const state = (await this.deps.getKernelState(workspace.path)) ?? {};
    if (state.isStreaming === true) throw new RemoteProtocolError("BUSY", "kernel is busy");
    await this.deps.sendKernelCommand(workspace.path, { type: "new_session" }, 30_000);
    const title = rawTitle.trim();
    if (title) {
      try {
        await this.deps.sendKernelCommand(workspace.path, { type: "set_session_name", name: title }, 30_000);
      } catch {
        /* title is best-effort */
      }
    }
    const nextState = (await this.deps.getKernelState(workspace.path).catch(() => null)) ?? {};
    const sessionId = typeof nextState.sessionId === "string" ? nextState.sessionId : "";
    if (!sessionId) throw new RemoteProtocolError("INTERNAL", "failed to create session");
    const sessionFile = typeof nextState.sessionFile === "string" ? nextState.sessionFile : "";
    const now = this.now();
    const session: RemoteSessionInfo = {
      id: sessionId,
      file: sessionFile,
      dir: sessionFile ? path.dirname(sessionFile) : "",
      cwd: workspace.path,
      groupCwd: workspace.path,
      title: title || (typeof nextState.sessionName === "string" ? nextState.sessionName : ""),
      createdAt: now,
      updatedAt: now,
      status: "completed",
      mode: "chat",
    };
    this.knownSessions.set(sessionId, session);
    this.setWorkspaceCurrentSession(workspacePathKey(workspace.path), workspaceId, sessionId);
    this.deps.notifyRenderer("ompbuddy:remote:session-opened", { workspace: workspace.path, session });
    return this.snapshotFor(conn, workspace, workspaceId, session, nextState);
  }

  private async sessionSend(
    workspaceId: string,
    sessionId: string,
    text: string,
    mode: string,
  ): Promise<{ accepted: true }> {
    const workspace = this.resolveWorkspace(workspaceId);
    const session = await this.requireSession(workspaceId, sessionId);
    await this.deps.ensureKernel(workspace.path);
    let state = (await this.deps.getKernelState(workspace.path)) ?? {};
    const workspaceKey = workspacePathKey(workspace.path);
    if (state.isStreaming === true && state.sessionId !== sessionId) {
      throw new RemoteProtocolError("BUSY", "kernel is busy with another session");
    }
    if (state.sessionId !== sessionId) {
      const previousSession = this.workspaceCurrentSession.get(workspaceKey);
      this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
      try {
        await this.deps.sendKernelCommand(
          workspace.path,
          { type: "open_session", sessionDir: session.dir, sessionId },
          30_000,
        );
      } catch (err) {
        if (previousSession) this.workspaceCurrentSession.set(workspaceKey, previousSession);
        else this.workspaceCurrentSession.delete(workspaceKey);
        throw err;
      }
      this.deps.notifyRenderer("ompbuddy:remote:session-opened", { workspace: workspace.path, session });
      state = (await this.deps.getKernelState(workspace.path).catch(() => null)) ?? state;
      this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
    } else if (!this.workspaceCurrentSession.has(workspaceKey)) {
      this.setWorkspaceCurrentSession(workspaceKey, workspaceId, sessionId);
    }
    const currentTitle = (
      session.title || (typeof state.sessionName === "string" ? state.sessionName : "") || ""
    ).trim();
    if (!currentTitle) {
      const title = deriveTitle(text);
      let renamed = false;
      try {
        await this.deps.sendKernelCommand(workspace.path, { type: "set_session_name", name: title }, 30_000);
        renamed = true;
      } catch {
        /* title is best-effort */
      }
      if (renamed) {
        const known = this.knownSessions.get(sessionId);
        if (known) {
          known.title = title;
          known.updatedAt = this.now();
        }
        this.appendEvent(workspaceId, sessionId, "session.title", { workspaceId, sessionId, title });
        this.scheduleSessionsChanged("title");
      }
    }
    this.safeSetSessionStatus(sessionId, "pending", "remote_send");
    const command =
      mode === "followUp"
        ? { type: "follow_up", message: text }
        : mode === "steer"
          ? { type: "steer", message: text }
          : { type: "prompt", message: text };
    try {
      await this.deps.sendKernelCommand(workspace.path, command, 90_000);
    } catch (err) {
      this.safeSetSessionStatus(sessionId, "failed", "remote_send_failed");
      throw err;
    }
    return { accepted: true };
  }

  private async sessionAbort(workspaceId: string, sessionId: string): Promise<{ aborted: true }> {
    const workspace = this.resolveWorkspace(workspaceId);
    await this.requireSession(workspaceId, sessionId);
    const workspaceKey = workspacePathKey(workspace.path);
    const state = (await this.deps.getKernelState(workspace.path)) ?? {};
    const current = typeof state.sessionId === "string" ? state.sessionId : this.workspaceCurrentSession.get(workspaceKey);
    if (current !== sessionId) throw new RemoteProtocolError("NOT_FOUND", "session is not current");
    await this.deps.sendKernelCommand(workspace.path, { type: "abort" }, 30_000);
    return { aborted: true };
  }

  private async sessionQueueRemove(
    workspaceId: string,
    sessionId: string,
    queue: "steering" | "followUp",
    message: string,
  ): Promise<{ removed: boolean }> {
    const workspace = this.resolveWorkspace(workspaceId);
    await this.requireSession(workspaceId, sessionId);
    const workspaceKey = workspacePathKey(workspace.path);
    const state = (await this.deps.getKernelState(workspace.path)) ?? {};
    const current = typeof state.sessionId === "string" ? state.sessionId : this.workspaceCurrentSession.get(workspaceKey);
    if (current !== sessionId) throw new RemoteProtocolError("NOT_FOUND", "session is not current");
    const result = await this.deps.sendKernelCommand(
      workspace.path,
      { type: "remove_queued_message", message, queue },
      30_000,
    );
    return { removed: isRecord(result) && result.removed === true };
  }

  private async sessionQueuePromote(
    workspaceId: string,
    sessionId: string,
    message: string,
  ): Promise<{ promoted: boolean }> {
    const workspace = this.resolveWorkspace(workspaceId);
    await this.requireSession(workspaceId, sessionId);
    const workspaceKey = workspacePathKey(workspace.path);
    const state = (await this.deps.getKernelState(workspace.path)) ?? {};
    const current = typeof state.sessionId === "string" ? state.sessionId : this.workspaceCurrentSession.get(workspaceKey);
    if (current !== sessionId) throw new RemoteProtocolError("NOT_FOUND", "session is not current");
    const result = await this.deps.sendKernelCommand(
      workspace.path,
      { type: "promote_queued_message", message },
      30_000,
    );
    return { promoted: isRecord(result) && result.promoted === true };
  }

  private async sessionPresentationDismiss(
    workspaceId: string,
    sessionId: string,
    kind: "openUrl" | "editorText",
    id: string,
  ): Promise<{ dismissed: boolean }> {
    this.resolveWorkspace(workspaceId);
    await this.requireSession(workspaceId, sessionId);
    const key = sessionKey(workspaceId, sessionId);
    const existing = this.presentations.get(key);
    if (!existing) return { dismissed: false };
    const candidate = clonePresentation(existing);
    let dismissed = false;
    if (kind === "openUrl" && candidate.openUrl?.id === id) {
      delete candidate.openUrl;
      dismissed = true;
    }
    if (kind === "editorText" && candidate.editorText?.id === id) {
      delete candidate.editorText;
      dismissed = true;
    }
    if (dismissed) this.commitPresentation(key, candidate);
    return { dismissed };
  }

  private requireAutomationDeps(): RemoteAutomationDeps {
    const automations = this.deps.automations;
    if (!automations) throw new RemoteProtocolError("INTERNAL", "automation service unavailable");
    return automations;
  }

  private throwAutomationError(err: unknown): never {
    if (err instanceof RemoteProtocolError) throw err;
    const message = err instanceof Error ? err.message : String(err);
    if (/不存在|已删除|失效|已处理|已结束/.test(message)) {
      throw new RemoteProtocolError("NOT_FOUND", message || "automation not found");
    }
    if (/正在运行|运行中|忙/.test(message)) {
      throw new RemoteProtocolError("BUSY", message || "automation busy");
    }
    throw new RemoteProtocolError("BAD_REQUEST", message || "automation operation failed");
  }

  private callAutomation<T>(fn: () => T): T {
    try {
      return fn();
    } catch (err) {
      this.throwAutomationError(err);
    }
  }

  private async callAutomationAsync<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      this.throwAutomationError(err);
    }
  }

  private projectAutomationSchedule(schedule: AutomationSchedule): RemoteAutomationSchedule {
    if (schedule.kind === "once") return { kind: "once", at: schedule.at };
    if (schedule.kind === "interval") {
      return { kind: "interval", everyMinutes: schedule.everyMinutes, anchorAt: schedule.anchorAt };
    }
    return { kind: "cron", expression: truncateWithEllipsis(schedule.expression, 199) };
  }

  private projectAutomationAction(action: Automation["action"]): RemoteAutomationAction {
    if (action.kind === "prompt") {
      return {
        kind: "prompt",
        prompt: truncateWithEllipsis(action.prompt, MAX_AUTOMATION_PROMPT_CHARS - 1),
        sessionMode: action.sessionMode,
        ...(action.model ? { model: truncateWithEllipsis(action.model, 199) } : {}),
      };
    }
    return { kind: "shell", command: truncateWithEllipsis(action.command, MAX_AUTOMATION_COMMAND_CHARS - 1) };
  }

  private projectAutomation(
    automation: Automation,
    snapshot: AutomationSnapshot,
    pendingUi: RemoteAutomationPendingUi[],
    workspaceNames: Map<string, string>,
  ): RemoteAutomation {
    const workspaceId = workspaceIdFor(automation.workspace);
    const activeRun = snapshot.runs.find(
      (run) => run.automationId === automation.id && !isTerminalAutomationRun(run.status),
    );
    return {
      id: automation.id,
      name: automation.name,
      workspaceId,
      workspaceName: workspaceNames.get(workspaceId) ?? "",
      action: this.projectAutomationAction(automation.action),
      schedule: this.projectAutomationSchedule(automation.schedule),
      timezone: automation.timezone,
      ...(automation.precheck
        ? {
            precheck: {
              command: truncateWithEllipsis(automation.precheck.command, MAX_AUTOMATION_COMMAND_CHARS - 1),
              timeoutSeconds: automation.precheck.timeoutSeconds,
            },
          }
        : {}),
      missedGraceMinutes: automation.missedGraceMinutes,
      ...(automation.expiresAt !== undefined ? { expiresAt: automation.expiresAt } : {}),
      status: automation.status,
      nextRunAt: automation.nextRunAt,
      ...(automation.lastRunAt !== undefined ? { lastRunAt: automation.lastRunAt } : {}),
      ...(automation.lastOutcome ? { lastOutcome: automation.lastOutcome } : {}),
      pendingUiCount: pendingUi.filter((item) => item.automationId === automation.id).length,
      ...(activeRun
        ? {
            activeRun: {
              id: activeRun.id,
              status: activeRun.status,
              trigger: activeRun.trigger,
              createdAt: activeRun.createdAt,
              ...(activeRun.startedAt !== undefined ? { startedAt: activeRun.startedAt } : {}),
            },
          }
        : {}),
      createdAt: automation.createdAt,
      updatedAt: automation.updatedAt,
    };
  }

  private projectAutomationRun(run: AutomationRun, workspaceId: string): RemoteAutomationRun {
    return {
      id: run.id,
      automationId: run.automationId,
      workspaceId,
      trigger: run.trigger,
      scheduledFor: run.scheduledFor,
      status: run.status,
      createdAt: run.createdAt,
      ...(run.startedAt !== undefined ? { startedAt: run.startedAt } : {}),
      ...(run.finishedAt !== undefined ? { finishedAt: run.finishedAt } : {}),
      ...(run.sessionId ? { sessionId: run.sessionId } : {}),
      ...(run.error ? { error: truncateWithEllipsis(run.error, MAX_AUTOMATION_ERROR_CHARS - 1) } : {}),
      ...(run.output ? { output: truncateWithEllipsis(run.output, MAX_AUTOMATION_OUTPUT_CHARS - 1) } : {}),
      ...(run.usage ? { usage: { ...run.usage } } : {}),
      ...(run.precheck
        ? {
            precheck: {
              exitCode: run.precheck.exitCode,
              durationMs: run.precheck.durationMs,
              timedOut: run.precheck.timedOut,
              ...(run.precheck.output
                ? { output: truncateWithEllipsis(run.precheck.output, MAX_AUTOMATION_PRECHECK_OUTPUT_CHARS - 1) }
                : {}),
              ...(run.precheck.error ? { error: truncateWithEllipsis(run.precheck.error, 999) } : {}),
            },
          }
        : {}),
    };
  }

  private projectAutomationUiRequest(frame: Record<string, unknown>) {
    const request = parseUiRequestForRemote(frame);
    if (!request) return null;
    if (request.method === "form" && typeof frame.html === "string") {
      const form = parseFormHtmlForRemote(frame.html);
      if (hasFormContent(form)) {
        const fitted = fitFormForRemote(form);
        if (fitted) request.form = fitted;
      }
    }
    if (request.planFilePath) {
      const content = this.readPlanFile(request.planFilePath);
      if (content && content.trim()) request.planContent = truncateWithEllipsis(content, MAX_PLAN_CONTENT_CHARS);
    }
    return request;
  }

  private projectAutomationPendingUi(snapshot: AutomationSnapshot): RemoteAutomationPendingUi[] {
    const byId = new Map(snapshot.automations.map((automation) => [automation.id, automation]));
    const out: RemoteAutomationPendingUi[] = [];
    let totalBytes = 0;
    for (const item of snapshot.pendingUi) {
      if (out.length >= MAX_AUTOMATION_PENDING_UI) break;
      const request = this.projectAutomationUiRequest(item.frame);
      if (!request) continue;
      const automation = byId.get(item.automationId);
      const projected: RemoteAutomationPendingUi = {
        runId: item.runId,
        automationId: item.automationId,
        automationName: automation?.name ?? "",
        workspaceId: workspaceIdFor(item.workspace),
        request,
      };
      let size = Buffer.byteLength(JSON.stringify(projected), "utf8");
      if (totalBytes + size > MAX_AUTOMATION_PENDING_BYTES && projected.request.form) {
        delete projected.request.form;
        size = Buffer.byteLength(JSON.stringify(projected), "utf8");
      }
      if (size > MAX_AUTOMATION_PENDING_BYTES || totalBytes + size > MAX_AUTOMATION_PENDING_BYTES) continue;
      totalBytes += size;
      out.push(projected);
    }
    return out;
  }

  private automationsList(): { automations: RemoteAutomation[]; pendingUi: RemoteAutomationPendingUi[] } {
    const deps = this.requireAutomationDeps();
    const snapshot = this.callAutomation(() => deps.snapshot());
    const pendingUi = this.projectAutomationPendingUi(snapshot);
    const workspaceNames = new Map(this.deps.listWorkspaces().map((item) => [item.id, item.name]));
    const automations: RemoteAutomation[] = [];
    let totalBytes = 0;
    for (const automation of snapshot.automations.slice(0, MAX_AUTOMATION_LIST)) {
      const projected = this.projectAutomation(automation, snapshot, pendingUi, workspaceNames);
      const size = Buffer.byteLength(JSON.stringify(projected), "utf8");
      if (automations.length > 0 && totalBytes + size > MAX_AUTOMATION_LIST_BYTES) break;
      totalBytes += size;
      automations.push(projected);
    }
    return { automations, pendingUi };
  }

  private automationsRuns(
    automationId: string,
    before: number,
    limit: number,
  ): { runs: RemoteAutomationRun[]; nextBefore: number | null } {
    const deps = this.requireAutomationDeps();
    const snapshot = this.callAutomation(() => deps.snapshot());
    const automation = snapshot.automations.find((item) => item.id === automationId);
    if (!automation) throw new RemoteProtocolError("NOT_FOUND", "automation not found");
    const workspaceId = workspaceIdFor(automation.workspace);
    const runs = snapshot.runs
      .filter((run) => run.automationId === automationId)
      .sort((a, b) => b.createdAt - a.createdAt);
    const start = Math.max(0, before);
    const pageLimit = Math.max(1, Math.min(MAX_AUTOMATION_RUNS_LIMIT, limit));
    const page = runs.slice(start, start + pageLimit);
    const projected: RemoteAutomationRun[] = [];
    let totalBytes = 0;
    for (const run of page) {
      const item = this.projectAutomationRun(run, workspaceId);
      const size = Buffer.byteLength(JSON.stringify(item), "utf8");
      if (projected.length > 0 && totalBytes + size > MAX_AUTOMATION_RUNS_BYTES) break;
      totalBytes += size;
      projected.push(item);
    }
    return {
      runs: projected,
      nextBefore: start + projected.length < runs.length ? start + projected.length : null,
    };
  }

  private automationSetStatus(id: string, status: "active" | "paused"): { automation: RemoteAutomation } {
    const deps = this.requireAutomationDeps();
    const updated = this.callAutomation(() => deps.setStatus(id, status));
    const snapshot = this.callAutomation(() => deps.snapshot());
    const pendingUi = this.projectAutomationPendingUi(snapshot);
    const workspaceNames = new Map(this.deps.listWorkspaces().map((item) => [item.id, item.name]));
    const automation = snapshot.automations.find((item) => item.id === updated.id) ?? updated;
    return { automation: this.projectAutomation(automation, snapshot, pendingUi, workspaceNames) };
  }

  private automationRunNow(id: string): { run: RemoteAutomationRun } {
    const deps = this.requireAutomationDeps();
    const run = this.callAutomation(() => deps.runNow(id));
    const snapshot = this.callAutomation(() => deps.snapshot());
    const automation = snapshot.automations.find((item) => item.id === run.automationId);
    return { run: this.projectAutomationRun(run, automation ? workspaceIdFor(automation.workspace) : "") };
  }

  private async automationCancelRun(runId: string): Promise<{ run: RemoteAutomationRun }> {
    const deps = this.requireAutomationDeps();
    const run = await this.callAutomationAsync(() => deps.cancelRun(runId));
    const snapshot = this.callAutomation(() => deps.snapshot());
    const automation = snapshot.automations.find((item) => item.id === run.automationId);
    return { run: this.projectAutomationRun(run, automation ? workspaceIdFor(automation.workspace) : "") };
  }

  private automationUiRespond(
    runId: string,
    requestId: string,
    response: Record<string, unknown>,
  ): { ok: true } {
    const deps = this.requireAutomationDeps();
    this.callAutomation(() => deps.uiResponse(runId, { ...response, id: requestId }));
    return { ok: true };
  }

  private async uiRespond(
    workspaceId: string,
    sessionId: string | undefined,
    requestId: string,
    response: Record<string, unknown>,
  ): Promise<{ ok: true }> {
    const workspace = this.resolveWorkspace(workspaceId);
    const workspaceKey = workspacePathKey(workspace.path);
    const key = `${workspaceKey}:${requestId}`;
    const entry = this.pendingUi.get(key);
    if (!entry || entry.workspaceId !== workspaceId) {
      throw new RemoteProtocolError("NOT_FOUND", "ui request not found");
    }
    if (sessionId && entry.sessionId && entry.sessionId !== sessionId) {
      throw new RemoteProtocolError("NOT_FOUND", "ui request not found");
    }
    const full: Record<string, unknown> = { type: "extension_ui_response", id: requestId };
    for (const field of UI_RESPONSE_KEYS) {
      if (field in response) full[field] = response[field];
    }
    try {
      this.deps.respondUi(workspace.path, full);
    } catch (err) {
      this.pendingUi.delete(key);
      this.resolvePendingUi(entry, "cancelled", workspace.path);
      throw err;
    }
    this.pendingUi.delete(key);
    this.resolvePendingUi(entry, "mobile", workspace.path);
    return { ok: true };
  }

  private resolvePendingUi(entry: PendingUiEntry, by: "mobile" | "cancelled", workspacePath: string): void {
    const data = { workspaceId: entry.workspaceId, sessionId: entry.sessionId, requestId: entry.request.id, by };
    if (entry.sessionId) this.appendEvent(entry.workspaceId, entry.sessionId, "ui.resolved", data);
    else this.broadcastEvent("ui.resolved", data);
    this.deps.notifyRenderer("ompbuddy:remote:ui-resolved", { workspace: workspacePath, requestId: entry.request.id });
  }

  private async sessionResume(
    conn: ClientConn,
    workspaceId: string,
    sessionId: string,
    lastSeq: number,
  ): Promise<unknown> {
    await this.requireSession(workspaceId, sessionId);
    const key = sessionKey(workspaceId, sessionId);
    const stream = this.streams.get(key);
    if (stream && lastSeq <= stream.seq && stream.seq - lastSeq <= stream.events.length) {
      this.attachConnToSession(conn, key);
      return {
        mode: "events",
        events: stream.events.filter((e) => e.seq > lastSeq).map((e) => ({ seq: e.seq, event: e.event, data: e.data })),
      };
    }
    const snapshot = await this.openSessionFlow(conn, workspaceId, sessionId);
    return { mode: "snapshot", snapshot };
  }

  private handleMessageFrame(
    workspaceKey: string,
    workspaceId: string,
    sessionId: string,
    type: string,
    frame: Record<string, unknown>,
  ): void {
    const phase = type === "message_start" ? "start" : type === "message_update" ? "update" : "end";
    let messageId =
      typeof frame.messageId === "string" && frame.messageId
        ? frame.messageId
        : isRecord(frame.message) && typeof frame.message.id === "string" && frame.message.id
          ? frame.message.id
          : undefined;
    if (phase === "start") {
      if (!messageId) messageId = `m-${++this.messageCounter}`;
      this.currentMessageId.set(workspaceKey, messageId);
    } else {
      messageId = messageId ?? this.currentMessageId.get(workspaceKey) ?? `m-${++this.messageCounter}`;
      if (phase === "end") this.currentMessageId.delete(workspaceKey);
    }
    const message = normalizeForRemote(frame.message, `live:${messageId}`, phase !== "end");
    if (!message) return;
    const data = { workspaceId, sessionId, messageId, phase, message };
    const key = `msg|${workspaceKey}|${sessionId}|${messageId}`;
    if (phase === "update") {
      this.queueCoalesced(key, "message", data);
      return;
    }
    this.cancelCoalesced(key);
    this.appendEvent(workspaceId, sessionId, "message", data);
  }

  private handleToolFrame(
    workspaceKey: string,
    workspaceId: string,
    sessionId: string,
    type: string,
    frame: Record<string, unknown>,
  ): void {
    const phase = type === "tool_execution_start" ? "start" : type === "tool_execution_update" ? "update" : "end";
    const toolCallId = typeof frame.toolCallId === "string" ? frame.toolCallId : "";
    if (!toolCallId) return;
    const toolName = typeof frame.toolName === "string" && frame.toolName ? frame.toolName : "tool";
    const data: Record<string, unknown> = { workspaceId, sessionId, toolCallId, toolName, phase };
    if (frame.args !== undefined) data.args = truncateToolPayload(frame.args);
    if (phase === "update" && frame.partialResult !== undefined) data.partialResult = truncateToolPayload(frame.partialResult);
    if (phase === "end") {
      if (frame.result !== undefined) data.result = truncateToolPayload(frame.result);
      data.isError = frame.isError === true;
    }
    const key = `tool|${workspaceKey}|${sessionId}|${toolCallId}`;
    if (phase === "update") {
      this.queueCoalesced(key, "tool", data);
      return;
    }
    this.cancelCoalesced(key);
    this.appendEvent(workspaceId, sessionId, "tool", data);
  }

  private presentationFor(key: string): RemotePresentation {
    return clonePresentation(this.presentations.get(key));
  }

  private commitPresentation(key: string, presentation: RemotePresentation): void {
    const hasContent =
      Object.keys(presentation.statuses).length > 0 ||
      Object.keys(presentation.widgets).length > 0 ||
      Boolean(presentation.title) ||
      Boolean(presentation.editorText) ||
      Boolean(presentation.openUrl);
    if (hasContent) this.presentations.set(key, presentation);
    else this.presentations.delete(key);
  }

  private flushPendingPresentation(workspaceId: string, sessionId: string): void {
    const pending = this.pendingPresentation.get(workspaceId);
    if (!pending || pending.length === 0) return;
    this.pendingPresentation.delete(workspaceId);
    for (const frame of pending) this.handlePresentationFrame(workspaceId, sessionId, frame);
  }

  private handlePresentationFrame(
    workspaceId: string,
    sessionId: string | undefined,
    frame: Record<string, unknown>,
  ): void {
    if (!sessionId) {
      const pending = this.pendingPresentation.get(workspaceId) ?? [];
      if (pending.length >= MAX_PENDING_PRESENTATION_FRAMES) pending.shift();
      pending.push(frame);
      this.pendingPresentation.set(workspaceId, pending);
      return;
    }
    const method = typeof frame.method === "string" ? frame.method : "";
    const key = sessionKey(workspaceId, sessionId);
    const existing = this.presentations.get(key);
    if (method === "setStatus") {
      const statusKey = typeof frame.statusKey === "string" ? truncateWithEllipsis(frame.statusKey, 200) : "";
      if (!statusKey) return;
      const text = typeof frame.statusText === "string" ? truncateWithEllipsis(frame.statusText, MAX_PRESENTATION_LINE_CHARS) : undefined;
      if (text === undefined) {
        if (!existing || !(statusKey in existing.statuses)) return;
        const candidate = clonePresentation(existing);
        delete candidate.statuses[statusKey];
        this.commitPresentation(key, candidate);
      } else {
        if (existing?.statuses[statusKey] === text) return;
        const candidate = clonePresentation(existing);
        if (!(statusKey in candidate.statuses) && Object.keys(candidate.statuses).length >= MAX_PRESENTATION_ENTRIES) return;
        candidate.statuses[statusKey] = text;
        if (presentationCoreBytes(candidate) > MAX_PRESENTATION_BYTES) return;
        this.commitPresentation(key, candidate);
      }
      const data: Record<string, unknown> = { workspaceId, sessionId, key: statusKey };
      if (text !== undefined) data.text = text;
      this.appendEvent(workspaceId, sessionId, "extension.status", data);
      return;
    }
    if (method === "setWidget") {
      const widgetKey = typeof frame.widgetKey === "string" ? truncateWithEllipsis(frame.widgetKey, 200) : "";
      if (!widgetKey) return;
      const hasLines = frame.widgetLines !== undefined;
      if (!hasLines) {
        if (!existing || !(widgetKey in existing.widgets)) return;
        const candidate = clonePresentation(existing);
        delete candidate.widgets[widgetKey];
        this.commitPresentation(key, candidate);
        this.appendEvent(workspaceId, sessionId, "extension.widget", { workspaceId, sessionId, key: widgetKey });
        return;
      }
      if (!Array.isArray(frame.widgetLines) || !frame.widgetLines.every((line): line is string => typeof line === "string")) return;
      const candidate = clonePresentation(existing);
      if (!(widgetKey in candidate.widgets) && Object.keys(candidate.widgets).length >= MAX_PRESENTATION_ENTRIES) return;
      const lines = frame.widgetLines
        .slice(0, MAX_PRESENTATION_LINES)
        .map((line) => truncateWithEllipsis(line, MAX_PRESENTATION_LINE_CHARS));
      const placement: "aboveEditor" | "belowEditor" = frame.widgetPlacement === "belowEditor" ? "belowEditor" : "aboveEditor";
      candidate.widgets[widgetKey] = { placement, lines };
      if (presentationCoreBytes(candidate) > MAX_PRESENTATION_BYTES) {
        let low = 0;
        let high = lines.length;
        while (low < high) {
          const mid = Math.ceil((low + high) / 2);
          candidate.widgets[widgetKey].lines = lines.slice(0, mid);
          if (presentationCoreBytes(candidate) <= MAX_PRESENTATION_BYTES) low = mid;
          else high = mid - 1;
        }
        candidate.widgets[widgetKey].lines = lines.slice(0, low);
      }
      if (presentationCoreBytes(candidate) > MAX_PRESENTATION_BYTES) return;
      const storedLines = candidate.widgets[widgetKey].lines;
      this.commitPresentation(key, candidate);
      this.appendEvent(workspaceId, sessionId, "extension.widget", {
        workspaceId,
        sessionId,
        key: widgetKey,
        placement,
        lines: [...storedLines],
      });
      return;
    }
    if (method === "setTitle") {
      const title = typeof frame.title === "string" ? truncateWithEllipsis(frame.title.trim(), 500) : "";
      if (title && existing?.title === title) return;
      if (!title && !existing?.title) return;
      const candidate = clonePresentation(existing);
      if (title) candidate.title = title;
      else delete candidate.title;
      if (presentationCoreBytes(candidate) > MAX_PRESENTATION_BYTES) return;
      this.commitPresentation(key, candidate);
      this.appendEvent(workspaceId, sessionId, "extension.title", { workspaceId, sessionId, title });
      return;
    }
    if (method === "set_editor_text") {
      if (typeof frame.text !== "string") return;
      const text = truncateWithEllipsis(frame.text, 19999);
      const id = typeof frame.id === "string" && frame.id.trim() ? frame.id.trim().slice(0, 200) : crypto.randomBytes(8).toString("hex");
      const candidate = clonePresentation(existing);
      candidate.editorText = { id, text };
      this.commitPresentation(key, candidate);
      this.appendEvent(workspaceId, sessionId, "extension.editorText", { workspaceId, sessionId, id, text });
      return;
    }
    if (method === "open_url") {
      const url = typeof frame.url === "string" ? frame.url.trim() : "";
      if (!url) return;
      const launchUrl =
        typeof frame.launchUrl === "string" && frame.launchUrl.trim() ? frame.launchUrl.trim() : undefined;
      const instructions =
        typeof frame.instructions === "string" && frame.instructions.trim()
          ? truncateWithEllipsis(frame.instructions, 1999)
          : undefined;
      const id = typeof frame.id === "string" && frame.id.trim() ? frame.id.trim().slice(0, 200) : crypto.randomBytes(8).toString("hex");
      const storedUrl = truncateWithEllipsis(url, 4095);
      const storedLaunchUrl = launchUrl ? truncateWithEllipsis(launchUrl, 4095) : undefined;
      const candidate = clonePresentation(existing);
      candidate.openUrl = {
        id,
        url: storedUrl,
        ...(storedLaunchUrl ? { launchUrl: storedLaunchUrl } : {}),
        ...(instructions ? { instructions } : {}),
      };
      this.commitPresentation(key, candidate);
      const data: Record<string, unknown> = { workspaceId, sessionId, id, url: storedUrl };
      if (storedLaunchUrl) data.launchUrl = storedLaunchUrl;
      if (instructions) data.instructions = instructions;
      this.appendEvent(workspaceId, sessionId, "extension.openUrl", data);
    }
  }

  private handleExtensionUiRequest(
    workspaceKey: string,
    workspaceId: string,
    sessionId: string | undefined,
    frame: Record<string, unknown>,
  ): void {
    const method = typeof frame.method === "string" ? frame.method : "";
    if (
      method === "setStatus" ||
      method === "setWidget" ||
      method === "setTitle" ||
      method === "set_editor_text" ||
      method === "open_url"
    ) {
      this.handlePresentationFrame(workspaceId, sessionId, frame);
      return;
    }
    if (method === "cancel") {
      const targetId = typeof frame.targetId === "string" ? frame.targetId : "";
      if (!targetId) return;
      const prefix = `${workspaceKey}:`;
      for (const [key, entry] of [...this.pendingUi.entries()]) {
        if (!key.startsWith(prefix) || entry.request.id !== targetId) continue;
        this.pendingUi.delete(key);
        const resolvedSession = entry.sessionId || sessionId || "";
        const data = { workspaceId: entry.workspaceId, sessionId: resolvedSession, requestId: targetId, by: "cancelled" };
        if (resolvedSession) this.appendEvent(entry.workspaceId, resolvedSession, "ui.resolved", data);
        else this.broadcastEvent("ui.resolved", data);
      }
      return;
    }
    if (method === "notify") {
      const message = typeof frame.message === "string" ? frame.message : "";
      if (!message || !sessionId) return;
      const notifyType = typeof frame.notifyType === "string" ? frame.notifyType : "info";
      const level = notifyType === "error" ? "error" : notifyType === "warning" ? "warning" : "info";
      this.appendEvent(workspaceId, sessionId, "notice", { workspaceId, sessionId, level, message });
      return;
    }
    const request = parseUiRequestForRemote(frame);
    if (!request) return;
    if (request.method === "form" && typeof frame.html === "string") {
      const form = parseFormHtmlForRemote(frame.html);
      if (hasFormContent(form)) {
        const fitted = fitFormForRemote(form);
        if (fitted) request.form = fitted;
      }
    }
    if (request.planFilePath) {
      const content = this.readPlanFile(request.planFilePath);
      if (content && content.trim()) request.planContent = truncateWithEllipsis(content, MAX_PLAN_CONTENT_CHARS);
    }
    const key = `${workspaceKey}:${request.id}`;
    const entry: PendingUiEntry = { key, workspaceKey, workspaceId, sessionId: sessionId ?? "", request };
    this.pendingUi.set(key, entry);
    const data: Record<string, unknown> = { workspaceId, request };
    if (entry.sessionId) data.sessionId = entry.sessionId;
    if (entry.sessionId) this.appendEvent(workspaceId, entry.sessionId, "ui.request", data);
    else this.broadcastEvent("ui.request", data);
  }

  private ensureStream(workspaceId: string, sessionId: string): StreamState {
    const key = sessionKey(workspaceId, sessionId);
    let stream = this.streams.get(key);
    if (!stream) {
      stream = { seq: 0, events: [] };
      this.streams.set(key, stream);
    }
    return stream;
  }

  private appendEvent(workspaceId: string, sessionId: string, event: string, data: unknown): number {
    const key = sessionKey(workspaceId, sessionId);
    const stream = this.ensureStream(workspaceId, sessionId);
    stream.seq += 1;
    const now = this.now();
    stream.events.push({ seq: stream.seq, event, data, ts: now });
    const cutoff = now - STREAM_TTL_MS;
    while (
      stream.events.length > 0 &&
      (stream.events.length > STREAM_MAX_EVENTS || stream.events[0].ts < cutoff)
    ) {
      stream.events.shift();
    }
    const envelope = { v: 1, kind: "evt", event, seq: stream.seq, data } as const;
    for (const conn of [...this.conns.values()]) {
      if (conn.phase === "ready" && conn.attachedSession === key) this.sendEnvelope(conn, envelope);
    }
    return stream.seq;
  }

  private broadcastEvent(event: string, data: unknown): void {
    const envelope = { v: 1, kind: "evt", event, data } as const;
    for (const conn of [...this.conns.values()]) {
      if (conn.phase === "ready") this.sendEnvelope(conn, envelope);
    }
  }

  private writeEnvelope(conn: ClientConn, envelope: RemoteEnvelope): void {
    if (conn.phase !== "ready" || !conn.transport) throw new Error("connection not ready");
    const chunks = encodeApplicationMessage(envelope);
    for (const chunk of chunks) {
      const encrypted = conn.transport.encrypt(chunk);
      if (!this.sendBinaryFrame(conn.connId, encrypted)) throw new Error("relay not connected");
    }
  }

  private sendEnvelope(conn: ClientConn, envelope: RemoteEnvelope): boolean {
    if (conn.phase !== "ready" || !conn.transport) return false;
    try {
      this.writeEnvelope(conn, envelope);
      return true;
    } catch {
      this.cleanupConn(conn.connId);
      return false;
    }
  }

  private sendResponseEnvelope(conn: ClientConn, id: string, result: unknown): void {
    if (conn.phase !== "ready" || !conn.transport) return;
    try {
      this.writeEnvelope(conn, { v: 1, kind: "res", id, result });
    } catch (err) {
      if (err instanceof RemoteProtocolError && err.code === "TOO_LARGE") {
        try {
          this.writeEnvelope(conn, { v: 1, kind: "res", id, error: { code: "TOO_LARGE", message: "response too large" } });
          return;
        } catch {
          /* fall through to cleanup */
        }
      }
      this.cleanupConn(conn.connId);
    }
  }

  private sendBinaryFrame(connId: string, payload: Buffer): boolean {
    if (!this.relayClient) return false;
    const idBuffer = Buffer.from(connId, "ascii");
    if (idBuffer.length < 1 || idBuffer.length > 64) return false;
    const frame = Buffer.alloc(2 + idBuffer.length + payload.length);
    frame[0] = 0x01;
    frame[1] = idBuffer.length;
    idBuffer.copy(frame, 2);
    payload.copy(frame, 2 + idBuffer.length);
    return this.relayClient.sendBinary(frame);
  }

  private sendDrop(connId: string, reason: string): void {
    this.relayClient?.sendText(JSON.stringify({ t: "drop", connId, reason }));
  }

  private dropConn(connId: string, reason: string): void {
    this.log(`drop conn=${connId.slice(0, 8)} reason=${reason}`);
    this.sendDrop(connId, reason);
    this.cleanupConn(connId);
  }

  private cleanupConn(connId: string): void {
    const conn = this.conns.get(connId);
    if (!conn) return;
    this.conns.delete(connId);
    conn.phase = "closed";
    conn.transport = null;
    conn.responder = null;
    conn.assembler.clear();
    const attached = conn.attachedSession;
    if (!attached) return;
    this.scheduleStreamCleanup(attached);
  }

  private attachConnToSession(conn: ClientConn, key: string): void {
    const previous = conn.attachedSession;
    conn.attachedSession = key;
    const stream = this.streams.get(key);
    if (stream) {
      clearTimeout(stream.timer);
      stream.timer = undefined;
    }
    if (previous && previous !== key) this.scheduleStreamCleanup(previous);
  }

  private scheduleStreamCleanup(key: string): void {
    for (const other of this.conns.values()) {
      if (other.phase === "ready" && other.attachedSession === key) return;
    }
    const stream = this.streams.get(key);
    if (!stream) return;
    clearTimeout(stream.timer);
    stream.timer = setTimeout(() => {
      stream.timer = undefined;
      stream.events = [];
    }, this.streamCleanupDelayMs);
    stream.timer.unref?.();
  }

  private cleanupAllConns(): void {
    for (const connId of [...this.conns.keys()]) this.cleanupConn(connId);
  }

  private queueCoalesced(key: string, event: "message" | "tool", data: Record<string, unknown>): void {
    const existing = this.coalesce.get(key);
    if (existing) {
      existing.data = data;
      return;
    }
    if (this.coalesceMs <= 0) {
      this.appendEvent(data.workspaceId as string, data.sessionId as string, event, data);
      return;
    }
    const timer = setTimeout(() => {
      const entry = this.coalesce.get(key);
      if (!entry) return;
      this.coalesce.delete(key);
      this.appendEvent(entry.workspaceId, entry.sessionId, entry.event, entry.data);
    }, this.coalesceMs);
    timer.unref?.();
    this.coalesce.set(key, {
      timer,
      workspaceId: data.workspaceId as string,
      sessionId: data.sessionId as string,
      event,
      data,
    });
  }

  private cancelCoalesced(key: string): void {
    const entry = this.coalesce.get(key);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.coalesce.delete(key);
  }

  private cancelAllCoalesce(): void {
    for (const entry of this.coalesce.values()) clearTimeout(entry.timer);
    this.coalesce.clear();
  }

  private scheduleSessionsChanged(reason: string): void {
    this.sessionsChangedReason = reason;
    if (this.throttleMs <= 0) {
      this.flushSessionsChanged();
      return;
    }
    if (this.sessionsChangedTimer) return;
    this.sessionsChangedTimer = setTimeout(() => this.flushSessionsChanged(), this.throttleMs);
    this.sessionsChangedTimer.unref?.();
  }

  private flushSessionsChanged(): void {
    this.sessionsChangedTimer = undefined;
    const reason = this.sessionsChangedReason ?? "changed";
    this.sessionsChangedReason = null;
    this.broadcastEvent("sessions.changed", { reason });
  }

  private cancelSessionsChanged(): void {
    clearTimeout(this.sessionsChangedTimer);
    this.sessionsChangedTimer = undefined;
    this.sessionsChangedReason = null;
  }

  private handleRelayStatus(status: RelayStatus, error?: string): void {
    if (status === "connecting") {
      this.relayState = "connecting";
    } else if (status === "registered") {
      this.relayState = "registered";
      this.lastError = null;
      this.emitChanged();
      void this.writeDevPairingFile();
      return;
    } else if (status === "disconnected") {
      this.relayState = "idle";
    } else if (status === "error") {
      this.lastError = error || "relay error";
    }
    this.emitChanged();
  }

  private handleRelayClosed(): void {
    this.cleanupAllConns();
    this.emitChanged();
  }

  private async writeDevPairingFile(): Promise<void> {
    const file = this.options.pairFile;
    if (!file || this.stopped || this.pairFileBusy) return;
    this.pairFileBusy = true;
    try {
      const pairing = await this.createPairing();
      fs.writeFileSync(file, `${JSON.stringify({ url: pairing.url, expiresAt: pairing.expiresAt }, null, 2)}\n`, "utf8");
    } catch (err) {
      this.log(`write pair file failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.pairFileBusy = false;
    }
  }

  private isEnabled(): boolean {
    if (this.devOverride) return this.devOverride.enabled;
    return this.deps.getSettings().remoteEnabled === true;
  }

  private resolvedRelayUrl(): string {
    if (this.devOverride?.relayUrl !== undefined) {
      return normalizeRelayUrl(this.devOverride.relayUrl) || DEFAULT_REMOTE_RELAY_URL;
    }
    return normalizeRelayUrl(this.deps.getSettings().remoteRelayUrl) || DEFAULT_REMOTE_RELAY_URL;
  }

  private effectiveRegistrationKey(relayUrl: string): string | undefined {
    if (this.devOverride && this.devOverride.registrationKey !== undefined) {
      return this.devOverride.registrationKey.trim() || undefined;
    }
    const saved = this.remoteStore.getRegistrationKey();
    if (saved) {
      if (relayUrl !== DEFAULT_REMOTE_RELAY_URL && this.officialRegistrationKey && saved === this.officialRegistrationKey) {
        return undefined;
      }
      return saved;
    }
    // Only send the official key to the official relay; never leak it to a self-hosted endpoint.
    if (relayUrl === DEFAULT_REMOTE_RELAY_URL) return this.officialRegistrationKey;
    return undefined;
  }

  private desktopName(): string {
    const name = (this.deps.desktopName || "").trim().slice(0, 64);
    return name || DEFAULT_DESKTOP_NAME;
  }

  private pairSecretMatches(expected: string, candidate: string): boolean {
    try {
      const a = base64urlDecodeStrict(expected);
      const b = base64urlDecodeStrict(candidate);
      return a.length === 32 && b.length === a.length && crypto.timingSafeEqual(a, b);
    } catch {
      return false;
    }
  }

  private workspaceIdForPath(workspace: string): string {
    const key = workspacePathKey(workspace);
    const match = this.deps.listWorkspaces().find((w) => workspacePathKey(w.path) === key);
    return match?.id ?? workspaceIdFor(workspace);
  }

  private safeSetSessionStatus(
    sessionId: string,
    status: "working" | "completed" | "failed" | "pending" | "planning",
    reason: string,
  ): void {
    try {
      this.deps.setSessionStatus(sessionId, status, reason);
    } catch {
      /* status store is best-effort */
    }
  }

  private clearOffer(): void {
    if (this.offer) clearTimeout(this.offer.timer);
    this.offer = null;
  }

  private emitChanged(): void {
    try {
      this.onChanged?.(this.getStatus());
    } catch {
      /* listeners must not break the service */
    }
  }

  private log(message: string): void {
    this.deps.log?.(message);
  }
}
