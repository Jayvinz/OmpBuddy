const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { migrateLegacyUserDataDir, resolveAppPaths, resolveVariant } = require("../out/debug/electron/paths.js");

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

test("PB_HOME overrides every runtime dir for unpackaged builds only", () => {
  const home = path.resolve("/tmp/pb-home");
  const debug = resolveAppPaths({ ...baseOptions, variant: "debug", env: { PB_HOME: home } });
  assert.equal(debug.userDataDir, home);
  assert.equal(debug.ompRoot, path.join(home, "omp"));
  assert.equal(debug.logsDir, path.join(home, "logs"));
  assert.equal(debug.worktreesDir, path.join(home, "worktrees"));
  assert.equal(debug.workspaceRoot, path.join(home, "workspaces"));

  const packaged = resolveAppPaths({
    ...baseOptions,
    variant: "prod",
    packaged: true,
    env: { PB_HOME: home, PB_DEFAULT_CWD: path.resolve("/tmp/other") },
  });
  assert.equal(packaged.userDataDir, path.join("/fake/appdata", "OmpBuddy"));
  assert.equal(packaged.defaultWorkspace, packaged.workspaceRoot);
  assert.equal(packaged.warnings.length, 0);
});

test("relative PB_HOME and PB_DEFAULT_CWD are ignored with a warning", () => {
  const paths = resolveAppPaths({
    ...baseOptions,
    variant: "debug",
    env: { PB_HOME: "relative-home", PB_DEFAULT_CWD: "relative-cwd" },
  });
  assert.equal(paths.userDataDir, path.join("/fake/appdata", "OmpBuddy-debug"));
  assert.equal(paths.defaultWorkspace, paths.workspaceRoot);
  assert.equal(paths.warnings.length, 2);
});

test("PB_DEFAULT_CWD overrides default workspace in unpackaged builds", () => {
  const custom = path.resolve("/tmp/custom-ws");
  const paths = resolveAppPaths({ ...baseOptions, variant: "debug", env: { PB_DEFAULT_CWD: custom } });
  assert.equal(paths.defaultWorkspace, custom);
  assert.equal(paths.workspaceRoot, path.join("/fake/home", "OmpBuddy-debug", "workspaces"));
});

test("legacy PiBuddy profile migrates to OmpBuddy once without overwriting a new profile", () => {
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-paths-"));
  try {
    const legacy = path.join(appData, "PiBuddy-debug");
    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, "settings.json"), JSON.stringify({ defaultWorkspace: "/tmp/old-ws" }));
    const options = { ...baseOptions, variant: "debug", appData };
    const paths = resolveAppPaths(options);
    assert.deepEqual(migrateLegacyUserDataDir(options, paths), []);
    assert.equal(fs.existsSync(legacy), false);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(appData, "OmpBuddy-debug", "settings.json"), "utf8")),
      { defaultWorkspace: "/tmp/old-ws" },
    );
    assert.deepEqual(migrateLegacyUserDataDir(options, paths), []);

    fs.mkdirSync(legacy);
    fs.writeFileSync(path.join(legacy, "settings.json"), JSON.stringify({ defaultWorkspace: "/tmp/legacy" }));
    assert.deepEqual(migrateLegacyUserDataDir(options, paths), []);
    assert.equal(fs.existsSync(legacy), true);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(path.join(appData, "OmpBuddy-debug", "settings.json"), "utf8")),
      { defaultWorkspace: "/tmp/old-ws" },
    );

    const override = resolveAppPaths({ ...options, env: { PB_HOME: path.join(appData, "override") } });
    assert.deepEqual(migrateLegacyUserDataDir({ ...options, env: { PB_HOME: path.join(appData, "override") } }, override), []);
    assert.equal(fs.existsSync(legacy), true);
  } finally {
    fs.rmSync(appData, { recursive: true, force: true });
  }
});

test("resolveVariant requires valid variant.json when unpackaged and always prod when packaged", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pibuddy-variant-"));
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
