const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadI18nStub() {
  return {
    t: (key, params) => {
      if (!params) return key;
      return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
        params[name] === undefined ? match : String(params[name]),
      );
    },
    getLanguage: () => "zh-CN",
    setLanguage: () => {},
  };
}


const {
  SettingsStore,
  normalizeSettings,
  renderModelsYml,
  sameWorkspacePath,
  validateSettingsInput,
} = require("../out/debug/electron/store.js");
const {
  findSessionFileById,
  listSessions,
  readSessionMeta,
  renameSession,
  SessionStatusStore,
  setSessionMode,
  setSessionWorktree,
  updateSessionTitleSlot,
} = require("../out/debug/electron/sessions.js");
const { buildKernelEnv, buildTuiEnv } = require("../out/debug/electron/omp/kernel.js");
const { buildCliArgs, OmpCli } = require("../out/debug/electron/omp/cli.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `pibuddy-${prefix}-`));
}

function loadRendererModule(rel) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

test("todoPhasesFromFrame reads todo tool results and todo_updated frames", () => {
  const { todoPhasesFromFrame } = loadRendererModule("src/lib/messages.ts");
  const phases = [{ name: "Tasks", tasks: [{ content: "A", status: "in_progress" }] }];
  const toolResult = {
    type: "message_end",
    message: { role: "toolResult", toolName: "todo", details: { op: "init", phases } },
  };
  assert.deepEqual(todoPhasesFromFrame(toolResult), phases);
  assert.deepEqual(todoPhasesFromFrame({ type: "todo_updated", phases: [] }), []);
  assert.equal(todoPhasesFromFrame({ type: "message_end", message: { role: "assistant" } }), null);
  assert.equal(todoPhasesFromFrame({ type: "message_end", message: { role: "toolResult", toolName: "bash" } }), null);
  assert.equal(todoPhasesFromFrame({ type: "todo_updated", phases: "bad" }), null);
  assert.equal(todoPhasesFromFrame(null), null);
});

test("image helpers extract tool result images and build data urls", () => {
  const { imageDataUrl, resultImages, collectToolResults } = loadRendererModule("src/lib/messages.ts");
  const image = { type: "image", data: "AAAA", mimeType: "image/webp" };
  assert.equal(imageDataUrl(image), "data:image/webp;base64,AAAA");
  assert.equal(imageDataUrl({ type: "image", data: "AAAA" }), "data:image/png;base64,AAAA");
  assert.equal(imageDataUrl({ type: "image", data: "blob:sha256:abc", mimeType: "image/webp" }), null);
  const result = { content: [{ type: "text", text: "ok" }, image, { type: "image", data: "blob:sha256:bad" }] };
  assert.deepEqual(resultImages(result), [image]);
  const messages = [
    {
      key: "1",
      role: "toolResult",
      toolCallId: "call-1",
      content: [{ type: "text", text: "hello" }, image],
      isError: false,
    },
    { key: "2", role: "assistant", content: [] },
  ];
  const map = collectToolResults(messages);
  assert.equal(map.get("call-1").text, "hello");
  assert.deepEqual(map.get("call-1").images, [image]);
  assert.equal(map.get("call-1").isError, false);
});

test("background job helpers validate payloads and format elapsed time", () => {
  const { parseBackgroundJobs, sameBackgroundJobs, backgroundJobTitle } = loadRendererModule(
    "src/lib/backgroundJobs.ts",
  );
  const { formatClock } = loadRendererModule("src/lib/messages.ts");
  const jobs = parseBackgroundJobs({
    jobs: [
      { id: "job-1", label: "npm run dev", intent: "启动服务（单端口 4826）: 运行开发服务器", startTime: 1000 },
      { id: "", label: "missing id" },
      { id: "job-2", label: "bad time", startTime: "soon" },
      "not-an-object",
    ],
  });
  assert.deepEqual(jobs, [
    { id: "job-1", label: "npm run dev", intent: "启动服务（单端口 4826）: 运行开发服务器", startTime: 1000 },
  ]);
  assert.equal(backgroundJobTitle(jobs[0]), "启动服务（单端口 4826）");
  assert.equal(backgroundJobTitle({ id: "job-3", label: "sleep 30", startTime: 0 }), "sleep 30");
  assert.equal(formatClock(85_000, true), "1m25s");
  assert.equal(formatClock(3_600_000, true), "1h0m");
  assert.equal(formatClock(-10, true), "0s");
  assert.equal(formatClock(85_000), "1m 25s");
  assert.equal(formatClock(3_600_000), "1h 0m");
  assert.equal(
    sameBackgroundJobs(jobs, parseBackgroundJobs({ jobs: [{ id: "job-1", label: "npm run dev", intent: "启动服务（单端口 4826）: 运行开发服务器", startTime: 1000 }] })),
    true,
  );
  assert.equal(sameBackgroundJobs(jobs, []), false);
});

test("renderModelsYml quotes provider ids and preserves reasoning=false", () => {
  const settings = normalizeSettings({
    workspaces: ["C:\\work\\repo"],
    providers: [
      {
        id: "bad: id #1",
        baseUrl: "https://example.test/v1",
        models: [{ id: "m1", reasoning: false }],
      },
    ],
  });
  const yml = renderModelsYml(settings);
  assert.match(yml, /^  "bad: id #1":$/m);
  assert.match(yml, /reasoning: false/);
});

test("normalizeProvider keeps native models.yml fields and renderModelsYml emits them", () => {
  const settings = normalizeSettings({
    providers: [
      {
        id: "gateway",
        name: "Display Only",
        baseUrl: "https://api.example.test/v1",
        apiKey: "DEEPSEEK_API_KEY",
        auth: "apiKey",
        headers: { "X-Title": "OmpBuddy" },
        discovery: { type: "openai-models-list", timeoutMs: 8000, injectV1: false },
        compat: { supportsStore: true },
        extra: { authHeader: true, remoteCompaction: { enabled: true } },
        models: [
          {
            id: "m1",
            input: ["text"],
            cost: { input: 0.1, output: 0.2 },
            compat: { reasoningDisableMode: "none" },
            imageCountBudget: 4,
            kind: "chat",
            extra: { maxContextWindow: 200000 },
          },
        ],
      },
      {
        id: "ollama-local",
        baseUrl: "http://127.0.0.1:11434/v1",
        type: "ollama",
        auth: "none",
        discovery: { type: "ollama" },
        models: [],
      },
      {
        id: "openai",
        baseUrl: "https://proxy.example.test/v1",
        modelOverrides: { "gpt-5": { contextWindow: 400000 } },
      },
    ],
  });
  assert.equal(settings.providers.length, 3);
  const gateway = settings.providers[0];
  assert.equal(gateway.apiKey, "DEEPSEEK_API_KEY");
  assert.deepEqual(gateway.headers, { "X-Title": "OmpBuddy" });
  assert.deepEqual(gateway.discovery, { type: "openai-models-list", timeoutMs: 8000, injectV1: false });
  assert.deepEqual(gateway.models[0].input, ["text"]);
  assert.deepEqual(gateway.models[0].cost, { input: 0.1, output: 0.2 });
  assert.equal(gateway.models[0].imageCountBudget, 4);
  // Defaults still applied for missing fields.
  const plain = normalizeSettings({
    providers: [{ id: "p", baseUrl: "https://x.test/v1", models: [{ id: "m" }] }],
  });
  assert.deepEqual(plain.providers[0].models[0].input, ["text", "image"]);

  const yml = renderModelsYml(settings);
  assert.match(yml, /^  "gateway":$/m);
  assert.match(yml, /^  "ollama-local":$/m);
  assert.match(yml, /^  "openai":$/m);
  assert.match(yml, /apiKey: "DEEPSEEK_API_KEY"/);
  assert.match(yml, /headers: \{"X-Title":"OmpBuddy"\}/);
  assert.match(yml, /discovery: \{"type":"openai-models-list","timeoutMs":8000,"injectV1":false\}/);
  assert.match(yml, /authHeader: true/);
  assert.match(yml, /input: \["text"\]/);
  assert.match(yml, /cost: \{"input":0\.1,"output":0\.2\}/);
  assert.match(yml, /maxContextWindow: 200000/);
  assert.match(yml, /^    auth: "none"$/m);
  assert.match(yml, /^    type: "ollama"$/m);
  assert.match(yml, /modelOverrides: \{"gpt-5":\{"contextWindow":400000\}\}/);
  assert.doesNotMatch(yml, /Display Only/);
  // Override-only provider has no models list and does not invent an api.
  const overrideBlock = yml.slice(yml.indexOf('  "openai":'));
  assert.doesNotMatch(overrideBlock, /models:/);
  assert.doesNotMatch(overrideBlock, /api:/);
});

test("parseOmpModelsOutput extracts models, warnings, discovery failures and redacts secrets", () => {
  const { parseOmpModelsOutput, sanitizeModelText } = require("../out/debug/electron/omp/models.js");
  const stdout = [
    "some log",
    JSON.stringify({
      models: [
        { provider: "gateway", id: "m1", name: "M1", contextWindow: 128000, maxTokens: 16384, reasoning: true, input: ["text"], selector: "gateway/m1" },
        { provider: "openai", id: "gpt-5" },
        { bad: true },
      ],
    }),
  ].join("\n");
  // Real `omp models --json` stderr: detail lines from configError.message are not indented.
  const stderr = [
    "Warning: models.yml validation failed — the entries named below were skipped",
    "Provider broken: \"baseUrl\" is required when defining custom models. The provider entry was skipped.",
    "Warning: gateway model discovery failed (unauthenticated): HTTP 401 from https://x.test/models Bearer sk-secret123456",
  ].join("\n");
  const parsed = parseOmpModelsOutput(stdout, stderr, ["sk-secret123456"]);
  assert.equal(parsed.models.length, 2);
  assert.equal(parsed.models[0].selector, "gateway/m1");
  assert.equal(parsed.configInvalid, true);
  assert.equal(parsed.warnings.length, 1);
  assert.match(parsed.warnings[0], /skipped/);
  assert.match(parsed.warnings[0], /baseUrl/);
  assert.match(parsed.warnings[0], /Provider broken/);
  assert.equal(parsed.discoveryFailures.length, 1);
  assert.equal(parsed.discoveryFailures[0].provider, "gateway");
  assert.equal(parsed.discoveryFailures[0].status, "unauthenticated");
  assert.doesNotMatch(parsed.discoveryFailures[0].error, /sk-secret123456/);
  assert.doesNotMatch(parsed.stderr, /sk-secret123456/);
  assert.equal(
    sanitizeModelText("Authorization: Bearer abc.def token=xyz sk-1234567890"),
    "Authorization: Bearer [REDACTED] token=[REDACTED] [REDACTED]",
  );
});

test("isModelConfigStartupFailure ignores unrelated path matches and catches config errors", () => {
  const { isModelConfigStartupFailure, isRollbackableModelConfigFailure } = require("../out/debug/electron/omp/models.js");
  assert.equal(
    isModelConfigStartupFailure("Cannot find module '@oh-my-pi/pi-utils/dirs' from 'G:\\repo\\model-config\\vendor'"),
    false,
  );
  assert.equal(isModelConfigStartupFailure("spawn ENOENT"), false);
  assert.equal(isModelConfigStartupFailure("models.yml validation failed — custom providers disabled"), true);
  assert.equal(isModelConfigStartupFailure("ConfigError: config.yml has invalid syntax"), true);
  assert.equal(isModelConfigStartupFailure("validateProviderFields: missing baseUrl"), true);
  assert.equal(isRollbackableModelConfigFailure("models.yml validation failed — custom providers disabled"), true);
  assert.equal(isRollbackableModelConfigFailure("validateProviderFields: missing baseUrl"), true);
  assert.equal(isRollbackableModelConfigFailure("ConfigError: config.yml has invalid syntax"), false);
  assert.equal(isRollbackableModelConfigFailure("config.yml read failed"), false);
});

test("resolveProbeApiKey and probeProviderEndpoint follow omp credential resolution and HTTP states", async () => {
  const { probeProviderEndpoint, resolveProbeApiKey } = require("../out/debug/electron/omp/models.js");
  assert.deepEqual(resolveProbeApiKey("!secret-tool", undefined, {}), { skipped: true });
  assert.deepEqual(resolveProbeApiKey("MY_KEY", undefined, { MY_KEY: "sk-env" }), { key: "sk-env" });
  assert.deepEqual(resolveProbeApiKey("MY_KEY", undefined, {}), { key: "MY_KEY" });
  assert.deepEqual(resolveProbeApiKey("MY_KEY", undefined, {}, "env"), { missingEnv: "MY_KEY" });
  assert.deepEqual(resolveProbeApiKey("MY_KEY", undefined, { MY_KEY: "sk-env" }, "env"), { key: "sk-env" });
  assert.deepEqual(resolveProbeApiKey("ollama", undefined, { ollama: "from-env" }, "key"), { key: "ollama" });
  assert.deepEqual(resolveProbeApiKey("sk-literal", undefined, {}), { key: "sk-literal" });
  assert.deepEqual(resolveProbeApiKey(undefined, "none", { MY_KEY: "sk-env" }), {});

  const calls = [];
  const fetchWith = (...responses) => async (url, init) => {
    calls.push({ url, headers: init.headers });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { ok: next.status >= 200 && next.status < 300, status: next.status };
  };
  const provider = {
    id: "p",
    baseUrl: "https://api.example.test/v1",
    apiKey: "MY_KEY",
    models: [{ id: "m1" }],
  };
  const ok = await probeProviderEndpoint(provider, { MY_KEY: "sk-env" }, 2000, fetchWith({ status: 200 }));
  assert.equal(ok.status, "ok");
  assert.equal(ok.httpStatus, 200);
  assert.equal(calls[0].url, "https://api.example.test/v1/models");
  assert.equal(calls[0].headers.Authorization, "Bearer sk-env");

  const denied = await probeProviderEndpoint(provider, { MY_KEY: "sk-env" }, 2000, fetchWith({ status: 401 }));
  assert.equal(denied.status, "failed");
  assert.equal(denied.errorKind, "auth");

  const unsupported = await probeProviderEndpoint(provider, { MY_KEY: "sk-env" }, 2000, fetchWith({ status: 404 }));
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.httpStatus, 404);

  const dnsError = new Error("fetch failed");
  dnsError.cause = { code: "ENOTFOUND" };
  const dns = await probeProviderEndpoint(provider, { MY_KEY: "sk-env" }, 2000, fetchWith(dnsError));
  assert.equal(dns.status, "failed");
  assert.equal(dns.errorKind, "dns");

  const missingCalls = calls.length;
  const missing = await probeProviderEndpoint(provider, {}, 2000, fetchWith({ status: 200 }), "env");
  assert.equal(missing.status, "failed");
  assert.equal(missing.errorKind, "auth");
  assert.match(missing.message, /MY_KEY/);
  assert.equal(calls.length, missingCalls);

  const literalProvider = { ...provider, apiKey: "ollama" };
  const literal = await probeProviderEndpoint(
    literalProvider,
    {},
    2000,
    fetchWith({ status: 200 }),
    "key",
  );
  assert.equal(literal.status, "ok");
  assert.equal(calls[calls.length - 1].headers.Authorization, "Bearer ollama");

  const before = calls.length;
  const skipped = await probeProviderEndpoint({ ...provider, apiKey: "!op read secret" }, {}, 2000, fetchWith({ status: 200 }));
  assert.equal(skipped.status, "skipped");
  assert.equal(calls.length, before);

  const anthropicCalls = [];
  const anthropicFetch = async (url, init) => {
    anthropicCalls.push({ url, headers: init.headers });
    return { ok: true, status: 200 };
  };
  await probeProviderEndpoint(
    { id: "a", api: "anthropic-messages", baseUrl: "https://api.anthropic.com", apiKey: "sk-ant", models: [] },
    {},
    2000,
    anthropicFetch,
  );
  assert.equal(anthropicCalls[0].url, "https://api.anthropic.com/v1/models");
  assert.equal(anthropicCalls[0].headers["x-api-key"], "sk-ant");
});

test("runOmpModels validates in a temp agent dir and caps discovery timeout only for validate", async () => {
  const { runOmpModels } = require("../out/debug/electron/omp/models.js");
  const dir = tempDir("models-run");
  const realOmpRoot = path.join(dir, "real-omp");
  const realAgentDir = path.join(realOmpRoot, "agent");
  const cwd = path.join(dir, "cwd");
  fs.mkdirSync(realAgentDir, { recursive: true });
  fs.mkdirSync(cwd, { recursive: true });
  const fakeCli = path.join(dir, "fake-cli.cjs");
  fs.writeFileSync(
    fakeCli,
    `const fs = require("fs"), path = require("path");
const dir = process.env.PI_CODING_AGENT_DIR || "";
const file = path.join(dir, "models.yml");
const yml = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const capped = /"timeoutMs":1500/.test(yml);
const kindAll = process.argv.includes("--kind") && process.argv.includes("all");
const models = [{ provider: "cand", id: "m1", name: capped ? "capped" : "uncapped", selector: "cand/m1" }];
if (kindAll) models.push({ provider: "cand", id: "img-1", kind: "image" });
console.log(JSON.stringify({ models }));`,
    "utf8",
  );
  const options = {
    cwd,
    ompRoot: realOmpRoot,
    agentDir: realAgentDir,
    env: { CAND_KEY: "secret-value-123" },
    paths: { bun: process.execPath, cli: fakeCli },
  };
  const candidates = [
    {
      id: "cand",
      baseUrl: "http://127.0.0.1:9/v1",
      apiKey: "CAND_KEY",
      discovery: { type: "ollama", timeoutMs: 60000 },
      models: [],
    },
  ];
  try {
    const validated = await runOmpModels(options, { mode: "validate", providers: candidates });
    assert.equal(validated.ok, true);
    assert.equal(validated.models[0].name, "capped");
    assert.equal(fs.existsSync(path.join(realAgentDir, "models.yml")), false);

    const empty = await runOmpModels(options, { mode: "validate", providers: [] });
    assert.equal(empty.ok, true);
    assert.equal(empty.models.length, 0);
    assert.equal(empty.configInvalid, false);

    const tested = await runOmpModels(options, { mode: "test", providers: candidates, targetProvider: "cand" });
    assert.equal(tested.ok, true);
    assert.equal(tested.models[0].name, "uncapped");
    assert.equal(tested.probe, undefined);
    assert.equal(fs.existsSync(path.join(realAgentDir, "models.yml")), false);

    const listedChat = await runOmpModels(options, { mode: "list" });
    assert.equal(listedChat.models.some((model) => model.kind === "image"), false);
    const listedAll = await runOmpModels(options, { mode: "list", kind: "all" });
    assert.equal(listedAll.models.some((model) => model.kind === "image"), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("envRecordToEntries and envEntriesToRecord trim keys but preserve value whitespace", () => {
  const { envRecordToEntries, envEntriesToRecord } = loadRendererModule("src/lib/modelConfig.ts");
  const entries = envRecordToEntries({ DEEPSEEK_API_KEY: "sk-a", OPENAI_API_KEY: "sk-b" });
  assert.deepEqual(entries, [
    { key: "DEEPSEEK_API_KEY", value: "sk-a" },
    { key: "OPENAI_API_KEY", value: "sk-b" },
  ]);
  assert.deepEqual(
    envEntriesToRecord([
      { key: " DEEPSEEK_API_KEY ", value: " sk-a " },
      { key: "", value: "orphan" },
      { key: "EMPTY_VALUE", value: "   " },
      { key: "OPENAI_API_KEY", value: "sk-b" },
    ]),
    { DEEPSEEK_API_KEY: " sk-a ", OPENAI_API_KEY: "sk-b" },
  );
});

test("clearDanglingDefaultModel clears defaults whose custom provider or declared model was removed", () => {
  const { clearDanglingDefaultModel } = loadRendererModule("src/lib/modelConfig.ts");
  const previous = [
    { id: "mygw", models: [{ id: "m1" }, { id: "m2" }] },
    { id: "other", models: [] },
  ];
  assert.deepEqual(clearDanglingDefaultModel("openai/gpt-5", previous, previous), {
    defaultModel: "openai/gpt-5",
    cleared: false,
  });
  assert.deepEqual(clearDanglingDefaultModel("mygw/m1", previous, previous), {
    defaultModel: "mygw/m1",
    cleared: false,
  });
  assert.deepEqual(clearDanglingDefaultModel("mygw/m1", previous, [{ id: "mygw", models: [{ id: "m2" }] }]), {
    defaultModel: null,
    cleared: true,
  });
  assert.deepEqual(clearDanglingDefaultModel("mygw/m1", previous, [{ id: "other", models: [] }]), {
    defaultModel: null,
    cleared: true,
  });
  assert.deepEqual(clearDanglingDefaultModel("other/discovered", previous, []), {
    defaultModel: null,
    cleared: true,
  });
});

test("SettingsStore backs up model config and prunes to ten snapshots", () => {
  const dir = tempDir("backup");
  const ws = path.join(dir, "workspace");
  fs.mkdirSync(ws);
  const store = new SettingsStore(dir, ws);
  store.save({ providers: [{ id: "p", baseUrl: "https://x.test/v1", models: [{ id: "m" }] }] });
  for (let i = 0; i < 12; i += 1) {
    assert.ok(store.backupModelsConfig());
  }
  const files = fs.readdirSync(path.join(dir, "backups", "models")).filter((name) => name.endsWith(".json"));
  assert.equal(files.length, 10);
  const snapshot = store.get();
  store.save({ providers: [] });
  assert.equal(store.get().providers.length, 0);
  store.restoreSnapshot(snapshot);
  assert.equal(store.get().providers.length, 1);
  assert.match(fs.readFileSync(store.modelsFile, "utf8"), /"p":/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("SettingsStore recovers from backup when settings.json is corrupted", () => {
  const dir = tempDir("settings");
  const ws = path.join(dir, "workspace");
  fs.mkdirSync(ws);
  const store = new SettingsStore(dir, ws);
  store.save({ defaultModel: "custom/model", workspaces: [ws] });
  fs.writeFileSync(store.file, "{ broken", "utf8");

  const reloaded = new SettingsStore(dir, ws);
  assert.equal(reloaded.get().defaultModel, "custom/model");
  assert.deepEqual(reloaded.get().workspaces, [ws]);
  assert.match(reloaded.recoveryWarning ?? "", /备份/);
  assert.equal(fs.readdirSync(dir).some((name) => name.startsWith("settings.json.corrupt-")), true);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("normalizeSettings drops invalid workspace paths and dedupes case-insensitively on win32", () => {
  const dir = tempDir("ws-paths");
  const ws = path.join(dir, "Repo");
  const altCase = process.platform === "win32" ? ws.toUpperCase() : ws;
  const settings = normalizeSettings({
    workspaces: ["", "   ", "relative/path", ` ${ws} `, altCase],
    defaultWorkspace: altCase,
    workspaceNames: { [altCase]: "主仓库" },
    groupOrder: ["", altCase],
  });
  assert.deepEqual(settings.workspaces, [ws]);
  assert.equal(settings.defaultWorkspace, ws);
  assert.equal(settings.workspaceNames[ws], "主仓库");
  assert.deepEqual(settings.groupOrder, [ws]);
  assert.equal(sameWorkspacePath(ws, ws.toUpperCase()), process.platform === "win32");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("SettingsStore matches defaultWorkspace case-insensitively on win32", () => {
  const dir = tempDir("ws-default");
  const ws = path.join(dir, "Repo");
  fs.mkdirSync(ws);
  const defaultCase = process.platform === "win32" ? ws.toUpperCase() : ws;
  fs.writeFileSync(
    path.join(dir, "settings.json"),
    JSON.stringify({ version: 1, workspaces: [ws], defaultWorkspace: defaultCase }),
    "utf8",
  );
  const store = new SettingsStore(dir, ws);
  assert.equal(store.get().defaultWorkspace, ws);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("normalizeSettings defaults approvalMode to write and drops unsupported thinking levels", () => {
  assert.equal(normalizeSettings({}).approvalMode, "write");
  assert.equal(normalizeSettings({ approvalMode: "bogus" }).approvalMode, "write");
  assert.equal(normalizeSettings({ approvalMode: "yolo" }).approvalMode, "yolo");
  assert.equal(normalizeSettings({ thinkingLevel: "bogus" }).thinkingLevel, undefined);
  assert.equal(normalizeSettings({ thinkingLevel: "auto" }).thinkingLevel, undefined);
  assert.equal(normalizeSettings({ thinkingLevel: "high" }).thinkingLevel, "high");
});

test("validateSettingsInput rejects invalid providers, duplicate models, and unsupported thinking levels", () => {
  const errors = validateSettingsInput({
    providers: [
      { id: "bad id!", models: [{ id: "m 1" }, { id: "dup" }, { id: "dup" }] },
      { id: "good", models: [] },
      { id: "GOOD", models: [] },
    ],
    thinkingLevel: "bogus",
    env: { PI_CONFIG_ROOT: "/evil", NODE_OPTIONS: "--bad", GOOD_KEY: "v" },
  });
  assert.equal(errors.some((message) => message.includes("服务 ID 只能包含")), true);
  assert.equal(errors.some((message) => message.includes("不能包含空白字符")), true);
  assert.equal(errors.some((message) => message.includes('模型 ID "dup" 重复')), true);
  assert.equal(errors.some((message) => message.includes("服务 ID 与 #2 重复")), true);
  assert.equal(errors.some((message) => message.includes("思考强度不受支持")), true);
  assert.equal(errors.some((message) => message.includes("PI_CONFIG_ROOT")), true);
  assert.equal(errors.some((message) => message.includes("NODE_OPTIONS")), true);
  assert.deepEqual(
    validateSettingsInput({
      providers: [{ id: "good", models: [{ id: "m1" }] }],
      thinkingLevel: "high",
      env: { GOOD_KEY: "v" },
    }),
    [],
  );
});

test("SettingsStore rolls back settings.json when models.yml write fails and keeps previous backup", () => {
  const dir = tempDir("settings-rollback");
  const ws = path.join(dir, "workspace");
  fs.mkdirSync(ws);
  const store = new SettingsStore(dir, ws);
  store.save({ approvalMode: "write" });
  store.save({ approvalMode: "yolo" });
  const previous = JSON.parse(fs.readFileSync(`${store.file}.bak`, "utf8"));
  assert.equal(previous.approvalMode, "write");

  const before = store.get();
  store.writeOmpConfig = () => {
    throw new Error("disk full");
  };
  assert.throws(() => store.save({ thinkingLevel: "high" }), /disk full/);
  assert.equal(store.get().thinkingLevel, before.thinkingLevel);
  const reread = new SettingsStore(dir, ws);
  assert.equal(reread.get().thinkingLevel, before.thinkingLevel);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("SettingsStore persists and reads last-good snapshots for rollback", () => {
  const dir = tempDir("settings-last-good");
  const ws = path.join(dir, "workspace");
  fs.mkdirSync(ws);
  const store = new SettingsStore(dir, ws);
  store.save({ approvalMode: "write", thinkingLevel: "low" });
  store.writeLastGoodSnapshot();
  store.save({ approvalMode: "yolo", thinkingLevel: "high" });
  const snapshot = store.readLastGoodSnapshot();
  assert.equal(snapshot.approvalMode, "write");
  assert.equal(snapshot.thinkingLevel, "low");
  assert.equal(fs.existsSync(store.lastGoodFile), true);
  store.clearLastGoodSnapshot();
  assert.equal(store.readLastGoodSnapshot(), null);
  assert.equal(fs.existsSync(store.lastGoodFile), false);
  store.writeLastGoodSnapshot(snapshot);
  store.restoreSnapshot(snapshot);
  assert.equal(fs.existsSync(store.lastGoodFile), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("normalizeSettings drops invalid and reserved kernel env keys and keeps valid ones", () => {
  const settings = normalizeSettings({
    env: {
      GOOD_KEY: "v",
      "1BAD": "x",
      "BAD-KEY": "y",
      PI_CONFIG_ROOT: "/evil",
      PI_CODING_AGENT_DIR: "/evil",
      PI_PROFILE: "evil",
      OMP_PROFILE: "evil",
      PI_NO_PTY: "0",
      NODE_OPTIONS: "--inspect",
      ELECTRON_RUN_AS_NODE: "1",
      pi_profile: "evil",
      pi_config_root: "/evil",
      omp_profile: "evil",
      pi_no_pty: "0",
    },
  });
  assert.deepEqual(settings.env, { GOOD_KEY: "v" });
});

test("renameSession updates header and preserves title slot width and messages", async () => {
  const agentDir = tempDir("agent");
  const sessionDir = path.join(agentDir, "sessions", "proj");
  fs.mkdirSync(sessionDir, { recursive: true });
  const file = path.join(sessionDir, "s1.jsonl");

  const makeLine = (pad) =>
    `${JSON.stringify({
      type: "title",
      v: 1,
      title: "old",
      source: "user",
      updatedAt: "2026-01-01T00:00:00.000Z",
      pad,
    })}\n`;
  const emptyLen = Buffer.byteLength(makeLine(""), "utf8");
  const slot = makeLine(" ".repeat(256 - emptyLen));
  assert.equal(Buffer.byteLength(slot, "utf8"), 256);

  const message = JSON.stringify({
    type: "message",
    message: { role: "user", content: "hello" },
  });
  fs.writeFileSync(file, `${slot}${JSON.stringify({ type: "session", id: "s1", title: "old" })}\n${message}\n`);

  const title = await renameSession(agentDir, file, "新标题");
  assert.equal(title, "新标题");
  const lines = fs.readFileSync(file, "utf8").split("\n");
  assert.equal(Buffer.byteLength(`${lines[0]}\n`, "utf8"), 256);
  assert.equal(JSON.parse(lines[0]).title, "新标题");
  assert.equal(JSON.parse(lines[1]).title, "新标题");
  assert.equal(JSON.parse(lines[2]).message.content, "hello");
  assert.equal(fs.existsSync(`${file}.tmp`), false);
  fs.rmSync(agentDir, { recursive: true, force: true });
});

test("renameSession rejects files outside the sessions directory", async () => {
  const agentDir = tempDir("agent-outside");
  const outside = path.join(agentDir, "outside.jsonl");
  fs.writeFileSync(outside, "");
  await assert.rejects(() => renameSession(agentDir, outside, "x"), /无效的会话文件/);
  fs.rmSync(agentDir, { recursive: true, force: true });
});

test("updateSessionTitleSlot rewrites only the fixed-width title slot in place", async () => {
  const agentDir = tempDir("agent-slot");
  const sessionDir = path.join(agentDir, "sessions", "proj");
  fs.mkdirSync(sessionDir, { recursive: true });
  const file = path.join(sessionDir, "s1.jsonl");
  const makeLine = (pad) =>
    `${JSON.stringify({
      type: "title",
      v: 1,
      title: "",
      updatedAt: "2026-01-01T00:00:00.000Z",
      pad,
    })}\n`;
  const slot = makeLine(" ".repeat(256 - Buffer.byteLength(makeLine(""), "utf8")));
  const body = `${JSON.stringify({ type: "session", id: "s1", cwd: "/tmp/proj" })}\n${JSON.stringify({
    type: "message",
    message: { role: "user", content: "hello" },
  })}\n`;
  fs.writeFileSync(file, `${slot}${body}`);
  const before = fs.statSync(file);

  const title = await updateSessionTitleSlot(agentDir, file, "1+1=");
  assert.equal(title, "1+1=");
  const bytes = fs.readFileSync(file);
  assert.equal(Buffer.byteLength(bytes.subarray(0, 256).toString("utf8"), "utf8"), 256);
  assert.equal(JSON.parse(bytes.subarray(0, bytes.indexOf(0x0a)).toString("utf8")).title, "1+1=");
  assert.equal(bytes.subarray(256).toString("utf8"), body);
  assert.equal(fs.statSync(file).size, before.size);
  // An existing title (e.g. omp auto title) is kept.
  assert.equal(await updateSessionTitleSlot(agentDir, file, "other"), "1+1=");
  assert.equal(fs.readFileSync(file).subarray(256).toString("utf8"), body);
  await assert.rejects(() => updateSessionTitleSlot(agentDir, file, "  "), /会话名称不能为空/);
  await assert.rejects(() => updateSessionTitleSlot(agentDir, path.join(agentDir, "outside.jsonl"), "x"), /无效的会话文件/);
  const slotless = path.join(sessionDir, "legacy.jsonl");
  fs.writeFileSync(slotless, `${JSON.stringify({ type: "session", id: "legacy" })}\n${"x".repeat(300)}`);
  await assert.rejects(() => updateSessionTitleSlot(agentDir, slotless, "x"), /无法识别会话文件格式/);
  fs.rmSync(agentDir, { recursive: true, force: true });
});

test("buildKernelEnv isolates omp state from host env and reserved user overrides", () => {
  const saved = {
    OMP_PROFILE: process.env.OMP_PROFILE,
    PI_PROFILE: process.env.PI_PROFILE,
    PI_CONFIG_ROOT: process.env.PI_CONFIG_ROOT,
    PI_CONFIG_DIR: process.env.PI_CONFIG_DIR,
    PB_HOME: process.env.PB_HOME,
    NODE_OPTIONS: process.env.NODE_OPTIONS,
    ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE,
    HOST_NEUTRAL_KEY: process.env.HOST_NEUTRAL_KEY,
  };
  process.env.OMP_PROFILE = "host";
  process.env.PI_PROFILE = "host";
  process.env.PI_CONFIG_ROOT = "/host/omp";
  process.env.PI_CONFIG_DIR = "/host/dir";
  process.env.PB_HOME = "/host/pb";
  process.env.NODE_OPTIONS = "--inspect";
  process.env.ELECTRON_RUN_AS_NODE = "1";
  process.env.HOST_NEUTRAL_KEY = "keep";
  try {
    const env = buildKernelEnv({
      ompRoot: "/app/omp",
      agentDir: "/app/omp/agent",
      env: {
        PI_CONFIG_ROOT: "/evil",
        PI_CODING_AGENT_DIR: "/evil",
        PI_CONFIG_DIR: "/evil",
        PI_PROFILE: "evil",
        OMP_PROFILE: "evil",
        PI_NO_PTY: "0",
        PB_HOME: "/evil",
        CUSTOM_KEY: "ok",
      },
    });
    assert.equal(env.OMP_PROFILE, undefined);
    assert.equal(env.PI_PROFILE, undefined);
    assert.equal(env.PI_CONFIG_DIR, undefined);
    assert.equal(env.PB_HOME, undefined);
    assert.equal(env.NODE_OPTIONS, undefined);
    assert.equal(env.ELECTRON_RUN_AS_NODE, undefined);
    assert.equal(env.PI_CONFIG_ROOT, "/app/omp");
    assert.equal(env.PI_CODING_AGENT_DIR, "/app/omp/agent");
    assert.equal(env.PI_NO_PTY, "1");
    assert.equal(env.HOST_NEUTRAL_KEY, "keep");
    assert.equal(env.CUSTOM_KEY, "ok");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("buildKernelEnv filters reserved keys case-insensitively on Windows env names", () => {
  const keys = ["pi_profile", "pi_config_dir", "omp_profile", "pb_home"];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) process.env[key] = "host-lower";
  try {
    const env = buildKernelEnv({
      ompRoot: "/app/omp",
      agentDir: "/app/omp/agent",
      env: {
        pi_profile: "evil",
        pi_config_dir: "evil",
        omp_profile: "evil",
        pi_no_pty: "0",
        pi_config_root: "/evil",
        pi_coding_agent_dir: "/evil",
        pb_home: "/evil",
        CUSTOM_KEY: "ok",
      },
    });
    const byUpper = new Map();
    for (const [key, value] of Object.entries(env)) {
      const upper = key.toUpperCase();
      byUpper.set(upper, [...(byUpper.get(upper) ?? []), value]);
    }
    for (const forbidden of ["PI_PROFILE", "OMP_PROFILE", "PI_CONFIG_DIR", "PB_HOME"]) {
      assert.equal(byUpper.has(forbidden), false, `${forbidden} leaked`);
    }
    assert.deepEqual(byUpper.get("PI_CONFIG_ROOT"), ["/app/omp"]);
    assert.deepEqual(byUpper.get("PI_CODING_AGENT_DIR"), ["/app/omp/agent"]);
    assert.deepEqual(byUpper.get("PI_NO_PTY"), ["1"]);
    assert.equal(env.CUSTOM_KEY, "ok");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("buildTuiEnv keeps TUI colors and PTY support while isolating omp state", () => {
  const saved = {
    NO_COLOR: process.env.NO_COLOR,
    FORCE_COLOR: process.env.FORCE_COLOR,
    TERM: process.env.TERM,
    COLORTERM: process.env.COLORTERM,
    pi_no_pty: process.env.pi_no_pty,
    PB_HOME: process.env.PB_HOME,
  };
  process.env.NO_COLOR = "1";
  process.env.FORCE_COLOR = "0";
  process.env.TERM = "dumb";
  process.env.COLORTERM = "";
  process.env.pi_no_pty = "0";
  process.env.PB_HOME = "/host/pb";
  try {
    const env = buildTuiEnv({
      ompRoot: "/app/omp",
      agentDir: "/app/omp/agent",
      env: {
        NO_COLOR: "1",
        FORCE_COLOR: "0",
        PI_NO_PTY: "1",
        pi_config_root: "/evil",
        PI_CODING_AGENT_DIR: "/evil",
        PB_HOME: "/evil",
        CUSTOM_KEY: "ok",
      },
    });
    const byUpper = new Map();
    for (const [key, value] of Object.entries(env)) {
      const upper = key.toUpperCase();
      byUpper.set(upper, [...(byUpper.get(upper) ?? []), value]);
    }
    assert.equal(byUpper.has("NO_COLOR"), false);
    assert.deepEqual(byUpper.get("FORCE_COLOR"), ["1"]);
    assert.deepEqual(byUpper.get("TERM"), ["xterm-256color"]);
    assert.deepEqual(byUpper.get("COLORTERM"), ["truecolor"]);
    assert.equal(byUpper.has("PI_NO_PTY"), false);
    assert.equal(byUpper.has("PB_HOME"), false);
    assert.deepEqual(byUpper.get("PI_CONFIG_ROOT"), ["/app/omp"]);
    assert.deepEqual(byUpper.get("PI_CODING_AGENT_DIR"), ["/app/omp/agent"]);
    assert.deepEqual(byUpper.get("CUSTOM_KEY"), ["ok"]);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("buildCliArgs resumes by file or id and keeps a flag-shaped prompt after --", () => {
  const cli = "C:\\\\vendor\\\\cli.ts";
  const uuid = "0190f8c4-7a1b-7cde-8f01-0123456789ab";
  assert.deepEqual(
    buildCliArgs(cli, {
      sessionId: uuid,
      sessionFile: "C:\\\\data\\\\sessions\\\\2026-01-01T00-00-00-000Z_" + uuid + ".jsonl",
      approvalMode: "yolo",
      thinkingLevel: "high",
      prompt: "-fix this bug",
    }),
    [
      cli,
      "--session",
      "C:\\\\data\\\\sessions\\\\2026-01-01T00-00-00-000Z_" + uuid + ".jsonl",
      "--approval-mode",
      "yolo",
      "--thinking",
      "high",
      "--",
      "-fix this bug",
    ],
  );
  const fresh = buildCliArgs(cli, { sessionId: uuid, thinkingLevel: "auto" });
  assert.deepEqual(fresh, [cli, "--session-id", uuid]);
  assert.equal(fresh.includes("--mode"), false);
  assert.deepEqual(buildCliArgs(cli, { sessionId: uuid, prompt: "   " }), [cli, "--session-id", uuid]);
});

test("session mode metadata persists, merges with worktree metadata, and drives listSessions", async () => {
  const agentDir = tempDir("agent-mode");
  const userDataDir = tempDir("user-mode");
  const workspace = tempDir("workspace-mode");
  const id = "0190f8c4-7a1b-7cde-8f01-0123456789ab";
  const bucket = path.join(agentDir, "sessions", "test-bucket");
  fs.mkdirSync(bucket, { recursive: true });
  const file = path.join(bucket, `2026-01-01T00-00-00-000Z_${id}.jsonl`);
  const lines = [
    JSON.stringify({ type: "title", v: 1, title: "示例会话", source: "user", updatedAt: new Date().toISOString(), pad: "" }),
    JSON.stringify({ type: "session", id, timestamp: new Date().toISOString(), cwd: workspace }),
    JSON.stringify({
      type: "message",
      message: { role: "assistant", content: [{ type: "text", text: "hi" }], stopReason: "stop" },
    }),
  ];
  fs.writeFileSync(file, `${lines.join("\n")}\n`, "utf8");

  await setSessionMode(userDataDir, id, "cli");
  let meta = await readSessionMeta(userDataDir);
  assert.equal(meta[id]?.mode, "cli");

  await setSessionWorktree(userDataDir, {
    sessionId: id,
    groupCwd: workspace,
    path: path.join(workspace, "wt"),
    branch: "task/one",
    baseBranch: "main",
    repoCwd: workspace,
    createdAt: 123,
  });
  meta = await readSessionMeta(userDataDir);
  assert.equal(meta[id]?.mode, "cli");
  assert.equal(meta[id]?.worktree?.branch, "task/one");

  const found = await findSessionFileById(agentDir, id);
  assert.equal(found, path.resolve(file));
  assert.equal(await findSessionFileById(agentDir, "0190f8c4-7a1b-7cde-8f01-000000000000"), undefined);

  const list = await listSessions(agentDir, userDataDir);
  const row = list.find((session) => session.id === id);
  assert.ok(row);
  assert.equal(row.mode, "cli");
  assert.equal(row.worktree?.branch, "task/one");
  assert.equal(row.title, "示例会话");

  fs.rmSync(agentDir, { recursive: true, force: true });
  fs.rmSync(userDataDir, { recursive: true, force: true });
  fs.rmSync(workspace, { recursive: true, force: true });
});

test("SessionStatusStore.clear lets transcript inference take over", () => {
  const userDataDir = tempDir("status-clear");
  const id = "session-clear";
  const first = new SessionStatusStore(userDataDir);
  first.set(id, "working", "running");
  assert.equal(first.get(id), "working");
  first.clear(id);
  assert.equal(first.get(id), undefined);
  const second = new SessionStatusStore(userDataDir);
  assert.equal(second.get(id), undefined);
  fs.rmSync(userDataDir, { recursive: true, force: true });
});

test("CLI start token cancels older in-flight starts", () => {
  const { CliStartToken } = loadRendererModule("src/lib/cliStartToken.ts");
  const token = new CliStartToken();
  const first = token.next();
  assert.equal(token.isCurrent(first), true);
  const second = token.next();
  assert.equal(token.isCurrent(first), false);
  assert.equal(token.isCurrent(second), true);
});

function fakePty() {
  let onData = null;
  let onExit = null;
  const writes = [];
  const proc = {
    pid: 1234,
    onData(callback) {
      onData = callback;
    },
    onExit(callback) {
      onExit = callback;
    },
    write(data) {
      writes.push(data);
    },
    resize() {},
    kill() {},
  };
  return {
    proc,
    writes,
    emitData(data) {
      onData?.(data);
    },
    emitExit(exitCode) {
      onExit?.({ exitCode });
    },
  };
}

test("OmpCli stop waits for session file discovery after the process exits", async () => {
  const pty = require("node-pty");
  const sessions = require("../out/debug/electron/sessions.js");
  const originalSpawn = pty.spawn;
  const originalFind = sessions.findSessionFileById;
  const dir = tempDir("cli-stop");
  const agentDir = path.join(dir, "agent");
  const sessionId = "0190f8c4-7a1b-7cde-8f01-0123456789ab";
  const fake = fakePty();
  let resolveFile;
  const discovery = new Promise((resolve) => {
    resolveFile = resolve;
  });
  try {
    pty.spawn = () => fake.proc;
    sessions.findSessionFileById = () => discovery;
    const cli = new OmpCli({
      workspace: dir,
      sessionId,
      ompRoot: dir,
      agentDir,
      paths: { bun: "bun", cli: "cli.ts" },
      cols: 80,
      rows: 24,
    });
    const exits = [];
    cli.on("exit", (event) => exits.push(event));
    cli.start();
    fake.emitExit(0);
    let stopped = false;
    const stopPromise = cli.stop().then(() => {
      stopped = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(stopped, false);
    const sessionFile = path.join(agentDir, "sessions", "bucket", `2026-01-01T00-00-00-000Z_${sessionId}.jsonl`);
    resolveFile(sessionFile);
    await stopPromise;
    assert.equal(cli.getSessionFile(), path.resolve(sessionFile));
    assert.equal(exits.length, 1);
    assert.equal(exits[0].exitCode, 0);
  } finally {
    pty.spawn = originalSpawn;
    sessions.findSessionFileById = originalFind;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("OmpCli discovers a new session file from the watcher before the fallback poll", async () => {
  const pty = require("node-pty");
  const originalSpawn = pty.spawn;
  const dir = tempDir("cli-watch");
  const agentDir = path.join(dir, "agent");
  const sessionId = "0190f8c4-7a1b-7cde-8f01-0123456789ab";
  const bucket = path.join(agentDir, "sessions", "bucket");
  fs.mkdirSync(bucket, { recursive: true });
  const fake = fakePty();
  let watchTimer = null;
  try {
    pty.spawn = () => fake.proc;
    const cli = new OmpCli({
      workspace: dir,
      sessionId,
      ompRoot: dir,
      agentDir,
      paths: { bun: "bun", cli: "cli.ts" },
      cols: 80,
      rows: 24,
    });
    let discovered;
    const sessionEvent = new Promise((resolve, reject) => {
      cli.on("session", (file) => {
        discovered = file;
        clearTimeout(watchTimer);
        resolve(file);
      });
      watchTimer = setTimeout(() => reject(new Error("session watch did not fire")), 1500);
    });
    cli.start();
    await new Promise((resolve) => setTimeout(resolve, 350));
    const sessionFile = path.join(bucket, `2026-01-01T00-00-00-000Z_${sessionId}.jsonl`);
    fs.writeFileSync(sessionFile, "{}\n", "utf8");
    await sessionEvent;
    assert.equal(discovered, path.resolve(sessionFile));
    const fileEvent = new Promise((resolve, reject) => {
      watchTimer = setTimeout(() => reject(new Error("file watch did not fire")), 2000);
      cli.on("file", (file) => {
        clearTimeout(watchTimer);
        resolve(file);
      });
    });
    fs.appendFileSync(sessionFile, '{"type":"message"}\n');
    assert.equal(await fileEvent, path.resolve(sessionFile));
    fake.emitExit(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    clearTimeout(watchTimer);
    pty.spawn = originalSpawn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("OmpCli replay buffer contains only flushed output", async () => {
  const pty = require("node-pty");
  const originalSpawn = pty.spawn;
  const dir = tempDir("cli-buffer");
  const fake = fakePty();
  try {
    pty.spawn = () => fake.proc;
    const cli = new OmpCli({
      workspace: dir,
      sessionId: "0190f8c4-7a1b-7cde-8f01-0123456789ab",
      sessionFile: path.join(dir, "seed.jsonl"),
      ompRoot: dir,
      agentDir: path.join(dir, "agent"),
      paths: { bun: "bun", cli: "cli.ts" },
      cols: 80,
      rows: 24,
    });
    const chunks = [];
    cli.on("data", (chunk) => chunks.push(chunk));
    cli.start();
    fake.emitData("hello");
    assert.deepEqual(cli.getBuffer(), { data: "", seq: 0 });
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.deepEqual(cli.getBuffer(), { data: "hello", seq: 1 });
    assert.deepEqual(chunks, [{ data: "hello", seq: 1 }]);
    fake.emitData(" world");
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.deepEqual(cli.getBuffer(), { data: "hello world", seq: 2 });
    assert.deepEqual(chunks, [
      { data: "hello", seq: 1 },
      { data: " world", seq: 2 },
    ]);
    cli.clearBuffer();
    assert.deepEqual(cli.getBuffer(), { data: "", seq: 2 });
    fake.emitData("!");
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.deepEqual(cli.getBuffer(), { data: "!", seq: 3 });
    fake.emitData("x".repeat(2 * 1024 * 1024 + 64));
    await new Promise((resolve) => setTimeout(resolve, 25));
    assert.equal(cli.getBuffer().data.length, 2 * 1024 * 1024);
    assert.equal(cli.getBuffer().seq, 4);
    fake.emitExit(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(cli.getBuffer().seq, 4);
  } finally {
    pty.spawn = originalSpawn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("menu placement flips above the trigger and clamps inside the viewport", () => {
  const { placeMenu, placeSubmenu } = loadRendererModule("src/lib/menu.ts");
  const viewport = { width: 800, height: 600 };
  const size = { width: 196, height: 300 };

  assert.deepEqual(placeMenu({ left: 100, top: 50, bottom: 82 }, size, viewport), { left: 100, top: 86 });
  assert.deepEqual(placeMenu({ left: 700, top: 50, bottom: 82 }, size, viewport), { left: 596, top: 86 });
  assert.deepEqual(placeMenu({ left: 100, top: 450, bottom: 482 }, size, viewport), { left: 100, top: 146 });
  assert.deepEqual(placeMenu({ left: 100, top: 580, bottom: 580, above: true }, size, viewport), { left: 100, top: 272 });
  assert.deepEqual(placeMenu({ left: 10, top: 590, bottom: 622 }, size, viewport), { left: 10, top: 286 });
  assert.deepEqual(placeMenu({ left: 20, top: 10, bottom: 42 }, { width: 500, height: 700 }, viewport), { left: 20, top: 8 });

  assert.deepEqual(placeSubmenu({ left: 100, right: 296 }, { top: 150 }, size, viewport), { left: 300, top: 142 });
  assert.deepEqual(placeSubmenu({ left: 650, right: 846 }, { top: 150 }, size, viewport), { left: 450, top: 142 });
  assert.deepEqual(placeSubmenu({ left: 100, right: 296 }, { top: 560 }, size, viewport), { left: 300, top: 292 });
});

test("settings language normalization, validation and migration", () => {
  assert.equal(normalizeSettings({ language: "ar" }).language, "ar");
  assert.equal(normalizeSettings({ language: "ja" }).language, "ja");
  assert.equal(normalizeSettings({ language: "fr" }).language, undefined);
  assert.equal(normalizeSettings({ language: 7 }).language, undefined);
  assert.equal(normalizeSettings({}).language, undefined);

  assert.equal(validateSettingsInput({ language: "ja" }).length, 0);
  assert.ok(validateSettingsInput({ language: "fr" }).length > 0);

  const legacyDir = tempDir("lang-legacy");
  const invalidDir = tempDir("lang-invalid");
  const freshDir = tempDir("lang-fresh");
  try {
    fs.writeFileSync(path.join(legacyDir, "settings.json"), JSON.stringify({ version: 1, workspaces: [legacyDir] }));
    assert.equal(new SettingsStore(legacyDir, legacyDir).get().language, "zh-CN");

    fs.writeFileSync(
      path.join(invalidDir, "settings.json"),
      JSON.stringify({ version: 1, language: "fr", workspaces: [invalidDir] }),
    );
    assert.equal(new SettingsStore(invalidDir, invalidDir).get().language, undefined);

    assert.equal(new SettingsStore(freshDir, freshDir).get().language, undefined);
  } finally {
    fs.rmSync(legacyDir, { recursive: true, force: true });
    fs.rmSync(invalidDir, { recursive: true, force: true });
    fs.rmSync(freshDir, { recursive: true, force: true });
  }
});
