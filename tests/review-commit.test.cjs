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


function loadReviewCommit() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/reviewCommit.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error("reviewCommit lib should not require runtime modules");
  });
  return module.exports;
}

test("parseReviewVerdict reads reviewer yield sections and normalizes priorities", () => {
  const { parseReviewVerdict } = loadReviewCommit();
  const longBody = "Trigger condition. ".repeat(20);
  const details = {
    results: [
      {
        extractedToolData: {
          yield: [
            {
              type: ["findings"],
              data: {
                title: "Handle null response",
                body: longBody,
                priority: 0,
                confidence: 0.92,
                file_path: "src/api.ts",
                line_start: 10,
                line_end: 12,
              },
            },
            {
              type: ["findings"],
              data: [
                {
                  title: "Trim whitespace",
                  body: "Input keeps trailing spaces.",
                  priority: "P2",
                  confidence: 0.4,
                  filePath: "src/ui.ts",
                  lineStart: 3,
                },
              ],
            },
            {
              type: ["findings"],
              data: { title: "Invalid", body: "", priority: 0, confidence: 0.5, file_path: "" },
            },
            {
              type: ["findings"],
              status: "aborted",
              data: { title: "Aborted", body: "ignored", priority: 1, confidence: 1, file_path: "src/x.ts" },
            },
            { type: ["overall_correctness"], data: "incorrect" },
            { type: ["explanation"], data: { explanation: "Found a crash path." } },
            { type: ["confidence"], data: 0.8 },
          ],
        },
      },
    ],
  };
  const verdict = parseReviewVerdict(details);
  assert.equal(verdict.overallCorrectness, "incorrect");
  assert.equal(verdict.explanation, "Found a crash path.");
  assert.equal(verdict.confidence, 0.8);
  assert.equal(verdict.findings.length, 2);
  assert.deepEqual(verdict.findings[0], {
    title: "Handle null response",
    body: longBody.trim(),
    priority: "P0",
    confidence: 0.92,
    filePath: "src/api.ts",
    lineStart: 10,
    lineEnd: 12,
  });
  assert.equal(verdict.findings[1].priority, "P2");
  assert.equal(verdict.findings[1].filePath, "src/ui.ts");
  assert.equal(verdict.findings[1].lineStart, 3);
  assert.equal(verdict.findings[1].lineEnd, 3);
});

test("parseReviewVerdict merges results and supports legacy objects and JSON text", () => {
  const { parseReviewVerdict } = loadReviewCommit();
  const merged = parseReviewVerdict({
    results: [
      {
        extractedToolData: {
          yield: [
            { type: ["overall_correctness"], data: "correct" },
            { type: ["explanation"], data: "Looks fine." },
            { type: ["confidence"], data: 0.9 },
          ],
        },
      },
      {
        extractedToolData: {
          yield: [
            { type: ["findings"], data: { title: "Bug", body: "Boom", priority: 1, confidence: 0.7, file_path: "a.ts" } },
            { type: ["overall_correctness"], data: "incorrect" },
            { type: ["explanation"], data: "Found bug." },
            { type: ["confidence"], data: 0.6 },
          ],
        },
      },
    ],
  });
  assert.equal(merged.overallCorrectness, "incorrect");
  assert.equal(merged.explanation, "Looks fine.\nFound bug.");
  assert.equal(merged.confidence, 0.75);
  assert.equal(merged.findings.length, 1);
  assert.equal(merged.findings[0].priority, "P1");

  const legacy = parseReviewVerdict({
    overall_correctness: "correct",
    explanation: "No blockers.",
    confidence: 0.95,
    findings: [],
  });
  assert.equal(legacy.overallCorrectness, "correct");
  assert.equal(legacy.findings.length, 0);

  const fromText = parseReviewVerdict(undefined, 'prefix {"overall_correctness":"incorrect","explanation":"text json","confidence":0.5,"findings":[]} suffix');
  assert.equal(fromText.overallCorrectness, "incorrect");
  assert.equal(fromText.explanation, "text json");
  assert.equal(parseReviewVerdict(undefined, "plain review text"), null);
  assert.equal(parseReviewVerdict({ results: [{ output: "not json" }] }, "still plain"), null);
});

test("parseCommitSuggestionOutput handles single, split, none and unknown outputs", () => {
  const { parseCommitSuggestionOutput } = loadReviewCommit();

  const single = parseCommitSuggestionOutput(
    "● Resolving model...\nWarning: fallback used\n\nGenerated commit message:\nfeat(core): add thing\n\nBody line\n",
  );
  assert.equal(single.mode, "single");
  assert.equal(single.commits.length, 1);
  assert.equal(single.commits[0].message, "feat(core): add thing\n\nBody line");
  assert.deepEqual(single.warnings, ["Warning: fallback used"]);

  const split = parseCommitSuggestionOutput(
    [
      "Split commit plan (dry run):",
      "Commit 1:",
      "feat(a): first",
      "",
      "body",
      "Changes: src/a.ts (all), src/b.ts (hunks 1, 2)",
      "Commit 2:",
      "fix(c): second",
      "Changes: src/c.ts (lines 1-3)",
    ].join("\n"),
  );
  assert.equal(split.mode, "split");
  assert.equal(split.commits.length, 2);
  assert.deepEqual(split.commits[0], {
    index: 1,
    message: "feat(a): first\n\nbody",
    changes: ["src/a.ts (all)", "src/b.ts (hunks 1, 2)"],
  });
  assert.deepEqual(split.commits[1], {
    index: 2,
    message: "fix(c): second",
    changes: ["src/c.ts (lines 1-3)"],
  });

  assert.equal(parseCommitSuggestionOutput("No changes to commit.\n").mode, "none");
  const unknown = parseCommitSuggestionOutput("fatal: not a git repository\n");
  assert.equal(unknown.mode, "unknown");
  assert.equal(unknown.raw, "fatal: not a git repository\n");
});
