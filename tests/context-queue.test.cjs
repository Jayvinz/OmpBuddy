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


function loadContextQueue() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/contextQueue.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error("contextQueue lib should not require runtime modules");
  });
  return module.exports;
}

test("parseQueueSnapshot keeps exact queue text and queueItems labels kinds", () => {
  const { parseQueueSnapshot, queueItems, queueContains } = loadContextQueue();
  const snapshot = parseQueueSnapshot({
    steering: ["  keep spaces  ", 42, "Use parser"],
    followUp: ["queued follow up", "Use parser"],
  });
  assert.deepEqual(snapshot, { steering: ["  keep spaces  ", "Use parser"], followUp: ["queued follow up", "Use parser"] });
  assert.deepEqual(queueItems(snapshot), [
    { queue: "steering", label: "插话", text: "  keep spaces  " },
    { queue: "steering", label: "插话", text: "Use parser" },
    { queue: "followUp", label: "排队", text: "queued follow up" },
    { queue: "followUp", label: "排队", text: "Use parser" },
  ]);
  assert.equal(queueContains(snapshot, "steering", "  keep spaces  "), true);
  assert.equal(queueContains(snapshot, "steering", "keep spaces"), false);
  assert.equal(queueContains(snapshot, "followUp", "Use parser"), true);
  assert.equal(queueContains(snapshot, "followUp", "use parser"), false);
  assert.equal(queueContains(undefined, "followUp", "x"), false);
  assert.deepEqual(parseQueueSnapshot(null), { steering: [], followUp: [] });
  assert.deepEqual(parseQueueSnapshot({ steering: "bad", followUp: [1, "ok"] }), { steering: [], followUp: ["ok"] });
  assert.deepEqual(queueItems(undefined), []);
});

test("compactionEndMessage maps skipped, aborted, error and success outcomes", () => {
  const { compactionEndMessage } = loadContextQueue();
  assert.deepEqual(compactionEndMessage({ aborted: true }), { kind: "info", message: "上下文压缩已中止" });
  assert.deepEqual(compactionEndMessage({ skipped: true }), { kind: "info", message: "没有可压缩的内容" });
  assert.deepEqual(compactionEndMessage({ skipped: true, errorMessage: "Already compacted" }), {
    kind: "info",
    message: "Already compacted",
  });
  assert.deepEqual(compactionEndMessage({ errorMessage: "boom" }), { kind: "error", message: "boom" });
  assert.deepEqual(compactionEndMessage({ aborted: false, result: { summary: "x" } }), {
    kind: "success",
    message: "上下文已压缩",
  });
});
