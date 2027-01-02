/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/mcp-tool-helper.js).
 * Mints MCP tool names through omp's own createMCPToolName so the 64-char Bun.hash truncation matches the kernel.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const MARKER = "__OB_MCP_TOOL__";

interface HelperRequest {
  action?: unknown;
  server?: unknown;
  tools?: unknown;
}

interface ToolBridgeModule {
  createMCPToolName?: (serverName: string, toolName: string) => string;
}

function result(payload: unknown): void {
  process.stdout.write(`\n${MARKER}${JSON.stringify(payload)}\n`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function main(): Promise<void> {
  const cliPath = process.argv[2];
  if (!cliPath) throw new Error("missing omp cli path");
  const request = JSON.parse(fs.readFileSync(0, "utf8")) as HelperRequest;
  if (request?.action !== "mint-names") throw new Error(`Unknown action: ${String(request?.action)}`);
  const server = typeof request.server === "string" ? request.server : "";
  if (!server) throw new Error("missing server");
  if (!Array.isArray(request.tools)) throw new Error("missing tools");
  const tools = request.tools.filter((tool): tool is string => typeof tool === "string");
  const srcDir = path.dirname(path.resolve(cliPath));
  // Runtime-selected vendored source tree: the static import cannot resolve outside the Bun helper process.
  const mod = (await import(pathToFileURL(path.join(srcDir, "mcp", "tool-bridge.ts")).href)) as ToolBridgeModule;
  if (typeof mod.createMCPToolName !== "function") {
    throw new Error("mcp/tool-bridge.ts does not export createMCPToolName");
  }
  const names: Record<string, string> = {};
  for (const tool of tools) names[tool] = mod.createMCPToolName(server, tool);
  result({ ok: true, names });
}

main().catch((err) => {
  result({ ok: false, error: errorMessage(err) });
  process.exitCode = 1;
});
