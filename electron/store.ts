import * as fs from "node:fs";
import * as path from "node:path";

export interface CustomModelConfig {
  id: string;
  name?: string;
  reasoning?: boolean;
  contextWindow?: number;
  maxTokens?: number;
}

export interface CustomProvider {
  id: string;
  name?: string;
  baseUrl: string;
  api?: string;
  apiKey?: string;
  models: CustomModelConfig[];
}

export type ApprovalMode = "yolo" | "write" | "always-ask" | "always-ask-cached";

export interface PinnedItem {
  kind: "session" | "group";
  id: string;
}

export interface PiBuddySettings {
  version: 1;
  workspaces: string[];
  workspaceNames: Record<string, string>;
  pinnedItems: PinnedItem[];
  groupSortMode: "updatedAt" | "manual";
  groupOrder: string[];
  defaultWorkspace?: string;
  defaultModel?: string;
  approvalMode: ApprovalMode;
  thinkingLevel?: string;
  providers: CustomProvider[];
  env: Record<string, string>;
  theme: "light" | "dark";
}

export const DEFAULT_SETTINGS: PiBuddySettings = {
  version: 1,
  workspaces: [],
  workspaceNames: {},
  pinnedItems: [],
  groupSortMode: "updatedAt",
  groupOrder: [],
  approvalMode: "yolo",
  providers: [],
  env: {},
  theme: "light",
};

function normalizeProvider(provider: CustomProvider): CustomProvider | null {
  const id = String(provider.id ?? "").trim();
  const baseUrl = String(provider.baseUrl ?? "").trim();
  if (!id || !baseUrl) return null;
  const models = (provider.models ?? [])
    .map((m) => ({
      id: String(m.id ?? "").trim(),
      name: String(m.name ?? m.id ?? "").trim() || String(m.id ?? "").trim(),
      reasoning: m.reasoning !== false,
      contextWindow: Number.isFinite(Number(m.contextWindow)) && Number(m.contextWindow) > 0 ? Number(m.contextWindow) : 128_000,
      maxTokens: Number.isFinite(Number(m.maxTokens)) && Number(m.maxTokens) > 0 ? Number(m.maxTokens) : 16_384,
    }))
    .filter((m) => m.id);
  return {
    id,
    name: provider.name?.trim() || id,
    baseUrl,
    api: provider.api?.trim() || "openai-completions",
    apiKey: provider.apiKey?.trim() || undefined,
    models,
  };
}

export function normalizeSettings(input: Partial<PiBuddySettings> | undefined): PiBuddySettings {
  const src = input ?? {};
  const workspaces = Array.isArray(src.workspaces)
    ? [...new Set(src.workspaces.map((w) => path.resolve(String(w))).filter(Boolean))]
    : [];
  const workspaceNames: Record<string, string> = {};
  if (src.workspaceNames && typeof src.workspaceNames === "object") {
    for (const [rawPath, rawName] of Object.entries(src.workspaceNames)) {
      const key = path.resolve(rawPath);
      const name = typeof rawName === "string" ? rawName.trim() : "";
      if (name && workspaces.includes(key)) workspaceNames[key] = name;
    }
  }
  const pinnedItems: PinnedItem[] = [];
  if (Array.isArray(src.pinnedItems)) {
    const seen = new Set<string>();
    for (const item of src.pinnedItems) {
      if (!item || typeof item !== "object") continue;
      const kind = item.kind === "group" ? "group" : item.kind === "session" ? "session" : null;
      if (!kind) continue;
      const rawId = typeof item.id === "string" ? item.id.trim() : "";
      if (!rawId) continue;
      const id = kind === "group" ? path.resolve(rawId) : rawId;
      if (kind === "group" && !workspaces.includes(id)) continue;
      const key = `${kind}:${kind === "group" ? id.toLowerCase() : id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      pinnedItems.push({ kind, id });
    }
  }
  const groupSortMode: "updatedAt" | "manual" = src.groupSortMode === "manual" ? "manual" : "updatedAt";
  const groupOrder: string[] = [];
  if (Array.isArray(src.groupOrder)) {
    for (const raw of src.groupOrder) {
      const resolved = path.resolve(String(raw ?? ""));
      if (workspaces.includes(resolved) && !groupOrder.includes(resolved)) groupOrder.push(resolved);
    }
  }
  for (const ws of workspaces) if (!groupOrder.includes(ws)) groupOrder.push(ws);
  const providers = Array.isArray(src.providers)
    ? src.providers.map((p) => normalizeProvider(p)).filter((p): p is CustomProvider => !!p)
    : [];
  const approvalMode: ApprovalMode = ["yolo", "write", "always-ask", "always-ask-cached"].includes(String(src.approvalMode))
    ? (src.approvalMode as ApprovalMode)
    : "yolo";
  const env: Record<string, string> = {};
  if (src.env && typeof src.env === "object") {
    for (const [key, value] of Object.entries(src.env)) {
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) && typeof value === "string" && value.length > 0) env[key] = value;
    }
  }
  return {
    version: 1,
    workspaces,
    workspaceNames,
    pinnedItems,
    groupSortMode,
    groupOrder,
    defaultWorkspace: src.defaultWorkspace ? path.resolve(src.defaultWorkspace) : workspaces[0],
    defaultModel: src.defaultModel?.trim() || undefined,
    approvalMode,
    thinkingLevel: src.thinkingLevel?.trim() || undefined,
    providers,
    env,
    theme: src.theme === "dark" ? "dark" : "light",
  };
}

const yamlString = (value: string): string => JSON.stringify(value);

export function renderModelsYml(settings: PiBuddySettings): string {
  if (settings.providers.length === 0) return "";
  const lines: string[] = [
    "# Generated by PiBuddy from settings.json. Manual edits will be overwritten.",
    "providers:",
  ];
  for (const provider of settings.providers) {
    lines.push(`  ${provider.id}:`);
    lines.push(`    baseUrl: ${yamlString(provider.baseUrl)}`);
    lines.push(`    api: ${yamlString(provider.api || "openai-completions")}`);
    if (provider.apiKey) lines.push(`    apiKey: ${yamlString(provider.apiKey)}`);
    lines.push("    models:");
    for (const model of provider.models) {
      lines.push(`      - id: ${yamlString(model.id)}`);
      lines.push(`        name: ${yamlString(model.name || model.id)}`);
      lines.push(`        reasoning: ${model.reasoning === false ? "false" : "true"}`);
      lines.push("        input:");
      lines.push("          - text");
      lines.push("          - image");
      lines.push(`        contextWindow: ${model.contextWindow ?? 128_000}`);
      lines.push(`        maxTokens: ${model.maxTokens ?? 16_384}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

export class SettingsStore {
  private settings: PiBuddySettings;
  readonly file: string;

  constructor(readonly userDataDir: string, readonly defaultWorkspace: string) {
    this.file = path.join(userDataDir, "settings.json");
    this.settings = this.read();
  }

  private read(): PiBuddySettings {
    let raw: Partial<PiBuddySettings> = {};
    try {
      raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as Partial<PiBuddySettings>;
    } catch {
      raw = {};
    }
    const settings = normalizeSettings(raw);
    if (settings.workspaces.length === 0) {
      settings.workspaces = [this.defaultWorkspace];
    }
    if (!settings.defaultWorkspace || !settings.workspaces.includes(settings.defaultWorkspace)) {
      settings.defaultWorkspace = settings.workspaces[0];
    }
    return settings;
  }

  get(): PiBuddySettings {
    return this.settings;
  }

  save(patch: Partial<PiBuddySettings>): PiBuddySettings {
    this.settings = normalizeSettings({ ...this.settings, ...patch });
    if (this.settings.workspaces.length === 0) this.settings.workspaces = [this.defaultWorkspace];
    if (!this.settings.defaultWorkspace || !this.settings.workspaces.includes(this.settings.defaultWorkspace)) {
      this.settings.defaultWorkspace = this.settings.workspaces[0];
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, `${JSON.stringify(this.settings, null, 2)}\n`, "utf8");
    this.writeOmpConfig();
    return this.settings;
  }

  /** Directory layout owned by PiBuddy's embedded omp kernel. Never touches ~/.omp. */
  get ompRoot(): string {
    return path.join(this.userDataDir, "omp");
  }

  get agentDir(): string {
    return path.join(this.ompRoot, "agent");
  }

  ensureDirs(): void {
    fs.mkdirSync(this.agentDir, { recursive: true });
  }

  writeOmpConfig(): void {
    this.ensureDirs();
    const modelsPath = path.join(this.agentDir, "models.yml");
    const yml = renderModelsYml(this.settings);
    try {
      if (yml) fs.writeFileSync(modelsPath, yml, "utf8");
      else if (fs.existsSync(modelsPath)) fs.rmSync(modelsPath, { force: true });
    } catch {
      /* surfaced through kernel errors if config is unusable */
    }
  }
}
