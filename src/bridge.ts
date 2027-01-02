import type {
  AppInfo,
  GrantRow,
  PickDirectoryResult,
  Automation,
  AutomationDraft,
  AutomationRun,
  AutomationSnapshot,
  BackupEntry,
  BackupPathsResult,
  BackupReadResult,
  BackupRestoreResult,
  BackupStats,
  StorageClearResult,
  StorageItemId,
  StorageUsage,
  CapabilityDetail,
  CapabilityMutationResult,
  CapabilityKind,
  CapabilitySnapshot,
  CapabilityUsageMap,
  ChangeScope,
  ConnectorTestResult,
  ConnectorToolsResult,
  McpToolPolicy,
  InstallCapabilityInput,
  RemoveCapabilityInput,
  SaveCapabilityInput,
  ToggleCapabilityInput,
  DiagnosticsReport,
  DesktopStatus,
  BrowserFindResultEvent,
  BrowserNoticeEvent,
  BrowserOpenTabEvent,
  CliBufferResult,
  CliDataEvent,
  CliExitEvent,
  CliSessionFileEvent,
  CliStartRequest,
  CliStartResult,
  CliStopResult,
  CloneWorkspaceResult,
  EditCommand,
  FsListResult,
  FsRenameResult,
  FsMediaResult,
  FsWriteResult,
  FsMentionSearchResult,
  FsReadResult,
  GitChangesInfo,
  GitDirtyAction,
  GitDirtyInfo,
  GitFileDiff,
  GitInfo,
  LoginProviderInfo,
  LogoutAccountInfo,
  OmpModelsRunRequest,
  OmpModelsRunResult,
  OmpSettingChange,
  OmpSettingsSnapshot,
  PersonalizationFileState,
  PersonalizationKind,
  PersonalizationState,
  PickedFileItem,
  ProviderCatalogResult,
  ProviderHealthMap,
  ImportedModelsYml,
  ModelBackupItem,
  ChatProbeResult,
  CustomProvider,
  AutoresearchSnapshot,
  CommitSuggestionResult,
  PluginActionResult,
  PluginCenterActionRequest,
  PluginCenterSnapshot,
  ResourceSnapshot,
  SearchRequest,
  SearchResponse,
  SearchVisit,
  SearchVisitInput,
  SessionDeleteResult,
  SessionInfo,
  SessionMode,
  SessionStatus,
  SessionSubagentTranscript,
  SessionWorktreeMeta,
  RemoteSessionOpenedPayload,
  RemoteStatus,
  RemoteUiResolvedPayload,
  Settings,
  ShortcutStatus,
  SetupState,
  ThemeId,
  ScreenshotCaptureResult,
  TerminalCreateResult,
  TerminalDataEvent,
  TerminalExitEvent,
  UpdateCheckResult,
  UpdateDownloadProgress,
  UpdateDownloadResult,
  WorktreeCleanupCriteria,
  WorktreeCleanupPreview,
  WorktreeCleanupResult,
  WorktreeCreateResult,
  WorkspaceTrust,
} from "./types";

export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; data?: Record<string, unknown> };

export interface FramePayload {
  workspace: string;
  frame: Record<string, unknown>;
}

export interface KernelExitPayload {
  workspace: string;
  code: number | null;
  signal: string | null;
}

export interface OmpBuddyApi {
  readonly initialTheme: string;
  appInfo(): Promise<IpcResult<AppInfo>>;
  checkForUpdates(): Promise<IpcResult<UpdateCheckResult>>;
  downloadUpdate(url: string, name: string): Promise<IpcResult<UpdateDownloadResult>>;
  cancelUpdateDownload(): Promise<IpcResult<null>>;
  getSettings(): Promise<IpcResult<Settings>>;
  validateSettings(patch?: Partial<Settings>): Promise<IpcResult<{ errors: string[]; warnings: string[] }>>;
  saveSettings(patch: Partial<Settings>): Promise<IpcResult<Settings>>;
  setupGetState(): Promise<IpcResult<SetupState>>;
  setupMarkComplete(): Promise<IpcResult<SetupState>>;
  setupMarkSkipped(skipAll?: boolean): Promise<IpcResult<SetupState>>;
  setupRecordAutoShow(): Promise<IpcResult<SetupState>>;
  setupReset(): Promise<IpcResult<SetupState>>;
  runOmpModels(request: OmpModelsRunRequest): Promise<IpcResult<OmpModelsRunResult>>;
  ompProvidersCatalog(refresh?: boolean): Promise<IpcResult<ProviderCatalogResult>>;
  modelHealthGet(): Promise<IpcResult<ProviderHealthMap>>;
  modelHealthClear(providerId: string): Promise<IpcResult<ProviderHealthMap>>;
  modelsRender(payload: { providers?: unknown; providerIcons?: unknown; fallbackImageCountBudget?: unknown }): Promise<IpcResult<{ yaml: string }>>;
  modelsImportYml(text: string): Promise<IpcResult<ImportedModelsYml>>;
  modelsBackupsList(): Promise<IpcResult<ModelBackupItem[]>>;
  modelsBackupsRestore(name: string): Promise<IpcResult<Settings>>;
  modelsProbeChat(payload: {
    providers?: CustomProvider[];
    providerId?: string;
    modelId?: string;
    env?: Record<string, string>;
    billingConfirmed?: boolean;
    workspace?: string;
  }): Promise<IpcResult<ChatProbeResult>>;
  modelsExportFile(payload: { filename?: string; content?: string }): Promise<IpcResult<{ saved: boolean; filePath?: string }>>;
  modelsSecurityInfo(): Promise<IpcResult<{ safeStorageAvailable: boolean; settingsFile: string; agentDir: string }>>;
  runtimeBusy(): Promise<IpcResult<{ busy: boolean; count: number }>>;
  desktopStatus(): Promise<IpcResult<DesktopStatus>>;
  shortcutsStatus(): Promise<IpcResult<ShortcutStatus>>;
  setShortcutCapture(active: boolean): Promise<IpcResult<null>>;
  ompAuthLoginProviders(workspace: string): Promise<IpcResult<{ providers: LoginProviderInfo[] }>>;
  ompAuthLogin(workspace: string, providerId: string): Promise<IpcResult<{ providerId: string; refreshedKernels?: number; deferredKernels?: number }>>;
  ompAuthLogoutAccounts(workspace: string, providerId: string): Promise<IpcResult<{ accounts: LogoutAccountInfo[] }>>;
  ompAuthLogout(workspace: string, providerId: string, credentialId: number): Promise<IpcResult<{ refreshedKernels?: number; deferredKernels?: number }>>;
  ompAuthTerminalLogin(workspace: string, providerId: string): Promise<IpcResult<null>>;
  ompAuthTerminalInput(providerId: string, data: string): Promise<IpcResult<null>>;
  ompAuthTerminalResize(providerId: string, cols: number, rows: number): Promise<IpcResult<null>>;
  ompAuthTerminalClose(providerId: string): Promise<IpcResult<null>>;
  onAuthTerminalData(callback: (payload: { providerId: string; chunk: string }) => void): () => void;
  onAuthTerminalExit(callback: (payload: { providerId: string; exitCode: number }) => void): () => void;
  getDefaultModel(workspace?: string): Promise<IpcResult<{ defaultModel: string | null }>>;
  setDefaultModel(
    workspace: string | undefined,
    selector: string | null,
  ): Promise<IpcResult<{ defaultModel: string | null }>>;
  listOmpSettings(workspace: string): Promise<IpcResult<OmpSettingsSnapshot>>;
  applyOmpSettings(
    workspace: string,
    changes: OmpSettingChange[],
  ): Promise<IpcResult<{ snapshot: OmpSettingsSnapshot; settings: Settings }>>;
  validateOmpSettings(
    workspace: string,
    changes: OmpSettingChange[],
  ): Promise<IpcResult<null>>;
  getPersonalization(workspace: string): Promise<IpcResult<PersonalizationState>>;
  writePersonalizationFile(kind: PersonalizationKind, content: string): Promise<IpcResult<PersonalizationFileState>>;
  resetPersonalizationFile(kind: PersonalizationKind): Promise<IpcResult<PersonalizationFileState>>;
  listSessions(): Promise<IpcResult<SessionInfo[]>>;
  searchQuery(request: SearchRequest): Promise<IpcResult<SearchResponse>>;
  searchRecent(): Promise<IpcResult<SearchVisit[]>>;
  searchTrackVisit(visit: SearchVisitInput): Promise<IpcResult<null>>;
  searchClearRecent(): Promise<IpcResult<null>>;
  renameSession(file: string, title: string): Promise<IpcResult<string>>;
  updateSessionTitleSlot(file: string, title: string): Promise<IpcResult<string>>;
  deleteSession(file: string): Promise<IpcResult<SessionDeleteResult>>;
  getSessionSubagents(file: string): Promise<IpcResult<SessionSubagentTranscript[]>>;
  getSessionSubagentMessages(file: string): Promise<IpcResult<unknown[]>>;
  setSessionWorktree(meta: SessionWorktreeMeta): Promise<IpcResult<null>>;
  setSessionGroup(sessionId: string, groupCwd: string | null): Promise<IpcResult<null>>;
  setSessionArchived(sessionId: string, archived: boolean): Promise<IpcResult<{ sessionId: string; archivedAt?: number }>>;
  setSessionMode(sessionId: string, mode: SessionMode): Promise<IpcResult<null>>;
  gitInfo(workspace: string): Promise<IpcResult<GitInfo>>;
  gitFetchBranches(workspace: string): Promise<IpcResult<GitInfo>>;
  gitDirtyInfo(workspace: string): Promise<IpcResult<GitDirtyInfo>>;
  gitCheckout(
    workspace: string,
    branchName: string,
    branchType: "local" | "remote",
    action?: GitDirtyAction,
  ): Promise<IpcResult<GitInfo>>;
  gitCreateBranch(workspace: string, branchName: string, baseRef?: string, checkout?: boolean): Promise<IpcResult<GitInfo>>;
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
  fsList(workspace: string, relPath: string): Promise<IpcResult<FsListResult>>;
  searchMentionFiles(workspace: string, query: string, limit?: number): Promise<IpcResult<FsMentionSearchResult>>;
  fsRead(workspace: string, relPath: string): Promise<IpcResult<FsReadResult>>;
  fsMediaUrl(workspace: string, relPath: string): Promise<IpcResult<FsMediaResult>>;
  fsWrite(workspace: string, relPath: string, content: string, expectedMtimeMs?: number): Promise<IpcResult<FsWriteResult>>;
  fsRename(workspace: string, fromRel: string, toRel: string): Promise<IpcResult<FsRenameResult>>;
  fsReveal(workspace: string, relPath: string): Promise<IpcResult<null>>;
  fsWatchStart(workspace: string): Promise<IpcResult<boolean>>;
  fsWatchStop(workspace: string): Promise<IpcResult<null>>;
  listBackups(sessionId: string, path?: string): Promise<IpcResult<{ entries: BackupEntry[] }>>;
  readBackup(sessionId: string, id: string, workspace?: string): Promise<IpcResult<BackupReadResult>>;
  restoreBackup(workspace: string, sessionId: string, id: string): Promise<IpcResult<BackupRestoreResult>>;
  clearBackups(sessionId?: string): Promise<IpcResult<null>>;
  backupStats(): Promise<IpcResult<BackupStats>>;
  backupPaths(sessionId: string, scope: Exclude<ChangeScope, "all">): Promise<IpcResult<BackupPathsResult>>;
  storageUsage(): Promise<IpcResult<StorageUsage>>;
  clearStorage(id: StorageItemId): Promise<IpcResult<StorageClearResult>>;
  gitChanges(workspace: string): Promise<IpcResult<GitChangesInfo>>;
  gitFileDiff(workspace: string, filePath: string, staged?: boolean): Promise<IpcResult<GitFileDiff>>;
  gitStage(workspace: string, paths: string[]): Promise<IpcResult<GitChangesInfo>>;
  gitUnstage(workspace: string, paths: string[]): Promise<IpcResult<GitChangesInfo>>;
  gitDiscard(workspace: string, filePath: string): Promise<IpcResult<GitChangesInfo>>;
  gitRestore(workspace: string, filePath: string): Promise<IpcResult<GitChangesInfo>>;
  gitDelete(workspace: string, filePath: string): Promise<IpcResult<GitChangesInfo>>;
  gitCommit(workspace: string, paths: string[], message: string): Promise<IpcResult<GitChangesInfo>>;
  gitPush(workspace: string): Promise<IpcResult<string>>;
  terminalCreate(workspace: string, cols: number, rows: number): Promise<IpcResult<TerminalCreateResult>>;
  terminalWrite(id: string, data: string): Promise<IpcResult<null>>;
  terminalResize(id: string, cols: number, rows: number): Promise<IpcResult<null>>;
  terminalBuffer(id: string): Promise<IpcResult<string>>;
  terminalKill(id: string): Promise<IpcResult<null>>;
  cliStart(request: CliStartRequest): Promise<IpcResult<CliStartResult>>;
  cliWrite(id: string, data: string): Promise<IpcResult<null>>;
  cliResize(id: string, cols: number, rows: number): Promise<IpcResult<null>>;
  cliBuffer(id: string): Promise<IpcResult<CliBufferResult>>;
  cliClearBuffer(id: string): Promise<IpcResult<null>>;
  cliStop(id: string): Promise<IpcResult<CliStopResult>>;
  browserClearData(): Promise<IpcResult<null>>;
  browserFind(
    webContentsId: number,
    text: string,
    options?: { forward?: boolean; findNext?: boolean; matchCase?: boolean },
  ): Promise<IpcResult<number>>;
  browserStopFind(webContentsId: number): Promise<IpcResult<null>>;
  browserZoom(webContentsId: number, factor: number): Promise<IpcResult<null>>;
  browserCapture(webContentsId: number): Promise<IpcResult<null>>;
  readClipboard(): Promise<IpcResult<string>>;
  setSessionStatus(sessionId: string, status: SessionStatus, reason?: string): Promise<IpcResult<null>>;
  pickWorkspace(): Promise<IpcResult<{ canceled: boolean; folder?: string }>>;
  addWorkspace(): Promise<IpcResult<{ canceled: boolean; settings: Settings; folder?: string }>>;
  removeWorkspace(folder: string): Promise<IpcResult<Settings>>;
  createWorkspace(name: string): Promise<IpcResult<{ settings: Settings; folder: string }>>;
  cloneWorkspace(url: string): Promise<IpcResult<CloneWorkspaceResult>>;
  discardClonedWorkspace(folder: string): Promise<IpcResult<null>>;
  setWorkspaceTrust(workspace: string, trust: WorkspaceTrust): Promise<IpcResult<{ settings: Settings }>>;
  generateTaskDir(): Promise<IpcResult<{ path: string }>>;
  discardTaskDir(target: string): Promise<IpcResult<null>>;
  pickFiles(): Promise<IpcResult<{ items: PickedFileItem[] }>>;
  pickDirectory(): Promise<IpcResult<PickDirectoryResult>>;
  listApprovalGrants(): Promise<IpcResult<{ grants: GrantRow[] }>>;
  clearApprovalGrants(): Promise<IpcResult<{ cleared: number }>>;
  captureScreenshot(): Promise<IpcResult<ScreenshotCaptureResult>>;
  listCapabilities(workspace: string): Promise<IpcResult<CapabilitySnapshot>>;
  capabilityUsage(): Promise<IpcResult<{ usage: CapabilityUsageMap }>>;
  readCapabilityDetail(workspace: string, kind: CapabilityKind, name: string): Promise<IpcResult<CapabilityDetail>>;
  pickCapabilitySource(mode: "folder" | "zip"): Promise<IpcResult<{ canceled: boolean; path?: string }>>;
  installCapability(input: InstallCapabilityInput & { workspace: string }): Promise<IpcResult<CapabilityMutationResult>>;
  saveCapability(input: SaveCapabilityInput & { workspace: string }): Promise<IpcResult<CapabilityMutationResult>>;
  toggleCapability(input: ToggleCapabilityInput & { workspace: string }): Promise<IpcResult<CapabilityMutationResult>>;
  removeCapability(input: RemoveCapabilityInput & { workspace: string }): Promise<IpcResult<CapabilityMutationResult>>;
  testConnector(workspace: string, name: string): Promise<IpcResult<ConnectorTestResult>>;
  connectorTools(connector: string): Promise<IpcResult<ConnectorToolsResult>>;
  getToolPolicy(): Promise<IpcResult<McpToolPolicy>>;
  setToolPolicy(connector: string, disabledRawTools: string[]): Promise<IpcResult<McpToolPolicy>>;
  syncCapabilityKernels(activeWorkspace: string, mode: "reload" | "restart"): Promise<IpcResult<null>>;
  commitSuggestion(workspace?: string): Promise<IpcResult<CommitSuggestionResult>>;
  autoresearchSnapshot(workspace?: string, sessionFile?: string): Promise<IpcResult<AutoresearchSnapshot>>;
  pluginsSnapshot(workspace?: string): Promise<IpcResult<PluginCenterSnapshot>>;
  pluginAction(workspace: string | undefined, action: PluginCenterActionRequest): Promise<IpcResult<PluginActionResult>>;
  ensureKernel(workspace: string): Promise<IpcResult<{ workspace: string }>>;
  kernelCommand(workspace: string, command: Record<string, unknown>): Promise<IpcResult<unknown>>;
  uiResponse(workspace: string, response: Record<string, unknown>): Promise<IpcResult<null>>;
  disposeKernel(workspace?: string): Promise<IpcResult<null>>;
  openPath(target: string): Promise<IpcResult<null>>;
  openExternal(url: string): Promise<IpcResult<null>>;
  windowControl(action: "minimize" | "toggle-maximize" | "close" | "quit"): Promise<IpcResult<null>>;
  setModalOpen(open: boolean): Promise<IpcResult<null>>;
  setAppearance(theme: ThemeId): Promise<IpcResult<{ theme: ThemeId }>>;
  editCommand(command: EditCommand): Promise<IpcResult<null>>;
  diagnostics(): Promise<IpcResult<DiagnosticsReport>>;
  resourceMonitor(): Promise<IpcResult<ResourceSnapshot>>;
  writeClipboard(text: string): Promise<IpcResult<null>>;
  onFrame(callback: (payload: FramePayload) => void): () => void;
  onKernelExit(callback: (payload: KernelExitPayload) => void): () => void;
  onCapabilitiesChanged(callback: () => void): () => void;
  onFsChanged(callback: (payload: { workspace: string }) => void): () => void;
  onTerminalData(callback: (payload: TerminalDataEvent) => void): () => void;
  onTerminalExit(callback: (payload: TerminalExitEvent) => void): () => void;
  onCliData(callback: (payload: CliDataEvent) => void): () => void;
  onCliExit(callback: (payload: CliExitEvent) => void): () => void;
  onCliSessionFile(callback: (payload: CliSessionFileEvent) => void): () => void;
  onCliFile(callback: (payload: CliSessionFileEvent) => void): () => void;
  onBrowserOpenTab(callback: (payload: BrowserOpenTabEvent) => void): () => void;
  onBrowserFindResult(callback: (payload: BrowserFindResultEvent) => void): () => void;
  onBrowserNotice(callback: (payload: BrowserNoticeEvent) => void): () => void;
  listAutomations(): Promise<IpcResult<AutomationSnapshot>>;
  saveAutomation(draft: AutomationDraft): Promise<IpcResult<{ automation: Automation }>>;
  deleteAutomation(id: string): Promise<IpcResult<{ ok: true }>>;
  setAutomationStatus(id: string, status: "active" | "paused"): Promise<IpcResult<{ automation: Automation }>>;
  runAutomationNow(id: string): Promise<IpcResult<{ run: AutomationRun }>>;
  cancelAutomationRun(runId: string): Promise<IpcResult<{ run: AutomationRun }>>;
  automationUiResponse(runId: string, response: Record<string, unknown>): Promise<IpcResult<{ ok: true }>>;
  onAutomationsChanged(callback: () => void): () => void;
  onTrayNewTask(callback: () => void): () => void;
  onUpdateDownloadProgress(callback: (payload: UpdateDownloadProgress) => void): () => void;
  remoteStatus(): Promise<IpcResult<RemoteStatus>>;
  remoteSetEnabled(enabled: boolean): Promise<IpcResult<RemoteStatus>>;
  remoteSetConfig(payload: { relayUrl?: string; registrationKey?: string }): Promise<IpcResult<RemoteStatus>>;
  remoteCreatePairing(): Promise<IpcResult<{ url: string; expiresAt: number; qrDataUrl: string }>>;
  remoteRevokeDevice(deviceId: string): Promise<IpcResult<RemoteStatus>>;
  remoteRegenerate(): Promise<IpcResult<RemoteStatus>>;
  onRemoteChanged(callback: (status: RemoteStatus) => void): () => void;
  onRemoteUiResolved(callback: (payload: RemoteUiResolvedPayload) => void): () => void;
  onRemoteSessionOpened(callback: (payload: RemoteSessionOpenedPayload) => void): () => void;
}

declare global {
  interface Window {
    ompbuddy: OmpBuddyApi;
  }
}

export const api: OmpBuddyApi = window.ompbuddy;

export async function unwrap<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise;
  if (!result.ok) {
    const error = new Error(result.error) as Error & { code?: string; data?: Record<string, unknown> };
    if (result.code) error.code = result.code;
    if (result.data) error.data = result.data;
    throw error;
  }
  return result.data;
}
