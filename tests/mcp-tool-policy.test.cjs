const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { pathToFileURL } = require("node:url");
const test = require("node:test");
const ts = require("typescript");

const policy = require("../out/debug/electron/mcp-tool-policy.js");
const caps = require("../out/debug/electron/capabilities.js");

const ROOT = path.resolve(__dirname, "..");

function loadRendererModule(rel) {
  const source = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

function fakeMinter(server, tools) {
  return Promise.resolve(Object.fromEntries(tools.map((tool) => [tool, `mcp__${server}_${tool}`])));
}

test("policyPath and normalizePolicy dedupe, trim, skip blanks and cap at 500", () => {
  assert.equal(policy.policyPath(path.join("home", "omp")), path.join("home", "omp", "mcp-tool-policy.json"));
  assert.deepEqual(policy.normalizePolicy(undefined), { version: 1, disabled: [] });
  assert.deepEqual(policy.normalizePolicy({ version: 9, disabled: [" a ", "a", "", 3, "b", null] }), {
    version: 1,
    disabled: ["a", "b"],
  });
  const many = Array.from({ length: 620 }, (_, index) => `mcp__srv_tool_${index}`);
  assert.equal(policy.normalizePolicy({ version: 1, disabled: many }).disabled.length, 500);
});

test("readPolicy and writePolicy handle missing and corrupt files", async () => {
  const ompRoot = tempDir("policy-io");
  assert.deepEqual(await policy.readPolicy(ompRoot), { version: 1, disabled: [] });
  await policy.writePolicy(ompRoot, { version: 1, disabled: ["mcp__demo_fail"] });
  assert.deepEqual(await policy.readPolicy(ompRoot), { version: 1, disabled: ["mcp__demo_fail"] });
  fs.writeFileSync(policy.policyPath(ompRoot), "{broken", "utf8");
  assert.deepEqual(await policy.readPolicy(ompRoot), { version: 1, disabled: [] });
});

test("filterActiveTools disables, stays idempotent, restores and leaves other tools alone", () => {
  const all = ["echo", "fail", "read"];
  const first = policy.filterActiveTools(all, all, new Set(["fail"]), new Set());
  assert.deepEqual(first.toRemove, ["fail"]);
  assert.deepEqual(first.toRestore, []);
  assert.deepEqual(first.active, ["echo", "read"]);

  const again = policy.filterActiveTools(first.active, all, new Set(["fail"]), new Set(["fail"]));
  assert.deepEqual(again.toRemove, []);
  assert.deepEqual(again.toRestore, []);
  assert.deepEqual(again.active, ["echo", "read"]);

  const restored = policy.filterActiveTools(first.active, all, new Set(), new Set(["fail"]));
  assert.deepEqual(restored.toRemove, []);
  assert.deepEqual(restored.toRestore, ["fail"]);
  assert.deepEqual(restored.active, ["echo", "read", "fail"]);

  const absent = policy.filterActiveTools(["echo", "read"], ["echo", "read"], new Set(), new Set(["fail"]));
  assert.deepEqual(absent.toRestore, []);
  assert.deepEqual(absent.active, ["echo", "read"]);

  const stillDisabled = policy.filterActiveTools(["echo"], all, new Set(["fail"]), new Set(["fail"]));
  assert.deepEqual(stillDisabled.toRestore, []);
  assert.deepEqual(stillDisabled.toRemove, []);
  assert.deepEqual(stillDisabled.active, ["echo"]);
});

test("toolCountWarning triggers only above the threshold and ignores unknown counts", () => {
  assert.equal(policy.toolCountWarning(0), false);
  assert.equal(policy.toolCountWarning(40), false);
  assert.equal(policy.toolCountWarning(41), true);
  assert.equal(policy.toolCountWarning(40, 39), true);
  assert.equal(policy.toolCountWarning(undefined), false);
  assert.equal(policy.toolCountWarning(null), false);
  assert.equal(policy.toolCountWarning(Number.NaN), false);
  assert.equal(policy.MCP_TOOL_WARN_THRESHOLD, 40);
});

test("summarizeMcpToolUsage counts only enabled tools and warns above the threshold", () => {
  const { summarizeMcpToolUsage } = loadRendererModule("src/lib/mcpToolPolicy.ts");
  assert.deepEqual(
    summarizeMcpToolUsage([
      { enabled: true, toolCount: 30, disabledToolCount: 5 },
      { enabled: false, toolCount: 100 },
    ]),
    { enabledCount: 25, unknown: false, warning: false },
  );
  assert.deepEqual(summarizeMcpToolUsage([{ enabled: true, toolCount: 45, disabledToolCount: 4 }], 40), {
    enabledCount: 41,
    unknown: false,
    warning: true,
  });
  assert.deepEqual(summarizeMcpToolUsage([{ enabled: true, toolCount: 45, disabledToolCount: 5 }], 40), {
    enabledCount: 40,
    unknown: false,
    warning: false,
  });
  assert.deepEqual(summarizeMcpToolUsage([{ enabled: true }]), {
    enabledCount: 0,
    unknown: true,
    warning: false,
  });
});

test("setConnectorDisabledTools replaces only this connector's disabled names and refuses failed mints", async () => {
  const ompRoot = tempDir("policy-set");
  const agentDir = tempDir("policy-agent");
  const paths = { bun: "unused-bun", cli: "unused-cli" };
  const first = await policy.setConnectorDisabledTools(ompRoot, agentDir, paths, "srv", ["fail"], {
    allRawTools: ["echo", "fail"],
    minter: fakeMinter,
  });
  assert.deepEqual(first.disabled, ["mcp__srv_fail"]);
  assert.deepEqual(first.names, { echo: "mcp__srv_echo", fail: "mcp__srv_fail" });
  assert.deepEqual((await policy.readPolicy(ompRoot)).disabled, ["mcp__srv_fail"]);

  const second = await policy.setConnectorDisabledTools(ompRoot, agentDir, paths, "srv", ["echo"], {
    allRawTools: ["echo", "fail"],
    toolNames: first.names,
    minter: fakeMinter,
  });
  assert.deepEqual(second.disabled, ["mcp__srv_echo"]);

  const other = await policy.setConnectorDisabledTools(ompRoot, agentDir, paths, "other", ["x"], {
    allRawTools: ["x"],
    minter: fakeMinter,
  });
  assert.deepEqual(other.disabled.sort(), ["mcp__other_x", "mcp__srv_echo"].sort());

  const third = await policy.setConnectorDisabledTools(ompRoot, agentDir, paths, "srv", ["fail"], {
    allRawTools: ["echo", "fail"],
    toolNames: second.names,
    minter: fakeMinter,
  });
  assert.ok(third.disabled.includes("mcp__other_x"));
  assert.ok(third.disabled.includes("mcp__srv_fail"));
  assert.ok(!third.disabled.includes("mcp__srv_echo"));

  const before = fs.readFileSync(policy.policyPath(ompRoot), "utf8");
  await assert.rejects(
    policy.setConnectorDisabledTools(ompRoot, agentDir, paths, "srv", ["echo"], {
      allRawTools: ["echo", "fail"],
      toolNames: third.names,
      minter: async () => {
        throw new Error("mint failed");
      },
    }),
    /mint failed/,
  );
  assert.equal(fs.readFileSync(policy.policyPath(ompRoot), "utf8"), before);

  fs.writeFileSync(policy.policyPath(ompRoot), "{broken", "utf8");
  assert.deepEqual((await policy.readPolicy(ompRoot)).disabled, []);
  const repaired = await policy.setConnectorDisabledTools(ompRoot, agentDir, paths, "srv", ["echo"], {
    allRawTools: ["echo", "fail"],
    toolNames: third.names,
    minter: fakeMinter,
  });
  assert.deepEqual(repaired.disabled, ["mcp__srv_echo"]);
  assert.equal(JSON.parse(fs.readFileSync(policy.policyPath(ompRoot), "utf8")).version, 1);
});

test("capabilities meta caches tools, preserves unknown fields and reports counts/state", async () => {
  const agentDir = tempDir("caps-agent");
  const userDataDir = tempDir("caps-data");
  const ompRoot = tempDir("caps-omp");
  fs.writeFileSync(
    path.join(agentDir, "mcp.json"),
    JSON.stringify({ mcpServers: { demo: { command: "node", args: ["server.js"], enabled: true } } }),
  );
  fs.writeFileSync(
    path.join(userDataDir, "capabilities.json"),
    JSON.stringify({
      version: 1,
      skills: {},
      experts: {},
      connectors: {
        demo: {
          description: "Demo",
          customField: "keep",
          tools: [
            { name: "echo", description: "Echo" },
            { name: "fail", description: "Fail" },
          ],
          toolsUpdatedAt: 1234,
          toolNames: { echo: "mcp__demo_echo", fail: "mcp__demo_fail" },
        },
      },
      extraTop: true,
    }),
  );
  await policy.writePolicy(ompRoot, { version: 1, disabled: ["mcp__demo_fail"] });
  const deps = {
    agentDir,
    userDataDir,
    cwd: agentDir,
    ompRoot,
    paths: { bun: "missing-bun-for-test", cli: "unused-cli" },
    async runHelper(request) {
      if (request.action === "list") {
        return {
          ok: true,
          skills: [],
          agents: [],
          connectors: [
            {
              name: "demo",
              transport: "stdio",
              command: "node",
              args: ["server.js"],
              envKeys: [],
              headerKeys: [],
              enabled: true,
              managed: true,
              source: "test",
              sourceLabel: "test",
              warnings: [],
            },
          ],
          warnings: [],
        };
      }
      if (request.action === "validate-connector") return { ok: true };
      if (request.action === "mcp-test") return { ok: true, tools: [{ name: "echo", description: "Echo" }] };
      return { ok: false, error: `unexpected ${request.action}` };
    },
    async applyOmpSettings() {},
  };

  const snapshot = await caps.listCapabilities(deps);
  const connector = snapshot.connectors.find((item) => item.name === "demo");
  assert.equal(connector.toolCount, 2);
  assert.equal(connector.disabledToolCount, 1);
  assert.equal(connector.toolsUpdatedAt, 1234);

  const state = await caps.getConnectorToolState(deps, "demo");
  assert.deepEqual(state.disabledRaw, ["fail"]);
  assert.equal(state.tools.length, 2);
  assert.equal(state.updatedAt, 1234);
  assert.equal(state.toolNames.fail, "mcp__demo_fail");

  await caps.saveCapability(deps, {
    kind: "connector",
    name: "demo",
    config: { command: "node", args: ["server.js"] },
    description: "Updated",
    enabled: true,
  });
  let meta = JSON.parse(fs.readFileSync(path.join(userDataDir, "capabilities.json"), "utf8"));
  assert.equal(meta.extraTop, true);
  assert.equal(meta.connectors.demo.customField, "keep");
  assert.equal(meta.connectors.demo.tools.length, 2);
  assert.equal(meta.connectors.demo.toolNames.fail, "mcp__demo_fail");
  assert.equal(meta.connectors.demo.toolsUpdatedAt, 1234);

  const tested = await caps.testConnector(deps, "demo");
  assert.equal(tested.ok, true);
  meta = JSON.parse(fs.readFileSync(path.join(userDataDir, "capabilities.json"), "utf8"));
  assert.equal(meta.extraTop, true);
  assert.equal(meta.connectors.demo.customField, "keep");
  assert.deepEqual(meta.connectors.demo.tools, [{ name: "echo", description: "Echo" }]);
  assert.equal(typeof meta.connectors.demo.toolsUpdatedAt, "number");
  assert.equal(meta.connectors.demo.toolNames.fail, "mcp__demo_fail");
});

test("tool policy extension removes and restores active tools and blocks disabled calls", async () => {
  const dir = tempDir("extension");
  const ompRoot = path.join(dir, "omp");
  fs.mkdirSync(ompRoot, { recursive: true });
  const source = path.join(ROOT, "electron", "omp", "extensions-src", "ompbuddy-tool-policy.js");
  const copy = path.join(dir, "ompbuddy-tool-policy.mjs");
  fs.copyFileSync(source, copy);
  process.env.PI_CONFIG_ROOT = ompRoot;
  try {
    const mod = await import(pathToFileURL(copy).href);
    const handlers = {};
    const active = ["mcp__demo_echo", "mcp__demo_fail", "read"];
    const calls = [];
    const pi = {
      on(event, handler) {
        handlers[event] = handler;
      },
      getActiveTools() {
        return [...active];
      },
      getAllTools() {
        return ["mcp__demo_echo", "mcp__demo_fail", "read", "mcp__demo_extra"].map((name) => ({ name }));
      },
      async setActiveTools(names) {
        calls.push([...names]);
        active.splice(0, active.length, ...names);
      },
    };
    mod.default(pi);
    assert.equal(typeof handlers.session_start, "function");
    assert.equal(typeof handlers.before_agent_start, "function");
    assert.equal(typeof handlers.tool_call, "function");

    const ctx = { sessionManager: { getSessionId: () => "sess-1" } };
    fs.writeFileSync(
      policy.policyPath(ompRoot),
      JSON.stringify({ version: 1, disabled: ["mcp__demo_fail"] }),
      "utf8",
    );
    await handlers.session_start({}, ctx);
    assert.deepEqual(active, ["mcp__demo_echo", "read"]);
    assert.equal(calls.length, 1);

    await handlers.before_agent_start({}, ctx);
    assert.equal(calls.length, 1, "unchanged state must not call setActiveTools again");

    const blocked = await handlers.tool_call({ toolName: "mcp__demo_fail" }, ctx);
    assert.deepEqual(blocked, { block: true, reason: "该 MCP 工具已在 OmpBuddy 中禁用" });
    assert.equal(await handlers.tool_call({ toolName: "mcp__demo_echo" }, ctx), undefined);

    fs.writeFileSync(policy.policyPath(ompRoot), JSON.stringify({ version: 1, disabled: [] }), "utf8");
    await handlers.before_agent_start({}, ctx);
    assert.ok(active.includes("mcp__demo_fail"));
    assert.equal(calls.length, 2);
    assert.equal(await handlers.tool_call({ toolName: "mcp__demo_fail" }, ctx), undefined);
  } finally {
    delete process.env.PI_CONFIG_ROOT;
  }
});

test("mcp-tool helper matches omp createMCPToolName samples", (t) => {
  const bunName = process.platform === "win32" ? "bun.exe" : "bun";
  const bun = [
    path.join(ROOT, "vendor", "runtime", "bun", "downloads", `${process.platform}-${process.arch}`, bunName),
    path.join(ROOT, "vendor", "runtime", "bun", bunName),
  ].find((candidate) => fs.existsSync(candidate));
  const cli = path.join(ROOT, "vendor", "oh-my-pi", "packages", "coding-agent", "src", "cli.ts");
  const helper = path.join(ROOT, "out", "debug", "electron", "omp", "mcp-tool-helper.js");
  if (!bun || !fs.existsSync(path.join(ROOT, "vendor", "oh-my-pi", "node_modules")) || !fs.existsSync(cli)) {
    t.skip("vendor dependencies not installed");
    return;
  }
  const work = tempDir("mcp-tool-helper");
  const run = (server, tools) => {
    const res = spawnSync(bun, [helper, cli], {
      cwd: ROOT,
      env: { ...process.env, PI_CONFIG_ROOT: work, PI_CODING_AGENT_DIR: work },
      input: JSON.stringify({ action: "mint-names", server, tools }),
      encoding: "utf8",
      timeout: 60_000,
    });
    const line = (res.stdout || "")
      .split(/\r?\n/)
      .reverse()
      .find((candidate) => candidate.startsWith("__OB_MCP_TOOL__"));
    assert.ok(line, `helper produced no marker: ${res.stderr}`);
    const payload = JSON.parse(line.slice("__OB_MCP_TOOL__".length));
    assert.equal(payload.ok, true, payload.error);
    return payload.names;
  };

  const longTool = `very_long_tool_${"x".repeat(80)}`;
  const puppeteer = run("puppeteer", ["puppeteer_screenshot", "Puppeteer_Shot", "My-Tool", "???", longTool]);
  assert.equal(puppeteer.puppeteer_screenshot, "mcp__puppeteer_screenshot");
  assert.equal(puppeteer.Puppeteer_Shot, "mcp__puppeteer_shot");
  assert.equal(puppeteer["My-Tool"], "mcp__puppeteer_my_tool");
  assert.equal(puppeteer["???"], "mcp__puppeteer_tool");
  assert.equal(puppeteer[longTool].length, 64);
  assert.match(puppeteer[longTool], /^mcp__puppeteer_very_long_tool_/);
  assert.match(puppeteer[longTool], /_[a-z0-9]{8}$/);

  const serverCase = run("My-Server!", ["Read File"]);
  assert.equal(serverCase["Read File"], "mcp__my_server_read_file");
});
