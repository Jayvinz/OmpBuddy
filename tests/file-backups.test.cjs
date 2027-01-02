const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const {
  DEFAULT_BACKUP_EXCLUDES,
  DEFAULT_BACKUP_MAX_FILE_BYTES,
  DEFAULT_BACKUP_MAX_SESSION_BYTES,
  backupConfigPath,
  backupStats,
  clearSessionBackups,
  isValidSessionId,
  listBackupEntries,
  normalizeBackupSettings,
  normalizeRelPath,
  parseManifest,
  readBackupConfig,
  readBackupContent,
  readSessionBackups,
  restoreBackup,
  writeBackupConfig,
} = require("../out/debug/electron/backups.js");
const {
  normalizeSettings,
  validateSettingsInputDetailed,
} = require("../out/debug/electron/store.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

function makeSession(ompRoot, sessionId, entries, files = {}) {
  const dir = path.join(ompRoot, "backups", sessionId);
  fs.mkdirSync(path.join(dir, "files"), { recursive: true });
  if (Object.keys(files).length > 0) {
    for (const [id, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(dir, "files", id), content);
    }
  }
  fs.writeFileSync(
    path.join(dir, "manifest.jsonl"),
    entries.map((entry) => (typeof entry === "string" ? entry : JSON.stringify(entry))).join("\n") + "\n",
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
    sha256: crypto.createHash("sha256").update("v1").digest("hex"),
    file: "files/1",
    ...overrides,
  };
}

test("parseManifest skips bad lines and merges prune ids", () => {
  const manifest = [
    JSON.stringify(backupEntry({ id: "1" })),
    "",
    "{not json",
    JSON.stringify({ type: "skip", reason: "too-large", relPath: "big.bin" }),
    JSON.stringify(backupEntry({ id: "2", ts: 2000, relPath: "b.txt" })),
    JSON.stringify(backupEntry({ id: "bad id!", relPath: "x.txt" })),
    JSON.stringify(backupEntry({ id: "3", relPath: "../escape.txt" })),
    JSON.stringify({ type: "prune", ids: ["1", "2", "not valid id"] }),
    JSON.stringify(backupEntry({ id: "4", ts: 3000 })),
  ].join("\n");
  const parsed = parseManifest(manifest);
  assert.deepEqual(parsed.entries.map((entry) => entry.id), ["1", "2", "4"]);
  assert.deepEqual([...parsed.prunedIds].sort(), ["1", "2"]);
  assert.equal(parsed.entries[0].relPath, "a.txt");
  assert.equal(parsed.entries[0].turn, 1);
  assert.equal(parsed.entries[0].round, 1);
  assert.deepEqual(parseManifest("").entries, []);
  assert.equal(parseManifest("").prunedIds.size, 0);
});

test("listBackupEntries sorts newest first, marks pruned and rejects invalid entries", () => {
  const entries = [
    backupEntry({ id: "old", ts: 100 }),
    backupEntry({ id: "new", ts: 300 }),
    backupEntry({ id: "mid", ts: 200 }),
    { ...backupEntry({ id: "bad" }), relPath: "../outside" },
    { ...backupEntry({ id: "bad2" }), existed: "yes" },
    { ...backupEntry({ id: "bad3" }), toolName: "" },
  ];
  const listed = listBackupEntries(entries, new Set(["mid", "old"]));
  assert.deepEqual(listed.map((entry) => entry.id), ["new", "mid", "old"]);
  assert.deepEqual(listed.map((entry) => entry.pruned), [false, true, true]);
  assert.equal(new Set(listed.map((entry) => entry.id)).size, 3);
});

test("normalizeRelPath and isValidSessionId reject escapes and invalid ids", () => {
  assert.equal(normalizeRelPath("src\\a.ts"), "src/a.ts");
  assert.equal(normalizeRelPath("./src//a.ts"), "src/a.ts");
  assert.equal(normalizeRelPath(""), null);
  assert.equal(normalizeRelPath("../a.txt"), null);
  assert.equal(normalizeRelPath("src/../../a.txt"), null);
  assert.equal(normalizeRelPath("/etc/passwd"), null);
  assert.equal(normalizeRelPath("C:\\Windows\\win.ini"), null);
  assert.equal(normalizeRelPath("\\\\server\\share\\a.txt"), null);
  assert.equal(normalizeRelPath("a\0b"), null);
  assert.equal(isValidSessionId("session_1-abc"), true);
  assert.equal(isValidSessionId("../escape"), false);
  assert.equal(isValidSessionId("a/b"), false);
  assert.equal(isValidSessionId(""), false);
  assert.equal(isValidSessionId("x".repeat(81)), false);
});

test("restoreBackup overwrites existing files, creates parent dirs and deletes new files", () => {
  const ompRoot = tempDir("omp");
  const workspace = tempDir("ws");
  fs.writeFileSync(path.join(workspace, "a.txt"), "v3");
  fs.writeFileSync(path.join(workspace, "new.txt"), "created");
  makeSession(
    ompRoot,
    "sess-1",
    [
      backupEntry({ id: "1", ts: 100, relPath: "a.txt", existed: true, size: 2, file: "files/1" }),
      backupEntry({ id: "2", ts: 200, relPath: "nested/deep/c.txt", existed: true, size: 2, file: "files/2" }),
      backupEntry({ id: "3", ts: 300, relPath: "new.txt", existed: false, size: 0, file: undefined }),
    ],
    { "1": "v1", "2": "c1" },
  );

  const overwritten = restoreBackup(workspace, ompRoot, "sess-1", "1");
  assert.deepEqual(overwritten, { relPath: "a.txt", deleted: false });
  assert.equal(fs.readFileSync(path.join(workspace, "a.txt"), "utf8"), "v1");

  const created = restoreBackup(workspace, ompRoot, "sess-1", "2");
  assert.deepEqual(created, { relPath: "nested/deep/c.txt", deleted: false });
  assert.equal(fs.readFileSync(path.join(workspace, "nested", "deep", "c.txt"), "utf8"), "c1");

  const deleted = restoreBackup(workspace, ompRoot, "sess-1", "3");
  assert.deepEqual(deleted, { relPath: "new.txt", deleted: true });
  assert.equal(fs.existsSync(path.join(workspace, "new.txt")), false);

  // restoring a deleted entry again is a no-op
  const again = restoreBackup(workspace, ompRoot, "sess-1", "3");
  assert.deepEqual(again, { relPath: "new.txt", deleted: false });
});

test("restoreBackup rejects traversal entries and does not touch outside files", () => {
  const ompRoot = tempDir("omp");
  const workspace = tempDir("ws");
  const outside = path.join(path.dirname(workspace), `outside-${path.basename(workspace)}.txt`);
  fs.writeFileSync(outside, "safe");
  makeSession(
    ompRoot,
    "sess-evil",
    [
      backupEntry({ id: "1", relPath: "../outside.txt", file: "files/1" }),
      backupEntry({ id: "2", relPath: outside, file: "files/2" }),
    ],
    { "1": "pwn", "2": "pwn" },
  );
  assert.deepEqual(readSessionBackups(ompRoot, "sess-evil"), []);
  assert.throws(() => restoreBackup(workspace, ompRoot, "sess-evil", "1"), /备份不存在/);
  assert.throws(() => restoreBackup(workspace, ompRoot, "sess-evil", "2"), /备份不存在/);
  assert.equal(fs.readFileSync(outside, "utf8"), "safe");
  assert.throws(() => readSessionBackups(ompRoot, "../escape"), /无效的会话 ID/);
});

test("readBackupContent returns diff text, binary and too-large metadata", () => {
  const ompRoot = tempDir("omp");
  const workspace = tempDir("ws");
  fs.writeFileSync(path.join(workspace, "a.txt"), "current");
  fs.writeFileSync(path.join(workspace, "bin.dat"), Buffer.from([0, 1, 2, 3]));
  makeSession(
    ompRoot,
    "sess-1",
    [
      backupEntry({ id: "1", relPath: "a.txt", existed: true, size: 3, file: "files/1" }),
      backupEntry({ id: "2", relPath: "bin.dat", existed: true, size: 2, file: "files/2" }),
      backupEntry({ id: "3", relPath: "big.txt", existed: true, size: 10, file: "files/3" }),
    ],
    { "1": "old", "2": Buffer.from([0, 9, 8]), "3": "0123456789" },
  );
  const text = readBackupContent(ompRoot, "sess-1", "1", 1024, workspace);
  assert.equal(text.backupText, "old");
  assert.equal(text.currentText, "current");
  assert.equal(text.binary, undefined);
  assert.equal(text.tooLarge, undefined);

  const binary = readBackupContent(ompRoot, "sess-1", "2", 1024, workspace);
  assert.equal(binary.binary, true);
  assert.equal(binary.backupText, undefined);

  const tooLarge = readBackupContent(ompRoot, "sess-1", "3", 5, workspace);
  assert.equal(tooLarge.tooLarge, true);
  const bounded = readBackupContent(ompRoot, "sess-1", "1", 2, workspace);
  assert.equal(bounded.tooLarge, true);

  fs.writeFileSync(
    path.join(ompRoot, "backups", "sess-1", "manifest.jsonl"),
    [backupEntry({ id: "1", relPath: "a.txt" }), backupEntry({ id: "4", relPath: "c.txt" })].map((e) => JSON.stringify(e)).join("\n") + "\n" +
      JSON.stringify({ type: "prune", ids: ["4"] }) + "\n",
  );
  assert.throws(() => readBackupContent(ompRoot, "sess-1", "4", 1024, workspace), /备份已清理/);
});

test("backup config round-trips defaults and custom limits", () => {
  const ompRoot = tempDir("omp");
  assert.deepEqual(readBackupConfig(ompRoot), {
    maxFileBytes: DEFAULT_BACKUP_MAX_FILE_BYTES,
    maxSessionBytes: DEFAULT_BACKUP_MAX_SESSION_BYTES,
    excludes: DEFAULT_BACKUP_EXCLUDES,
  });
  const written = writeBackupConfig(ompRoot, {
    maxFileBytes: 1024,
    maxSessionBytes: 2048,
    excludes: ["**/dist/**"],
  });
  assert.equal(written.maxFileBytes, 1024);
  assert.equal(fs.existsSync(backupConfigPath(ompRoot)), true);
  assert.deepEqual(readBackupConfig(ompRoot), {
    maxFileBytes: 1024,
    maxSessionBytes: 2048,
    excludes: ["**/dist/**"],
  });
  assert.deepEqual(normalizeBackupSettings({ maxFileBytes: -1, excludes: ["", "x"] }).excludes, ["x"]);
});

test("clearSessionBackups and backupStats track session storage", () => {
  const ompRoot = tempDir("omp");
  const workspace = tempDir("ws");
  makeSession(ompRoot, "sess-a", [backupEntry({ id: "1", relPath: "a.txt", file: "files/1" })], { "1": "hello" });
  makeSession(ompRoot, "sess-b", [backupEntry({ id: "2", relPath: "b.txt", file: "files/2" })], { "2": "world!" });
  let stats = backupStats(ompRoot);
  assert.equal(stats.sessions.length, 2);
  assert.equal(stats.sessions.reduce((sum, item) => sum + item.files, 0), 2);
  assert.equal(stats.totalBytes, 11);

  clearSessionBackups(ompRoot, "sess-a");
  assert.equal(fs.existsSync(path.join(ompRoot, "backups", "sess-a")), false);
  assert.equal(backupStats(ompRoot).sessions.length, 1);

  writeBackupConfig(ompRoot, undefined);
  clearSessionBackups(ompRoot);
  stats = backupStats(ompRoot);
  assert.deepEqual(stats, { sessions: [], totalBytes: 0 });
  assert.equal(fs.existsSync(backupConfigPath(ompRoot)), true);

  assert.throws(() => restoreBackup(workspace, ompRoot, "sess-b", "2"), /备份不存在/);
});

test("clearSessionBackups continues past locked sessions and returns errors", () => {
  const ompRoot = tempDir("omp");
  makeSession(ompRoot, "sess-a", [backupEntry({ id: "1", relPath: "a.txt", file: "files/1" })], { "1": "hello" });
  makeSession(ompRoot, "sess-b", [backupEntry({ id: "2", relPath: "b.txt", file: "files/2" })], { "2": "world!" });
  const locked = path.join(ompRoot, "backups", "sess-a");
  const originalRm = fs.rmSync;
  fs.rmSync = (target, options) => {
    if (target === locked) {
      const err = new Error("EBUSY: resource busy or locked");
      err.code = "EBUSY";
      throw err;
    }
    return originalRm(target, options);
  };
  try {
    const errors = clearSessionBackups(ompRoot);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /EBUSY/);
    assert.equal(fs.existsSync(locked), true);
    assert.equal(fs.existsSync(path.join(ompRoot, "backups", "sess-b")), false);
  } finally {
    fs.rmSync = originalRm;
  }
});

test("normalizeSettings fills backup defaults and validation rejects invalid backups", () => {
  const settings = normalizeSettings({});
  assert.deepEqual(settings.backup, {
    maxFileBytes: DEFAULT_BACKUP_MAX_FILE_BYTES,
    maxSessionBytes: DEFAULT_BACKUP_MAX_SESSION_BYTES,
    excludes: DEFAULT_BACKUP_EXCLUDES,
  });
  assert.equal(validateSettingsInputDetailed({ backup: { maxFileBytes: 0 } }).errors.length, 1);
  assert.equal(validateSettingsInputDetailed({ backup: { maxFileBytes: 100 * 1024 * 1024 + 1 } }).errors.length, 1);
  assert.equal(validateSettingsInputDetailed({ backup: { maxSessionBytes: 500 * 1024 * 1024 + 1 } }).errors.length, 1);
  assert.deepEqual(validateSettingsInputDetailed({ backup: { maxSessionBytes: 200 * 1024 * 1024 } }).errors, []);
  assert.equal(validateSettingsInputDetailed({ backup: { maxFileBytes: 1.5 } }).errors.length, 1);
  assert.ok(validateSettingsInputDetailed({ backup: { excludes: ["ok", ""] } }).errors.length >= 1);
  assert.ok(validateSettingsInputDetailed({ backup: { excludes: "nope" } }).errors.length >= 1);
  assert.ok(validateSettingsInputDetailed({ backup: { excludes: Array(101).fill("x") } }).errors.length >= 1);
  assert.deepEqual(
    validateSettingsInputDetailed({
      backup: { maxFileBytes: 1024, maxSessionBytes: 2048, excludes: [] },
    }).errors,
    [],
  );
  const normalized = normalizeSettings({
    backup: { maxFileBytes: 1024, maxSessionBytes: 4096, excludes: ["**/dist/**"] },
  });
  assert.deepEqual(normalized.backup, {
    maxFileBytes: 1024,
    maxSessionBytes: 4096,
    excludes: ["**/dist/**"],
  });
});

function loadRendererModule(rel) {
  const abs = path.join(__dirname, "..", rel);
  const source = fs.readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

test("renderer fileVersions helpers build diffs and filter entries", () => {
  const renderer = loadRendererModule("src/lib/fileVersions.ts");
  const files = renderer.buildBackupDiff("a.txt", "v1\n", "v2\n");
  assert.equal(files.length, 1);
  assert.equal(files[0].oldPath, "a.txt");
  assert.equal(files[0].hunks.length, 1);
  const types = files[0].hunks[0].lines.map((line) => `${line.type}:${line.text}`);
  assert.ok(types.includes("del:v1"));
  assert.ok(types.includes("add:v2"));

  const created = renderer.buildBackupDiff("new.txt", "", "hello\nworld\n");
  const createdLines = created[0].hunks[0].lines;
  assert.deepEqual(createdLines.map((line) => line.type), ["add", "add"]);
  assert.equal(renderer.buildBackupDiff("same.txt", "a\n", "a\n")[0].hunks.length, 0);

  const entries = [
    { id: "1", relPath: "a.txt", pruned: false },
    { id: "2", relPath: "b.txt", pruned: false },
  ];
  assert.deepEqual(renderer.filterBackupEntries(entries, "a.txt").map((entry) => entry.id), ["1"]);
  assert.equal(renderer.filterBackupEntries(entries, "").length, 2);
  assert.equal(renderer.formatBackupBytes(2048), "2.0 KB");
  assert.equal(renderer.formatBackupBytes(2 * 1024 * 1024), "2.0 MB");
  assert.match(renderer.formatBackupTime(0), /^\d{2}:\d{2}:\d{2}$/);
});
