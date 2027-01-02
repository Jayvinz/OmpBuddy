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

/** Bound the structured payload so one large form cannot exceed the transport limit and drop the phone. */
export function fitFormForRemote(form: ParsedHtmlForm): ParsedHtmlForm | null {
  const fields = form.fields.slice(0, MAX_FORM_FIELDS).map((field) => {
    if (field.kind === "text") {
      return {
        ...field,
        name: clip(field.name),
        label: clip(field.label),
        type: clip(field.type),
        value: clip(field.value),
        placeholder: clip(field.placeholder),
        ...(field.pattern !== undefined ? { pattern: clip(field.pattern) } : {}),
      };
    }
    return {
      ...field,
      name: clip(field.name),
      label: clip(field.label),
      options: field.options.slice(0, MAX_FORM_OPTIONS).map((option) => ({
        ...option,
        value: clip(option.value),
        label: clip(option.label),
      })),
    };
  });
  const fieldsByIndex = new Map(fields.map((field) => [field.index, field]));
  const cards = form.cards.slice(0, MAX_FORM_CARDS).map((card) => ({
    ...card,
    name: clip(card.name),
    text: clip(card.text),
    yes: clip(card.yes),
    no: clip(card.no),
  }));
  const cardsByName = new Map(cards.map((card) => [card.name, card]));
  const sections = form.sections.slice(0, MAX_FORM_SECTIONS).map((section) => ({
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
    hidden: form.hidden.slice(0, MAX_FORM_HIDDEN).map(([name, value]) => [clip(name), clip(value)]),
    cards,
  };
  if (Buffer.byteLength(JSON.stringify(result), "utf8") > MAX_FORM_PAYLOAD_BYTES) return null;
  return result;
}

export function parseFormHtmlForRemote(html: string): ParsedHtmlForm {
  return parseFormHtml(html);
}
