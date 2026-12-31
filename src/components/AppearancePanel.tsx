import type { CSSProperties } from "react";
import { Check } from "lucide-react";
import type { ThemeId } from "../types";
import { THEMES, getThemeDefinition, resolveTheme, type ThemeMode } from "../lib/themes";
import { t } from "../lib/i18n";

interface AppearancePanelProps {
  theme: ThemeId;
  effectiveMode: ThemeMode;
  onSelectTheme: (theme: ThemeId) => void | Promise<void>;
}

type ThumbVars = CSSProperties & Record<"--prev-main" | "--prev-sidebar" | "--prev-bubble" | "--prev-text" | "--prev-accent" | "--prev-border", string>;

function thumbVars(theme: ThemeId): ThumbVars {
  const sw = getThemeDefinition(theme === "system" ? "light" : theme).swatches;
  return {
    "--prev-main": sw.main,
    "--prev-sidebar": sw.sidebar,
    "--prev-bubble": sw.bubble,
    "--prev-text": sw.text,
    "--prev-accent": sw.accent,
    "--prev-border": sw.border,
  };
}

function ThumbBody() {
  return (
    <span className="appearance-thumb-ui">
      <span className="appearance-thumb-sidebar">
        <span className="appearance-thumb-bar" />
        <span className="appearance-thumb-bar is-short" />
        <span className="appearance-thumb-bar" />
      </span>
      <span className="appearance-thumb-main">
        <span className="appearance-thumb-bubble" />
        <span className="appearance-thumb-bubble is-short" />
        <span className="appearance-thumb-line" />
        <span className="appearance-thumb-line is-short" />
        <span className="appearance-thumb-composer">
          <span className="appearance-thumb-send" />
        </span>
      </span>
    </span>
  );
}

export function AppearancePanel({ theme, effectiveMode, onSelectTheme }: AppearancePanelProps) {
  const current = getThemeDefinition(theme);
  const previewVars = thumbVars(theme === "system" ? (effectiveMode === "dark" ? "dark" : "light") : theme);
  const previewMode = theme === "system" ? effectiveMode : resolveTheme(theme, effectiveMode === "dark").mode;
  const previewStyle: CSSProperties = { ...previewVars };

  return (
    <div className="appearance-panel">
      <section className="appearance-preview-section" aria-label={t("效果预览")}>
        <div className="appearance-section-title">{t("效果预览")}</div>
        <div className={`appearance-preview is-${previewMode}`} style={previewStyle}>
          <div className="appearance-preview-window" aria-hidden="true">
            <div className="appearance-preview-sidebar">
              <span className="appearance-preview-logo" />
              <span className="appearance-preview-nav is-active" />
              <span className="appearance-preview-nav" />
              <span className="appearance-preview-nav is-short" />
              <span className="appearance-preview-nav" />
            </div>
            <div className="appearance-preview-main">
              <div className="appearance-preview-topbar">
                <span className="appearance-preview-title" />
                <span className="appearance-preview-dot" />
              </div>
              <div className="appearance-preview-chat">
                <div className="appearance-preview-bubble right" />
                <div className="appearance-preview-reply">
                  <span className="appearance-preview-avatar" />
                  <div className="appearance-preview-reply-body">
                    <span className="appearance-preview-line" />
                    <span className="appearance-preview-line is-short" />
                    <div className="appearance-preview-code">
                      <span className="appearance-preview-code-line" />
                      <span className="appearance-preview-code-line is-short" />
                    </div>
                  </div>
                </div>
                <div className="appearance-preview-composer">
                  <span className="appearance-preview-input" />
                  <span className="appearance-preview-send" />
                </div>
              </div>
            </div>
          </div>
          <div className="appearance-preview-caption">
            <strong>{current.label}</strong>
            {theme === "system" && (
              <span>{t("当前跟随系统 · {value}", { value: effectiveMode === "dark" ? t("深色") : t("浅色") })}</span>
            )}
            {theme !== "system" && current.kind === "skin" && <span>{current.description}</span>}
          </div>
        </div>
      </section>

      <section className="appearance-themes-section" aria-label={t("全部主题")}>
        <div className="appearance-section-title">{t("全部主题")}</div>
        <div className="appearance-grid" role="radiogroup" aria-label={t("全部主题")}>
          {THEMES.map((item) => {
            const selected = item.id === theme;
            const style: CSSProperties = { ...thumbVars(item.id) };
            return (
              <button
                type="button"
                key={item.id}
                role="radio"
                aria-checked={selected}
                className={`appearance-card ${selected ? "is-selected" : ""}`}
                onClick={() => {
                  if (!selected) void onSelectTheme(item.id);
                }}
              >
                <span className={`appearance-thumb ${item.kind === "skin" ? "is-skin" : ""}`} style={style}>
                  <ThumbBody />
                  {item.id === "system" && <span className="appearance-thumb-split" aria-hidden="true" />}
                  {selected && (
                    <span className="appearance-thumb-check" aria-hidden="true">
                      <Check size={13} strokeWidth={3} />
                    </span>
                  )}
                </span>
                <span className="appearance-card-label">{item.label}</span>
              </button>
            );
          })}
        </div>
        <p className="appearance-footnote">{t("主题更改会立即生效并自动保存。")}</p>
      </section>
    </div>
  );
}
