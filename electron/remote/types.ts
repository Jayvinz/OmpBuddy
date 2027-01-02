import type { Automation, AutomationRun, AutomationSnapshot } from "../automations/schedule";
import type { RemoteUiRequest } from "./normalize";

export type RemoteSessionStatus = "working" | "completed" | "failed" | "pending" | "planning";
export type SessionMode = "chat" | "cli";

export interface RemoteSessionInfo {
  id: string;
  file: string;
  dir: string;
  cwd: string;
  groupCwd: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  status: RemoteSessionStatus;
  mode: SessionMode;
  worktree?: unknown;
}

export interface RemoteDeviceInfo {
  id: string;
  name: string;
  pairedAt: number;
  lastSeenAt?: number;
}

export interface RemotePairingInfo {
  url: string;
  expiresAt: number;
  qrDataUrl: string;
}

export interface RemoteStatus {
  enabled: boolean;
  relayUrl: string;
  connected: boolean;
  connecting: boolean;
  lastError: string | null;
  hasRegistrationKey: boolean;
  devices: RemoteDeviceInfo[];
  pairing: RemotePairingInfo | null;
  desktopName: string;
}

export interface RemoteSessionOpenedPayload {
  workspace: string;
  session: RemoteSessionInfo;
}

export interface RemoteUiResolvedPayload {
  workspace: string;
  requestId: string;
}

export interface RemoteWorkspace {
  id: string;
  path: string;
  name: string;
}

export interface RemoteSettingsView {
  remoteEnabled?: boolean;
  remoteRelayUrl?: string;
  workspaces: string[];
  workspaceNames?: Record<string, string>;
  defaultWorkspace?: string;
}

export interface RemoteAutomationDeps {
  snapshot(): AutomationSnapshot;
  setStatus(id: string, status: "active" | "paused"): Automation;
  runNow(id: string): AutomationRun;
  cancelRun(runId: string): Promise<AutomationRun>;
  uiResponse(runId: string, response: Record<string, unknown>): void;
}

export interface RemoteDeps {
  userDataDir: string;
  agentDir: string;
  appVersion: string;
  desktopName: string;
  getSettings(): RemoteSettingsView;
  listWorkspaces(): RemoteWorkspace[];
  listSessions(): Promise<RemoteSessionInfo[]>;
  ensureKernel(workspace: string): Promise<unknown>;
  currentKernel(workspace: string): unknown | null;
  getKernelState(workspace: string): Promise<Record<string, unknown> | null>;
  sendKernelCommand(workspace: string, command: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
  respondUi(workspace: string, response: Record<string, unknown>): void;
  getSessionStatus(sessionId: string): RemoteSessionStatus | undefined;
  setSessionStatus(sessionId: string, status: RemoteSessionStatus, reason?: string): void;
  notifyRenderer(channel: string, payload: unknown): void;
  log?(message: string): void;
  automations?: RemoteAutomationDeps;
}

export interface RemoteSnapshotSession {
  id: string;
  workspaceId: string;
  title: string;
  status: RemoteSessionStatus;
  mode: SessionMode;
  updatedAt: number;
}

export interface RemotePresentationWidget {
  placement: "aboveEditor" | "belowEditor";
  lines: string[];
}

export interface RemotePresentation {
  statuses: Record<string, string>;
  widgets: Record<string, RemotePresentationWidget>;
  title?: string;
  editorText?: { id: string; text: string };
  openUrl?: { id: string; url: string; launchUrl?: string; instructions?: string };
}

export interface RemoteSnapshot {
  session: RemoteSnapshotSession;
  running: boolean;
  model: string | null;
  messages: unknown[];
  hasMore: boolean;
  nextBefore: number | null;
  pendingUi: unknown[];
  queue: { steering: string[]; followUp: string[]; liveSteered: number };
  presentation: RemotePresentation;
  lastSeq: number;
}

export type RemoteAutomationSchedule =
  | { kind: "once"; at: number }
  | { kind: "interval"; everyMinutes: number; anchorAt: number }
  | { kind: "cron"; expression: string };

export type RemoteAutomationAction =
  | { kind: "prompt"; prompt: string; sessionMode: "new" | "reuse"; model?: string }
  | { kind: "shell"; command: string };

export interface RemoteAutomationActiveRun {
  id: string;
  status: string;
  trigger: "scheduled" | "manual";
  createdAt: number;
  startedAt?: number;
}

export interface RemoteAutomation {
  id: string;
  name: string;
  workspaceId: string;
  workspaceName: string;
  action: RemoteAutomationAction;
  schedule: RemoteAutomationSchedule;
  timezone: string;
  precheck?: { command: string; timeoutSeconds: number };
  missedGraceMinutes: number;
  expiresAt?: number;
  status: "active" | "paused" | "done";
  nextRunAt: number | null;
  lastRunAt?: number;
  lastOutcome?: "completed" | "failed" | "skipped" | "aborted";
  pendingUiCount: number;
  activeRun?: RemoteAutomationActiveRun;
  createdAt: number;
  updatedAt: number;
}

export interface RemoteAutomationRun {
  id: string;
  automationId: string;
  workspaceId: string;
  trigger: "scheduled" | "manual";
  scheduledFor: number;
  status: "pending" | "running" | "waiting" | "completed" | "failed" | "skipped" | "aborted";
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  sessionId?: string;
  error?: string;
  output?: string;
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number };
  precheck?: {
    exitCode: number | null;
    durationMs: number;
    timedOut: boolean;
    output?: string;
    error?: string;
  };
}

export interface RemoteAutomationPendingUi {
  runId: string;
  automationId: string;
  automationName: string;
  workspaceId: string;
  request: RemoteUiRequest;
}

export interface RemoteAutomationNotice {
  kind: "completed" | "failed" | "waiting";
  title: string;
  body: string;
}
