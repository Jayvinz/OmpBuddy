import zhCN, { type MessageKey } from "./locales/zh-CN";
import zhTW from "./locales/zh-TW";
import en from "./locales/en";
import ja from "./locales/ja";
import ko from "./locales/ko";
import ru from "./locales/ru";
import ar from "./locales/ar";

// Duplicated from src/lib/locale.ts: tsconfig.electron.json keeps rootDir=electron.
export const APP_LANGUAGES = ["zh-CN", "zh-TW", "en", "ja", "ko", "ru", "ar"] as const;

export type AppLanguage = (typeof APP_LANGUAGES)[number];

export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

export function isAppLanguage(value: unknown): value is AppLanguage {
  return typeof value === "string" && (APP_LANGUAGES as readonly string[]).includes(value);
}

export function detectLanguage(tag?: string): AppLanguage {
  const normalized = (tag ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (!normalized) return "en";
  if (normalized === "zh-tw" || normalized === "zh-hk" || normalized === "zh-mo" || normalized.startsWith("zh-hant")) {
    return "zh-TW";
  }
  if (normalized === "zh" || normalized.startsWith("zh-")) return "zh-CN";
  if (normalized.startsWith("en")) return "en";
  if (normalized.startsWith("ja")) return "ja";
  if (normalized.startsWith("ko")) return "ko";
  if (normalized.startsWith("ru")) return "ru";
  if (normalized.startsWith("ar")) return "ar";
  return "en";
}

export function resolveLanguage(stored: unknown, systemTag?: string): AppLanguage {
  return isAppLanguage(stored) ? stored : detectLanguage(systemTag);
}

export function formatMessage(template: string, params?: Record<string, string | number>): string {
  if (!params) return template;
  return template.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export function selectPlural(lang: AppLanguage, count: number, forms: PluralForms): string {
  const rule = new Intl.PluralRules(lang).select(count);
  return forms[rule] ?? forms.other;
}

let currentLanguage: AppLanguage | null = null;

export function setMainLanguage(lang: AppLanguage): void {
  if (isAppLanguage(lang)) currentLanguage = lang;
}

export function getMainLanguage(): AppLanguage {
  return currentLanguage ?? "zh-CN";
}

export type { MessageKey };

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  const lang = getMainLanguage();
  if (lang === "zh-CN") return formatMessage(key, params);
  const dict = { "zh-CN": zhCN, "zh-TW": zhTW, en, ja, ko, ru, ar }[lang] as Record<string, string | PluralForms>;
  const value = dict[key];
  if (value === undefined) return formatMessage(key, params);
  if (typeof value === "string") return formatMessage(value, params);
  const count =
    typeof params?.count === "number"
      ? params.count
      : Object.values(params ?? {}).find((v): v is number => typeof v === "number");
  if (count !== undefined) return formatMessage(selectPlural(lang, count, value), params);
  return formatMessage(value.other, params);
}
