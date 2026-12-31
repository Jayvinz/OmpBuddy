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


function loadTs(relativePath, deps = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    if (id === "./locale") return { formatDateTime: (value, _lang, options) => new Date(value).toLocaleTimeString("zh-CN", options), formatNumber: (n) => String(n) };
    if (id in deps) return deps[id];
    throw new Error(`${relativePath} should not require runtime module ${id}`);
  });
  return module.exports;
}

function loadGoalLoop() {
  const messages = loadTs("src/lib/messages.ts");
  const contextUsage = loadTs("src/lib/contextUsage.ts", { "./messages": messages });
  return loadTs("src/lib/goalLoop.ts", { "./contextUsage": contextUsage });
}

test("parseGoalUpdatedFrame prefers state and handles null or goal-only frames", () => {
  const { parseGoalUpdatedFrame } = loadGoalLoop();
  const goal = {
    id: "g1",
    objective: "ship it",
    status: "active",
    tokensUsed: 10,
    timeUsedSeconds: 2,
    createdAt: 1,
    updatedAt: 2,
  };
  const state = { enabled: true, mode: "active", goal };

  assert.deepEqual(parseGoalUpdatedFrame({ type: "goal_updated", goal, state }), state);
  assert.equal(parseGoalUpdatedFrame({ type: "goal_updated", goal: null }), null);
  assert.equal(parseGoalUpdatedFrame({ type: "goal_updated", goal: null, state: null }), null);
  assert.deepEqual(parseGoalUpdatedFrame({ type: "goal_updated", goal }), {
    enabled: true,
    mode: "active",
    goal,
  });
  assert.equal(parseGoalUpdatedFrame({ type: "goal_updated" }), undefined);
  assert.equal(parseGoalUpdatedFrame(null), undefined);
});

test("parseLoopUpdatedFrame handles null, object and malformed frames", () => {
  const { parseLoopUpdatedFrame } = loadGoalLoop();
  const loop = { state: "running", limit: { kind: "iterations", initial: 3, remaining: 2 } };
  assert.equal(parseLoopUpdatedFrame({ type: "loop_updated", loop: null }), null);
  assert.deepEqual(parseLoopUpdatedFrame({ type: "loop_updated", loop }), loop);
  assert.equal(parseLoopUpdatedFrame({ type: "loop_updated" }), undefined);
  assert.equal(parseLoopUpdatedFrame("nope"), undefined);
});

test("continuationModesWithRpc preserves existing values and skips when rpc is effective", () => {
  const { continuationModesWithRpc } = loadGoalLoop();
  assert.equal(continuationModesWithRpc(["interactive", "rpc"], ["interactive"]), null);
  assert.equal(continuationModesWithRpc(undefined, ["interactive", "rpc"]), null);
  assert.deepEqual(continuationModesWithRpc(["interactive"], ["interactive"]), ["interactive", "rpc"]);
  assert.deepEqual(continuationModesWithRpc(["interactive"], undefined), ["interactive", "rpc"]);
  assert.deepEqual(continuationModesWithRpc(undefined, undefined), ["interactive", "rpc"]);
  assert.deepEqual(continuationModesWithRpc("bad", ["interactive", "custom"]), ["interactive", "custom", "rpc"]);
  // An explicit empty list disables continuation; keep it empty and only add rpc.
  assert.deepEqual(continuationModesWithRpc([], []), ["rpc"]);
  assert.deepEqual(continuationModesWithRpc([], undefined), ["rpc"]);
});

test("isGoalCreateCommand mirrors omp /goal subcommand parsing", () => {
  const { isGoalCreateCommand } = loadGoalLoop();
  assert.equal(isGoalCreateCommand("/goal ship the release"), true);
  assert.equal(isGoalCreateCommand("/goal set ship the release"), true);
  assert.equal(isGoalCreateCommand("/goal SET ship it"), true);
  assert.equal(isGoalCreateCommand("/goal:ship it"), true);
  assert.equal(isGoalCreateCommand("/goal set"), false);
  assert.equal(isGoalCreateCommand("/goal"), false);
  assert.equal(isGoalCreateCommand("/goal   "), false);
  assert.equal(isGoalCreateCommand("/goal show"), false);
  assert.equal(isGoalCreateCommand("/goal pause"), false);
  assert.equal(isGoalCreateCommand("/goal resume"), false);
  assert.equal(isGoalCreateCommand("/goal drop"), false);
  assert.equal(isGoalCreateCommand("/goal budget 1000"), false);
  assert.equal(isGoalCreateCommand("/goal BUDGET 1000"), false);
  assert.equal(isGoalCreateCommand("/goal show me the money"), false);
  assert.equal(isGoalCreateCommand(" /goal ship it"), false);
  assert.equal(isGoalCreateCommand("/goals ship it"), false);
  assert.equal(isGoalCreateCommand("/Goal ship it"), false);
  assert.equal(isGoalCreateCommand("please /goal ship it"), false);
});

test("goal formatting handles budget progress, tokens and duration", () => {
  const { goalStatusMeta, goalBudgetPercent, formatGoalTokens, formatGoalDuration } = loadGoalLoop();
  assert.deepEqual(goalStatusMeta("active"), { label: "进行中", tone: "ok" });
  assert.deepEqual(goalStatusMeta("budget-limited"), { label: "预算用尽", tone: "warn" });
  assert.equal(goalBudgetPercent({ tokenBudget: 1000, tokensUsed: 250 }), 25);
  assert.equal(goalBudgetPercent({ tokenBudget: 1000, tokensUsed: 1500 }), 100);
  assert.equal(goalBudgetPercent({ tokensUsed: 10 }), null);
  assert.equal(goalBudgetPercent({ tokenBudget: 0, tokensUsed: 10 }), null);
  assert.equal(formatGoalTokens({ tokensUsed: 1200 }), "1.2K");
  assert.equal(formatGoalTokens({ tokensUsed: 1200, tokenBudget: 50000 }), "1.2K / 50.0K");
  assert.equal(formatGoalDuration(0), "0 秒");
  assert.equal(formatGoalDuration(45), "45 秒");
  assert.equal(formatGoalDuration(125), "2 分 5 秒");
  assert.equal(formatGoalDuration(3660), "1 小时 1 分");
});

test("loop labels cover iteration, duration and condition limits", () => {
  const { loopStateMeta, loopLimitText, loopConditionText } = loadGoalLoop();
  assert.deepEqual(loopStateMeta("running"), { label: "循环运行中", tone: "ok" });
  assert.deepEqual(loopStateMeta("paused"), { label: "循环已暂停", tone: "warn" });
  assert.equal(loopLimitText({ kind: "iterations", initial: 5, remaining: 3 }), "剩余 3 / 5 次");
  const now = new Date("2026-12-31T10:00:00").getTime();
  assert.equal(loopLimitText({ kind: "duration", durationMs: 60000, deadlineMs: now + 60000 }, now), "截止 10:01");
  assert.equal(loopLimitText({ kind: "duration", durationMs: 60000, deadlineMs: now - 1 }, now), "已到期");
  assert.equal(loopLimitText(undefined), "");
  assert.equal(loopConditionText({ command: "npm test", until: true }), "直到成功 · npm test");
  assert.equal(loopConditionText({ command: "npm test", until: false }), "直到失败 · npm test");
  assert.equal(loopConditionText(undefined), "");
});
