import { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronRight, Circle, ShieldCheck, X } from "lucide-react";
import { api, unwrap } from "../bridge";
import type { ExtensionUiRequest, Toast } from "../types";
import { isRecord } from "../lib/messages";
import { parseFormHtml } from "../lib/htmlForm";
import { t } from "../lib/i18n";
import { HtmlFormDialog } from "./HtmlFormDialog";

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
  options: Array<{ label: string; description?: string }>;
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

export function ExtensionDialog({ workspace, request, onDone, onToast, respond }: ExtensionDialogProps) {
  const [selected, setSelected] = useState<number>(request.initialIndex ?? 0);
  const [text, setText] = useState<string>(request.prefill ?? "");
  const [askChecked, setAskChecked] = useState<Record<string, Set<string>>>({});
  const [askCustom, setAskCustom] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSelected(request.initialIndex ?? 0);
    setText(request.prefill ?? "");
    setAskChecked({});
    setAskCustom({});
    setSubmitting(false);
  }, [request.id, request.initialIndex, request.prefill]);

  const questions = useMemo(() => parseQuestions(request.raw.questions), [request.raw.questions]);
  const formHtml =
    request.method === "form"
      ? typeof request.html === "string"
        ? request.html
        : typeof request.raw.html === "string"
          ? request.raw.html
          : ""
      : "";
  const parsedForm = useMemo(() => (request.method === "form" ? parseFormHtml(formHtml) : null), [request.method, formHtml]);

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

  const method = request.method;
  const title = request.title || (method === "confirm" ? t("请确认") : method === "input" ? t("输入") : method === "editor" ? t("编辑") : t("需要你的确认"));

  if (method === "select") {
    const options = Array.isArray(request.options) ? request.options : [];
    const details = Array.isArray(request.optionDetails) ? request.optionDetails : [];
    const checkbox = request.selectionMarker === "checkbox";
    const markableCount = typeof request.markableCount === "number" ? request.markableCount : options.length;
    const checked = new Set<number>(Array.isArray(request.checkedIndices) ? request.checkedIndices : []);
    return (
      <div className="dialog-overlay">
        <div className="dialog-card">
          <div className="dialog-head">
            <div className="dialog-title">
              {request.approval && <ShieldCheck size={17} className="dialog-approval-icon" />}
              {title}
            </div>
            <button type="button" className="icon-plain" onClick={cancel}>
              <X size={16} />
            </button>
          </div>
          <div className="dialog-options">
            {options.map((option, index) => {
              const detail = details[index]?.description;
              const isChecked = checkbox ? checked.has(index) : selected === index;
              return (
                <button
                  type="button"
                  key={`${option}-${index}`}
                  className={`dialog-option ${isChecked ? "is-selected" : ""}`}
                  onMouseEnter={() => {
                    if (!checkbox) setSelected(index);
                  }}
                  onClick={() => {
                    if (checkbox) {
                      void send({ value: option });
                    } else {
                      setSelected(index);
                      void send({ value: option });
                    }
                  }}
                >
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
                  <span className="dialog-option-body">
                    <span className="dialog-option-label">{option}</span>
                    {detail && <span className="dialog-option-desc">{detail}</span>}
                  </span>
                  {!checkbox && <ChevronRight size={14} className="dialog-option-arrow" />}
                </button>
              );
            })}
            {checkbox && (
              <div className="dialog-hint">
                {markableCount < options.length
                  ? t("已选择 {size} 项，点击底部操作项完成选择。", { size: checked.size })
                  : t("点击选项继续。")}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (method === "confirm") {
    return (
      <div className="dialog-overlay">
        <div className="dialog-card dialog-small">
          <div className="dialog-head">
            <div className="dialog-title">{title}</div>
            <button type="button" className="icon-plain" onClick={cancel}>
              <X size={16} />
            </button>
          </div>
          <div className="dialog-message">{request.message}</div>
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" onClick={() => void send({ confirmed: false })}>
              {t("取消")}</button>
            <button type="button" className="primary-btn" onClick={() => void send({ confirmed: true })}>
              {t("确认")}</button>
          </div>
        </div>
      </div>
    );
  }

  if (method === "input" || method === "editor") {
    const editor = method === "editor";
    return (
      <div className="dialog-overlay">
        <div className={`dialog-card ${editor ? "" : "dialog-small"}`}>
          <div className="dialog-head">
            <div className="dialog-title">{title}</div>
            <button type="button" className="icon-plain" onClick={cancel}>
              <X size={16} />
            </button>
          </div>
          {editor ? (
            <textarea
              className="dialog-editor"
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          ) : (
            <input
              className="dialog-input"
              autoFocus
              type={request.secret ? "password" : "text"}
              value={text}
              placeholder={request.placeholder}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void send({ value: text });
              }}
            />
          )}
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" onClick={cancel}>
              {t("取消")}</button>
            <button type="button" className="primary-btn" onClick={() => void send({ value: text })}>
              {t("确定")}</button>
          </div>
        </div>
      </div>
    );
  }

  if (method === "ask") {
    const toggle = (qid: string, label: string, multi: boolean) => {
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
    const submitAsk = () => {
      const answers = questions.map((q) => {
        const custom = askCustom[q.id]?.trim();
        const selectedOptions = Array.from(askChecked[q.id] ?? []);
        return {
          id: q.id,
          selectedOptions: !q.multi && custom ? [] : selectedOptions,
          ...(custom ? { customInput: custom } : {}),
        };
      });
      void send({ answers });
    };
    return (
      <div className="dialog-overlay">
        <div className="dialog-card">
          <div className="dialog-head">
            <div className="dialog-title">{t("需要你回答几个问题")}</div>
            <button type="button" className="icon-plain" onClick={cancel}>
              <X size={16} />
            </button>
          </div>
          <div className="ask-questions">
            {questions.map((q) => (
              <div className="ask-question" key={q.id}>
                <div className="ask-question-title">{q.question}</div>
                {q.options.map((opt, i) => {
                  const isOn = askChecked[q.id]?.has(opt.label) ?? false;
                  return (
                    <button
                      type="button"
                      key={opt.label}
                      className={`dialog-option ${isOn ? "is-selected" : ""}`}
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
                  );
                })}
                <input
                  className="dialog-input"
                  value={askCustom[q.id] ?? ""}
                  placeholder={t("或输入自定义回答")}
                  onChange={(e) => setAskCustom((prev) => ({ ...prev, [q.id]: e.target.value }))}
                />
              </div>
            ))}
          </div>
          <div className="dialog-actions">
            <button type="button" className="ghost-btn" onClick={cancel}>
              {t("取消")}</button>
            <button type="button" className="primary-btn" onClick={submitAsk}>
              {t("提交")}</button>
          </div>
        </div>
      </div>
    );
  }

  if (request.method === "form" && parsedForm && (parsedForm.fields.length > 0 || parsedForm.cards.length > 0)) {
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
    <div className="dialog-overlay">
      <div className="dialog-card dialog-small">
        <div className="dialog-head">
          <div className="dialog-title">
            <AlertCircle size={16} /> {t("不支持的交互请求")}</div>
          <button type="button" className="icon-plain" onClick={cancel}>
            <X size={16} />
          </button>
        </div>
        <div className="dialog-message">
          {t("omp 请求了 OmpBuddy 尚无法渲染的")}<code>{method}</code> {t("交互")}{typeof request.raw.html === "string" ? t("（HTML 表单）") : ""}{t("。已取消该请求。")}</div>
        <div className="dialog-actions">
          <button type="button" className="primary-btn" onClick={cancel}>
            {t("取消请求")}</button>
        </div>
      </div>
    </div>
  );
}
