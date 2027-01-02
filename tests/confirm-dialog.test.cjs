const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const { JSDOM } = require("jsdom");

const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
global.window = dom.window;
global.document = dom.window.document;
for (const key of ["MouseEvent", "KeyboardEvent", "Event", "HTMLElement", "Element", "Node", "HTMLInputElement"]) {
  try {
    global[key] = dom.window[key];
  } catch {
    /* read-only globals */
  }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
Object.defineProperty(dom.window.HTMLElement.prototype, "offsetParent", {
  configurable: true,
  get() {
    return this.isConnected ? this.parentElement : null;
  },
});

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
    if (id === "react-dom") return require("react-dom");
    if (id.startsWith(".")) return loadModule(path.join(path.dirname(rel), `${id}.ts`), stubs);
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const Icon = () => null;
const i18nStub = { t: (key, params) => (!params ? key : key.replace(/\{(\w+)\}/g, (m, n) => (params[n] === undefined ? m : String(params[n])))) };
const imeStub = { isImeComposing: (event) => event?.isComposing === true || event?.keyCode === 229 };
const a11yStub = {
  useDialogA11y: (active, onClose) => {
    const ref = React.useRef(null);
    React.useEffect(() => {
      if (!active) return;
      const onKey = (event) => {
        if (event.key === "Escape" && !event.isComposing) onClose();
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [active, onClose]);
    return ref;
  },
};
const confirmLib = loadModule("src/lib/confirm.ts", { "./i18n": i18nStub });
const { ConfirmHost } = loadModule("src/components/ConfirmDialog.tsx", {
  "lucide-react": { AlertTriangle: Icon, X: Icon },
  "../lib/i18n": i18nStub,
  "../lib/cliTerminal": imeStub,
  "../lib/confirm": confirmLib,
  "./models-v2/a11y": a11yStub,
});

function mountHost() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    root = createRoot(container);
    root.render(React.createElement(ConfirmHost));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

function pressEscape() {
  act(() => {
    window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  });
}

test("confirmDialog resolves true only after the confirm button is clicked", async () => {
  const view = mountHost();
  let result;
  act(() => {
    void confirmLib.confirmDialog({ title: "删除", message: "确定删除？", confirmLabel: "删除", danger: true }).then((v) => { result = v; });
  });
  assert.equal(view.container.querySelector(".confirm-dialog-card")?.getAttribute("role"), "alertdialog");
  assert.match(view.container.textContent, /确定删除/);
  await act(async () => {
    view.container.querySelector(".confirm-dialog-actions .danger-btn").click();
  });
  assert.equal(result, true);
  assert.equal(view.container.querySelector(".confirm-dialog-card"), null);
  view.unmount();
});

test("confirmDialog resolves false on cancel and Escape without blocking", async () => {
  const view = mountHost();
  let cancelled;
  act(() => {
    void confirmLib.confirmDialog({ title: "放弃", message: "放弃修改？" }).then((v) => { cancelled = v; });
  });
  await act(async () => {
    pressEscape();
  });
  assert.equal(cancelled, false);

  let cancelled2;
  act(() => {
    void confirmLib.confirmDialog({ title: "放弃", message: "放弃修改？" }).then((v) => { cancelled2 = v; });
  });
  await act(async () => {
    view.container.querySelector(".confirm-dialog-actions .ghost-btn").click();
  });
  assert.equal(cancelled2, false);
  view.unmount();
});

test("promptDialog returns the typed value and validates before submit", async () => {
  const view = mountHost();
  let value;
  act(() => {
    void confirmLib.promptDialog({
      title: "重命名标签页",
      initialValue: "终端 1",
      validate: (v) => (v.trim() ? null : "名称不能为空"),
    }).then((v) => { value = v; });
  });
  const input = view.container.querySelector(".confirm-dialog-input");
  assert.equal(input.value, "终端 1");
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  act(() => {
    setter.call(input, "   ");
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await act(async () => {
    view.container.querySelector(".confirm-dialog-actions .primary-btn").click();
  });
  assert.equal(value, undefined);
  assert.match(view.container.querySelector(".confirm-dialog-error")?.textContent ?? "", /名称不能为空/);
  act(() => {
    setter.call(input, "我的终端");
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await act(async () => {
    view.container.querySelector(".confirm-dialog-actions .primary-btn").click();
  });
  assert.equal(value, "我的终端");
  view.unmount();
});

test("queued confirmations resolve in order", async () => {
  const view = mountHost();
  const order = [];
  act(() => {
    void confirmLib.confirmDialog({ title: "A" }).then((v) => order.push(["A", v]));
    void confirmLib.confirmDialog({ title: "B" }).then((v) => order.push(["B", v]));
  });
  assert.match(view.container.textContent, /^A/);
  await act(async () => {
    view.container.querySelector(".confirm-dialog-actions .primary-btn").click();
  });
  assert.match(view.container.textContent, /^B/);
  await act(async () => {
    view.container.querySelector(".confirm-dialog-actions .ghost-btn").click();
  });
  assert.deepEqual(order, [["A", true], ["B", false]]);
  view.unmount();
});

test("renderer has no native window.confirm or window.prompt calls left", () => {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  };
  walk(path.join(__dirname, "..", "src"));
  const offenders = files.filter((file) => {
    const text = fs.readFileSync(file, "utf8");
    return /window\.(confirm|prompt|alert)\s*\(/.test(text);
  });
  assert.deepEqual(offenders, []);
});
