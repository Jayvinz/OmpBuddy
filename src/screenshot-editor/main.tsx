import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Editor } from "./Editor";
import type { OverlayPushMessage, OverlaySnapshot } from "./types";
import { setLanguage } from "../lib/i18n";
import { resolveLanguage } from "../lib/locale";
import "../styles/rtl.css";
import "./editor.css";

const params = new URLSearchParams(window.location.search);
const displayId = Number(params.get("display") ?? "");
setLanguage(resolveLanguage(undefined, params.get("lang") ?? navigator.language));
const rootElement = document.getElementById("screenshot-root");

function ScreenshotApp() {
  const [snapshot, setSnapshot] = useState<OverlaySnapshot | null>(null);

  useEffect(() => {
    const api = window.ompbuddyScreenshot;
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
