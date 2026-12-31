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


function loadTs(relativePath) {
  const source = fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error(`${relativePath} should not require runtime modules`);
  });
  return module.exports;
}

test("insertMagicKeyword pads standalone words and respects selection", () => {
  const { insertMagicKeyword } = loadTs("src/lib/magicKeywords.ts");
  assert.deepEqual(insertMagicKeyword("", 0, 0, "ultrathink"), { value: "ultrathink ", caret: 11 });
  assert.deepEqual(insertMagicKeyword("hello", 5, 5, "ultrathink"), { value: "hello ultrathink ", caret: 17 });
  assert.deepEqual(insertMagicKeyword("foo bar", 3, 3, "orchestrate"), { value: "foo orchestrate bar", caret: 15 });
  assert.deepEqual(insertMagicKeyword("foobar", 3, 3, "chillax"), { value: "foo chillax bar", caret: 12 });
  assert.deepEqual(insertMagicKeyword("hello world", 6, 11, "workflowz"), { value: "hello workflowz ", caret: 16 });
  assert.deepEqual(insertMagicKeyword("a  b", 2, 3, "jevify"), { value: "a jevify b", caret: 9 });
  assert.deepEqual(insertMagicKeyword("line\nnext", 5, 5, "jevify"), { value: "line\njevify next", caret: 12 });
});

test("insertMagicKeywordAtCaret falls back to onChange without a textarea", () => {
  const { insertMagicKeywordAtCaret } = loadTs("src/lib/magicKeywords.ts");
  const calls = [];
  insertMagicKeywordAtCaret(null, "hello", "ultrathink", (value) => calls.push(value));
  assert.deepEqual(calls, ["hello ultrathink "]);
  insertMagicKeywordAtCaret(null, "", "chillax", (value) => calls.push(value));
  assert.deepEqual(calls, ["hello ultrathink ", "chillax "]);
});

test("parseInternalUrls splits internal links, keeps punctuation and ignores external URLs", () => {
  const { parseInternalUrls, isInternalUrl } = loadTs("src/lib/internalUrls.ts");
  assert.deepEqual(parseInternalUrls("plain text"), [{ type: "text", text: "plain text" }]);
  assert.deepEqual(parseInternalUrls(""), []);

  const text = "see pr://owner/repo/12, agent://Parent.Child/reports/0/data) and https://example.com/x plus notpr://x";
  const segments = parseInternalUrls(text);
  assert.deepEqual(segments, [
    { type: "text", text: "see " },
    { type: "url", url: "pr://owner/repo/12", scheme: "pr" },
    { type: "text", text: ", " },
    { type: "url", url: "agent://Parent.Child/reports/0/data", scheme: "agent" },
    { type: "text", text: ") and https://example.com/x plus notpr://x" },
  ]);
  assert.equal(segments.map((segment) => (segment.type === "url" ? segment.url : segment.text)).join(""), text);

  for (const url of ["issue://42", "skill://demo", "memory://root/MEMORY.md", "conflict://2", "ssh://host/path"]) {
    const parsed = parseInternalUrls(`x ${url} y`);
    assert.equal(parsed[1].type, "url");
    assert.equal(parsed[1].url, url);
    assert.equal(isInternalUrl(url), true);
  }
  const cjk = parseInternalUrls("见 skill://demo。并继续");
  assert.deepEqual(cjk, [
    { type: "text", text: "见 " },
    { type: "url", url: "skill://demo", scheme: "skill" },
    { type: "text", text: "。并继续" },
  ]);
  assert.equal(isInternalUrl("https://example.com"), false);
  assert.equal(isInternalUrl("pr://"), false);
  assert.equal(isInternalUrl(" pr://1"), false);
  assert.equal(parseInternalUrls("pr:// x").length, 1);
  assert.equal(parseInternalUrls("pr:// x")[0].type, "text");
});
