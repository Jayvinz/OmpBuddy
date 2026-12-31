export const APP_LANGUAGES = ["zh-CN", "zh-TW", "en", "ja", "ko", "ru", "ar"] as const;

export type AppLanguage = (typeof APP_LANGUAGES)[number];

export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

export function isAppLanguage(value: unknown): value is AppLanguage {
  return typeof value === "string" && (APP_LANGUAGES as readonly string[]).includes(value);
}

export function isRtl(lang: AppLanguage): boolean {
  return lang === "ar";
}

/** Native names stay in their own language in the picker. */
export const LANGUAGE_NAMES: Record<AppLanguage, string> = {
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
  ru: "Русский",
  ar: "العربية",
};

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

const pluralRulesCache = new Map<AppLanguage, Intl.PluralRules>();
const numberFormatCache = new Map<AppLanguage, Intl.NumberFormat>();
const dateTimeFormatCache = new Map<string, Intl.DateTimeFormat>();

export function selectPlural(lang: AppLanguage, count: number, forms: PluralForms): string {
  let rules = pluralRulesCache.get(lang);
  if (!rules) {
    rules = new Intl.PluralRules(lang);
    pluralRulesCache.set(lang, rules);
  }
  const rule = rules.select(count);
  return forms[rule] ?? forms.other;
}

export function formatDateTime(value: number | Date, lang: AppLanguage, options?: Intl.DateTimeFormatOptions): string {
  const key = `${lang}|${options ? JSON.stringify(options) : ""}`;
  let formatter = dateTimeFormatCache.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(lang, options);
    dateTimeFormatCache.set(key, formatter);
  }
  return formatter.format(value);
}

export function formatNumber(value: number, lang: AppLanguage): string {
  let formatter = numberFormatCache.get(lang);
  if (!formatter) {
    // Arabic keeps Latin digits so ports, versions and code stay readable.
    formatter = new Intl.NumberFormat(lang === "ar" ? "ar-u-nu-latn" : lang);
    numberFormatCache.set(lang, formatter);
  }
  return formatter.format(value);
}
