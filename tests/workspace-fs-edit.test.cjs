const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const fsCore = require("../out/debug/electron/workspace-fs-core.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

function loadBridge() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src", "bridge.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const prevWindow = globalThis.window;
  globalThis.window = { ompbuddy: {} };
  try {
    new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
      throw new Error(`unexpected require ${id}`);
    });
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
  return module.exports;
}

test("readWorkspaceFile reports encoding and rounded mtimeMs", () => {
  const dir = tempDir("edit-read");
  const utf8Path = path.join(dir, "hello.txt");
  fs.writeFileSync(utf8Path, "hello 世界\n");
  const utf8 = fsCore.readWorkspaceFile(dir, "hello.txt");
  assert.equal(utf8.kind, "text");
  assert.equal(utf8.encoding, "utf8");
  assert.equal(utf8.content, "hello 世界\n");
  assert.equal(utf8.mtimeMs, Math.round(fs.statSync(utf8Path).mtimeMs));

  const gbkPath = path.join(dir, "gbk.txt");
  fs.writeFileSync(gbkPath, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]));
  const gbk = fsCore.readWorkspaceFile(dir, "gbk.txt");
  assert.equal(gbk.kind, "text");
  assert.equal(gbk.encoding, "gb18030");
  assert.equal(gbk.content, "中文");
  assert.equal(gbk.mtimeMs, Math.round(fs.statSync(gbkPath).mtimeMs));

  const binaryPath = path.join(dir, "bin.dat");
  fs.writeFileSync(binaryPath, Buffer.from([0, 1, 2, 3]));
  const binary = fsCore.readWorkspaceFile(dir, "bin.dat");
  assert.equal(binary.kind, "binary");
  assert.equal(binary.mtimeMs, Math.round(fs.statSync(binaryPath).mtimeMs));

  const bigPath = path.join(dir, "big.txt");
  fs.writeFileSync(bigPath, "a".repeat(fsCore.MAX_TEXT_BYTES + 1));
  const big = fsCore.readWorkspaceFile(dir, "big.txt");
  assert.equal(big.kind, "too-large");
  assert.equal(big.mtimeMs, Math.round(fs.statSync(bigPath).mtimeMs));
});

test("writeWorkspaceFile writes atomically, creates nested dirs and reports mtime", () => {
  const dir = tempDir("edit-write");
  const file = path.join(dir, "note.md");
  fs.writeFileSync(file, "one\n");
  const before = fsCore.readWorkspaceFile(dir, "note.md");
  const result = fsCore.writeWorkspaceFile(dir, "note.md", "two\n", before.mtimeMs);
  assert.equal(fs.readFileSync(file, "utf8"), "two\n");
  assert.equal(result.size, Buffer.byteLength("two\n", "utf8"));
  assert.equal(result.mtimeMs, Math.round(fs.statSync(file).mtimeMs));
  assert.equal(fs.readdirSync(dir).some((name) => name.includes(".ompbuddy-tmp-")), false);

  const nested = fsCore.writeWorkspaceFile(dir, "nested/deep/new.txt", "new\n");
  assert.equal(fs.readFileSync(path.join(dir, "nested", "deep", "new.txt"), "utf8"), "new\n");
  assert.equal(typeof nested.mtimeMs, "number");
});

test("writeWorkspaceFile rejects mtime conflicts, oversized content and escapes", () => {
  const dir = tempDir("edit-write-errors");
  const file = path.join(dir, "note.md");
  fs.writeFileSync(file, "one\n");
  const past = new Date(Date.now() - 5000);
  fs.utimesSync(file, past, past);
  const before = fsCore.readWorkspaceFile(dir, "note.md");
  fs.writeFileSync(file, "external change\n");
  const currentMtimeMs = Math.round(fs.statSync(file).mtimeMs);
  assert.throws(
    () => fsCore.writeWorkspaceFile(dir, "note.md", "mine\n", before.mtimeMs),
    (err) => {
      assert.equal(err.code, "mtime-conflict");
      assert.equal(err.currentMtimeMs, currentMtimeMs);
      assert.equal(err.data.currentMtimeMs, currentMtimeMs);
      return true;
    },
  );
  assert.equal(fs.readFileSync(file, "utf8"), "external change\n");

  const overwrite = fsCore.writeWorkspaceFile(dir, "note.md", "mine\n", currentMtimeMs);
  assert.equal(fs.readFileSync(file, "utf8"), "mine\n");
  assert.equal(typeof overwrite.mtimeMs, "number");

  assert.throws(() => fsCore.writeWorkspaceFile(dir, "note.md", "a".repeat(fsCore.MAX_TEXT_BYTES + 1)));
  assert.throws(() => fsCore.writeWorkspaceFile(dir, "../outside.txt", "x"));
  assert.throws(() => fsCore.writeWorkspaceFile(dir, path.join(path.dirname(dir), "outside.txt"), "x"));
});

test("writeWorkspaceFile rejects symlink targets and symlinked parents escaping the workspace", () => {
  const dir = tempDir("edit-write-links");
  const outside = tempDir("edit-write-outside");
  fs.writeFileSync(path.join(outside, "target.txt"), "outside\n");

  let linkedFile = false;
  try {
    fs.symlinkSync(path.join(outside, "target.txt"), path.join(dir, "link.txt"), "file");
    linkedFile = true;
  } catch {
    /* symlink creation may require privileges on Windows */
  }
  if (linkedFile) {
    assert.throws(() => fsCore.writeWorkspaceFile(dir, "link.txt", "overwrite\n"));
    assert.equal(fs.readFileSync(path.join(outside, "target.txt"), "utf8"), "outside\n");
  }

  let linkedDir = false;
  try {
    fs.symlinkSync(outside, path.join(dir, "linkdir"), process.platform === "win32" ? "junction" : "dir");
    linkedDir = true;
  } catch {
    /* junction/symlink creation may be unavailable */
  }
  if (linkedDir) {
    assert.throws(() => fsCore.writeWorkspaceFile(dir, "linkdir/evil.txt", "x"));
    assert.equal(fs.existsSync(path.join(outside, "evil.txt")), false);
  }
});

test("renameWorkspacePath renames, rejects collisions, cross-dir and directories", () => {
  const dir = tempDir("edit-rename");
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  fs.writeFileSync(path.join(dir, "b.txt"), "b\n");

  const renamed = fsCore.renameWorkspacePath(dir, "a.txt", "a2.txt");
  assert.deepEqual(renamed, { path: "a2.txt" });
  assert.equal(fs.existsSync(path.join(dir, "a.txt")), false);
  assert.equal(fs.readFileSync(path.join(dir, "a2.txt"), "utf8"), "a\n");

  assert.throws(() => fsCore.renameWorkspacePath(dir, "a2.txt", "b.txt"), /目标已存在/);
  assert.throws(() => fsCore.renameWorkspacePath(dir, "a2.txt", "sub/a2.txt"));
  assert.throws(() => fsCore.renameWorkspacePath(dir, "sub", "sub2"));
  assert.throws(() => fsCore.renameWorkspacePath(dir, "../a.txt", "x.txt"));
  assert.throws(() => fsCore.renameWorkspacePath(dir, "missing.txt", "x.txt"));

  if (process.platform === "win32") {
    const caseOnly = fsCore.renameWorkspacePath(dir, "b.txt", "B.txt");
    assert.equal(caseOnly.path, "B.txt");
    assert.equal(fs.readFileSync(path.join(dir, "B.txt"), "utf8"), "b\n");
  }
});

test("validateRenameName and isEditableReadResult enforce boundaries", () => {
  assert.equal(fsCore.validateRenameName("note.md"), null);
  assert.equal(fsCore.validateRenameName(".gitignore"), null);
  assert.equal(fsCore.validateRenameName("a".repeat(255)), null);
  for (const invalid of [
    "",
    "   ",
    "a".repeat(256),
    "a/b",
    "a\\b",
    "a:b",
    "a*b",
    "a?b",
    'a"b',
    "a<b",
    "a>b",
    "a|b",
    ".",
    "..",
    "CON",
    "con.txt",
    "PRN",
    "AUX",
    "NUL",
    "COM1",
    "LPT9",
  ]) {
    assert.ok(fsCore.validateRenameName(invalid), `expected invalid: ${invalid}`);
  }

  const utf8Text = { kind: "text", content: "x", language: "plaintext", size: 1, encoding: "utf8", mtimeMs: 1 };
  const gbkText = { ...utf8Text, encoding: "gb18030" };
  assert.equal(fsCore.isEditableReadResult(utf8Text), true);
  assert.equal(fsCore.isEditableReadResult(gbkText), false);
  assert.equal(fsCore.isEditableReadResult({ kind: "binary", size: 1, mtimeMs: 1 }), false);
  assert.equal(fsCore.isEditableReadResult({ kind: "too-large", size: 1, limit: 1, mtimeMs: 1 }), false);
  assert.equal(fsCore.isEditableReadResult({ kind: "image", dataUrl: "", mime: "image/png", size: 1, mtimeMs: 1 }), false);
  assert.equal(fsCore.isEditableReadResult(null), false);
});

test("bridge unwrap attaches code/data while preserving old error behavior", async () => {
  const { unwrap } = loadBridge();
  assert.equal(await unwrap(Promise.resolve({ ok: true, data: 42 })), 42);
  await assert.rejects(
    () => unwrap(Promise.resolve({ ok: false, error: "conflict", code: "mtime-conflict", data: { currentMtimeMs: 123 } })),
    (err) => {
      assert.equal(err.message, "conflict");
      assert.equal(err.code, "mtime-conflict");
      assert.deepEqual(err.data, { currentMtimeMs: 123 });
      return true;
    },
  );
  await assert.rejects(
    () => unwrap(Promise.resolve({ ok: false, error: "plain failure" })),
    (err) => {
      assert.equal(err.message, "plain failure");
      assert.equal(err.code, undefined);
      assert.equal(err.data, undefined);
      return true;
    },
  );
});
