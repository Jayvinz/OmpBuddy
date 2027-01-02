const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadOmpText() {
  const file = path.join(__dirname, "..", "src/lib/ompText.ts");
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  const i18n = {
    t: (key, params) => {
      if (!params) return key;
      return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
        params[name] === undefined ? match : String(params[name]),
      );
    },
  };
  new Function("exports", "module", "require", outputText)(mod.exports, mod, (id) => {
    if (id === "./i18n") return i18n;
    throw new Error(`unexpected import: ${id}`);
  });
  return mod.exports;
}

const { localizeOmpText } = loadOmpText();

test("localizeOmpText maps compact, aborted and 401 errors and passes others through", () => {
  assert.equal(localizeOmpText("Nothing to compact (session too small)"), "没有可压缩的内容");
  assert.equal(localizeOmpText("Request was aborted"), "已中断");
  assert.equal(localizeOmpText("Interrupted by user"), "已中断");
  assert.match(localizeOmpText("401 Authentication Fails, Your api key: ****abcd is invalid"), /^认证失败（HTTP 401）/);
  assert.equal(localizeOmpText("something else broke"), "something else broke");
});
