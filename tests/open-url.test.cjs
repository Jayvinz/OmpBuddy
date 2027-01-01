const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

function loadOpenUrl() {
  const source = fs.readFileSync(path.join(ROOT, "src/lib/openUrl.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`unexpected module ${id}`);
  });
  return module.exports;
}

const { parseOpenUrlFrame } = loadOpenUrl();

test("prefers launchUrl, preserves instructions, and allows only http(s) opens", () => {
  const info = parseOpenUrlFrame({
    method: "open_url",
    url: "https://auth.example.com/start",
    launchUrl: "http://localhost:1455/auth/callback",
    instructions: "Paste the code from the browser",
  });
  assert.deepEqual(info, {
    url: "https://auth.example.com/start",
    launchUrl: "http://localhost:1455/auth/callback",
    instructions: "Paste the code from the browser",
    copyTarget: "http://localhost:1455/auth/callback",
    canOpen: true,
  });
});

test("falls back to url, rejects empty/non-open_url frames, and flags non-http targets", () => {
  assert.deepEqual(parseOpenUrlFrame({ method: "open_url", url: " https://example.com/x " }), {
    url: "https://example.com/x",
    copyTarget: "https://example.com/x",
    canOpen: true,
  });
  const custom = parseOpenUrlFrame({ method: "open_url", url: "javascript:alert(1)" });
  assert.equal(custom.copyTarget, "javascript:alert(1)");
  assert.equal(custom.canOpen, false);
  assert.equal(parseOpenUrlFrame({ method: "open_url", url: "" }), null);
  assert.equal(parseOpenUrlFrame({ method: "open_url", url: "   " }), null);
  assert.equal(parseOpenUrlFrame({ method: "notify", url: "https://example.com" }), null);
  assert.equal(parseOpenUrlFrame({ method: "open_url", url: 42 }), null);
  assert.equal(parseOpenUrlFrame({ method: "open_url", url: "https://example.com", launchUrl: "  " }).copyTarget, "https://example.com");
});
