const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { createGitBranch } = require("../out/debug/electron/git.js");

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function tempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-git-"));
  git(dir, "init", "-b", "main");
  fs.writeFileSync(path.join(dir, "README.md"), "hi\n");
  git(dir, "add", "README.md");
  git(dir, "-c", "user.name=test", "-c", "user.email=test@test", "commit", "-m", "init");
  return dir;
}

test("createGitBranch rejects non-checkout creation in an empty repository with a localized error", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-git-empty-"));
  try {
    git(dir, "init", "-b", "main");
    await assert.rejects(() => createGitBranch(dir, "feature2", "refs/heads/main", false), /无法创建分支/);
    await assert.rejects(() => createGitBranch(dir, "feature3", undefined, false), /无法创建分支/);
    const checkedOut = await createGitBranch(dir, "feature", undefined, true);
    assert.equal(checkedOut.currentBranch, "feature");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("createGitBranch validates names, rejects duplicates and creates with/without checkout", async () => {
  const dir = tempRepo();
  try {
    await assert.rejects(() => createGitBranch(dir, "bad name"), /无效的分支名称/);
    await assert.rejects(() => createGitBranch(dir, "-oops"), /无效的分支名称/);
    await assert.rejects(() => createGitBranch(dir, "main"), /同名分支/);

    const checkedOut = await createGitBranch(dir, "feature", undefined, true);
    assert.equal(checkedOut.currentBranch, "feature");
    assert.ok(checkedOut.branches.some((b) => b.type === "local" && b.name === "feature" && b.isCurrent));

    const created = await createGitBranch(dir, "feature2", "refs/heads/main", false);
    assert.equal(created.currentBranch, "feature");
    assert.ok(created.branches.some((b) => b.type === "local" && b.name === "feature2"));

    await assert.rejects(() => createGitBranch(dir, "feature2", undefined, false), /同名分支/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const notRepo = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-nogit-"));
  try {
    await assert.rejects(() => createGitBranch(notRepo, "x"), /Git 仓库/);
  } finally {
    fs.rmSync(notRepo, { recursive: true, force: true });
  }
});
