const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const ROOT = path.join(__dirname, "..");

function loadTs(rel) {
  const source = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "react/jsx-runtime" || id === "react") return require(id);
    if (id === "../lib/extensionPresentation") return presentation;
    throw new Error(`${rel} unexpected module ${id}`);
  });
  return module.exports;
}

const presentation = loadTs("src/lib/extensionPresentation.ts");
const { applyPresentationFrame, emptyPresentation } = presentation;
const { ExtensionPresentation } = loadTs("src/components/ExtensionPresentation.tsx");

test("applyPresentationFrame updates and clears statuses by key", () => {
  let state = emptyPresentation();
  state = applyPresentationFrame(state, { method: "setStatus", statusKey: "a", statusText: "working" });
  state = applyPresentationFrame(state, { method: "setStatus", statusKey: "b", statusText: "" });
  assert.deepEqual(state.statuses, { a: "working", b: "" });
  const same = applyPresentationFrame(state, { method: "setStatus", statusKey: "a", statusText: "working" });
  assert.equal(same, state);
  state = applyPresentationFrame(state, { method: "setStatus", statusKey: "a", statusText: undefined });
  assert.deepEqual(state.statuses, { b: "" });
  const noKey = applyPresentationFrame(state, { method: "setStatus", statusKey: "", statusText: "x" });
  assert.equal(noKey, state);
  const ignored = applyPresentationFrame(state, { method: "setTitle", statusKey: "x", statusText: "title" });
  assert.equal(ignored, state);
});

test("applyPresentationFrame updates, moves and removes widgets by key", () => {
  let state = emptyPresentation();
  state = applyPresentationFrame(state, { method: "setWidget", widgetKey: "w1", widgetLines: ["one", "two"] });
  assert.deepEqual(state.widgets.w1, { placement: "aboveEditor", lines: ["one", "two"] });
  state = applyPresentationFrame(state, {
    method: "setWidget",
    widgetKey: "w1",
    widgetLines: ["moved"],
    widgetPlacement: "belowEditor",
  });
  assert.deepEqual(state.widgets.w1, { placement: "belowEditor", lines: ["moved"] });
  state = applyPresentationFrame(state, { method: "setWidget", widgetKey: "w2", widgetLines: ["other"], widgetPlacement: "belowEditor" });
  assert.deepEqual(Object.keys(state.widgets), ["w1", "w2"]);
  const invalid = applyPresentationFrame(state, { method: "setWidget", widgetKey: "w1", widgetLines: ["ok", 3] });
  assert.equal(invalid, state);
  state = applyPresentationFrame(state, { method: "setWidget", widgetKey: "w1", widgetLines: undefined });
  assert.deepEqual(Object.keys(state.widgets), ["w2"]);
  const missing = applyPresentationFrame(state, { method: "setWidget", widgetKey: "nope", widgetLines: undefined });
  assert.equal(missing, state);
});

test("ExtensionPresentation renders above/below widgets and statuses as plain text", () => {
  const state = {
    statuses: { a: "working", empty: "", b: "<b>html</b>" },
    widgets: {
      top: { placement: "aboveEditor", lines: ["line one", ""] },
      bottom: { placement: "belowEditor", lines: ["bottom line"] },
    },
  };
  const above = renderToStaticMarkup(React.createElement(ExtensionPresentation, { state, placement: "above" }));
  assert.match(above, /extension-presentation-above/);
  assert.match(above, /line one/);
  assert.match(above, /extension-status-row/);
  assert.match(above, /&lt;b&gt;html&lt;\/b&gt;/);
  assert.ok(!above.includes("bottom line"));
  assert.equal((above.match(/class="extension-status"/g) || []).length, 2);
  assert.ok(!above.includes("empty"));
  const below = renderToStaticMarkup(React.createElement(ExtensionPresentation, { state, placement: "below" }));
  assert.match(below, /bottom line/);
  assert.ok(!below.includes("line one"));
  assert.ok(!below.includes("extension-status-row"));
  const empty = renderToStaticMarkup(
    React.createElement(ExtensionPresentation, { state: { statuses: { a: "" }, widgets: {} }, placement: "above" }),
  );
  assert.equal(empty, "");
});
