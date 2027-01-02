import type { FormChoiceField, ParsedHtmlForm } from "../../electron/shared/html-form";

export type {
  FormChoiceOption,
  FormChoiceField,
  FormTextField,
  FormField,
  FormCard,
  FormBlock,
  FormSection,
  ParsedHtmlForm,
} from "../../electron/shared/html-form";
export { hasFormContent, parseFormHtml } from "../../electron/shared/html-form";

export interface FormState {
  choices: Record<number, number[]>;
  other: Record<number, string>;
  texts: Record<number, string>;
  cards: Record<string, boolean>;
}

export type FormFieldErrorCode =
  | "required"
  | "chooseAtLeastOne"
  | "notANumber"
  | "min"
  | "max"
  | "minLength"
  | "maxLength"
  | "email"
  | "url"
  | "pattern";

export interface FormFieldError {
  code: FormFieldErrorCode;
  value?: number | string;
}

export function initialFormState(form: ParsedHtmlForm): FormState {
  const choices: Record<number, number[]> = {};
  const texts: Record<number, string> = {};
  for (const field of form.fields) {
    if (field.kind === "text") {
      texts[field.index] = field.value;
      continue;
    }
    const checked = field.options.flatMap((option, index) =>
      option.checked && !option.disabled ? [index] : [],
    );
    if (field.multi) {
      choices[field.index] = checked;
    } else if (checked.length > 0) {
      choices[field.index] = [checked[checked.length - 1]];
    } else if (field.select) {
      const first = field.options.findIndex((option) => !option.disabled);
      choices[field.index] = first >= 0 ? [first] : [];
    } else {
      choices[field.index] = [];
    }
  }
  return { choices, other: {}, texts, cards: {} };
}

export function buildFormData(form: ParsedHtmlForm, state: FormState): Record<string, unknown> {
  const entries = new Map<string, unknown>();
  for (const [name, value] of form.hidden) entries.set(name, value);
  for (const field of form.fields) {
    if (!field.name) continue;
    let value: string | string[] | undefined;
    if (field.kind === "text") {
      value = state.texts[field.index] ?? "";
    } else {
      const selected = state.choices[field.index] ?? [];
      const values = field.options
        .flatMap((option, index) => (!option.disabled && selected.includes(index) ? [option.value] : []));
      const typed = field.other ? (state.other[field.index] ?? "").trim() : "";
      if (field.multi && field.options.length > 1) value = typed && !values.includes(typed) ? [...values, typed] : values;
      else value = typed || values[0];
    }
    if (value !== undefined) entries.set(field.name, value);
  }
  for (const card of form.cards) {
    if (!card.name) continue;
    const verdict = state.cards[card.name];
    if (verdict !== undefined) entries.set(card.name, verdict);
  }
  return Object.fromEntries(entries);
}

function hasChoiceValue(field: FormChoiceField, state: FormState): boolean {
  const selected = state.choices[field.index] ?? [];
  const hasOption = field.options.some((option, index) => !option.disabled && selected.includes(index));
  const typed = field.other ? (state.other[field.index] ?? "").trim() : "";
  return hasOption || typed !== "";
}

function urlIsValid(text: string): boolean {
  const canParse: unknown = Reflect.get(URL, "canParse");
  if (typeof canParse === "function") return canParse.call(URL, text) === true;
  try {
    new URL(text);
    return true;
  } catch {
    return false;
  }
}

function compilePattern(pattern: string): RegExp | undefined {
  try {
    return new RegExp(`^(?:${pattern})$`, "v");
  } catch {
    return undefined;
  }
}

/** Validate one field (error display only; RPC accepts warned submissions). */
export function validateField(form: ParsedHtmlForm, state: FormState, fieldIndex: number): FormFieldError | undefined {
  const field = form.fields.find((item) => item.index === fieldIndex);
  if (!field) return undefined;
  if (field.kind === "choice") {
    if (!field.required || hasChoiceValue(field, state)) return undefined;
    return { code: field.multi && field.options.length > 1 ? "chooseAtLeastOne" : "required" };
  }
  const text = state.texts[field.index] ?? "";
  if (text.trim() === "") return field.required ? { code: "required" } : undefined;
  if (field.type === "number" || field.type === "range") {
    const number = Number(text);
    if (!Number.isFinite(number)) return { code: "notANumber" };
    if (field.min !== undefined && number < field.min) return { code: "min", value: field.min };
    if (field.max !== undefined && number > field.max) return { code: "max", value: field.max };
  }
  if (field.minLength !== undefined && text.length < field.minLength) {
    return { code: "minLength", value: field.minLength };
  }
  if (field.maxLength !== undefined && text.length > field.maxLength) {
    return { code: "maxLength", value: field.maxLength };
  }
  if (field.type === "email" && !/^[^\s@]+@[^\s@]+$/.test(text)) return { code: "email" };
  if (field.type === "url" && !urlIsValid(text)) return { code: "url" };
  if (field.pattern) {
    const pattern = compilePattern(field.pattern);
    if (pattern && !pattern.test(text)) return { code: "pattern", value: field.pattern };
  }
  return undefined;
}

export function validateForm(form: ParsedHtmlForm, state: FormState): Record<number, FormFieldError> {
  const errors: Record<number, FormFieldError> = {};
  for (const field of form.fields) {
    const error = validateField(form, state, field.index);
    if (error) errors[field.index] = error;
  }
  return errors;
}
