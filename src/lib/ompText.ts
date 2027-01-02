import { t } from "./i18n";

/** Translate common omp host messages/errors into actionable localized text; unknown text passes through. */
export function localizeOmpText(text: string): string {
  const raw = String(text ?? "").trim();
  if (!raw) return raw;
  if (/^Nothing to compact\b/i.test(raw)) return t("没有可压缩的内容");
  if (/^(Interrupted by user|Request was aborted)$/i.test(raw)) return t("已中断");
  if (/^401\b|Authentication Fails|authentication_error/i.test(raw)) {
    return t("认证失败（HTTP 401）：API Key 无效或无权限（{detail}）", { detail: raw });
  }
  return raw;
}
