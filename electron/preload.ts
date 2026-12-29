import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

contextBridge.exposeInMainWorld("pibuddy", {
  appInfo: () => ipcRenderer.invoke("pibuddy:app-info"),
  getSettings: () => ipcRenderer.invoke("pibuddy:settings:get"),
  saveSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke("pibuddy:settings:save", patch),
  listOmpSettings: (workspace: string) => ipcRenderer.invoke("pibuddy:omp-settings:list", workspace),
  applyOmpSettings: (workspace: string, changes: Record<string, unknown>[]) =>
    ipcRenderer.invoke("pibuddy:omp-settings:apply", workspace, changes),
  listSessions: () => ipcRenderer.invoke("pibuddy:sessions:list"),
  addWorkspace: () => ipcRenderer.invoke("pibuddy:workspaces:add"),
  removeWorkspace: (folder: string) => ipcRenderer.invoke("pibuddy:workspaces:remove", folder),
  createWorkspace: (name: string) => ipcRenderer.invoke("pibuddy:workspaces:create", name),
  pickImages: () => ipcRenderer.invoke("pibuddy:pick-images"),
  pickFiles: () => ipcRenderer.invoke("pibuddy:files:pick"),
  captureScreen: () => ipcRenderer.invoke("pibuddy:capture-screen"),
  getAgentAssets: () => ipcRenderer.invoke("pibuddy:agent-assets"),
  openAgentSubdir: (kind: "skills" | "agents") => ipcRenderer.invoke("pibuddy:agent-subdir:open", kind),
  ensureKernel: (workspace: string) => ipcRenderer.invoke("pibuddy:kernel:ensure", workspace),
  kernelCommand: (workspace: string, command: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:kernel:command", workspace, command),
  uiResponse: (workspace: string, response: Record<string, unknown>) =>
    ipcRenderer.invoke("pibuddy:kernel:ui-response", workspace, response),
  disposeKernel: (workspace?: string) => ipcRenderer.invoke("pibuddy:kernel:dispose", workspace),
  openPath: (target: string) => ipcRenderer.invoke("pibuddy:open-path", target),
  openExternal: (url: string) => ipcRenderer.invoke("pibuddy:open-external", url),
  windowControl: (action: "minimize" | "toggle-maximize" | "close") =>
    ipcRenderer.invoke("pibuddy:window-control", action),
  onFrame: (callback: (payload: { workspace: string; frame: Record<string, unknown> }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; frame: Record<string, unknown> }) =>
      callback(payload);
    ipcRenderer.on("pibuddy:frame", listener);
    return () => ipcRenderer.removeListener("pibuddy:frame", listener);
  },
  onKernelExit: (callback: (payload: { workspace: string; code: number | null; signal: string | null }) => void) => {
    const listener = (_event: IpcRendererEvent, payload: { workspace: string; code: number | null; signal: string | null }) =>
      callback(payload);
    ipcRenderer.on("pibuddy:kernel-exit", listener);
    return () => ipcRenderer.removeListener("pibuddy:kernel-exit", listener);
  },
});
