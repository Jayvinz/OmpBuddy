import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

const initialTheme = ipcRenderer.sendSync("ompbuddy:initial-theme") as string;

contextBridge.exposeInMainWorld("ompbuddy", {
  initialTheme,
  appInfo: () => ipcRenderer.invoke("ompbuddy:app-info"),
  checkForUpdates: () => ipcRenderer.invoke("ompbuddy:update:check"),
  downloadUpdate: (url: string, name: string) => ipcRenderer.invoke("ompbuddy:update:download", url, name),
  cancelUpdateDownload: () => ipcRenderer.invoke("ompbuddy:update:cancel"),
  getSettings: () => ipcRenderer.invoke("ompbuddy:settings:get"),
  validateSettings: (patch?: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:settings:validate", patch),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:settings:save", patch),
  setupGetState: () => ipcRenderer.invoke("ompbuddy:setup:get-state"),
  setupMarkComplete: () => ipcRenderer.invoke("ompbuddy:setup:mark-complete"),
  setupMarkSkipped: (skipAll?: boolean) => ipcRenderer.invoke("ompbuddy:setup:mark-skipped", skipAll),
  setupRecordAutoShow: () => ipcRenderer.invoke("ompbuddy:setup:record-auto-show"),
  setupReset: () => ipcRenderer.invoke("ompbuddy:setup:reset"),
  runOmpModels: (request: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:omp-models:run", request),
  ompProvidersCatalog: (refresh?: boolean) => ipcRenderer.invoke("ompbuddy:omp-providers:catalog", refresh),
  modelHealthGet: () => ipcRenderer.invoke("ompbuddy:model-health:get"),
  modelHealthClear: (providerId: string) => ipcRenderer.invoke("ompbuddy:model-health:clear", providerId),
  modelsRender: (payload: { providers?: unknown; providerIcons?: unknown; fallbackImageCountBudget?: unknown }) =>
    ipcRenderer.invoke("ompbuddy:models:render", payload),
  modelsImportYml: (text: string) => ipcRenderer.invoke("ompbuddy:models:import-yml", text),
  modelsBackupsList: () => ipcRenderer.invoke("ompbuddy:models:backups:list"),
  modelsBackupsRestore: (name: string) => ipcRenderer.invoke("ompbuddy:models:backups:restore", name),
  modelsProbeChat: (payload: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:models:probe-chat", payload),
  modelsExportFile: (payload: { filename?: string; content?: string }) =>
    ipcRenderer.invoke("ompbuddy:models:export-file", payload),
  modelsSecurityInfo: () => ipcRenderer.invoke("ompbuddy:models:security-info"),
  runtimeBusy: () => ipcRenderer.invoke("ompbuddy:runtime:busy"),
  desktopStatus: () => ipcRenderer.invoke("ompbuddy:desktop:status"),
  shortcutsStatus: () => ipcRenderer.invoke("ompbuddy:shortcuts:status"),
  setShortcutCapture: (active: boolean) => ipcRenderer.invoke("ompbuddy:shortcuts:set-capturing", active),
  ompAuthLoginProviders: (workspace: string) => ipcRenderer.invoke("ompbuddy:omp-auth:login-providers", workspace),
  ompAuthLogin: (workspace: string, providerId: string) => ipcRenderer.invoke("ompbuddy:omp-auth:login", workspace, providerId),
  ompAuthLogoutAccounts: (workspace: string, providerId: string) =>
    ipcRenderer.invoke("ompbuddy:omp-auth:logout-accounts", workspace, providerId),
  ompAuthLogout: (workspace: string, providerId: string, credentialId: number) =>
    ipcRenderer.invoke("ompbuddy:omp-auth:logout", workspace, providerId, credentialId),
  ompAuthTerminalLogin: (workspace: string, providerId: string) =>
    ipcRenderer.invoke("ompbuddy:omp-auth:terminal-login", workspace, providerId),
  ompAuthTerminalInput: (providerId: string, data: string) =>
    ipcRenderer.invoke("ompbuddy:omp-auth:terminal-input", providerId, data),
  ompAuthTerminalResize: (providerId: string, cols: number, rows: number) =>
    ipcRenderer.invoke("ompbuddy:omp-auth:terminal-resize", providerId, cols, rows),
  ompAuthTerminalClose: (providerId: string) => ipcRenderer.invoke("ompbuddy:omp-auth:terminal-close", providerId),
  onAuthTerminalData: (callback: (payload: { providerId: string; chunk: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { providerId: string; chunk: string }) => callback(payload);
    ipcRenderer.on("ompbuddy:omp-auth:terminal-data", listener);
    return () => ipcRenderer.removeListener("ompbuddy:omp-auth:terminal-data", listener);
  },
  onAuthTerminalExit: (callback: (payload: { providerId: string; exitCode: number }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { providerId: string; exitCode: number }) => callback(payload);
    ipcRenderer.on("ompbuddy:omp-auth:terminal-exit", listener);
    return () => ipcRenderer.removeListener("ompbuddy:omp-auth:terminal-exit", listener);
  },
  getDefaultModel: (workspace?: string) => ipcRenderer.invoke("ompbuddy:models:default:get", workspace),
  setDefaultModel: (workspace: string | undefined, selector: string | null) =>
    ipcRenderer.invoke("ompbuddy:models:default:set", workspace, selector),
  listOmpSettings: (workspace: string) => ipcRenderer.invoke("ompbuddy:omp-settings:list", workspace),
  applyOmpSettings: (workspace: string, changes: Record<string, unknown>[]) =>
    ipcRenderer.invoke("ompbuddy:omp-settings:apply", workspace, changes),
  validateOmpSettings: (workspace: string, changes: Record<string, unknown>[]) =>
    ipcRenderer.invoke("ompbuddy:omp-settings:validate", workspace, changes),
  getPersonalization: (workspace: string) => ipcRenderer.invoke("ompbuddy:personalization:get", workspace),
  writePersonalizationFile: (kind: string, content: string) =>
    ipcRenderer.invoke("ompbuddy:personalization:write-file", kind, content),
  resetPersonalizationFile: (kind: string) => ipcRenderer.invoke("ompbuddy:personalization:reset-file", kind),
  listSessions: () => ipcRenderer.invoke("ompbuddy:sessions:list"),
  searchQuery: (request: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:search:query", request),
  searchRecent: () => ipcRenderer.invoke("ompbuddy:search:recent"),
  searchTrackVisit: (visit: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:search:track-visit", visit),
  searchClearRecent: () => ipcRenderer.invoke("ompbuddy:search:clear-recent"),
  renameSession: (file: string, title: string) => ipcRenderer.invoke("ompbuddy:sessions:rename", file, title),
  updateSessionTitleSlot: (file: string, title: string) =>
    ipcRenderer.invoke("ompbuddy:sessions:set-title-slot", file, title),
  deleteSession: (file: string) => ipcRenderer.invoke("ompbuddy:sessions:delete", file),
  getSessionSubagents: (file: string) => ipcRenderer.invoke("ompbuddy:sessions:subagents", file),
  getSessionSubagentMessages: (file: string) => ipcRenderer.invoke("ompbuddy:sessions:subagent-messages", file),
  setSessionWorktree: (meta: Record<string, unknown>) =>
    ipcRenderer.invoke("ompbuddy:sessions:set-worktree", meta),
  setSessionGroup: (sessionId: string, groupCwd: string | null) =>
    ipcRenderer.invoke("ompbuddy:sessions:set-group", sessionId, groupCwd),
  setSessionArchived: (sessionId: string, archived: boolean) =>
    ipcRenderer.invoke("ompbuddy:sessions:set-archived", sessionId, archived),
  setSessionMode: (sessionId: string, mode: string) =>
    ipcRenderer.invoke("ompbuddy:sessions:set-mode", sessionId, mode),
  gitInfo: (workspace: string) => ipcRenderer.invoke("ompbuddy:git:info", workspace),
  gitFetchBranches: (workspace: string) => ipcRenderer.invoke("ompbuddy:git:fetch", workspace),
  gitDirtyInfo: (workspace: string) => ipcRenderer.invoke("ompbuddy:git:dirty-info", workspace),
  gitCheckout: (workspace: string, branchName: string, branchType: "local" | "remote", action?: unknown) =>
    ipcRenderer.invoke("ompbuddy:git:checkout", workspace, branchName, branchType, action),
  gitCreateBranch: (workspace: string, branchName: string, baseRef?: string, checkout?: boolean) =>
    ipcRenderer.invoke("ompbuddy:git:create-branch", workspace, branchName, baseRef, checkout),
  gitCreateWorktree: (workspace: string, baseRef: string) =>
    ipcRenderer.invoke("ompbuddy:git:create-worktree", workspace, baseRef),
  gitRemoveWorktree: (workspace: string, worktreePath: string, branch: string) =>
    ipcRenderer.invoke("ompbuddy:git:remove-worktree", workspace, worktreePath, branch),
  gitPreviewWorktreeCleanup: (workspace: string, criteria: unknown) =>
    ipcRenderer.invoke("ompbuddy:git:preview-worktree-cleanup", workspace, criteria),
  gitCleanupWorktrees: (workspace: string, criteria: unknown, selectedPaths: string[]) =>
    ipcRenderer.invoke("ompbuddy:git:cleanup-worktrees", workspace, criteria, selectedPaths),
  fsList: (workspace: string, relPath: string) => ipcRenderer.invoke("ompbuddy:fs:list", workspace, relPath),
  searchMentionFiles: (workspace: string, query: string, limit?: number) =>
    ipcRenderer.invoke("ompbuddy:fs:search-mention", workspace, query, limit),
  fsRead: (workspace: string, relPath: string) => ipcRenderer.invoke("ompbuddy:fs:read", workspace, relPath),
  fsMediaUrl: (workspace: string, relPath: string) =>
    ipcRenderer.invoke("ompbuddy:fs:media-url", workspace, relPath),
  fsWrite: (workspace: string, relPath: string, content: string, expectedMtimeMs?: number) =>
    ipcRenderer.invoke("ompbuddy:fs:write", workspace, relPath, content, expectedMtimeMs),
  fsRename: (workspace: string, fromRel: string, toRel: string) =>
    ipcRenderer.invoke("ompbuddy:fs:rename", workspace, fromRel, toRel),
  fsReveal: (workspace: string, relPath: string) => ipcRenderer.invoke("ompbuddy:fs:reveal", workspace, relPath),
  fsWatchStart: (workspace: string) => ipcRenderer.invoke("ompbuddy:fs:watch-start", workspace),
  fsWatchStop: (workspace: string) => ipcRenderer.invoke("ompbuddy:fs:watch-stop", workspace),
  listBackups: (sessionId: string, path?: string) => ipcRenderer.invoke("ompbuddy:backups:list", sessionId, path),
  readBackup: (sessionId: string, id: string, workspace?: string) =>
    ipcRenderer.invoke("ompbuddy:backups:read", sessionId, id, workspace),
  restoreBackup: (workspace: string, sessionId: string, id: string) =>
    ipcRenderer.invoke("ompbuddy:backups:restore", workspace, sessionId, id),
  clearBackups: (sessionId?: string) => ipcRenderer.invoke("ompbuddy:backups:clear", sessionId),
  backupStats: () => ipcRenderer.invoke("ompbuddy:backups:stats"),
  backupPaths: (sessionId: string, scope: "session" | "lastTurn") =>
    ipcRenderer.invoke("ompbuddy:backups:paths", sessionId, scope),
  storageUsage: () => ipcRenderer.invoke("ompbuddy:storage:usage"),
  clearStorage: (id: string) => ipcRenderer.invoke("ompbuddy:storage:clear", id),
  gitChanges: (workspace: string) => ipcRenderer.invoke("ompbuddy:git:changes", workspace),
  gitFileDiff: (workspace: string, filePath: string, staged?: boolean) =>
    ipcRenderer.invoke("ompbuddy:git:file-diff", workspace, filePath, staged === true),
  gitStage: (workspace: string, paths: string[]) => ipcRenderer.invoke("ompbuddy:git:stage", workspace, paths),
  gitUnstage: (workspace: string, paths: string[]) => ipcRenderer.invoke("ompbuddy:git:unstage", workspace, paths),
  gitDiscard: (workspace: string, filePath: string) => ipcRenderer.invoke("ompbuddy:git:discard", workspace, filePath),
  gitRestore: (workspace: string, filePath: string) => ipcRenderer.invoke("ompbuddy:git:restore", workspace, filePath),
  gitDelete: (workspace: string, filePath: string) => ipcRenderer.invoke("ompbuddy:git:delete", workspace, filePath),
  gitCommit: (workspace: string, paths: string[], message: string) =>
    ipcRenderer.invoke("ompbuddy:git:commit", workspace, paths, message),
  gitPush: (workspace: string) => ipcRenderer.invoke("ompbuddy:git:push", workspace),
  terminalCreate: (workspace: string, cols: number, rows: number) =>
    ipcRenderer.invoke("ompbuddy:terminal:create", workspace, cols, rows),
  terminalWrite: (id: string, data: string) => ipcRenderer.invoke("ompbuddy:terminal:write", id, data),
  terminalResize: (id: string, cols: number, rows: number) =>
    ipcRenderer.invoke("ompbuddy:terminal:resize", id, cols, rows),
  terminalBuffer: (id: string) => ipcRenderer.invoke("ompbuddy:terminal:buffer", id),
  terminalKill: (id: string) => ipcRenderer.invoke("ompbuddy:terminal:kill", id),
  cliStart: (request: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:cli:start", request),
  cliWrite: (id: string, data: string) => ipcRenderer.invoke("ompbuddy:cli:write", id, data),
  cliResize: (id: string, cols: number, rows: number) =>
    ipcRenderer.invoke("ompbuddy:cli:resize", id, cols, rows),
  cliBuffer: (id: string) => ipcRenderer.invoke("ompbuddy:cli:buffer", id),
  cliClearBuffer: (id: string) => ipcRenderer.invoke("ompbuddy:cli:clear-buffer", id),
  cliStop: (id: string) => ipcRenderer.invoke("ompbuddy:cli:stop", id),
  browserClearData: () => ipcRenderer.invoke("ompbuddy:browser:clear-data"),
  browserFind: (webContentsId: number, text: string, options?: unknown) =>
    ipcRenderer.invoke("ompbuddy:browser:find", webContentsId, text, options),
  browserStopFind: (webContentsId: number) => ipcRenderer.invoke("ompbuddy:browser:stop-find", webContentsId),
  browserZoom: (webContentsId: number, factor: number) =>
    ipcRenderer.invoke("ompbuddy:browser:zoom", webContentsId, factor),
  browserCapture: (webContentsId: number) => ipcRenderer.invoke("ompbuddy:browser:capture", webContentsId),
  readClipboard: () => ipcRenderer.invoke("ompbuddy:clipboard:read"),
  setSessionStatus: (sessionId: string, status: string, reason?: string) =>
    ipcRenderer.invoke("ompbuddy:session-status:set", sessionId, status, reason),
  pickWorkspace: () => ipcRenderer.invoke("ompbuddy:workspaces:pick"),
  addWorkspace: () => ipcRenderer.invoke("ompbuddy:workspaces:add"),
  removeWorkspace: (folder: string) => ipcRenderer.invoke("ompbuddy:workspaces:remove", folder),
  createWorkspace: (name: string) => ipcRenderer.invoke("ompbuddy:workspaces:create", name),
  cloneWorkspace: (url: string) => ipcRenderer.invoke("ompbuddy:workspaces:clone", url),
  discardClonedWorkspace: (folder: string) => ipcRenderer.invoke("ompbuddy:workspaces:discard-clone", folder),
  setWorkspaceTrust: (workspace: string, trust: string) =>
    ipcRenderer.invoke("ompbuddy:workspaces:set-trust", workspace, trust),
  generateTaskDir: () => ipcRenderer.invoke("ompbuddy:workspaces:generate-task-dir"),
  discardTaskDir: (target: string) => ipcRenderer.invoke("ompbuddy:workspaces:discard-task-dir", target),
  pickFiles: () => ipcRenderer.invoke("ompbuddy:files:pick"),
  pickDirectory: () => ipcRenderer.invoke("ompbuddy:files:pick-directory"),
  listApprovalGrants: () => ipcRenderer.invoke("ompbuddy:security:grants:list"),
  clearApprovalGrants: () => ipcRenderer.invoke("ompbuddy:security:grants:clear"),
  captureScreenshot: () => ipcRenderer.invoke("ompbuddy:screenshot:capture"),
  listCapabilities: (workspace: string) => ipcRenderer.invoke("ompbuddy:capabilities:list", workspace),
  capabilityUsage: () => ipcRenderer.invoke("ompbuddy:capabilities:usage"),
  readCapabilityDetail: (workspace: string, kind: string, name: string) =>
    ipcRenderer.invoke("ompbuddy:capabilities:detail", workspace, kind, name),
  pickCapabilitySource: (mode: "folder" | "zip") => ipcRenderer.invoke("ompbuddy:capabilities:pick-source", mode),
  installCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:capabilities:install", input),
  saveCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:capabilities:save", input),
  toggleCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:capabilities:toggle", input),
  removeCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:capabilities:remove", input),
  testConnector: (workspace: string, name: string) => ipcRenderer.invoke("ompbuddy:capabilities:test", workspace, name),
  connectorTools: (connector: string) => ipcRenderer.invoke("ompbuddy:capabilities:tools", connector),
  getToolPolicy: () => ipcRenderer.invoke("ompbuddy:capabilities:tool-policy:get"),
  setToolPolicy: (connector: string, disabledRawTools: string[]) =>
    ipcRenderer.invoke("ompbuddy:capabilities:tool-policy:set", connector, disabledRawTools),
  syncCapabilityKernels: (activeWorkspace: string, mode: "reload" | "restart") =>
    ipcRenderer.invoke("ompbuddy:capabilities:sync-kernels", activeWorkspace, mode),
  commitSuggestion: (workspace?: string) => ipcRenderer.invoke("ompbuddy:commit:suggestion", workspace),
  autoresearchSnapshot: (workspace?: string, sessionFile?: string) =>
    ipcRenderer.invoke("ompbuddy:autoresearch:snapshot", workspace, sessionFile),
  pluginsSnapshot: (workspace?: string) => ipcRenderer.invoke("ompbuddy:plugins:snapshot", workspace),
  pluginAction: (workspace: string | undefined, action: Record<string, unknown>) =>
    ipcRenderer.invoke("ompbuddy:plugins:action", workspace, action),
  ensureKernel: (workspace: string) => ipcRenderer.invoke("ompbuddy:kernel:ensure", workspace),
  kernelCommand: (workspace: string, command: Record<string, unknown>) =>
    ipcRenderer.invoke("ompbuddy:kernel:command", workspace, command),
  uiResponse: (workspace: string, response: Record<string, unknown>) =>
    ipcRenderer.invoke("ompbuddy:kernel:ui-response", workspace, response),
  disposeKernel: (workspace?: string) => ipcRenderer.invoke("ompbuddy:kernel:dispose", workspace),
  openPath: (target: string) => ipcRenderer.invoke("ompbuddy:open-path", target),
  openExternal: (url: string) => ipcRenderer.invoke("ompbuddy:open-external", url),
  windowControl: (action: "minimize" | "toggle-maximize" | "close" | "quit") =>
    ipcRenderer.invoke("ompbuddy:window-control", action),
  setModalOpen: (open: boolean) => ipcRenderer.invoke("ompbuddy:modal-open", open),
  setAppearance: (theme: string) => ipcRenderer.invoke("ompbuddy:appearance:set", { theme }),
  editCommand: (command: string) => ipcRenderer.invoke("ompbuddy:edit-command", command),
  diagnostics: () => ipcRenderer.invoke("ompbuddy:diagnostics"),
  resourceMonitor: () => ipcRenderer.invoke("ompbuddy:resource-monitor"),
  writeClipboard: (text: string) => ipcRenderer.invoke("ompbuddy:clipboard:write", text),
  onFsChanged: (callback: (payload: { workspace: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string }) => callback(payload);
    ipcRenderer.on("ompbuddy:fs:changed", listener);
    return () => ipcRenderer.removeListener("ompbuddy:fs:changed", listener);
  },
  onTerminalData: (callback: (payload: { id: string; data: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { id: string; data: string }) => callback(payload);
    ipcRenderer.on("ompbuddy:terminal:data", listener);
    return () => ipcRenderer.removeListener("ompbuddy:terminal:data", listener);
  },
  onTerminalExit: (callback: (payload: { id: string; exitCode: number; signal?: number }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { id: string; exitCode: number; signal?: number }) =>
      callback(payload);
    ipcRenderer.on("ompbuddy:terminal:exit", listener);
    return () => ipcRenderer.removeListener("ompbuddy:terminal:exit", listener);
  },
  onCliData: (callback: (payload: { id: string; data: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { id: string; data: string }) => callback(payload);
    ipcRenderer.on("ompbuddy:cli:data", listener);
    return () => ipcRenderer.removeListener("ompbuddy:cli:data", listener);
  },
  onCliExit: (
    callback: (payload: { id: string; workspace: string; sessionId: string; exitCode: number | null; signal?: number }) => void,
  ) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id: string; workspace: string; sessionId: string; exitCode: number | null; signal?: number },
    ) => callback(payload);
    ipcRenderer.on("ompbuddy:cli:exit", listener);
    return () => ipcRenderer.removeListener("ompbuddy:cli:exit", listener);
  },
  onCliSessionFile: (callback: (payload: { id: string; workspace: string; sessionId: string; file: string }) => void) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id: string; workspace: string; sessionId: string; file: string },
    ) => callback(payload);
    ipcRenderer.on("ompbuddy:cli:session", listener);
    return () => ipcRenderer.removeListener("ompbuddy:cli:session", listener);
  },
  onCliFile: (callback: (payload: { id: string; workspace: string; sessionId: string; file: string }) => void) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id: string; workspace: string; sessionId: string; file: string },
    ) => callback(payload);
    ipcRenderer.on("ompbuddy:cli:file", listener);
    return () => ipcRenderer.removeListener("ompbuddy:cli:file", listener);
  },
  onBrowserOpenTab: (callback: (payload: { url: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { url: string }) => callback(payload);
    ipcRenderer.on("ompbuddy:browser:open-tab", listener);
    return () => ipcRenderer.removeListener("ompbuddy:browser:open-tab", listener);
  },
  onBrowserFindResult: (
    callback: (payload: {
      webContentsId: number;
      requestId: number;
      activeMatchOrdinal: number;
      matches: number;
      finalUpdate: boolean;
    }) => void,
  ) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { webContentsId: number; requestId: number; activeMatchOrdinal: number; matches: number; finalUpdate: boolean },
    ) => callback(payload);
    ipcRenderer.on("ompbuddy:browser:find-result", listener);
    return () => ipcRenderer.removeListener("ompbuddy:browser:find-result", listener);
  },
  onBrowserNotice: (callback: (payload: { kind: "download-blocked" | "info"; message: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { kind: "download-blocked" | "info"; message: string }) =>
      callback(payload);
    ipcRenderer.on("ompbuddy:browser:notice", listener);
    return () => ipcRenderer.removeListener("ompbuddy:browser:notice", listener);
  },
  onFrame: (callback: (payload: { workspace: string; frame: Record<string, unknown> }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; frame: Record<string, unknown> }) =>
      callback(payload);
    ipcRenderer.on("ompbuddy:frame", listener);
    return () => ipcRenderer.removeListener("ompbuddy:frame", listener);
  },
  onCapabilitiesChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("ompbuddy:capabilities:changed", listener);
    return () => ipcRenderer.removeListener("ompbuddy:capabilities:changed", listener);
  },
  onKernelExit: (callback: (payload: { workspace: string; code: number | null; signal: string | null }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; code: number | null; signal: string | null }) =>
      callback(payload);
    ipcRenderer.on("ompbuddy:kernel-exit", listener);
    return () => ipcRenderer.removeListener("ompbuddy:kernel-exit", listener);
  },
  listAutomations: () => ipcRenderer.invoke("ompbuddy:automations:list"),
  saveAutomation: (draft: Record<string, unknown>) => ipcRenderer.invoke("ompbuddy:automations:save", draft),
  deleteAutomation: (id: string) => ipcRenderer.invoke("ompbuddy:automations:delete", id),
  setAutomationStatus: (id: string, status: string) => ipcRenderer.invoke("ompbuddy:automations:set-status", id, status),
  runAutomationNow: (id: string) => ipcRenderer.invoke("ompbuddy:automations:run-now", id),
  cancelAutomationRun: (runId: string) => ipcRenderer.invoke("ompbuddy:automations:cancel-run", runId),
  automationUiResponse: (runId: string, response: Record<string, unknown>) =>
    ipcRenderer.invoke("ompbuddy:automations:ui-response", runId, response),
  onAutomationsChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("ompbuddy:automations:changed", listener);
    return () => ipcRenderer.removeListener("ompbuddy:automations:changed", listener);
  },
  onTrayNewTask: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("ompbuddy:tray:new-task", listener);
    return () => ipcRenderer.removeListener("ompbuddy:tray:new-task", listener);
  },
  onUpdateDownloadProgress: (callback: (payload: { received: number; total: number }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { received: number; total: number }) => callback(payload);
    ipcRenderer.on("ompbuddy:update:download-progress", listener);
    return () => ipcRenderer.removeListener("ompbuddy:update:download-progress", listener);
  },
  remoteStatus: () => ipcRenderer.invoke("ompbuddy:remote:status"),
  remoteSetEnabled: (enabled: boolean) => ipcRenderer.invoke("ompbuddy:remote:set-enabled", enabled),
  remoteSetConfig: (payload: { relayUrl?: string; registrationKey?: string }) =>
    ipcRenderer.invoke("ompbuddy:remote:set-config", payload),
  remoteCreatePairing: () => ipcRenderer.invoke("ompbuddy:remote:pairing:create"),
  remoteRevokeDevice: (deviceId: string) => ipcRenderer.invoke("ompbuddy:remote:devices:revoke", deviceId),
  remoteRegenerate: () => ipcRenderer.invoke("ompbuddy:remote:regenerate"),
  onRemoteChanged: (callback: (payload: Record<string, unknown>) => void) => {
    const listener = (_event: IpcRendererEvent, payload: Record<string, unknown>) => callback(payload);
    ipcRenderer.on("ompbuddy:remote:changed", listener);
    return () => ipcRenderer.removeListener("ompbuddy:remote:changed", listener);
  },
  onRemoteUiResolved: (callback: (payload: { workspace: string; requestId: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; requestId: string }) => callback(payload);
    ipcRenderer.on("ompbuddy:remote:ui-resolved", listener);
    return () => ipcRenderer.removeListener("ompbuddy:remote:ui-resolved", listener);
  },
  onRemoteSessionOpened: (callback: (payload: { workspace: string; session: Record<string, unknown> }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; session: Record<string, unknown> }) =>
      callback(payload);
    ipcRenderer.on("ompbuddy:remote:session-opened", listener);
    return () => ipcRenderer.removeListener("ompbuddy:remote:session-opened", listener);
  },
});
