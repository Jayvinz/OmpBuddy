import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

const initialTheme = ipcRenderer.sendSync("pibuddy:initial-theme") as string;

contextBridge.exposeInMainWorld("pibuddy", {
  initialTheme,
  appInfo: () => ipcRenderer.invoke("pibuddy:app-info"),
  checkForUpdates: () => ipcRenderer.invoke("pibuddy:update:check"),
  downloadUpdate: (url: string, name: string) => ipcRenderer.invoke("pibuddy:update:download", url, name),
  cancelUpdateDownload: () => ipcRenderer.invoke("pibuddy:update:cancel"),
  getSettings: () => ipcRenderer.invoke("pibuddy:settings:get"),
  validateSettings: (patch?: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:settings:validate", patch),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:settings:save", patch),
  setupGetState: () => ipcRenderer.invoke("pibuddy:setup:get-state"),
  setupMarkComplete: () => ipcRenderer.invoke("pibuddy:setup:mark-complete"),
  setupMarkSkipped: (skipAll?: boolean) => ipcRenderer.invoke("pibuddy:setup:mark-skipped", skipAll),
  setupReset: () => ipcRenderer.invoke("pibuddy:setup:reset"),
  runOmpModels: (request: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:omp-models:run", request),
  ompProvidersCatalog: (refresh?: boolean) => ipcRenderer.invoke("pibuddy:omp-providers:catalog", refresh),
  modelHealthGet: () => ipcRenderer.invoke("pibuddy:model-health:get"),
  modelHealthClear: (providerId: string) => ipcRenderer.invoke("pibuddy:model-health:clear", providerId),
  modelsRender: (payload: { providers?: unknown; providerIcons?: unknown; fallbackImageCountBudget?: unknown }) =>
    ipcRenderer.invoke("pibuddy:models:render", payload),
  modelsImportYml: (text: string) => ipcRenderer.invoke("pibuddy:models:import-yml", text),
  modelsBackupsList: () => ipcRenderer.invoke("pibuddy:models:backups:list"),
  modelsBackupsRestore: (name: string) => ipcRenderer.invoke("pibuddy:models:backups:restore", name),
  modelsProbeChat: (payload: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:models:probe-chat", payload),
  modelsExportFile: (payload: { filename?: string; content?: string }) =>
    ipcRenderer.invoke("pibuddy:models:export-file", payload),
  modelsSecurityInfo: () => ipcRenderer.invoke("pibuddy:models:security-info"),
  runtimeBusy: () => ipcRenderer.invoke("pibuddy:runtime:busy"),
  ompAuthLoginProviders: (workspace: string) => ipcRenderer.invoke("pibuddy:omp-auth:login-providers", workspace),
  ompAuthLogin: (workspace: string, providerId: string) => ipcRenderer.invoke("pibuddy:omp-auth:login", workspace, providerId),
  ompAuthLogoutAccounts: (workspace: string, providerId: string) =>
    ipcRenderer.invoke("pibuddy:omp-auth:logout-accounts", workspace, providerId),
  ompAuthLogout: (workspace: string, providerId: string, credentialId: number) =>
    ipcRenderer.invoke("pibuddy:omp-auth:logout", workspace, providerId, credentialId),
  ompAuthTerminalLogin: (workspace: string, providerId: string) =>
    ipcRenderer.invoke("pibuddy:omp-auth:terminal-login", workspace, providerId),
  ompAuthTerminalInput: (providerId: string, data: string) =>
    ipcRenderer.invoke("pibuddy:omp-auth:terminal-input", providerId, data),
  ompAuthTerminalResize: (providerId: string, cols: number, rows: number) =>
    ipcRenderer.invoke("pibuddy:omp-auth:terminal-resize", providerId, cols, rows),
  ompAuthTerminalClose: (providerId: string) => ipcRenderer.invoke("pibuddy:omp-auth:terminal-close", providerId),
  onAuthTerminalData: (callback: (payload: { providerId: string; chunk: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { providerId: string; chunk: string }) => callback(payload);
    ipcRenderer.on("pibuddy:omp-auth:terminal-data", listener);
    return () => ipcRenderer.removeListener("pibuddy:omp-auth:terminal-data", listener);
  },
  onAuthTerminalExit: (callback: (payload: { providerId: string; exitCode: number }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { providerId: string; exitCode: number }) => callback(payload);
    ipcRenderer.on("pibuddy:omp-auth:terminal-exit", listener);
    return () => ipcRenderer.removeListener("pibuddy:omp-auth:terminal-exit", listener);
  },
  getDefaultModel: (workspace?: string) => ipcRenderer.invoke("pibuddy:models:default:get", workspace),
  setDefaultModel: (workspace: string | undefined, selector: string | null) =>
    ipcRenderer.invoke("pibuddy:models:default:set", workspace, selector),
  listOmpSettings: (workspace: string) => ipcRenderer.invoke("pibuddy:omp-settings:list", workspace),
  applyOmpSettings: (workspace: string, changes: Record<string, unknown>[]) =>
    ipcRenderer.invoke("pibuddy:omp-settings:apply", workspace, changes),
  validateOmpSettings: (workspace: string, changes: Record<string, unknown>[]) =>
    ipcRenderer.invoke("pibuddy:omp-settings:validate", workspace, changes),
  listSessions: () => ipcRenderer.invoke("pibuddy:sessions:list"),
  searchQuery: (request: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:search:query", request),
  searchRecent: () => ipcRenderer.invoke("pibuddy:search:recent"),
  searchTrackVisit: (visit: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:search:track-visit", visit),
  searchClearRecent: () => ipcRenderer.invoke("pibuddy:search:clear-recent"),
  renameSession: (file: string, title: string) => ipcRenderer.invoke("pibuddy:sessions:rename", file, title),
  updateSessionTitleSlot: (file: string, title: string) =>
    ipcRenderer.invoke("pibuddy:sessions:set-title-slot", file, title),
  deleteSession: (file: string) => ipcRenderer.invoke("pibuddy:sessions:delete", file),
  getSessionSubagents: (file: string) => ipcRenderer.invoke("pibuddy:sessions:subagents", file),
  getSessionSubagentMessages: (file: string) => ipcRenderer.invoke("pibuddy:sessions:subagent-messages", file),
  setSessionWorktree: (meta: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:sessions:set-worktree", meta),
  setSessionGroup: (sessionId: string, groupCwd: string | null) =>
    ipcRenderer.invoke("pibuddy:sessions:set-group", sessionId, groupCwd),
  setSessionMode: (sessionId: string, mode: string) =>
    ipcRenderer.invoke("pibuddy:sessions:set-mode", sessionId, mode),
  gitInfo: (workspace: string) => ipcRenderer.invoke("pibuddy:git:info", workspace),
  gitFetchBranches: (workspace: string) => ipcRenderer.invoke("pibuddy:git:fetch", workspace),
  gitDirtyInfo: (workspace: string) => ipcRenderer.invoke("pibuddy:git:dirty-info", workspace),
  gitCheckout: (workspace: string, branchName: string, branchType: "local" | "remote", action?: unknown) =>
    ipcRenderer.invoke("pibuddy:git:checkout", workspace, branchName, branchType, action),
  gitCreateWorktree: (workspace: string, baseRef: string) =>
    ipcRenderer.invoke("pibuddy:git:create-worktree", workspace, baseRef),
  gitRemoveWorktree: (workspace: string, worktreePath: string, branch: string) =>
    ipcRenderer.invoke("pibuddy:git:remove-worktree", workspace, worktreePath, branch),
  gitPreviewWorktreeCleanup: (workspace: string, criteria: unknown) =>
    ipcRenderer.invoke("pibuddy:git:preview-worktree-cleanup", workspace, criteria),
  gitCleanupWorktrees: (workspace: string, criteria: unknown, selectedPaths: string[]) =>
    ipcRenderer.invoke("pibuddy:git:cleanup-worktrees", workspace, criteria, selectedPaths),
  fsList: (workspace: string, relPath: string) => ipcRenderer.invoke("pibuddy:fs:list", workspace, relPath),
  fsRead: (workspace: string, relPath: string) => ipcRenderer.invoke("pibuddy:fs:read", workspace, relPath),
  fsReveal: (workspace: string, relPath: string) => ipcRenderer.invoke("pibuddy:fs:reveal", workspace, relPath),
  fsWatchStart: (workspace: string) => ipcRenderer.invoke("pibuddy:fs:watch-start", workspace),
  fsWatchStop: (workspace: string) => ipcRenderer.invoke("pibuddy:fs:watch-stop", workspace),
  gitChanges: (workspace: string) => ipcRenderer.invoke("pibuddy:git:changes", workspace),
  gitFileDiff: (workspace: string, filePath: string, staged?: boolean) =>
    ipcRenderer.invoke("pibuddy:git:file-diff", workspace, filePath, staged === true),
  gitStage: (workspace: string, paths: string[]) => ipcRenderer.invoke("pibuddy:git:stage", workspace, paths),
  gitUnstage: (workspace: string, paths: string[]) => ipcRenderer.invoke("pibuddy:git:unstage", workspace, paths),
  gitDiscard: (workspace: string, filePath: string) => ipcRenderer.invoke("pibuddy:git:discard", workspace, filePath),
  gitRestore: (workspace: string, filePath: string) => ipcRenderer.invoke("pibuddy:git:restore", workspace, filePath),
  gitDelete: (workspace: string, filePath: string) => ipcRenderer.invoke("pibuddy:git:delete", workspace, filePath),
  gitCommit: (workspace: string, paths: string[], message: string) =>
    ipcRenderer.invoke("pibuddy:git:commit", workspace, paths, message),
  gitPush: (workspace: string) => ipcRenderer.invoke("pibuddy:git:push", workspace),
  terminalCreate: (workspace: string, cols: number, rows: number) =>
    ipcRenderer.invoke("pibuddy:terminal:create", workspace, cols, rows),
  terminalWrite: (id: string, data: string) => ipcRenderer.invoke("pibuddy:terminal:write", id, data),
  terminalResize: (id: string, cols: number, rows: number) =>
    ipcRenderer.invoke("pibuddy:terminal:resize", id, cols, rows),
  terminalBuffer: (id: string) => ipcRenderer.invoke("pibuddy:terminal:buffer", id),
  terminalKill: (id: string) => ipcRenderer.invoke("pibuddy:terminal:kill", id),
  cliStart: (request: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:cli:start", request),
  cliWrite: (id: string, data: string) => ipcRenderer.invoke("pibuddy:cli:write", id, data),
  cliResize: (id: string, cols: number, rows: number) =>
    ipcRenderer.invoke("pibuddy:cli:resize", id, cols, rows),
  cliBuffer: (id: string) => ipcRenderer.invoke("pibuddy:cli:buffer", id),
  cliClearBuffer: (id: string) => ipcRenderer.invoke("pibuddy:cli:clear-buffer", id),
  cliStop: (id: string) => ipcRenderer.invoke("pibuddy:cli:stop", id),
  browserClearData: () => ipcRenderer.invoke("pibuddy:browser:clear-data"),
  browserFind: (webContentsId: number, text: string, options?: unknown) =>
    ipcRenderer.invoke("pibuddy:browser:find", webContentsId, text, options),
  browserStopFind: (webContentsId: number) => ipcRenderer.invoke("pibuddy:browser:stop-find", webContentsId),
  browserZoom: (webContentsId: number, factor: number) =>
    ipcRenderer.invoke("pibuddy:browser:zoom", webContentsId, factor),
  browserCapture: (webContentsId: number) => ipcRenderer.invoke("pibuddy:browser:capture", webContentsId),
  readClipboard: () => ipcRenderer.invoke("pibuddy:clipboard:read"),
  setSessionStatus: (sessionId: string, status: string, reason?: string) =>
    ipcRenderer.invoke("pibuddy:session-status:set", sessionId, status, reason),
  pickWorkspace: () => ipcRenderer.invoke("pibuddy:workspaces:pick"),
  addWorkspace: () => ipcRenderer.invoke("pibuddy:workspaces:add"),
  removeWorkspace: (folder: string) => ipcRenderer.invoke("pibuddy:workspaces:remove", folder),
  createWorkspace: (name: string) => ipcRenderer.invoke("pibuddy:workspaces:create", name),
  generateTaskDir: () => ipcRenderer.invoke("pibuddy:workspaces:generate-task-dir"),
  discardTaskDir: (target: string) => ipcRenderer.invoke("pibuddy:workspaces:discard-task-dir", target),
  pickFiles: () => ipcRenderer.invoke("pibuddy:files:pick"),
  captureScreenshot: () => ipcRenderer.invoke("pibuddy:screenshot:capture"),
  listCapabilities: (workspace: string) => ipcRenderer.invoke("pibuddy:capabilities:list", workspace),
  readCapabilityDetail: (workspace: string, kind: string, name: string) =>
    ipcRenderer.invoke("pibuddy:capabilities:detail", workspace, kind, name),
  pickCapabilitySource: (mode: "folder" | "zip") => ipcRenderer.invoke("pibuddy:capabilities:pick-source", mode),
  installCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:capabilities:install", input),
  saveCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:capabilities:save", input),
  toggleCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:capabilities:toggle", input),
  removeCapability: (input: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:capabilities:remove", input),
  testConnector: (workspace: string, name: string) => ipcRenderer.invoke("pibuddy:capabilities:test", workspace, name),
  syncCapabilityKernels: (activeWorkspace: string, mode: "reload" | "restart") =>
    ipcRenderer.invoke("pibuddy:capabilities:sync-kernels", activeWorkspace, mode),
  commitSuggestion: (workspace?: string) => ipcRenderer.invoke("pibuddy:commit:suggestion", workspace),
  autoresearchSnapshot: (workspace?: string, sessionFile?: string) =>
    ipcRenderer.invoke("pibuddy:autoresearch:snapshot", workspace, sessionFile),
  pluginsSnapshot: (workspace?: string) => ipcRenderer.invoke("pibuddy:plugins:snapshot", workspace),
  pluginAction: (workspace: string | undefined, action: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:plugins:action", workspace, action),
  ensureKernel: (workspace: string) => ipcRenderer.invoke("pibuddy:kernel:ensure", workspace),
  kernelCommand: (workspace: string, command: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:kernel:command", workspace, command),
  uiResponse: (workspace: string, response: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:kernel:ui-response", workspace, response),
  disposeKernel: (workspace?: string) => ipcRenderer.invoke("pibuddy:kernel:dispose", workspace),
  openPath: (target: string) => ipcRenderer.invoke("pibuddy:open-path", target),
  openExternal: (url: string) => ipcRenderer.invoke("pibuddy:open-external", url),
  windowControl: (action: "minimize" | "toggle-maximize" | "close" | "quit") =>
    ipcRenderer.invoke("pibuddy:window-control", action),
  setModalOpen: (open: boolean) => ipcRenderer.invoke("pibuddy:modal-open", open),
  setAppearance: (theme: string) => ipcRenderer.invoke("pibuddy:appearance:set", { theme }),
  editCommand: (command: string) => ipcRenderer.invoke("pibuddy:edit-command", command),
  diagnostics: () => ipcRenderer.invoke("pibuddy:diagnostics"),
  resourceMonitor: () => ipcRenderer.invoke("pibuddy:resource-monitor"),
  writeClipboard: (text: string) => ipcRenderer.invoke("pibuddy:clipboard:write", text),
  onFsChanged: (callback: (payload: { workspace: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string }) => callback(payload);
    ipcRenderer.on("pibuddy:fs:changed", listener);
    return () => ipcRenderer.removeListener("pibuddy:fs:changed", listener);
  },
  onTerminalData: (callback: (payload: { id: string; data: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { id: string; data: string }) => callback(payload);
    ipcRenderer.on("pibuddy:terminal:data", listener);
    return () => ipcRenderer.removeListener("pibuddy:terminal:data", listener);
  },
  onTerminalExit: (callback: (payload: { id: string; exitCode: number; signal?: number }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { id: string; exitCode: number; signal?: number }) =>
      callback(payload);
    ipcRenderer.on("pibuddy:terminal:exit", listener);
    return () => ipcRenderer.removeListener("pibuddy:terminal:exit", listener);
  },
  onCliData: (callback: (payload: { id: string; data: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { id: string; data: string }) => callback(payload);
    ipcRenderer.on("pibuddy:cli:data", listener);
    return () => ipcRenderer.removeListener("pibuddy:cli:data", listener);
  },
  onCliExit: (
    callback: (payload: { id: string; workspace: string; sessionId: string; exitCode: number | null; signal?: number }) => void,
  ) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id: string; workspace: string; sessionId: string; exitCode: number | null; signal?: number },
    ) => callback(payload);
    ipcRenderer.on("pibuddy:cli:exit", listener);
    return () => ipcRenderer.removeListener("pibuddy:cli:exit", listener);
  },
  onCliSessionFile: (callback: (payload: { id: string; workspace: string; sessionId: string; file: string }) => void) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id: string; workspace: string; sessionId: string; file: string },
    ) => callback(payload);
    ipcRenderer.on("pibuddy:cli:session", listener);
    return () => ipcRenderer.removeListener("pibuddy:cli:session", listener);
  },
  onCliFile: (callback: (payload: { id: string; workspace: string; sessionId: string; file: string }) => void) => {
    const listener = (
      _event: IpcRendererEvent,
      payload: { id: string; workspace: string; sessionId: string; file: string },
    ) => callback(payload);
    ipcRenderer.on("pibuddy:cli:file", listener);
    return () => ipcRenderer.removeListener("pibuddy:cli:file", listener);
  },
  onBrowserOpenTab: (callback: (payload: { url: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { url: string }) => callback(payload);
    ipcRenderer.on("pibuddy:browser:open-tab", listener);
    return () => ipcRenderer.removeListener("pibuddy:browser:open-tab", listener);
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
    ipcRenderer.on("pibuddy:browser:find-result", listener);
    return () => ipcRenderer.removeListener("pibuddy:browser:find-result", listener);
  },
  onBrowserNotice: (callback: (payload: { kind: "download-blocked" | "info"; message: string }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { kind: "download-blocked" | "info"; message: string }) =>
      callback(payload);
    ipcRenderer.on("pibuddy:browser:notice", listener);
    return () => ipcRenderer.removeListener("pibuddy:browser:notice", listener);
  },
  onFrame: (callback: (payload: { workspace: string; frame: Record<string, unknown> }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; frame: Record<string, unknown> }) =>
      callback(payload);
    ipcRenderer.on("pibuddy:frame", listener);
    return () => ipcRenderer.removeListener("pibuddy:frame", listener);
  },
  onCapabilitiesChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("pibuddy:capabilities:changed", listener);
    return () => ipcRenderer.removeListener("pibuddy:capabilities:changed", listener);
  },
  onKernelExit: (callback: (payload: { workspace: string; code: number | null; signal: string | null }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; code: number | null; signal: string | null }) =>
      callback(payload);
    ipcRenderer.on("pibuddy:kernel-exit", listener);
    return () => ipcRenderer.removeListener("pibuddy:kernel-exit", listener);
  },
  listAutomations: () => ipcRenderer.invoke("pibuddy:automations:list"),
  saveAutomation: (draft: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:automations:save", draft),
  deleteAutomation: (id: string) => ipcRenderer.invoke("pibuddy:automations:delete", id),
  setAutomationStatus: (id: string, status: string) => ipcRenderer.invoke("pibuddy:automations:set-status", id, status),
  runAutomationNow: (id: string) => ipcRenderer.invoke("pibuddy:automations:run-now", id),
  cancelAutomationRun: (runId: string) => ipcRenderer.invoke("pibuddy:automations:cancel-run", runId),
  automationUiResponse: (runId: string, response: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:automations:ui-response", runId, response),
  onAutomationsChanged: (callback: () => void) => {
    const listener = () => callback();
    ipcRenderer.on("pibuddy:automations:changed", listener);
    return () => ipcRenderer.removeListener("pibuddy:automations:changed", listener);
  },
  onUpdateDownloadProgress: (callback: (payload: { received: number; total: number }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { received: number; total: number }) => callback(payload);
    ipcRenderer.on("pibuddy:update:download-progress", listener);
    return () => ipcRenderer.removeListener("pibuddy:update:download-progress", listener);
  },
});
