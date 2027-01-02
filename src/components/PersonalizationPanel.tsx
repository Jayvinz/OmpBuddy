import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight, RotateCcw, Save } from "lucide-react";
import { api, unwrap } from "../bridge";
import type {
  OmpSettingChange,
  OmpSettingsSnapshot,
  PersonalizationFileState,
  PersonalizationKind,
  PersonalizationState,
  Settings,
  Toast,
} from "../types";
import { t } from "../lib/i18n";
import { confirmDialog } from "../lib/confirm";

const MAX_PERSONALIZATION_BYTES = 64 * 1024;

const PERSONALITY_OPTIONS = [
  {
    value: "default",
    label: "默认（简洁、证据优先的工程师）",
    description: "默认风格：回答简洁直接，先给结论与证据，少客套。",
  },
  {
    value: "friendly",
    label: "亲和友善",
    description: "语气更温暖友好，愿意解释背景并给出鼓励。",
  },
  {
    value: "pragmatic",
    label: "高效务实",
    description: "聚焦结果与可执行步骤，减少铺垫与铺陈。",
  },
  {
    value: "none",
    label: "关闭风格块",
    description: "不向系统提示词加入任何风格预设，PERSONALITY.md 也不会生效。",
  },
] as const;

interface PersonalizationPanelProps {
  ompSnapshot: OmpSettingsSnapshot | null;
  ompLoading: boolean;
  ompError: string;
  onRetryOmp: () => void;
  onSaveOmp: (changes: OmpSettingChange[]) => Promise<OmpSettingsSnapshot>;
  settings: Settings | null;
  onSave: (next: Settings) => Promise<void>;
  workspace: string;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
}

export function PersonalizationPanel({
  ompSnapshot,
  ompLoading,
  ompError,
  onRetryOmp,
  onSaveOmp,
  settings,
  onSave,
  workspace,
  onToast,
}: PersonalizationPanelProps) {
  const [personalization, setPersonalization] = useState<PersonalizationState | null>(null);
  const [filesLoading, setFilesLoading] = useState(false);
  const [filesError, setFilesError] = useState("");
  const [appendDraft, setAppendDraft] = useState("");
  const [styleDraft, setStyleDraft] = useState("");
  const [savingKind, setSavingKind] = useState<PersonalizationKind | null>(null);
  const [savingWelcome, setSavingWelcome] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [styleBusy, setStyleBusy] = useState(false);
  const [optimisticStyle, setOptimisticStyle] = useState<string | null>(null);
  const styleTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const loadSeqRef = useRef(0);

  const loadFiles = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setFilesLoading(true);
    setFilesError("");
    try {
      const state = await unwrap(api.getPersonalization(workspace));
      if (seq !== loadSeqRef.current) return;
      setPersonalization(state);
      setAppendDraft(state.appendSystem.content);
      setStyleDraft(state.personalityFile.content);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setPersonalization(null);
      setFilesError(err instanceof Error ? err.message : String(err));
    } finally {
      if (seq === loadSeqRef.current) setFilesLoading(false);
    }
  }, [workspace]);

  useEffect(() => {
    setStyleOpen(false);
    void loadFiles();
  }, [loadFiles]);

  const personalityEntry = ompSnapshot?.entries.find((entry) => entry.id === "personality");
  const snapshotStyle =
    PERSONALITY_OPTIONS.find((option) => option.value === personalityEntry?.value)?.value ?? "default";
  const selectedStyle = optimisticStyle ?? snapshotStyle;

  useEffect(() => {
    setOptimisticStyle(null);
  }, [snapshotStyle]);

  const selectStyle = async (value: string) => {
    if (styleBusy || !ompSnapshot || ompError || value === selectedStyle) return;
    setStyleBusy(true);
    try {
      await onSaveOmp([{ key: "personality", value }]);
      setOptimisticStyle(value);
      onToast("success", t("已保存，下一轮对话生效"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
      onRetryOmp();
    } finally {
      setStyleBusy(false);
    }
  };

  const appendFile = personalization?.appendSystem;
  const styleFile = personalization?.personalityFile;
  const appendBytes = new TextEncoder().encode(appendDraft).length;
  const styleBytes = new TextEncoder().encode(styleDraft).length;
  const appendBlocked = appendFile?.tooLarge === true || !!appendFile?.error;
  const styleBlocked = styleFile?.tooLarge === true || !!styleFile?.error;
  const appendOver = appendBytes > MAX_PERSONALIZATION_BYTES;
  const styleOver = styleBytes > MAX_PERSONALIZATION_BYTES;
  const customStyleActive =
    !!styleFile?.exists && (styleFile.tooLarge === true || styleFile.content.trim() !== "");

  const saveFile = async (kind: PersonalizationKind, text: string) => {
    if (savingKind) return;
    setSavingKind(kind);
    try {
      const file = await unwrap(api.writePersonalizationFile(kind, text));
      setPersonalization((prev) =>
        prev
          ? {
              ...prev,
              ...(kind === "append" ? { appendSystem: file } : { personalityFile: file }),
            }
          : prev,
      );
      if (kind === "append") setAppendDraft(file.content);
      else setStyleDraft(file.content);
      onToast("success", t("已保存，下一轮对话生效；如未生效请新开会话"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKind(null);
    }
  };

  const resetFile = async (kind: PersonalizationKind) => {
    if (savingKind) return;
    const name = kind === "append" ? "APPEND_SYSTEM.md" : "PERSONALITY.md";
    const confirmed = await confirmDialog({
      title: t("恢复默认将删除 {name}，确定继续吗？", { name }),
      danger: true,
    });
    if (!confirmed) return;
    setSavingKind(kind);
    try {
      const file: PersonalizationFileState = await unwrap(api.resetPersonalizationFile(kind));
      setPersonalization((prev) =>
        prev
          ? {
              ...prev,
              ...(kind === "append" ? { appendSystem: file } : { personalityFile: file }),
            }
          : prev,
      );
      if (kind === "append") setAppendDraft("");
      else setStyleDraft("");
      onToast("success", t("已恢复默认"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSavingKind(null);
    }
  };

  const openStyle = () => {
    setStyleOpen(true);
    window.setTimeout(() => styleTextareaRef.current?.focus(), 0);
  };

  const welcomeOn = settings?.loadingTips !== false;
  const toggleWelcome = async () => {
    if (!settings || savingWelcome) return;
    setSavingWelcome(true);
    try {
      await onSave({ ...settings, loadingTips: !welcomeOn });
      onToast("success", t("设置已保存"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setSavingWelcome(false);
    }
  };

  return (
    <div className="personalization-panel">
      <div className="personalization-section" data-section="style">
        <div className="settings-group-title">{t("回复风格")}</div>
        {customStyleActive && (
          <div className="personalization-banner personalization-info" role="status">
            <span>{t("已设置自定义 PERSONALITY.md，将覆盖上述风格预设")}</span>
            <button type="button" className="ghost-btn personalization-edit-style" onClick={openStyle}>
              {t("编辑自定义风格")}
            </button>
          </div>
        )}
        {selectedStyle === "none" && (
          <div className="personalization-banner personalization-info personalization-none" role="status">
            {t("已关闭风格块（PERSONALITY.md 也不会生效）")}
          </div>
        )}
        {ompError || (!ompSnapshot && !ompLoading) ? (
          <div className="settings-empty omp-error personalization-error" role="alert">
            <span>{t("读取 omp 设置失败：{error}", { error: ompError || t("未加载") })}</span>
            <button type="button" className="ghost-btn personalization-retry" onClick={onRetryOmp}>
              {t("重试")}
            </button>
          </div>
        ) : !ompSnapshot ? (
          <div className="settings-empty">{t("正在读取设置…")}</div>
        ) : (
          <div className="personalization-style-grid" role="radiogroup" aria-label={t("回复风格")}>
            {PERSONALITY_OPTIONS.map((option) => {
              const selected = selectedStyle === option.value;
              return (
                <button
                  type="button"
                  key={option.value}
                  role="radio"
                  aria-checked={selected}
                  aria-label={t(option.label)}
                  data-personality={option.value}
                  className={`personalization-card ${selected ? "is-selected" : ""}`}
                  disabled={!ompSnapshot || styleBusy || !!ompError}
                  onClick={() => void selectStyle(option.value)}
                >
                  <span className={`radio-dot ${selected ? "is-on" : ""}`} />
                  <span className="personalization-card-body">
                    <span className="personalization-card-title">{t(option.label)}</span>
                    <span className="personalization-card-desc">{t(option.description)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <div className="settings-desc personalization-explain">
          {t("8 档 WorkBuddy 风格未逐一复刻，仅映射 omp 原生 3 预设 + 关闭 + 自定义文件。")}
        </div>
      </div>

      <div className="personalization-section" data-section="append">
        <div className="settings-group-title">{t("自定义指令")}</div>
        <div className="settings-desc">
          {t("自定义指令会写入 APPEND_SYSTEM.md，并在下一轮对话时追加到系统提示词。")}
        </div>
        {appendFile?.path && (
          <div className="settings-desc mono break personalization-path">{appendFile.path}</div>
        )}
        {personalization?.appendSystemProject.exists && (
          <div className="personalization-banner personalization-info personalization-project" role="status">
            <span>{t("当前工作区存在项目级 APPEND_SYSTEM.md（项目不受限时生效）")}</span>
            <span className="settings-desc mono break">{personalization.appendSystemProject.path}</span>
          </div>
        )}
        {filesLoading && !personalization && !filesError && (
          <div className="settings-empty">{t("正在读取个性化文件…")}</div>
        )}
        {filesError && (
          <div className="settings-empty omp-error personalization-error" role="alert">
            <span>{t("读取个性化文件失败：{error}", { error: filesError })}</span>
            <button type="button" className="ghost-btn personalization-files-retry" onClick={() => void loadFiles()}>
              {t("重试")}
            </button>
          </div>
        )}
        {appendFile?.error && (
          <div className="personalization-banner personalization-error" role="alert">
            {appendFile.error}
          </div>
        )}
        <textarea
          className="settings-textarea mono personalization-textarea"
          aria-label={t("自定义指令")}
          rows={8}
          value={appendDraft}
          spellCheck={false}
          disabled={!appendFile || appendBlocked}
          onChange={(event) => setAppendDraft(event.target.value)}
        />
        <div className="personalization-meta">
          <span className={appendOver ? "personalization-over" : ""}>
            {t("{chars} 字符 · {bytes} / 65536 字节", { chars: appendDraft.length, bytes: appendBytes })}
          </span>
          {appendOver && <span className="personalization-over">{t("内容超过 64 KiB 上限，无法保存")}</span>}
        </div>
        <div className="personalization-actions">
          <button
            type="button"
            className="primary-btn personalization-append-save"
            disabled={!appendFile || savingKind !== null || appendBlocked || appendOver}
            onClick={() => void saveFile("append", appendDraft)}
          >
            <Save size={14} /> {savingKind === "append" ? t("保存中…") : t("保存")}
          </button>
          <button
            type="button"
            className="ghost-btn personalization-append-reset"
            disabled={!appendFile || savingKind !== null}
            onClick={() => void resetFile("append")}
          >
            <RotateCcw size={14} /> {t("恢复默认")}
          </button>
        </div>
      </div>

      <div className="personalization-section" data-section="personality">
        <button
          type="button"
          className="personalization-collapse"
          aria-expanded={styleOpen}
          onClick={() => (styleOpen ? setStyleOpen(false) : openStyle())}
        >
          {styleOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
          <span className="personalization-collapse-title">{t("自定义风格")}</span>
          <span className="settings-desc">{t("非空时覆盖回复风格预设")}</span>
        </button>
        {styleOpen && (
          <div className="personalization-collapse-body">
            {styleFile?.path && (
              <div className="settings-desc mono break personalization-path">{styleFile.path}</div>
            )}
            {styleFile?.error && (
              <div className="personalization-banner personalization-error" role="alert">
                {styleFile.error}
              </div>
            )}
            <textarea
              ref={styleTextareaRef}
              className="settings-textarea mono personalization-textarea"
              aria-label={t("自定义风格")}
              rows={8}
              value={styleDraft}
              spellCheck={false}
              disabled={!styleFile || styleBlocked}
              onChange={(event) => setStyleDraft(event.target.value)}
            />
            <div className="personalization-meta">
              <span className={styleOver ? "personalization-over" : ""}>
                {t("{chars} 字符 · {bytes} / 65536 字节", { chars: styleDraft.length, bytes: styleBytes })}
              </span>
              {styleOver && <span className="personalization-over">{t("内容超过 64 KiB 上限，无法保存")}</span>}
            </div>
            <div className="personalization-actions">
              <button
                type="button"
                className="primary-btn personalization-style-save"
                disabled={!styleFile || savingKind !== null || styleBlocked || styleOver}
                onClick={() => void saveFile("personality", styleDraft)}
              >
                <Save size={14} /> {savingKind === "personality" ? t("保存中…") : t("保存")}
              </button>
              <button
                type="button"
                className="ghost-btn personalization-style-reset"
                disabled={!styleFile || savingKind !== null}
                onClick={() => void resetFile("personality")}
              >
                <RotateCcw size={14} /> {t("恢复默认")}
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="personalization-section" data-section="welcome">
        <div className="settings-row personalization-welcome-row">
          <div className="settings-row-label">
            <div className="settings-label">{t("欢迎语")}</div>
            <div className="settings-desc">{t("当对话加载较慢时，用一句问候陪你等待。")}</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={welcomeOn}
            aria-label={t("加载时显示欢迎语")}
            className={`nt-switch personalization-welcome-switch ${welcomeOn ? "is-on" : ""}`}
            disabled={savingWelcome || !settings}
            onClick={() => void toggleWelcome()}
          >
            <span className="nt-switch-knob" />
          </button>
        </div>
      </div>
    </div>
  );
}
