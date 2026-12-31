import { Settings2, ShieldAlert } from "lucide-react";
import type { TtsrEvent } from "../types";

interface TtsrEventCardProps {
  event: TtsrEvent;
  onOpenSettings?: () => void;
}

export function TtsrEventCard({ event, onOpenSettings }: TtsrEventCardProps) {
  const count = event.rules.length;
  return (
    <section className="ttsr-card" role="note" aria-label="TTSR 规则拦截">
      <div className="ttsr-head">
        <span className="ttsr-tag">
          <ShieldAlert size={14} />
          <span>规则拦截</span>
        </span>
        <span className="ttsr-count">{count} 条规则</span>
        <span className="ttsr-status">已中断并重试</span>
        <span className="ttsr-spacer" />
        {onOpenSettings && (
          <button
            type="button"
            className="ttsr-settings-btn"
            title="打开 omp 上下文 / TTSR 设置"
            onClick={onOpenSettings}
          >
            <Settings2 size={12} />
            <span>规则设置</span>
          </button>
        )}
      </div>
      <div className="ttsr-desc">输出命中 TTSR 规则，已中断当前流并注入规则提醒后重试。</div>
      <div className="ttsr-rules">
        {event.rules.map((rule) => {
          const key = `${rule.name}\u0000${rule.path ?? ""}`;
          return (
            <details className="ttsr-rule" key={key}>
              <summary>
                <span className="ttsr-rule-name">{rule.name}</span>
                {rule.description && <span className="ttsr-rule-desc">{rule.description}</span>}
                {rule.path && (
                  <span className="ttsr-rule-path" title={rule.path}>
                    {rule.path}
                  </span>
                )}
              </summary>
              {rule.content ? (
                <pre className="ttsr-rule-content">{rule.content}</pre>
              ) : (
                <div className="ttsr-rule-empty">该规则没有可展示的注入内容。</div>
              )}
            </details>
          );
        })}
      </div>
    </section>
  );
}
