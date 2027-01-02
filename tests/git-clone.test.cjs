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

const renderer = loadTs("src/lib/gitClone.ts");
const main = require("../out/debug/electron/git-clone.js");
const COPIES = [
  ["renderer", renderer],
  ["main", main],
];

test("parseCloneUrl accepts supported URL forms and trims outer whitespace", () => {
  const valid = [
    "https://github.com/org/repo.git",
    "http://localhost:3000/org/repo.git",
    "ssh://git@host/org/repo.git",
    "ssh://git@host:2222/org/repo.git",
    "git://host/org/repo.git",
    "file:///D:/tmp/repo.git",
    "file:///tmp/repo.git",
    "file://localhost/tmp/repo.git",
    "git@github.com:org/repo.git",
    "someuser@host:path/repo",
  ];
  for (const [name, mod] of COPIES) {
    for (const url of valid) {
      assert.deepEqual(mod.parseCloneUrl(url), { ok: true, url }, `${name}: ${url}`);
    }
    assert.deepEqual(mod.parseCloneUrl("  https://github.com/org/repo.git \n"), {
      ok: true,
      url: "https://github.com/org/repo.git",
    });
  }
});

test("parseCloneUrl rejects invalid, injected, unsupported and overlong URLs", () => {
  const cases = [
    ["", "请输入 Git 仓库地址"],
    ["   ", "请输入 Git 仓库地址"],
    ["-oops", "仓库地址不能以 - 开头"],
    ["--upload-pack=evil", "仓库地址不能以 - 开头"],
    ["ext::sh -c", "不支持的 Git 仓库地址（仅支持 https / http / ssh / git / file 或 git@host:path）"],
    ["ext::sh", "不支持的 Git 仓库地址（仅支持 https / http / ssh / git / file 或 git@host:path）"],
    ["ftp://host/repo.git", "不支持的 Git 仓库地址（仅支持 https / http / ssh / git / file 或 git@host:path）"],
    ["javascript:alert(1)", "不支持的 Git 仓库地址（仅支持 https / http / ssh / git / file 或 git@host:path）"],
    ["https://github.com/org/repo.git\n--upload-pack=evil", "仓库地址不能包含空白或换行"],
    ["https://github.com/org repo.git", "仓库地址不能包含空白或换行"],
    ["git@host:path with space", "仓库地址不能包含空白或换行"],
    ["https://github.com", "无效的 Git 仓库地址"],
    ["https://github.com/", "无效的 Git 仓库地址"],
    ["file://", "无效的 Git 仓库地址"],
    ["file:///", "无效的 Git 仓库地址"],
    ["x".repeat(2049), "仓库地址过长（最多 2048 个字符）"],
  ];
  for (const [name, mod] of COPIES) {
    for (const [raw, reason] of cases) {
      const result = mod.parseCloneUrl(raw);
      assert.equal(result.ok, false, `${name}: ${JSON.stringify(raw)}`);
      assert.equal(result.reason, reason, `${name}: ${JSON.stringify(raw)}`);
    }
    assert.equal(mod.parseCloneUrl("a".repeat(2048)).ok, false);
  }
});

test("repoNameFromUrl derives sanitized names and rejects unusable ones", () => {
  const cases = [
    ["https://github.com/org/repo.git", "repo"],
    ["https://github.com/org/repo/", "repo"],
    ["https://github.com/org/repo.git/", "repo"],
    ["git@github.com:org/repo.git", "repo"],
    ["git@github.com:repo", "repo"],
    ["file:///D:/tmp/repo.git", "repo"],
    ["https://github.com/org/repo.git?tab=readme#top", "repo"],
    ["https://github.com/org/my repo.git", "my-repo"],
    ["https://github.com/org/repo@name.git", "repo-name"],
    ["https://github.com/org/..repo..", "repo"],
    ["https://github.com/org/CON.git", null],
    ["https://github.com/org/con.txt", null],
    ["https://github.com/org/NUL", null],
    ["https://github.com/org/COM1.git", null],
    ["https://github.com/org/LPT9", null],
    ["https://github.com/org/COM10.git", "COM10"],
    ["https://github.com/org/aux.repo", null],
    ["https://github.com/org/.git", null],
    ["https://github.com/org/..", null],
    ["https://github.com/org/***.git", null],
    ["https://github.com/", null],
    ["", null],
    [`https://github.com/org/${"a".repeat(101)}.git`, null],
    [`https://github.com/org/${"a".repeat(100)}.git`, "a".repeat(100)],
  ];
  for (const [name, mod] of COPIES) {
    for (const [url, expected] of cases) {
      assert.equal(mod.repoNameFromUrl(url), expected, `${name}: ${url}`);
    }
  }
});

test("cloneDestination resolves inside baseDir and rejects escapes", () => {
  const base = path.resolve(os.tmpdir(), "ompbuddy-clone-test", "workspaces");
  const expected = path.join(base, "repo");
  for (const [name, mod] of COPIES) {
    assert.equal(mod.cloneDestination(base, "repo"), expected, name);
    assert.equal(
      mod.cloneDestination(`${base}${path.sep}sub${path.sep}..`, "repo"),
      expected,
      `${name}: normalized base`,
    );
    const badNames = ["", ".", "..", "../escape", "..\\escape", "sub/dir", "sub\\dir", "/abs", "C:\\abs", "C:abs", "repo\u0000x"];
    for (const bad of badNames) {
      assert.throws(() => mod.cloneDestination(base, bad), /无效的目标目录/, `${name}: ${JSON.stringify(bad)}`);
    }
    assert.throws(() => mod.cloneDestination("relative/base", "repo"), /无效的目标目录/, `${name}: relative base`);
  }
});

test("discardClonedWorkspace removes only direct child git clones", () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-clone-discard-"));
  const repo = path.join(base, "repo");
  fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
  fs.writeFileSync(path.join(repo, "file.txt"), "x");
  try {
    assert.throws(() => main.discardClonedWorkspace(base, path.join(base, "..", "repo")), /无效的目标目录/);
    const plain = path.join(base, "plain");
    fs.mkdirSync(plain);
    assert.throws(() => main.discardClonedWorkspace(base, plain), /无效的目标目录/);
    assert.equal(fs.existsSync(plain), true);
    main.discardClonedWorkspace(base, repo);
    assert.equal(fs.existsSync(repo), false);
    main.discardClonedWorkspace(base, repo);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("sanitizeCloneError strips URL userinfo and keeps the last 400 characters", () => {
  const url = "https://user:secret@example.com/org/repo.git";
  const message = `fatal: Authentication failed for '${url}'`;
  for (const [name, mod] of COPIES) {
    const cleaned = mod.sanitizeCloneError(message, url);
    assert.ok(!cleaned.includes("secret"), name);
    assert.ok(cleaned.includes("https://example.com/org/repo.git"), name);
    assert.ok(!mod.sanitizeCloneError("fatal: https://u:p@host/r").includes("u:p"), name);
    const truncated = mod.sanitizeCloneError(`${"x".repeat(500)}TAIL`, url);
    assert.equal(truncated.length, 400, name);
    assert.ok(truncated.endsWith("TAIL"), name);
  }
  assert.equal(renderer.sanitizeCloneError(message, url), main.sanitizeCloneError(message, url));
});
