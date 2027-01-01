const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadTs(relativePath) {
  const source = fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${relativePath} should not require runtime modules`);
  });
  return module.exports;
}

const {
  applyMention,
  createFileMentionSource,
  getMentionTrigger,
  groupMentionItems,
  highlightMentionRanges,
  mapFileMentionEntries,
  mapFileMentionEntry,
  withFileGroup,
} = loadTs("src/lib/fileMentions.ts");

test("getMentionTrigger detects an @ token at the caret and respects token boundaries", () => {
  assert.deepEqual(getMentionTrigger("@", 1), { start: 0, query: "" });
  assert.deepEqual(getMentionTrigger("please @src/foo", 15), { start: 7, query: "src/foo" });
  assert.deepEqual(getMentionTrigger("你好@文件", 5), { start: 2, query: "文件" });
  assert.equal(getMentionTrigger("hello @src/foo", 11), null);
  assert.deepEqual(getMentionTrigger("hello @src foo", 10), { start: 6, query: "src" });
  assert.equal(getMentionTrigger("hello @src foo", 11), null);
  assert.equal(getMentionTrigger("@", 0), null);
  assert.equal(getMentionTrigger("no mention", 4), null);
  assert.deepEqual(getMentionTrigger("@a@b", 4), { start: 2, query: "b" });
  assert.equal(getMentionTrigger(`@${"a".repeat(513)}`, 514), null);
  assert.deepEqual(getMentionTrigger("see \u200b@src", 9), { start: 5, query: "src" });
});

test("mapFileMentionEntry mirrors WorkBuddy file and folder suggestions", () => {
  assert.deepEqual(mapFileMentionEntry({ type: "file", relativePath: "src/App.tsx", fileName: "App.tsx" }), {
    id: "src/App.tsx",
    type: "file",
    label: "App.tsx",
    relativePath: "src/App.tsx",
    description: "src/",
  });
  assert.deepEqual(
    mapFileMentionEntry({ type: "folder", relativePath: "src/components", folderName: "components" }),
    {
      id: "src/components",
      type: "folder",
      label: "components",
      relativePath: "src/components",
      description: "src/",
    },
  );
  assert.equal(mapFileMentionEntry({ type: "file", relativePath: "README.md", fileName: "README.md" }).description, undefined);
  assert.equal(mapFileMentionEntry({ type: "file", relativePath: "src/empty.ts" }), null);
  assert.deepEqual(
    mapFileMentionEntries([
      { type: "file", relativePath: "src/app.ts", fileName: "app.ts" },
      { type: "file", relativePath: "src/app.ts", fileName: "app.ts" },
      { type: "folder", relativePath: "src/app.ts", folderName: "app.ts" },
    ]).map((item) => `${item.type}:${item.id}`),
    ["file:src/app.ts", "folder:src/app.ts"],
  );
});

test("groupMentionItems groups one file source and labels the count", () => {
  const fileItems = withFileGroup(
    [1, 2, 3, 4, 5, 6].map((n) => ({
      id: `f${n}`,
      type: "file",
      label: `f${n}`,
      relativePath: `f${n}`,
    })),
    "分组中的文件",
  );
  assert.equal(fileItems[0].group.label, "分组中的文件 (6)");
  const groups = groupMentionItems(fileItems);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].groupLabel, "分组中的文件 (6)");
  assert.equal(groups[0].items.length, 6);
  assert.deepEqual(groupMentionItems([]), []);
});

test("applyMention replaces the active token and keeps omp auto-read syntax valid", () => {
  assert.deepEqual(applyMention("@sr", 0, 3, "src/app.ts"), { value: "@src/app.ts ", caret: 12 });
  assert.deepEqual(applyMention("see @fo here", 4, 7, "src/foo.ts"), {
    value: "see @src/foo.ts here",
    caret: 16,
  });
  assert.deepEqual(applyMention("see @fo", 4, 7, "src\\foo.ts"), {
    value: "see @src/foo.ts ",
    caret: 16,
  });
  assert.deepEqual(applyMention("@my", 0, 3, "docs/my file.md"), {
    value: '@"docs/my file.md" ',
    caret: 19,
  });
  assert.deepEqual(applyMention("@at", 0, 3, "assets/a@2x.png"), {
    value: '@"assets/a@2x.png" ',
    caret: 19,
  });
  assert.deepEqual(applyMention("hello@sr", 5, 8, "src/app.ts"), {
    value: "hello @src/app.ts ",
    caret: 18,
  });
  assert.deepEqual(applyMention("@dir", 0, 4, "src/components"), {
    value: "@src/components ",
    caret: 16,
  });
  assert.deepEqual(applyMention("@re", 0, 3, "../README.md"), {
    value: "@../README.md ",
    caret: 14,
  });
});

test("highlightMentionRanges marks every case-insensitive match", () => {
  assert.deepEqual(highlightMentionRanges("App.tsx", "app"), [[0, 3]]);
  assert.deepEqual(highlightMentionRanges("src/App/App.tsx", "app"), [
    [4, 7],
    [8, 11],
  ]);
  assert.deepEqual(highlightMentionRanges("App.tsx", " "), []);
});

test("createFileMentionSource groups, caches complete searches and narrows cached results", async () => {
  const calls = [];
  const source = createFileMentionSource({
    search: async (query, limit) => {
      calls.push({ query, limit });
      return {
        truncated: false,
        results: [
          { type: "folder", relativePath: "src/app", folderName: "app" },
          { type: "file", relativePath: "src/apple.ts", fileName: "apple.ts" },
        ],
      };
    },
    groupTitle: () => "分组中的文件",
  });
  const first = await source.fetchSuggestions({ text: "@app" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].query, "app");
  assert.equal(calls[0].limit, 100);
  assert.equal(first.complete, true);
  assert.equal(first.failed, false);
  assert.equal(first.incomplete, false);
  assert.equal(first.suggestions[0].group.label, "分组中的文件 (2)");
  assert.equal(first.suggestions[0].type, "folder");

  const same = await source.fetchSuggestions({ text: "@app" });
  assert.equal(calls.length, 1);
  assert.equal(same.suggestions.length, 2);

  const narrowed = await source.fetchSuggestions({ text: "@appl" });
  assert.equal(calls.length, 1);
  assert.deepEqual(
    narrowed.suggestions.map((item) => item.label),
    ["apple.ts"],
  );
  assert.equal(narrowed.suggestions[0].group.label, "分组中的文件 (1)");

  const noNarrow = await source.fetchSuggestions({ text: "@apx" });
  assert.equal(calls.length, 2);

  source.beginTrigger();
  await source.fetchSuggestions({ text: "@app" });
  assert.equal(calls.length, 3);
  assert.equal(noNarrow.suggestions.length, 2);
});

test("createFileMentionSource reports failure and incomplete searches without caching them", async () => {
  let mode = "failed";
  let calls = 0;
  const source = createFileMentionSource({
    search: async () => {
      calls += 1;
      if (mode === "failed") throw new Error("boom");
      if (mode === "truncated") {
        return {
          truncated: true,
          results: [{ type: "file", relativePath: "src/a.ts", fileName: "a.ts" }],
        };
      }
      return {
        truncated: false,
        results: Array.from({ length: 100 }, (_, index) => ({
          type: "file",
          relativePath: `src/f${index}.ts`,
          fileName: `f${index}.ts`,
        })),
      };
    },
    groupTitle: () => "分组中的文件",
  });
  const failed = await source.fetchSuggestions({ text: "@x" });
  assert.equal(failed.failed, true);
  assert.equal(failed.suggestions.length, 0);

  mode = "truncated";
  const incomplete = await source.fetchSuggestions({ text: "@y" });
  assert.equal(incomplete.incomplete, true);
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.suggestions[0].group.label, "分组中的文件 (1)");
  await source.fetchSuggestions({ text: "@y" });
  assert.equal(calls, 3);

  mode = "full";
  const full = await source.fetchSuggestions({ text: "@z" });
  assert.equal(full.incomplete, false);
  assert.equal(full.complete, false);
  assert.equal(full.suggestions.length, 100);
});

test("createFileMentionSource waits for an in-flight search and reuses its cache", async () => {
  const { promise: gate, resolve } = Promise.withResolvers();
  let calls = 0;
  const source = createFileMentionSource({
    timeoutMs: 500,
    search: async (query) => {
      calls += 1;
      if (query === "aa") {
        await gate;
        return {
          truncated: false,
          results: [{ type: "file", relativePath: "src/aab.ts", fileName: "aab.ts" }],
        };
      }
      return { truncated: false, results: [] };
    },
    groupTitle: () => "分组中的文件",
  });
  const first = source.fetchSuggestions({ text: "@aa" });
  const second = source.fetchSuggestions({ text: "@aab" });
  resolve();
  const [one, two] = await Promise.all([first, second]);
  assert.equal(calls, 1);
  assert.equal(one.suggestions.length, 1);
  assert.equal(two.suggestions.length, 1);
  assert.equal(two.suggestions[0].label, "aab.ts");
});
