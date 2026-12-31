import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Editor } from "./Editor";
import type { OverlayPushMessage, OverlaySnapshot } from "./types";
import "./editor.css";

const displayId = Number(new URLSearchParams(window.location.search).get("display") ?? "");
const rootElement = document.getElementById("screenshot-root");

function ScreenshotApp() {
  const [snapshot, setSnapshot] = useState<OverlaySnapshot | null>(null);

  useEffect(() => {
    const api = window.pibuddyScreenshot;
    if (!api || !Number.isFinite(displayId)) return;
    const off = api.onPush((message: OverlayPushMessage) => {
      if (!message || typeof message !== "object") return;
      if (message.type === "session") {
        setSnapshot(message.snapshot);
      } else if (message.type === "windows") {
        setSnapshot((prev) =>
          prev ? { ...prev, windows: message.windows, windowsReady: true } : prev,
        );
      }
    });
    void api.ready(displayId, 1).catch(() => undefined);
    return off;
  }, []);

  if (!snapshot || !Number.isFinite(displayId)) return null;
  return <Editor snapshot={snapshot} displayId={displayId} />;
}

if (rootElement) {
  createRoot(rootElement).render(<ScreenshotApp />);
}
