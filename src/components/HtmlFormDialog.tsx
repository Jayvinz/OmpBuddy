import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Check, ChevronLeft, ChevronRight, Pencil, X } from "lucide-react";
import {
  buildFormData,
  initialFormState,
  validateForm,
  type FormChoiceField,
  type FormFieldError,
  type FormState,
  type ParsedHtmlForm,
} from "../lib/htmlForm";
import { t } from "../lib/i18n";
import { useDialogA11y } from "./models-v2/a11y";

interface HtmlFormDialogProps {
  form: ParsedHtmlForm;
  busy: boolean;
  onSubmit: (data: Record<string, unknown>) => void;
  onCancel: () => void;
}

const EMPTY_SECTION = { title: "", blocks: [] };

function errorMessage(error: FormFieldError): string {
  switch (error.code) {
    case "required":
      return t("此项必填");
    case "chooseAtLeastOne":
      return t("请选择至少一项");
    case "notANumber":
      return t("请输入数字");
    case "min":
      return t("不能小于 {min}", { min: error.value ?? "" });
    case "max":
      return t("不能大于 {max}", { max: error.value ?? "" });
    case "minLength":
      return t("至少输入 {minLength} 个字符", { minLength: error.value ?? "" });
    case "maxLength":
      return t("最多输入 {maxLength} 个字符", { maxLength: error.value ?? "" });
    case "email":
      return t("请输入有效的邮箱地址");
    case "url":
      return t("请输入完整的 URL");
    case "pattern":
      return t("需匹配 {pattern}", { pattern: error.value ?? "" });
  }
}

export function HtmlFormDialog({ form, busy, onSubmit, onCancel }: HtmlFormDialogProps) {
  const [state, setState] = useState<FormState>(() => initialFormState(form));
  const [page, setPage] = useState(0);
  const [touched, setTouched] = useState<Set<number>>(() => new Set());
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const fieldRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;

  useDialogA11y(true, () => cancelRef.current(), {
    ref: cardRef,
    initialFocus: false,
    handleEscape: false,
  });

  const sections = form.sections.length > 0 ? form.sections : [EMPTY_SECTION];
  const currentPage = Math.min(page, sections.length - 1);
  const section = sections[currentPage];
  const questionId = `form-question-${currentPage}`;
  const errors = useMemo(() => validateForm(form, state), [form, state]);
  const errorCount = Object.keys(errors).length;

  const firstTextIndex = section.blocks.findIndex((block) => block.kind === "text");
  const question =
    section.title ||
    (firstTextIndex >= 0 && section.blocks[firstTextIndex].kind === "text"
      ? section.blocks[firstTextIndex].text
      : t("需要你回答几个问题"));
  const visibleBlocks = firstTextIndex >= 0 && !section.title ? section.blocks.filter((_, index) => index !== firstTextIndex) : section.blocks;

  const fieldIndicesOnPage = (pageIndex: number): number[] => {
    const target = sections[pageIndex];
    if (!target) return [];
    return target.blocks.flatMap((block) => (block.kind === "field" ? [block.field.index] : []));
  };

  const focusField = (fieldIndex: number) => {
    const container = fieldRefs.current[fieldIndex];
    const control = container?.querySelector<HTMLElement>(
      "input:not(:disabled), select:not(:disabled), textarea:not(:disabled), button:not(:disabled)",
    );
    (control ?? cardRef.current?.querySelector<HTMLElement>(".form-dock-submit"))?.focus();
  };

  const focusPage = (pageIndex: number) => {
    const indices = fieldIndicesOnPage(pageIndex);
    const firstError = form.fields.find((field) => indices.includes(field.index) && errors[field.index]);
    if (firstError) {
      focusField(firstError.index);
      return;
    }
    const firstField = form.fields.find((field) => indices.includes(field.index));
    if (firstField) {
      focusField(firstField.index);
      return;
    }
    cardRef.current?.querySelector<HTMLElement>(".form-dock-submit")?.focus();
  };

  useEffect(() => {
    focusPage(currentPage);
    // Only move focus when the page or form changes, never on every state edit.
  }, [currentPage, form]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && event.keyCode !== 229 && !busy) {
        event.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy]);

  const touchField = (fieldIndex: number) => {
    setTouched((prev) => {
      if (prev.has(fieldIndex)) return prev;
      const next = new Set(prev);
      next.add(fieldIndex);
      return next;
    });
  };

  const touchPage = (pageIndex: number) => {
    const indices = fieldIndicesOnPage(pageIndex);
    if (indices.length === 0) return;
    setTouched((prev) => {
      const next = new Set(prev);
      for (const index of indices) next.add(index);
      return next;
    });
  };

  const goToPage = (nextPage: number) => {
    if (busy) return;
    touchPage(currentPage);
    setPage(Math.max(0, Math.min(sections.length - 1, nextPage)));
  };

  const setChoice = (field: FormChoiceField, optionIndex: number) => {
    setConfirmSubmit(false);
    touchField(field.index);
    setState((prev) => {
      const current = prev.choices[field.index] ?? [];
      const next = field.multi
        ? current.includes(optionIndex)
          ? current.filter((item) => item !== optionIndex)
          : [...current, optionIndex]
        : [optionIndex];
      return {
        ...prev,
        choices: { ...prev.choices, [field.index]: next },
        other: field.multi ? prev.other : { ...prev.other, [field.index]: "" },
      };
    });
  };

  const setOther = (field: FormChoiceField, text: string) => {
    setConfirmSubmit(false);
    touchField(field.index);
    setState((prev) => ({
      ...prev,
      other: { ...prev.other, [field.index]: text },
      choices: field.multi
        ? prev.choices
        : { ...prev.choices, [field.index]: text.trim() ? [] : (prev.choices[field.index] ?? []) },
    }));
  };

  const setText = (fieldIndex: number, text: string) => {
    setConfirmSubmit(false);
    setState((prev) => ({ ...prev, texts: { ...prev.texts, [fieldIndex]: text } }));
  };

  const setCard = (name: string, value: boolean) => {
    setConfirmSubmit(false);
    setState((prev) => {
      const cards = { ...prev.cards };
      if (cards[name] === value) delete cards[name];
      else cards[name] = value;
      return { ...prev, cards };
    });
  };

  const handleSubmit = () => {
    if (busy) return;
    if (errorCount === 0) {
      onSubmit(buildFormData(form, state));
      return;
    }
    if (!confirmSubmit) {
      const all = new Set<number>();
      for (const field of form.fields) all.add(field.index);
      setTouched(all);
      setConfirmSubmit(true);
      const firstErrorField = form.fields.find((field) => errors[field.index]);
      if (firstErrorField) {
        const targetPage = sections.findIndex((item) =>
          item.blocks.some((block) => block.kind === "field" && block.field.index === firstErrorField.index),
        );
        if (targetPage >= 0 && targetPage !== currentPage) setPage(targetPage);
        else focusField(firstErrorField.index);
      }
      return;
    }
    onSubmit(buildFormData(form, state));
  };

  const submitLabel = confirmSubmit && errorCount > 0 ? t("仍然提交") : t("提交");

  return (
    <div className="form-dock" role="presentation">
      <div
        className="form-dock-card"
        role="dialog"
        aria-modal="true"
        aria-label={question}
        aria-busy={busy || undefined}
        ref={cardRef}
      >
        <div className="form-dock-head">
          <div className="form-dock-question" id={questionId}>{question}</div>
          <div className="form-dock-nav">
            <button
              type="button"
              className="form-dock-nav-btn"
              aria-label={t("上一步")}
              disabled={busy || currentPage <= 0}
              onClick={() => goToPage(currentPage - 1)}
            >
              <ChevronLeft size={14} />
            </button>
            <span className="form-dock-page">
              {currentPage + 1}/{sections.length}
            </span>
            <button
              type="button"
              className="form-dock-nav-btn"
              aria-label={t("下一步")}
              disabled={busy || currentPage >= sections.length - 1}
              onClick={() => goToPage(currentPage + 1)}
            >
              <ChevronRight size={14} />
            </button>
            <button type="button" className="form-dock-close" aria-label={t("取消")} onClick={onCancel} disabled={busy}>
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="form-dock-body">
          {visibleBlocks.map((block, blockIndex) => {
            if (block.kind === "text") {
              return (
                <div
                  key={blockIndex}
                  className={`form-dock-text ${block.heading ? "is-heading" : ""} ${block.pre ? "is-pre" : ""}`}
                >
                  {block.text}
                </div>
              );
            }

            if (block.kind === "card") {
              const card = block.card;
              const answer = state.cards[card.name];
              return (
                <div className="form-dock-field" key={blockIndex}>
                  <div className="form-dock-text">{card.text}</div>
                  <div className="form-dock-options" role="radiogroup" aria-label={card.text}>
                    {[true, false].map((value, optionIndex) => {
                      const on = answer === value;
                      return (
                        <button
                          type="button"
                          key={String(value)}
                          role="radio"
                          aria-checked={on}
                          disabled={busy}
                          className={`form-dock-row ${on ? "is-selected" : ""}`}
                          onClick={() => setCard(card.name, value)}
                        >
                          <span className="form-dock-row-num">{optionIndex + 1}</span>
                          <span className="form-dock-row-label">{value ? card.yes : card.no}</span>
                          <ChevronRight size={15} className="form-dock-row-arrow" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const field = block.field;
            const fieldId = `form-field-${field.index}`;
            const labelId = `${fieldId}-label`;
            const errorId = `${fieldId}-error`;
            const error = errors[field.index];
            const shownError = touched.has(field.index) ? error : undefined;
            const errorText = shownError ? errorMessage(shownError) : "";
            const describedBy = shownError ? errorId : undefined;
            const setFieldRef = (element: HTMLDivElement | null) => {
              fieldRefs.current[field.index] = element;
            };

            if (field.kind === "text") {
              const value = state.texts[field.index] ?? "";
              return (
                <div className="form-dock-field" key={`field-${field.index}`} ref={setFieldRef}>
                  {field.label && (
                    <label className="form-dock-field-label" htmlFor={fieldId} id={labelId}>
                      {field.label}
                    </label>
                  )}
                  {field.multiline ? (
                    <textarea
                      id={fieldId}
                      className="form-dock-input form-dock-textarea"
                      rows={field.rows}
                      disabled={busy}
                      value={value}
                      placeholder={field.placeholder}
                      aria-required={field.required || undefined}
                      aria-invalid={shownError ? true : undefined}
                      aria-describedby={describedBy}
                      onChange={(event) => setText(field.index, event.target.value)}
                      onBlur={() => touchField(field.index)}
                    />
                  ) : (
                    <input
                      id={fieldId}
                      className="form-dock-input"
                      type={field.type}
                      disabled={busy}
                      value={value}
                      placeholder={field.placeholder}
                      aria-required={field.required || undefined}
                      aria-invalid={shownError ? true : undefined}
                      aria-describedby={describedBy}
                      onChange={(event) => setText(field.index, event.target.value)}
                      onBlur={() => touchField(field.index)}
                    />
                  )}
                  {shownError && (
                    <div className="form-dock-error" id={errorId}>
                      {errorText}
                    </div>
                  )}
                </div>
              );
            }

            const selected = state.choices[field.index] ?? [];
            const selectSingle = field.select && !field.multi;
            return (
              <div className="form-dock-field" key={`field-${field.index}`} ref={setFieldRef}>
                {field.label &&
                  (selectSingle ? (
                    <label className="form-dock-field-label" htmlFor={fieldId} id={labelId}>
                      {field.label}
                    </label>
                  ) : (
                    <div className="form-dock-field-label" id={labelId}>
                      {field.label}
                    </div>
                  ))}
                {selectSingle ? (
                  <select
                    id={fieldId}
                    className="form-dock-input form-dock-select"
                    disabled={busy}
                    value={field.options[selected[0] ?? -1]?.value ?? ""}
                    aria-required={field.required || undefined}
                    aria-invalid={shownError ? true : undefined}
                    aria-describedby={describedBy}
                    onChange={(event) => setChoice(field, event.target.selectedIndex)}
                    onBlur={() => touchField(field.index)}
                  >
                    {field.options.map((option, optionIndex) => (
                      <option key={`${option.value}-${optionIndex}`} value={option.value} disabled={option.disabled}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div
                    className="form-dock-options"
                    role={field.multi ? "group" : "radiogroup"}
                    aria-labelledby={field.label ? labelId : questionId}
                    aria-required={field.required || undefined}
                    aria-invalid={shownError ? true : undefined}
                    aria-describedby={describedBy}
                  >
                    {field.options.map((option, optionIndex) => {
                      const on = selected.includes(optionIndex);
                      return (
                        <button
                          type="button"
                          key={`${option.value}-${optionIndex}`}
                          role={field.multi ? "checkbox" : "radio"}
                          aria-checked={on}
                          disabled={busy || option.disabled}
                          className={`form-dock-row ${on ? "is-selected" : ""}`}
                          onClick={() => setChoice(field, optionIndex)}
                        >
                          <span className="form-dock-row-num">{optionIndex + 1}</span>
                          <span className="form-dock-row-label">{option.label}</span>
                          {field.multi ? (
                            on && <Check size={15} className="form-dock-row-arrow" />
                          ) : (
                            <ChevronRight size={15} className="form-dock-row-arrow" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
                {field.other && (
                  <label className="form-dock-other">
                    <Pencil size={14} className="form-dock-other-icon" />
                    <input
                      className="form-dock-other-input"
                      disabled={busy}
                      value={state.other[field.index] ?? ""}
                      placeholder={t("或输入自定义回答")}
                      aria-label={t("或输入自定义回答")}
                      aria-invalid={shownError ? true : undefined}
                      aria-describedby={describedBy}
                      onChange={(event) => setOther(field, event.target.value)}
                      onBlur={() => touchField(field.index)}
                    />
                  </label>
                )}
                {shownError && (
                  <div className="form-dock-error" id={errorId}>
                    {errorText}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="form-dock-actions">
          {confirmSubmit && errorCount > 0 && (
            <div className="form-dock-warning" role="status">
              {t("仍有 {count} 项未通过校验，点击「仍然提交」继续", { count: errorCount })}
            </div>
          )}
          <button
            type="button"
            className="form-dock-submit"
            aria-label={submitLabel}
            title={submitLabel}
            onClick={handleSubmit}
            disabled={busy}
          >
            <ArrowUp size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
