const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

function loadUiRequest() {
  const source = fs.readFileSync(path.join(ROOT, "src/lib/uiRequest.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./messages") return { isRecord };
    throw new Error(`unexpected module ${id}`);
  });
  return module.exports;
}

const { parseUiRequest } = loadUiRequest();

test("parses approval/plan/timeout fields and ignores invalid types", () => {
  const req = parseUiRequest({
    id: "req-1",
    method: "select",
    title: "Plan approval\nline two",
    approval: true,
    toolCallId: "tool-1",
    parentToolCallId: "parent-1",
    planFilePath: "C:\\workspace\\.omp\\plans\\plan.md",
    timeout: 30000,
    initialIndex: 1,
    selectionMarker: "checkbox",
    checkedIndices: [0, 1, "x"],
    markableCount: 2,
    optionDetails: [{ description: "desc", label: "ignored" }, "bad"],
  });
  assert.equal(req.id, "req-1");
  assert.equal(req.approval, true);
  assert.equal(req.toolCallId, "tool-1");
  assert.equal(req.parentToolCallId, "parent-1");
  assert.equal(req.planFilePath, "C:\\workspace\\.omp\\plans\\plan.md");
  assert.equal(req.timeout, 30000);
  assert.equal(req.initialIndex, 1);
  assert.equal(req.selectionMarker, "checkbox");
  assert.deepEqual(req.checkedIndices, [0, 1]);
  assert.equal(req.markableCount, 2);
  assert.deepEqual(req.optionDetails, [{ description: "desc", label: "ignored" }, {}]);
});

test("omits missing or malformed optional fields", () => {
  const req = parseUiRequest({
    id: "req-2",
    method: "confirm",
    parentToolCallId: 9,
    planFilePath: null,
    timeout: "5000",
  });
  assert.equal(req.parentToolCallId, undefined);
  assert.equal(req.planFilePath, undefined);
  assert.equal(req.timeout, undefined);
  assert.equal(parseUiRequest({ method: "select" }), null);
  assert.equal(parseUiRequest({ id: "x", method: 1 }), null);
  const nanTimeout = parseUiRequest({ id: "req-3", method: "select", timeout: Number.NaN });
  assert.equal(nanTimeout.timeout, undefined);
});
