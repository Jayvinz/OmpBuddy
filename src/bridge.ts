import type {
  AgentAssets,
  AppInfo,
  DiagnosticsReport,
  EditCommand,
  GitDirtyAction,
  GitDirtyInfo,
  GitInfo,
  OmpSettingChange,
  OmpSettingsSnapshot,
  PickedFileItem,
  ResourceSnapshot,
  SessionDeleteResult,
  SessionInfo,
  SessionStatus,
  SessionSubagentTranscript,
  SessionWorktreeMeta,
  Settings,
  WorktreeCleanupCriteria,
  WorktreeCleanupPreview,
  WorktreeCleanupResult,
  WorktreeCreateResult,
} from "./types";

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface FramePayload {
  workspace: string;
  frame: Record<string, unknown>;
}

export interface KernelExitPayload {
  workspace: string;
  code: number | null;
  signal: string | null;
}

export interface PiBuddyApi {
  appInfo(): Promise<IpcResult<AppInfo>>;
  getSettings(): Promise<IpcResult<Settings>>;
  saveSettings(patch: Partial<Settings>): Promise<IpcResult<Settings>>;
  listOmpSettings(workspace: string): Promise<IpcResult<OmpSettingsSnapshot>>;
  applyOmpSettings(
    workspace: string,
    changes: OmpSettingChange[],
  ): Promise<IpcResult<{ snapshot: OmpSettingsSnapshot; settings: Settings }>>;
  listSessions(): Promise<IpcResult<SessionInfo[]>>;
  renameSession(file: string, title: string): Promise<IpcResult<string>>;
  deleteSession(file: string): Promise<IpcResult<SessionDeleteResult>>;
  getSessionSubagents(file: string): Promise<IpcResult<SessionSubagentTranscript[]>>;
  getSessionSubagentMessages(file: string): Promise<IpcResult<unknown[]>>;
  setSessionWorktree(meta: SessionWorktreeMeta): Promise<IpcResult<null>>;
  setSessionGroup(sessionId: string, groupCwd: string | null): Promise<IpcResult<null>>;
  gitInfo(workspace: string): Promise<IpcResult<GitInfo>>;
  gitFetchBranches(workspace: string): Promise<IpcResult<GitInfo>>;
  gitDirtyInfo(workspace: string): Promise<IpcResult<GitDirtyInfo>>;
  gitCheckout(
    workspace: string,
    branchName: string,
    branchType: "local" | "remote",
    action?: GitDirtyAction,
  ): Promise<IpcResult<GitInfo>>;
  gitCreateWorktree(workspace: string, baseRef: string): Promise<IpcResult<WorktreeCreateResult>>;
  gitRemoveWorktree(workspace: string, worktreePath: string, branch: string): Promise<IpcResult<null>>;
  gitPreviewWorktreeCleanup(
    workspace: string,
    criteria: WorktreeCleanupCriteria,
  ): Promise<IpcResult<WorktreeCleanupPreview>>;
  gitCleanupWorktrees(
    workspace: string,
    criteria: WorktreeCleanupCriteria,
    selectedPaths: string[],
  ): Promise<IpcResult<WorktreeCleanupResult>>;
  setSessionStatus(sessionId: string, status: SessionStatus, reason?: string): Promise<IpcResult<null>>;
  addWorkspace(): Promise<IpcResult<{ canceled: boolean; settings: Settings; folder?: string }>>;
  removeWorkspace(folder: string): Promise<IpcResult<Settings>>;
  createWorkspace(name: string): Promise<IpcResult<{ settings: Settings; folder: string }>>;
  pickFiles(): Promise<IpcResult<{ items: PickedFileItem[] }>>;
  captureScreen(): Promise<IpcResult<{ name: string; mimeType: string; data: string }>>;
  getAgentAssets(): Promise<IpcResult<AgentAssets>>;
  openAgentSubdir(kind: "skills" | "agents"): Promise<IpcResult<null>>;
  ensureKernel(workspace: string): Promise<IpcResult<{ workspace: string }>>;
  kernelCommand(workspace: string, command: Record<string, unknown>): Promise<IpcResult<unknown>>;
  uiResponse(workspace: string, response: Record<string, unknown>): Promise<IpcResult<null>>;
  disposeKernel(workspace?: string): Promise<IpcResult<null>>;
  openPath(target: string): Promise<IpcResult<null>>;
  openExternal(url: string): Promise<IpcResult<null>>;
  windowControl(action: "minimize" | "toggle-maximize" | "close" | "quit"): Promise<IpcResult<null>>;
  editCommand(command: EditCommand): Promise<IpcResult<null>>;
  diagnostics(): Promise<IpcResult<DiagnosticsReport>>;
  resourceMonitor(): Promise<IpcResult<ResourceSnapshot>>;
  writeClipboard(text: string): Promise<IpcResult<null>>;
  onFrame(callback: (payload: FramePayload) => void): () => void;
  onKernelExit(callback: (payload: KernelExitPayload) => void): () => void;
}

declare global {
  interface Window {
    pibuddy: PiBuddyApi;
  }
}

export const api: PiBuddyApi = window.pibuddy;

export async function unwrap<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise;
  if (!result.ok) throw new Error(result.error);
  return result.data;
}
