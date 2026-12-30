import { MessageSquare, SquareTerminal } from "lucide-react";
import type { SessionMode } from "../types";

interface ModeToggleProps {
  mode: SessionMode;
  disabled?: boolean;
  onChange: (mode: SessionMode) => void;
}

export function ModeToggle({ mode, disabled, onChange }: ModeToggleProps) {
  return (
    <div className="mode-toggle" role="group" aria-label="会话模式">
      <button
        type="button"
        className={`mode-toggle-btn ${mode === "chat" ? "is-active" : ""}`}
        aria-pressed={mode === "chat"}
        title="对话模式：结构化聊天界面"
        disabled={disabled}
        onClick={() => onChange("chat")}
      >
        <MessageSquare size={13} />
        <span>对话</span>
      </button>
      <button
        type="button"
        className={`mode-toggle-btn ${mode === "cli" ? "is-active" : ""}`}
        aria-pressed={mode === "cli"}
        title="CLI 模式：内嵌 omp 终端界面"
        disabled={disabled}
        onClick={() => onChange("cli")}
      >
        <SquareTerminal size={13} />
        <span>CLI</span>
      </button>
    </div>
  );
}
