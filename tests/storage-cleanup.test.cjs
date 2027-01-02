const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { backupsRootDir } = require("../out/debug/electron/backups.js");
const {
  LOG_MAX_AGE_DAYS,
  MODEL_BACKUP_KEEP,
  clearStorageItem,
  collectStorageUsage,
  formatBytes,
  selectOldFiles,
  selectStaleModelBackups,
  storagePaths,
  summarizeUsage,
} = require("../out/debug/electron/storage.js");

const DAY_MS = 86400000;

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

function setMtime(file, ms) {
  const date = new Date(ms);
  fs.utimesSync(file, date, date);
}

function writeFile(file, content, mtimeMs) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  if (mtimeMs !== undefined) setMtime(file, mtimeMs);
}

function treeBytes(root) {
  let total = 0;
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile()) total += fs.lstatSync(full).size;
    }
  }
  return total;
}

function cleanup(...dirs) {
  for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
}

function createFixture() {
  const root = tempDir("storage-home");
  const crashDumps = tempDir("storage-dumps");
  const paths = storagePaths(root);
  const now = Date.now();
  const old = now - 8 * DAY_MS;

  writeFile(path.join(paths.logsDir, "kernel.log.1"), "old-log-entry", old);
  writeFile(path.join(paths.logsDir, "kernel.log"), "current", now);
  fs.mkdirSync(path.join(paths.logsDir, "old-dir"), { recursive: true });
  setMtime(path.join(paths.logsDir, "old-dir"), old);

  const modelTimes = [now - 500000, now - 400000, now - 300000, now - 200000, now - 100000];
  const modelSizes = [10, 20, 30, 40, 50];
  modelTimes.forEach((ms, index) => {
    writeFile(path.join(paths.modelBackupsDir, `models-snap-${index + 1}.json`), "x".repeat(modelSizes[index]), ms);
  });
  writeFile(path.join(paths.modelBackupsDir, "last-good.json"), "inner-last-good", old);
  writeFile(path.join(root, "last-good.json"), "root-last-good", old);
  writeFile(path.join(root, "settings.json"), "{\"theme\":\"dark\"}", old);
  writeFile(path.join(paths.ompRoot, "agent", "models.yml"), "providers: {}", old);

  const backupRoot = backupsRootDir(paths.ompRoot);
  writeFile(path.join(backupRoot, "config.json"), "{\"version\":1}", old);
  writeFile(path.join(backupRoot, "sess-1", "manifest.jsonl"), "{\"type\":\"backup\"}\n", old);
  writeFile(path.join(backupRoot, "sess-1", "files", "1"), "backup-content", old);

  writeFile(path.join(crashDumps, "old.dmp"), "old-dump", old);
  writeFile(path.join(crashDumps, "new.dmp"), "new-dump", now);
  writeFile(path.join(crashDumps, "old.txt"), "not-a-dump", old);

  return { root, crashDumps, paths, now, old, backupRoot };
}

test("selectOldFiles keeps only regular files strictly older than the cutoff", () => {
  const now = 1000000000000;
  const boundary = now - 7 * DAY_MS;
  const entries = [
    { name: "boundary", mtimeMs: boundary, isFile: true },
    { name: "older", mtimeMs: boundary - 1, isFile: true },
    { name: "newer", mtimeMs: boundary + 1, isFile: true },
    { name: "old-dir", mtimeMs: boundary - 10 * DAY_MS, isFile: false },
  ];
  assert.deepEqual(
    selectOldFiles(entries, now, 7).map((entry) => entry.name),
    ["older"],
  );
  assert.equal(LOG_MAX_AGE_DAYS, 7);
});

test("selectStaleModelBackups keeps last-good.json and the newest 3 names", () => {
  const names = [
    "models-2026-01-01T00-00-00-000Z-aaaa.json",
    "models-2026-01-05T00-00-00-000Z-aaaa.json",
    "models-2026-01-02T00-00-00-000Z-aaaa.json",
    "models-2026-01-04T00-00-00-000Z-aaaa.json",
    "models-2026-01-03T00-00-00-000Z-aaaa.json",
    "last-good.json",
  ];
  assert.deepEqual(
    selectStaleModelBackups(names).sort(),
    [
      "models-2026-01-01T00-00-00-000Z-aaaa.json",
      "models-2026-01-02T00-00-00-000Z-aaaa.json",
    ],
  );
  assert.equal(MODEL_BACKUP_KEEP, 3);
  assert.deepEqual(selectStaleModelBackups(names.slice(1, 4)), []);
  assert.deepEqual(selectStaleModelBackups(["last-good.json"]), []);
  assert.deepEqual(selectStaleModelBackups([]), []);
});

test("selectStaleModelBackups orders entries by mtime or savedAt, not filename", () => {
  const entries = [
    { name: "z-newest.json", mtimeMs: 5000 },
    { name: "a-oldest.json", mtimeMs: 1000 },
    { name: "m-middle.json", mtimeMs: 3000 },
    { name: "b-second-newest.json", mtimeMs: 4000 },
    { name: "c-second-oldest.json", mtimeMs: 2000 },
    { name: "last-good.json", mtimeMs: 9999 },
  ];
  assert.deepEqual(
    selectStaleModelBackups(entries, 3).map((entry) => entry.name).sort(),
    ["a-oldest.json", "c-second-oldest.json"],
  );
  const savedAtEntries = [
    { name: "z.json", savedAt: "2027-01-05T00:00:00.000Z" },
    { name: "a.json", savedAt: "2027-01-01T00:00:00.000Z" },
    { name: "m.json", savedAt: "2027-01-03T00:00:00.000Z" },
    { name: "b.json", savedAt: "2027-01-04T00:00:00.000Z" },
    { name: "c.json", savedAt: "2027-01-02T00:00:00.000Z" },
  ];
  assert.deepEqual(
    selectStaleModelBackups(savedAtEntries, 3).map((entry) => entry.name).sort(),
    ["a.json", "c.json"],
  );
  assert.deepEqual(
    selectStaleModelBackups(savedAtEntries, 0).map((entry) => entry.name).sort(),
    ["a.json", "b.json", "c.json", "m.json", "z.json"],
  );
});

test("formatBytes and summarizeUsage match UI size formatting", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(1023), "1023 B");
  assert.equal(formatBytes(1024), "1.0 KB");
  assert.equal(formatBytes(1024 * 1024), "1.0 MB");
  assert.equal(formatBytes(-5), "0 B");
  assert.deepEqual(summarizeUsage([{ files: 1, bytes: 10 }, { files: 2, bytes: 20 }]), { files: 3, bytes: 30 });
});

test("collectStorageUsage reports stale logs, backups, model snapshots, crash dumps and total", () => {
  const fx = createFixture();
  try {
    const usage = collectStorageUsage(fx.paths, fx.crashDumps);
    assert.deepEqual(usage.items.map((item) => item.id), ["logs", "file-backups", "model-backups", "crash-dumps"]);
    const byId = Object.fromEntries(usage.items.map((item) => [item.id, item]));

    assert.equal(byId.logs.files, 1);
    assert.equal(byId.logs.bytes, "old-log-entry".length);
    assert.equal(byId.logs.confirm, false);
    assert.equal(byId.logs.path, fx.paths.logsDir);
    assert.ok(Math.abs(byId.logs.oldestMs - fx.old) < 5000);
    assert.equal(byId.logs.label, "旧日志");

    assert.equal(byId["file-backups"].sessions, 1);
    assert.equal(byId["file-backups"].files, 2);
    assert.equal(byId["file-backups"].bytes, "{\"type\":\"backup\"}\n".length + "backup-content".length);
    assert.equal(byId["file-backups"].confirm, true);
    assert.equal(byId["file-backups"].path, fx.backupRoot);

    assert.equal(byId["model-backups"].files, 2);
    assert.equal(byId["model-backups"].bytes, 30);
    assert.equal(byId["model-backups"].confirm, false);
    assert.ok(Math.abs(byId["model-backups"].oldestMs - (fx.now - 500000)) < 5000);

    assert.equal(byId["crash-dumps"].files, 1);
    assert.equal(byId["crash-dumps"].bytes, "old-dump".length);
    assert.equal(byId["crash-dumps"].confirm, false);
    assert.equal(byId["crash-dumps"].path, fx.crashDumps);

    const itemSum = usage.items.reduce((sum, item) => sum + item.bytes, 0);
    assert.equal(usage.totalBytes, Math.max(treeBytes(fx.root), itemSum));
  } finally {
    cleanup(fx.root, fx.crashDumps);
  }
});

test("clearStorageItem deletes only stale logs and crash dumps", () => {
  const fx = createFixture();
  try {
    const logs = clearStorageItem("logs", fx.paths, fx.crashDumps);
    assert.deepEqual(logs, { id: "logs", removedFiles: 1, freedBytes: "old-log-entry".length, errors: [] });
    assert.equal(fs.existsSync(path.join(fx.paths.logsDir, "kernel.log.1")), false);
    assert.equal(fs.existsSync(path.join(fx.paths.logsDir, "kernel.log")), true);
    assert.equal(fs.existsSync(path.join(fx.paths.logsDir, "old-dir")), true);

    const dumps = clearStorageItem("crash-dumps", fx.paths, fx.crashDumps);
    assert.deepEqual(dumps, { id: "crash-dumps", removedFiles: 1, freedBytes: "old-dump".length, errors: [] });
    assert.equal(fs.existsSync(path.join(fx.crashDumps, "old.dmp")), false);
    assert.equal(fs.existsSync(path.join(fx.crashDumps, "new.dmp")), true);
    assert.equal(fs.existsSync(path.join(fx.crashDumps, "old.txt")), true);

    const refreshed = collectStorageUsage(fx.paths, fx.crashDumps);
    const logsItem = refreshed.items.find((item) => item.id === "logs");
    const dumpsItem = refreshed.items.find((item) => item.id === "crash-dumps");
    assert.equal(logsItem.files, 0);
    assert.equal(logsItem.bytes, 0);
    assert.equal(dumpsItem.files, 0);
    assert.equal(dumpsItem.bytes, 0);
    assert.deepEqual(clearStorageItem("logs", fx.paths, fx.crashDumps), {
      id: "logs",
      removedFiles: 0,
      freedBytes: 0,
      errors: [],
    });
  } finally {
    cleanup(fx.root, fx.crashDumps);
  }
});

test("clearStorageItem model-backups keeps newest 3, last-good.json and config bodies", () => {
  const fx = createFixture();
  try {
    const result = clearStorageItem("model-backups", fx.paths, fx.crashDumps);
    assert.equal(result.id, "model-backups");
    assert.equal(result.removedFiles, 2);
    assert.equal(result.freedBytes, 30);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(fs.readdirSync(fx.paths.modelBackupsDir).sort(), [
      "last-good.json",
      "models-snap-3.json",
      "models-snap-4.json",
      "models-snap-5.json",
    ]);
    assert.equal(fs.readFileSync(path.join(fx.root, "last-good.json"), "utf8"), "root-last-good");
    assert.equal(fs.readFileSync(path.join(fx.root, "settings.json"), "utf8"), "{\"theme\":\"dark\"}");
    assert.equal(fs.readFileSync(path.join(fx.paths.ompRoot, "agent", "models.yml"), "utf8"), "providers: {}");
    const after = collectStorageUsage(fx.paths, fx.crashDumps).items.find((item) => item.id === "model-backups");
    assert.equal(after.files, 0);
    assert.equal(after.bytes, 0);
  } finally {
    cleanup(fx.root, fx.crashDumps);
  }
});

test("clearStorageItem file-backups clears session dirs but keeps config.json", () => {
  const fx = createFixture();
  try {
    const result = clearStorageItem("file-backups", fx.paths, fx.crashDumps);
    assert.equal(result.id, "file-backups");
    assert.equal(result.removedFiles, 2);
    assert.ok(result.freedBytes > 0);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(fs.readdirSync(fx.backupRoot), ["config.json"]);
    assert.equal(fs.existsSync(path.join(fx.backupRoot, "sess-1")), false);
    assert.equal(fs.existsSync(path.join(fx.root, "settings.json")), true);
    const after = collectStorageUsage(fx.paths, fx.crashDumps).items.find((item) => item.id === "file-backups");
    assert.equal(after.sessions, 0);
    assert.equal(after.files, 0);
    assert.equal(after.bytes, 0);
    const again = clearStorageItem("file-backups", fx.paths, fx.crashDumps);
    assert.equal(again.removedFiles, 0);
    assert.equal(again.freedBytes, 0);
  } finally {
    cleanup(fx.root, fx.crashDumps);
  }
});

test("missing directories report zeros and clear safely", () => {
  const root = tempDir("storage-empty");
  const missingDumps = path.join(root, "no-such-dumps");
  try {
    const paths = storagePaths(root);
    const usage = collectStorageUsage(paths, missingDumps);
    assert.equal(usage.items.length, 4);
    for (const item of usage.items) {
      assert.equal(item.files, 0, item.id);
      assert.equal(item.bytes, 0, item.id);
    }
    assert.equal(usage.items.find((item) => item.id === "crash-dumps").path, missingDumps);
    assert.equal(usage.totalBytes, 0);
    for (const id of ["logs", "file-backups", "model-backups", "crash-dumps"]) {
      const result = clearStorageItem(id, paths, missingDumps);
      assert.equal(result.removedFiles, 0, id);
      assert.equal(result.freedBytes, 0, id);
      assert.deepEqual(result.errors, [], id);
    }
    assert.throws(() => clearStorageItem("not-an-item", paths, missingDumps));
  } finally {
    cleanup(root);
  }
});

test("clearStorageItem reports locked file errors and still clears other files", () => {
  const fx = createFixture();
  const locked = path.join(fx.paths.logsDir, "locked.log");
  writeFile(locked, "locked-log", fx.old);
  const originalUnlink = fs.unlinkSync;
  fs.unlinkSync = (file) => {
    if (file === locked) {
      const err = new Error("EBUSY: resource busy or locked, unlink");
      err.code = "EBUSY";
      throw err;
    }
    return originalUnlink(file);
  };
  try {
    const result = clearStorageItem("logs", fx.paths, fx.crashDumps);
    assert.equal(result.removedFiles, 1);
    assert.equal(result.freedBytes, "old-log-entry".length);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /EBUSY/);
    assert.equal(fs.existsSync(path.join(fx.paths.logsDir, "kernel.log.1")), false);
    assert.equal(fs.existsSync(locked), true);
  } finally {
    fs.unlinkSync = originalUnlink;
    cleanup(fx.root, fx.crashDumps);
  }
});
