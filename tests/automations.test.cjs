const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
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
  parseCron,
  nextOccurrenceAfter,
  normalizeAutomationDraft,
  resolveSaveState,
} = require("../out/debug/electron/automations/schedule.js");
const {
  AutomationStore,
  normalizeAutomationsFile,
  pruneAutomationRuns,
} = require("../out/debug/electron/automations/store.js");
const { executeRun } = require("../out/debug/electron/automations/runner.js");
const { AutomationService } = require("../out/debug/electron/automations/service.js");

function loadTs(relativePath, deps = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    if (id in deps) return deps[id];
    throw new Error(`${relativePath} should not require runtime module ${id}`);
  });
  return module.exports;
}

async function waitFor(fn, timeoutMs = 15000, interval = 25) {
  const start = Date.now();
  for (;;) {
    const value = await fn();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timeout");
    await new Promise((resolve) => setTimeout(resolve, interval));
  }
}

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test("parseCron accepts standard expressions and rejects malformed ones", () => {
  const parsed = parseCron("*/10 9-17 1,15 * 1-5");
  assert.deepEqual(parsed.minutes, [0, 10, 20, 30, 40, 50]);
  assert.deepEqual(parsed.hours, [9, 10, 11, 12, 13, 14, 15, 16, 17]);
  assert.deepEqual([...parsed.daysOfMonth].sort((a, b) => a - b), [1, 15]);
  assert.deepEqual([...parsed.daysOfWeek].sort((a, b) => a - b), [1, 2, 3, 4, 5]);
  assert.equal(parseCron("0 0 * * 7").daysOfWeek.has(0), true);

  assert.throws(() => parseCron(""), /不能为空/);
  assert.throws(() => parseCron("0 9 * *"), /5 个字段/);
  assert.throws(() => parseCron("60 9 * * *"), /越界/);
  assert.throws(() => parseCron("0 24 * * *"), /越界/);
  assert.throws(() => parseCron("0 0 0 * *"), /越界/);
  assert.throws(() => parseCron("0 0 32 * *"), /越界/);
  assert.throws(() => parseCron("0 0 * 13 *"), /越界/);
  assert.throws(() => parseCron("*/0 * * * *"), /步长/);
  assert.throws(() => parseCron("5-1 * * * *"), /倒置/);
  assert.throws(() => parseCron("a * * * *"), /无效/);
  assert.throws(() => parseCron("0 0 1-5/2 * 1/0"), /步长/);
});

test("nextOccurrenceAfter handles daily, weekly, weekday, monthly and hourly schedules", () => {
  const utc = "UTC";
  const base = Date.UTC(2026, 0, 1, 10, 30); // Thu 2026-01-01 10:30 UTC
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "0 9 * * *" }, base, utc),
    Date.UTC(2026, 0, 2, 9, 0),
  );
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "30 8 * * 1,3,5" }, base, utc),
    Date.UTC(2026, 0, 2, 8, 30), // Fri
  );
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "0 9 * * 1-5" }, Date.UTC(2026, 0, 2, 10, 0), utc),
    Date.UTC(2026, 0, 5, 9, 0), // Monday
  );
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "0 9 15 * *" }, base, utc),
    Date.UTC(2026, 0, 15, 9, 0),
  );
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "15 * * * *" }, base, utc),
    Date.UTC(2026, 0, 1, 11, 15),
  );
  // Strictly greater than `after`: matching minute returns the next one.
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "0 9 * * *" }, Date.UTC(2026, 0, 2, 9, 0), utc),
    Date.UTC(2026, 0, 3, 9, 0),
  );
  // Month/year rollover.
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "0 0 1 * *" }, Date.UTC(2026, 11, 15), utc),
    Date.UTC(2027, 0, 1, 0, 0),
  );
});

test("nextOccurrenceAfter handles leap day and never-matching schedules", () => {
  const utc = "UTC";
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "0 0 29 2 *" }, Date.UTC(2024, 2, 1), utc),
    Date.UTC(2028, 1, 29, 0, 0),
  );
  assert.equal(nextOccurrenceAfter({ kind: "cron", expression: "0 0 30 2 *" }, Date.UTC(2026, 0, 1), utc), null);
});

test("nextOccurrenceAfter respects IANA timezones and DST", () => {
  // 09:00 Asia/Shanghai = 01:00 UTC
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "0 9 * * *" }, Date.UTC(2026, 0, 1, 0, 0), "Asia/Shanghai"),
    Date.UTC(2026, 0, 1, 1, 0),
  );
  // Spring forward (2026-03-08 02:00 -> 03:00 in America/New_York): 02:30 does not exist, skip that day.
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "30 2 * * *" }, Date.UTC(2026, 2, 7, 12, 0), "America/New_York"),
    Date.UTC(2026, 2, 9, 6, 30), // 02:30 EDT
  );
  // Fall back (2026-11-01 02:00 -> 01:00): 01:30 happens twice, run only the first occurrence.
  const first = nextOccurrenceAfter(
    { kind: "cron", expression: "30 1 * * *" },
    Date.UTC(2026, 9, 31, 12, 0),
    "America/New_York",
  );
  assert.equal(first, Date.UTC(2026, 10, 1, 5, 30)); // 01:30 EDT
  assert.equal(
    nextOccurrenceAfter({ kind: "cron", expression: "30 1 * * *" }, first, "America/New_York"),
    Date.UTC(2026, 10, 2, 6, 30), // next day 01:30 EST
  );
});

test("nextOccurrenceAfter handles once and interval schedules", () => {
  assert.equal(nextOccurrenceAfter({ kind: "once", at: 5000 }, 4999, "UTC"), 5000);
  assert.equal(nextOccurrenceAfter({ kind: "once", at: 5000 }, 5000, "UTC"), null);
  const anchor = 1_000_000;
  const period = 5 * 60_000;
  assert.equal(
    nextOccurrenceAfter({ kind: "interval", everyMinutes: 5, anchorAt: anchor }, anchor - 1000, "UTC"),
    anchor + period,
  );
  assert.equal(
    nextOccurrenceAfter({ kind: "interval", everyMinutes: 5, anchorAt: anchor }, anchor + period, "UTC"),
    anchor + 2 * period,
  );
  assert.equal(
    nextOccurrenceAfter({ kind: "interval", everyMinutes: 5, anchorAt: anchor }, anchor + period + 1, "UTC"),
    anchor + 2 * period,
  );
});

test("normalizeAutomationDraft validates fields and workspace", () => {
  const dir = tempDir("pibbuddy-auto-draft-");
  try {
    const now = Date.UTC(2026, 0, 1, 0, 0);
    const base = {
      name: "测试任务",
      action: { kind: "prompt", prompt: "做点什么", sessionMode: "new" },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: now },
      timezone: "UTC",
    };
    const opts = { now, systemTz: "UTC", workspaceExists: (ws) => fs.existsSync(ws) && fs.statSync(ws).isDirectory() };
    const normalized = normalizeAutomationDraft(base, opts);
    assert.equal(normalized.name, "测试任务");
    assert.equal(normalized.missedGraceMinutes, 60);
    assert.equal(normalized.status, "active");
    assert.equal(normalized.timezone, "UTC");

    assert.throws(() => normalizeAutomationDraft({ ...base, name: "  " }, opts), /名称不能为空/);
    assert.throws(() => normalizeAutomationDraft({ ...base, name: "x".repeat(101) }, opts), /不能超过 100/);
    assert.throws(() => normalizeAutomationDraft({ ...base, action: { kind: "prompt", prompt: "" } }, opts), /提示词不能为空/);
    assert.throws(() => normalizeAutomationDraft({ ...base, action: { kind: "shell", command: " " } }, opts), /命令不能为空/);
    assert.throws(() => normalizeAutomationDraft({ ...base, action: { kind: "prompt", prompt: "x", model: "badmodel" } }, opts), /provider\/model/);
    assert.throws(() => normalizeAutomationDraft({ ...base, action: { kind: "unknown" } }, opts), /动作类型无效/);
    assert.throws(() => normalizeAutomationDraft({ ...base, workspace: "relative/path" }, opts), /绝对路径/);
    assert.throws(() => normalizeAutomationDraft({ ...base, workspace: path.join(dir, "missing") }, opts), /工作区不存在/);
    assert.throws(
      () => normalizeAutomationDraft({ ...base, schedule: { kind: "once", at: now - 1 } }, opts),
      /必须晚于当前时间/,
    );
    assert.throws(
      () => normalizeAutomationDraft({ ...base, schedule: { kind: "interval", everyMinutes: 4, anchorAt: now } }, opts),
      /间隔必须在 5 到 10080/,
    );
    assert.throws(
      () => normalizeAutomationDraft({ ...base, schedule: { kind: "interval", everyMinutes: 10081, anchorAt: now } }, opts),
      /间隔必须在 5 到 10080/,
    );
    assert.throws(
      () => normalizeAutomationDraft({ ...base, schedule: { kind: "cron", expression: "0 0 30 2 *" } }, opts),
      /永不触发/,
    );
    assert.throws(
      () => normalizeAutomationDraft({ ...base, schedule: { kind: "cron", expression: "bad" } }, opts),
      /5 个字段/,
    );
    assert.throws(() => normalizeAutomationDraft({ ...base, timezone: "Mars/Olympus" }, opts), /无效的时区/);
    assert.throws(() => normalizeAutomationDraft({ ...base, missedGraceMinutes: 1441 }, opts), /错过宽限/);
    assert.throws(() => normalizeAutomationDraft({ ...base, missedGraceMinutes: -1 }, opts), /错过宽限/);
    assert.throws(() => normalizeAutomationDraft({ ...base, expiresAt: now }, opts), /有效期结束时间/);
    assert.throws(
      () => normalizeAutomationDraft({ ...base, precheck: { command: "echo hi", timeoutSeconds: 0 } }, opts),
      /预检超时/,
    );
    assert.deepEqual(normalizeAutomationDraft({ ...base, precheck: { command: " echo hi " } }, opts).precheck, {
      command: "echo hi",
      timeoutSeconds: 60,
    });
    assert.equal(normalizeAutomationDraft({ ...base, precheck: { command: "  " } }, opts).precheck, undefined);
    assert.deepEqual(
      normalizeAutomationDraft({ ...base, action: { kind: "prompt", prompt: "hi", sessionMode: "reuse", model: "openai/gpt-5" } }, opts).action,
      { kind: "prompt", prompt: "hi", sessionMode: "reuse", model: "openai/gpt-5" },
    );
    // Keeping the original once timestamp while editing other fields is allowed.
    const existing = {
      id: "a1",
      name: "old",
      action: { kind: "shell", command: "echo 1" },
      workspace: dir,
      schedule: { kind: "once", at: now - 1000 },
      timezone: "UTC",
      missedGraceMinutes: 60,
      status: "done",
      nextRunAt: null,
      createdAt: now - 5000,
      updatedAt: now - 1000,
    };
    const kept = normalizeAutomationDraft(
      { ...base, action: { kind: "shell", command: "echo 1" }, schedule: { kind: "once", at: now - 1000 } },
      { ...opts, existing },
    );
    assert.equal(kept.schedule.at, now - 1000);
    // Keeping an already-expired expiry while editing is allowed; a different past value is rejected.
    const expiredExisting = { ...existing, expiresAt: now - 60_000, status: "done" };
    const keptExpired = normalizeAutomationDraft(
      {
        ...base,
        action: { kind: "shell", command: "echo 1" },
        schedule: { kind: "once", at: now - 1000 },
        expiresAt: now - 60_000,
      },
      { ...opts, existing: expiredExisting },
    );
    assert.equal(keptExpired.expiresAt, now - 60_000);
    assert.throws(
      () =>
        normalizeAutomationDraft(
          {
            ...base,
            action: { kind: "shell", command: "echo 1" },
            schedule: { kind: "once", at: now - 1000 },
            expiresAt: now - 30_000,
          },
          { ...opts, existing: expiredExisting },
        ),
      /有效期结束时间/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("resolveSaveState computes nextRunAt, pause, done and expiry", () => {
  const now = 1_000_000;
  const draft = {
    name: "n",
    action: { kind: "shell", command: "echo 1" },
    workspace: "C:\\ws",
    schedule: { kind: "interval", everyMinutes: 10, anchorAt: now },
    timezone: "UTC",
    missedGraceMinutes: 60,
    status: "active",
  };
  const fresh = resolveSaveState({ draft, now });
  assert.equal(fresh.status, "active");
  assert.equal(fresh.nextRunAt, now + 10 * 60_000);

  const existing = {
    id: "a1",
    name: "n",
    action: { kind: "shell", command: "echo 1" },
    workspace: "C:\\ws",
    schedule: { kind: "interval", everyMinutes: 10, anchorAt: now },
    timezone: "UTC",
    missedGraceMinutes: 60,
    status: "active",
    nextRunAt: now + 5 * 60_000,
    createdAt: now - 1000,
    updatedAt: now - 1000,
  };
  // Unchanged active schedule keeps its existing nextRunAt.
  assert.deepEqual(resolveSaveState({ draft, existing, now }), { status: "active", nextRunAt: now + 5 * 60_000 });
  // Paused keeps nextRunAt for display.
  assert.deepEqual(
    resolveSaveState({ draft: { ...draft, status: "paused" }, existing, now }),
    { status: "paused", nextRunAt: now + 5 * 60_000 },
  );
  // Paused recomputes nextRunAt when the schedule changes.
  assert.deepEqual(
    resolveSaveState({
      draft: { ...draft, status: "paused", schedule: { kind: "interval", everyMinutes: 20, anchorAt: now } },
      existing,
      now,
    }),
    { status: "paused", nextRunAt: now + 20 * 60_000 },
  );
  // Expiry before the next occurrence marks the automation done.
  assert.deepEqual(
    resolveSaveState({ draft: { ...draft, expiresAt: now + 60_000 }, existing, now }),
    { status: "done", nextRunAt: null },
  );
  // Editing a done once automation to a future time reactivates it.
  const doneOnce = {
    ...existing,
    schedule: { kind: "once", at: now - 5000 },
    status: "done",
    nextRunAt: null,
  };
  assert.deepEqual(
    resolveSaveState({ draft: { ...draft, schedule: { kind: "once", at: now + 60_000 } }, existing: doneOnce, now }),
    { status: "active", nextRunAt: now + 60_000 },
  );
});

test("normalizeAutomationsFile drops invalid entries, orphan runs and duplicates", () => {
  const now = Date.now();
  const validAutomation = {
    id: "a1",
    name: "ok",
    action: { kind: "shell", command: "echo hi" },
    workspace: "C:\\ws",
    schedule: { kind: "interval", everyMinutes: 30, anchorAt: now },
    timezone: "UTC",
    missedGraceMinutes: 60,
    status: "active",
    nextRunAt: now + 60_000,
    createdAt: now,
    updatedAt: now,
  };
  const normalized = normalizeAutomationsFile({
    version: 1,
    automations: [
      validAutomation,
      validAutomation,
      { ...validAutomation, id: "bad-schedule", schedule: { kind: "cron", expression: "nope" } },
      { ...validAutomation, id: "bad-action", action: { kind: "prompt", prompt: "" } },
      { ...validAutomation, id: "clamped", missedGraceMinutes: 99999, timezone: "Invalid/Zone" },
    ],
    runs: [
      { id: "r1", automationId: "a1", trigger: "manual", scheduledFor: now, status: "completed", createdAt: now },
      { id: "r2", automationId: "missing", trigger: "manual", scheduledFor: now, status: "completed", createdAt: now },
      { id: "r3", automationId: "a1", trigger: "manual", scheduledFor: now, status: "bogus", createdAt: now },
    ],
  });
  assert.equal(normalized.automations.length, 2);
  assert.equal(normalized.automations[1].id, "clamped");
  assert.equal(normalized.automations[1].missedGraceMinutes, 60);
  assert.ok(normalized.automations[1].timezone);
  assert.deepEqual(normalized.runs.map((run) => run.id), ["r1"]);
});

test("pruneAutomationRuns keeps 100 newest terminal runs and protects active runs", () => {
  const base = Date.now();
  const runs = [];
  for (let i = 0; i < 105; i += 1) {
    runs.push({
      id: `r${i}`,
      automationId: "a1",
      trigger: "scheduled",
      scheduledFor: base + i,
      status: "completed",
      createdAt: base + i,
    });
  }
  runs.push({
    id: "active",
    automationId: "a1",
    trigger: "manual",
    scheduledFor: base + 999,
    status: "running",
    createdAt: base - 1,
  });
  const pruned = pruneAutomationRuns(runs);
  assert.equal(pruned.length, 100);
  assert.ok(pruned.some((run) => run.id === "active"));
  assert.ok(pruned.some((run) => run.id === "r104"));
  assert.ok(!pruned.some((run) => run.id === "r0"));
});

test("AutomationStore persists, backs up corrupt files and drops deleted automation runs", () => {
  const dir = tempDir("pibbuddy-auto-store-");
  try {
    const store = new AutomationStore(dir);
    assert.deepEqual(store.automations, []);
    const now = Date.now();
    store.automations.push({
      id: "a1",
      name: "n",
      action: { kind: "shell", command: "echo 1" },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: now },
      timezone: "UTC",
      missedGraceMinutes: 60,
      status: "active",
      nextRunAt: now + 60_000,
      createdAt: now,
      updatedAt: now,
    });
    store.runs.push({ id: "r1", automationId: "a1", trigger: "manual", scheduledFor: now, status: "completed", createdAt: now });
    store.save();
    assert.ok(fs.existsSync(path.join(dir, "automations.json")));
    const reloaded = new AutomationStore(dir);
    assert.equal(reloaded.automations.length, 1);
    assert.equal(reloaded.runs.length, 1);
    // Removing the automation also drops its runs on save.
    reloaded.automations = [];
    reloaded.save();
    const afterDelete = new AutomationStore(dir);
    assert.equal(afterDelete.automations.length, 0);
    assert.equal(afterDelete.runs.length, 0);

    // Corrupt file: backed up as .corrupt-* and starts empty with a warning.
    fs.writeFileSync(path.join(dir, "automations.json"), "{not json", "utf8");
    const corrupt = new AutomationStore(dir);
    assert.equal(corrupt.automations.length, 0);
    assert.match(corrupt.recoveryWarning ?? "", /automations\.json 无法读取/);
    const files = fs.readdirSync(dir);
    assert.ok(files.some((name) => name.startsWith("automations.json.corrupt-")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function shellAutomation(overrides = {}) {
  const now = Date.now();
  return {
    id: "a1",
    name: "shell",
    action: { kind: "shell", command: 'node -e "console.log(\'auto-ok\')"' },
    workspace: process.cwd(),
    schedule: { kind: "interval", everyMinutes: 30, anchorAt: now },
    timezone: "UTC",
    missedGraceMinutes: 60,
    status: "active",
    nextRunAt: now + 60_000,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function runContext(automation, overrides = {}) {
  const controller = new AbortController();
  return {
    controller,
    ctx: {
      automation,
      run: {
        id: "run1",
        automationId: automation.id,
        trigger: "manual",
        scheduledFor: Date.now(),
        status: "pending",
        createdAt: Date.now(),
      },
      kernelFactory: () => {
        throw new Error("unexpected kernel creation");
      },
      getDefaultModel: async () => null,
      statusStore: { set() {} },
      update() {},
      addPendingUi() {},
      removePendingUi() {},
      clearPendingUi() {},
      registerRespond() {},
      onSessionId() {},
      signal: controller.signal,
      timeoutMs: 15_000,
      ...overrides,
    },
  };
}

test("executeRun runs shell commands and maps exit codes", async () => {
  const ok = await executeRun(runContext(shellAutomation()).ctx);
  assert.equal(ok.status, "completed");
  assert.match(ok.output ?? "", /auto-ok/);

  const fail = await executeRun(
    runContext(shellAutomation({ action: { kind: "shell", command: 'node -e "process.exit(3)"' } })).ctx,
  );
  assert.equal(fail.status, "failed");
  assert.match(fail.error ?? "", /命令退出码 3/);

  const missing = await executeRun(
    runContext(shellAutomation({ workspace: path.join(os.tmpdir(), "ompbuddy-no-such-ws-xyz") })).ctx,
  );
  assert.equal(missing.status, "failed");
  assert.match(missing.error ?? "", /工作区不存在/);
});

test("executeRun precheck skips scheduled runs but manual runs bypass it", async () => {
  const failingPrecheck = { command: 'node -e "console.error(\'pre-fail\'); process.exit(1)"', timeoutSeconds: 10 };
  const scheduled = runContext(shellAutomation({ precheck: failingPrecheck }));
  scheduled.ctx.run.trigger = "scheduled";
  const skipped = await executeRun(scheduled.ctx);
  assert.equal(skipped.status, "skipped");
  assert.match(skipped.error ?? "", /预检未通过（退出码 1）/);
  assert.equal(skipped.precheck?.exitCode, 1);
  assert.match(skipped.precheck?.output ?? "", /pre-fail/);

  const manual = runContext(shellAutomation({ precheck: failingPrecheck }));
  const bypassed = await executeRun(manual.ctx);
  assert.equal(bypassed.status, "completed");
  assert.equal(bypassed.precheck, undefined);

  const passing = runContext(
    shellAutomation({ precheck: { command: 'node -e "process.exit(0)"', timeoutSeconds: 10 } }),
  );
  passing.ctx.run.trigger = "scheduled";
  const completed = await executeRun(passing.ctx);
  assert.equal(completed.status, "completed");
  assert.equal(completed.precheck?.exitCode, 0);
});

test("executeRun aborts and times out shell commands", async () => {
  const abortable = runContext(
    shellAutomation({ action: { kind: "shell", command: 'node -e "setTimeout(() => {}, 10000)"' } }),
  );
  setTimeout(() => abortable.controller.abort(), 150);
  const aborted = await executeRun(abortable.ctx);
  assert.equal(aborted.status, "aborted");

  const timedOut = await executeRun(
    runContext(shellAutomation({ action: { kind: "shell", command: 'node -e "setTimeout(() => {}, 10000)"' } }), {
      timeoutMs: 200,
    }).ctx,
  );
  assert.equal(timedOut.status, "failed");
  assert.match(timedOut.error ?? "", /运行超时/);
});

test("AutomationService runs shell automations via runNow and records outcome", async () => {
  const dir = tempDir("pibbuddy-auto-svc-");
  const service = new AutomationService({
    userDataDir: dir,
    kernelFactory: () => {
      throw new Error("unexpected kernel creation");
    },
    getDefaultModel: async () => null,
    statusStore: { set() {} },
    tickMs: 60_000,
  });
  try {
    const automation = service.save({
      name: "立即运行",
      action: { kind: "shell", command: 'node -e "console.log(\'svc-ok\')"' },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: Date.now() },
      timezone: "UTC",
    });
    const nextRunAt = automation.nextRunAt;
    const run = service.runNow(automation.id);
    assert.equal(run.trigger, "manual");
    const finished = await waitFor(() => {
      const current = service.snapshot().runs.find((item) => item.id === run.id);
      return current && current.status === "completed" ? current : null;
    });
    assert.match(finished.output ?? "", /svc-ok/);
    assert.ok(finished.finishedAt >= finished.startedAt);
    const snap = service.snapshot();
    const stored = snap.automations.find((item) => item.id === automation.id);
    assert.equal(stored.lastOutcome, "completed");
    assert.equal(stored.nextRunAt, nextRunAt);
    assert.equal(stored.status, "active");

    // runNow is rejected while another run of the same automation is active.
    const slow = service.save({
      name: "慢任务",
      action: { kind: "shell", command: 'node -e "setTimeout(() => {}, 1500)"' },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: Date.now() },
      timezone: "UTC",
    });
    service.runNow(slow.id);
    assert.throws(() => service.runNow(slow.id), /正在运行中/);
    const slowRun = service.snapshot().runs.find((item) => item.automationId === slow.id);
    const cancelled = await service.cancelRun(slowRun.id);
    assert.equal(cancelled.status, "aborted");

    // Pause / resume and validation errors.
    const paused = service.setStatus(automation.id, "paused");
    assert.equal(paused.status, "paused");
    const resumed = service.setStatus(automation.id, "active");
    assert.equal(resumed.status, "active");
    assert.ok(resumed.nextRunAt > Date.now());
    assert.throws(() => service.setStatus(automation.id, "bogus"), /状态无效/);
    assert.throws(() => service.save({ name: "" }), /名称不能为空/);

    // Delete removes the automation and its runs.
    await service.delete(automation.id);
    const afterDelete = service.snapshot();
    assert.ok(!afterDelete.automations.some((item) => item.id === automation.id));
    assert.ok(!afterDelete.runs.some((item) => item.automationId === automation.id));
  } finally {
    service.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AutomationService scheduler claims once runs, skips beyond grace and reconciles interruptions", async () => {
  const dir = tempDir("pibbuddy-auto-sched-");
  let service = new AutomationService({
    userDataDir: dir,
    kernelFactory: () => {
      throw new Error("unexpected kernel creation");
    },
    getDefaultModel: async () => null,
    statusStore: { set() {} },
    tickMs: 40,
  });
  try {
    const onceAt = Date.now() + 160;
    const once = service.save({
      name: "单次",
      action: { kind: "shell", command: 'node -e "console.log(\'once-ok\')"' },
      workspace: dir,
      schedule: { kind: "once", at: onceAt },
      timezone: "UTC",
    });
    assert.equal(once.status, "active");
    assert.equal(once.nextRunAt, onceAt);
    service.start();
    const done = await waitFor(() => {
      const current = service.snapshot().automations.find((item) => item.id === once.id);
      const runs = service.snapshot().runs.filter((item) => item.automationId === once.id);
      return current?.status === "done" && runs.length === 1 && runs[0].status === "completed" ? { current, runs } : null;
    });
    assert.equal(done.current.nextRunAt, null);
    assert.equal(done.runs[0].trigger, "scheduled");
    assert.equal(done.runs[0].scheduledFor, onceAt);
    assert.throws(() => service.runNow(once.id), /单次任务已完成/);
    service.stop();

    // Missed within grace -> catch-up run; missed beyond grace -> skipped.
    const interval = service.save({
      name: "间隔",
      action: { kind: "shell", command: 'node -e "console.log(\'catchup\')"' },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: Date.now() },
      timezone: "UTC",
    });
    service.stop();
    const file = path.join(dir, "automations.json");
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    const target = data.automations.find((item) => item.id === interval.id);
    target.nextRunAt = Date.now() - 10 * 60_000;
    data.runs.push({
      id: "stale-run",
      automationId: interval.id,
      trigger: "scheduled",
      scheduledFor: Date.now() - 60_000,
      status: "running",
      createdAt: Date.now() - 60_000,
      startedAt: Date.now() - 59_000,
    });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");

    service = new AutomationService({
      userDataDir: dir,
      kernelFactory: () => {
        throw new Error("unexpected kernel creation");
      },
      getDefaultModel: async () => null,
      statusStore: { set() {} },
      tickMs: 40,
    });
    service.start();
    const reconciled = await waitFor(() => {
      const snap = service.snapshot();
      const stale = snap.runs.find((item) => item.id === "stale-run");
      const catchUp = snap.runs.find((item) => item.automationId === interval.id && item.id !== "stale-run");
      return stale?.status === "failed" && catchUp?.status === "completed" ? { stale, catchUp } : null;
    });
    assert.equal(reconciled.stale.error, "应用退出，运行中断");
    assert.match(reconciled.catchUp.output ?? "", /catchup/);
    assert.equal(reconciled.catchUp.trigger, "scheduled");
    service.stop();

    // Beyond grace: skipped with reason, nextRunAt advanced.
    const data2 = JSON.parse(fs.readFileSync(file, "utf8"));
    const target2 = data2.automations.find((item) => item.id === interval.id);
    const past = Date.now() - 2 * 60 * 60_000;
    target2.nextRunAt = past;
    fs.writeFileSync(file, JSON.stringify(data2, null, 2), "utf8");
    service = new AutomationService({
      userDataDir: dir,
      kernelFactory: () => {
        throw new Error("unexpected kernel creation");
      },
      getDefaultModel: async () => null,
      statusStore: { set() {} },
      tickMs: 40,
    });
    service.start();
    const skipped = await waitFor(() => {
      const snap = service.snapshot();
      const run = snap.runs.find((item) => item.automationId === interval.id && item.scheduledFor === past);
      const current = snap.automations.find((item) => item.id === interval.id);
      return run && current && current.nextRunAt > Date.now() ? { run, current } : null;
    });
    assert.equal(skipped.run.status, "skipped");
    assert.equal(skipped.run.error, "错过执行时间（超出宽限）");
    assert.equal(skipped.current.lastOutcome, "skipped");
  } finally {
    service.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function fakeKernel(script = {}) {
  const kernel = new EventEmitter();
  kernel.alive = true;
  kernel.disposed = false;
  kernel.killed = false;
  kernel.responses = [];
  kernel.commands = [];
  Object.defineProperty(kernel, "isAlive", { get: () => kernel.alive });
  kernel.start = async () => {
    if (script.startError) throw new Error(script.startError);
  };
  kernel.send = async (command) => {
    kernel.commands.push(command);
    if (command.type === "get_state") return { sessionFile: "C:/tmp/session.jsonl", sessionId: "sid-1" };
    if (command.type === "get_messages") return { messages: script.messages ?? [] };
    if (command.type === "prompt") {
      if (script.onPrompt) setImmediate(() => script.onPrompt(kernel, command));
      return { agentInvoked: true };
    }
    if (command.type === "abort") {
      if (script.onAbort) setImmediate(() => script.onAbort(kernel, command));
      return {};
    }
    return {};
  };
  kernel.respondUi = (response) => {
    kernel.responses.push(response);
    if (script.onUiResponse) script.onUiResponse(kernel, response);
  };
  kernel.dispose = async () => {
    kernel.alive = false;
    kernel.disposed = true;
  };
  kernel.kill = () => {
    kernel.alive = false;
    kernel.killed = true;
  };
  return kernel;
}

function promptAutomation(overrides = {}) {
  return shellAutomation({
    action: { kind: "prompt", prompt: "do it", sessionMode: "new", model: "mock/mock-1" },
    ...overrides,
  });
}

function promptRunContext(automation, kernel, overrides = {}) {
  const controller = new AbortController();
  const state = { statusCalls: [], updates: [], pendingFrames: [], removedPending: [], clearCount: 0, respondHistory: [] };
  const ctx = {
    automation,
    run: {
      id: "run-p1",
      automationId: automation.id,
      trigger: "manual",
      scheduledFor: Date.now(),
      status: "pending",
      createdAt: Date.now(),
    },
    kernelFactory: () => kernel,
    getDefaultModel: async () => null,
    statusStore: { set: (...args) => state.statusCalls.push(args) },
    update: (patch) => state.updates.push(patch),
    addPendingUi: (frame) => state.pendingFrames.push(frame),
    removePendingUi: (requestId) => state.removedPending.push(requestId),
    clearPendingUi: () => {
      state.clearCount += 1;
    },
    registerRespond: (fn) => state.respondHistory.push(fn),
    onSessionId() {},
    signal: controller.signal,
    timeoutMs: 2000,
    ...overrides,
  };
  return { ctx, controller, state };
}

test("executeRun prompt flow completes and extracts output and usage", async () => {
  const kernel = fakeKernel({
    messages: [
      { role: "assistant", content: [{ type: "text", text: "prompt done" }], usage: { input: 3, output: 4, totalTokens: 7 } },
    ],
    onPrompt(k, command) {
      k.emit("frame", { type: "prompt_result", id: command.id, agentInvoked: true, status: "completed", sessionSettled: true });
    },
  });
  const automation = promptAutomation();
  const { ctx, state } = promptRunContext(automation, kernel);
  const result = await executeRun(ctx);
  assert.equal(result.status, "completed");
  assert.equal(result.output, "prompt done");
  assert.deepEqual(result.usage, { inputTokens: 3, outputTokens: 4, totalTokens: 7 });
  assert.equal(result.sessionFile, "C:/tmp/session.jsonl");
  assert.equal(kernel.disposed, true);
  assert.deepEqual(state.statusCalls.map((call) => call[1]), ["working", "completed"]);
  assert.equal(state.respondHistory.at(-1), null);
  const setModel = kernel.commands.find((command) => command.type === "set_model");
  assert.deepEqual({ provider: setModel.provider, modelId: setModel.modelId }, { provider: "mock", modelId: "mock-1" });
});

test("executeRun prompt flow waits for session_settled and forwards approvals", async () => {
  const kernel = fakeKernel({
    messages: [{ role: "assistant", content: [{ type: "text", text: "approved run" }] }],
    onPrompt(k, command) {
      kernel.promptId = command.id;
      k.emit("frame", { type: "extension_ui_request", id: "req-1", method: "select", options: ["Approve", "Deny"] });
    },
    onUiResponse(k, response) {
      if (response.id === "req-1") {
        k.emit("frame", { type: "prompt_result", id: kernel.promptId, agentInvoked: true, status: "completed", sessionSettled: false });
        setImmediate(() => k.emit("frame", { type: "session_settled" }));
      }
    },
  });
  const automation = promptAutomation();
  const { ctx, state } = promptRunContext(automation, kernel);
  const pending = executeRun(ctx);
  await waitFor(
    () =>
      typeof state.respondHistory.at(-1) === "function" &&
      state.pendingFrames.some((frame) => frame && frame.id === "req-1") &&
      state.updates.some((patch) => patch.status === "waiting"),
  );
  state.respondHistory.at(-1)({ type: "extension_ui_response", id: "req-1", value: "Approve" });
  const result = await pending;
  assert.equal(result.status, "completed");
  assert.equal(result.output, "approved run");
  assert.equal(kernel.responses[0].value, "Approve");
  assert.ok(state.updates.some((patch) => patch.status === "waiting"));
  assert.equal(state.clearCount, 1);
});

test("executeRun prompt flow fails fast when the kernel exits before session_settled", async () => {
  const kernel = fakeKernel({
    messages: [],
    onPrompt(k, command) {
      k.emit("frame", { type: "prompt_result", id: command.id, agentInvoked: true, status: "completed", sessionSettled: false });
      k.alive = false;
      k.emit("exit", 1, null);
    },
  });
  const automation = promptAutomation();
  const { ctx } = promptRunContext(automation, kernel, { timeoutMs: 1500 });
  const started = Date.now();
  const result = await executeRun(ctx);
  assert.equal(result.status, "failed");
  assert.match(result.error ?? "", /内核异常退出/);
  assert.ok(Date.now() - started < 1200);
});

test("executeRun prompt flow aborts a waiting request", async () => {
  const kernel = fakeKernel({
    messages: [],
    onPrompt(k, command) {
      kernel.promptId = command.id;
      k.emit("frame", { type: "extension_ui_request", id: "req-slow", method: "confirm" });
    },
    onAbort(k) {
      k.emit("frame", { type: "prompt_result", id: kernel.promptId, agentInvoked: true, status: "aborted", sessionSettled: true });
    },
  });
  const automation = promptAutomation();
  const { ctx, controller, state } = promptRunContext(automation, kernel);
  const pending = executeRun(ctx);
  await waitFor(() => state.pendingFrames.some((frame) => frame && frame.id === "req-slow"));
  controller.abort();
  const result = await pending;
  assert.equal(result.status, "aborted");
  assert.equal(kernel.disposed, true);
  assert.equal(state.clearCount, 1);
});

test("executeRun prompt flow queues pending requests in order and cancels only the targeted one", async () => {
  const kernel = fakeKernel({
    messages: [],
    onPrompt(k, command) {
      k.emit("frame", { type: "extension_ui_request", id: "req-1", method: "select", options: ["A"] });
      k.emit("frame", { type: "extension_ui_request", method: "notify", message: "hi" });
      k.emit("frame", { type: "extension_ui_request", method: "open_url", url: "https://example.com" });
      k.emit("frame", { type: "extension_ui_request", method: "setStatus", status: "x" });
      k.emit("frame", { type: "extension_ui_request", id: "", method: "confirm" });
      k.emit("frame", { type: "extension_ui_request", id: "req-2", method: "confirm", title: "second" });
      k.emit("frame", { type: "extension_ui_request", method: "cancel", targetId: "req-1" });
      k.emit("frame", { type: "extension_ui_request", method: "cancel", targetId: "missing" });
      k.emit("frame", { type: "prompt_result", id: command.id, agentInvoked: true, status: "completed", sessionSettled: true });
    },
  });
  const automation = promptAutomation();
  const { ctx, state } = promptRunContext(automation, kernel);
  const result = await executeRun(ctx);
  assert.equal(result.status, "completed");
  assert.deepEqual(state.pendingFrames.map((frame) => frame.id), ["req-1", "req-2"]);
  assert.deepEqual(state.removedPending, ["req-1"]);
  // req-2 is still pending, so only the initial start update set status running.
  assert.equal(state.updates.filter((patch) => patch.status === "running").length, 1);
  assert.equal(state.clearCount, 1);
});

test("executeRun clears answered pending requests so a later cancel resumes running", async () => {
  const kernel = fakeKernel({
    messages: [],
    onPrompt(k) {
      k.emit("frame", { type: "extension_ui_request", id: "req-a", method: "confirm" });
    },
    onUiResponse(k, response) {
      if (response.id === "req-a") {
        k.emit("frame", { type: "extension_ui_request", id: "req-b", method: "confirm" });
      }
    },
  });
  const automation = promptAutomation();
  const { ctx, state } = promptRunContext(automation, kernel);
  const pending = executeRun(ctx);
  await waitFor(
    () =>
      typeof state.respondHistory.at(-1) === "function" &&
      state.pendingFrames.some((frame) => frame && frame.id === "req-a") &&
      state.updates.some((patch) => patch.status === "waiting"),
  );
  state.respondHistory.at(-1)({ type: "extension_ui_response", id: "req-a", cancelled: true });
  await waitFor(() => state.pendingFrames.some((frame) => frame && frame.id === "req-b"));
  assert.equal(state.updates.filter((patch) => patch.status === "waiting").length, 2);
  const beforeCancel = state.updates.length;
  kernel.emit("frame", { type: "extension_ui_request", method: "cancel", targetId: "req-b" });
  assert.ok(state.updates.slice(beforeCancel).some((patch) => patch.status === "running"));
  assert.deepEqual(state.removedPending, ["req-b"]);
  const promptCommand = kernel.commands.find((command) => command.type === "prompt");
  kernel.emit("frame", { type: "prompt_result", id: promptCommand.id, agentInvoked: true, status: "completed", sessionSettled: true });
  const result = await pending;
  assert.equal(result.status, "completed");
});

test("AutomationService queues pending UI requests in stable order and answers them by id", async () => {
  const dir = tempDir("pibbuddy-auto-ui-");
  const notifications = [];
  let changes = 0;
  let changesAtPrompt = 0;
  const kernel = fakeKernel({
    messages: [{ role: "assistant", content: [{ type: "text", text: "multi done" }] }],
    onPrompt(k) {
      changesAtPrompt = changes;
      k.emit("frame", { type: "extension_ui_request", id: "req-1", method: "select", options: ["Yes", "No"], title: "one" });
      k.emit("frame", { type: "extension_ui_request", method: "notify", message: "ignored" });
      k.emit("frame", { type: "extension_ui_request", id: "req-2", method: "confirm", title: "two" });
      k.emit("frame", { type: "extension_ui_request", method: "open_url", url: "https://example.com" });
    },
    onUiResponse(k, response) {
      if (response.id === "req-2") {
        const promptCommand = k.commands.find((command) => command.type === "prompt");
        k.emit("frame", { type: "prompt_result", id: promptCommand.id, agentInvoked: true, status: "completed", sessionSettled: true });
      }
    },
  });
  const service = new AutomationService({
    userDataDir: dir,
    kernelFactory: () => kernel,
    getDefaultModel: async () => null,
    statusStore: { set() {} },
    notify: (notification) => notifications.push(notification),
    onChange: () => {
      changes += 1;
    },
    tickMs: 60_000,
  });
  try {
    const automation = service.save({
      name: "多请求",
      action: { kind: "prompt", prompt: "go", sessionMode: "new", model: "mock/mock-1" },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: Date.now() },
      timezone: "UTC",
    });
    const run = service.runNow(automation.id);
    const waiting = await waitFor(() => {
      const snap = service.snapshot();
      return snap.pendingUi.length === 2 && snap.runs.find((item) => item.id === run.id)?.status === "waiting" ? snap : null;
    });
    assert.deepEqual(waiting.pendingUi.map((item) => item.requestId), ["req-1", "req-2"]);
    assert.ok(
      waiting.pendingUi.every(
        (item) =>
          item.runId === run.id &&
          item.automationId === automation.id &&
          item.workspace === dir &&
          typeof item.frame?.id === "string",
      ),
    );
    assert.equal(notifications.filter((item) => item.kind === "waiting").length, 2);
    assert.ok(changes > changesAtPrompt);

    assert.throws(() => service.uiResponse(run.id, { id: "missing" }), /审批请求已失效或已处理/);
    assert.throws(() => service.uiResponse(run.id, { value: "x" }), /审批请求已失效或已处理/);
    assert.equal(kernel.responses.length, 0);

    const beforeAnswer = changes;
    service.uiResponse(run.id, { id: "req-1", value: "Yes" });
    assert.deepEqual(kernel.responses.map((response) => response.id), ["req-1"]);
    assert.equal(kernel.responses[0].type, "extension_ui_response");
    assert.ok(changes > beforeAnswer);
    const mid = service.snapshot();
    assert.deepEqual(mid.pendingUi.map((item) => item.requestId), ["req-2"]);
    assert.equal(mid.runs.find((item) => item.id === run.id).status, "waiting");

    assert.throws(() => service.uiResponse(run.id, { id: "req-1", value: "again" }), /审批请求已失效或已处理/);
    assert.equal(kernel.responses.length, 1);

    const beforeFinish = changes;
    service.uiResponse(run.id, { id: "req-2", value: "ok" });
    const finished = await waitFor(() => {
      const snap = service.snapshot();
      const current = snap.runs.find((item) => item.id === run.id);
      return current?.status === "completed" ? snap : null;
    });
    assert.equal(finished.pendingUi.length, 0);
    assert.ok(changes > beforeFinish);
    assert.deepEqual(kernel.responses.map((response) => response.id), ["req-1", "req-2"]);
    assert.equal(finished.runs.find((item) => item.id === run.id).status, "completed");
  } finally {
    service.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AutomationService cancel frame removes only the targeted request and abort clears the rest", async () => {
  const dir = tempDir("pibbuddy-auto-ui-cancel-");
  const notifications = [];
  let changes = 0;
  let changesAtPrompt = 0;
  const kernel = fakeKernel({
    messages: [{ role: "assistant", content: [{ type: "text", text: "cancel done" }] }],
    onPrompt(k) {
      changesAtPrompt = changes;
      k.emit("frame", { type: "extension_ui_request", id: "req-cancel", method: "select", options: ["A"] });
      k.emit("frame", { type: "extension_ui_request", id: "req-keep", method: "confirm" });
      k.emit("frame", { type: "extension_ui_request", method: "cancel", targetId: "req-cancel" });
    },
    onUiResponse(k, response) {
      if (response.id === "req-keep") {
        const promptCommand = k.commands.find((command) => command.type === "prompt");
        k.emit("frame", { type: "prompt_result", id: promptCommand.id, agentInvoked: true, status: "completed", sessionSettled: true });
      }
    },
  });
  const service = new AutomationService({
    userDataDir: dir,
    kernelFactory: () => kernel,
    getDefaultModel: async () => null,
    statusStore: { set() {} },
    notify: (notification) => notifications.push(notification),
    onChange: () => {
      changes += 1;
    },
    tickMs: 60_000,
  });
  try {
    const automation = service.save({
      name: "取消单个",
      action: { kind: "prompt", prompt: "go", sessionMode: "new", model: "mock/mock-1" },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: Date.now() },
      timezone: "UTC",
    });
    const run = service.runNow(automation.id);
    const waiting = await waitFor(() => {
      const snap = service.snapshot();
      return snap.pendingUi.length === 1 && snap.pendingUi[0].requestId === "req-keep" ? snap : null;
    });
    assert.equal(notifications.filter((item) => item.kind === "waiting").length, 2);
    assert.ok(changes > changesAtPrompt);
    assert.equal(waiting.runs.find((item) => item.id === run.id).status, "waiting");

    service.uiResponse(run.id, { id: "req-keep", value: "ok" });
    const finished = await waitFor(() => {
      const snap = service.snapshot();
      const current = snap.runs.find((item) => item.id === run.id);
      return current?.status === "completed" ? snap : null;
    });
    assert.equal(finished.pendingUi.length, 0);
  } finally {
    service.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // Aborting a run with multiple pending requests clears all of them.
  const dir2 = tempDir("pibbuddy-auto-ui-abort-");
  const abortKernel = fakeKernel({
    messages: [],
    onPrompt(k) {
      k.emit("frame", { type: "extension_ui_request", id: "abort-1", method: "select", options: ["A"] });
      k.emit("frame", { type: "extension_ui_request", id: "abort-2", method: "confirm" });
    },
    onAbort(k) {
      const promptCommand = k.commands.find((command) => command.type === "prompt");
      k.emit("frame", { type: "prompt_result", id: promptCommand.id, agentInvoked: true, status: "aborted", sessionSettled: true });
    },
  });
  let abortChanges = 0;
  const abortService = new AutomationService({
    userDataDir: dir2,
    kernelFactory: () => abortKernel,
    getDefaultModel: async () => null,
    statusStore: { set() {} },
    onChange: () => {
      abortChanges += 1;
    },
    tickMs: 60_000,
  });
  try {
    const automation = abortService.save({
      name: "中断清理",
      action: { kind: "prompt", prompt: "go", sessionMode: "new", model: "mock/mock-1" },
      workspace: dir2,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: Date.now() },
      timezone: "UTC",
    });
    const run = abortService.runNow(automation.id);
    await waitFor(() => abortService.snapshot().pendingUi.length === 2);
    const beforeAbort = abortChanges;
    const aborted = await abortService.cancelRun(run.id);
    assert.equal(aborted.status, "aborted");
    assert.equal(abortService.snapshot().pendingUi.length, 0);
    assert.ok(abortChanges > beforeAbort);
  } finally {
    abortService.stop();
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test("AutomationService rejects runNow after expiry and marks the automation done", async () => {
  const dir = tempDir("pibbuddy-auto-expired-");
  const service = new AutomationService({
    userDataDir: dir,
    kernelFactory: () => {
      throw new Error("unexpected kernel creation");
    },
    getDefaultModel: async () => null,
    statusStore: { set() {} },
    tickMs: 60_000,
  });
  try {
    const now = Date.now();
    const automation = service.save({
      name: "过期",
      action: { kind: "shell", command: "echo hi" },
      workspace: dir,
      schedule: { kind: "once", at: now + 400 },
      timezone: "UTC",
      expiresAt: now + 500,
    });
    assert.equal(automation.status, "active");
    await new Promise((resolve) => setTimeout(resolve, 600));
    assert.throws(() => service.runNow(automation.id), /已过期/);
    const stored = service.snapshot().automations.find((item) => item.id === automation.id);
    assert.equal(stored.status, "done");
    assert.equal(stored.nextRunAt, null);
    assert.equal(service.snapshot().runs.length, 0);
  } finally {
    service.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AutomationService surfaces persistence failures and rolls back", () => {
  const dir = tempDir("pibbuddy-auto-persist-");
  const service = new AutomationService({
    userDataDir: dir,
    kernelFactory: () => {
      throw new Error("unexpected kernel creation");
    },
    getDefaultModel: async () => null,
    statusStore: { set() {} },
    tickMs: 60_000,
  });
  try {
    const draft = {
      name: "写盘失败",
      action: { kind: "shell", command: "echo 1" },
      workspace: dir,
      schedule: { kind: "interval", everyMinutes: 30, anchorAt: Date.now() },
      timezone: "UTC",
    };
    const blocker = path.join(dir, "automations.json.tmp");
    fs.mkdirSync(blocker);
    assert.throws(() => service.save(draft), /保存 automations\.json 失败/);
    assert.equal(service.snapshot().automations.length, 0);
    fs.rmdirSync(blocker);
    const saved = service.save(draft);
    assert.equal(service.snapshot().automations.length, 1);
    assert.equal(service.snapshot().automations[0].id, saved.id);
  } finally {
    service.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("AutomationService reconcile syncs automation last outcome from interrupted runs", () => {
  const dir = tempDir("pibbuddy-auto-reconcile-");
  try {
    const now = Date.now();
    const automation = shellAutomation({
      id: "a1",
      workspace: dir,
      lastRunAt: now - 60_000,
      lastOutcome: "completed",
      nextRunAt: now + 24 * 60 * 60_000,
    });
    fs.writeFileSync(
      path.join(dir, "automations.json"),
      JSON.stringify({
        version: 1,
        automations: [automation],
        runs: [
          {
            id: "r-old",
            automationId: "a1",
            trigger: "manual",
            scheduledFor: now - 60_000,
            status: "completed",
            createdAt: now - 60_000,
            finishedAt: now - 60_000,
          },
          {
            id: "r-running",
            automationId: "a1",
            trigger: "scheduled",
            scheduledFor: now - 30_000,
            status: "running",
            createdAt: now - 30_000,
            startedAt: now - 29_000,
          },
        ],
      }),
      "utf8",
    );
    const service = new AutomationService({
      userDataDir: dir,
      kernelFactory: () => {
        throw new Error("unexpected kernel creation");
      },
      getDefaultModel: async () => null,
      statusStore: { set() {} },
      tickMs: 60_000,
    });
    try {
      service.start();
      const snap = service.snapshot();
      const stored = snap.automations.find((item) => item.id === "a1");
      assert.equal(stored.lastOutcome, "failed");
      assert.ok(stored.lastRunAt >= now - 30_000);
      const interrupted = snap.runs.find((run) => run.id === "r-running");
      assert.equal(interrupted.status, "failed");
      assert.equal(interrupted.error, "应用退出，运行中断");
    } finally {
      service.stop();
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("renderer automation helpers build schedules and labels", () => {
  const helpers = loadTs("src/lib/automations.ts");
  const form = helpers.emptyScheduleForm(Date.UTC(2026, 0, 1, 0, 0));
  form.kind = "daily";
  form.dailyTime = "09:05";
  assert.deepEqual(helpers.formToSchedule(form), { kind: "cron", expression: "5 9 * * *" });

  form.kind = "weekly";
  form.weeklyDays = [5, 1, 3];
  form.weeklyTime = "08:30";
  assert.deepEqual(helpers.formToSchedule(form), { kind: "cron", expression: "30 8 * * 1,3,5" });

  form.kind = "interval";
  form.intervalValue = "2";
  form.intervalUnit = "hours";
  assert.deepEqual(helpers.formToSchedule(form), { kind: "interval", everyMinutes: 120, anchorAt: form.anchorAt });

  form.kind = "custom";
  form.cron = "  0   9 * * 1-5 ";
  assert.deepEqual(helpers.formToSchedule(form), { kind: "cron", expression: "0 9 * * 1-5" });

  const roundTrip = helpers.scheduleToForm({ kind: "cron", expression: "30 8 * * 1,3,5" });
  assert.equal(roundTrip.kind, "weekly");
  assert.deepEqual(roundTrip.weeklyDays, [1, 3, 5]);
  assert.equal(roundTrip.weeklyTime, "08:30");
  assert.equal(helpers.scheduleToForm({ kind: "cron", expression: "0 9 * * 1-5" }).kind, "weekly");
  assert.equal(helpers.scheduleToForm({ kind: "cron", expression: "5 4 3 2 1" }).kind, "custom");

  assert.equal(helpers.scheduleLabel({ kind: "cron", expression: "0 9 * * *" }, "UTC", "UTC"), "每天 09:00");
  assert.equal(helpers.scheduleLabel({ kind: "cron", expression: "0 9 * * *" }, "Asia/Shanghai", "UTC"), "每天 09:00（Asia/Shanghai）");
  assert.equal(helpers.scheduleLabel({ kind: "interval", everyMinutes: 120, anchorAt: 0 }, "UTC", "UTC"), "每 2 小时");
  assert.equal(helpers.formatDuration(65_000), "1 分 5 秒");
  assert.equal(helpers.formatTokens(1500), "1.5K");
  assert.equal(helpers.runStatusMeta("waiting").tone, "warn");
  assert.equal(helpers.outcomeMeta("failed").label, "失败");
  assert.ok(helpers.AUTOMATION_TEMPLATES.length === 4);
  assert.equal(helpers.AUTOMATION_TEMPLATES[0].action.kind, "prompt");
});
