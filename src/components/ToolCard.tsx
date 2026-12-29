import { useState } from "react";
import {
  AlertCircle,
  Bot,
  BookOpen,
  ChevronDown,
  FileCode2,
  FilePen,
  FolderOpen,
  FolderSearch,
  Globe,
  ListTodo,
  Loader2,
  MessageCircleQuestion,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";
import type { ToolCallBlock, ToolRunState } from "../types";
import { describeToolCall, isRecord, resultText } from "../lib/messages";

interface ToolCardProps {
  call: ToolCallBlock;
  run?: ToolRunState;
  result?: { text: string; isError: boolean };
}

function toolIcon(name: string) {
  switch (name) {
    case "read":
      return <BookOpen size={14} />;
    case "write":
      return <FilePen size={14} />;
    case "edit":
    case "apply_patch":
      return <FileCode2 size={14} />;
    case "bash":
      return <Terminal size={14} />;
    case "grep":
      return <Search size={14} />;
    case "glob":
    case "find":
      return <FolderSearch size={14} />;
    case "ls":
      return <FolderOpen size={14} />;
    case "todo":
      return <ListTodo size={14} />;
    case "web_search":
    case "web_fetch":
      return <Globe size={14} />;
    case "task":
      return <Bot size={14} />;
    case "ask":
      return <MessageCircleQuestion size={14} />;
    default:
      return <Wrench size={14} />;
  }
}

export function ToolCard({ call, run, result }: ToolCardProps) {
  const [open, setOpen] = useState(false);
  const args = call.arguments;
  const { label, detail } = describeToolCall(call.name, args);
  const status = run?.status ?? (result?.isError ? "error" : "done");
  const output = result?.text || resultText(run?.result) || resultText(run?.partialResult);
  const argsObj = isRecord(args) ? args : {};

  const command = typeof argsObj.command === "string" ? argsObj.command : "";
  const argsText =
    call.name === "bash" && command
      ? command
      : Object.keys(argsObj).length > 0
        ? JSON.stringify(argsObj, null, 2)
        : "";

  return (
    <div className={`tool-card tool-${status} ${open ? "is-open" : ""}`}>
      <button type="button" className="tool-head" onClick={() => setOpen((v) => !v)}>
        <span className="tool-icon">{toolIcon(call.name)}</span>
        <span className="tool-label">{label}</span>
        {detail && <span className="tool-detail">{detail}</span>}
        {status === "running" && (
          <span className="tool-status">
            <Loader2 size={13} className="spin" />
          </span>
        )}
        {status === "error" && (
          <span className="tool-status">
            <AlertCircle size={13} />
          </span>
        )}
        <span className="tool-arrow">
          <ChevronDown size={12} />
        </span>
      </button>
      {open && (
        <div className="tool-body">
          {argsText && (
            <div className="tool-section">
              <div className="tool-section-label">{call.name === "bash" ? "命令" : "参数"}</div>
              <pre className="tool-pre">{argsText}</pre>
            </div>
          )}
          {output && (
            <div className="tool-section">
              <div className="tool-section-label">{result?.isError ? "错误输出" : "输出"}</div>
              <pre className={`tool-pre ${result?.isError ? "is-error" : ""}`}>{output}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
