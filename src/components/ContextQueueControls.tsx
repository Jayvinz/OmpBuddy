import { ArrowUp, Loader2, Minimize2, X } from "lucide-react";
import { fastModeDisabledReason, queueItems, slowModeDisabledReason, type QueueKind, type QueueSnapshot } from "../lib/contextQueue";

interface ContextQueueControlsProps {
  kernelReady: boolean;
  running: boolean;
  compacting: boolean;
  queuedMessages?: QueueSnapshot;
  fastModeEnabled?: boolean;
  fastModeActive?: boolean;
  fastModeSupported?: boolean;
  slowModeEnabled?: boolean;
  slowModeSupported?: boolean;
  slowModeScope?: "global" | "session";
  extendedContextEnabled?: boolean;
  autoCompactionEnabled?: boolean;
  onRemoveQueued: (queue: QueueKind, message: string) => void;
  onPromoteQueued: (message: string) => void;
  onToggleFast: (enabled: boolean) => void;
  onToggleSlow: (enabled: boolean) => void;
  onToggleExtendedContext: (enabled: boolean) => void;
  onToggleAutoCompaction: (enabled: boolean) => void;
  onCompact: () => void;
}

export function ContextQueueControls({
  kernelReady,
  running,
  compacting,
  queuedMessages,
  fastModeEnabled,
  fastModeActive,
  fastModeSupported,
  slowModeEnabled,
  slowModeSupported,
  slowModeScope,
  extendedContextEnabled,
  autoCompactionEnabled,
  onRemoveQueued,
  onPromoteQueued,
  onToggleFast,
  onToggleSlow,
  onToggleExtendedContext,
  onToggleAutoCompaction,
  onCompact,
}: ContextQueueControlsProps) {
  const items = queueItems(queuedMessages);
  const fastOn = fastModeEnabled === true;
  const slowOn = slowModeEnabled === true;
  const fastReason = fastModeDisabledReason(fastModeSupported, fastOn);
  const slowReason = slowModeDisabledReason(slowModeSupported, slowOn);
  const fastDisabled = !kernelReady || (!fastModeSupported && !fastOn);
  const slowDisabled = !kernelReady || (!slowModeSupported && !slowOn);
  const fastTitle = !kernelReady
    ? "会话未就绪"
    : fastReason
      ? fastReason
      : fastOn && !fastModeSupported
        ? "当前模型不支持开启，点击关闭 Fast 模式"
        : fastModeActive && !fastOn
          ? "Fast 由 provider 强制激活；点击可关闭会话设置"
          : fastOn
            ? "关闭 Fast 模式"
            : "开启 Fast 模式";
  const slowTitle = !kernelReady
    ? "会话未就绪"
    : slowReason
      ? slowReason
      : slowOn
        ? `关闭 Slow 模式（${slowModeScope === "global" ? "全局设置" : "当前会话"}）`
        : "开启 Slow 模式";
  const compactTitle = !kernelReady
    ? "会话未就绪"
    : compacting
      ? "正在压缩上下文…"
      : running
        ? "当前回合运行中，结束后可手动压缩"
        : "手动压缩上下文";

  return (
    <div className="composer-context-controls">
      {items.length > 0 && (
        <div className="composer-queue" aria-label="消息队列">
          {items.map((item, index) => (
            <div key={`${item.queue}-${index}-${item.text}`} className={`queue-chip is-${item.queue}`}>
              <span className="queue-kind">{item.label}</span>
              <span className="queue-text" title={item.text}>
                {item.text}
              </span>
              {item.queue === "followUp" && (
                <button
                  type="button"
                  className="queue-btn"
                  title="提升为插话（立即发送）"
                  onClick={() => onPromoteQueued(item.text)}
                >
                  <ArrowUp size={11} />
                </button>
              )}
              <button
                type="button"
                className="queue-btn"
                title="从队列移除"
                onClick={() => onRemoveQueued(item.queue, item.text)}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="composer-context-row">
        <div className="composer-context-modes" aria-label="上下文与模式">
          <button
            type="button"
            className={`ctx-mode-chip ${fastOn ? "is-on" : ""}`}
            disabled={fastDisabled}
            title={fastTitle}
            onClick={() => onToggleFast(!fastOn)}
          >
            Fast{fastModeSupported === false && !fastOn ? "（不支持）" : ""}
          </button>
          <button
            type="button"
            className={`ctx-mode-chip ${slowOn ? "is-on" : ""}`}
            disabled={slowDisabled}
            title={slowTitle}
            onClick={() => onToggleSlow(!slowOn)}
          >
            Slow{slowModeSupported === false && !slowOn ? "（不支持）" : ""}
          </button>
          <button
            type="button"
            className={`ctx-mode-chip ${extendedContextEnabled === true ? "is-on" : ""}`}
            disabled={!kernelReady}
            title={!kernelReady ? "会话未就绪" : extendedContextEnabled ? "关闭长上下文" : "开启长上下文"}
            onClick={() => onToggleExtendedContext(extendedContextEnabled !== true)}
          >
            长上下文
          </button>
          <button
            type="button"
            className={`ctx-mode-chip ${autoCompactionEnabled !== false ? "is-on" : ""}`}
            disabled={!kernelReady}
            title={!kernelReady ? "会话未就绪" : autoCompactionEnabled !== false ? "关闭自动压缩" : "开启自动压缩"}
            onClick={() => onToggleAutoCompaction(autoCompactionEnabled === false)}
          >
            自动压缩
          </button>
          <button
            type="button"
            className="ctx-compact-btn"
            disabled={!kernelReady || running || compacting}
            title={compactTitle}
            onClick={onCompact}
          >
            {compacting ? <Loader2 size={12} className="spin" /> : <Minimize2 size={12} />}
            {compacting ? "压缩中…" : "压缩"}
          </button>
        </div>
      </div>
    </div>
  );
}
