const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
function bunExecutable(root) {
  const bunName = process.platform === "win32" ? "bun.exe" : "bun";
  const candidates = [path.join(root, "vendor/runtime/bun", bunName)];
  if (process.platform === "win32") {
    candidates.push(path.join(root, "vendor/runtime/bun/downloads", `${process.platform}-${process.arch}`, bunName));
  }
  return candidates.find((file) => {
    try {
      return fs.existsSync(file) && fs.statSync(file).size > 1024;
    } catch {
      return false;
    }
  }) || candidates[0];
}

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
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

const rendererModuleCache = new Map();
function loadRendererModule(rel) {
  const abs = path.join(__dirname, "..", rel);
  if (rendererModuleCache.has(abs)) return rendererModuleCache.get(abs);
  const source = fs.readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  rendererModuleCache.set(abs, module.exports);
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    if (id.startsWith(".")) {
      const relPath = path.normalize(path.join(path.dirname(rel), `${id}.ts`)).replace(/\\/g, "/");
      return loadRendererModule(relPath);
    }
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
  // Optional fields stay undefined so omp/catalog defaults remain inherited.
  const explicitMode = normalizeSettings({
    providers: [{ id: "gw2", baseUrl: "https://gw2.test/v1", credentialMode: "env", models: [] }],
  });
  assert.equal(explicitMode.providers[0].credentialMode, "env");
  assert.doesNotMatch(renderModelsYml(explicitMode), /credentialMode/);
  const plain = normalizeSettings({
    providers: [{ id: "p", baseUrl: "https://x.test/v1", models: [{ id: "m" }] }],
  });
  assert.equal(plain.providers[0].models[0].input, undefined);
  assert.equal(plain.providers[0].models[0].name, undefined);
  assert.equal(plain.providers[0].models[0].reasoning, undefined);
  assert.equal(plain.providers[0].models[0].contextWindow, undefined);
  assert.equal(plain.providers[0].models[0].maxTokens, undefined);
  assert.equal(plain.providers[0].api, undefined);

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
        { provider: "gateway", id: "m1", name: "M1", contextWindow: 128000, maxTokens: 16384, reasoning: true, thinking: ["low", "high"], pricingStatus: "unknown", compat: { extraBody: { key: "[redacted]" } }, input: ["text"], selector: "gateway/m1" },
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
  assert.deepEqual(parsed.models[0].thinking, ["low", "high"]);
  assert.equal(parsed.models[0].pricingStatus, "unknown");
  assert.deepEqual(parsed.models[0].compat, { extraBody: { key: "[redacted]" } });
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
  assert.equal(parsed.diagnostics.some((d) => d.code === "CONFIG_INVALID" && d.provider === "broken" && d.field === "baseUrl"), true);
  assert.equal(parsed.diagnostics.some((d) => d.code === "DISCOVERY_FAILED" && d.provider === "gateway"), true);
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
if (process.env.PROBE_FILE) fs.writeFileSync(process.env.PROBE_FILE, JSON.stringify({ cwd: process.cwd(), untrusted: process.env.OMP_UNTRUSTED_PROJECT === "1" }));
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

    const probeFile = path.join(dir, "probe.json");
    const untrusted = await runOmpModels(
      { ...options, untrusted: true, env: { ...options.env, PROBE_FILE: probeFile } },
      { mode: "list" },
    );
    assert.equal(untrusted.ok, true);
    assert.deepEqual(JSON.parse(fs.readFileSync(probeFile, "utf8")), {
      cwd: realAgentDir,
      untrusted: true,
    });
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
  assert.equal(JSON.parse(fs.readFileSync(store.file, "utf8")).defaultModel, "custom/model");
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
      providers: [{ id: "good", api: "openai-completions", baseUrl: "https://x.test/v1", apiKey: "KEY", models: [{ id: "m1" }] }],
      thinkingLevel: "high",
      env: { GOOD_KEY: "v" },
    }),
    [],
  );
});

test("validateSettingsInput enforces native cost, thinking, api and discovery rules", () => {
  const { validateSettingsInputDetailed } = require("../out/debug/electron/store.js");
  const errors = validateSettingsInputDetailed({
    providers: [
      {
        id: "lab",
        baseUrl: "https://lab.test/v1",
        apiKey: "KEY",
        discovery: { type: "openai-models-list", injectV1: true },
        models: [
          { id: "m1", cost: { input: 0.1, output: 0.2 }, thinking: { mode: "effort" }, contextWindow: 1000, maxContextWindow: 500 },
        ],
      },
      { id: "override", baseUrl: "https://override.test/v1", modelOverrides: { "gpt-5*": { contextWindow: 400000 } } },
    ],
  }).errors;
  assert.equal(errors.some((m) => m.includes("需要 api 或 type")), true);
  assert.equal(errors.some((m) => m.includes("未指定 api")), true);
  assert.equal(errors.some((m) => m.includes("cost 必须包含完整")), true);
  assert.equal(errors.some((m) => m.includes("thinking 必须至少选择 efforts")), true);
  assert.equal(errors.some((m) => m.includes("maxContextWindow 不能小于")), true);
  assert.equal(errors.some((m) => m.includes("至少需要填写")), false);
  assert.deepEqual(
    validateSettingsInput({
      providers: [
        {
          id: "lab",
          api: "openai-completions",
          baseUrl: "https://lab.test/v1",
          apiKey: "KEY",
          discovery: { type: "openai-models-list", injectV1: false },
          models: [
            {
              id: "m1",
              reasoning: true,
              supportsTools: true,
              thinking: { mode: "effort", efforts: ["low", "high"], defaultLevel: "high" },
              cost: { input: 0.1, output: 0.2, cacheRead: 0.01, cacheWrite: 0.02 },
              contextWindow: 128000,
              maxContextWindow: 256000,
              maxTokens: 16384,
            },
          ],
        },
        { id: "openai", baseUrl: "https://proxy.test/v1", modelOverrides: { "gpt-5*": { contextWindow: 400000 } } },
      ],
    }),
    [],
  );
});

test("renderModelsYml emits only explicit fields and never infers api", () => {
  const yml = renderModelsYml(normalizeSettings({
    providers: [
      {
        id: "lab",
        api: "openai-completions",
        baseUrl: "https://lab.test/v1",
        apiKey: "KEY",
        models: [{ id: "m1", reasoning: false, thinking: { mode: "effort", efforts: ["low"] } }],
      },
      { id: "openai", baseUrl: "https://proxy.test/v1", headers: { "X-Team": "dev" } },
    ],
  }));
  assert.match(yml, /^      - id: "m1"$/m);
  assert.match(yml, /reasoning: false/);
  assert.match(yml, /thinking: \{"mode":"effort","efforts":\["low"\]\}/);
  assert.doesNotMatch(yml, /name:|input:|contextWindow:|maxTokens:/);
  const overrideBlock = yml.slice(yml.indexOf('  "openai":'));
  assert.doesNotMatch(overrideBlock, /api:/);
  assert.doesNotMatch(overrideBlock, /models:/);
});

test("SettingsStore migrates legacy provider api once on read", () => {
  const dir = tempDir("settings-legacy-api");
  const file = path.join(dir, "settings.json");
  fs.writeFileSync(file, JSON.stringify({
    providers: [{ id: "lab", baseUrl: "https://lab.test/v1", apiKey: "KEY", models: [{ id: "m1" }] }],
  }));
  const store = new SettingsStore(dir, path.join(dir, "ws"));
  assert.equal(store.get().providers[0].api, "openai-completions");
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).providers[0].api, "openai-completions");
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
    OB_HOME: process.env.OB_HOME,
    NODE_OPTIONS: process.env.NODE_OPTIONS,
    ELECTRON_RUN_AS_NODE: process.env.ELECTRON_RUN_AS_NODE,
    HOST_NEUTRAL_KEY: process.env.HOST_NEUTRAL_KEY,
  };
  process.env.OMP_PROFILE = "host";
  process.env.PI_PROFILE = "host";
  process.env.PI_CONFIG_ROOT = "/host/omp";
  process.env.PI_CONFIG_DIR = "/host/dir";
  process.env.OB_HOME = "/host/pb";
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
        OB_HOME: "/evil",
        CUSTOM_KEY: "ok",
      },
    });
    assert.equal(env.OMP_PROFILE, undefined);
    assert.equal(env.PI_PROFILE, undefined);
    assert.equal(env.PI_CONFIG_DIR, undefined);
    assert.equal(env.OB_HOME, undefined);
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

test("buildKernelEnv strips host third-party provider credentials and CLI markers", () => {
  const keys = [
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_BASE_URL",
    "CLAUDECODE",
    "CLAUDE_CODE_PLUGIN_DIRS",
    "OPENAI_API_KEY",
    "DEEPSEEK_API_KEY",
    "GEMINI_API_KEY",
    "GOOGLE_API_KEY",
    "OLLAMA_API_KEY",
    "OLLAMA_HOST",
  ];
  const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) process.env[key] = "host-secret";
  try {
    const env = buildKernelEnv({
      ompRoot: "/app/omp",
      agentDir: "/app/omp/agent",
      env: {
        OPENAI_API_KEY: "app-managed-key",
        CUSTOM_KEY: "ok",
      },
    });
    for (const forbidden of ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDECODE", "CLAUDE_CODE_PLUGIN_DIRS", "GEMINI_API_KEY", "GOOGLE_API_KEY", "OLLAMA_API_KEY"]) {
      assert.equal(env[forbidden], undefined, `${forbidden} leaked`);
    }
    // Local engine endpoint (OLLAMA_HOST/BASE_URL) is user config, not a credential; keep it for discovery.
    assert.equal(env.OLLAMA_HOST, "host-secret");
    assert.equal(env.DEEPSEEK_API_KEY, undefined);
    assert.equal(env.OPENAI_API_KEY, "app-managed-key");
    assert.equal(env.CUSTOM_KEY, "ok");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("buildKernelEnv filters reserved keys case-insensitively on Windows env names", () => {
  const keys = ["pi_profile", "pi_config_dir", "omp_profile", "ob_home"];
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
        ob_home: "/evil",
        CUSTOM_KEY: "ok",
      },
    });
    const byUpper = new Map();
    for (const [key, value] of Object.entries(env)) {
      const upper = key.toUpperCase();
      byUpper.set(upper, [...(byUpper.get(upper) ?? []), value]);
    }
    for (const forbidden of ["PI_PROFILE", "OMP_PROFILE", "PI_CONFIG_DIR", "OB_HOME"]) {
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
    OB_HOME: process.env.OB_HOME,
  };
  process.env.NO_COLOR = "1";
  process.env.FORCE_COLOR = "0";
  process.env.TERM = "dumb";
  process.env.COLORTERM = "";
  process.env.pi_no_pty = "0";
  process.env.OB_HOME = "/host/pb";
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
        OB_HOME: "/evil",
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
    assert.equal(byUpper.has("OB_HOME"), false);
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

test("ModelHealthStore persists provider health and fingerprints", () => {
  const dir = tempDir("model-health");
  try {
    const { ModelHealthStore, computeProviderFingerprint } = require("../out/debug/electron/omp/model-health.js");
    const store = new ModelHealthStore(dir);
    const a = { id: "lab", baseUrl: "https://lab.test/v1" };
    const hash = computeProviderFingerprint(a);
    assert.equal(typeof hash, "string");
    assert.equal(hash, computeProviderFingerprint({ id: "lab", baseUrl: "https://lab.test/v1" }));
    assert.notEqual(hash, computeProviderFingerprint({ ...a, baseUrl: "https://other.test/v1" }));
    store.set("lab", { status: "ok", latencyMs: 120, configHash: hash });
    assert.equal(new ModelHealthStore(dir).get().lab.status, "ok");
    store.clear("lab");
    assert.equal(new ModelHealthStore(dir).get().lab, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("probeProviderEndpoint supports explicit probeUrl and env credential mode", async () => {
  const { probeProviderEndpoint } = require("../out/debug/electron/omp/models.js");
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, headers: init.headers };
    return { status: 401, ok: false };
  };
  const result = await probeProviderEndpoint(
    { id: "deepseek", apiKey: "DEEPSEEK_API_KEY", models: [] },
    { DEEPSEEK_API_KEY: "sk-live" },
    3000,
    fetchImpl,
    "env",
    "https://api.deepseek.com/v1/models",
  );
  assert.equal(result.status, "failed");
  assert.equal(result.errorKind, "auth");
  assert.equal(seen.url, "https://api.deepseek.com/v1/models");
  assert.equal(seen.headers.Authorization, "Bearer sk-live");
});

test("validateSettingsInputDetailed accepts key-only overrides and normalizeSettings drops OB_ env", () => {
  const { normalizeSettings, validateSettingsInputDetailed } = require("../out/debug/electron/store.js");
  const keyOnly = { providers: [{ id: "deepseek", apiKey: "DEEPSEEK_API_KEY", models: [] }] };
  assert.deepEqual(validateSettingsInputDetailed(keyOnly).errors, []);
  const badEnv = validateSettingsInputDetailed({ env: { OB_HOME: "/tmp/x" } });
  assert.equal(badEnv.errors.some((m) => m.includes("OB_HOME")), true);
  assert.equal(normalizeSettings({ env: { OB_HOME: "/tmp/x", GOOD_KEY: "v" } }).env.OB_HOME, undefined);
  assert.equal(normalizeSettings({ env: { OB_HOME: "/tmp/x", GOOD_KEY: "v" } }).env.GOOD_KEY, "v");
});

test("getProviderCatalog does not cache a degraded fallback", async () => {
  const root = path.join(__dirname, "..");
  const { getProviderCatalog, clearProviderCatalogCache } = require("../out/debug/electron/omp/providers.js");
  const options = {
    cwd: root,
    ompRoot: root,
    agentDir: root,
    paths: { bun: path.join(root, "missing-bun.exe"), cli: path.join(root, "vendor/oh-my-pi/packages/coding-agent/src/cli.ts") },
  };
  clearProviderCatalogCache();
  const first = await getProviderCatalog(options);
  assert.equal(first.degraded, true);
  assert.ok(first.providers.length < 20);
  const second = await getProviderCatalog({
    ...options,
    paths: { ...options.paths, bun: bunExecutable(root) },
  });
  assert.notEqual(second.degraded, true);
  assert.ok(second.providers.length > 100);
  clearProviderCatalogCache();
});

test("providers-helper exports native catalog metadata", () => {
  const { execFileSync } = require("node:child_process");
  const root = path.join(__dirname, "..");
  const bun = bunExecutable(root);
  const cli = path.join(root, "vendor/oh-my-pi/packages/coding-agent/src/cli.ts");
  const helper = path.join(root, "out/debug/electron/omp/providers-helper.js");
  const stdout = execFileSync(bun, [helper, cli], { cwd: root, encoding: "utf8", timeout: 30_000 });
  const payload = JSON.parse(stdout);
  assert.equal(payload.ok, true);
  assert.ok(payload.catalog.providers.length > 100);
  assert.ok(payload.catalog.providers.some((p) => p.id === "deepseek" && p.envVars.includes("DEEPSEEK_API_KEY") && p.validateUrl === "https://api.deepseek.com/v1/models"));
  assert.ok(payload.catalog.endpointTypes.length > 0);
  assert.ok(payload.catalog.providerApis.includes("openai-completions"));
  assert.ok(payload.catalog.discoveryTypes.some((d) => d.type === "openai-models-list"));
});

test("top-level providerIcons and fallbackImageCountBudget render and pass native validation", () => {
  const { normalizeSettings, renderModelsYml, validateSettingsInputDetailed } = require("../out/debug/electron/store.js");
  const settings = normalizeSettings({
    providers: [],
    providerIcons: { "my-gw": "provider:deepseek" },
    fallbackImageCountBudget: "off",
  });
  assert.deepEqual(validateSettingsInputDetailed(settings).errors, []);
  const yml = renderModelsYml(settings);
  assert.match(yml, /providerIcons: \{"my-gw":"provider:deepseek"\}/);
  assert.match(yml, /fallbackImageCountBudget: "off"/);
  const invalid = validateSettingsInputDetailed({ fallbackImageCountBudget: 0 });
  assert.ok(invalid.errors.length > 0);

  // Native omp fixture: top-level keys are accepted by the vendored schema.
  const { execFileSync } = require("node:child_process");
  const root = path.join(__dirname, "..");
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-top-"));
  try {
    fs.mkdirSync(path.join(fixture, "agent"), { recursive: true });
    fs.writeFileSync(path.join(fixture, "agent", "models.yml"), yml, "utf8");
    const stdout = execFileSync(
      bunExecutable(root),
      [path.join(root, "vendor/oh-my-pi/packages/coding-agent/src/cli.ts"), "models", "--json"],
      {
        cwd: root,
        encoding: "utf8",
        timeout: 30_000,
        env: { ...process.env, PI_CONFIG_ROOT: fixture, PI_CODING_AGENT_DIR: path.join(fixture, "agent"), PI_NO_PTY: "1" },
      },
    );
    assert.doesNotMatch(stdout, /models\.yml validation failed/);
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});

test("probeChatModel sends a minimal request and checks status without returning body", async () => {
  const { probeChatModel } = require("../out/debug/electron/omp/models.js");
  let captured;
  const fetchImpl = async (url, init) => {
    captured = { url, init };
    return { ok: true, status: 200, headers: { get: () => "application/json" } };
  };
  const provider = { id: "lab", api: "openai-completions", baseUrl: "https://lab.test/v1", apiKey: "sk-test", models: [] };
  const model = { id: "m1" };
  const okRes = await probeChatModel(provider, model, "m1", {}, 3000, fetchImpl);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.status, "ok");
  assert.equal(okRes.message.includes("sk-test"), false);
  assert.equal(JSON.parse(captured.init.body).max_tokens, 1);
  assert.equal(captured.init.headers.Authorization, "Bearer sk-test");

  const unsupported = await probeChatModel({ ...provider, api: "openai-embeddings" }, model, "m1", {}, 3000, fetchImpl);
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.fallback, true);
});

test("SettingsStore backups list and restore path guard", () => {
  const dir = tempDir("model-backups");
  try {
    const { SettingsStore } = require("../out/debug/electron/store.js");
    const store = new SettingsStore(dir, dir);
    store.save({ providers: [{ id: "gw", baseUrl: "https://gw.test/v1", api: "openai-completions", models: [] }] });
    store.backupModelsConfig();
    const items = store.listModelBackups();
    assert.ok(items.some((i) => i.name.startsWith("models-")));
    const full = store.readModelBackup(items.find((i) => !i.isLastGood).name);
    assert.equal(full.providers[0].id, "gw");
    assert.equal(store.readModelBackup("../settings.json"), null);
    assert.equal(store.readModelBackup("evil\\x.json"), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("modelTransfer parses .env, redacts exports and plans imports", () => {
  const { parseEnvText, buildConfigExport, planConfigImport, mergeImportedProviders } = loadRendererModule("src/lib/modelTransfer.ts");
  const envLines = parseEnvText(
    ['# comment', 'export A="x y"', "B='z'", "OB_HOME=/bad", "BAD LINE", "C="].join("\n"),
    { A: "old" },
  );
  assert.equal(envLines.length, 5);
  assert.equal(envLines[0].kind, "overwrite");
  assert.equal(envLines[0].value, "x y");
  assert.equal(envLines[1].kind, "add");
  assert.equal(envLines[1].value, "z");
  assert.equal(envLines[2].kind, "invalid");
  assert.equal(envLines[4].kind, "invalid");

  const settings = {
    providers: [{ id: "gw", apiKey: "sk-literal", headers: { Authorization: "Bearer sk-literal" }, models: [] }],
    env: { DEEPSEEK_API_KEY: "sk-env" },
  };
  const masked = buildConfigExport(settings, "1.0.0", false);
  assert.equal(masked.providers[0].apiKey, "[REDACTED]");
  assert.equal(masked.providers[0].headers.Authorization, "[REDACTED]");
  assert.equal(masked.env.DEEPSEEK_API_KEY, "[REDACTED]");
  const plain = buildConfigExport(settings, "1.0.0", true);
  assert.equal(plain.providers[0].apiKey, "sk-literal");

  const plan = planConfigImport(masked, { ...settings, providers: [] }, ["deepseek"]);
  assert.equal(plan.providers[0].action, "add");
  assert.equal(plan.providers[0].apiKey, undefined);
  assert.equal(plan.env[0].action, "invalid");
  assert.equal(mergeImportedProviders(plan, [], "skip").length, 1);
});

test("models-io-helper parses models.yml with the vendored omp schema", () => {
  const { execFileSync } = require("node:child_process");
  const root = path.join(__dirname, "..");
  const yml = [
    'providerIcons:',
    '  "my-gw": "provider:deepseek"',
    'fallbackImageCountBudget: "off"',
    'providers:',
    '  "my-gw":',
    '    api: "openai-completions"',
    '    baseUrl: "https://gw.test/v1"',
    '    unknownTopLevel: true',
    '    models:',
    '      - id: "m1"',
    '',
  ].join("\n");
  const stdout = execFileSync(
    bunExecutable(root),
    [path.join(root, "out/debug/electron/omp/models-io-helper.js"), path.join(root, "vendor/oh-my-pi/packages/coding-agent/src/cli.ts")],
    { cwd: root, encoding: "utf8", input: yml, timeout: 30_000 },
  );
  const payload = JSON.parse(stdout);
  assert.equal(payload.ok, true);
  assert.equal(payload.providers[0].id, "my-gw");
  assert.equal(payload.fallbackImageCountBudget, "off");
  assert.ok(payload.unknownKeys.includes("providers.my-gw.unknownTopLevel"));
});

test("omp settings helper hides internal/condition rows and resolves runtime options", () => {
  const { execFileSync } = require("node:child_process");
  const root = path.join(__dirname, "..");
  const helper = path.join(root, "out/debug/electron/omp/settings-helper.js");
  const cli = path.join(root, "vendor/oh-my-pi/packages/coding-agent/src/cli.ts");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "ob-omp-settings-"));
  const run = (agentDir, request) => {
    const stdout = execFileSync(bunExecutable(root), [helper, cli], {
      cwd: root,
      encoding: "utf8",
      input: JSON.stringify(request),
      timeout: 30_000,
      env: {
        ...process.env,
        PI_CONFIG_ROOT: path.join(work, "config"),
        PI_CODING_AGENT_DIR: agentDir,
        PI_NO_PTY: "1",
        NO_COLOR: "1",
      },
    });
    const line = stdout.split(/\r?\n/).reverse().find((candidate) => candidate.startsWith("__OB_OMP_SETTINGS__"));
    assert.ok(line, "helper should print the snapshot marker");
    return JSON.parse(line.slice("__OB_OMP_SETTINGS__".length));
  };
  try {
    const cwd = path.join(work, "cwd");
    const agentDir = path.join(work, "agent");
    fs.mkdirSync(cwd, { recursive: true });
    fs.mkdirSync(agentDir, { recursive: true });
    fs.mkdirSync(path.join(work, "config"), { recursive: true });

    const listed = run(agentDir, { action: "list", cwd, agentDir });
    assert.equal(listed.ok, true);
    const entries = listed.snapshot.entries;
    const byId = (id) => entries.find((entry) => entry.id === id);
    assert.equal(byId("modelRoles").hidden, true);
    assert.equal(byId("advisor.reviewMode").hidden, true);
    const themes = byId("theme.dark").options;
    assert.ok(themes.length > 50);
    assert.ok(themes.every((option) => option.dynamic === true && option.value === option.label));
    assert.ok(byId("composer.shape").options.length >= 8);
    assert.ok(byId("live.inputDevice").options.some((option) => option.label === "System default"));
    assert.equal(byId("todo.backend").control, "text");

    const applied = run(agentDir, {
      action: "apply",
      cwd,
      agentDir,
      changes: [{ key: "advisor.enabled", value: true }],
    });
    assert.equal(applied.ok, true);
    assert.equal(applied.snapshot.entries.find((entry) => entry.id === "advisor.reviewMode").hidden, undefined);

    // A file where the themes dir should be degrades runtime options without breaking saves.
    const brokenAgent = path.join(work, "agent-broken");
    fs.mkdirSync(brokenAgent, { recursive: true });
    fs.writeFileSync(path.join(brokenAgent, "themes"), "not a directory");
    const degraded = run(brokenAgent, {
      action: "apply",
      cwd,
      agentDir: brokenAgent,
      changes: [{ key: "theme.dark", value: "light" }],
    });
    assert.equal(degraded.ok, true);
    const themeEntry = degraded.snapshot.entries.find((entry) => entry.id === "theme.dark");
    assert.equal(themeEntry.control, "text");
    assert.equal(themeEntry.value, "light");
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
});

test("modelReferences collects and clears role and fallback-chain references", () => {
  const { collectModelReferences, clearModelReferences, effectiveReferences } = loadRendererModule("src/lib/modelReferences.ts");
  const roles = { default: "gw/m1", advisor: "gw/m2", writer: "other/m3" };
  const chains = { default: ["gw/m1:fast", "other/m2"], advisor: ["gw/*"] };
  const providerHits = collectModelReferences({ provider: "gw" }, roles, chains);
  assert.deepEqual(providerHits.map((h) => h.location), ["默认模型", "角色 advisor", "备用链 default", "备用链 advisor"]);
  assert.equal(providerHits.some((h) => h.location === "角色 writer"), false);

  const modelHits = collectModelReferences({ provider: "gw", model: "m1" }, roles, chains);
  assert.deepEqual(modelHits.map((h) => h.location), ["默认模型", "备用链 default"]);
  assert.equal(modelHits.some((h) => h.location === "角色 advisor"), false);

  const cleared = clearModelReferences({ provider: "gw", model: "m1" }, roles, chains);
  assert.deepEqual(cleared.modelRoles, { advisor: "gw/m2", writer: "other/m3" });
  assert.deepEqual(cleared.fallbackChains, { default: ["other/m2"], advisor: ["gw/*"] });

  const clearedProvider = clearModelReferences({ provider: "gw" }, roles, chains);
  assert.deepEqual(clearedProvider.modelRoles, { writer: "other/m3" });
  assert.deepEqual(clearedProvider.fallbackChains, { default: ["other/m2"] });

  const snapshot = {
    configPath: "",
    tabs: [],
    entries: [
      { id: "modelRoles", value: { default: "gw/m1" }, globalValue: { default: "gw/m1" } },
      { id: "retry.fallbackChains", value: { default: ["gw/m1"] }, globalValue: { default: ["gw/m1"] } },
    ],
  };
  const effective = effectiveReferences(snapshot, { modelRoles: { key: "modelRoles", value: { default: "other/m1" } } });
  assert.equal(effective.modelRoles.default, "other/m1");
  assert.deepEqual(effective.fallbackChains.default, ["gw/m1"]);
});

test("v2 model settings copy is localized in all 7 renderer dictionaries", () => {
  const keys = ["默认模型", "服务商", "显示更多（{shown} / {total}）", "请求头键和值均不能为空", "项目层停用服务商（只读）", "保存后将重启模型内核，进行中的生成会中断"];
  for (const lang of ["zh-CN", "zh-TW", "en", "ja", "ko", "ru", "ar"]) {
    const source = fs.readFileSync(path.join(__dirname, "..", "src/locales", `${lang}.ts`), "utf8");
    const dict = loadRendererModule(`src/locales/${lang}.ts`).default;
    for (const key of keys) {
      assert.ok(typeof dict[key] === "string" && dict[key].trim().length > 0, `${lang} missing ${key}`);
    }
    assert.ok(source.includes(JSON.stringify(keys[2])), `${lang} source missing ${keys[2]}`);
  }
});
test("probe-helper inherits omp PI_PROXY and returns structured probe results", () => {
  const { execFileSync } = require("node:child_process");
  const root = path.join(__dirname, "..");
  const bun = bunExecutable(root);
  const cli = path.join(root, "vendor/oh-my-pi/packages/coding-agent/src/cli.ts");
  const helper = path.join(root, "out/debug/electron/omp/probe-helper.js");
  const payload = JSON.stringify({
    kind: "endpoint",
    provider: { id: "lab", api: "openai-completions", baseUrl: "https://api.deepseek.com/v1", models: [] },
    env: {},
    timeoutMs: 3000,
    probeUrl: "https://api.deepseek.com/v1/chat/completions",
  });
  const proxied = JSON.parse(execFileSync(bun, [helper, cli], {
    cwd: root, encoding: "utf8", input: payload, timeout: 20_000,
    env: { ...process.env, PI_PROXY: "http://127.0.0.1:9" },
  }));
  assert.equal(proxied.status, "failed");
  assert.equal(proxied.errorKind, "network");
  assert.match(proxied.message, /ECONNREFUSED/);
});

test("OQ-01/03/05: authenticated means stored credential, busy confirmation and credential refresh IPC", () => {
  const { deriveProviderStatus } = loadRendererModule("src/lib/modelProviders.ts");
  const catalog = {
    providers: [{
      id: "deepseek", name: "DeepSeek", group: "cloud", envVars: ["DEEPSEEK_API_KEY"],
      loginKinds: [], available: true, showInLoginList: false, allowsMissingApiKey: false,
      allowUnauthenticated: false, local: false,
    }],
  };
  const status = deriveProviderStatus({
    id: "deepseek",
    catalog,
    providers: [],
    env: {},
    systemEnvVars: [],
    loginProviders: [{ id: "deepseek", available: true, authenticated: true }],
    disabledProviders: [],
    modelRows: [],
    health: null,
    catalogReady: true,
  });
  assert.equal(status.credentialSource, "已有已存凭据");
  assert.equal(status.badge, "已有已存凭据");
  assert.equal(status.primary, "已配置 · 未发现模型");

  const read = (p) => fs.readFileSync(path.join(__dirname, "..", p), "utf8");
  assert.match(read("electron/main.ts"), /ompbuddy:runtime:busy/);
  assert.equal((read("electron/main.ts").match(/refreshOtherKernels\(workspace\)/g) ?? []).length, 2);
  assert.match(read("electron/preload.ts"), /runtimeBusy/);
  assert.match(read("src/bridge.ts"), /runtimeBusy\(\)/);
  assert.match(read("src/components/SettingsModal.tsx"), /setBusyConfirm\(true\)/);
});

test("review fixes: import trims provider ID and reference protection honors project-level value", () => {
  const { planConfigImport } = loadRendererModule("src/lib/modelTransfer.ts");
  const { effectiveReferences, collectModelReferences } = loadRendererModule("src/lib/modelReferences.ts");
  const plan = planConfigImport(
    { providers: [{ id: "  my-gw  ", models: [{ id: "m1" }] }] },
    { providers: [], env: {} },
    [],
  );
  assert.equal(plan.providers[0].action, "add");
  assert.equal(plan.validProviders[0].id, "my-gw");

  const snapshot = {
    configPath: "",
    tabs: [],
    entries: [
      {
        id: "modelRoles",
        value: { default: "gw/m1" },
        globalValue: { default: "other/m1" },
      },
      {
        id: "retry.fallbackChains",
        value: { default: ["gw/m1:fast"] },
        globalValue: { default: ["other/m1"] },
      },
    ],
  };
  const refs = effectiveReferences(snapshot, {});
  assert.equal(refs.modelRoles.default, "gw/m1");
  assert.deepEqual(refs.fallbackChains.default, ["gw/m1:fast"]);
  const hits = collectModelReferences({ provider: "gw", model: "m1" }, refs.modelRoles, refs.fallbackChains);
  assert.deepEqual(hits.map((h) => h.location), ["默认模型", "备用链 default"]);
});

test("review fixes: import trims provider ID and reference protection honors project-level value", () => {
  const { planConfigImport } = loadRendererModule("src/lib/modelTransfer.ts");
  const { effectiveReferences, collectModelReferences } = loadRendererModule("src/lib/modelReferences.ts");
  const plan = planConfigImport(
    { providers: [{ id: "  my-gw  ", models: [{ id: "m1" }] }] },
    { providers: [], env: {} },
    [],
  );
  assert.equal(plan.providers[0].action, "add");
  assert.equal(plan.validProviders[0].id, "my-gw");

  const snapshot = {
    configPath: "",
    tabs: [],
    entries: [
      {
        id: "modelRoles",
        value: { default: "gw/m1" },
        globalValue: { default: "other/m1" },
      },
      {
        id: "retry.fallbackChains",
        value: { default: ["gw/m1:fast"] },
        globalValue: { default: ["other/m1"] },
      },
    ],
  };
  const refs = effectiveReferences(snapshot, {});
  assert.equal(refs.modelRoles.default, "gw/m1");
  assert.deepEqual(refs.fallbackChains.default, ["gw/m1:fast"]);
  const hits = collectModelReferences({ provider: "gw", model: "m1" }, refs.modelRoles, refs.fallbackChains);
  assert.deepEqual(hits.map((h) => h.location), ["默认模型", "备用链 default"]);
});
