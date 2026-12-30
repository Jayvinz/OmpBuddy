import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

contextBridge.exposeInMainWorld("pibuddy", {
  appInfo: () => ipcRenderer.invoke("pibuddy:app-info"),
  getSettings: () => ipcRenderer.invoke("pibuddy:settings:get"),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:settings:save", patch),
  runOmpModels: (request: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:omp-models:run", request),
  getDefaultModel: (workspace?: string) => ipcRenderer.invoke("pibuddy:models:default:get", workspace),
  setDefaultModel: (workspace: string | undefined, selector: string | null) =>
    ipcRenderer.invoke("pibuddy:models:default:set", workspace, selector),
  listOmpSettings: (workspace: string) => ipcRenderer.invoke("pibuddy:omp-settings:list", workspace),
  applyOmpSettings: (workspace: string, changes: Record<string, unknown>[]) =>
    ipcRenderer.invoke("pibuddy:omp-settings:apply", workspace, changes),
  listSessions: () => ipcRenderer.invoke("pibuddy:sessions:list"),
  renameSession: (file: string, title: string) => ipcRenderer.invoke("pibuddy:sessions:rename", file, title),
  deleteSession: (file: string) => ipcRenderer.invoke("pibuddy:sessions:delete", file),
  getSessionSubagents: (file: string) => ipcRenderer.invoke("pibuddy:sessions:subagents", file),
  getSessionSubagentMessages: (file: string) => ipcRenderer.invoke("pibuddy:sessions:subagent-messages", file),
  setSessionWorktree: (meta: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:sessions:set-worktree", meta),
  setSessionGroup: (sessionId: string, groupCwd: string | null) =>
    ipcRenderer.invoke("pibuddy:sessions:set-group", sessionId, groupCwd),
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
  setSessionStatus: (sessionId: string, status: string, reason?: string) =>
    ipcRenderer.invoke("pibuddy:session-status:set", sessionId, status, reason),
  addWorkspace: () => ipcRenderer.invoke("pibuddy:workspaces:add"),
  removeWorkspace: (folder: string) => ipcRenderer.invoke("pibuddy:workspaces:remove", folder),
  createWorkspace: (name: string) => ipcRenderer.invoke("pibuddy:workspaces:create", name),
  pickFiles: () => ipcRenderer.invoke("pibuddy:files:pick"),
  captureScreen: () => ipcRenderer.invoke("pibuddy:capture-screen"),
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
  editCommand: (command: string) => ipcRenderer.invoke("pibuddy:edit-command", command),
  diagnostics: () => ipcRenderer.invoke("pibuddy:diagnostics"),
  resourceMonitor: () => ipcRenderer.invoke("pibuddy:resource-monitor"),
  writeClipboard: (text: string) => ipcRenderer.invoke("pibuddy:clipboard:write", text),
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
});
