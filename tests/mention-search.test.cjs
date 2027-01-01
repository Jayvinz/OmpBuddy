const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  collectMentionEntries,
  filterMentionEntries,
  invalidateMentionSearchCache,
  searchMentionFiles,
} = require("../out/debug/electron/mention-search.js");

function tempWorkspace(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-mention-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (rel, content = "") => {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf8");
  };
  write("README.md", "readme");
  write("src/App.tsx", "app");
  write("src/components/MentionMenu.tsx", "menu");
  write("docs/guide.md", "guide");
  write("node_modules/pkg/index.js", "ignored");
  write(".git/config", "ignored");
  write("dist/bundle.js", "ignored");
  return root;
}

test("collectMentionEntries returns files and folders while skipping ignored directories", async (t) => {
  const root = tempWorkspace(t);
  const scan = await collectMentionEntries(root);
  assert.equal(scan.truncated, false);
  const paths = scan.entries.map((entry) => `${entry.type}:${entry.relativePath}`).sort();
  assert.deepEqual(paths, [
    "file:README.md",
    "file:docs/guide.md",
    "file:src/App.tsx",
    "file:src/components/MentionMenu.tsx",
    "folder:docs",
    "folder:src",
    "folder:src/components",
  ]);
  const folder = scan.entries.find((entry) => entry.relativePath === "src");
  assert.equal(folder.type, "folder");
  assert.equal(folder.folderName, "src");
  const file = scan.entries.find((entry) => entry.relativePath === "src/App.tsx");
  assert.equal(file.type, "file");
  assert.equal(file.fileName, "App.tsx");
});

test("filterMentionEntries ranks names, paths and folders like a file mention search", async (t) => {
  const root = tempWorkspace(t);
  const { entries } = await collectMentionEntries(root);
  const empty = filterMentionEntries(entries, "", 100);
  assert.ok(empty.some((entry) => entry.type === "folder" && entry.relativePath === "src"));
  assert.ok(empty.some((entry) => entry.type === "file" && entry.relativePath === "README.md"));
  assert.equal(empty.filter((entry) => entry.relativePath.startsWith("node_modules")).length, 0);

  const byName = filterMentionEntries(entries, "guide", 100);
  assert.deepEqual(
    byName.map((entry) => entry.relativePath),
    ["docs/guide.md"],
  );

  const exactFolder = filterMentionEntries(entries, "src", 100);
  assert.equal(exactFolder[0].type, "folder");
  assert.equal(exactFolder[0].relativePath, "src");
  assert.ok(exactFolder.some((entry) => entry.relativePath === "src/components/MentionMenu.tsx"));

  const byPath = filterMentionEntries(entries, "components", 100);
  assert.equal(byPath[0].relativePath, "src/components");
  assert.ok(byPath.some((entry) => entry.relativePath === "src/components/MentionMenu.tsx"));
  assert.equal(filterMentionEntries(entries, "missing", 100).length, 0);
  assert.equal(filterMentionEntries(entries, "", 2).length, 2);
  assert.equal(filterMentionEntries(entries, "src", 1).length, 1);
  assert.deepEqual(
    filterMentionEntries(entries, "./src", 100).map((entry) => entry.relativePath),
    filterMentionEntries(entries, "src", 100).map((entry) => entry.relativePath),
  );
  assert.deepEqual(
    filterMentionEntries(entries, ".\\src", 100).map((entry) => entry.relativePath),
    filterMentionEntries(entries, "src", 100).map((entry) => entry.relativePath),
  );
});

test("collectMentionEntries marks truncated scans at entry and depth limits", async (t) => {
  const root = tempWorkspace(t);
  const capped = await collectMentionEntries(root, { maxEntries: 2 });
  assert.equal(capped.truncated, true);
  assert.equal(capped.entries.length, 2);

  const deepRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-mention-deep-"));
  t.after(() => fs.rmSync(deepRoot, { recursive: true, force: true }));
  fs.mkdirSync(path.join(deepRoot, "a", "b", "c"), { recursive: true });
  fs.writeFileSync(path.join(deepRoot, "a", "b", "c", "file.txt"), "x");
  const shallow = await collectMentionEntries(deepRoot, { maxDepth: 1 });
  assert.equal(shallow.truncated, true);
});

test("searchMentionFiles searches a workspace, refreshes empty queries and respects limit", async (t) => {
  const root = tempWorkspace(t);
  invalidateMentionSearchCache(root);
  const initial = await searchMentionFiles(root, "", 100);
  assert.equal(initial.truncated, false);
  assert.ok(initial.results.some((entry) => entry.relativePath === "src/components"));
  assert.ok(initial.results.some((entry) => entry.relativePath === "README.md"));

  const limited = await searchMentionFiles(root, "src", 1);
  assert.equal(limited.results.length, 1);
  assert.equal(limited.truncated, true);
  const capped = await searchMentionFiles(root, "", 2);
  assert.equal(capped.results.length, 2);
  assert.equal(capped.truncated, true);
  const exact = await searchMentionFiles(root, "", initial.results.length);
  assert.equal(exact.results.length, initial.results.length);
  assert.equal(exact.truncated, false);

  const file = path.join(root, "src", "NewFile.ts");
  fs.writeFileSync(file, "new", "utf8");
  const fresh = await searchMentionFiles(root, "", 100);
  assert.ok(fresh.results.some((entry) => entry.relativePath === "src/NewFile.ts"));
  const found = await searchMentionFiles(root, "NewFile", 100);
  assert.deepEqual(
    found.results.map((entry) => entry.relativePath),
    ["src/NewFile.ts"],
  );
  assert.deepEqual(await searchMentionFiles("", "src"), { results: [], truncated: false });

  await assert.rejects(() => searchMentionFiles(path.join(root, "missing"), "src"));
  await assert.rejects(() => searchMentionFiles(file, "src"), /not a directory/);
});
