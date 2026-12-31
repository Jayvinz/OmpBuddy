import { t } from "./i18n";
export interface MagicKeyword {
  word: string;
  description: string;
}

export const MAGIC_KEYWORDS: readonly MagicKeyword[] = [
  { word: "ultrathink", description: t("多步推理，自动思考时提升到最高推理力度") },
  { word: "chillax", description: t("简短推理，直接给出结论；可降低支持模型的思考力度") },
  { word: "orchestrate", description: t("多智能体编排：拆解、并行委派、验证并完成全部任务") },
  { word: "workflowz", description: t("确定性多子代理工作流（需要 eval 与 task 工具）") },
  { word: "jevify", description: t("批量分类/审查契约（需要 eval 工具）") },
];

export interface KeywordInsertion {
  value: string;
  caret: number;
}

/** Insert a magic keyword at [start, end), padding spaces so it stays a standalone prose word. */
export function insertMagicKeyword(value: string, start: number, end: number, word: string): KeywordInsertion {
  const from = Math.max(0, Math.min(start, value.length));
  const to = Math.max(from, Math.min(end, value.length));
  const before = value.slice(0, from);
  const after = value.slice(to);
  const lead = before.length > 0 && !/\s$/.test(before) ? " " : "";
  const trail = after.length > 0 ? (/^\s/.test(after) ? "" : " ") : " ";
  const inserted = `${lead}${word}${trail}`;
  return { value: before + inserted + after, caret: before.length + inserted.length };
}

/** Insert a keyword into a textarea at its selection, preserving native undo when possible. */
export function insertMagicKeywordAtCaret(
  el: HTMLTextAreaElement | null,
  value: string,
  word: string,
  onChange: (value: string) => void,
): void {
  const start = el?.selectionStart ?? value.length;
  const end = el?.selectionEnd ?? start;
  const result = insertMagicKeyword(value, start, end, word);
  if (!el) {
    onChange(result.value);
    return;
  }
  el.focus();
  el.setSelectionRange(start, end);
  let inserted = false;
  try {
    inserted = document.execCommand("insertText", false, result.value.slice(start, result.caret));
  } catch {
    inserted = false;
  }
  if (!inserted) onChange(result.value);
  requestAnimationFrame(() => {
    el.focus();
    el.setSelectionRange(result.caret, result.caret);
  });
}
