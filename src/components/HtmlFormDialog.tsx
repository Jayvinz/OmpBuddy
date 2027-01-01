import { useState } from "react";
import { ArrowUp, Check, ChevronLeft, ChevronRight, Pencil, X } from "lucide-react";
import { buildFormData, initialFormState, type FormChoiceField, type FormState, type ParsedHtmlForm } from "../lib/htmlForm";
import { t } from "../lib/i18n";

interface HtmlFormDialogProps {
  form: ParsedHtmlForm;
  busy: boolean;
  onSubmit: (data: Record<string, unknown>) => void;
  onCancel: () => void;
}

const EMPTY_SECTION = { title: "", blocks: [] };

export function HtmlFormDialog({ form, busy, onSubmit, onCancel }: HtmlFormDialogProps) {
  const [state, setState] = useState<FormState>(() => initialFormState(form));
  const [page, setPage] = useState(0);
  const sections = form.sections.length > 0 ? form.sections : [EMPTY_SECTION];
  const currentPage = Math.min(page, sections.length - 1);
  const section = sections[currentPage];

  const firstTextIndex = section.blocks.findIndex((block) => block.kind === "text");
  const question =
    section.title ||
    (firstTextIndex >= 0 && section.blocks[firstTextIndex].kind === "text"
      ? section.blocks[firstTextIndex].text
      : t("需要你回答几个问题"));
  const visibleBlocks = firstTextIndex >= 0 && !section.title ? section.blocks.filter((_, index) => index !== firstTextIndex) : section.blocks;

  const setChoice = (field: FormChoiceField, optionIndex: number) => {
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
    setState((prev) => ({
      ...prev,
      other: { ...prev.other, [field.index]: text },
      choices: field.multi
        ? prev.choices
        : { ...prev.choices, [field.index]: text.trim() ? [] : (prev.choices[field.index] ?? []) },
    }));
  };

  const setText = (fieldIndex: number, text: string) => {
    setState((prev) => ({ ...prev, texts: { ...prev.texts, [fieldIndex]: text } }));
  };

  const setCard = (name: string, value: boolean) => {
    setState((prev) => {
      const cards = { ...prev.cards };
      if (cards[name] === value) delete cards[name];
      else cards[name] = value;
      return { ...prev, cards };
    });
  };

  return (
    <div className="form-dock" role="presentation">
      <div className="form-dock-card" role="dialog" aria-label={question}>
        <div className="form-dock-head">
          <div className="form-dock-question">{question}</div>
          <div className="form-dock-nav">
            <button
              type="button"
              className="form-dock-nav-btn"
              aria-label={t("上一步")}
              disabled={busy || currentPage <= 0}
              onClick={() => setPage(Math.max(0, currentPage - 1))}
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
              onClick={() => setPage(Math.min(sections.length - 1, currentPage + 1))}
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
                  <div className="form-dock-options" role="radiogroup">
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
            if (field.kind === "text") {
              const value = state.texts[field.index] ?? "";
              return (
                <div className="form-dock-field" key={`field-${field.index}`}>
                  {field.label && <div className="form-dock-field-label">{field.label}</div>}
                  {field.multiline ? (
                    <textarea
                      className="form-dock-input form-dock-textarea"
                      rows={field.rows}
                      disabled={busy}
                      value={value}
                      placeholder={field.placeholder}
                      onChange={(event) => setText(field.index, event.target.value)}
                    />
                  ) : (
                    <input
                      className="form-dock-input"
                      type={field.type}
                      disabled={busy}
                      value={value}
                      placeholder={field.placeholder}
                      onChange={(event) => setText(field.index, event.target.value)}
                    />
                  )}
                </div>
              );
            }

            const selected = state.choices[field.index] ?? [];
            return (
              <div className="form-dock-field" key={`field-${field.index}`}>
                {field.label && <div className="form-dock-field-label">{field.label}</div>}
                {field.select && !field.multi ? (
                  <select
                    className="form-dock-input form-dock-select"
                    disabled={busy}
                    value={field.options[selected[0] ?? -1]?.value ?? ""}
                    onChange={(event) => setChoice(field, event.target.selectedIndex)}
                  >
                    {field.options.map((option, optionIndex) => (
                      <option key={`${option.value}-${optionIndex}`} value={option.value} disabled={option.disabled}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="form-dock-options" role={field.multi ? "group" : "radiogroup"}>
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
                      onChange={(event) => setOther(field, event.target.value)}
                    />
                  </label>
                )}
              </div>
            );
          })}
        </div>

        <div className="form-dock-actions">
          <button
            type="button"
            className="form-dock-submit"
            aria-label={t("提交")}
            title={t("提交")}
            onClick={() => onSubmit(buildFormData(form, state))}
            disabled={busy}
          >
            <ArrowUp size={18} />
          </button>
        </div>
      </div>
    </div>
  );
}
