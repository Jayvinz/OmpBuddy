const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { resolveAppPaths, resolveVariant } = require("../out/debug/electron/paths.js");

const baseOptions = {
  packaged: false,
  appData: "/fake/appdata",
  localAppData: "/fake/localappdata",
  homeDir: "/fake/home",
  env: {},
};

test("debug and prod profiles resolve to disjoint directories", () => {
  const debug = resolveAppPaths({ ...baseOptions, variant: "debug" });
  const prod = resolveAppPaths({ ...baseOptions, variant: "prod" });
  assert.equal(prod.userDataDir, path.join("/fake/appdata", "OmpBuddy"));
  assert.equal(debug.userDataDir, path.join("/fake/appdata", "OmpBuddy-debug"));
  assert.equal(prod.worktreesDir, path.join("/fake/localappdata", "OmpBuddy", "worktrees"));
  assert.equal(debug.worktreesDir, path.join("/fake/localappdata", "OmpBuddy-debug", "worktrees"));
  assert.equal(prod.workspaceRoot, path.join("/fake/home", "OmpBuddy", "workspaces"));
  assert.equal(debug.workspaceRoot, path.join("/fake/home", "OmpBuddy-debug", "workspaces"));
  assert.equal(prod.ompRoot, path.join(prod.userDataDir, "omp"));
  assert.equal(prod.agentDir, path.join(prod.ompRoot, "agent"));
  assert.equal(prod.configFile, path.join(prod.userDataDir, "settings.json"));
  const dirsOf = (p) => [p.userDataDir, p.worktreesDir, p.workspaceRoot];
  for (const dir of dirsOf(debug)) {
    for (const other of dirsOf(prod)) assert.notEqual(dir.toLowerCase(), other.toLowerCase());
  }
});

test("worktree root falls back under userData when LOCALAPPDATA is missing or relative", () => {
  const prod = resolveAppPaths({ ...baseOptions, variant: "prod", localAppData: undefined });
  assert.equal(prod.worktreesDir, path.join(prod.userDataDir, "worktrees"));
  const relative = resolveAppPaths({ ...baseOptions, variant: "prod", localAppData: "relative/path" });
  assert.equal(relative.worktreesDir, path.join(relative.userDataDir, "worktrees"));
  assert.equal(relative.warnings.length, 1);
});

test("OB_HOME overrides every runtime dir for unpackaged builds only", () => {
  const home = path.resolve("/tmp/pb-home");
  const debug = resolveAppPaths({ ...baseOptions, variant: "debug", env: { OB_HOME: home } });
  assert.equal(debug.userDataDir, home);
  assert.equal(debug.ompRoot, path.join(home, "omp"));
  assert.equal(debug.logsDir, path.join(home, "logs"));
  assert.equal(debug.worktreesDir, path.join(home, "worktrees"));
  assert.equal(debug.workspaceRoot, path.join(home, "workspaces"));

  const packaged = resolveAppPaths({
    ...baseOptions,
    variant: "prod",
    packaged: true,
    env: { OB_HOME: home, OB_DEFAULT_CWD: path.resolve("/tmp/other") },
  });
  assert.equal(packaged.userDataDir, path.join("/fake/appdata", "OmpBuddy"));
  assert.equal(packaged.defaultWorkspace, packaged.workspaceRoot);
  assert.equal(packaged.warnings.length, 0);
});

test("relative OB_HOME and OB_DEFAULT_CWD are ignored with a warning", () => {
  const paths = resolveAppPaths({
    ...baseOptions,
    variant: "debug",
    env: { OB_HOME: "relative-home", OB_DEFAULT_CWD: "relative-cwd" },
  });
  assert.equal(paths.userDataDir, path.join("/fake/appdata", "OmpBuddy-debug"));
  assert.equal(paths.defaultWorkspace, paths.workspaceRoot);
  assert.equal(paths.warnings.length, 2);
});

test("OB_DEFAULT_CWD overrides default workspace in unpackaged builds", () => {
  const custom = path.resolve("/tmp/custom-ws");
  const paths = resolveAppPaths({ ...baseOptions, variant: "debug", env: { OB_DEFAULT_CWD: custom } });
  assert.equal(paths.defaultWorkspace, custom);
  assert.equal(paths.workspaceRoot, path.join("/fake/home", "OmpBuddy-debug", "workspaces"));
});

test("resolveVariant requires valid variant.json when unpackaged and always prod when packaged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-variant-"));
  try {
    assert.throws(() => resolveVariant({ packaged: false, bundleDir: dir }), /variant\.json/);
    fs.writeFileSync(path.join(dir, "variant.json"), JSON.stringify({ variant: "debug" }));
    assert.equal(resolveVariant({ packaged: false, bundleDir: dir }), "debug");
    fs.writeFileSync(path.join(dir, "variant.json"), JSON.stringify({ variant: "bogus" }));
    assert.throws(() => resolveVariant({ packaged: false, bundleDir: dir }), /variant\.json/);
    assert.equal(resolveVariant({ packaged: true, bundleDir: dir }), "prod");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
