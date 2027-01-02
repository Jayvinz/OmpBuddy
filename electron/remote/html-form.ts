import { parse } from "parse5";

export interface RemoteFormChoiceOption {
  value: string;
  label: string;
  checked: boolean;
  disabled: boolean;
}

export interface RemoteFormChoiceField {
  kind: "choice";
  index: number;
  name: string;
  label: string;
  multi: boolean;
  select: boolean;
  other: boolean;
  required: boolean;
  options: RemoteFormChoiceOption[];
}

export interface RemoteFormTextField {
  kind: "text";
  index: number;
  name: string;
  label: string;
  type: string;
  multiline: boolean;
  value: string;
  placeholder: string;
  rows: number;
  required: boolean;
  min?: number;
  max?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
}

export type RemoteFormField = RemoteFormChoiceField | RemoteFormTextField;

export interface RemoteFormCard {
  name: string;
  text: string;
  yes: string;
  no: string;
}

export type RemoteFormBlock =
  | { kind: "text"; text: string; heading?: boolean; pre?: boolean }
  | { kind: "field"; field: RemoteFormField }
  | { kind: "card"; card: RemoteFormCard };

export interface RemoteFormSection {
  title: string;
  blocks: RemoteFormBlock[];
}

export interface ParsedHtmlForm {
  sections: RemoteFormSection[];
  fields: RemoteFormField[];
  hidden: Array<[string, string]>;
  cards: RemoteFormCard[];
}

interface AstNode {
  nodeName: string;
  tagName?: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: AstNode[];
  value?: string;
}

interface ParserState {
  form: ParsedHtmlForm;
  section: RemoteFormSection;
  sections: RemoteFormSection[];
  inline: string[];
  groups: Map<string, RemoteFormChoiceField>;
  labelFor: Map<string, AstNode>;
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
const CONTROL_TAGS = new Set(["input", "select", "textarea"]);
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

function emptyForm(): ParsedHtmlForm {
  return { sections: [], fields: [], hidden: [], cards: [] };
}

function children(node: AstNode): AstNode[] {
  return node.childNodes ?? [];
}

function tagOf(node: AstNode): string {
  if (node.nodeName.startsWith("#")) return "";
  return (node.tagName ?? node.nodeName).toLowerCase();
}

function attr(node: AstNode, name: string): string | null {
  return node.attrs?.find((item) => item.name === name)?.value ?? null;
}

function hasAttr(node: AstNode, name: string): boolean {
  return node.attrs?.some((item) => item.name === name) ?? false;
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function textContent(node: AstNode, skip?: (tag: string) => boolean): string {
  if (node.nodeName === "#text") return node.value ?? "";
  const tag = tagOf(node);
  if (tag && skip?.(tag)) return "";
  return children(node)
    .map((child) => textContent(child, skip))
    .join("");
}

function labelText(label: AstNode): string {
  return normalize(
    textContent(label, (tag) => CONTROL_TAGS.has(tag) || tag === "button" || tag === "script" || tag === "style" || tag === "svg"),
  );
}

function findAll(root: AstNode, predicate: (node: AstNode) => boolean): AstNode[] {
  const out: AstNode[] = [];
  const walk = (node: AstNode) => {
    for (const child of children(node)) {
      if (predicate(child)) out.push(child);
      walk(child);
    }
  };
  walk(root);
  return out;
}

function findAllTag(root: AstNode, tag: string): AstNode[] {
  return findAll(root, (node) => tagOf(node) === tag);
}

function findFirstTag(root: AstNode, tag: string): AstNode | null {
  return findAllTag(root, tag)[0] ?? null;
}

function hasControlDescendant(root: AstNode): boolean {
  return findAll(root, (node) => CONTROL_TAGS.has(tagOf(node))).length > 0;
}

function hasBooldeckDescendant(root: AstNode): boolean {
  return findFirstTag(root, "booldeck") !== null;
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

function resolveLabel(control: AstNode, state: ParserState, explicit?: string): string {
  if (explicit) return explicit;
  const id = attr(control, "id");
  const label = id ? state.labelFor.get(id) : undefined;
  if (label) return labelText(label);
  return normalize(attr(control, "aria-label") ?? attr(control, "title") ?? "");
}

function nameLabel(name: string): string {
  return name.replace(/[_-]+/g, " ");
}

function numberAttr(element: AstNode, name: string): number | undefined {
  const raw = attr(element, name);
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

function addChoiceOption(control: AstNode, state: ParserState, type: "radio" | "checkbox", explicit?: string): void {
  const name = attr(control, "name");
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
      required: hasAttr(control, "required"),
      options: [],
    };
    state.form.fields.push(field);
    state.groups.set(key, field);
    state.section.blocks.push({ kind: "field", field });
  }
  field.required ||= hasAttr(control, "required");
  const value = attr(control, "value") ?? "on";
  field.options.push({
    value,
    label: explicit || resolveLabel(control, state) || value,
    checked: hasAttr(control, "checked"),
    disabled: hasAttr(control, "disabled"),
  });
}

function processControl(control: AstNode, state: ParserState, explicitLabel?: string): void {
  const tag = tagOf(control);
  if (tag === "input") {
    const type = (attr(control, "type") || "text").toLowerCase();
    if (type === "hidden") {
      const name = attr(control, "name");
      if (name) state.form.hidden.push([name, attr(control, "value") ?? ""]);
      return;
    }
    if (SKIP_INPUT_TYPES.has(type)) return;
    if (type === "radio" || type === "checkbox") {
      addChoiceOption(control, state, type, explicitLabel);
      return;
    }
    const name = attr(control, "name");
    if (!name) return;
    const pattern = attr(control, "pattern");
    const field: RemoteFormTextField = {
      kind: "text",
      index: state.form.fields.length,
      name,
      label: resolveLabel(control, state, explicitLabel) || nameLabel(name),
      type: INPUT_TYPES.has(type) ? type : "text",
      multiline: false,
      value: attr(control, "value") ?? "",
      placeholder: attr(control, "placeholder") ?? "",
      rows: 1,
      required: hasAttr(control, "required"),
      ...(numberAttr(control, "min") !== undefined ? { min: numberAttr(control, "min") } : {}),
      ...(numberAttr(control, "max") !== undefined ? { max: numberAttr(control, "max") } : {}),
      ...(numberAttr(control, "minlength") !== undefined ? { minLength: numberAttr(control, "minlength") } : {}),
      ...(numberAttr(control, "maxlength") !== undefined ? { maxLength: numberAttr(control, "maxlength") } : {}),
      ...(pattern !== null && pattern.trim() !== "" ? { pattern } : {}),
    };
    state.form.fields.push(field);
    state.section.blocks.push({ kind: "field", field });
    return;
  }

  if (tag === "textarea") {
    const name = attr(control, "name");
    if (!name) return;
    const parsedRows = Number.parseInt(attr(control, "rows") ?? "", 10);
    const field: RemoteFormTextField = {
      kind: "text",
      index: state.form.fields.length,
      name,
      label: resolveLabel(control, state, explicitLabel) || nameLabel(name),
      type: "textarea",
      multiline: true,
      value: (textContent(control) ?? "").replace(/^\r?\n/, ""),
      placeholder: attr(control, "placeholder") ?? "",
      rows: Number.isFinite(parsedRows) && parsedRows > 0 ? Math.min(parsedRows, 12) : 3,
      required: hasAttr(control, "required"),
      ...(numberAttr(control, "minlength") !== undefined ? { minLength: numberAttr(control, "minlength") } : {}),
      ...(numberAttr(control, "maxlength") !== undefined ? { maxLength: numberAttr(control, "maxlength") } : {}),
    };
    state.form.fields.push(field);
    state.section.blocks.push({ kind: "field", field });
    return;
  }

  if (tag === "select") {
    const name = attr(control, "name");
    if (!name) return;
    const options: RemoteFormChoiceOption[] = findAllTag(control, "option").map((option) => {
      const value = attr(option, "value") ?? normalize(textContent(option));
      return {
        value,
        label: normalize(textContent(option)) || value,
        checked: hasAttr(option, "selected"),
        disabled: hasAttr(option, "disabled"),
      };
    });
    if (options.length === 0) return;
    const field: RemoteFormChoiceField = {
      kind: "choice",
      index: state.form.fields.length,
      name,
      label: resolveLabel(control, state, explicitLabel) || nameLabel(name),
      multi: hasAttr(control, "multiple"),
      select: true,
      other: false,
      required: hasAttr(control, "required"),
      options,
    };
    state.form.fields.push(field);
    state.section.blocks.push({ kind: "field", field });
  }
}

function walkLabel(label: AstNode, state: ParserState): void {
  flushInline(state);
  const controls = findAll(label, (node) => CONTROL_TAGS.has(tagOf(node)));
  if (controls.length === 0) {
    const target = attr(label, "for");
    if (target && state.labelFor.get(target) === label) return;
    const text = normalize(textContent(label));
    if (text) state.inline.push(text);
    return;
  }
  const text = labelText(label);
  for (const control of controls) processControl(control, state, text);
}

function walkFieldset(fieldset: AstNode, state: ParserState): void {
  const legend = children(fieldset).find((child) => tagOf(child) === "legend") ?? null;
  startSection(state, legend ? normalize(textContent(legend)) : "");
  for (const child of children(fieldset)) {
    if (child !== legend) walkNode(child, state);
  }
  flushInline(state);
  state.section = { title: "", blocks: [] };
  state.sections.push(state.section);
}

function walkBooldeck(deck: AstNode, state: ParserState): void {
  const yes = normalize(attr(deck, "yes") ?? "") || "Yes";
  const no = normalize(attr(deck, "no") ?? "") || "No";
  for (const cardElement of findAllTag(deck, "card")) {
    const name = attr(cardElement, "name");
    if (!name) continue;
    const card: RemoteFormCard = {
      name,
      text: normalize(textContent(cardElement)) || name,
      yes: normalize(attr(cardElement, "yes") ?? "") || yes,
      no: normalize(attr(cardElement, "no") ?? "") || no,
    };
    state.form.cards.push(card);
    state.section.blocks.push({ kind: "card", card });
  }
}

function walkNode(node: AstNode, state: ParserState): void {
  if (node.nodeName === "#text") {
    const text = node.value ?? "";
    if (text.trim()) state.inline.push(text);
    return;
  }
  if (node.nodeName.startsWith("#")) return;
  const tag = tagOf(node);
  if (!tag || SKIP_TAGS.has(tag)) return;
  if (tag === "br") {
    state.inline.push(" ");
    return;
  }
  if (tag === "hr") {
    flushInline(state);
    return;
  }
  if (CONTROL_TAGS.has(tag)) {
    flushInline(state);
    processControl(node, state);
    return;
  }
  if (tag === "label") {
    walkLabel(node, state);
    return;
  }
  if (tag === "fieldset") {
    walkFieldset(node, state);
    return;
  }
  if (tag === "booldeck") {
    flushInline(state);
    walkBooldeck(node, state);
    return;
  }
  if (tag === "legend") {
    flushInline(state);
    const text = normalize(textContent(node));
    if (text) state.section.blocks.push({ kind: "text", text, heading: true });
    return;
  }
  if (tag === "pre") {
    flushInline(state);
    const text = textContent(node).replace(/^\n/, "").replace(/\s+$/, "");
    if (text) state.section.blocks.push({ kind: "text", text, pre: true });
    return;
  }
  if (tag === "ul" || tag === "ol") {
    if (hasControlDescendant(node)) {
      flushInline(state);
      walkChildren(node, state);
      flushInline(state);
      return;
    }
    flushInline(state);
    const items = children(node)
      .filter((child) => tagOf(child) === "li")
      .map((item) => normalize(textContent(item)))
      .filter(Boolean);
    if (items.length > 0) state.section.blocks.push({ kind: "text", text: items.join("\n") });
    return;
  }
  if (tag === "img") {
    const alt = normalize(attr(node, "alt") ?? "");
    if (alt) state.inline.push(alt);
    return;
  }
  if (hasControlDescendant(node) || hasBooldeckDescendant(node)) {
    flushInline(state);
    walkChildren(node, state);
    flushInline(state);
    return;
  }
  if (BLOCK_TAGS.has(tag) || HEADING_TAGS.has(tag) || tag === "form") {
    flushInline(state);
    const text = normalize(textContent(node));
    if (text) state.section.blocks.push({ kind: "text", text, ...(HEADING_TAGS.has(tag) ? { heading: true } : {}) });
    return;
  }
  const text = textContent(node);
  if (text.trim()) state.inline.push(text);
}

function walkChildren(parent: AstNode, state: ParserState): void {
  for (const child of children(parent)) walkNode(child, state);
}

export function hasFormContent(form: ParsedHtmlForm): boolean {
  return form.sections.length > 0 || form.fields.length > 0 || form.cards.length > 0 || form.hidden.length > 0;
}

/** Parse the first `<form>` in omp's form HTML into the same structured shape as `src/lib/htmlForm.ts`. */
export function parseFormHtmlForRemote(html: string): ParsedHtmlForm {
  if (!html.trim()) return emptyForm();
  let document: AstNode;
  try {
    document = parse(html) as unknown as AstNode;
  } catch {
    return emptyForm();
  }
  const root = findFirstTag(document, "form") ?? findFirstTag(document, "body");
  if (!root) return emptyForm();

  const labelFor = new Map<string, AstNode>();
  const ids = new Set<string>();
  for (const control of findAll(root, (node) => CONTROL_TAGS.has(tagOf(node)))) {
    const id = attr(control, "id");
    if (id) ids.add(id);
  }
  for (const label of findAllTag(root, "label")) {
    const target = attr(label, "for");
    if (target && ids.has(target) && !labelFor.has(target)) labelFor.set(target, label);
  }

  const firstSection: RemoteFormSection = { title: "", blocks: [] };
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
