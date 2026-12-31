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


function loadSessionOps() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/sessionOps.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error(`sessionOps should not require runtime module ${id}`);
  });
  return module.exports;
}

test("extractShareUrl prefers the URL with a fragment and trims punctuation", () => {
  const { extractShareUrl } = loadSessionOps();
  assert.equal(
    extractShareUrl("Share link: https://my.omp.sh/s/abc12345#secretkey\nGist: https://gist.github.com/x/y"),
    "https://my.omp.sh/s/abc12345#secretkey",
  );
  assert.equal(extractShareUrl("see https://example.com/share/abc)."), "https://example.com/share/abc");
  assert.equal(extractShareUrl("no links here"), null);
  assert.equal(extractShareUrl(""), null);
});

test("buildSessionSummary includes metadata and truncates the last assistant reply", () => {
  const { buildSessionSummary } = loadSessionOps();
  const long = "x".repeat(700);
  const summary = buildSessionSummary({
    title: "Fix bug",
    workspace: "C:/repo",
    model: "mockprov/chat-alpha",
    sessionId: "sid-1",
    sessionFile: "C:/sessions/a.jsonl",
    messages: [
      { key: "u1", role: "user", content: [{ type: "text", text: "hello" }] },
      { key: "a1", role: "assistant", content: [{ type: "text", text: long }] },
    ],
  });
  assert.match(summary, /OmpBuddy 会话摘要/);
  assert.match(summary, /标题：Fix bug/);
  assert.match(summary, /工作区：C:\/repo/);
  assert.match(summary, /模型：mockprov\/chat-alpha/);
  assert.match(summary, /会话 ID：sid-1/);
  assert.match(summary, /会话文件：C:\/sessions\/a\.jsonl/);
  assert.match(summary, /消息数：2/);
  assert.match(summary, /x{600}…/);
  assert.equal(summary.includes("x".repeat(601)), false);
});

test("buildSessionSummary handles empty sessions", () => {
  const { buildSessionSummary } = loadSessionOps();
  const summary = buildSessionSummary({ messages: [] });
  assert.match(summary, /标题：—/);
  assert.match(summary, /工作区：—/);
  assert.match(summary, /消息数：0/);
  assert.equal(summary.includes("最后回复"), false);
});
