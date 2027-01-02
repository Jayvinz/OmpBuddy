/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/omp/settings-helper.js).
 * Reads or edits OmpBuddy's isolated omp config.yml through omp's own settings registry, so validation,
 * normalization, YAML layout and redaction stay identical to `omp config list/get/set/reset`.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const MARKER = "__OB_OMP_SETTINGS__";

interface HelperChange {
  key: string;
  reset?: boolean;
  text?: string;
  value?: unknown;
}

interface HelperRequest {
  action: "list" | "apply" | "validate" | "model-role";
  cwd: string;
  agentDir: string;
  untrusted?: boolean;
  changes?: HelperChange[];
  role?: string;
  value?: string | null;
}

function applyChange(instance: OmpSettingsInstance, setting: OmpSetting, change: HelperChange): void {
  if (change.reset) {
    setting.unset(instance);
  } else if (typeof change.text === "string") {
    if (change.text === "") setting.unset(instance);
    else setting.set(instance, setting.parse(change.text));
  } else {
    setting.set(instance, change.value);
  }
}

interface OmpUiMetadata {
  tab?: string;
  group?: string;
  label?: string;
  description?: string;
  warning?: string;
	options?: unknown;
	editor?: string;
	ordered?: boolean;
	condition?: string;
}

interface OmpSetting {
  id: string;
  type: string;
  segments?: readonly string[];
  default?: unknown;
  enumValues?: readonly string[];
  ui?: OmpUiMetadata;
  isCredential?: boolean;
  envName?: string;
  layered(scope: OmpSettingsInstance): unknown;
  get(scope: OmpSettingsInstance): unknown;
  provenance(scope: OmpSettingsInstance): string;
  set(scope: OmpSettingsInstance, value: unknown): void;
  unset(scope: OmpSettingsInstance): void;
  parse(text: string): unknown;
}

interface OmpSettingsInstance {
  flush(): Promise<void>;
  cancelPendingSaves?(): void;
  getGlobalSettings?(): unknown;
  setModelRole?(role: string, modelId: string | undefined): void;
}

interface OmpSettingsModule {
  Settings: {
    loadReadOnly(options: { cwd: string; agentDir: string }): Promise<OmpSettingsInstance>;
    loadIsolated(options: { cwd: string; agentDir: string }): Promise<OmpSettingsInstance>;
  };
}

interface OmpMeta {
  orderedSettings: () => OmpSetting[];
  SETTING_TABS: readonly string[];
  TAB_GROUPS: Record<string, readonly string[]>;
}

interface OmpSettingOption {
  value: string;
  label: string;
  description?: string;
  /** Runtime value (theme name, audio device); excluded from the translated source manifest. */
  dynamic?: boolean;
}

interface OmpSettingEntry {
  id: string;
  tab: string;
  group?: string;
  label: string;
  description: string;
  warning?: string;
  valueType: string;
  control: "boolean" | "select" | "text" | "number" | "json" | "multiselect";
  options?: OmpSettingOption[];
  ordered?: boolean;
  secret: boolean;
  defaultValue: unknown;
  value: unknown;
  effective: unknown;
  isSet: boolean;
  hasGlobal: boolean;
  globalValue: unknown;
  provenance: string;
  envName?: string;
  /** Not shown in the settings panel: internal key without ui.tab, or its ui.condition is false. */
  hidden?: boolean;
}

interface OmpThemeModule {
  listThemes(): Promise<string[]>;
}

interface OmpComposerShape {
  id: string;
  label?: string;
  description?: string;
}

interface OmpComposerShapesModule {
  composerShapeIds(): string[];
  composerShape(id: string): OmpComposerShape;
}

interface OmpLiveDeviceOption {
  value: string;
  label: string;
  description?: string;
}

interface OmpLiveDevicesModule {
  liveDeviceSettingOptions(): Array<[string, OmpLiveDeviceOption[]]>;
}

interface OmpTuiHostModule {
  nativeRendering(): boolean;
}

interface OmpTuiSessionModule {
  terminalCapabilities(): { images: unknown };
}

interface OmpRuntime {
  themes: string[];
  shapes: OmpSettingOption[];
  liveDevices: Map<string, OmpSettingOption[]>;
  hasImageProtocol: boolean;
  nativeRendering: boolean;
}

interface OmpLoaded extends OmpMeta, OmpSettingsModule {
  runtime: OmpRuntime;
}

function result(payload: unknown): void {
  process.stdout.write(`\n${MARKER}${JSON.stringify(payload)}\n`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function optionOf(raw: unknown): OmpSettingOption | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = "value" in raw ? raw.value : undefined;
  if (value === undefined || value === null) return undefined;
  const label = "label" in raw && typeof raw.label === "string" && raw.label ? raw.label : String(value);
  const description = "description" in raw && typeof raw.description === "string" ? raw.description : undefined;
  return { value: String(value), label, ...(description ? { description } : {}) };
}

function optionsOf(uiOptions: unknown): OmpSettingOption[] | undefined {
  if (!Array.isArray(uiOptions) || uiOptions.length === 0) return undefined;
  const options: OmpSettingOption[] = [];
  for (const raw of uiOptions) {
    const option = optionOf(raw);
    if (option) options.push(option);
  }
  return options.length > 0 ? options : undefined;
}

/**
 * Runtime option lists for settings whose ui.options is "runtime", mirroring the TUI settings panel.
 * todo.backend stays free text: its other choices are extension-registered backends that only exist in a running session.
 */
function runtimeOptionsOf(settingId: string, runtime: OmpRuntime): OmpSettingOption[] | undefined {
  if (settingId === "theme.dark" || settingId === "theme.light") {
    return runtime.themes.length > 0
      ? runtime.themes.map((name) => ({ value: name, label: name, dynamic: true }))
      : undefined;
  }
  if (settingId === "composer.shape") return runtime.shapes.length > 0 ? runtime.shapes : undefined;
  return runtime.liveDevices.get(settingId);
}

function controlOf(
  setting: OmpSetting,
  runtime: OmpRuntime,
): Pick<OmpSettingEntry, "control" | "options" | "ordered"> {
  const ui = setting.ui;
  const opts =
    optionsOf(ui?.options) ?? (ui?.options === "runtime" ? runtimeOptionsOf(setting.id, runtime) : undefined);
  switch (setting.type) {
    case "boolean":
      return { control: "boolean" };
    case "enum":
      return {
        control: "select",
        options: opts ?? (setting.enumValues ?? []).map((value) => ({ value, label: value })),
      };
    case "string":
      return opts ? { control: "select", options: opts } : { control: "text" };
    case "number":
      return opts ? { control: "select", options: opts } : { control: "number" };
    case "array":
      if (ui?.editor === "json") return { control: "json" };
      if (opts) return { control: "multiselect", options: opts, ...(ui?.ordered === true ? { ordered: true } : {}) };
      return { control: "json" };
    default:
      return { control: "json" };
  }
}

function walkRaw(layer: unknown, segments: readonly string[]): unknown {
  let current: unknown = layer;
  for (const segment of segments) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function hasValue(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

/** Mirrors vendor config/settings-ui.ts CONDITIONS against this helper's settings instance. */
function createConditionCheck(
  byId: Map<string, OmpSetting>,
  instance: OmpSettingsInstance,
  runtime: OmpRuntime,
): (name: string | undefined) => boolean {
  const value = (id: string): unknown => byId.get(id)?.get(instance);
  const provenance = (id: string): string | undefined => byId.get(id)?.provenance(instance);
  const conditions: Record<string, () => boolean> = {
    macOS: () => process.platform === "darwin",
    hasImageProtocol: () => runtime.hasImageProtocol,
    nativeRendering: () => runtime.nativeRendering,
    advisorEnabled: () => value("advisor.enabled") === true,
    vimModeEnabled: () => value("tui.vimMode") === true,
    composerPredictionsEnabled: () => value("composer.predictions") === true,
    usageLinesShown: () => value("display.usage.enabled") === true,
    requestUsageShown: () => {
      if (value("display.usage.enabled") !== true) return false;
      const items = value("display.usage.items");
      return Array.isArray(items) && items.some((item) => typeof item === "string" && item.startsWith("request."));
    },
    hindsightActive: () => value("memory.backend") === "hindsight",
    mnemopiActive: () => value("memory.backend") === "mnemopi",
    autolearnActive: () => value("autolearn.enabled") === true,
    autoThinkingActive: () => value("defaultThinkingLevel") === "auto",
    usageAwareFallbackEnabled: () => value("retry.usageAwareFallback") === true,
    planModeEnabled: () => value("plan.enabled") === true,
    planAutosaveEnabled: () => value("plan.enabled") === true && value("plan.autosave") === true,
    contextFilesExtraNotProject: () => provenance("contextFiles.extra") !== "project",
    restrictedFoldersNotProject: () => provenance("tools.restrictedFolders") !== "project",
    perCallModelAllowNotProject: () => provenance("task.perCallModelAllow") !== "project",
    unpausedProvidersNotProject: () => provenance("auth.unpausedProviders") !== "project",
    textToolCallsNotProject: () => provenance("tools.textToolCalls") !== "project",
    lspProjectConfigNotProject: () => provenance("lsp.projectConfig") !== "project",
    lspLocalBinariesNotProject: () => provenance("lsp.localBinaries") !== "project",
    lspWorkspaceDiagnosticsNotProject: () => provenance("lsp.workspaceDiagnostics") !== "project",
    spotlightEnabled: () => value("spotlight.experiment.enabled") === true,
  };
  return (name) => (name ? (conditions[name]?.() ?? true) : true);
}

function describe(instance: OmpSettingsInstance, meta: OmpMeta & { runtime: OmpRuntime }, agentDir: string) {
  const { SETTING_TABS, TAB_GROUPS, runtime } = meta;
  const globalLayer = typeof instance.getGlobalSettings === "function" ? instance.getGlobalSettings() : {};
  const knownTabs = new Set(SETTING_TABS);
  const allSettings = meta.orderedSettings();
  const byId = new Map(allSettings.map((setting) => [setting.id, setting]));
  const conditionHolds = createConditionCheck(byId, instance, runtime);
  const rows = allSettings.map((setting, index) => {
    const ui = setting.ui;
    const tab = ui?.tab && knownTabs.has(ui.tab) ? ui.tab : "advanced";
    const segments = setting.segments ?? setting.id.split(".");
    const layered = setting.layered(instance);
    const effective = setting.get(instance);
    const rawGlobal = walkRaw(globalLayer, segments);
    const secret = setting.isCredential === true;
    const { control, options, ordered } = controlOf(setting, runtime);
    // Internal keys stay in the snapshot for OmpBuddy panels that read them by id, and condition-gated rows
    // stay so the translation manifest covers them; the settings panel hides both.
    const hidden = tab === "advanced" || !conditionHolds(ui?.condition);
    const entry: OmpSettingEntry = {
      id: setting.id,
      tab,
      group: ui?.group ?? (tab === "advanced" ? (segments[0] ?? "other") : undefined),
      label: ui?.label ?? setting.id,
      description: ui?.description ?? "",
      ...(ui?.warning ? { warning: ui.warning } : {}),
      valueType: setting.type,
      control,
      ...(options ? { options } : {}),
      ...(ordered ? { ordered: true } : {}),
      secret,
      defaultValue: secret ? null : (setting.default ?? null),
      value: secret ? null : (layered ?? null),
      effective: secret ? null : (effective ?? null),
      isSet: hasValue(layered),
      hasGlobal: rawGlobal !== undefined,
      globalValue: secret ? null : (rawGlobal ?? null),
      provenance: setting.provenance(instance),
      ...(setting.envName ? { envName: setting.envName } : {}),
      ...(hidden ? { hidden: true } : {}),
    };
    return { index, entry };
  });

  const tabOrder = new Map<string, number>(SETTING_TABS.map((tab, index) => [tab, index]));
  const tabRank = (tab: string) => tabOrder.get(tab) ?? SETTING_TABS.length;
  const groupRank = (tab: string, group?: string) => {
    if (tab === "advanced" || !group) return tab === "advanced" ? 0 : -1;
    const list = TAB_GROUPS[tab] ?? [];
    const index = list.indexOf(group);
    return index >= 0 ? index : list.length + 1;
  };
  rows.sort((a, b) => {
    const tabDiff = tabRank(a.entry.tab) - tabRank(b.entry.tab);
    if (tabDiff !== 0) return tabDiff;
    const rankDiff = groupRank(a.entry.tab, a.entry.group) - groupRank(b.entry.tab, b.entry.group);
    if (rankDiff !== 0) return rankDiff;
    const groupDiff = (a.entry.group ?? "").localeCompare(b.entry.group ?? "");
    if (groupDiff !== 0) return groupDiff;
    return a.index - b.index;
  });

  const tabs = [...SETTING_TABS];
  return {
    configPath: path.join(agentDir, "config.yml"),
    tabs,
    entries: rows.map((row) => row.entry),
  };
}

async function loadRuntime(load: (relative: string) => Promise<unknown>): Promise<OmpRuntime> {
  try {
    const [themesModule, shapesModule, devicesModule, tuiHostModule, tuiSessionModule] = (await Promise.all([
      load("../../tui/src/theme/loader.ts"),
      load("ui/styles/composer/shapes.ts"),
      load("live/devices.ts"),
      load("../../tui/src/host.ts"),
      load("../../tui/src/driver/session.ts"),
    ])) as [
      OmpThemeModule,
      OmpComposerShapesModule,
      OmpLiveDevicesModule,
      OmpTuiHostModule,
      OmpTuiSessionModule,
    ];
    const shapes: OmpSettingOption[] = shapesModule.composerShapeIds().map((id) => {
      const shape = shapesModule.composerShape(id);
      return {
        value: id,
        label: shape.label ?? id,
        ...(shape.description ? { description: shape.description } : {}),
      };
    });
    const liveDevices = new Map<string, OmpSettingOption[]>(
      devicesModule.liveDeviceSettingOptions().map(([id, options]) => [
        id,
        options.map((option) => ({
          value: option.value,
          label: option.label,
          ...(option.description ? { description: option.description } : {}),
          ...(option.value ? { dynamic: true } : {}),
        })),
      ]),
    );
    return {
      themes: await themesModule.listThemes().catch(() => []),
      shapes,
      liveDevices,
      hasImageProtocol: tuiSessionModule.terminalCapabilities().images !== null,
      nativeRendering: tuiHostModule.nativeRendering(),
    };
  } catch {
    // Runtime choices are optional: a bad themes dir or moved vendor module must not break settings actions.
    return { themes: [], shapes: [], liveDevices: new Map(), hasImageProtocol: false, nativeRendering: false };
  }
}

async function loadOmp(cliPath: string): Promise<OmpLoaded> {
  const srcDir = path.dirname(path.resolve(cliPath));
  // Bun resolves these .ts entry points and their workspace imports from the vendored tree.
  const load = async (relative: string): Promise<unknown> => import(pathToFileURL(path.join(srcDir, relative)).href);
  const [settingsModule, allSettingsModule, defsModule] = (await Promise.all([
    load("config/settings.ts"),
    load("config/all-settings.ts"),
    load("config/settings-defs.ts"),
  ])) as [
    OmpSettingsModule,
    { orderedSettings: OmpMeta["orderedSettings"] },
    Pick<OmpMeta, "SETTING_TABS" | "TAB_GROUPS">,
  ];
  const runtime = await loadRuntime(load);
  return { ...settingsModule, ...allSettingsModule, ...defsModule, runtime };
}

async function main(): Promise<void> {
  const cliPath = process.argv[2];
  if (!cliPath) throw new Error("missing omp cli path");
  const request = JSON.parse(fs.readFileSync(0, "utf8")) as HelperRequest;
  if (!request?.cwd || !request?.agentDir) throw new Error("missing cwd/agentDir");
  if (request.untrusted) process.env.OMP_UNTRUSTED_PROJECT = "1";
  const cwd = request.untrusted ? request.agentDir : request.cwd;
  const mods = await loadOmp(cliPath);
  const { Settings } = mods;

  if (request.action === "list") {
    const instance = await Settings.loadReadOnly({ cwd, agentDir: request.agentDir });
    result({ ok: true, snapshot: describe(instance, mods, request.agentDir) });
    return;
  }

  if (request.action === "apply" || request.action === "validate") {
    const changes = Array.isArray(request.changes) ? request.changes : [];
    const instance = await Settings.loadIsolated({ cwd, agentDir: request.agentDir });
    const byId = new Map<string, OmpSetting>(mods.orderedSettings().map((setting) => [setting.id, setting]));
    const applyChanges = (): { ok: true } | { ok: false; key: string; error: string } => {
      for (const change of changes) {
        try {
          const setting = byId.get(change.key);
          if (!setting) throw new Error(`Unknown setting: ${change.key}`);
          applyChange(instance, setting, change);
        } catch (err) {
          return { ok: false, key: change.key, error: errorMessage(err) };
        }
      }
      return { ok: true };
    };
    if (request.action === "apply") {
      const applied = applyChanges();
      if (!applied.ok) {
        instance.cancelPendingSaves?.();
        result(applied);
        return;
      }
      await instance.flush();
      const fresh = await Settings.loadReadOnly({ cwd, agentDir: request.agentDir });
      result({ ok: true, snapshot: describe(fresh, mods, request.agentDir) });
      return;
    }
    try {
      const validated = applyChanges();
      if (!validated.ok) {
        result(validated);
        return;
      }
      result({ ok: true });
    } finally {
      instance.cancelPendingSaves?.();
    }
    return;
  }

  if (request.action === "model-role") {
    const role = typeof request.role === "string" ? request.role.trim() : "";
    if (!role) throw new Error("missing model role");
    const value = request.value === null || request.value === undefined ? null : String(request.value).trim() || null;
    const instance = await Settings.loadIsolated({ cwd, agentDir: request.agentDir });
    if (typeof instance.setModelRole !== "function") throw new Error("omp Settings does not support setModelRole");
    instance.setModelRole(role, value ?? undefined);
    await instance.flush();
    const fresh = await Settings.loadReadOnly({ cwd, agentDir: request.agentDir });
    result({ ok: true, snapshot: describe(fresh, mods, request.agentDir) });
    return;
  }

  throw new Error(`Unknown action: ${String(request.action)}`);
}

main().catch((err) => {
  result({ ok: false, error: errorMessage(err) });
  process.exitCode = 1;
});
