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


const { parseAutoresearchHelperOutput } = require("../out/debug/electron/omp/autoresearch.js");

function loadAutoresearchLib() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/autoresearch.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error("autoresearch lib should not require runtime modules");
  });
  return module.exports;
}

test("parseAutoresearchHelperOutput parses marker payload and rejects invalid output", () => {
  const payload = {
    dbPath: "C:\\tmp\\proj.db",
    controlMode: "on",
    session: { id: 1, name: "demo", goal: "reduce latency", primaryMetric: "ms", metricUnit: "ms", direction: "lower" },
    runs: [{ id: 1, metric: 12.5, status: "keep", flagged: false }],
  };
  const snapshot = parseAutoresearchHelperOutput(`noise\n__OB_OMP_AUTORESEARCH__${JSON.stringify(payload)}\n`);
  assert.equal(snapshot.dbPath, "C:\\tmp\\proj.db");
  assert.equal(snapshot.controlMode, "on");
  assert.equal(snapshot.session.goal, "reduce latency");
  assert.equal(snapshot.runs.length, 1);
  assert.deepEqual(parseAutoresearchHelperOutput("__OB_OMP_AUTORESEARCH__" + JSON.stringify({ dbPath: null, controlMode: "bogus", session: null, runs: [] })), {
    dbPath: null,
    controlMode: null,
    session: null,
    runs: [],
  });
  assert.throws(() => parseAutoresearchHelperOutput(""), /未返回结果/);
  assert.throws(() => parseAutoresearchHelperOutput("__OB_OMP_AUTORESEARCH__{bad"), /非法 JSON/);
  assert.throws(() => parseAutoresearchHelperOutput('__OB_OMP_AUTORESEARCH__{"error":"db locked"}'), /db locked/);
});

test("autoresearch metric helpers exclude flagged/unlogged runs and honor direction", () => {
  const {
    autoresearchBaseline,
    autoresearchBest,
    formatAutoresearchMetric,
    loggedAutoresearchRuns,
  } = loadAutoresearchLib();
  const runs = [
    { id: 3, metric: 8, status: "keep", flagged: false },
    { id: 1, metric: 10, status: "keep", flagged: false },
    { id: 2, metric: 12, status: "discard", flagged: false },
    { id: 4, metric: 1, status: "keep", flagged: true },
    { id: 5, metric: null, status: null, flagged: false },
    { id: 6, metric: 5, status: null, flagged: false },
    { id: 7, metric: 0, status: "crash", flagged: false },
  ];
  assert.deepEqual(loggedAutoresearchRuns(runs).map((run) => run.id), [1, 2, 3, 7]);
  assert.equal(autoresearchBaseline(runs), 10);
  assert.equal(autoresearchBest(runs, "lower"), 0);
  assert.equal(autoresearchBest(runs, "higher"), 12);
  assert.equal(autoresearchBaseline([]), null);
  assert.equal(autoresearchBest([], "lower"), null);
  assert.equal(formatAutoresearchMetric(12.5, "ms"), "12.5 ms");
  assert.equal(formatAutoresearchMetric(10.123456), "10.1235");
  assert.equal(formatAutoresearchMetric(0, "ms"), "0 ms");
  assert.equal(formatAutoresearchMetric(null, "ms"), "—");
});

test("autoresearchChart normalizes points, baseline line and single/equal-value runs", () => {
  const { autoresearchChart } = loadAutoresearchLib();
  const runs = [
    { id: 1, metric: 10, status: "keep", flagged: false },
    { id: 2, metric: 20, status: "keep", flagged: false },
    { id: 3, metric: 15, status: "discard", flagged: false },
    { id: 4, metric: 1, status: "keep", flagged: true },
  ];
  const chart = autoresearchChart(runs);
  assert.equal(chart.points.length, 3);
  assert.equal(chart.min, 10);
  assert.equal(chart.max, 20);
  assert.equal(chart.baseline, 10);
  assert.equal(chart.baselineY, 54);
  assert.equal(chart.points[0].y, 54);
  assert.equal(chart.points[1].y, 10);
  assert.equal(chart.points[0].x, 10);
  assert.equal(chart.points[2].x, 250);
  assert.equal(chart.points[2].y, 32);

  const single = autoresearchChart([{ id: 9, metric: 7, status: "keep", flagged: false }]);
  assert.equal(single.points.length, 1);
  assert.equal(single.points[0].x, 130);
  assert.equal(single.points[0].y, 32);
  assert.equal(single.baselineY, 32);

  const equal = autoresearchChart([
    { id: 1, metric: 5, status: "keep", flagged: false },
    { id: 2, metric: 5, status: "keep", flagged: false },
  ]);
  assert.equal(equal.points[0].y, 32);
  assert.equal(equal.points[1].y, 32);
  assert.deepEqual(autoresearchChart([]), { points: [], min: null, max: null, baseline: null, baselineY: null });
});
