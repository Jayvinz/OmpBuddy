const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const {
  CURRENT_SETUP_VERSION,
  closeSetupWizard,
  defaultSetupState,
  isSetupSuppressed,
  localDateKey,
  readSetupState,
  recordSetupAutoShow,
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

test("setup state defaults to version 0 and is suppressed by OB_SKIP_SETUP", () => {
  const dir = tempDir();
  const fresh = readSetupState(dir, {});
  assert.equal(fresh.version, 1);
  assert.equal(fresh.completedVersion, 0);
  assert.equal(fresh.forced, false);
  assert.equal(fresh.suppressed, false);
  assert.deepEqual(defaultSetupState(true).suppressed, true);
  assert.equal(isSetupSuppressed({ OB_SKIP_SETUP: "1" }), true);
  assert.equal(isSetupSuppressed({ OB_SKIP_SETUP: "yes" }), true);
  assert.equal(isSetupSuppressed({ OB_SKIP_SETUP: "false" }), false);
  assert.equal(isSetupSuppressed({ OB_SKIP_SETUP: "0" }), false);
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

  const today = "2027-01-02";
  assert.equal(decideSetupAutoShow({ ...fresh, autoShowDate: today, autoShowStreak: 1 }, empty, today), "hide");
  assert.equal(decideSetupAutoShow({ ...fresh, autoShowDate: "2027-01-01", autoShowStreak: 1 }, empty, today), "show");
  assert.equal(decideSetupAutoShow({ ...fresh, autoShowDate: "2027-01-01", autoShowStreak: 3 }, empty, today), "hide");
  assert.equal(decideSetupAutoShow({ ...fresh, autoShowDate: "2027-01-01", autoShowStreak: 3 }, ready, today), "silent-complete");
  assert.equal(decideSetupAutoShow({ ...fresh, autoShowDate: today, forced: true }, empty, today), "show");
});

test("recordSetupAutoShow allows one popup per local day and grows the streak on consecutive days", () => {
  const dir = tempDir();
  const at = (iso) => new Date(`${iso}T09:00:00`);
  const first = recordSetupAutoShow(dir, {}, at("2027-01-01"));
  assert.equal(first.autoShowDate, "2027-01-01");
  assert.equal(first.autoShowStreak, 1);
  assert.equal(first.forced, false);
  // Same day: unchanged, no extra write/streak bump.
  const again = recordSetupAutoShow(dir, {}, at("2027-01-01"));
  assert.equal(again.autoShowDate, "2027-01-01");
  assert.equal(again.autoShowStreak, 1);
  // Consecutive days increment the streak.
  assert.equal(recordSetupAutoShow(dir, {}, at("2027-01-02")).autoShowStreak, 2);
  assert.equal(recordSetupAutoShow(dir, {}, at("2027-01-03")).autoShowStreak, 3);
  assert.equal(readSetupState(dir, {}).autoShowStreak, 3);

  // A gap resets the streak to 1.
  const dir2 = tempDir();
  recordSetupAutoShow(dir2, {}, at("2027-01-01"));
  const afterGap = recordSetupAutoShow(dir2, {}, at("2027-01-05"));
  assert.equal(afterGap.autoShowDate, "2027-01-05");
  assert.equal(afterGap.autoShowStreak, 1);
  assert.equal(localDateKey(at("2027-01-05")), "2027-01-05");
});

test("closing the wizard clears forced but keeps auto-show history; reset/completion clears it", () => {
  const dir = tempDir();
  writeSetupState(dir, { forced: true, autoShowDate: "2027-01-02", autoShowStreak: 2 }, {});
  // markSkipped(false) equivalent: empty patch clears forced, preserves auto-show fields.
  const closed = writeSetupState(dir, {}, {});
  assert.equal(closed.forced, false);
  assert.equal(closed.autoShowDate, "2027-01-02");
  assert.equal(closed.autoShowStreak, 2);

  // Manual reset (setupReset): forced once, today marked as shown, streak restarted.
  const reset = writeSetupState(dir, {
    clearSkipped: true,
    forced: true,
    autoShowDate: "2027-01-03",
    autoShowStreak: 0,
  }, {});
  assert.equal(reset.forced, true);
  assert.equal(reset.autoShowDate, "2027-01-03");
  assert.equal(reset.autoShowStreak, 0);

  // Completion / skip-all clear the auto-show history.
  const done = writeSetupState(dir, { completedVersion: CURRENT_SETUP_VERSION, forced: false, clearAutoShow: true }, {});
  assert.equal(done.autoShowDate, undefined);
  assert.equal(done.autoShowStreak, undefined);
  assert.deepEqual(readSetupState(dir, {}), done);
});

test("closeSetupWizard stamps today for legacy forced states without autoShowDate", () => {
  const dir = tempDir();
  fs.writeFileSync(
    path.join(dir, "setup-state.json"),
    JSON.stringify({ version: 1, completedVersion: 0, suppressed: false, forced: true }),
    "utf8",
  );
  const closed = closeSetupWizard(dir, {}, new Date("2027-01-02T09:00:00"));
  assert.equal(closed.forced, false);
  assert.equal(closed.autoShowDate, "2027-01-02");
  assert.equal(closed.autoShowStreak, undefined);

  const dir2 = tempDir();
  writeSetupState(dir2, { forced: true, autoShowDate: "2027-01-01", autoShowStreak: 2 }, {});
  const kept = closeSetupWizard(dir2, {}, new Date("2027-01-02T09:00:00"));
  assert.equal(kept.forced, false);
  assert.equal(kept.autoShowDate, "2027-01-01");
  assert.equal(kept.autoShowStreak, 2);
});

test("initialOnboardingStep skips connected users straight to model selection", () => {
  const { initialOnboardingStep } = loadRendererSetupState();
  assert.equal(initialOnboardingStep({ hasCredentials: false, hasDefaultModel: false }), 1);
  assert.equal(initialOnboardingStep({ hasCredentials: true, hasDefaultModel: false }), 3);
});
