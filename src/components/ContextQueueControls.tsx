import { ArrowUp, X } from "lucide-react";
import { queueItems, type QueueKind, type QueueSnapshot } from "../lib/contextQueue";
import { t } from "../lib/i18n";

interface ContextQueueControlsProps {
  queuedMessages?: QueueSnapshot;
  onRemoveQueued: (queue: QueueKind, message: string) => void;
  onPromoteQueued: (message: string) => void;
}

export function ContextQueueControls({
  queuedMessages,
  onRemoveQueued,
  onPromoteQueued,
}: ContextQueueControlsProps) {
  const items = queueItems(queuedMessages);
  if (items.length === 0) return null;

  return (
    <div className="composer-context-controls">
      <div className="composer-queue" aria-label={t("消息队列")}>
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
                title={t("提升为插话（立即发送）")}
                onClick={() => onPromoteQueued(item.text)}
              >
                <ArrowUp size={11} />
              </button>
            )}
            <button
              type="button"
              className="queue-btn"
              title={t("从队列移除")}
              onClick={() => onRemoveQueued(item.queue, item.text)}
            >
              <X size={11} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
