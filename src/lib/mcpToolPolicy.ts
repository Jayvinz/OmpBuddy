export const MCP_TOOL_WARN_THRESHOLD = 40;

export interface McpToolUsageSummary {
  enabledCount: number;
  unknown: boolean;
  warning: boolean;
}

export function summarizeMcpToolUsage(
  connectors: ReadonlyArray<{ enabled: boolean; toolCount?: number; disabledToolCount?: number }>,
  threshold = MCP_TOOL_WARN_THRESHOLD,
): McpToolUsageSummary {
  let enabledCount = 0;
  let unknown = false;
  for (const connector of connectors) {
    if (!connector.enabled) continue;
    if (typeof connector.toolCount === "number" && Number.isFinite(connector.toolCount)) {
      const disabled =
        typeof connector.disabledToolCount === "number" && Number.isFinite(connector.disabledToolCount)
          ? Math.max(0, connector.disabledToolCount)
          : 0;
      enabledCount += Math.max(0, connector.toolCount - disabled);
    } else {
      unknown = true;
    }
  }
  return { enabledCount, unknown, warning: enabledCount > threshold };
}
