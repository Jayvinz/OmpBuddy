const assert = require("node:assert/strict");
const fs = require("node:fs");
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

function loadRunningSendMode() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/runningSendMode.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error("runningSendMode lib should not require runtime modules");
  });
  return module.exports;
}

test("normalizeRunningSendMode accepts only steer and follow_up", () => {
  const { normalizeRunningSendMode } = loadRunningSendMode();
  assert.equal(normalizeRunningSendMode("steer"), "steer");
  assert.equal(normalizeRunningSendMode("follow_up"), "follow_up");
  assert.equal(normalizeRunningSendMode(undefined), "follow_up");
  assert.equal(normalizeRunningSendMode(null), "follow_up");
  assert.equal(normalizeRunningSendMode("bogus"), "follow_up");
  assert.equal(normalizeRunningSendMode(1), "follow_up");
});

test("queuedSendCommand maps mode to omp RPC type without changing text", () => {
  const { queuedSendCommand } = loadRunningSendMode();
  assert.deepEqual(queuedSendCommand("follow_up", "  queued  "), { type: "follow_up", message: "  queued  " });
  assert.deepEqual(queuedSendCommand("steer", "interject now"), { type: "steer", message: "interject now" });
  assert.deepEqual(queuedSendCommand(undefined, "default"), { type: "follow_up", message: "default" });
  assert.deepEqual(queuedSendCommand("bogus", "fallback"), { type: "follow_up", message: "fallback" });
  const image = { type: "image", data: "abc", mimeType: "image/png" };
  assert.deepEqual(queuedSendCommand("steer", "", [image]), {
    type: "steer",
    message: "",
    images: [image],
  });
});

test("queuedSendLabel and queuedSendTitle follow the configured mode", () => {
  const { queuedSendLabel, queuedSendTitle } = loadRunningSendMode();
  assert.equal(queuedSendLabel("follow_up"), "排队");
  assert.equal(queuedSendLabel("steer"), "插话");
  assert.equal(queuedSendLabel(undefined), "排队");
  assert.equal(queuedSendTitle("follow_up"), "排队发送（当前回合结束后发送）");
  assert.equal(queuedSendTitle("steer"), "插话（立即注入当前任务）");
  assert.equal(queuedSendTitle("bogus"), "排队发送（当前回合结束后发送）");
});

test("settings store normalizes and validates runningSendMode", () => {
  const { normalizeSettings, validateSettingsInput } = require("../out/debug/electron/store.js");
  assert.equal(normalizeSettings({}).runningSendMode, "follow_up");
  assert.equal(normalizeSettings({ runningSendMode: "steer" }).runningSendMode, "steer");
  assert.equal(normalizeSettings({ runningSendMode: "follow_up" }).runningSendMode, "follow_up");
  assert.equal(normalizeSettings({ runningSendMode: "bogus" }).runningSendMode, "follow_up");
  assert.equal(validateSettingsInput({ runningSendMode: "steer" }).length, 0);
  assert.equal(validateSettingsInput({ runningSendMode: "follow_up" }).length, 0);
  assert.equal(validateSettingsInput({ runningSendMode: "bogus" }).some((m) => m.includes("运行中发送方式无效")), true);
});
