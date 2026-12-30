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
