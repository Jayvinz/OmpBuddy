/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/omp/capabilities-helper.js).
 * Uses omp's own discovery/parsers so listed effective state, validation and MCP probe
 * semantics stay identical to the kernel instead of re-implementing them in Electron main.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import { t } from "../i18n";

declare const Bun: {
  Glob: new (pattern: string) => { match(input: string): boolean };
};

const MARKER = "__OB_OMP_CAPABILITIES__";

interface HelperRequest {
  action: "list" | "validate-skill" | "validate-agent" | "validate-connector" | "mcp-test";
  cwd?: string;
  agentDir?: string;
  dir?: string;
  filePath?: string;
  content?: string;
  name?: string;
  config?: unknown;
  untrusted?: boolean;
}

function result(payload: unknown): void {
  process.stdout.write(`\n${MARKER}${JSON.stringify(payload)}\n`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function pathKey(value: string): string {
  const pathMod = process.platform === "win32" ? path.win32 : path.posix;
  const resolved = pathMod.resolve(value);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isWithin(root: string, target: string): boolean {
  const pathMod = process.platform === "win32" ? path.win32 : path.posix;
  const rel = pathMod.relative(pathKey(root), pathKey(target));
  return rel !== "" && !rel.startsWith("..") && !pathMod.isAbsolute(rel);
}

function walk(layer: unknown, segments: string[]): unknown {
  let current = layer;
  for (const segment of segments) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function dedupeWarnings(items: string[]): string[] {
  return [...new Set(items.filter(Boolean))];
}

async function loadOmp(cliPath: string) {
  const srcDir = path.dirname(path.resolve(cliPath));
  const load = (relative: string): Promise<any> => import(pathToFileURL(path.join(srcDir, relative)).href);
  // discovery/index registers every capability provider; importing all-settings registers
  // the setting ids used by the helpers below.
  const [
    settingsMod,
    allSettingsMod,
    extSettings,
    skillsMod,
    discoveryMod,
    taskDiscovery,
    taskAgents,
    taskSettings,
    mcpConfig,
    mcpConfigWriter,
    mcpClient,
    mcpErrors,
  ] = await Promise.all([
    load("config/settings.ts"),
    load("config/all-settings.ts"),
    load("extensibility/settings.ts"),
    load("extensibility/skills.ts"),
    load("discovery/index.ts"),
    load("task/discovery.ts"),
    load("task/agents.ts"),
    load("task/settings.ts"),
    load("mcp/config.ts"),
    load("mcp/config-writer.ts"),
    load("mcp/client.ts"),
    load("mcp/errors.ts"),
  ]);
  void allSettingsMod;
  return {
    Settings: settingsMod.Settings,
    cfgSkills: extSettings.cfgSkills,
    cfgDisabledExtensions: extSettings.cfgDisabledExtensions,
    cfgSkillsManualSkills: extSettings.cfgSkillsManualSkills,
    loadSkills: skillsMod.loadSkills,
    loadSkillsFromDir: skillsMod.loadSkillsFromDir,
    initializeWithSettings: discoveryMod.initializeWithSettings,
    discoverAgents: taskDiscovery.discoverAgents,
    parseAgent: taskAgents.parseAgent,
    cfgTaskDisabledAgents: taskSettings.cfgTaskDisabledAgents,
    loadAllMCPConfigs: mcpConfig.loadAllMCPConfigs,
    validateServerConfig: mcpConfig.validateServerConfig,
    isMcpServerEnabled: mcpConfig.isMcpServerEnabled,
    mcpServerOverrideLists: mcpConfig.mcpServerOverrideLists,
    connectToServer: mcpClient.connectToServer,
    disconnectServer: mcpClient.disconnectServer,
    listTools: mcpClient.listTools,
    MCPOAuthLoginRequiredError: mcpErrors.MCPOAuthLoginRequiredError,
    validateServerName: mcpConfigWriter.validateServerName,
  };
}

function classifyAuthError(omp: Awaited<ReturnType<typeof loadOmp>>, err: unknown): boolean {
  if (omp.MCPOAuthLoginRequiredError && err instanceof omp.MCPOAuthLoginRequiredError) return true;
  const name = err instanceof Error ? err.name : "";
  const message = err instanceof Error ? err.message : String(err);
  return /oauth|unauthori[sz]ed|login required|auth(entication)? required|401|403|bearer|token/i.test(`${name} ${message}`);
}

async function handleList(omp: Awaited<ReturnType<typeof loadOmp>>, request: HelperRequest) {
  if (!request.cwd || !request.agentDir) throw new Error("missing cwd/agentDir");
  const agentDir = path.resolve(request.agentDir);
  const cwd = request.untrusted ? agentDir : request.cwd;
  const settings = await omp.Settings.loadReadOnly({ cwd, agentDir });
  const release = omp.initializeWithSettings(settings);
  try {
    const skillsCfg = omp.cfgSkills.get(settings) ?? {};
    const disabledExtensions = stringArray(omp.cfgDisabledExtensions.get(settings));
    const disabledAgents = stringArray(omp.cfgTaskDisabledAgents.get(settings));
    const manualSkills = stringArray(omp.cfgSkillsManualSkills.get(settings));
    const globalLayer = typeof settings.getGlobalSettings === "function" ? settings.getGlobalSettings() : {};
    const global = {
      disabledExtensions: stringArray(walk(globalLayer, ["disabledExtensions"])),
      enabledExtensions: stringArray(walk(globalLayer, ["enabledExtensions"])),
      disabledAgents: stringArray(walk(globalLayer, ["task", "disabledAgents"])),
      manualSkills: stringArray(walk(globalLayer, ["skills", "manualSkills"])),
    };

    const effectiveSkills = await omp.loadSkills({
      ...skillsCfg,
      cwd,
      disabledExtensions,
    });
    const allSkills = await omp.loadSkills({
      ...skillsCfg,
      cwd,
      disabledExtensions: [],
      ignoredSkills: [],
      manualSkills: [],
    });
    const effectiveSkillPaths = new Set(
      effectiveSkills.skills.map((skill: any) => pathKey(skill.filePath)),
    );
    const skillsRoot = path.join(agentDir, "skills");
    const manualGlobs = manualSkills.map((pattern) => new Bun.Glob(pattern));
    const skills = allSkills.skills.map((skill: any) => {
      const filePath = path.resolve(skill.filePath);
      const source = skill._source ?? {};
      const enabled = effectiveSkillPaths.has(pathKey(filePath));
      const rawName = skill.name;
      const manuallyInvoked = manualGlobs.some((glob) => glob.match(rawName)) || skill.hide === true;
      return {
        name: skill.name,
        description: skill.description ?? "",
        filePath,
        dir: path.dirname(filePath),
        source: `${source.provider ?? "unknown"}:${source.level ?? "user"}`,
        sourceLabel: source.providerName ?? source.provider ?? "unknown",
        level: source.level ?? "user",
        pluginName: source.pluginName ?? null,
        managed: isWithin(skillsRoot, filePath),
        enabled,
        manualOnly: manuallyInvoked,
      };
    });

    const agentDiscovery = await omp.discoverAgents(cwd, os.homedir());
    const agentsRoot = path.join(agentDir, "agents");
    const agents = agentDiscovery.agents
      .map((agent: any) => {
        const filePath = typeof agent.filePath === "string" && !agent.filePath.startsWith("embedded:") ? path.resolve(agent.filePath) : "";
        const managed = agent.source === "user" && !!filePath && isWithin(agentsRoot, filePath);
        return {
          name: agent.name,
          description: agent.description ?? "",
          filePath,
          source: agent.source ?? "user",
          managed,
          enabled: !disabledAgents.includes(agent.name),
          bundled: agent.source === "bundled",
        };
      });

    const userMcpPath = path.join(agentDir, "mcp.json");
    let rawConfig: any = { mcpServers: {} };
    const warnings: string[] = [];
    try {
      const parsed = JSON.parse(await fs.promises.readFile(userMcpPath, "utf-8"));
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) rawConfig = parsed;
      else warnings.push("mcp.json must be a JSON object");
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
        warnings.push(t("mcp.json 无法解析：{value}", { value: errorMessage(err) }));
      }
    }
    const userServers =
      rawConfig.mcpServers && typeof rawConfig.mcpServers === "object" && !Array.isArray(rawConfig.mcpServers)
        ? (rawConfig.mcpServers as Record<string, any>)
        : {};
    const overrides = omp.mcpServerOverrideLists(rawConfig);
    const loadedMcp = await omp.loadAllMCPConfigs(cwd, {
      settings,
      filterExa: false,
      filterBrowser: false,
    });
    const activeConfigs: Record<string, any> = loadedMcp.configs ?? {};
    const activeSources: Record<string, any> = loadedMcp.sources ?? {};
    const connectorFromConfig = (name: string, config: any, sourcePath: string, sourceLabel: string, managed: boolean) => {
      const transport = config.type ?? (config.command ? "stdio" : "http");
      return {
        name,
        transport,
        command: typeof config.command === "string" ? config.command : undefined,
        args: Array.isArray(config.args) ? config.args.map(String) : undefined,
        cwd: typeof config.cwd === "string" ? config.cwd : undefined,
        url: typeof config.url === "string" ? config.url : undefined,
        envKeys: config.env && typeof config.env === "object" ? Object.keys(config.env).sort() : [],
        headerKeys: config.headers && typeof config.headers === "object" ? Object.keys(config.headers).sort() : [],
        enabled: Boolean(activeConfigs[name] && activeConfigs[name] === config) || Boolean(activeConfigs[name] && activeSources[name]?.path === sourcePath),
        managed,
        source: sourcePath,
        sourceLabel,
        warnings: [] as string[],
      };
    };

    const connectors: any[] = [];
    for (const [name, config] of Object.entries(userServers)) {
      if (!config || typeof config !== "object" || Array.isArray(config)) {
        warnings.push(t("mcp.json 中的 {name} 不是有效对象", { name: name }));
        continue;
      }
      const active = Object.hasOwn(activeConfigs, name);
      const effectiveEnabled = active && omp.isMcpServerEnabled(name, config as any, overrides);
      const item = connectorFromConfig(name, config, userMcpPath, t("用户配置"), true);
      item.enabled = effectiveEnabled;
      connectors.push(item);
    }
    for (const [name, config] of Object.entries(activeConfigs)) {
      if (Object.hasOwn(userServers, name)) continue;
      const source = activeSources[name] ?? {};
      const sourcePath = typeof source.path === "string" ? source.path : "";
      const item = connectorFromConfig(name, config, sourcePath, source.providerName ?? source.provider ?? t("其他来源"), false);
      item.enabled = true;
      connectors.push(item);
    }
    connectors.sort((a, b) => a.name.localeCompare(b.name));

    return {
      ok: true,
      skills,
      agents,
      connectors,
      warnings: dedupeWarnings([
        ...warnings,
        ...(effectiveSkills.warnings ?? []).map((w: any) => `${w.skillPath ? `${w.skillPath}: ` : ""}${w.message}`),
        ...(allSkills.warnings ?? []).map((w: any) => `${w.skillPath ? `${w.skillPath}: ` : ""}${w.message}`),
      ]),
      settings: { global },
    };
  } finally {
    release();
  }
}

async function handleValidate(omp: Awaited<ReturnType<typeof loadOmp>>, request: HelperRequest) {
  if (request.action === "validate-skill") {
    if (!request.dir) throw new Error("missing dir");
    const dir = path.resolve(request.dir);
    const parsed = await omp.loadSkillsFromDir({ dir, source: "custom:user", includeSelf: true });
    const warnings = (parsed.warnings ?? []).map((w: any) => w.message ?? String(w));
    if (parsed.skills.length !== 1) {
      throw new Error(warnings[0] || t("所选目录必须包含一个 SKILL.md"));
    }
    const skill = parsed.skills[0];
    if (warnings.length > 0) throw new Error(warnings.join("; "));
    if (!skill.name || typeof skill.name !== "string") throw new Error(t("SKILL.md 缺少必填字段 name"));
    if (/[\\/:*?"<>|\0]/.test(skill.name)) throw new Error(t("SKILL.md 的 name 包含非法路径字符"));
    if (!skill.description || !String(skill.description).trim()) throw new Error(t("SKILL.md 缺少必填字段 description"));
    if (!fs.existsSync(path.join(dir, "SKILL.md"))) throw new Error("SKILL.md not found");
    return { ok: true, skill: { name: skill.name, description: skill.description } };
  }
  if (request.action === "validate-agent") {
    const filePath = path.resolve(request.filePath ?? "agent.md");
    const content = request.content ?? (request.filePath ? await fs.promises.readFile(request.filePath, "utf-8") : "");
    if (!content.trim()) throw new Error(t("agent 内容为空"));
    const agent = omp.parseAgent(filePath, content, "user", "fatal");
    if (!/^[A-Za-z0-9_-]+$/.test(agent.name)) {
      throw new Error(t("agent name 只能包含字母、数字、下划线和连字符"));
    }
    if (!agent.description || !String(agent.description).trim()) throw new Error(t("agent 缺少必填字段 description"));
    if (!agent.systemPrompt || !String(agent.systemPrompt).trim()) throw new Error(t("agent 正文不能为空"));
    return { ok: true, agent: { name: agent.name, description: agent.description } };
  }
  if (request.action === "validate-connector") {
    const name = request.name ?? "";
    const nameError = omp.validateServerName(name);
    if (nameError) throw new Error(nameError);
    const errors = omp.validateServerConfig(name, request.config as any);
    if (errors.length > 0) throw new Error(errors.join("; "));
    return { ok: true };
  }
  throw new Error(`unknown validate action: ${request.action}`);
}

async function handleMcpTest(omp: Awaited<ReturnType<typeof loadOmp>>, request: HelperRequest) {
  if (!request.cwd || !request.agentDir || !request.name) throw new Error("missing cwd/agentDir/name");
  const startedAt = Date.now();
  const cwd = request.untrusted ? request.agentDir : request.cwd;
  const settings = await omp.Settings.loadReadOnly({ cwd, agentDir: request.agentDir });
  const release = omp.initializeWithSettings(settings);
  let connection: any;
  try {
    const loaded = await omp.loadAllMCPConfigs(cwd, {
      settings,
      filterExa: false,
      filterBrowser: false,
      activate: request.name,
    });
    let config = loaded.configs?.[request.name];
    if (!config) {
      const rawPath = path.join(request.agentDir, "mcp.json");
      try {
        const raw = JSON.parse(await fs.promises.readFile(rawPath, "utf-8"));
        config = raw?.mcpServers?.[request.name];
      } catch {
        /* reported below */
      }
    }
    if (!config) throw new Error(t("未找到连接器「{name}」的配置", { name: request.name }));
    const signal = AbortSignal.timeout(45_000);
    connection = await omp.connectToServer(request.name, config, {
      cwd,
      live: true,
      signal,
    });
    const tools = await omp.listTools(connection, { signal });
    return {
      ok: true,
      tools: (tools ?? []).map((tool: any) => ({
        name: String(tool.name ?? ""),
        description: typeof tool.description === "string" ? tool.description.slice(0, 300) : "",
      })),
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    return {
      ok: false,
      error: errorMessage(err),
      authRequired: classifyAuthError(omp, err),
      tools: [],
      durationMs: Date.now() - startedAt,
    };
  } finally {
    if (connection) {
      try {
        await omp.disconnectServer(connection);
      } catch {
        /* best effort */
      }
    }
    release();
  }
}

async function main(): Promise<void> {
  const cliPath = process.argv[2];
  if (!cliPath) throw new Error("missing omp cli path");
  const request = JSON.parse(fs.readFileSync(0, "utf8")) as HelperRequest;
  if (request.untrusted) process.env.OMP_UNTRUSTED_PROJECT = "1";
  const omp = await loadOmp(cliPath);
  if (request.action === "list") {
    result(await handleList(omp, request));
    return;
  }
  if (request.action === "mcp-test") {
    result(await handleMcpTest(omp, request));
    return;
  }
  if (request.action.startsWith("validate-")) {
    result(await handleValidate(omp, request));
    return;
  }
  throw new Error(`Unknown action: ${request.action}`);
}

main().catch((err) => {
  result({ ok: false, error: errorMessage(err) });
  process.exitCode = 1;
});
