import { getLanguage } from "./i18n";
import zhCN from "../locales/omp/zh-CN";
import zhTW from "../locales/omp/zh-TW";
import ja from "../locales/omp/ja";
import ko from "../locales/omp/ko";
import ru from "../locales/omp/ru";
import ar from "../locales/omp/ar";
import type { AppLanguage } from "./locale";

export type OmpMessages = Record<string, string>;

const DICTIONARIES: Partial<Record<AppLanguage, OmpMessages>> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  ja,
  ko,
  ru,
  ar,
};

/**
 * Translates omp settings registry text (English source) for the active UI language.
 * Missing entries fall back to the English source; en is the source language.
 * Raw lookup: descriptions contain literal JSON braces, so never run formatMessage here.
 */
export function ompT(text: string): string {
  if (!text) return text;
  const lang = getLanguage();
  if (lang === "en") return text;
  return DICTIONARIES[lang]?.[text] ?? text;
}
