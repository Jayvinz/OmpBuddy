const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadRendererModule(rel) {
  const abs = path.join(__dirname, "..", rel);
  const source = fs.readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n") return { t: (key) => key };
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const { assignBranchEntryIds, filterBranchMessages, parseNavigateTreeResult, rewindErrorText } = loadRendererModule(
  "src/lib/messageRewind.ts",
);

function user(key, text) {
  return { key, role: "user", content: [{ type: "text", text }] };
}

function assistant(key, text) {
  return { key, role: "assistant", content: [{ type: "text", text }] };
}

test("assignBranchEntryIds maps user messages in order and consumes duplicate texts by queue", () => {
  const ui = [
    user("u1", "hello"),
    assistant("a1", "hello"),
    user("u2", "world"),
    user("u3", ""),
    { key: "u4", role: "user", content: [{ type: "image", data: "x", mimeType: "image/png" }] },
    user("u5", "hello"),
    user("u6", "unmatched"),
  ];
  const branch = [
    { entryId: "e1", text: "hello" },
    { entryId: "e2", text: "world" },
    { entryId: "e3", text: "hello" },
    { entryId: "e4", text: "extra" },
  ];
  assert.deepEqual(assignBranchEntryIds(ui, branch), {
    u1: "e1",
    u2: "e2",
    u5: "e3",
  });
});

test("assignBranchEntryIds compares text exactly and joins text blocks without a separator", () => {
  const ui = [
    { key: "u1", role: "user", content: [{ type: "text", text: "  hi " }, { type: "text", text: "there" }] },
    user("u2", "  hi "),
  ];
  const branch = [{ entryId: "e1", text: "  hi there" }];
  assert.deepEqual(assignBranchEntryIds(ui, branch), { u1: "e1" });
});

test("assignBranchEntryIds ignores invalid branch entries and caps mapping at 500 user messages", () => {
  const ui = [];
  const branch = [];
  for (let i = 0; i < 501; i += 1) {
    ui.push(user(`u${i}`, `msg-${i}`));
    branch.push({ entryId: `e${i}`, text: `msg-${i}` });
  }
  branch.unshift({ entryId: "", text: "msg-0" }, { entryId: "bad", text: 42 });
  const ids = assignBranchEntryIds(ui, branch);
  assert.equal(Object.keys(ids).length, 500);
  assert.equal(ids.u0, "e0");
  assert.equal(ids.u499, "e499");
  assert.equal(ids.u500, undefined);
});

test("filterBranchMessages keeps only user entries on the current leaf's parent chain", () => {
  const entries = [
    { id: "u1", parentId: null },
    { id: "a1", parentId: "u1" },
    { id: "u2old", parentId: "a1" },
    { id: "a2old", parentId: "u2old" },
    { id: "u2new", parentId: "a1" },
    { id: "a2new", parentId: "u2new" },
    { id: "meta", parentId: "a2new" },
  ];
  const branch = [
    { entryId: "u1", text: "U1" },
    { entryId: "u2old", text: "U2" },
    { entryId: "u2new", text: "U2" },
    { entryId: "u3", text: "U3" },
  ];
  assert.deepEqual(filterBranchMessages(branch, entries, "a2new"), [
    { entryId: "u1", text: "U1" },
    { entryId: "u2new", text: "U2" },
  ]);
  assert.deepEqual(filterBranchMessages(branch, entries, "u1"), [{ entryId: "u1", text: "U1" }]);
  assert.deepEqual(filterBranchMessages(branch, entries, null), []);
  assert.deepEqual(filterBranchMessages(branch, entries, "missing-leaf"), branch);
  assert.deepEqual(filterBranchMessages(branch, [], "a2new"), branch);
  assert.deepEqual(filterBranchMessages(branch, [{ bad: true }, null], "a2new"), branch);
  assert.deepEqual(
    filterBranchMessages([{ entryId: "u1", text: "U1" }, { entryId: "x", text: "X" }], [{ id: "u1", parentId: null }], "u1"),
    [{ entryId: "u1", text: "U1" }],
  );
});

test("filterBranchMessages starts after reset boundaries and compaction kept tails", () => {
  const resetEntries = [
    { id: "u1", parentId: null },
    { id: "a1", parentId: "u1" },
    { id: "reset", type: "reset_boundary", parentId: "a1" },
    { id: "u2", parentId: "reset" },
    { id: "a2", parentId: "u2" },
    { id: "u3", parentId: "a2" },
  ];
  const branch = [
    { entryId: "u1", text: "继续" },
    { entryId: "u2", text: "继续" },
    { entryId: "u3", text: "继续" },
  ];
  assert.deepEqual(filterBranchMessages(branch, resetEntries, "u3"), [
    { entryId: "u2", text: "继续" },
    { entryId: "u3", text: "继续" },
  ]);

  const compactionEntries = [
    { id: "u1", parentId: null },
    { id: "a1", parentId: "u1" },
    { id: "reset", type: "reset_boundary", parentId: "a1" },
    { id: "u2", parentId: "reset" },
    { id: "a2", parentId: "u2" },
    { id: "comp", type: "compaction", firstKeptEntryId: "u2", parentId: "a2" },
    { id: "u3", parentId: "comp" },
  ];
  assert.deepEqual(filterBranchMessages(branch, compactionEntries, "u3"), [
    { entryId: "u2", text: "继续" },
    { entryId: "u3", text: "继续" },
  ]);

  const hiddenCompactionEntries = [
    { id: "u1", parentId: null },
    { id: "comp", type: "compaction", firstKeptEntryId: "missing", parentId: "u1" },
    { id: "u2", parentId: "comp" },
  ];
  assert.deepEqual(
    filterBranchMessages(
      [
        { entryId: "u1", text: "继续" },
        { entryId: "u2", text: "继续" },
      ],
      hiddenCompactionEntries,
      "u2",
    ),
    [{ entryId: "u2", text: "继续" }],
  );
});

test("parseNavigateTreeResult validates the result shape", () => {
  assert.deepEqual(parseNavigateTreeResult({ cancelled: false }), { cancelled: false, aborted: false });
  assert.deepEqual(parseNavigateTreeResult({ cancelled: true, aborted: true, editorText: "hi" }), {
    cancelled: true,
    aborted: true,
    editorText: "hi",
  });
  assert.deepEqual(parseNavigateTreeResult({ cancelled: false, editorText: "" }), { cancelled: false, aborted: false });
  assert.deepEqual(parseNavigateTreeResult({ cancelled: false, aborted: "yes", editorText: 7 }), {
    cancelled: false,
    aborted: false,
  });
  assert.equal(parseNavigateTreeResult(null), null);
  assert.equal(parseNavigateTreeResult(undefined), null);
  assert.equal(parseNavigateTreeResult({}), null);
  assert.equal(parseNavigateTreeResult({ cancelled: "false" }), null);
  assert.equal(parseNavigateTreeResult([]), null);
});

test("rewindErrorText maps RPC error codes and keeps other messages", () => {
  const busy = Object.assign(new Error("session busy"), { code: "session_busy" });
  assert.equal(rewindErrorText(busy), "会话正忙，请等待当前回合结束");
  const missing = Object.assign(new Error("Entry x not found"), { code: "entry_not_found" });
  assert.equal(rewindErrorText(missing), "消息节点不存在，请刷新会话后重试");
  assert.equal(rewindErrorText({ code: "session_busy" }), "会话正忙，请等待当前回合结束");
  assert.equal(rewindErrorText(Object.assign(new Error("boom"), { code: "other" })), "boom");
  assert.equal(rewindErrorText(new Error("plain failure")), "plain failure");
  assert.equal(rewindErrorText("raw failure"), "raw failure");
});
