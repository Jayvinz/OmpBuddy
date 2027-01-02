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
for (const key of ["MouseEvent", "KeyboardEvent", "Event", "HTMLElement", "Element", "Node"]) {
  try {
    global[key] = dom.window[key];
  } catch {
    /* read-only globals */
  }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = require("react");
const { createRoot } = require("react-dom/client");
const { act } = require("react-dom/test-utils");

function loadModule(rel, stubs = {}) {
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
const imeStub = { isImeComposing: (event) => event?.isComposing === true || event?.keyCode === 229 };
const { GroupDialog } = loadModule("src/components/GroupDialog.tsx", {
  "lucide-react": { X: Icon },
  "../lib/workspaces": { validateGroupName: () => null },
  "../lib/i18n": i18nStub,
  "../lib/cliTerminal": imeStub,
});
const { ModeSwitchDialog } = loadModule("src/components/ModeSwitchDialog.tsx", {
  "../lib/i18n": i18nStub,
  "../lib/cliTerminal": imeStub,
});

function mount(element) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    root = createRoot(container);
    root.render(element);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function composingKey(key) {
  const event = new dom.window.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
  Object.defineProperty(event, "isComposing", { value: true });
  return event;
}

function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
}

test("GroupDialog ignores composing Enter and submits on plain Enter", () => {
  const submitted = [];
  const view = mount(
    React.createElement(GroupDialog, {
      mode: "create",
      initialName: "",
      existingNames: [],
      busy: false,
      onClose: () => {},
      onSubmit: (name) => submitted.push(name),
    }),
  );
  const input = view.container.querySelector(".newgroup-input");
  act(() => setInputValue(input, "新分组"));
  act(() => {
    input.dispatchEvent(composingKey("Enter"));
  });
  assert.deepEqual(submitted, []);
  act(() => {
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  });
  assert.deepEqual(submitted, ["新分组"]);
  view.unmount();
});

test("ModeSwitchDialog ignores composing Escape and cancels on plain Escape", () => {
  let cancelled = 0;
  const view = mount(
    React.createElement(ModeSwitchDialog, {
      onCancel: () => {
        cancelled += 1;
      },
      onConfirm: () => {},
    }),
  );
  act(() => {
    window.dispatchEvent(composingKey("Escape"));
  });
  assert.equal(cancelled, 0);
  act(() => {
    window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
  assert.equal(cancelled, 1);
  view.unmount();
});
