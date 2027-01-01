const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const {
  CURRENT_SETUP_VERSION,
  defaultSetupState,
  isSetupSuppressed,
  readSetupState,
  writeSetupState,
} = require("../out/debug/electron/setup-state.js");

const ROOT = path.join(__dirname, "..");

function loadRendererSetupState() {
  const file = path.join(ROOT, "src/lib/setupState.ts");
  const { outputText } = ts.transpileModule(fs.readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const mod = { exports: {} };
  new Function("exports", "module", "require", outputText)(mod.exports, mod, (id) => {
    if (id === "../types") return {};
    throw new Error(`unexpected import: ${id}`);
  });
  return mod.exports;
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-setup-"));
}

test("setup state defaults to version 0 and is suppressed by PB_SKIP_SETUP", () => {
  const dir = tempDir();
  const fresh = readSetupState(dir, {});
  assert.equal(fresh.version, 1);
  assert.equal(fresh.completedVersion, 0);
  assert.equal(fresh.forced, false);
  assert.equal(fresh.suppressed, false);
  assert.deepEqual(defaultSetupState(true).suppressed, true);
  assert.equal(isSetupSuppressed({ PB_SKIP_SETUP: "1" }), true);
  assert.equal(isSetupSuppressed({ PB_SKIP_SETUP: "yes" }), true);
  assert.equal(isSetupSuppressed({ PB_SKIP_SETUP: "false" }), false);
  assert.equal(isSetupSuppressed({ PB_SKIP_SETUP: "0" }), false);
});

test("setup state persists completion, skip and forced reset atomically", () => {
  const dir = tempDir();
  writeSetupState(dir, { skippedVersion: CURRENT_SETUP_VERSION }, {});
  assert.equal(readSetupState(dir, {}).skippedVersion, CURRENT_SETUP_VERSION);

  const forced = writeSetupState(dir, { clearSkipped: true, forced: true }, {});
  assert.equal(forced.forced, true);
  assert.equal(forced.skippedVersion, undefined);

  const completed = writeSetupState(dir, { completedVersion: CURRENT_SETUP_VERSION, forced: false }, {});
  assert.equal(completed.completedVersion, CURRENT_SETUP_VERSION);
  assert.equal(completed.forced, false);
  assert.deepEqual(readSetupState(dir, {}), completed);
});

test("corrupt setup-state.json is preserved and falls back to defaults", () => {
  const dir = tempDir();
  const file = path.join(dir, "setup-state.json");
  fs.writeFileSync(file, "{not-json", "utf8");
  const state = readSetupState(dir, {});
  assert.equal(state.completedVersion, 0);
  assert.ok(fs.readdirSync(dir).some((name) => name.startsWith("setup-state.json.corrupt-")));
});

test("decideSetupAutoShow covers version, env, skip, forced and readiness rules", () => {
  const { CURRENT_SETUP_VERSION: rendererVersion, decideSetupAutoShow } = loadRendererSetupState();
  assert.equal(rendererVersion, CURRENT_SETUP_VERSION);
  const fresh = { version: 1, completedVersion: 0, forced: false, suppressed: false };
  const empty = { hasCredentials: false, hasDefaultModel: false };
  const ready = { hasCredentials: true, hasDefaultModel: true };
  assert.equal(decideSetupAutoShow(fresh, empty), "show");
  assert.equal(decideSetupAutoShow(fresh, { hasCredentials: true, hasDefaultModel: false }), "show");
  assert.equal(decideSetupAutoShow(fresh, { hasCredentials: false, hasDefaultModel: true }), "show");
  assert.equal(decideSetupAutoShow(fresh, ready), "silent-complete");
  assert.equal(decideSetupAutoShow({ ...fresh, skippedVersion: CURRENT_SETUP_VERSION }, empty), "hide");
  assert.equal(decideSetupAutoShow({ ...fresh, completedVersion: CURRENT_SETUP_VERSION }, empty), "hide");
  assert.equal(decideSetupAutoShow({ ...fresh, suppressed: true }, empty), "hide");
  assert.equal(decideSetupAutoShow({ ...fresh, forced: true }, ready), "show");
});

test("initialOnboardingStep skips connected users straight to model selection", () => {
  const { initialOnboardingStep } = loadRendererSetupState();
  assert.equal(initialOnboardingStep({ hasCredentials: false, hasDefaultModel: false }), 1);
  assert.equal(initialOnboardingStep({ hasCredentials: true, hasDefaultModel: false }), 3);
});
