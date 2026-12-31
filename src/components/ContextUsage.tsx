import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { ContextUsage, ContextUsageDetails } from "../types";
import { distributeCategoryPercentages, formatTokenCount } from "../lib/contextUsage";
import { ContextUsageController, type ContextUsageTip } from "../lib/contextUsageControl";
import { t } from "../lib/i18n";

interface ContextUsageControlProps {
  usage: ContextUsage;
  running: boolean;
  onLoadDetails?: () => Promise<ContextUsageDetails | null>;
}

const TIP_TEXT: Record<Exclude<ContextUsageTip, "none">, string> = {
  requesting: t("正在会话中，无法展示用量信息"),
  loading: t("正在加载用量信息…"),
  unavailable: t("暂时无法获取用量明细，请稍后重试"),
  needMessage: t("本会话暂无用量明细，发送一条消息后可查看"),
};

const ROWS = [
  { key: "systemPrompt", suffix: "sp", label: t("系统提示词") },
  { key: "tools", suffix: "tool", label: t("工具及子智能体") },
  { key: "conversation", suffix: "conv", label: t("对话消息") },
  { key: "mcp", suffix: "mcp", label: t("连接器及MCP") },
  { key: "skills", suffix: "skill", label: t("技能") },
] as const;

export function ContextUsageControl({ usage, running, onLoadDetails }: ContextUsageControlProps) {
  const tokens = usage.tokens;
  const contextWindow = usage.contextWindow;
  const valid =
    typeof tokens === "number" &&
    Number.isFinite(tokens) &&
    tokens >= 0 &&
    typeof contextWindow === "number" &&
    Number.isFinite(contextWindow) &&
    contextWindow > 0;
  const usageKey = valid ? `${tokens}|${contextWindow}` : "";

  const controllerRef = useRef<ContextUsageController | null>(null);
  if (!controllerRef.current) controllerRef.current = new ContextUsageController();
  const controller = controllerRef.current;
  const [view, setView] = useState(() => controller.snapshot());
  const rootRef = useRef<HTMLDivElement>(null);
  const sync = () => setView(controller.snapshot());

  useEffect(() => {
    if (controller.usageChanged(valid ? tokens : undefined, valid ? contextWindow : undefined)) sync();
  }, [usageKey]);

  useEffect(() => {
    if (controller.runningChanged(running)) sync();
  }, [running]);

  useEffect(() => {
    if (!view.open && view.tip === "none") return;
    const dismiss = () => {
      controller.dismiss();
      sync();
    };
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) dismiss();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [view.open, view.tip]);

  if (!valid) return null;

  const displayTokens = view.detail?.tokens ?? tokens;
  const displayWindow = view.detail?.contextWindow ?? contextWindow;
  const displayPercentValue = (displayTokens / displayWindow) * 100;
  const displayClamped = Math.min(100, Math.max(0, displayPercentValue));
  const displayPercentText = displayPercentValue.toFixed(1);
  const tooltip = t("{displayPercentText}% · {value} / {value2} 上下文已使用", { displayPercentText: displayPercentText, value: formatTokenCount(displayTokens), value2: formatTokenCount(displayWindow) });
  const size = 16;
  const stroke = 2;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (displayClamped / 100) * circumference;

  const close = () => {
    controller.dismiss();
    sync();
  };

  const handleClick = () => {
    const action = controller.click({ running, hasLoader: Boolean(onLoadDetails) });
    sync();
    if (action !== "load" || !onLoadDetails) return;
    const requestId = controller.snapshot().requestId;
    onLoadDetails()
      .then((result) => {
        controller.finish(requestId, result);
        sync();
      })
      .catch(() => {
        controller.fail(requestId);
        sync();
      });
  };

  const detail = view.detail;
  const values = detail ? ROWS.map((row) => detail.byCategory[row.key]) : [];
  const valuesSum = values.reduce((sum, value) => sum + value, 0);
  const percents = distributeCategoryPercentages(values, Number.parseFloat(displayPercentText));

  return (
    <div className="context-usage" ref={rootRef}>
      <button
        type="button"
        className={`context-usage__ring ${view.open ? "is-open" : ""}`}
        onClick={handleClick}
        aria-label={tooltip}
        aria-haspopup="dialog"
        aria-expanded={view.open || view.tip !== "none"}
        title={view.open || view.tip !== "none" ? undefined : tooltip}
      >
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle
            className="context-usage__track"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
          />
          <circle
            className="context-usage__progress"
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        </svg>
      </button>

      {view.open && view.detail && (
        <div className="context-usage-popover" role="dialog" aria-label={t("上下文用量")}>
          <div className="context-usage-popover__header">
            <span className="context-usage-popover__title">{t("上下文用量")}</span>
            <button type="button" className="context-usage-popover__close" aria-label={t("关闭")} onClick={close}>
              <X size={16} />
            </button>
          </div>
          <div className="context-usage-popover__stats">
            <span className="context-usage-popover__percent">{displayPercentText}%</span>
            <span className="context-usage-popover__used-info">
              <span>{t("已使用")}</span>
              <span>
                {formatTokenCount(displayTokens)}/ {formatTokenCount(displayWindow)}
              </span>
            </span>
          </div>
          <div className="context-usage-popover__bar">
            <div className="context-usage-popover__bar-fill" style={{ width: `${displayClamped}%` }}>
              {ROWS.map((row, index) => (
                <div
                  key={row.key}
                  className={`context-usage-popover__seg context-usage-popover__seg--${row.suffix}`}
                  style={{ width: `${valuesSum > 0 ? (values[index] / valuesSum) * 100 : 0}%` }}
                />
              ))}
            </div>
          </div>
          <div className="context-usage-popover__legend">
            {ROWS.map((row, index) => (
              <div className="context-usage-popover__row" key={row.key}>
                <span className={`context-usage-popover__swatch context-usage-popover__swatch--${row.suffix}`} />
                <span className="context-usage-popover__row-name">{row.label}</span>
                <span
                  className="context-usage-popover__row-value"
                  title={`${formatTokenCount(values[index])} tokens`}
                >
                  {percents[index] ?? "0%"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {view.tip !== "none" && (
        <div className="context-usage-tip" role="status">
          {TIP_TEXT[view.tip]}
        </div>
      )}
    </div>
  );
}
