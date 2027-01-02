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
Object.defineProperty(dom.window.HTMLElement.prototype, "offsetParent", {
  configurable: true,
  get() {
    return this.isConnected ? this.parentElement : null;
  },
});

const React = require("react");
const { createRoot } = require("react-dom/client");
const { act } = require("react-dom/test-utils");

const Icon = () => null;
const i18nStub = {
  t: (key, params) => {
    if (!params) return key;
    return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
      params[name] === undefined ? match : String(params[name]),
    );
  },
};

const bridgeState = {
  openPathCalls: [],
  clipboardCalls: [],
  nextOpenPath: { ok: true, data: null },
  nextClipboard: { ok: true, data: null },
};
const bridgeStub = {
  api: {
    openPath: async (target) => {
      bridgeState.openPathCalls.push(target);
      return bridgeState.nextOpenPath;
    },
    writeClipboard: async (text) => {
      bridgeState.clipboardCalls.push(text);
      return bridgeState.nextClipboard;
    },
    uiResponse: async () => ({ ok: true, data: null }),
  },
  unwrap: async (promise) => {
    const result = await promise;
    if (!result || result.ok !== true) throw new Error(result?.error || "failed");
    return result.data;
  },
};

function FormStub(props) {
  return React.createElement(
    "div",
    { className: "stub-form", "data-hidden": String(props.form.hidden.length) },
    "form-stub",
  );
}

function loadModule(rel, resolver) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    const resolved = resolver(id);
    if (resolved !== undefined) return resolved;
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const sharedHtmlForm = require("../out/debug/electron/shared/html-form.js");
const htmlForm = loadModule("src/lib/htmlForm.ts", (id) => {
  if (id === "../../electron/shared/html-form") return sharedHtmlForm;
  return undefined;
});
const a11y = loadModule("src/components/models-v2/a11y.ts", (id) => {
  if (id === "react") return require("react");
  return undefined;
});
const { ExtensionDialog } = loadModule("src/components/ExtensionDialog.tsx", (id) => {
  if (id === "react/jsx-runtime" || id === "react") return require(id);
  if (id === "./models-v2/a11y") return a11y;
  if (id === "../bridge") return bridgeStub;
  if (id === "../lib/i18n") return i18nStub;
  if (id === "../lib/htmlForm") return htmlForm;
  if (id === "../lib/messages") {
    return { isRecord: (value) => typeof value === "object" && value !== null && !Array.isArray(value) };
  }
  if (id === "./HtmlFormDialog") return { HtmlFormDialog: FormStub };
  if (id === "lucide-react") {
    return {
      AlertCircle: Icon,
      Check: Icon,
      ChevronRight: Icon,
      Circle: Icon,
      Copy: Icon,
      ExternalLink: Icon,
      ShieldCheck: Icon,
      X: Icon,
    };
  }
  return undefined;
});

function requestFrom(frame) {
  return { ...frame, id: frame.id ?? "req-1", method: frame.method ?? "select", raw: frame };
}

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

async function clickAsync(target) {
  await act(async () => {
    target.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
}

function setInputValue(input, value) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  setter.call(input, value);
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
}

test("ask and empty select dialogs move focus inside and handle window Escape", async () => {
  const outside = document.createElement("input");
  document.body.appendChild(outside);
  outside.focus();
  assert.equal(document.activeElement, outside);

  const askResponses = [];
  const askView = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({
        id: "ask-focus",
        method: "ask",
        questions: [{ id: "q1", question: "Pick", options: [{ label: "A" }] }],
      }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        askResponses.push(response);
      },
    }),
  );
  const firstOption = askView.container.querySelector(".ask-option-item .dialog-option");
  assert.equal(document.activeElement, firstOption);
  const card = askView.container.querySelector(".dialog-card");
  const focusables = Array.from(
    card.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href]'),
  );
  const lastFocusable = focusables[focusables.length - 1];
  lastFocusable.focus();
  await act(async () => {
    window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
  });
  assert.equal(document.activeElement, focusables[0]);
  focusables[0].focus();
  await act(async () => {
    window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true }));
  });
  assert.equal(document.activeElement, lastFocusable);
  firstOption.focus();
  const composingEscape = new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true });
  Object.defineProperty(composingEscape, "isComposing", { value: true });
  await act(async () => {
    window.dispatchEvent(composingEscape);
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.equal(askResponses.length, 0);
  await act(async () => {
    window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.deepEqual(askResponses[0], { type: "extension_ui_response", id: "ask-focus", cancelled: true });
  askView.unmount();
  assert.equal(document.activeElement, outside);

  outside.focus();
  const selectResponses = [];
  const selectView = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({ id: "select-empty-focus", method: "select", options: [] }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        selectResponses.push(response);
      },
    }),
  );
  const cancelButton = selectView.container.querySelector(".dialog-actions .ghost-btn");
  assert.equal(document.activeElement, cancelButton);
  await act(async () => {
    window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.deepEqual(selectResponses[0], { type: "extension_ui_response", id: "select-empty-focus", cancelled: true });
  selectView.unmount();
  assert.equal(document.activeElement, outside);
  outside.remove();
});

test("confirm and input dialogs keep initial focus and restore outside focus", () => {
  const outside = document.createElement("input");
  document.body.appendChild(outside);
  const cases = [
    ["confirm-focus", "confirm", ".dialog-actions .primary-btn"],
    ["input-focus", "input", ".dialog-input"],
  ];
  for (const [id, method, selector] of cases) {
    outside.focus();
    const view = mount(
      React.createElement(ExtensionDialog, {
        workspace: "ws",
        request: requestFrom({ id, method, title: "Title", message: "Message" }),
        onDone: () => {},
        onToast: () => {},
        respond: async () => {},
      }),
    );
    assert.equal(document.activeElement, view.container.querySelector(selector));
    view.unmount();
    assert.equal(document.activeElement, outside);
  }
  outside.remove();
});

test("select dialog marks only markable rows, supports keyboard focus/Esc and plan actions", async () => {
  bridgeState.openPathCalls = [];
  bridgeState.clipboardCalls = [];
  bridgeState.nextOpenPath = { ok: true, data: null };
  bridgeState.nextClipboard = { ok: true, data: null };
  const responses = [];
  const toasts = [];
  const request = requestFrom({
    id: "sel-1",
    method: "select",
    title: "Approval title\nsecond line",
    options: ["A", "B", "Done", "Cancel"],
    optionDetails: [{ description: "first" }, {}, {}, {}],
    selectionMarker: "checkbox",
    checkedIndices: [0, 2],
    markableCount: 2,
    initialIndex: 2,
    approval: true,
    planFilePath: "C:\\plans\\demo.md",
  });
  const view = mount(
    React.createElement(ExtensionDialog, {
      workspace: "C:\\ws",
      request,
      onDone: () => {},
      onToast: (kind, message, title) => toasts.push({ kind, message, title }),
      respond: async (response) => {
        responses.push(response);
      },
    }),
  );
  const { container } = view;
  assert.equal(container.querySelector(".dialog-card").getAttribute("role"), "dialog");
  assert.equal(container.querySelector(".dialog-card").getAttribute("aria-modal"), "true");
  assert.equal(container.querySelector(".dialog-title-text").textContent, "Approval title\nsecond line");
  const rows = Array.from(container.querySelectorAll(".dialog-option"));
  assert.equal(rows.length, 4);
  assert.ok(rows[0].querySelector(".dialog-option-mark"));
  assert.ok(rows[1].querySelector(".dialog-option-mark"));
  assert.equal(rows[2].querySelector(".dialog-option-mark"), null);
  assert.equal(rows[3].querySelector(".dialog-option-mark"), null);
  assert.ok(rows[2].classList.contains("dialog-option-action"));
  assert.ok(rows[3].classList.contains("dialog-option-action"));
  assert.match(container.querySelector(".dialog-hint").textContent, /已选择 1 项/);
  assert.equal(container.querySelector(".dialog-approval-hint"), null);
  assert.match(container.querySelector(".dialog-plan-path").textContent, /demo\.md/);
  assert.equal(document.activeElement, rows[2]);

  act(() => {
    rows[2].dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  assert.equal(document.activeElement, rows[3]);
  act(() => {
    rows[3].dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  });
  assert.equal(document.activeElement, rows[0]);
  act(() => {
    rows[0].dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "End", bubbles: true }));
  });
  assert.equal(document.activeElement, rows[3]);

  const planButtons = container.querySelectorAll(".dialog-plan-btn");
  await clickAsync(planButtons[0]);
  assert.deepEqual(bridgeState.openPathCalls, ["C:\\plans\\demo.md"]);
  await clickAsync(planButtons[1]);
  assert.deepEqual(bridgeState.clipboardCalls, ["C:\\plans\\demo.md"]);
  assert.ok(toasts.some((item) => item.kind === "success" && item.message === "已复制计划路径"));

  bridgeState.nextOpenPath = { ok: false, error: "open failed" };
  bridgeState.nextClipboard = { ok: false, error: "copy failed" };
  await clickAsync(planButtons[0]);
  await clickAsync(planButtons[1]);
  assert.ok(toasts.some((item) => item.kind === "error" && item.message === "open failed" && item.title === "打开失败"));
  assert.ok(toasts.some((item) => item.kind === "error" && item.message === "copy failed" && item.title === "复制失败"));

  await clickAsync(rows[2]);
  assert.deepEqual(responses[0], { type: "extension_ui_response", id: "sel-1", value: "Done" });
  view.unmount();

  const cancelled = [];
  const second = mount(
    React.createElement(ExtensionDialog, {
      workspace: "C:\\ws",
      request: requestFrom({ id: "sel-2", method: "select", options: ["A", "B"], initialIndex: 5 }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        cancelled.push(response);
      },
    }),
  );
  const secondRows = Array.from(second.container.querySelectorAll(".dialog-option"));
  assert.equal(document.activeElement, secondRows[1]);
  await act(async () => {
    secondRows[1].dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.deepEqual(cancelled[0], { type: "extension_ui_response", id: "sel-2", cancelled: true });
  second.unmount();
});

test("Enter on a focused select option submits its value", async () => {
  const responses = [];
  const view = mount(
    React.createElement(ExtensionDialog, {
      workspace: "C:\\ws",
      request: requestFrom({ id: "sel-enter", method: "select", options: ["Allow once", "Deny"], initialIndex: 0 }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        responses.push(response);
      },
    }),
  );
  const rows = Array.from(view.container.querySelectorAll(".dialog-option"));
  assert.equal(document.activeElement, rows[0]);
  await act(async () => {
    document.activeElement.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.deepEqual(responses[0], { type: "extension_ui_response", id: "sel-enter", value: "Allow once" });
  view.unmount();
});

test("ask dialog renders header/preview/recommended and submits ordered answers", async () => {
  const responses = [];
  const request = requestFrom({
    id: "ask-1",
    method: "ask",
    questions: [
      {
        id: "q1",
        header: "Header one",
        question: "Pick one",
        options: [
          { label: "Yes", description: "Recommended choice", preview: "preview body" },
          { label: "No" },
        ],
        multi: false,
        recommended: 0,
      },
      {
        id: "q2",
        question: "Pick many",
        options: [{ label: "A" }, { label: "B" }],
        multi: true,
      },
    ],
  });
  const view = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request,
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        responses.push(response);
      },
    }),
  );
  const { container } = view;
  assert.equal(container.querySelector(".ask-question-header").textContent, "Header one");
  assert.match(container.querySelector(".ask-recommended").textContent, /推荐/);
  assert.equal(container.querySelector(".ask-option-preview summary").textContent, "预览");
  assert.equal(container.querySelector(".ask-option-preview pre").textContent, "preview body");
  const questionNodes = container.querySelectorAll(".ask-question");
  assert.equal(questionNodes.length, 2);
  const q1Buttons = questionNodes[0].querySelectorAll(".dialog-option");
  await clickAsync(q1Buttons[0]);
  await clickAsync(q1Buttons[1]);
  const q2Buttons = questionNodes[1].querySelectorAll(".dialog-option");
  await clickAsync(q2Buttons[0]);
  await clickAsync(q2Buttons[1]);
  const inputs = container.querySelectorAll(".ask-question input");
  act(() => setInputValue(inputs[0], "  custom text  "));
  act(() => setInputValue(inputs[1], "  extra  "));
  await clickAsync(container.querySelector(".dialog-actions .primary-btn"));
  assert.deepEqual(responses[0], {
    type: "extension_ui_response",
    id: "ask-1",
    answers: [
      { id: "q1", selectedOptions: [], customInput: "custom text" },
      { id: "q2", selectedOptions: ["A", "B"], customInput: "extra" },
    ],
  });
  view.unmount();

  const emptyResponses = [];
  const empty = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({ id: "ask-empty", method: "ask", questions: [] }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        emptyResponses.push(response);
      },
    }),
  );
  assert.match(empty.container.querySelector(".dialog-message").textContent, /没有可回答的问题/);
  assert.equal(empty.container.querySelector(".dialog-actions .primary-btn"), null);
  await clickAsync(empty.container.querySelector(".dialog-actions .ghost-btn"));
  assert.deepEqual(emptyResponses[0], { type: "extension_ui_response", id: "ask-empty", cancelled: true });
  empty.unmount();
});

test("input dialog ignores Enter during IME composition and sends on normal Enter", async () => {
  const responses = [];
  const view = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({ id: "input-ime", method: "input", title: "Answer", placeholder: "type" }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        responses.push(response);
      },
    }),
  );
  const input = view.container.querySelector(".dialog-input");
  act(() => setInputValue(input, "中文"));
  const composingEnter = new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true });
  Object.defineProperty(composingEnter, "isComposing", { value: true });
  await act(async () => {
    input.dispatchEvent(composingEnter);
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.equal(responses.length, 0);
  await act(async () => {
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.deepEqual(responses[0], { type: "extension_ui_response", id: "input-ime", value: "中文" });
  view.unmount();
});

test("ask single-select and custom input stay mutually exclusive in the UI", async () => {
  const responses = [];
  const view = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({
        id: "ask-single",
        method: "ask",
        questions: [{ id: "q1", question: "Pick", options: [{ label: "A" }, { label: "B" }] }],
      }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        responses.push(response);
      },
    }),
  );
  const option = view.container.querySelector(".ask-question .dialog-option");
  const input = view.container.querySelector(".ask-question input");
  await clickAsync(option);
  assert.equal(option.getAttribute("aria-checked"), "true");
  act(() => setInputValue(input, "custom"));
  assert.equal(option.getAttribute("aria-checked"), "false");
  await clickAsync(option);
  assert.equal(input.value, "");
  assert.equal(option.getAttribute("aria-checked"), "true");
  await clickAsync(view.container.querySelector(".dialog-actions .primary-btn"));
  assert.deepEqual(responses[0], {
    type: "extension_ui_response",
    id: "ask-single",
    answers: [{ id: "q1", selectedOptions: ["A"] }],
  });
  view.unmount();
});

test("form branch renders text-only/hidden-only forms and cancels empty forms", async () => {
  const textView = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({ id: "form-text", method: "form", html: "<form><p>Only text</p></form>" }),
      onDone: () => {},
      onToast: () => {},
    }),
  );
  assert.ok(textView.container.querySelector(".stub-form"));
  textView.unmount();

  const hiddenView = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({
        id: "form-hidden",
        method: "form",
        html: '<form><input type="hidden" name="token" value="x"></form>',
      }),
      onDone: () => {},
      onToast: () => {},
    }),
  );
  assert.equal(hiddenView.container.querySelector(".stub-form").getAttribute("data-hidden"), "1");
  hiddenView.unmount();

  const responses = [];
  const emptyView = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({ id: "form-empty", method: "form", html: "<form></form>" }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        responses.push(response);
      },
    }),
  );
  assert.match(emptyView.container.querySelector(".dialog-title").textContent, /不支持的交互请求/);
  await clickAsync(emptyView.container.querySelector(".primary-btn"));
  assert.deepEqual(responses[0], { type: "extension_ui_response", id: "form-empty", cancelled: true });
  emptyView.unmount();
});

test("confirm and empty select dialogs expose dialog semantics, Escape and empty states", async () => {
  const responses = [];
  const view = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({ id: "confirm-1", method: "confirm", title: "Proceed?", message: "Body" }),
      onDone: () => {},
      onToast: () => {},
      respond: async (response) => {
        responses.push(response);
      },
    }),
  );
  const card = view.container.querySelector(".dialog-card");
  assert.equal(card.getAttribute("role"), "dialog");
  assert.equal(card.getAttribute("aria-modal"), "true");
  await act(async () => {
    card.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await Promise.resolve();
    await Promise.resolve();
  });
  assert.deepEqual(responses[0], { type: "extension_ui_response", id: "confirm-1", cancelled: true });
  view.unmount();

  const empty = mount(
    React.createElement(ExtensionDialog, {
      workspace: "ws",
      request: requestFrom({ id: "select-empty", method: "select", options: [] }),
      onDone: () => {},
      onToast: () => {},
      respond: async () => {},
    }),
  );
  assert.match(empty.container.querySelector(".dialog-message").textContent, /没有可选项/);
  assert.ok(empty.container.querySelector(".dialog-actions .ghost-btn"));
  empty.unmount();
});
