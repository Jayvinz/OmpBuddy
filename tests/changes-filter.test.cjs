const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadTs(rel) {
  const full = path.join(__dirname, "..", rel);
  const source = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const { CHANGE_FILTER_SCOPES, pathsFromBackupEntries, filterGitChanges } = loadTs("src/lib/changesFilter.ts");
const { backupPathsForSession, clearSessionBackups } = require("../out/debug/electron/backups.js");

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-changes-"));
}

function writeManifest(ompRoot, sessionId, entries) {
  const dir = path.join(ompRoot, "backups", sessionId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "manifest.jsonl"),
    entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n",
    "utf8",
  );
  return dir;
}

function backupEntry(overrides) {
  return {
    type: "backup",
    id: "1",
    ts: 1000,
    turn: 1,
    round: 1,
    toolName: "write",
    relPath: "a.txt",
    existed: true,
    size: 2,
    ...overrides,
  };
}

function gitFile(filePath) {
  return {
    path: filePath,
    status: "modified",
    statusText: "M",
    staged: false,
    unstaged: true,
    untracked: false,
    additions: 1,
    deletions: 1,
  };
}

test("CHANGE_FILTER_SCOPES exposes all/session/lastTurn with filterable metadata", () => {
  assert.deepEqual(
    CHANGE_FILTER_SCOPES.map((item) => [item.value, item.filterable]),
    [
      ["all", false],
      ["session", true],
      ["lastTurn", true],
    ],
  );
});

test("pathsFromBackupEntries keeps first occurrence order and dedupes", () => {
  const entries = [
    { relPath: "a.txt", round: 1, existed: true },
    { relPath: "b.txt", round: 1, existed: false },
    { relPath: "a.txt", round: 2, existed: true },
    { relPath: "c.txt", round: 2, existed: true },
  ];
  assert.deepEqual(pathsFromBackupEntries(entries, "session"), ["a.txt", "b.txt", "c.txt"]);
  assert.deepEqual(pathsFromBackupEntries(entries, "lastTurn"), ["a.txt", "c.txt"]);
});

test("pathsFromBackupEntries lastTurn ignores entries without round and returns [] without rounds", () => {
  const oldEntries = [
    { relPath: "a.txt", existed: true },
    { relPath: "b.txt", round: undefined, existed: false },
  ];
  assert.deepEqual(pathsFromBackupEntries(oldEntries, "lastTurn"), []);
  assert.deepEqual(pathsFromBackupEntries(oldEntries, "session"), ["a.txt", "b.txt"]);

  const mixed = [{ relPath: "old.txt" }, { relPath: "new.txt", round: 2 }, { relPath: "mid.txt", round: 1 }];
  assert.deepEqual(pathsFromBackupEntries(mixed, "lastTurn"), ["new.txt"]);
});

test("filterGitChanges matches exact paths, normalizes separators and handles Windows case", () => {
  const files = [gitFile("src/a.txt"), gitFile("src/ab.txt"), gitFile("src/b.txt")];
  assert.deepEqual(filterGitChanges(files, ["src/a.txt"]).map((file) => file.path), ["src/a.txt"]);
  assert.deepEqual(filterGitChanges(files, ["src\\a.txt"]).map((file) => file.path), ["src/a.txt"]);
  assert.deepEqual(filterGitChanges(files, ["src"]), []);
  assert.deepEqual(filterGitChanges(files, []), []);

  assert.deepEqual(filterGitChanges([gitFile("Src/A.TXT")], ["src/a.txt"], "linux"), []);
  assert.deepEqual(filterGitChanges([gitFile("Src/A.TXT")], ["src/a.txt"], "win32").map((file) => file.path), ["Src/A.TXT"]);
  assert.deepEqual(filterGitChanges([gitFile("src/a.txt")], ["SRC\\A.TXT"], "win32").map((file) => file.path), ["src/a.txt"]);
});

test("backupPathsForSession reads manifest order, counts new files and pruned entries, and computes lastTurn", () => {
  const ompRoot = tempRoot();
  writeManifest(ompRoot, "sess-1", [
    backupEntry({ id: "1", ts: 1000, round: 1, turn: 1, relPath: "a.txt", existed: false }),
    backupEntry({ id: "2", ts: 2000, round: 2, turn: 2, toolName: "edit", relPath: "a.txt" }),
    backupEntry({ id: "3", ts: 3000, round: 2, turn: 3, relPath: "b.txt" }),
    backupEntry({ id: "4", ts: 4000, round: 2, turn: 4, relPath: "a.txt" }),
    { type: "prune", ids: ["3"] },
  ]);

  assert.deepEqual(backupPathsForSession(ompRoot, "sess-1", "session"), ["a.txt", "b.txt"]);
  assert.deepEqual(backupPathsForSession(ompRoot, "sess-1", "lastTurn"), ["a.txt", "b.txt"]);

  writeManifest(ompRoot, "sess-old", [backupEntry({ id: "5", relPath: "old.txt", round: undefined })]);
  assert.deepEqual(backupPathsForSession(ompRoot, "sess-old", "lastTurn"), []);

  assert.deepEqual(backupPathsForSession(ompRoot, "missing-session", "session"), []);
  assert.throws(() => backupPathsForSession(ompRoot, "../escape", "session"));
  assert.throws(() => backupPathsForSession(ompRoot, "sess-1", "bogus"));

  clearSessionBackups(ompRoot, "sess-1");
  assert.deepEqual(backupPathsForSession(ompRoot, "sess-1", "session"), []);
});
