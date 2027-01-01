const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const fsCore = require("../out/debug/electron/workspace-fs-core.js");
const git = require("../out/debug/electron/git.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function gitRepo() {
  const dir = tempDir("ompbuddy-git-");
  const run = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore", windowsHide: true });
  run("init", "-q");
  run("config", "user.email", "test@example.com");
  run("config", "user.name", "Test User");
  run("config", "core.autocrlf", "false");
  run("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(dir, "a.txt"), "one\ntwo\n");
  run("add", "a.txt");
  run("commit", "-q", "-m", "init");
  return { dir, run };
}

test("workspace-fs-core lists directories lazily and hides only .git/node_modules", () => {
  const dir = tempDir("ompbuddy-fs-");
  fs.mkdirSync(path.join(dir, "src"));
  fs.mkdirSync(path.join(dir, "node_modules"));
  fs.mkdirSync(path.join(dir, ".git"));
  fs.mkdirSync(path.join(dir, "dist"));
  fs.writeFileSync(path.join(dir, ".gitignore"), "node_modules\n");
  fs.writeFileSync(path.join(dir, "src", "index.ts"), "export const a = 1;\n");
  const root = fsCore.listWorkspaceDir(dir, "");
  const names = root.entries.map((entry) => entry.name);
  assert.ok(names.includes("src"));
  assert.ok(names.includes("dist"));
  assert.ok(names.includes(".gitignore"));
  assert.ok(!names.includes("node_modules"));
  assert.ok(!names.includes(".git"));
  assert.equal(root.entries[0].kind, "dir");
  const nested = fsCore.listWorkspaceDir(dir, "src");
  assert.deepEqual(nested.entries.map((entry) => entry.path), ["src/index.ts"]);
});

test("workspace-fs-core blocks escaping paths and handles text/binary/large/image", () => {
  const dir = tempDir("ompbuddy-fs-read-");
  fs.mkdirSync(path.join(dir, "sub"));
  fs.writeFileSync(path.join(dir, "sub", "hello.txt"), "hello 世界\n");
  fs.writeFileSync(path.join(dir, "bin.dat"), Buffer.from([0, 1, 2, 3]));
  fs.writeFileSync(path.join(dir, "gbk.txt"), Buffer.from([0xd6, 0xd0, 0xce, 0xc4]));
  fs.writeFileSync(path.join(dir, "big.txt"), "a".repeat(fsCore.MAX_TEXT_BYTES + 1));
  fs.writeFileSync(path.join(dir, "pixel.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  assert.throws(() => fsCore.resolveWorkspacePath(dir, "../outside"));
  assert.throws(() => fsCore.resolveWorkspacePath(dir, "C:\\Windows\\win.ini"));
  assert.throws(() => fsCore.resolveWorkspacePath(dir, path.join(path.dirname(dir), "outside.png")));
  assert.throws(() => fsCore.readWorkspaceFile(dir, "../outside"));
  const absoluteHello = path.join(dir, "sub", "hello.txt");
  assert.equal(fsCore.resolveWorkspacePath(dir, absoluteHello), absoluteHello);
  const absoluteImage = fsCore.readWorkspaceFile(dir, path.join(dir, "pixel.png"));
  assert.equal(absoluteImage.kind, "image");
  const text = fsCore.readWorkspaceFile(dir, "sub/hello.txt");
  assert.equal(text.kind, "text");
  assert.equal(text.content, "hello 世界\n");
  assert.equal(text.language, "plaintext");
  const gbk = fsCore.readWorkspaceFile(dir, "gbk.txt");
  assert.equal(gbk.kind, "text");
  assert.equal(gbk.content, "中文");
  const binary = fsCore.readWorkspaceFile(dir, "bin.dat");
  assert.equal(binary.kind, "binary");
  const big = fsCore.readWorkspaceFile(dir, "big.txt");
  assert.equal(big.kind, "too-large");
  const image = fsCore.readWorkspaceFile(dir, "pixel.png");
  assert.equal(image.kind, "image");
  assert.match(image.dataUrl, /^data:image\/png;base64,/);
});

test("git porcelain and numstat parsers handle rename and binary entries", () => {
  const status = git.parsePorcelainStatus("M  a text\0R  new name\0old name\0?? untracked\0");
  assert.equal(status.length, 3);
  assert.equal(status[0].path, "a text");
  assert.equal(status[0].staged, true);
  assert.equal(status[0].unstaged, false);
  assert.equal(status[1].status, "renamed");
  assert.equal(status[1].path, "new name");
  assert.equal(status[1].origPath, "old name");
  assert.equal(status[2].untracked, true);
  const stats = git.parseNumstat("1\t2\ta.txt\0-\t-\timage.png\0");
  assert.deepEqual(stats, [
    { path: "a.txt", additions: 1, deletions: 2, binary: false },
    { path: "image.png", additions: 0, deletions: 0, binary: true },
  ]);
  const renamed = git.parseNumstat("3\t4\t\0old\0new\0");
  assert.deepEqual(renamed, [{ path: "new", additions: 3, deletions: 4, binary: false }]);
});

test("git changes, diffs, stage/unstage and commit work end to end", async () => {
  const { dir } = gitRepo();
  let info = await git.getGitChanges(dir);
  assert.equal(info.isGit, true);
  assert.equal(info.files.length, 0);

  fs.writeFileSync(path.join(dir, "a.txt"), "one\nTWO\nextra\n");
  fs.writeFileSync(path.join(dir, "b.txt"), "new\nfile\n");
  info = await git.getGitChanges(dir);
  const a = info.files.find((file) => file.path === "a.txt");
  const b = info.files.find((file) => file.path === "b.txt");
  assert.equal(a.status, "modified");
  assert.equal(a.staged, false);
  assert.equal(a.additions, 2);
  assert.equal(a.deletions, 1);
  assert.equal(b.untracked, true);

  const diff = await git.getGitFileDiff(dir, "a.txt", false);
  assert.equal(diff.kind, "diff");
  assert.match(diff.unified, /\+TWO/);
  const untrackedDiff = await git.getGitFileDiff(dir, "b.txt", false);
  assert.equal(untrackedDiff.kind, "diff");
  assert.match(untrackedDiff.unified, /\+new/);

  info = await git.stageGitFiles(dir, ["a.txt"]);
  const staged = info.files.find((file) => file.path === "a.txt");
  assert.equal(staged.staged, true);
  assert.equal(staged.unstaged, false);
  const stagedDiff = await git.getGitFileDiff(dir, "a.txt", true);
  assert.equal(stagedDiff.kind, "diff");

  info = await git.unstageGitFiles(dir, ["a.txt"]);
  assert.equal(info.files.find((file) => file.path === "a.txt").staged, false);

  info = await git.discardGitFile(dir, "a.txt");
  assert.equal(info.files.some((file) => file.path === "a.txt"), false);
  assert.equal(fs.readFileSync(path.join(dir, "a.txt"), "utf8"), "one\ntwo\n");

  const trashPath = await git.resolveUntrackedForTrash(dir, "b.txt");
  assert.equal(fs.realpathSync.native(trashPath), path.join(fs.realpathSync.native(dir), "b.txt"));

  fs.writeFileSync(path.join(dir, "a.txt"), "one\ntwo\nthree\n");
  info = await git.commitGitChanges(dir, ["a.txt"], "update a");
  assert.equal(info.files.some((file) => file.path === "a.txt"), false);
});

test("git rename entries carry the original path", async () => {
  const { dir, run } = gitRepo();
  run("mv", "a.txt", "renamed.txt");
  const info = await git.getGitChanges(dir);
  const file = info.files.find((item) => item.path === "renamed.txt");
  assert.ok(file);
  assert.equal(file.status, "renamed");
  assert.equal(file.origPath, "a.txt");
});
