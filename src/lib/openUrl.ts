export interface OpenUrlInfo {
  url: string;
  launchUrl?: string;
  instructions?: string;
  copyTarget: string;
  canOpen: boolean;
}

/** Parse an extension open_url payload, preferring the loopback launch URL for copying/opening. */
export function parseOpenUrlFrame(frame: Record<string, unknown>): OpenUrlInfo | null {
  if (frame.method !== "open_url") return null;
  const url = typeof frame.url === "string" ? frame.url.trim() : "";
  if (!url) return null;
  const launchUrl = typeof frame.launchUrl === "string" && frame.launchUrl.trim() ? frame.launchUrl.trim() : undefined;
  const instructions = typeof frame.instructions === "string" && frame.instructions.trim() ? frame.instructions : undefined;
  const copyTarget = launchUrl ?? url;
  return {
    url,
    ...(launchUrl ? { launchUrl } : {}),
    ...(instructions ? { instructions } : {}),
    copyTarget,
    canOpen: /^https?:\/\//i.test(copyTarget),
  };
}
