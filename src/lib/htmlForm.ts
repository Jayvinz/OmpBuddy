export interface FormChoiceOption {
  value: string;
  label: string;
  checked: boolean;
  disabled: boolean;
}

export interface FormChoiceField {
  kind: "choice";
  index: number;
  name: string;
  label: string;
  multi: boolean;
  select: boolean;
  other: boolean;
  options: FormChoiceOption[];
}

export interface FormTextField {
  kind: "text";
  index: number;
  name: string;
  label: string;
  type: string;
  multiline: boolean;
  value: string;
  placeholder: string;
  rows: number;
}

export type FormField = FormChoiceField | FormTextField;

export interface FormCard {
  name: string;
  text: string;
  yes: string;
  no: string;
}

export type FormBlock =
  | { kind: "text"; text: string; heading?: boolean; pre?: boolean }
  | { kind: "field"; field: FormField }
  | { kind: "card"; card: FormCard };

export interface FormSection {
  title: string;
  blocks: FormBlock[];
}

export interface ParsedHtmlForm {
  sections: FormSection[];
  fields: FormField[];
  hidden: Array<[string, string]>;
  cards: FormCard[];
}

export interface FormState {
  choices: Record<number, number[]>;
  other: Record<number, string>;
  texts: Record<number, string>;
  cards: Record<string, boolean>;
}

const SKIP_TAGS = new Set([
  "head",
  "title",
  "meta",
  "link",
  "script",
  "style",
  "noscript",
  "template",
  "iframe",
  "button",
  "svg",
]);
const BLOCK_TAGS = new Set([
  "p",
  "div",
  "section",
  "article",
  "header",
  "footer",
  "main",
  "aside",
  "nav",
  "blockquote",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tfoot",
  "tr",
  "td",
  "th",
  "details",
  "summary",
  "figure",
  "figcaption",
  "address",
]);
const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "legend"]);
const CONTROL_SELECTOR = "input,select,textarea";
const INPUT_TYPES = new Set([
  "text",
  "search",
  "email",
  "url",
  "tel",
  "password",
  "number",
  "date",
  "time",
  "datetime-local",
  "month",
  "week",
  "color",
  "range",
]);
const SKIP_INPUT_TYPES = new Set(["button", "submit", "reset", "file", "image"]);

interface ParserState {
  form: ParsedHtmlForm;
  section: FormSection;
  sections: FormSection[];
  inline: string[];
  groups: Map<string, FormChoiceField>;
  labelFor: Map<string, Element>;
}

function emptyForm(): ParsedHtmlForm {
  return { sections: [], fields: [], hidden: [], cards: [] };
}

function tagOf(node: Node): string {
  return node.nodeType === 1 ? (node as Element).tagName.toLowerCase() : "";
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function labelText(label: Element): string {
  const clone = label.cloneNode(true) as Element;
  for (const control of Array.from(clone.querySelectorAll(`${CONTROL_SELECTOR},button,script,style,svg`))) {
    control.remove();
  }
  return normalize(clone.textContent ?? "");
}

function flushInline(state: ParserState, heading = false): void {
  const text = normalize(state.inline.join(" "));
  state.inline = [];
  if (text) state.section.blocks.push({ kind: "text", text, ...(heading ? { heading: true } : {}) });
}

function startSection(state: ParserState, title: string): void {
  flushInline(state);
  if (state.section.title || state.section.blocks.length > 0) {
    state.section = { title, blocks: [] };
    state.sections.push(state.section);
  } else {
    state.section.title = title;
  }
}

function resolveLabel(control: Element, state: ParserState, explicit?: string): string {
  if (explicit) return explicit;
  const id = control.getAttribute("id");
  const label = id ? state.labelFor.get(id) : undefined;
  if (label) return labelText(label);
  return normalize(control.getAttribute("aria-label") ?? control.getAttribute("title") ?? "");
}

function addChoiceOption(control: Element, state: ParserState, type: "radio" | "checkbox", explicit?: string): void {
  const name = control.getAttribute("name");
  if (!name) return;
  const key = `${type}\0${name}`;
  let field = state.groups.get(key);
  if (!field) {
    field = {
      kind: "choice",
      index: state.form.fields.length,
      name,
      label: "",
      multi: type === "checkbox",
      select: false,
      other: false,
      options: [],
    };
    state.form.fields.push(field);
    state.groups.set(key, field);
    state.section.blocks.push({ kind: "field", field });
  }
  const value = control.getAttribute("value") ?? "on";
  field.options.push({
    value,
    label: explicit || resolveLabel(control, state) || value,
    checked: control.hasAttribute("checked"),
    disabled: control.hasAttribute("disabled"),
  });
}

function processControl(control: Element, state: ParserState, explicitLabel?: string): void {
  const tag = tagOf(control);
  if (tag === "input") {
    const type = (control.getAttribute("type") || "text").toLowerCase();
    if (type === "hidden") {
      const name = control.getAttribute("name");
      if (name) state.form.hidden.push([name, control.getAttribute("value") ?? ""]);
      return;
    }
    if (SKIP_INPUT_TYPES.has(type)) return;
    if (type === "radio" || type === "checkbox") {
      addChoiceOption(control, state, type, explicitLabel);
      return;
    }
    const name = control.getAttribute("name");
    if (!name) return;
    const field: FormTextField = {
      kind: "text",
      index: state.form.fields.length,
      name,
      label: resolveLabel(control, state, explicitLabel),
      type: INPUT_TYPES.has(type) ? type : "text",
      multiline: false,
      value: control.getAttribute("value") ?? "",
      placeholder: control.getAttribute("placeholder") ?? "",
      rows: 1,
    };
    state.form.fields.push(field);
    state.section.blocks.push({ kind: "field", field });
    return;
  }

  if (tag === "textarea") {
    const name = control.getAttribute("name");
    if (!name) return;
    const parsedRows = Number.parseInt(control.getAttribute("rows") ?? "", 10);
    const field: FormTextField = {
      kind: "text",
      index: state.form.fields.length,
      name,
      label: resolveLabel(control, state, explicitLabel),
      type: "textarea",
      multiline: true,
      value: (control.textContent ?? "").replace(/^\r?\n/, ""),
      placeholder: control.getAttribute("placeholder") ?? "",
      rows: Number.isFinite(parsedRows) && parsedRows > 0 ? Math.min(parsedRows, 12) : 3,
    };
    state.form.fields.push(field);
    state.section.blocks.push({ kind: "field", field });
    return;
  }

  if (tag === "select") {
    const name = control.getAttribute("name");
    if (!name) return;
    const options: FormChoiceOption[] = Array.from(control.querySelectorAll("option")).map((option) => {
      const value = option.getAttribute("value") ?? normalize(option.textContent ?? "");
      return {
        value,
        label: normalize(option.textContent ?? "") || value,
        checked: option.hasAttribute("selected"),
        disabled: option.hasAttribute("disabled"),
      };
    });
    if (options.length === 0) return;
    const field: FormChoiceField = {
      kind: "choice",
      index: state.form.fields.length,
      name,
      label: resolveLabel(control, state, explicitLabel),
      multi: control.hasAttribute("multiple"),
      select: true,
      other: false,
      options,
    };
    state.form.fields.push(field);
    state.section.blocks.push({ kind: "field", field });
  }
}

function walkLabel(label: Element, state: ParserState): void {
  flushInline(state);
  const controls = Array.from(label.querySelectorAll(CONTROL_SELECTOR));
  if (controls.length === 0) {
    const target = label.getAttribute("for");
    if (target && state.labelFor.get(target) === label) return;
    const text = normalize(label.textContent ?? "");
    if (text) state.inline.push(text);
    return;
  }
  const text = labelText(label);
  for (const control of controls) processControl(control, state, text);
}

function walkFieldset(fieldset: Element, state: ParserState): void {
  const legend = Array.from(fieldset.children).find((child) => tagOf(child) === "legend");
  startSection(state, legend ? normalize(legend.textContent ?? "") : "");
  for (const child of Array.from(fieldset.childNodes)) {
    if (child !== legend) walkNode(child, state);
  }
  flushInline(state);
  state.section = { title: "", blocks: [] };
  state.sections.push(state.section);
}

function walkBooldeck(deck: Element, state: ParserState): void {
  const yes = normalize(deck.getAttribute("yes") ?? "") || "Yes";
  const no = normalize(deck.getAttribute("no") ?? "") || "No";
  for (const cardElement of Array.from(deck.querySelectorAll("card"))) {
    const name = cardElement.getAttribute("name");
    if (!name) continue;
    const card: FormCard = {
      name,
      text: normalize(cardElement.textContent ?? "") || name,
      yes: normalize(cardElement.getAttribute("yes") ?? "") || yes,
      no: normalize(cardElement.getAttribute("no") ?? "") || no,
    };
    state.form.cards.push(card);
    state.section.blocks.push({ kind: "card", card });
  }
}

function walkNode(node: Node, state: ParserState): void {
  if (node.nodeType === 3) {
    const text = (node as Text).data;
    if (text.trim()) state.inline.push(text);
    return;
  }
  if (node.nodeType !== 1) return;
  const element = node as Element;
  const tag = tagOf(element);
  if (SKIP_TAGS.has(tag)) return;
  if (tag === "br") {
    state.inline.push(" ");
    return;
  }
  if (tag === "hr") {
    flushInline(state);
    return;
  }
  if (tag === "input" || tag === "select" || tag === "textarea") {
    flushInline(state);
    processControl(element, state);
    return;
  }
  if (tag === "label") {
    walkLabel(element, state);
    return;
  }
  if (tag === "fieldset") {
    walkFieldset(element, state);
    return;
  }
  if (tag === "booldeck") {
    flushInline(state);
    walkBooldeck(element, state);
    return;
  }
  if (tag === "legend") {
    flushInline(state);
    const text = normalize(element.textContent ?? "");
    if (text) state.section.blocks.push({ kind: "text", text, heading: true });
    return;
  }
  if (tag === "pre") {
    flushInline(state);
    const text = (element.textContent ?? "").replace(/^\n/, "").replace(/\s+$/, "");
    if (text) state.section.blocks.push({ kind: "text", text, pre: true });
    return;
  }
  if (tag === "ul" || tag === "ol") {
    if (element.querySelector(CONTROL_SELECTOR)) {
      flushInline(state);
      walkChildren(element, state);
      flushInline(state);
      return;
    }
    flushInline(state);
    const items = Array.from(element.children)
      .filter((child) => tagOf(child) === "li")
      .map((item) => normalize(item.textContent ?? ""))
      .filter(Boolean);
    if (items.length > 0) state.section.blocks.push({ kind: "text", text: items.join("\n") });
    return;
  }
  if (tag === "img") {
    const alt = normalize(element.getAttribute("alt") ?? "");
    if (alt) state.inline.push(alt);
    return;
  }
  if (element.querySelector(CONTROL_SELECTOR) || element.querySelector("booldeck")) {
    flushInline(state);
    walkChildren(element, state);
    flushInline(state);
    return;
  }
  if (BLOCK_TAGS.has(tag) || HEADING_TAGS.has(tag) || tag === "form") {
    flushInline(state);
    const text = normalize(element.textContent ?? "");
    if (text) state.section.blocks.push({ kind: "text", text, ...(HEADING_TAGS.has(tag) ? { heading: true } : {}) });
    return;
  }
  const text = element.textContent ?? "";
  if (text.trim()) state.inline.push(text);
}

function walkChildren(parent: Node, state: ParserState): void {
  for (const child of Array.from(parent.childNodes)) walkNode(child, state);
}

/** Parse the first `<form>` in omp's form HTML into safe, renderable controls and sections. */
export function parseFormHtml(html: string): ParsedHtmlForm {
  if (typeof DOMParser === "undefined" || !html.trim()) return emptyForm();
  const document = new DOMParser().parseFromString(html, "text/html");
  const root = document.querySelector("form") ?? document.body;
  if (!root) return emptyForm();

  const labelFor = new Map<string, Element>();
  const ids = new Set<string>();
  for (const control of Array.from(root.querySelectorAll(CONTROL_SELECTOR))) {
    const id = control.getAttribute("id");
    if (id) ids.add(id);
  }
  for (const label of Array.from(root.querySelectorAll("label"))) {
    const target = label.getAttribute("for");
    if (target && ids.has(target) && !labelFor.has(target)) labelFor.set(target, label);
  }

  const firstSection: FormSection = { title: "", blocks: [] };
  const state: ParserState = {
    form: { sections: [], fields: [], hidden: [], cards: [] },
    section: firstSection,
    sections: [firstSection],
    inline: [],
    groups: new Map(),
    labelFor,
  };
  walkChildren(root, state);
  flushInline(state);

  for (const field of state.form.fields) {
    if (field.kind === "choice" && !field.select && field.options.length >= 2) {
      field.other = !field.options.some((option) => /^\s*other\b/i.test(option.label));
    }
  }
  state.form.sections = state.sections.filter((section) => section.title || section.blocks.length > 0);
  return state.form;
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
      if (field.multi && field.options.length > 1) value = typed ? [...values, typed] : values;
      else value = typed || values[0];
    }
    if (value !== undefined) entries.set(field.name, value);
  }
  for (const card of form.cards) {
    const verdict = state.cards[card.name];
    if (verdict !== undefined) entries.set(card.name, verdict);
  }
  return Object.fromEntries(entries);
}
