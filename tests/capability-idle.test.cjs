const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const usage = require("../out/debug/electron/capability-usage.js");

function loadTs(rel) {
  const cache = new Map();
  const load = (file) => {
    if (cache.has(file)) return cache.get(file);
    const source = fs.readFileSync(file, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const module = { exports: {} };
    cache.set(file, module.exports);
    const requireLocal = (id) => {
      if (!id.startsWith(".")) {
        throw new Error(`${path.relative(ROOT, file)} should not require runtime module ${id}`);
      }
      return load(path.resolve(path.dirname(file), `${id}.ts`));
    };
    new Function("exports", "module", "require", outputText)(module.exports, module, requireLocal);
    return module.exports;
  };
  return load(path.join(ROOT, rel));
}

const idle = loadTs("src/lib/capabilityIdle.ts");
const DAY = 86_400_000;

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-idle-${prefix}-`));
}

test("sanitizeMcpServerName aligns with keepDigits MCP tool naming", () => {
  assert.equal(usage.sanitizeMcpServerName("Demo Server"), "demo_server");
  assert.equal(usage.sanitizeMcpServerName("My-Server.v2"), "my_server_v2");
  assert.equal(usage.sanitizeMcpServerName("  --A__B--  "), "a_b");
  assert.equal(usage.sanitizeMcpServerName("Server123"), "server123");
  assert.equal(usage.sanitizeMcpServerName("..."), "server");
  assert.equal(usage.sanitizeMcpServerName(""), "server");
});

test("recordUsageFromFrame matches MCP prefixes and ignores everything else", () => {
  const now = 1_700_000_000_000;
  const map = {};
  assert.equal(
    usage.recordUsageFromFrame({ type: "tool_execution_start", toolName: "mcp__demo_search" }, ["demo"], now, map),
    true,
  );
  assert.deepEqual(map, { "connector:demo": now });

  const untouched = {};
  for (const frame of [
    null,
    "x",
    [],
    { type: "agent_start" },
    { type: "tool_execution_start", toolName: 42 },
    { type: "tool_execution_start", toolName: "read" },
    { type: "tool_execution_start", toolName: "mcp__other_search" },
    { type: "tool_execution_start", toolName: "mcp__demo" },
  ]) {
    assert.equal(usage.recordUsageFromFrame(frame, ["demo"], now, untouched), false);
  }
  assert.deepEqual(untouched, {});
});

test("recordUsageFromFrame picks the longest matching connector prefix", () => {
  const now = 1_700_000_000_000;
  const map = {};
  assert.equal(
    usage.recordUsageFromFrame({ type: "tool_execution_start", toolName: "mcp__demo_extra_run" }, ["demo", "demo_extra"], now, map),
    true,
  );
  assert.deepEqual(map, { "connector:demo_extra": now });

  const short = {};
  assert.equal(
    usage.recordUsageFromFrame({ type: "tool_execution_start", toolName: "mcp__demo_search" }, ["demo", "demo_extra"], now, short),
    true,
  );
  assert.deepEqual(short, { "connector:demo": now });

  // Truncated/hashed tool names keep the server prefix and still match.
  const truncated = {};
  assert.equal(
    usage.recordUsageFromFrame(
      { type: "tool_execution_start", toolName: "mcp__demo_search_0123456789abcdef0123456789abcdef" },
      ["demo"],
      now,
      truncated,
    ),
    true,
  );
  assert.deepEqual(truncated, { "connector:demo": now });
});

test("recordUsageFromFrame resolves sanitized-prefix collisions deterministically", () => {
  const now = 1_700_000_000_000;
  const map = {};
  assert.equal(
    usage.recordUsageFromFrame(
      { type: "tool_execution_start", toolName: "mcp__my_server_run" },
      ["my-server", "my_server"],
      now,
      map,
    ),
    true,
  );
  assert.deepEqual(map, { "connector:my-server": now });
});

test("extractSkillMentions parses /skill: and skill:// forms", () => {
  assert.deepEqual(usage.extractSkillMentions("/skill:new-skill hi"), ["new-skill"]);
  assert.deepEqual(usage.extractSkillMentions("use skill://alpha and /skill:beta"), ["alpha", "beta"]);
  assert.deepEqual(usage.extractSkillMentions("/skill:ns/name"), ["ns/name"]);
  assert.deepEqual(usage.extractSkillMentions("/skill:a.b-c_d"), ["a.b-c_d"]);
  assert.deepEqual(usage.extractSkillMentions("/skill:a /skill:b"), ["a", "b"]);
  assert.deepEqual(usage.extractSkillMentions("skill://alpha"), ["alpha"]);
  assert.deepEqual(usage.extractSkillMentions("hello skill:foo /skill: skill://"), []);
  assert.deepEqual(usage.extractSkillMentions(""), []);
});

test("recordUsageFromPrompt only records known skill names", () => {
  const now = 1_700_000_000_000;
  const map = {};
  assert.equal(usage.recordUsageFromPrompt("/skill:new-skill hi", ["old-skill", "new-skill"], now, map), true);
  assert.deepEqual(map, { "skill:new-skill": now });

  const untouched = {};
  assert.equal(usage.recordUsageFromPrompt("/skill:missing hi", ["new-skill"], now, untouched), false);
  assert.deepEqual(untouched, {});

  const namespaced = {};
  assert.equal(usage.recordUsageFromPrompt("/skill:ns/name go", ["ns/name"], now, namespaced), true);
  assert.deepEqual(namespaced, { "skill:ns/name": now });

  const url = {};
  assert.equal(usage.recordUsageFromPrompt("read skill://alpha", [{ name: "alpha" }], now, url), true);
  assert.deepEqual(url, { "skill:alpha": now });
});

test("classifyIdle filters enabled capabilities by threshold and sorts by idle days", () => {
  const now = 1_700_000_000_000;
  const caps = {
    skills: [
      { name: "old-skill", enabled: true, installedAt: now - 40 * DAY },
      { name: "new-skill", enabled: true, installedAt: now - 40 * DAY },
      { name: "off-skill", enabled: false, installedAt: now - 40 * DAY },
      { name: "unknown-skill", enabled: true },
    ],
    connectors: [
      { name: "demo", enabled: true, installedAt: now - 40 * DAY },
      { name: "unused", enabled: true, installedAt: now - 40 * DAY },
    ],
    experts: [
      { name: "old-expert", enabled: true, installedAt: now - 50 * DAY },
      { name: "updated-expert", enabled: true, updatedAt: now - 35 * DAY },
    ],
  };
  const usageMap = { "skill:new-skill": now - 1000, "connector:demo": now - 2000 };
  const list = idle.classifyIdle(caps, usageMap, now, 30);
  const keys = list.map((item) => `${item.kind}:${item.name}`);
  assert.ok(!keys.includes("skill:new-skill"));
  assert.ok(!keys.includes("connector:demo"));
  assert.ok(!keys.includes("skill:off-skill"));
  assert.equal(list[0].name, "unknown-skill");
  assert.equal(list[0].lastUsedAt, 0);
  assert.equal(list[0].neverUsed, true);
  assert.deepEqual(keys, [
    "skill:unknown-skill",
    "expert:old-expert",
    "skill:old-skill",
    "connector:unused",
    "expert:updated-expert",
  ]);
  assert.equal(list.find((item) => item.name === "old-skill").idleDays, 40);
  assert.equal(list.find((item) => item.name === "old-skill").neverUsed, true);
  assert.equal(list.find((item) => item.name === "updated-expert").idleDays, 35);
  assert.equal(list.find((item) => item.name === "old-expert").kind, "expert");
  assert.equal(list.find((item) => item.name === "unused").kind, "connector");

  const caps90 = {
    skills: [
      { name: "old-skill", enabled: true, installedAt: now - 40 * DAY },
      { name: "new-skill", enabled: true, installedAt: now - 40 * DAY },
    ],
    connectors: [{ name: "unused", enabled: true, installedAt: now - 40 * DAY }],
    experts: [],
  };
  assert.deepEqual(idle.classifyIdle(caps90, { "skill:new-skill": now }, now, 90), []);
  assert.equal(idle.classifyIdle(caps90, { "skill:new-skill": now }, now, 7).length, 2);
});

test("classifyIdle threshold boundary is inclusive and falls back through usage/installedAt/updatedAt/0", () => {
  const now = 1_700_000_000_000;
  const caps = {
    skills: [
      { name: "exact", enabled: true, installedAt: now - 30 * DAY },
      { name: "just-under", enabled: true, installedAt: now - 30 * DAY + 1 },
      { name: "used", enabled: true, installedAt: now - 60 * DAY },
      { name: "zero", enabled: true, installedAt: now - 60 * DAY },
      { name: "tie-a", enabled: true, installedAt: now - 40 * DAY },
      { name: "tie-b", enabled: true, installedAt: now - 40 * DAY },
    ],
    connectors: [],
    experts: [],
  };
  const usageMap = {
    "skill:used": now - 1,
    "skill:zero": 0,
    "skill:tie-a": now - 40 * DAY,
  };
  const list = idle.classifyIdle(caps, usageMap, now, 30);
  const names = list.map((item) => item.name);
  assert.ok(names.includes("exact"));
  assert.equal(list.find((item) => item.name === "exact").idleDays, 30);
  assert.ok(!names.includes("just-under"));
  assert.ok(!names.includes("used"));
  const zero = list.find((item) => item.name === "zero");
  assert.equal(zero.neverUsed, false);
  assert.equal(zero.lastUsedAt, 0);
  assert.ok(zero.idleDays > 30);
  // Same idleDays: neverUsed first, then name order.
  assert.deepEqual(names.slice(0, 3), ["zero", "tie-b", "tie-a"]);
});

test("formatIdleDays returns 未知 for unknown timestamps and floored day counts otherwise", () => {
  const now = 1_700_000_000_000;
  assert.equal(idle.formatIdleDays(0, now), "未知");
  assert.equal(idle.formatIdleDays(-1, now), "未知");
  assert.equal(idle.formatIdleDays(Number.NaN, now), "未知");
  assert.equal(idle.formatIdleDays(now - 40 * DAY, now), "40 天");
  assert.equal(idle.formatIdleDays(now - 1.5 * DAY, now), "1 天");
  assert.equal(idle.formatIdleDays(now, now), "0 天");
  assert.deepEqual([...idle.IDLE_DAY_OPTIONS], [7, 30, 90]);
});

test("usage file loads valid records and treats missing or corrupt files as empty", () => {
  const dir = tempDir("load");
  try {
    usage.initCapabilityUsage(dir);
    assert.deepEqual(usage.getCapabilityUsage(), {});

    const file = path.join(dir, "capability-usage.json");
    fs.writeFileSync(file, JSON.stringify({ version: 1, usage: { "skill:alpha": 123, "connector:demo": 456 } }));
    usage.initCapabilityUsage(dir);
    assert.deepEqual(usage.getCapabilityUsage(), { "skill:alpha": 123, "connector:demo": 456 });

    fs.writeFileSync(file, "{not json");
    usage.initCapabilityUsage(dir);
    assert.deepEqual(usage.getCapabilityUsage(), {});

    fs.writeFileSync(file, JSON.stringify({ version: 1, usage: { "skill:bad": "nope", "skill:ok": 7 } }));
    usage.initCapabilityUsage(dir);
    assert.deepEqual(usage.getCapabilityUsage(), { "skill:ok": 7 });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("usage file writes on debounce and flush, and wrapper recording uses the source snapshot", async () => {
  const dir = tempDir("write");
  try {
    usage.initCapabilityUsage(dir);
    usage.setCapabilityUsageSource(async () => ({ skills: ["new-skill"], connectors: ["demo"] }));
    const file = path.join(dir, "capability-usage.json");

    assert.equal(await usage.recordPromptUsage("/skill:new-skill hi"), true);
    usage.warmCapabilityUsageNames();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(
      usage.recordFrameUsage({ type: "tool_execution_start", toolName: "mcp__demo_search" }),
      true,
    );
    assert.equal(usage.recordFrameUsage({ type: "agent_start" }), false);

    usage.flushCapabilityUsage();
    const saved = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(saved.version, 1);
    assert.equal(typeof saved.usage["skill:new-skill"], "number");
    assert.equal(typeof saved.usage["connector:demo"], "number");

    fs.rmSync(file);
    usage.initCapabilityUsage(dir);
    assert.equal(
      usage.recordUsageFromFrame(
        { type: "tool_execution_start", toolName: "mcp__demo_search" },
        ["demo"],
        1_700_000_000_000,
      ),
      true,
    );
    assert.equal(fs.existsSync(file), false);
    await new Promise((resolve) => setTimeout(resolve, 1150));
    const debounced = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.deepEqual(debounced, { version: 1, usage: { "connector:demo": 1_700_000_000_000 } });
  } finally {
    usage.setCapabilityUsageSource(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("usage write failure only warns and never throws", () => {
  const dir = tempDir("fail");
  try {
    // A directory at the target path makes the atomic write fail.
    fs.mkdirSync(path.join(dir, "capability-usage.json"));
    usage.initCapabilityUsage(dir);
    const originalWarn = console.warn;
    const warnings = [];
    console.warn = (...args) => warnings.push(args.join(" "));
    try {
      assert.equal(
        usage.recordUsageFromFrame(
          { type: "tool_execution_start", toolName: "mcp__demo_x" },
          ["demo"],
          42,
        ),
        true,
      );
      usage.flushCapabilityUsage();
    } finally {
      console.warn = originalWarn;
    }
    assert.ok(warnings.some((line) => line.includes("capability usage")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
