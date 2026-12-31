import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, RefreshCw, RotateCcw, Search, Undo2 } from "lucide-react";
import type { OmpSettingChange, OmpSettingEntry, OmpSettingsSnapshot } from "../types";

export const OMP_TABS = [
  "appearance",
  "model",
  "interaction",
  "context",
  "memory",
  "files",
  "shell",
  "tools",
  "tasks",
  "providers",
  "advanced",
] as const;

export type OmpTab = (typeof OMP_TABS)[number];

export const OMP_TAB_LABELS: Record<string, string> = {
  appearance: "外观",
  model: "模型",
  interaction: "交互",
  context: "上下文",
  memory: "记忆",
  files: "文件",
  shell: "终端",
  tools: "工具",
  tasks: "任务",
  providers: "服务商",
  advanced: "高级键",
};

function jsonText(value: unknown): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

function numericOption(value: string): number {
  if (value === "default") return -1;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

interface OmpSettingRowProps {
  entry: OmpSettingEntry;
  change?: OmpSettingChange;
  onDraft: (key: string, change: OmpSettingChange | null) => void;
}

function OmpSettingRow({ entry, change, onDraft }: OmpSettingRowProps) {
  const originalText = entry.secret ? "" : jsonText(entry.value);
  const defaultText = entry.secret ? "" : jsonText(entry.defaultValue);
  const text = change ? (change.reset ? defaultText : (change.text ?? originalText)) : originalText;
  const value = change ? (change.reset ? entry.defaultValue : (change.value !== undefined ? change.value : entry.value)) : entry.value;
  const isBlockControl = entry.control === "json" || entry.control === "multiselect";
  const effectiveDiffers =
    !entry.secret &&
    entry.effective !== undefined &&
    JSON.stringify(entry.effective) !== JSON.stringify(entry.value);

  const setText = (next: string) => {
    if (entry.secret) {
      onDraft(entry.id, next === "" ? null : { key: entry.id, text: next });
      return;
    }
    if (next === originalText) onDraft(entry.id, null);
    else onDraft(entry.id, { key: entry.id, text: next });
  };
  const setValue = (next: unknown) => {
    if (JSON.stringify(next) === JSON.stringify(entry.value)) onDraft(entry.id, null);
    else onDraft(entry.id, { key: entry.id, value: next });
  };

  const badges: Array<{ text: string; className?: string }> = [];
  if (entry.provenance === "env") {
    badges.push({ text: entry.envName ? `环境变量 ${entry.envName}` : "环境变量", className: "is-env" });
  } else if (entry.provenance === "project") {
    badges.push({ text: "项目设置覆盖", className: "is-project" });
  } else if (entry.provenance === "overlay") {
    badges.push({ text: "配置覆盖层", className: "is-project" });
  }
  if (entry.hasGlobal) badges.push({ text: "config.yml" });
  if (change) badges.push({ text: change.reset ? "待重置" : "待保存", className: "is-pending" });

  const secretPlaceholder = change?.reset
    ? "保存后清除"
    : entry.isSet
      ? entry.control === "json"
        ? "已设置（输入完整 JSON 以替换）"
        : "已设置（输入新值以替换）"
      : "未设置";

  const renderInlineControl = () => {
    if (entry.control === "boolean") {
      const on = value === true;
      return (
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={entry.label}
          className={`omp-switch ${on ? "is-on" : ""}`}
          onClick={() => setValue(!on)}
        >
          <span className="omp-switch-knob" />
        </button>
      );
    }
    if (entry.control === "select") {
      const options = entry.options ?? [];
      let raw = "";
      if (value !== null && value !== undefined) {
        if (entry.valueType === "number") {
          const num = Number(value);
          raw = options.find((option) => numericOption(option.value) === num)?.value ?? String(value);
        } else {
          const str = String(value);
          raw = options.find((option) => option.value === str)?.value ?? str;
        }
      }
      const hasMatch = options.some((option) => option.value === raw);
      const selected = options.find((option) => option.value === raw);
      return (
        <>
          <select
            className="settings-select omp-inline-input"
            value={raw}
            onChange={(event) => {
              const option = options.find((candidate) => candidate.value === event.target.value);
              if (!option) return;
              setValue(entry.valueType === "number" ? numericOption(option.value) : option.value);
            }}
          >
            {!hasMatch && <option value={raw}>{raw === "" ? "未设置" : `${raw}（当前值）`}</option>}
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
          {selected?.description && <div className="omp-option-desc">{selected.description}</div>}
        </>
      );
    }
    if (entry.control === "text" || entry.control === "number") {
      return (
        <input
          className="settings-input omp-inline-input"
          type={entry.secret ? "password" : "text"}
          inputMode={entry.control === "number" ? "decimal" : undefined}
          value={text}
          spellCheck={false}
          placeholder={entry.secret ? secretPlaceholder : ""}
          onChange={(event) => setText(event.target.value)}
        />
      );
    }
    return null;
  };

  const renderBlockControl = () => {
    if (entry.control === "json") {
      return (
        <textarea
          className="settings-textarea mono omp-json-input"
          rows={Math.min(10, Math.max(3, text ? text.split("\n").length : 3))}
          value={text}
          spellCheck={false}
          placeholder={
            entry.secret
              ? secretPlaceholder
              : entry.valueType === "array"
                ? "[]"
                : "{}"
          }
          onChange={(event) => setText(event.target.value)}
        />
      );
    }
    if (entry.control === "multiselect") {
      const current = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
      const options = entry.options ?? [];
      const checked = current.map((item) => {
        const option = options.find((candidate) => candidate.value === item);
        return option ?? { value: item, label: item };
      });
      const unchecked = options.filter((option) => !current.includes(option.value));
      const toggle = (optionValue: string) => {
        const next = current.includes(optionValue)
          ? current.filter((item) => item !== optionValue)
          : [...current, optionValue];
        setValue(next);
      };
      const move = (index: number, delta: number) => {
        const next = [...current];
        const [item] = next.splice(index, 1);
        if (item === undefined) return;
        next.splice(index + delta, 0, item);
        setValue(next);
      };
      return (
        <div className="omp-multi">
          {[...checked, ...unchecked].map((option) => {
            const isChecked = current.includes(option.value);
            const position = isChecked ? current.indexOf(option.value) : -1;
            return (
              <div className="omp-multi-item" key={option.value}>
                <label>
                  <input type="checkbox" checked={isChecked} onChange={() => toggle(option.value)} />
                  {entry.ordered && isChecked && <span className="omp-multi-pos">{position + 1}</span>}
                  <span title={option.description}>{option.label}</span>
                </label>
                {entry.ordered && isChecked && (
                  <span className="omp-multi-move">
                    <button
                      type="button"
                      className="icon-plain"
                      disabled={position <= 0}
                      title="上移"
                      onClick={() => move(position, -1)}
                    >
                      <ArrowUp size={12} />
                    </button>
                    <button
                      type="button"
                      className="icon-plain"
                      disabled={position >= current.length - 1}
                      title="下移"
                      onClick={() => move(position, 1)}
                    >
                      <ArrowDown size={12} />
                    </button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      );
    }
    return null;
  };

  return (
    <div className="omp-setting">
      <div className="omp-setting-top">
        <div className="omp-setting-meta">
          <div className="omp-setting-title">
            <span>{entry.label}</span>
            {entry.label !== entry.id && <code className="omp-setting-id">{entry.id}</code>}
          </div>
          {entry.warning && <div className="omp-warning">{entry.warning}</div>}
          {entry.provenance === "project" && (
            <div className="omp-warning">当前生效值来自项目配置；此处保存的是全局值，可能不会覆盖项目配置。</div>
          )}
          {entry.provenance === "env" && (
            <div className="omp-warning">
              当前生效值来自环境变量{entry.envName ? ` ${entry.envName}` : ""}；此处保存全局值不会覆盖环境变量。
            </div>
          )}
          {entry.description && <div className="settings-desc">{entry.description}</div>}
          {effectiveDiffers && (
            <div className="settings-desc">
              生效值：<code>{jsonText(entry.effective)}</code>
            </div>
          )}
          {badges.length > 0 && (
            <div className="omp-badges">
              {badges.map((badge) => (
                <span key={badge.text} className={`omp-badge ${badge.className ?? ""}`}>
                  {badge.text}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="omp-setting-side">
          {change ? (
            <button
              type="button"
              className="icon-plain omp-row-action"
              title="撤销未保存修改"
              onClick={() => onDraft(entry.id, null)}
            >
              <Undo2 size={13} />
            </button>
          ) : (
            entry.hasGlobal && (
              <button
                type="button"
                className="icon-plain omp-row-action"
                title="重置（从 config.yml 移除该键）"
                onClick={() => onDraft(entry.id, { key: entry.id, reset: true })}
              >
                <RotateCcw size={13} />
              </button>
            )
          )}
          {!isBlockControl && renderInlineControl()}
        </div>
      </div>
      {isBlockControl && <div className="omp-setting-block">{renderBlockControl()}</div>}
    </div>
  );
}

interface OmpSettingsPanelProps {
  tab: string;
  snapshot: OmpSettingsSnapshot | null;
  loading: boolean;
  error: string;
  changes: Record<string, OmpSettingChange>;
  onDraft: (key: string, change: OmpSettingChange | null) => void;
  onRetry: () => void;
  excludeIds?: ReadonlySet<string>;
}

export function OmpSettingsPanel({
  tab,
  snapshot,
  loading,
  error,
  changes,
  onDraft,
  onRetry,
  excludeIds,
}: OmpSettingsPanelProps) {
  const [query, setQuery] = useState("");
  const entries = useMemo(() => snapshot?.entries ?? [], [snapshot]);
  const trimmed = query.trim().toLowerCase();
  const visible = useMemo(() => {
    const base = excludeIds ? entries.filter((entry) => !excludeIds.has(entry.id)) : entries;
    if (!trimmed) return base.filter((entry) => entry.tab === tab);
    return base.filter((entry) =>
      `${entry.id} ${entry.label} ${entry.description} ${entry.group ?? ""} ${entry.tab}`.toLowerCase().includes(trimmed),
    );
  }, [entries, excludeIds, tab, trimmed]);

  return (
    <div className="omp-panel">
      <div className="omp-note">
        {snapshot ? (
          <>
            设置来自 omp 设置注册表，保存后写入 <code>{snapshot.configPath}</code>，内核会即时重载。
          </>
        ) : (
          "设置来自 omp 设置注册表，写入隔离的 config.yml。"
        )}
      </div>
      <div className="omp-search-row">
        <Search size={14} />
        <input
          className="settings-input"
          value={query}
          placeholder="搜索全部 omp 设置（键 / 名称 / 说明）"
          onChange={(event) => setQuery(event.target.value)}
        />
        <button type="button" className="icon-plain" title="刷新" onClick={onRetry} disabled={loading}>
          <RefreshCw size={14} />
        </button>
        <span className="omp-count">{trimmed ? `${visible.length} 项匹配` : `${visible.length} 项`}</span>
      </div>

      {loading && !snapshot && <div className="settings-empty">正在读取 omp 设置…</div>}
      {!loading && error && (
        <div className="settings-empty omp-error">
          <span>读取 omp 设置失败：{error}</span>
          <button type="button" className="ghost-btn" onClick={onRetry}>
            重试
          </button>
        </div>
      )}
      {!error && snapshot && visible.length === 0 && (
        <div className="settings-empty">{trimmed ? "没有匹配的设置" : "此分类暂无设置"}</div>
      )}
      {visible.map((entry, index) => {
        const previous = visible[index - 1];
        const heading = trimmed ? (OMP_TAB_LABELS[entry.tab] ?? entry.tab) : (entry.group ?? "");
        const previousHeading = previous
          ? trimmed
            ? (OMP_TAB_LABELS[previous.tab] ?? previous.tab)
            : (previous.group ?? "")
          : undefined;
        return (
          <div key={entry.id}>
            {heading && heading !== previousHeading && (
              <div className={trimmed ? "omp-tab-heading" : "omp-group-title"}>{heading}</div>
            )}
            <OmpSettingRow entry={entry} change={changes[entry.id]} onDraft={onDraft} />
          </div>
        );
      })}
    </div>
  );
}
