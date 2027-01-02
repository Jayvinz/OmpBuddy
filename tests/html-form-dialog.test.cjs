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
const sharedHtmlForm = require("../out/debug/electron/shared/html-form.js");
const htmlForm = loadRendererModule("src/lib/htmlForm.ts", {
  "../../electron/shared/html-form": sharedHtmlForm,
});
const a11y = loadRendererModule("src/components/models-v2/a11y.ts");
const { HtmlFormDialog } = loadRendererModule("src/components/HtmlFormDialog.tsx", {
  "./models-v2/a11y": a11y,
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

test("form dialog restores focus to the previously focused element on unmount", () => {
  const outside = document.createElement("button");
  document.body.appendChild(outside);
  outside.focus();
  assert.equal(document.activeElement, outside);
  const form = htmlForm.parseFormHtml("<form><fieldset><legend>Pick</legend><label><input type='radio' name='x' value='a'> A</label></fieldset></form>");
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    root = createRoot(container);
    root.render(React.createElement(HtmlFormDialog, { form, busy: false, onSubmit() {}, onCancel() {} }));
  });
  assert.notEqual(document.activeElement, outside);
  act(() => root.unmount());
  assert.equal(document.activeElement, outside);
  container.remove();
  outside.remove();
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
  assert.equal(container.querySelector(".form-dock-card").getAttribute("role"), "dialog");
  assert.equal(container.querySelector(".form-dock-card").getAttribute("aria-modal"), "true");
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

function mount(node, element) {
  act(() => {
    node.root.render(element);
  });
}

function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
}

test("form dialog shows inline errors, requires second submit, and resets confirm on edit", () => {
  const form = htmlForm.parseFormHtml(
    '<form><fieldset><legend>Contact</legend><label>Email <input type="email" name="email" required></label></fieldset></form>',
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  let submitted = null;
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
        onCancel: () => {},
      }),
    );
  });

  assert.equal(container.querySelectorAll(".form-dock-error").length, 0);
  act(() => {
    container.querySelector(".form-dock-submit").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(submitted, null);
  assert.equal(container.querySelectorAll(".form-dock-error").length, 1);
  assert.equal(container.querySelector(".form-dock-submit").getAttribute("aria-label"), "仍然提交");
  assert.match(container.querySelector(".form-dock-warning").textContent, /仍有 \{count\}/);
  const input = container.querySelector("input");
  const error = container.querySelector(".form-dock-error");
  assert.equal(input.getAttribute("aria-invalid"), "true");
  assert.equal(input.getAttribute("aria-describedby"), error.id);
  assert.equal(container.querySelector("label").getAttribute("for"), input.id);

  act(() => {
    container.querySelector(".form-dock-submit").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.deepEqual(submitted, { email: "" });

  submitted = null;
  act(() => {
    setInputValue(input, "a@b.co");
  });
  assert.equal(container.querySelector(".form-dock-submit").getAttribute("aria-label"), "提交");
  assert.equal(container.querySelector(".form-dock-warning"), null);
  assert.equal(container.querySelector(".form-dock-error"), null);
  act(() => {
    container.querySelector(".form-dock-submit").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.deepEqual(submitted, { email: "a@b.co" });
  act(() => root.unmount());
  container.remove();
});

test("form dialog switches to the first error page and validates choice groups", () => {
  const form = htmlForm.parseFormHtml(
    "<form>" +
      '<fieldset><legend>Intro</legend><label>Note <input name="note"></label></fieldset>' +
      '<fieldset><legend>Color</legend><label><input type="radio" name="color" value="red" required> Red</label><label><input type="radio" name="color" value="blue"> Blue</label></fieldset>' +
      "</form>",
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  let submitted = null;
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
        onCancel: () => {},
      }),
    );
  });
  assert.equal(container.querySelector(".form-dock-page").textContent, "1/2");
  act(() => {
    container.querySelector(".form-dock-submit").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(submitted, null);
  assert.equal(container.querySelector(".form-dock-page").textContent, "2/2");
  assert.equal(container.querySelector(".form-dock-question").textContent, "Color");
  assert.equal(container.querySelectorAll(".form-dock-error").length, 1);
  const group = container.querySelector(".form-dock-options");
  assert.equal(group.getAttribute("role"), "radiogroup");
  assert.equal(group.getAttribute("aria-invalid"), "true");
  assert.ok(group.getAttribute("aria-labelledby"));
  assert.equal(container.querySelector(".form-dock-question").textContent, "Color");
  const otherInput = container.querySelector(".form-dock-other-input");
  assert.equal(otherInput.getAttribute("aria-invalid"), "true");
  act(() => {
    group.querySelector(".form-dock-row").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(container.querySelector(".form-dock-error"), null);
  assert.equal(otherInput.getAttribute("aria-invalid"), null);
  act(() => {
    container.querySelector(".form-dock-submit").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.deepEqual(submitted, { note: "", color: "red" });
  act(() => root.unmount());
  container.remove();
});

test("form dialog supports text-only and hidden-only forms, Escape, and busy disabling", () => {
  for (const [html, expected] of [
    ["<form><p>Only text</p></form>", {}],
    ['<form><input type="hidden" name="token" value="abc"></form>', { token: "abc" }],
  ]) {
    const form = htmlForm.parseFormHtml(html);
    const container = document.createElement("div");
    document.body.appendChild(container);
    let submitted = null;
    let cancelled = 0;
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
            cancelled += 1;
          },
        }),
      );
    });
    act(() => {
      container.querySelector(".form-dock-submit").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    assert.deepEqual(submitted, expected);
    const composingEscape = new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true });
    Object.defineProperty(composingEscape, "isComposing", { value: true });
    act(() => {
      window.dispatchEvent(composingEscape);
    });
    assert.equal(cancelled, 0);
    act(() => {
      window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(cancelled, 1);
    act(() => {
      root.render(
        React.createElement(HtmlFormDialog, {
          form,
          busy: true,
          onSubmit: () => {},
          onCancel: () => {
            cancelled += 1;
          },
        }),
      );
    });
    assert.equal(container.querySelector(".form-dock-submit").disabled, true);
    act(() => {
      window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    assert.equal(cancelled, 1);
    act(() => root.unmount());
    container.remove();
  }
});

test("form dialog page navigation marks the current page touched", () => {
  const form = htmlForm.parseFormHtml(
    "<form>" +
      '<fieldset><legend>First</legend><label>Name <input name="name" required></label></fieldset>' +
      '<fieldset><legend>Second</legend><label>Note <input name="note"></label></fieldset>' +
      "</form>",
  );
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    root = createRoot(container);
    root.render(
      React.createElement(HtmlFormDialog, {
        form,
        busy: false,
        onSubmit: () => {},
        onCancel: () => {},
      }),
    );
  });
  const navButtons = Array.from(container.querySelectorAll(".form-dock-nav-btn"));
  assert.equal(container.querySelectorAll(".form-dock-error").length, 0);
  act(() => {
    navButtons[1].dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(container.querySelector(".form-dock-page").textContent, "2/2");
  act(() => {
    container.querySelectorAll(".form-dock-nav-btn")[0].dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  assert.equal(container.querySelector(".form-dock-page").textContent, "1/2");
  assert.equal(container.querySelector(".form-dock-error").textContent, "此项必填");
  act(() => root.unmount());
  container.remove();
});
