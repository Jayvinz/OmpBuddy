const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { after } = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

function loadTs(rel) {
  const cache = new Map();
  const load = (file) => {
    if (cache.has(file)) return cache.get(file);
    const source = fs.readFileSync(file, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const module = { exports: {} };
    cache.set(file, module.exports);
    const requireLocal = (id) => {
      if (!id.startsWith(".")) return require(id);
      const base = path.resolve(path.dirname(file), id);
      const target = fs.existsSync(base) ? base : `${base}.ts`;
      return load(target);
    };
    new Function("exports", "module", "require", outputText)(module.exports, module, requireLocal);
    return module.exports;
  };
  return load(path.join(ROOT, rel));
}

const personalization = loadTs("electron/personalization.ts");
const tempDirs = [];

function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
  tempDirs.push(dir);
  return dir;
}

after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

test("validatePersonalizationText accepts empty, whitespace and exact 64 KiB, rejects over-limit and non-strings", () => {
  assert.equal(personalization.MAX_PERSONALIZATION_BYTES, 64 * 1024);
  assert.equal(personalization.validatePersonalizationText(""), null);
  assert.equal(personalization.validatePersonalizationText(" \n\t "), null);
  const exact = "a".repeat(personalization.MAX_PERSONALIZATION_BYTES);
  assert.equal(personalization.validatePersonalizationText(exact), null);

  const over = personalization.validatePersonalizationText("a".repeat(personalization.MAX_PERSONALIZATION_BYTES + 1));
  assert.ok(over);
  assert.match(over, /64/);
  assert.match(personalization.validatePersonalizationText("你".repeat(21846)), /64/);
  for (const value of [null, undefined, 42, {}, ["x"]]) {
    assert.ok(personalization.validatePersonalizationText(value));
  }
});

test("appendSystemProjectPath points at the workspace .omp/APPEND_SYSTEM.md", () => {
  const cwd = path.join(os.tmpdir(), "workspace-x");
  assert.equal(personalization.appendSystemProjectPath(cwd), path.join(cwd, ".omp", "APPEND_SYSTEM.md"));
});

test("PERSONALITY_OPTIONS exposes the four omp personality presets", () => {
  assert.deepEqual(
    personalization.PERSONALITY_OPTIONS.map((option) => option.value),
    ["default", "friendly", "pragmatic", "none"],
  );
  assert.deepEqual(
    personalization.PERSONALITY_OPTIONS.map((option) => option.label),
    ["默认（简洁、证据优先的工程师）", "亲和友善", "高效务实", "关闭风格块"],
  );
  for (const option of personalization.PERSONALITY_OPTIONS) {
    assert.equal(typeof option.description, "string");
    assert.ok(option.description.trim().length > 0);
  }
});

test("readPersonalization reports missing files with fixed whitelist paths", () => {
  const agentDir = tempDir("agent-missing");
  const workspace = tempDir("workspace-missing");
  const state = personalization.readPersonalization(agentDir, workspace);
  assert.equal(state.personalityFile.exists, false);
  assert.equal(state.personalityFile.content, "");
  assert.equal(state.personalityFile.path, path.join(agentDir, "PERSONALITY.md"));
  assert.equal(state.appendSystem.exists, false);
  assert.equal(state.appendSystem.content, "");
  assert.equal(state.appendSystem.path, path.join(agentDir, "APPEND_SYSTEM.md"));
  assert.equal(state.appendSystemProject.exists, false);
  assert.equal(state.appendSystemProject.path, path.join(workspace, ".omp", "APPEND_SYSTEM.md"));
});

test("write/read/reset lifecycle handles create, overwrite, whitespace delete and missing reset", () => {
  const agentDir = tempDir("agent-lifecycle");
  const workspace = tempDir("workspace-lifecycle");

  const written = personalization.writePersonalizationFile(agentDir, "append", "APPEND_MARKER_XYZ");
  assert.equal(written.exists, true);
  const appendPath = path.join(agentDir, "APPEND_SYSTEM.md");
  assert.equal(fs.readFileSync(appendPath, "utf8"), "APPEND_MARKER_XYZ");
  assert.equal(fs.readdirSync(agentDir).filter((name) => name.includes(".ompbuddy-tmp-")).length, 0);
  assert.equal(personalization.readPersonalization(agentDir, workspace).appendSystem.content, "APPEND_MARKER_XYZ");

  personalization.writePersonalizationFile(agentDir, "append", "second line\n");
  assert.equal(fs.readFileSync(appendPath, "utf8"), "second line\n");

  personalization.writePersonalizationFile(agentDir, "append", "  \n\t ");
  assert.equal(fs.existsSync(appendPath), false);
  const deletedRead = personalization.readPersonalization(agentDir, workspace);
  assert.equal(deletedRead.appendSystem.exists, false);
  assert.equal(deletedRead.appendSystem.content, "");

  personalization.writePersonalizationFile(agentDir, "personality", "# Persona\nPERSONA_MARKER");
  const personalityPath = path.join(agentDir, "PERSONALITY.md");
  assert.equal(fs.readFileSync(personalityPath, "utf8"), "# Persona\nPERSONA_MARKER");
  assert.equal(
    personalization.readPersonalization(agentDir, workspace).personalityFile.content,
    "# Persona\nPERSONA_MARKER",
  );
  const reset = personalization.resetPersonalizationFile(agentDir, "personality");
  assert.equal(reset.exists, false);
  assert.equal(fs.existsSync(personalityPath), false);
  personalization.resetPersonalizationFile(agentDir, "personality");
  personalization.resetPersonalizationFile(agentDir, "append");
});

test("writePersonalizationFile creates agentDir and rejects invalid kinds and oversize content", () => {
  const parent = tempDir("agent-nested");
  const agentDir = path.join(parent, "nested", "agent");
  personalization.writePersonalizationFile(agentDir, "append", "nested");
  assert.equal(fs.readFileSync(path.join(agentDir, "APPEND_SYSTEM.md"), "utf8"), "nested");

  const before = fs.readdirSync(parent);
  assert.throws(() => personalization.writePersonalizationFile(agentDir, "../PERSONALITY.md", "evil"));
  assert.throws(() => personalization.writePersonalizationFile(agentDir, "other", "evil"));
  assert.throws(() => personalization.resetPersonalizationFile(agentDir, "other"));
  assert.throws(() => personalization.writePersonalizationFile(agentDir, "append", "x".repeat(64 * 1024 + 1)));
  assert.equal(fs.readFileSync(path.join(agentDir, "APPEND_SYSTEM.md"), "utf8"), "nested");
  assert.deepEqual(fs.readdirSync(parent), before);
  assert.equal(fs.existsSync(path.join(parent, "PERSONALITY.md")), false);
});

test("readPersonalization reports workspace project APPEND file and whitespace PERSONALITY file exists", () => {
  const agentDir = tempDir("agent-project");
  const workspace = tempDir("workspace-project");
  fs.mkdirSync(path.join(workspace, ".omp"), { recursive: true });
  const projectPath = path.join(workspace, ".omp", "APPEND_SYSTEM.md");
  fs.writeFileSync(projectPath, "PROJECT_APPEND", "utf8");
  fs.writeFileSync(path.join(agentDir, "PERSONALITY.md"), "   \n", "utf8");

  const state = personalization.readPersonalization(agentDir, workspace);
  assert.equal(state.appendSystemProject.exists, true);
  assert.equal(state.appendSystemProject.path, projectPath);
  assert.equal(state.personalityFile.exists, true);
  assert.equal(state.personalityFile.content, "   \n");
});

test("readPersonalization marks files over 64 KiB as tooLarge and allows reset", () => {
  const agentDir = tempDir("agent-large");
  const workspace = tempDir("workspace-large");
  const largePath = path.join(agentDir, "PERSONALITY.md");
  fs.writeFileSync(largePath, "a".repeat(64 * 1024 + 1), "utf8");

  const state = personalization.readPersonalization(agentDir, workspace);
  assert.equal(state.personalityFile.exists, true);
  assert.equal(state.personalityFile.tooLarge, true);
  assert.equal(state.personalityFile.content, "");
  assert.ok(state.personalityFile.error);

  personalization.resetPersonalizationFile(agentDir, "personality");
  assert.equal(fs.existsSync(largePath), false);
});
