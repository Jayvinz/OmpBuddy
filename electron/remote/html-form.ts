import { hasFormContent, parseFormHtml, type FormBlock, type ParsedHtmlForm } from "../shared/html-form";

export { hasFormContent };
export type { ParsedHtmlForm } from "../shared/html-form";

const MAX_FORM_TEXT_CHARS = 4000;
const MAX_FORM_FIELDS = 200;
const MAX_FORM_OPTIONS = 200;
const MAX_FORM_CARDS = 100;
const MAX_FORM_HIDDEN = 100;
const MAX_FORM_SECTIONS = 100;
const MAX_FORM_PAYLOAD_BYTES = 512 * 1024;

function clip(value: string): string {
  return value.length > MAX_FORM_TEXT_CHARS ? `${value.slice(0, MAX_FORM_TEXT_CHARS)}…` : value;
}

/** Bound the structured payload; omit the form instead of truncating submitted values or dropping fields. */
export function fitFormForRemote(form: ParsedHtmlForm): ParsedHtmlForm | null {
  if (
    form.fields.length > MAX_FORM_FIELDS ||
    form.cards.length > MAX_FORM_CARDS ||
    form.hidden.length > MAX_FORM_HIDDEN ||
    form.sections.length > MAX_FORM_SECTIONS
  ) {
    return null;
  }
  for (const field of form.fields) {
    if (field.name.length > MAX_FORM_TEXT_CHARS) return null;
    if (field.kind === "text") {
      if (
        field.type.length > MAX_FORM_TEXT_CHARS ||
        field.value.length > MAX_FORM_TEXT_CHARS ||
        (field.pattern !== undefined && field.pattern.length > MAX_FORM_TEXT_CHARS)
      ) {
        return null;
      }
      continue;
    }
    if (field.options.length > MAX_FORM_OPTIONS) return null;
    for (const option of field.options) {
      if (option.value.length > MAX_FORM_TEXT_CHARS) return null;
    }
  }
  for (const card of form.cards) {
    if (card.name.length > MAX_FORM_TEXT_CHARS) return null;
  }
  for (const [name, value] of form.hidden) {
    if (name.length > MAX_FORM_TEXT_CHARS || value.length > MAX_FORM_TEXT_CHARS) return null;
  }

  const fields = form.fields.map((field) => {
    if (field.kind === "text") {
      return {
        ...field,
        label: clip(field.label),
        placeholder: clip(field.placeholder),
      };
    }
    return {
      ...field,
      label: clip(field.label),
      options: field.options.map((option) => ({ ...option, label: clip(option.label) })),
    };
  });
  const fieldsByIndex = new Map(fields.map((field) => [field.index, field]));
  const cards = form.cards.map((card) => ({
    ...card,
    text: clip(card.text),
    yes: clip(card.yes),
    no: clip(card.no),
  }));
  const cardsByName = new Map(cards.map((card) => [card.name, card]));
  const sections = form.sections.map((section) => ({
    title: clip(section.title),
    blocks: section.blocks.flatMap((block): FormBlock[] => {
      if (block.kind === "text") return [{ ...block, text: clip(block.text) }];
      if (block.kind === "field") {
        const field = fieldsByIndex.get(block.field.index);
        return field ? [{ kind: "field", field }] : [];
      }
      const card = cardsByName.get(block.card.name);
      return card ? [{ kind: "card", card }] : [];
    }),
  }));
  const result: ParsedHtmlForm = {
    sections,
    fields,
    hidden: form.hidden.map(([name, value]) => [name, value]),
    cards,
  };
  if (Buffer.byteLength(JSON.stringify(result), "utf8") > MAX_FORM_PAYLOAD_BYTES) return null;
  return result;
}

export function parseFormHtmlForRemote(html: string): ParsedHtmlForm {
  return parseFormHtml(html);
}
