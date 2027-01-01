import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

type PushListener = (payload: unknown) => void;

contextBridge.exposeInMainWorld("ompbuddyScreenshot", {
  ready: (displayId: number, protocolVersion: number) =>
    ipcRenderer.invoke("ompbuddy:screenshot:overlay-ready", displayId, protocolVersion),
  input: (payload: unknown) => ipcRenderer.send("ompbuddy:screenshot:overlay-input", payload),
  onPush: (callback: PushListener) => {
    const listener = (_event: IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("ompbuddy:screenshot:overlay-push", listener);
    return () => ipcRenderer.removeListener("ompbuddy:screenshot:overlay-push", listener);
  },
});
