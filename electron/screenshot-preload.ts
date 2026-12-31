import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";

type PushListener = (payload: unknown) => void;

contextBridge.exposeInMainWorld("pibuddyScreenshot", {
  ready: (displayId: number, protocolVersion: number) =>
    ipcRenderer.invoke("pibuddy:screenshot:overlay-ready", displayId, protocolVersion),
  input: (payload: unknown) => ipcRenderer.send("pibuddy:screenshot:overlay-input", payload),
  onPush: (callback: PushListener) => {
    const listener = (_event: IpcRendererEvent, payload: unknown) => callback(payload);
    ipcRenderer.on("pibuddy:screenshot:overlay-push", listener);
    return () => ipcRenderer.removeListener("pibuddy:screenshot:overlay-push", listener);
  },
});
