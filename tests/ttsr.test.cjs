const assert = require("node:assert/strict");
const fs = require("node:fs");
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


function loadTtsr() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/ttsr.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error(`ttsr should not require runtime module ${id}`);
  });
  return module.exports;
}

test("parseTtsrTriggeredFrame keeps valid rules, dedupes and drops malformed entries", () => {
  const { parseTtsrTriggeredFrame } = loadTtsr();
  const parsed = parseTtsrTriggeredFrame({
    type: "ttsr_triggered",
    rules: [
      { name: "no-console", path: "/rules/no-console.md", content: "Do not use console.log." },
      { name: "no-console", path: "/rules/no-console.md", content: "duplicate" },
      { name: "  " },
      "bad",
      { path: "/missing-name.md" },
      { name: "no-any", path: "/rules/no-any.md", description: "avoid any" },
    ],
  });
  assert.deepEqual(parsed, [
    { name: "no-console", path: "/rules/no-console.md", content: "Do not use console.log." },
    { name: "no-any", path: "/rules/no-any.md", description: "avoid any" },
  ]);
  assert.equal(parseTtsrTriggeredFrame({ type: "ttsr_triggered", rules: [] }), null);
  assert.equal(parseTtsrTriggeredFrame({ type: "ttsr_triggered", rules: "bad" }), null);
  assert.equal(parseTtsrTriggeredFrame(null), null);
});

test("mergeTtsrRules dedupes by name/path and fills missing content", () => {
  const { mergeTtsrRules } = loadTtsr();
  const existing = [
    { name: "rule-a", path: "/a.md" },
    { name: "rule-b", path: "/b.md", content: "keep" },
  ];
  const merged = mergeTtsrRules(existing, [
    { name: "rule-a", path: "/a.md", content: "filled" },
    { name: "rule-b", path: "/b.md", content: "ignored" },
    { name: "rule-c", path: "/c.md", content: "new" },
  ]);
  assert.deepEqual(merged, [
    { name: "rule-a", path: "/a.md", content: "filled" },
    { name: "rule-b", path: "/b.md", content: "keep" },
    { name: "rule-c", path: "/c.md", content: "new" },
  ]);
  // Input is not mutated.
  assert.equal(existing[0].content, undefined);
});
