const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadI18nStub() {
  return {
    t: (key, params) => {
      if (!params) return key;
      return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
        params[name] === undefined ? match : String(params[name]),
      );
    },
    getLanguage: () => "zh-CN",
    setLanguage: () => {},
  };
}


const {
  createTaskDir,
  discardTaskDir,
  formatTaskDirTimestamp,
  isTaskDirName,
} = require("../out/debug/electron/task-workspace.js");

function loadRendererModule(rel) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

test("formatTaskDirTimestamp uses local YYYY-MM-DD-HH-mm-ss names", () => {
  assert.equal(formatTaskDirTimestamp(new Date(2026, 11, 30, 9, 5, 7)), "2026-12-30-09-05-07");
  assert.equal(isTaskDirName("2026-12-30-09-05-07"), true);
  assert.equal(isTaskDirName("2026-12-30-09-05-07 (1)"), false);
  assert.equal(isTaskDirName("group"), false);
});

test("createTaskDir creates the root and advances one second on collision", async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-taskdir-"));
  const root = path.join(base, "nested", "workspaces");
  try {
    const now = new Date(2026, 11, 30, 12, 45, 26);
    const first = await createTaskDir(root, now);
    const second = await createTaskDir(root, now);
    assert.equal(first.path, path.join(root, "2026-12-30-12-45-26"));
    assert.equal(second.path, path.join(root, "2026-12-30-12-45-27"));
    assert.equal(fs.statSync(first.path).isDirectory(), true);
    assert.equal(fs.statSync(second.path).isDirectory(), true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test("createTaskDir rejects relative roots and non-directory roots", async () => {
  await assert.rejects(() => createTaskDir("relative-root"), /绝对路径/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-taskdir-"));
  try {
    const blockingFile = path.join(dir, "blocking-file");
    fs.writeFileSync(blockingFile, "x");
    await assert.rejects(() => createTaskDir(blockingFile), /EEXIST|不是目录/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("discardTaskDir only removes empty timestamp folders inside the root", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-taskdir-"));
  try {
    const empty = path.join(root, "2026-12-30-12-45-26");
    const nonEmpty = path.join(root, "2026-12-30-12-45-27");
    const named = path.join(root, "group");
    fs.mkdirSync(empty);
    fs.mkdirSync(nonEmpty);
    fs.writeFileSync(path.join(nonEmpty, "file.txt"), "data");
    fs.mkdirSync(named);

    await discardTaskDir(root, empty);
    assert.equal(fs.existsSync(empty), false);
    await discardTaskDir(root, nonEmpty);
    assert.equal(fs.existsSync(nonEmpty), true);
    await assert.rejects(() => discardTaskDir(root, named), /无效的任务文件夹路径/);
    await assert.rejects(
      () => discardTaskDir(root, path.join(root, "..", "2026-12-30-12-45-26")),
      /无效的任务文件夹路径/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("groupWorkspaces excludes the default workspace", () => {
  const { groupWorkspaces } = loadRendererModule("src/lib/workspaces.ts");
  const settings = {
    defaultWorkspace: "C:\\OmpBuddy-debug\\workspaces",
    workspaces: ["C:/OmpBuddy-debug/workspaces", "C:/OmpBuddy-debug/workspaces/group"],
  };
  assert.deepEqual(groupWorkspaces(settings), ["C:/OmpBuddy-debug/workspaces/group"]);
  assert.deepEqual(groupWorkspaces(null), []);
});

test("shouldGenerateTaskDir only applies to the default workspace without worktree", () => {
  const { mentionPathForTaskDir, shouldGenerateTaskDir } = loadRendererModule("src/lib/workspaces.ts");
  const settings = { defaultWorkspace: "C:\\OmpBuddy-debug\\workspaces" };
  assert.equal(shouldGenerateTaskDir(settings, "C:/OmpBuddy-debug/workspaces", false), true);
  assert.equal(shouldGenerateTaskDir(settings, "C:/OmpBuddy-debug/workspaces", true), false);
  assert.equal(shouldGenerateTaskDir(settings, "C:/OmpBuddy-debug/workspaces/group", false), false);
  assert.equal(shouldGenerateTaskDir(null, "C:/OmpBuddy-debug/workspaces", false), false);
  assert.equal(mentionPathForTaskDir("README.md", true), "../README.md");
  assert.equal(mentionPathForTaskDir("src/App.tsx", true), "../src/App.tsx");
  assert.equal(mentionPathForTaskDir("README.md", false), "README.md");
});
