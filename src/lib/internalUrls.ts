export const INTERNAL_URL_SCHEMES = ["pr", "issue", "agent", "skill", "memory", "conflict", "ssh"] as const;
export type InternalUrlScheme = (typeof INTERNAL_URL_SCHEMES)[number];

export type InternalUrlSegment =
  | { type: "text"; text: string }
  | { type: "url"; url: string; scheme: InternalUrlScheme };

const INTERNAL_URL_RE = /(?<![A-Za-z0-9_])((?:pr|issue|agent|skill|memory|conflict|ssh):\/\/[^\s<>"'`\u3001\u3002\uff0c\uff1b\uff1a\uff01\uff1f\uff09\u3011\u300b\u300d\u300f]+)/gi;
const INTERNAL_URL_FULL_RE = /^(pr|issue|agent|skill|memory|conflict|ssh):\/\/\S+$/i;

function trimTrailingPunctuation(url: string): string {
  let value = url;
  while (value.length > 0 && /[.,;:!?)\]}\u3001\u3002\uff0c\uff1b\uff1a\uff01\uff1f\uff09\u3011\u300b\u300d\u300f]+$/.test(value)) {
    value = value.slice(0, -1);
  }
  return value;
}

function schemeOf(url: string): InternalUrlScheme {
  return url.slice(0, url.indexOf("://")).toLowerCase() as InternalUrlScheme;
}

/** Split text into plain segments and standalone internal URL tokens. */
export function parseInternalUrls(text: string): InternalUrlSegment[] {
  if (!text) return [];
  const segments: InternalUrlSegment[] = [];
  let last = 0;
  INTERNAL_URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INTERNAL_URL_RE.exec(text))) {
    const raw = match[1] ?? "";
    const url = trimTrailingPunctuation(raw);
    if (!url || url.length <= url.indexOf("://") + 3) {
      if (match.index + match[0].length <= last) INTERNAL_URL_RE.lastIndex = last + 1;
      continue;
    }
    const end = match.index + url.length;
    if (match.index > last) segments.push({ type: "text", text: text.slice(last, match.index) });
    segments.push({ type: "url", url, scheme: schemeOf(url) });
    last = end;
    if (end < match.index + match[0].length) INTERNAL_URL_RE.lastIndex = end;
  }
  if (last < text.length) segments.push({ type: "text", text: text.slice(last) });
  return segments.length > 0 ? segments : [{ type: "text", text }];
}

export function isInternalUrl(text: string): boolean {
  const value = text.trim();
  if (!value || value !== text) return false;
  return INTERNAL_URL_FULL_RE.test(value);
}
