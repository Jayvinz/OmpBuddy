const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const { SettingsStore, normalizeSettings, renderModelsYml } = require("../out/debug/electron/store.js");
const { renameSession } = require("../out/debug/electron/sessions.js");
const { buildKernelEnv } = require("../out/debug/electron/omp/kernel.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `pibuddy-${prefix}-`));
}

function loadRendererModule(rel) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", outputText)(module.exports, module);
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
        headers: { "X-Title": "PiBuddy" },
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
  assert.deepEqual(gateway.headers, { "X-Title": "PiBuddy" });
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
  assert.match(yml, /headers: \{"X-Title":"PiBuddy"\}/);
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
  const { isModelConfigStartupFailure } = require("../out/debug/electron/omp/models.js");
  assert.equal(
    isModelConfigStartupFailure("Cannot find module '@oh-my-pi/pi-utils/dirs' from 'G:\\repo\\model-config\\vendor'"),
    false,
  );
  assert.equal(isModelConfigStartupFailure("spawn ENOENT"), false);
  assert.equal(isModelConfigStartupFailure("models.yml validation failed — custom providers disabled"), true);
  assert.equal(isModelConfigStartupFailure("ConfigError: config.yml has invalid syntax"), true);
  assert.equal(isModelConfigStartupFailure("validateProviderFields: missing baseUrl"), true);
});

test("resolveProbeApiKey and probeProviderEndpoint follow omp credential resolution and HTTP states", async () => {
  const { probeProviderEndpoint, resolveProbeApiKey } = require("../out/debug/electron/omp/models.js");
  assert.deepEqual(resolveProbeApiKey("!secret-tool", undefined, {}), { skipped: true });
  assert.deepEqual(resolveProbeApiKey("MY_KEY", undefined, { MY_KEY: "sk-env" }), { key: "sk-env" });
  assert.deepEqual(resolveProbeApiKey("MY_KEY", undefined, {}), { key: "MY_KEY" });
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

  const denied = await probeProviderEndpoint(provider, {}, 2000, fetchWith({ status: 401 }));
  assert.equal(denied.status, "failed");
  assert.equal(denied.errorKind, "auth");

  const unsupported = await probeProviderEndpoint(provider, {}, 2000, fetchWith({ status: 404 }));
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.httpStatus, 404);

  const dnsError = new Error("fetch failed");
  dnsError.cause = { code: "ENOTFOUND" };
  const dns = await probeProviderEndpoint(provider, {}, 2000, fetchWith(dnsError));
  assert.equal(dns.status, "failed");
  assert.equal(dns.errorKind, "dns");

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
console.log(JSON.stringify({ models: [{ provider: "cand", id: "m1", name: capped ? "capped" : "uncapped", selector: "cand/m1" }] }));`,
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
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("envRecordToEntries and envEntriesToRecord round-trip trimmed key/value pairs", () => {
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
    { DEEPSEEK_API_KEY: "sk-a", OPENAI_API_KEY: "sk-b" },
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

test("buildKernelEnv isolates omp state from host env and reserved user overrides", () => {
  const saved = {
    OMP_PROFILE: process.env.OMP_PROFILE,
    PI_PROFILE: process.env.PI_PROFILE,
    PI_CONFIG_ROOT: process.env.PI_CONFIG_ROOT,
    PI_CONFIG_DIR: process.env.PI_CONFIG_DIR,
    PB_HOME: process.env.PB_HOME,
    HOST_NEUTRAL_KEY: process.env.HOST_NEUTRAL_KEY,
  };
  process.env.OMP_PROFILE = "host";
  process.env.PI_PROFILE = "host";
  process.env.PI_CONFIG_ROOT = "/host/omp";
  process.env.PI_CONFIG_DIR = "/host/dir";
  process.env.PB_HOME = "/host/pb";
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
