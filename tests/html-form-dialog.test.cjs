const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
global.window = dom.window;
global.document = dom.window.document;
globalThis.DOMParser = dom.window.DOMParser;
for (const key of ["MouseEvent", "HTMLElement", "Element", "Node"]) {
  try {
    global[key] = dom.window[key];
  } catch {
    /* read-only globals: react-dom falls back to window.* */
  }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = require("react");
const { createRoot } = require("react-dom/client");
const { act } = require("react-dom/test-utils");

function loadRendererModule(rel, stubs = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (stubs[id]) return stubs[id];
    if (id === "react/jsx-runtime" || id === "react") return require(id);
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const Icon = () => null;
const i18nStub = { t: (key) => key };
const htmlForm = loadRendererModule("src/lib/htmlForm.ts");
const { HtmlFormDialog } = loadRendererModule("src/components/HtmlFormDialog.tsx", {
  "../lib/htmlForm": htmlForm,
  "../lib/i18n": i18nStub,
  "lucide-react": {
    ArrowUp: Icon,
    Check: Icon,
    ChevronLeft: Icon,
    ChevronRight: Icon,
    Pencil: Icon,
    X: Icon,
  },
});

test("form dialog renders radio choices, selects one and submits {data}", () => {
  const html = [
    "<form><fieldset><legend>Which color?</legend>",
    '<label><input type="radio" name="color" value="red"> Red</label>',
    '<label><input type="radio" name="color" value="green"> Green</label>',
    '<label><input type="radio" name="color" value="blue"> Blue</label>',
    "</fieldset></form>",
  ].join("");
  const form = htmlForm.parseFormHtml(html);
  const container = document.createElement("div");
  document.body.appendChild(container);
  let submitted = null;
  let cancelled = false;
  let root;
  act(() => {
    root = createRoot(container);
    root.render(
      React.createElement(HtmlFormDialog, {
        form,
        busy: false,
        onSubmit: (data) => {
          submitted = data;
        },
        onCancel: () => {
          cancelled = true;
        },
      }),
    );
  });

  assert.equal(container.querySelector(".form-dock-question").textContent, "Which color?");
  const options = Array.from(container.querySelectorAll(".form-dock-row"));
  assert.equal(options.length, 3);
  assert.equal(options[0].getAttribute("aria-checked"), "false");
  act(() => {
    options[2].dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(options[2].getAttribute("aria-checked"), "true");
  assert.equal(options[0].getAttribute("aria-checked"), "false");

  act(() => {
    container.querySelector(".form-dock-submit").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.deepEqual(submitted, { color: "blue" });

  act(() => {
    container.querySelector(".form-dock-close").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(cancelled, true);
  act(() => root.unmount());
  container.remove();
});
