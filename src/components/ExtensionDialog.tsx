import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { AlertCircle, Check, ChevronRight, Circle, Copy, ExternalLink, ShieldCheck, X } from "lucide-react";
import { api, unwrap } from "../bridge";
import type { ExtensionUiRequest, Toast } from "../types";
import { isRecord } from "../lib/messages";
import { parseFormHtml, type ParsedHtmlForm } from "../lib/htmlForm";
import { t, type MessageKey } from "../lib/i18n";
import { HtmlFormDialog } from "./HtmlFormDialog";
import { useDialogA11y } from "./models-v2/a11y";

interface ExtensionDialogProps {
  workspace: string;
  request: ExtensionUiRequest;
  onDone: (requestId: string) => void;
  onToast: (kind: Toast["kind"], message: string, title?: string) => void;
  respond?: (response: Record<string, unknown>) => Promise<unknown>;
}

interface AskQuestion {
  id: string;
  question: string;
  header?: string;
  options: Array<{ label: string; description?: string; preview?: string }>;
  multi?: boolean;
  recommended?: number;
}

function parseQuestions(raw: unknown): AskQuestion[] {
  if (!Array.isArray(raw)) return [];
  const out: AskQuestion[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.id !== "string" || typeof item.question !== "string") continue;
    const options = Array.isArray(item.options)
      ? item.options
          .filter((o): o is Record<string, unknown> => isRecord(o) && typeof o.label === "string")
          .map((o) => ({
            label: String(o.label),
            description: typeof o.description === "string" ? o.description : undefined,
            preview: typeof o.preview === "string" && o.preview ? o.preview : undefined,
          }))
      : [];
    out.push({
      id: item.id,
      question: item.question,
      header: typeof item.header === "string" ? item.header : undefined,
      options,
      multi: item.multi === true,
      recommended: typeof item.recommended === "number" ? item.recommended : undefined,
    });
  }
  return out;
}

function clampIndex(value: number | undefined, count: number): number {
  if (count <= 0) return 0;
  const index = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : 0;
  return Math.max(0, Math.min(count - 1, index));
}

function baseName(filePath: string): string {
  const trimmed = filePath.replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

function hasFormContent(form: ParsedHtmlForm): boolean {
  return form.sections.length > 0 || form.fields.length > 0 || form.cards.length > 0 || form.hidden.length > 0;
}

const APPROVAL_LABELS: Record<string, MessageKey> = {
  Command: "命令",
  Path: "路径",
  Content: "内容",
  Arguments: "参数",
  Reason: "原因",
  Folder: "文件夹",
};

function localizeApprovalTitle(title: string): string {
  const lines = title.split("\n");
  const match = /^Allow tool:\s*(.+)$/i.exec(lines[0].trim());
  if (!match) return title;
  lines[0] = t("允许工具：{tool}", { tool: match[1] });
  for (let i = 1; i < lines.length; i++) {
    const label = /^([A-Za-z]+):\s*(.*)$/.exec(lines[i]);
    const key = label ? APPROVAL_LABELS[label[1]] : undefined;
    if (key) lines[i] = `${t(key)}：${label![2]}`;
  }
  return lines.join("\n");
}

function localizeApprovalOption(option: string): string {
  const raw = option.trim();
  const alwaysDir = /^Always Approve Directory:\s*(.+)$/i.exec(raw);
  if (alwaysDir) return t("始终批准目录：{path}", { path: alwaysDir[1] });
  const dir = /^Approve Directory:\s*(.+)$/i.exec(raw);
  if (dir) return t("批准目录：{path}", { path: dir[1] });
  const session = /^Approve (.+) for this session$/i.exec(raw);
  if (session) return t("本会话批准 {subject}", { subject: session[1] });
  if (/^Approve Once$/i.test(raw)) return t("批准一次");
  if (/^Approve$/i.test(raw)) return t("批准");
  if (/^Always Approve File$/i.test(raw)) return t("始终批准文件");
  if (/^Always Approve$/i.test(raw)) return t("始终批准");
  if (/^Approve File$/i.test(raw)) return t("批准文件");
  if (/^Deny$/i.test(raw)) return t("拒绝");
  return option;
}

export function ExtensionDialog({ workspace, request, onDone, onToast, respond }: ExtensionDialogProps) {
  const method = request.method;
  const selectOptions = method === "select" && Array.isArray(request.options) ? request.options : [];
  const selectDetails = method === "select" && Array.isArray(request.optionDetails) ? request.optionDetails : [];
  const questions = useMemo(() => parseQuestions(request.raw.questions), [request.raw.questions]);
  const formHtml =
    method === "form"
      ? typeof request.html === "string"
        ? request.html
        : typeof request.raw.html === "string"
          ? request.raw.html
          : ""
      : "";
  const parsedForm = useMemo(() => (method === "form" ? parseFormHtml(formHtml) : null), [method, formHtml]);

  const [selected, setSelected] = useState<number>(() => clampIndex(request.initialIndex, selectOptions.length));
  const [activeIndex, setActiveIndex] = useState<number>(() => clampIndex(request.initialIndex, selectOptions.length));
  const [text, setText] = useState<string>(request.prefill ?? "");
  const [askChecked, setAskChecked] = useState<Record<string, Set<string>>>({});
  const [askCustom, setAskCustom] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const optionButtonsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const cardRef = useRef<HTMLDivElement>(null);
  const isFormRequest = method === "form" && parsedForm !== null && hasFormContent(parsedForm);

  const send = async (payload: Record<string, unknown>) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const full = { type: "extension_ui_response", id: request.id, ...payload };
      if (respond) await respond(full);
      else await unwrap(api.uiResponse(workspace, full));
      onDone(request.id);
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err));
      setSubmitting(false);
    }
  };

  const cancel = () => void send({ cancelled: true });

  useDialogA11y(!isFormRequest, cancel, {
    ref: cardRef,
    initialFocus: false,
    handleEscape: false,
  });

  useEffect(() => {
    setSelected(clampIndex(request.initialIndex, selectOptions.length));
    setActiveIndex(clampIndex(request.initialIndex, selectOptions.length));
    setText(request.prefill ?? "");
    setAskChecked({});
    setAskCustom({});
    setSubmitting(false);
    // Reset all per-request state when the dialog identity changes.
  }, [request.id, request.initialIndex, request.prefill, selectOptions.length]);

  useEffect(() => {
    if (method !== "select") return;
    optionButtonsRef.current[activeIndex]?.focus();
  }, [method, request.id, activeIndex, selectOptions.length]);

  useEffect(() => {
    const needsFocus = method === "ask" || (method === "select" && selectOptions.length === 0);
    if (!needsFocus) return;
    const card = cardRef.current;
    if (!card || card.contains(document.activeElement)) return;
    const target = card.querySelector<HTMLElement>(
      ".ask-questions .dialog-option, .ask-questions input, .dialog-actions .primary-btn, .dialog-actions .ghost-btn",
    );
    target?.focus();
  }, [method, request.id, selectOptions.length]);

  useEffect(() => {
    if (method === "select" || method === "ask" || isFormRequest) return;
    const card = cardRef.current;
    if (!card || card.contains(document.activeElement)) return;
    const target = card.querySelector<HTMLElement>(
      method === "input" || method === "editor" ? ".dialog-input, .dialog-editor" : ".dialog-actions .primary-btn",
    );
    target?.focus();
  }, [method, request.id, isFormRequest]);

  useEffect(() => {
    if (isFormRequest) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing || event.keyCode === 229 || submitting) return;
      event.preventDefault();
      event.stopPropagation();
      cancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFormRequest, request.id, submitting]);

  const openPlanPath = async (filePath: string) => {
    try {
      await unwrap(api.openPath(filePath));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("打开失败"));
    }
  };

  const copyPlanPath = async (filePath: string) => {
    try {
      await unwrap(api.writeClipboard(filePath));
      onToast("success", t("已复制计划路径"));
    } catch (err) {
      onToast("error", err instanceof Error ? err.message : String(err), t("复制失败"));
    }
  };

  const rawTitle =
    request.title ||
    (method === "confirm"
      ? t("请确认")
      : method === "input"
        ? t("输入")
        : method === "editor"
          ? t("编辑")
          : t("需要你的确认"));
  const title = request.approval ? localizeApprovalTitle(rawTitle) : rawTitle;

  const renderTitle = () => (
    <div className="dialog-title">
      {request.approval && <ShieldCheck size={17} className="dialog-approval-icon" />}
      <span className="dialog-title-text">{title}</span>
    </div>
  );

  if (method === "select") {
    const options = selectOptions;
    const details = selectDetails;
    const checkbox = request.selectionMarker === "checkbox";
    const markableRaw =
      typeof request.markableCount === "number" && Number.isFinite(request.markableCount)
        ? Math.floor(request.markableCount)
        : options.length;
    const markableCount = Math.max(0, Math.min(options.length, markableRaw));
    const hasCheckedIndices = Array.isArray(request.checkedIndices);
    const checked = new Set<number>(
      (hasCheckedIndices ? request.checkedIndices ?? [] : []).filter(
        (index) => Number.isInteger(index) && index >= 0 && index < markableCount,
      ),
    );
    const planPath = typeof request.planFilePath === "string" ? request.planFilePath.trim() : "";

    const handleOptionKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
      if (options.length === 0) return;
      let next = index;
      if (event.key === "ArrowDown") next = Math.min(options.length - 1, index + 1);
      else if (event.key === "ArrowUp") next = Math.max(0, index - 1);
      else if (event.key === "Home") next = 0;
      else if (event.key === "End") next = options.length - 1;
      else if (event.key === "Enter" && !checkbox) {
        event.preventDefault();
        setActiveIndex(index);
        setSelected(index);
        void send({ value: options[index] });
        return;
      } else return;
      event.preventDefault();
      setActiveIndex(next);
      optionButtonsRef.current[next]?.focus();
    };

    return (
      <div className="dialog-overlay extension-dialog-overlay">
        <div
          className="dialog-card"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          ref={cardRef}
        >
          <div className="dialog-head">
            {renderTitle()}
            <button type="button" className="icon-plain" aria-label={t("取消")} onClick={cancel} disabled={submitting}>
              <X size={16} />
            </button>
          </div>
          {planPath && (
            <div className="dialog-plan">
              <div className="dialog-plan-path" title={planPath}>
                {baseName(planPath)}
              </div>
              <div className="dialog-plan-actions">
                <button
                  type="button"
                  className="ghost-btn dialog-plan-btn"
                  disabled={submitting}
                  onClick={() => void openPlanPath(planPath)}
                >
                  <ExternalLink size={13} /> {t("查看计划文件")}
                </button>
                <button
                  type="button"
                  className="ghost-btn dialog-plan-btn"
                  disabled={submitting}
                  onClick={() => void copyPlanPath(planPath)}
                >
                  <Copy size={13} /> {t("复制计划路径")}
                </button>
              </div>
            </div>
          )}
          <div className="dialog-options" role={checkbox ? "group" : "radiogroup"} aria-label={title}>
            {options.length === 0 && <div className="dialog-message">{t("没有可选项")}</div>}
            {options.map((option, index) => {
              const detail = details[index]?.description;
              const isMarkable = index < markableCount;
              const isChecked =
                isMarkable && (hasCheckedIndices ? checked.has(index) : !checkbox ? selected === index : false);
              return (
                <button
                  type="button"
                  key={`${option}-${index}`}
                  ref={(element) => {
                    optionButtonsRef.current[index] = element;
                  }}
                  disabled={submitting}
                  className={`dialog-option ${isChecked ? "is-selected" : ""} ${isMarkable ? "" : "dialog-option-action"} ${activeIndex === index ? "is-active" : ""}`}
                  onKeyDown={(event) => handleOptionKeyDown(event, index)}
                  onClick={() => {
                    setActiveIndex(index);
                    if (!checkbox) setSelected(index);
                    void send({ value: option });
                  }}
                >
                  {isMarkable && (
                    <span className="dialog-option-mark">
                      {checkbox ? (
                        isChecked ? (
                          <Check size={14} />
                        ) : (
                          <Circle size={14} />
                        )
                      ) : (
                        <span className={`radio-dot ${isChecked ? "is-on" : ""}`} />
                      )}
                    </span>
                  )}
                  <span className="dialog-option-body">
                    <span className="dialog-option-label">{request.approval ? localizeApprovalOption(option) : option}</span>
                    {detail && <span className="dialog-option-desc">{detail}</span>}
                  </span>
                  {(!checkbox || !isMarkable) && <ChevronRight size={14} className="dialog-option-arrow" />}
                </button>
              );
            })}
          </div>
          {checkbox && (
            <div className="dialog-hint">
              {markableCount < options.length
                ? t("已选择 {size} 项，点击底部操作项完成选择。", { size: checked.size })
                : t("点击选项继续。")}
            </div>
          )}
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" onClick={cancel} disabled={submitting}>
              {t("取消")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (method === "confirm") {
    return (
      <div className="dialog-overlay extension-dialog-overlay">
        <div
          className="dialog-card dialog-small"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          ref={cardRef}
        >
          <div className="dialog-head">
            {renderTitle()}
            <button type="button" className="icon-plain" aria-label={t("取消")} onClick={cancel} disabled={submitting}>
              <X size={16} />
            </button>
          </div>
          <div className="dialog-message">{request.message}</div>
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" onClick={() => void send({ confirmed: false })} disabled={submitting}>
              {t("取消")}
            </button>
            <button type="button" className="primary-btn" onClick={() => void send({ confirmed: true })} disabled={submitting}>
              {t("确认")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (method === "input" || method === "editor") {
    const editor = method === "editor";
    return (
      <div className="dialog-overlay extension-dialog-overlay">
        <div
          className={`dialog-card ${editor ? "" : "dialog-small"}`}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          ref={cardRef}
        >
          <div className="dialog-head">
            {renderTitle()}
            <button type="button" className="icon-plain" aria-label={t("取消")} onClick={cancel} disabled={submitting}>
              <X size={16} />
            </button>
          </div>
          {editor ? (
            <textarea
              className="dialog-editor"
              value={text}
              disabled={submitting}
              aria-label={title}
              onChange={(e) => setText(e.target.value)}
            />
          ) : (
            <input
              className="dialog-input"
              type={request.secret ? "password" : "text"}
              value={text}
              disabled={submitting}
              aria-label={title}
              placeholder={request.placeholder}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) void send({ value: text });
              }}
            />
          )}
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" onClick={cancel} disabled={submitting}>
              {t("取消")}
            </button>
            <button type="button" className="primary-btn" onClick={() => void send({ value: text })} disabled={submitting}>
              {t("确定")}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (method === "ask") {
    const toggle = (qid: string, label: string, multi: boolean) => {
      if (!multi) {
        setAskCustom((prev) => (prev[qid] ? { ...prev, [qid]: "" } : prev));
      }
      setAskChecked((prev) => {
        const next = { ...prev };
        const set = new Set(next[qid] ?? []);
        if (!multi) set.clear();
        if (set.has(label)) set.delete(label);
        else set.add(label);
        next[qid] = set;
        return next;
      });
    };
    const setCustom = (qid: string, multi: boolean, value: string) => {
      setAskCustom((prev) => ({ ...prev, [qid]: value }));
      if (!multi && value.trim()) {
        setAskChecked((prev) => (prev[qid]?.size ? { ...prev, [qid]: new Set() } : prev));
      }
    };
    const submitAsk = () => {
      if (questions.length === 0) return;
      const answers = questions.map((q) => {
        const custom = (askCustom[q.id] ?? "").trim();
        const chosen = askChecked[q.id] ?? new Set<string>();
        const selectedOptions = q.options.filter((opt) => chosen.has(opt.label)).map((opt) => opt.label);
        return {
          id: q.id,
          selectedOptions: !q.multi && custom ? [] : selectedOptions,
          ...(custom ? { customInput: custom } : {}),
        };
      });
      void send({ answers });
    };
    const askTitle = t("需要你回答几个问题");
    return (
      <div className="dialog-overlay extension-dialog-overlay">
        <div
          className="dialog-card"
          role="dialog"
          aria-modal="true"
          aria-label={askTitle}
          ref={cardRef}
        >
          <div className="dialog-head">
            <div className="dialog-title">
              <span className="dialog-title-text">{askTitle}</span>
            </div>
            <button type="button" className="icon-plain" aria-label={t("取消")} onClick={cancel} disabled={submitting}>
              <X size={16} />
            </button>
          </div>
          <div className="ask-questions">
            {questions.length === 0 && <div className="dialog-message">{t("没有可回答的问题")}</div>}
            {questions.map((q) => (
              <div className="ask-question" key={q.id}>
                {q.header && <div className="ask-question-header">{q.header}</div>}
                <div className="ask-question-title">{q.question}</div>
                {q.options.map((opt, i) => {
                  const isOn = askChecked[q.id]?.has(opt.label) ?? false;
                  return (
                    <div className="ask-option-item" key={`${opt.label}-${i}`}>
                      <button
                        type="button"
                        className={`dialog-option ${isOn ? "is-selected" : ""}`}
                        role={q.multi ? "checkbox" : "radio"}
                        aria-checked={isOn}
                        disabled={submitting}
                        onClick={() => toggle(q.id, opt.label, !!q.multi)}
                      >
                        <span className="dialog-option-mark">
                          {isOn ? <Check size={14} /> : <Circle size={14} />}
                        </span>
                        <span className="dialog-option-body">
                          <span className="dialog-option-label">
                            {opt.label}
                            {q.recommended === i && <span className="ask-recommended">{t("推荐")}</span>}
                          </span>
                          {opt.description && <span className="dialog-option-desc">{opt.description}</span>}
                        </span>
                      </button>
                      {opt.preview && (
                        <details className="ask-option-preview">
                          <summary>{t("预览")}</summary>
                          <pre>{opt.preview}</pre>
                        </details>
                      )}
                    </div>
                  );
                })}
                <input
                  className="dialog-input"
                  disabled={submitting}
                  value={askCustom[q.id] ?? ""}
                  placeholder={t("或输入自定义回答")}
                  aria-label={t("或输入自定义回答")}
                  onChange={(e) => setCustom(q.id, !!q.multi, e.target.value)}
                />
              </div>
            ))}
          </div>
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" onClick={cancel} disabled={submitting}>
              {t("取消")}
            </button>
            {questions.length > 0 && (
              <button type="button" className="primary-btn" onClick={submitAsk} disabled={submitting}>
                {t("提交")}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (isFormRequest && parsedForm) {
    return (
      <HtmlFormDialog
        form={parsedForm}
        busy={submitting}
        onSubmit={(data) => void send({ data })}
        onCancel={cancel}
      />
    );
  }

  // unknown / empty form: render the failure reason and let the user dismiss the request.
  return (
    <div className="dialog-overlay extension-dialog-overlay">
      <div
        className="dialog-card dialog-small"
        role="dialog"
        aria-modal="true"
        aria-label={t("不支持的交互请求")}
        ref={cardRef}
      >
        <div className="dialog-head">
          <div className="dialog-title">
            <AlertCircle size={16} />
            <span className="dialog-title-text">{t("不支持的交互请求")}</span>
          </div>
          <button type="button" className="icon-plain" aria-label={t("取消")} onClick={cancel} disabled={submitting}>
            <X size={16} />
          </button>
        </div>
        <div className="dialog-message">
          {t("omp 请求了 OmpBuddy 尚无法渲染的")}
          <code>{method}</code> {t("交互")}
          {typeof request.raw.html === "string" ? t("（HTML 表单）") : ""}
          {t("。已取消该请求。")}
        </div>
        <div className="dialog-actions">
          <button type="button" className="primary-btn" onClick={cancel} disabled={submitting}>
            {t("取消请求")}
          </button>
        </div>
      </div>
    </div>
  );
}
