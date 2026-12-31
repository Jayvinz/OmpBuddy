const assert = require("node:assert/strict");
const test = require("node:test");

const {
  parseDiscoverText,
  parseMarketplaceListText,
  parsePluginAction,
  parsePluginListJson,
} = require("../out/debug/electron/omp/plugins.js");

test("parsePluginListJson normalizes npm and marketplace plugins", () => {
  const text = JSON.stringify({
    npm: [
      {
        name: "my-tool",
        version: "1.2.3",
        enabled: true,
        manifest: { description: "A tool" },
      },
      { name: "disabled-tool", version: "0.1.0", enabled: false, manifest: {} },
      { version: "9.9.9" },
    ],
    marketplace: [
      {
        id: "demo-plugin@test-mkt",
        scope: "project",
        entries: [{ version: "1.0.0", enabled: false }],
      },
      {
        id: "shadowed@test-mkt",
        scope: "user",
        entries: [{ version: "2.0.0" }],
        shadowedBy: "project",
      },
      { scope: "user", entries: [] },
    ],
  });
  const plugins = parsePluginListJson(text);
  assert.equal(plugins.length, 4);
  assert.deepEqual(plugins[0], {
    id: "my-tool",
    name: "my-tool",
    version: "1.2.3",
    source: "npm",
    enabled: true,
    description: "A tool",
  });
  assert.equal(plugins[1].enabled, false);
  assert.equal(plugins[2].id, "demo-plugin@test-mkt");
  assert.equal(plugins[2].source, "marketplace");
  assert.equal(plugins[2].scope, "project");
  assert.equal(plugins[2].version, "1.0.0");
  assert.equal(plugins[2].enabled, false);
  assert.equal(plugins[3].shadowedBy, "project");
  assert.equal(plugins[3].enabled, true);
  assert.equal(plugins[3].scope, "user");
  assert.throws(() => parsePluginListJson("not json"), /无法解析/);
});

test("parseMarketplaceListText parses configured marketplaces and ignores help lines", () => {
  const text = [
    "\u001b[1mConfigured Marketplaces:\u001b[0m",
    "",
    "  \u001b[36mtest-mkt\u001b[0m  C:\\Users\\me\\market dir",
    "  remote  https://example.com/market.json",
    "",
    "Add one with: omp plugin marketplace add <source>",
  ].join("\n");
  assert.deepEqual(parseMarketplaceListText(text), [
    { name: "test-mkt", source: "C:\\Users\\me\\market dir" },
    { name: "remote", source: "https://example.com/market.json" },
  ]);
  assert.deepEqual(parseMarketplaceListText("No marketplaces configured\nAdd one with: omp plugin marketplace add <source>"), []);
});

test("parseDiscoverText extracts plugin rows, versions, descriptions and marketplace ids", () => {
  const text = [
    "Available Plugins (test-mkt):",
    "",
    "  demo-plugin@1.2.0",
    "    Demo plugin description",
    "    second line",
    "  plain-plugin",
  ].join("\n");
  assert.deepEqual(parseDiscoverText(text, "test-mkt"), [
    {
      id: "demo-plugin@test-mkt",
      name: "demo-plugin",
      version: "1.2.0",
      marketplace: "test-mkt",
      description: "Demo plugin description second line",
    },
    { id: "plain-plugin@test-mkt", name: "plain-plugin", marketplace: "test-mkt" },
  ]);
  assert.deepEqual(parseDiscoverText("No plugins available"), []);
});

test("parsePluginAction validates and maps renderer actions", () => {
  assert.deepEqual(parsePluginAction({ kind: "addMarketplace", source: " owner/repo " }), {
    kind: "addMarketplace",
    source: "owner/repo",
  });
  assert.deepEqual(parsePluginAction({ kind: "install", pluginId: "demo@mkt", scope: "project", force: true }), {
    kind: "install",
    pluginId: "demo@mkt",
    scope: "project",
    force: true,
  });
  assert.deepEqual(parsePluginAction({ kind: "enable", pluginId: "demo@mkt" }), {
    kind: "enable",
    pluginId: "demo@mkt",
  });
  assert.deepEqual(parsePluginAction({ kind: "upgrade" }), { kind: "upgrade" });
  assert.deepEqual(parsePluginAction({ kind: "updateMarketplaces" }), { kind: "updateMarketplaces" });
  assert.throws(() => parsePluginAction(null), /无效/);
  assert.throws(() => parsePluginAction({ kind: "addMarketplace", source: "--force" }), /不能以 - 开头/);
  assert.throws(() => parsePluginAction({ kind: "install", pluginId: "demo@mkt", scope: "global" }), /scope/);
  assert.throws(() => parsePluginAction({ kind: "install", pluginId: "" }), /缺少/);
  assert.throws(() => parsePluginAction({ kind: "removeMarketplace", name: "bad name" }), /空白/);
  assert.throws(() => parsePluginAction({ kind: "unknown" }), /不支持/);
});
