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
