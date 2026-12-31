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


function loadEditReview() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/editReview.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const isRecord = (value) => !!value && typeof value === "object" && !Array.isArray(value);
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    if (id === "./messages") return { isRecord };
    throw new Error(`editReview should not require runtime module ${id}`);
  });
  return module.exports;
}

test("parseAstEditResult distinguishes preview, applied, discarded, no-op and errors", () => {
  const { parseAstEditResult } = loadEditReview();
  assert.deepEqual(
    parseAstEditResult("Staged as a proposal — files NOT modified yet.", {
      totalReplacements: 3,
      filesTouched: 2,
      applied: false,
      files: ["a.ts", "b.ts"],
    }),
    { state: "pending", totalReplacements: 3, filesTouched: 2, files: ["a.ts", "b.ts"] },
  );
  assert.equal(parseAstEditResult("Applied 3 replacements in 2 files.", { applied: true }).state, "applied");
  assert.equal(parseAstEditResult("Discarded: AST Edit: 1 replacement", {}).state, "discarded");
  assert.equal(parseAstEditResult("No replacements made", {}).state, "noop");
  assert.equal(parseAstEditResult("boom", {}, true).state, "error");
  assert.equal(parseAstEditResult("something else", {}), null);
});

test("collectEditResolutions maps later resolve/reject results to ast_edit calls", () => {
  const { collectEditResolutions } = loadEditReview();
  const messages = [
    {
      key: "a1",
      role: "assistant",
      content: [{ type: "toolCall", id: "edit-1", name: "ast_edit", arguments: {} }],
    },
    {
      key: "r1",
      role: "toolResult",
      toolCallId: "edit-1",
      details: { totalReplacements: 2, applied: false },
      content: [{ type: "text", text: "Staged as a proposal" }],
    },
    {
      key: "a2",
      role: "assistant",
      content: [{ type: "toolCall", id: "resolve-1", name: "resolve", arguments: { reason: "ok" } }],
    },
    {
      key: "r2",
      role: "toolResult",
      toolCallId: "resolve-1",
      details: { sourceToolName: "ast_edit", action: "apply", reason: "ok" },
      content: [{ type: "text", text: "Applied 2 replacements in 1 file." }],
    },
    {
      key: "a3",
      role: "assistant",
      content: [{ type: "toolCall", id: "edit-2", name: "ast_edit", arguments: {} }],
    },
    {
      key: "a4",
      role: "assistant",
      content: [{ type: "toolCall", id: "reject-1", name: "reject", arguments: { reason: "no" } }],
    },
    {
      key: "r3",
      role: "toolResult",
      toolCallId: "reject-1",
      details: { sourceToolName: "ast_edit", action: "discard", reason: "no" },
      content: [{ type: "text", text: "Discarded: AST Edit" }],
    },
  ];
  const map = collectEditResolutions(messages);
  assert.equal(map.get("edit-1"), "applied");
  assert.equal(map.get("edit-2"), "discarded");

  const bashMessages = [
    {
      key: "a1",
      role: "assistant",
      content: [{ type: "toolCall", id: "edit-3", name: "ast_edit", arguments: {} }],
    },
    {
      key: "a2",
      role: "assistant",
      content: [{ type: "toolCall", id: "bash-1", name: "bash", arguments: { command: 'resolve "ok"' } }],
    },
    {
      key: "r1",
      role: "toolResult",
      toolCallId: "bash-1",
      details: {
        toolCommands: [
          {
            tool: "resolve",
            mode: "execute",
            exitCode: 0,
            inner: { sourceToolName: "ast_edit", action: "apply", reason: "ok" },
          },
        ],
      },
      content: [{ type: "text", text: "Applied 1 replacement in 1 file." }],
    },
  ];
  assert.equal(collectEditResolutions(bashMessages).get("edit-3"), "applied");
});

test("parseConflictBlocks handles omp preview and standard merge markers", () => {
  const { parseConflictBlocks } = loadEditReview();
  const preview = [
    "⚠ 1 unresolved conflict detected",
    "",
    "──── #2  L10-L16 ────",
    "<<< ours",
    "const a = 1;",
    "=== base",
    "const a = 0;",
    ">>> theirs",
    "const a = 2;",
  ].join("\n");
  assert.deepEqual(parseConflictBlocks(preview), [
    { id: 2, range: "L10-L16", ours: "const a = 1;", base: "const a = 0;", theirs: "const a = 2;" },
  ]);

  const standard = [
    "<<<<<<< HEAD",
    "ours line",
    "||||||| base",
    "base line",
    "=======",
    "theirs line",
    ">>>>>>> feature",
  ].join("\n");
  assert.deepEqual(parseConflictBlocks(standard), [
    { id: 1, ours: "ours line", base: "base line", theirs: "theirs line" },
  ]);
  assert.deepEqual(parseConflictBlocks("no conflicts"), []);
});

test("parseConflictSummary and collectResolvedConflictIds", () => {
  const { parseConflictSummary, collectResolvedConflictIds } = loadEditReview();
  const summary = [
    "⚠ 2 unresolved conflicts in src/a.ts",
    "",
    "#1  L1-L5",
    "#2  L10-L14  (3-way)",
  ].join("\n");
  assert.deepEqual(parseConflictSummary(summary), [
    { id: 1, range: "L1-L5" },
    { id: 2, range: "L10-L14" },
  ]);
  assert.deepEqual(parseConflictSummary("all clear"), []);

  const messages = [
    {
      key: "a1",
      role: "assistant",
      content: [{ type: "toolCall", id: "w1", name: "write", arguments: { path: "conflict://1", content: "@ours" } }],
    },
    {
      key: "r1",
      role: "toolResult",
      toolCallId: "w1",
      content: [{ type: "text", text: "Resolved conflict #1 at line 3 in src/a.ts." }],
    },
    {
      key: "a2",
      role: "assistant",
      content: [
        {
          type: "toolCall",
          id: "w2",
          name: "write",
          arguments: { path: "conflict://*", content: "2: @theirs\n3: @ours" },
        },
      ],
    },
    {
      key: "r2",
      role: "toolResult",
      toolCallId: "w2",
      content: [{ type: "text", text: "Resolved 2 conflicts across 1 file:\n  src/a.ts: 2 conflicts" }],
    },
  ];
  const ids = collectResolvedConflictIds(messages);
  assert.deepEqual([...ids].sort(), [1, 2, 3]);
});
