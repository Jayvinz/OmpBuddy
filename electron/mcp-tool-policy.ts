import { spawn } from "node:child_process";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { buildKernelEnv, type KernelPaths } from "./omp/kernel";
import { detachedProcessOption, killProcessTree } from "./process-tree";

export const MCP_TOOL_WARN_THRESHOLD = 40;
export const MCP_TOOL_POLICY_FILE = "mcp-tool-policy.json";
const MAX_POLICY_ENTRIES = 500;
const MARKER = "__OB_MCP_TOOL__";
const HELPER = path.join(__dirname, "omp", "mcp-tool-helper.js");

export interface McpToolPolicy {
  version: 1;
  disabled: string[];
}

export interface ToolPolicyHelperOptions {
  ompRoot: string;
  agentDir: string;
  paths: KernelPaths;
  cwd?: string;
  env?: Record<string, string>;
}

export type McpToolNameMinter = (server: string, tools: string[]) => Promise<Record<string, string>>;

export interface SetConnectorToolPolicyOptions {
  env?: Record<string, string>;
  cwd?: string;
  allRawTools?: readonly string[];
  toolNames?: Record<string, string>;
  /** Test seam: replaces the Bun helper call. */
  minter?: McpToolNameMinter;
}

export interface SetConnectorToolPolicyResult {
  disabled: string[];
  names: Record<string, string>;
}

export interface FilterActiveToolsResult {
  active: string[];
  toRemove: string[];
  toRestore: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const name = item.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
    if (out.length >= MAX_POLICY_ENTRIES) break;
  }
  return out;
}

export function policyPath(ompRoot: string): string {
  return path.join(ompRoot, MCP_TOOL_POLICY_FILE);
}

export function normalizePolicy(raw: unknown): McpToolPolicy {
  return { version: 1, disabled: normalizeNames(isRecord(raw) ? raw.disabled : undefined) };
}

export async function readPolicy(ompRoot: string): Promise<McpToolPolicy> {
  try {
    const raw = JSON.parse(await fsp.readFile(policyPath(ompRoot), "utf-8")) as unknown;
    return normalizePolicy(raw);
  } catch {
    return normalizePolicy(undefined);
  }
}

export async function writePolicy(ompRoot: string, policy: McpToolPolicy): Promise<void> {
  const target = policyPath(ompRoot);
  const content = `${JSON.stringify(normalizePolicy(policy), null, 2)}\n`;
  await fsp.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    await fsp.writeFile(temp, content, "utf-8");
    await fsp.rename(temp, target);
  } catch {
    await fsp.writeFile(target, content, "utf-8");
    await fsp.rm(temp, { force: true }).catch(() => undefined);
  }
}

export function filterActiveTools(
  active: Iterable<string>,
  all: Iterable<string>,
  disabled: Iterable<string>,
  removed: Iterable<string>,
): FilterActiveToolsResult {
  const activeList = [...active];
  const allSet = new Set(all);
  const disabledSet = new Set(disabled);
  const removedSet = new Set(removed);
  const toRemove = activeList.filter((name) => disabledSet.has(name));
  const toRemoveSet = new Set(toRemove);
  const toRestore = [...removedSet].filter((name) => !disabledSet.has(name) && allSet.has(name));
  const next = activeList.filter((name) => !toRemoveSet.has(name));
  return { active: [...new Set([...next, ...toRestore])], toRemove, toRestore };
}

export function toolCountWarning(enabledCount: unknown, threshold = MCP_TOOL_WARN_THRESHOLD): boolean {
  return typeof enabledCount === "number" && Number.isFinite(enabledCount) && enabledCount > threshold;
}

const mintedCache = new Map<string, Map<string, string>>();

function rememberMinted(server: string, names: Record<string, string>): void {
  let cache = mintedCache.get(server);
  if (!cache) {
    cache = new Map();
    mintedCache.set(server, cache);
  }
  for (const [raw, minted] of Object.entries(names)) cache.set(raw, minted);
}

function runMintHelper(opts: ToolPolicyHelperOptions, server: string, tools: string[]): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const env = buildKernelEnv({ ompRoot: opts.ompRoot, agentDir: opts.agentDir, env: opts.env });
    const child = spawn(opts.paths.bun, [HELPER, opts.paths.cli], {
      cwd: opts.cwd ?? opts.agentDir,
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
      ...detachedProcessOption,
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(() => reject(new Error("mcp-tool helper timed out after 60s")));
    }, 60_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.on("error", (err) => finish(() => reject(new Error(`failed to run mcp-tool helper: ${err.message}`))));
    child.on("close", (code) => {
      finish(() => {
        const line = stdout
          .split(/\r?\n/)
          .reverse()
          .find((candidate) => candidate.startsWith(MARKER));
        if (!line) {
          reject(new Error(stderr.trim() || `mcp-tool helper exited (${code ?? "null"})`));
          return;
        }
        try {
          const payload = JSON.parse(line.slice(MARKER.length)) as unknown;
          if (!isRecord(payload) || payload.ok !== true || !isRecord(payload.names)) {
            const message = isRecord(payload) && typeof payload.error === "string" ? payload.error : "mcp-tool helper failed";
            reject(new Error(message));
            return;
          }
          const names: Record<string, string> = {};
          for (const [raw, minted] of Object.entries(payload.names)) {
            if (typeof minted === "string" && minted) names[raw] = minted;
          }
          resolve(names);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });
    child.stdin.on("error", () => {
      /* EPIPE after an early helper exit is handled by close/error listeners */
    });
    try {
      child.stdin.end(JSON.stringify({ action: "mint-names", server, tools }));
    } catch (err) {
      finish(() => reject(new Error(`failed to send request to mcp-tool helper: ${err instanceof Error ? err.message : String(err)}`)));
    }
  });
}

async function resolveMintedNames(
  opts: ToolPolicyHelperOptions,
  server: string,
  tools: readonly string[],
  minter?: McpToolNameMinter,
): Promise<Record<string, string>> {
  const unique = normalizeNames(tools);
  if (unique.length === 0) return {};
  if (minter) {
    const rawNames = await minter(server, unique);
    if (!isRecord(rawNames)) throw new Error("mcp tool minter returned invalid data");
    const out: Record<string, string> = {};
    for (const raw of unique) {
      const minted = rawNames[raw];
      if (typeof minted !== "string" || !minted) throw new Error(`mcp tool minter returned no name for ${raw}`);
      out[raw] = minted;
    }
    rememberMinted(server, out);
    return out;
  }
  let cache = mintedCache.get(server);
  if (!cache) {
    cache = new Map();
    mintedCache.set(server, cache);
  }
  const missing = unique.filter((raw) => !cache!.has(raw));
  if (missing.length > 0) {
    const minted = await runMintHelper(opts, server, missing);
    for (const raw of missing) {
      const name = minted[raw];
      if (typeof name !== "string" || !name) throw new Error(`mcp-tool helper returned no name for ${raw}`);
      cache.set(raw, name);
    }
  }
  const out: Record<string, string> = {};
  for (const raw of unique) out[raw] = cache.get(raw)!;
  return out;
}

export async function mintMcpToolNames(
  opts: ToolPolicyHelperOptions,
  server: string,
  tools: readonly string[],
): Promise<Record<string, string>> {
  return resolveMintedNames(opts, server, tools);
}

/**
 * Replace one connector's disabled tool set in the shared policy file. Old names for this connector are
 * discovered from the cached tool-name map and current tools; names for tools removed from the server stay
 * harmless in the policy until a later save reuses the same raw name.
 */
export async function setConnectorDisabledTools(
  ompRoot: string,
  agentDir: string,
  paths: KernelPaths,
  connector: string,
  disabledRawTools: readonly string[],
  options: SetConnectorToolPolicyOptions = {},
): Promise<SetConnectorToolPolicyResult> {
  const server = typeof connector === "string" ? connector.trim() : "";
  if (!server) throw new Error("missing connector name");
  const requested = normalizeNames(disabledRawTools);
  const previous = isRecord(options.toolNames)
    ? Object.fromEntries(Object.entries(options.toolNames).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
    : {};
  const knownRaw = normalizeNames([
    ...Object.keys(previous),
    ...(mintedCache.get(server)?.keys() ?? []),
    ...(Array.isArray(options.allRawTools) ? options.allRawTools : []),
    ...requested,
  ]);
  const helperOptions: ToolPolicyHelperOptions = {
    ompRoot,
    agentDir,
    paths,
    ...(options.cwd ? { cwd: options.cwd } : {}),
    ...(options.env ? { env: options.env } : {}),
  };
  const names = await resolveMintedNames(helperOptions, server, knownRaw, options.minter);
  const existing = await readPolicy(ompRoot);
  const disabled = new Set(existing.disabled);
  for (const raw of knownRaw) {
    const minted = names[raw];
    if (minted) disabled.delete(minted);
  }
  for (const raw of requested) {
    const minted = names[raw];
    if (minted) disabled.add(minted);
  }
  const next = normalizePolicy({ version: 1, disabled: [...disabled] });
  await writePolicy(ompRoot, next);
  return { disabled: next.disabled, names };
}
