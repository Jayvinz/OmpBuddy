import { useState } from "react";
import {
  AlertCircle,
  Bot,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileCode2,
  FilePen,
  FolderOpen,
  FolderSearch,
  GitMerge,
  Globe,
  ListTodo,
  Loader2,
  MessageCircleQuestion,
  Search,
  Terminal,
  Wrench,
  XCircle,
} from "lucide-react";
import type { Toast, ToolCallBlock, ToolRunState } from "../types";
import { describeToolCall, isRecord, resultText } from "../lib/messages";
import { parseAstEditResult, parseConflictBlocks, parseConflictSummary, type EditResolution } from "../lib/editReview";
import { InternalUrlText } from "./InternalUrl";
import { ReviewFindingsCard } from "./ReviewFindingsCard";
import { parseReviewVerdict } from "../lib/reviewCommit";
import { t } from "../lib/i18n";

interface ToolCardProps {
  call: ToolCallBlock;
  run?: ToolRunState;
  result?: { text: string; isError: boolean; details?: unknown };
  editResolution?: EditResolution;
  resolvingEdit?: boolean;
  canResolveEdit?: boolean;
  onResolveEdit?: (toolCallId: string, action: "apply" | "discard") => Promise<void> | void;
  resolvedConflictIds?: ReadonlySet<number>;
  onOpenInternalUrl?: (url: string) => boolean;
  onToast?: (kind: Toast["kind"], message: string, title?: string) => void;
}

const AST_EDIT_STATE_LABELS: Record<string, string> = {
  pending: t("待接受"),
  applied: t("已应用"),
  discarded: t("已拒绝"),
  noop: t("无变更"),
  error: t("失败"),
};

function toolIcon(name: string) {
  switch (name) {
    case "read":
      return <BookOpen size={14} />;
    case "write":
      return <FilePen size={14} />;
    case "edit":
    case "apply_patch":
    case "ast_edit":
      return <FileCode2 size={14} />;
    case "resolve":
      return <CheckCircle2 size={14} />;
    case "reject":
      return <XCircle size={14} />;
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

export function ToolCard({
  call,
  run,
  result,
  editResolution,
  resolvingEdit = false,
  canResolveEdit = false,
  onResolveEdit,
  resolvedConflictIds,
  onOpenInternalUrl,
  onToast,
}: ToolCardProps) {
  const [open, setOpen] = useState(false);
  const args = call.arguments;
  const { label, detail } = describeToolCall(call.name, args);
  const status = run?.status ?? (result?.isError ? "error" : "done");
  const output = result?.text || resultText(run?.result) || resultText(run?.partialResult);
  const argsObj = isRecord(args) ? args : {};

  const liveDetails = isRecord(run?.result) && "details" in run.result ? run.result.details : undefined;
  const details = result?.details ?? liveDetails;
  const astSummary = call.name === "ast_edit" ? parseAstEditResult(output, details, result?.isError) : null;
  const astState = astSummary ? editResolution ?? astSummary.state : null;
  const conflictBlocks = call.name === "read" ? parseConflictBlocks(output) : [];
  const conflictSummary =
    call.name === "read" && conflictBlocks.length === 0 ? parseConflictSummary(output) : [];
  const reviewVerdict = call.name === "task" ? parseReviewVerdict(details, output) : null;
  const isConflictWrite =
    call.name === "write" && typeof argsObj.path === "string" && argsObj.path.startsWith("conflict://");
  const conflictWriteResolved = isConflictWrite && output.trim().startsWith("Resolved ");

  const copyConflictUri = (id: number) => {
    const uri = `conflict://${id}`;
    void navigator.clipboard
      .writeText(uri)
      .then(() => onToast?.("success", t("已复制 {uri}", { uri: uri }), t("冲突")))
      .catch((err) => onToast?.("error", err instanceof Error ? err.message : String(err), t("复制失败")));
  };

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
        <span className="tool-icon">{isConflictWrite ? <GitMerge size={14} /> : toolIcon(call.name)}</span>
        <span className="tool-label">{label}</span>
        {detail && <span className="tool-detail">{detail}</span>}
        {astSummary && astState && (
          <span className={`tool-badge tool-badge-${astState}`}>{AST_EDIT_STATE_LABELS[astState] ?? astState}</span>
        )}
        {conflictWriteResolved && <span className="tool-badge tool-badge-applied">{t("已解决")}</span>}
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
       {reviewVerdict && (
         <ReviewFindingsCard verdict={reviewVerdict} onOpenInternalUrl={onOpenInternalUrl} onToast={onToast} />
       )}
       {astSummary && astState === "pending" && onResolveEdit && (
        <div className="edit-review-bar">
          <span className="edit-review-meta">
            {t("{count} 处替换 ·", { count: astSummary.totalReplacements })}{" "}
            {t("{count} 个文件", { count: astSummary.filesTouched })}</span>
          <button
            type="button"
            className="edit-review-btn is-accept"
            disabled={!canResolveEdit || resolvingEdit}
            title={canResolveEdit ? t("应用这次 AST 改写") : t("会话就绪且空闲时可操作")}
            onClick={() => void onResolveEdit(call.id, "apply")}
          >
            {resolvingEdit ? <Loader2 size={12} className="spin" /> : <CheckCircle2 size={12} />}
            <span>{t("接受")}</span>
          </button>
          <button
            type="button"
            className="edit-review-btn is-reject"
            disabled={!canResolveEdit || resolvingEdit}
            title={canResolveEdit ? t("放弃这次 AST 改写") : t("会话就绪且空闲时可操作")}
            onClick={() => void onResolveEdit(call.id, "discard")}
          >
            <XCircle size={12} />
            <span>{t("拒绝")}</span>
          </button>
        </div>
      )}
      {(conflictBlocks.length > 0 || conflictSummary.length > 0) && (
        <div className="conflict-card">
          <div className="conflict-card-head">
            <GitMerge size={13} />
            <span>{t("冲突解决")}</span>
            <span className="conflict-count">
              {conflictBlocks.length > 0 ? conflictBlocks.length : conflictSummary.length} {t("处")}</span>
          </div>
          {conflictBlocks.map((block) => {
            const resolved = resolvedConflictIds?.has(block.id) ?? false;
            return (
              <div key={block.id} className={`conflict-block ${resolved ? "is-resolved" : ""}`}>
                <div className="conflict-block-head">
                  <span className="conflict-block-title">
                    #{block.id}
                    {block.range ? ` · ${block.range}` : ""}
                  </span>
                  {resolved ? (
                    <span className="tool-badge tool-badge-applied">{t("已解决")}</span>
                  ) : (
                    <button
                      type="button"
                      className="conflict-uri-btn"
                      title={t("复制 conflict:// URI")}
                      onClick={() => copyConflictUri(block.id)}
                    >
                      <Copy size={11} />
                      <span>conflict://{block.id}</span>
                    </button>
                  )}
                </div>
                <div className="conflict-sides">
                  <div className="conflict-side">
                    <div className="conflict-side-label">ours</div>
                    <pre className="conflict-side-pre">{block.ours || t("(空)")}</pre>
                  </div>
                  {block.base !== undefined && (
                    <div className="conflict-side">
                      <div className="conflict-side-label">base</div>
                      <pre className="conflict-side-pre">{block.base || t("(空)")}</pre>
                    </div>
                  )}
                  <div className="conflict-side">
                    <div className="conflict-side-label">theirs</div>
                    <pre className="conflict-side-pre">{block.theirs || t("(空)")}</pre>
                  </div>
                </div>
              </div>
            );
          })}
          {conflictSummary.map((entry) => {
            const resolved = resolvedConflictIds?.has(entry.id) ?? false;
            return (
              <div key={entry.id} className={`conflict-summary-row ${resolved ? "is-resolved" : ""}`}>
                <span className="conflict-block-title">
                  #{entry.id} · {entry.range}
                </span>
                {resolved ? (
                  <span className="tool-badge tool-badge-applied">{t("已解决")}</span>
                ) : (
                  <button
                    type="button"
                    className="conflict-uri-btn"
                    title={t("复制 conflict:// URI")}
                    onClick={() => copyConflictUri(entry.id)}
                  >
                    <Copy size={11} />
                    <span>conflict://{entry.id}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {open && (
        <div className="tool-body">
          {argsText && (
            <div className="tool-section">
              <div className="tool-section-label">{call.name === "bash" ? t("命令") : t("参数")}</div>
              <pre className="tool-pre">
                <InternalUrlText text={argsText} onOpenInternalUrl={onOpenInternalUrl} onToast={onToast} />
              </pre>
            </div>
          )}
          {output && (
            <div className="tool-section">
               <div className="tool-section-label">{result?.isError ? t("错误输出") : t("输出")}</div>
               <pre className={`tool-pre ${result?.isError ? "is-error" : ""}`}>
                 <InternalUrlText text={output} onOpenInternalUrl={onOpenInternalUrl} onToast={onToast} />
               </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
