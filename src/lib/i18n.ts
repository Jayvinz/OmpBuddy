import { formatMessage, isAppLanguage, isRtl, selectPlural, type AppLanguage, type PluralForms } from "./locale";
import zhCN, { type MessageKey } from "../locales/zh-CN";
import zhTW from "../locales/zh-TW";
import en from "../locales/en";
import ja from "../locales/ja";
import ko from "../locales/ko";
import ru from "../locales/ru";
import ar from "../locales/ar";

export type { AppLanguage } from "./locale";
export type { MessageKey } from "../locales/zh-CN";

export type MessageValue = string | PluralForms;

const DICTIONARIES: Record<AppLanguage, Record<string, MessageValue>> = {
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  en,
  ja,
  ko,
  ru,
  ar,
};

function readCachedLanguage(): AppLanguage {
  try {
    const cached = typeof localStorage !== "undefined" ? localStorage.getItem("ompbuddy.language") : null;
    return isAppLanguage(cached) ? cached : "zh-CN";
  } catch {
    return "zh-CN";
  }
}

function applyDocumentLanguage(lang: AppLanguage): void {
  if (typeof document === "undefined") return;
  document.documentElement.lang = lang;
  document.documentElement.dir = isRtl(lang) ? "rtl" : "ltr";
}

// Cached in localStorage so module-level t() constants re-evaluate in the right language after a reload.
let current: AppLanguage = readCachedLanguage();
applyDocumentLanguage(current);

export function getLanguage(): AppLanguage {
  return current;
}

export function setLanguage(lang: AppLanguage): void {
  if (!isAppLanguage(lang)) return;
  current = lang;
  applyDocumentLanguage(lang);
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem("ompbuddy.language", lang);
  } catch {
    /* storage may be unavailable; language still applies for this session */
  }
}

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  if (current === "zh-CN") return formatMessage(key, params);
  const value: MessageValue | undefined = DICTIONARIES[current][key];
  if (value === undefined) return formatMessage(key, params);
  if (typeof value === "string") return formatMessage(value, params);
  const count =
    typeof params?.count === "number"
      ? params.count
      : Object.values(params ?? {}).find((v): v is number => typeof v === "number");
  if (count !== undefined) return formatMessage(selectPlural(current, count, value), params);
  return formatMessage(value.other, params);
}
