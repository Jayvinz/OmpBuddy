const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const { SettingsStore, normalizeSettings, renderModelsYml } = require("../dist-electron/store.js");
const { renameSession } = require("../dist-electron/sessions.js");
const { buildKernelEnv } = require("../dist-electron/omp/kernel.js");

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

test("normalizeSettings drops invalid env keys and keeps valid ones", () => {
  const settings = normalizeSettings({ env: { GOOD_KEY: "v", "1BAD": "x", "BAD-KEY": "y" } });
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

test("buildKernelEnv isolates omp state from host env and user overrides", () => {
  const prevProfile = process.env.OMP_PROFILE;
  const prevRoot = process.env.PI_CONFIG_ROOT;
  process.env.OMP_PROFILE = "host";
  process.env.PI_CONFIG_ROOT = "/host/omp";
  try {
    const env = buildKernelEnv({
      ompRoot: "/app/omp",
      agentDir: "/app/omp/agent",
      env: { PI_CONFIG_ROOT: "/evil", PI_CODING_AGENT_DIR: "/evil", CUSTOM_KEY: "ok" },
    });
    assert.equal(env.OMP_PROFILE, undefined);
    assert.equal(env.PI_CONFIG_ROOT, "/app/omp");
    assert.equal(env.PI_CODING_AGENT_DIR, "/app/omp/agent");
    assert.equal(env.PI_NO_PTY, "1");
    assert.equal(env.CUSTOM_KEY, "ok");
  } finally {
    if (prevProfile === undefined) delete process.env.OMP_PROFILE;
    else process.env.OMP_PROFILE = prevProfile;
    if (prevRoot === undefined) delete process.env.PI_CONFIG_ROOT;
    else process.env.PI_CONFIG_ROOT = prevRoot;
  }
});
