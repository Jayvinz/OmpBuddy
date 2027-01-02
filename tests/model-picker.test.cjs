// Component tests for ModelPicker: current-row source of truth, hover delays,
// keep-open while hovering/editing, keyboard access and thinking-level edit.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const { JSDOM } = require("jsdom");

const dom = new JSDOM(`<!doctype html><html><body></body></html>`, { url: "http://localhost/" });
global.window = dom.window;
global.document = dom.window.document;
for (const key of ["MouseEvent", "KeyboardEvent", "HTMLElement", "Element", "Node"]) {
  try {
    global[key] = dom.window[key];
  } catch {
    /* some globals are read-only; react-dom falls back to window.* */
  }
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = require("react");
const { createRoot } = require("react-dom/client");
const { act } = require("react-dom/test-utils");

const i18nStub = {
  t: (key, params) => {
    if (!params) return key;
    return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
      params[name] === undefined ? match : String(params[name]),
    );
  },
  getLanguage: () => "zh-CN",
  setLanguage: () => {},
};

function IconStub() {
  return React.createElement("span");
}
const lucideStub = Object.fromEntries(
  ["AlertTriangle", "Check", "Loader2", "RefreshCw", "Search", "Wrench"].map((name) => [name, IconStub]),
);
const bridgeStub = {
  api: {
    modelHealthGet: async () => ({ ok: true, data: {} }),
    runOmpModels: async () => ({ ok: true, data: null }),
  },
  async unwrap(promise) {
    const result = await promise;
    if (!result || !result.ok) throw new Error(result?.error ?? "failed");
    return result.data;
  },
};
const vendorIconStub = {
  ModelVendorIcon() {
    return React.createElement("span", { className: "vendor-icon" });
  },
};

function loadModelPicker() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/components/ModelPicker.tsx"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "../bridge") return bridgeStub;
    if (id === "./ModelVendorIcon") return vendorIconStub;
    if (id === "../lib/i18n") return i18nStub;
    if (id === "../lib/menu") return { effectiveZoom: () => 1 };
    if (id === "lucide-react") return lucideStub;
    if (id === "react/jsx-runtime" || id === "react") return require(id);
    throw new Error(`ModelPicker should not require runtime module ${id}`);
  });
  return module.exports.ModelPicker;
}

const ModelPicker = loadModelPicker();

function installFakeTimers() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const win = dom.window;
  win.setTimeout = (fn, delay = 0) => {
    const id = ++seq;
    timers.set(id, { fn, due: now + delay });
    return id;
  };
  win.clearTimeout = (id) => {
    timers.delete(id);
  };
  return {
    tick(ms) {
      const end = now + ms;
      for (;;) {
        let nextId = null;
        for (const [id, timer] of timers) {
          if (timer.due <= end && (nextId === null || timer.due < timers.get(nextId).due)) nextId = id;
        }
        if (nextId === null) break;
        const timer = timers.get(nextId);
        now = Math.max(now, timer.due);
        timers.delete(nextId);
        act(() => timer.fn());
      }
      now = end;
    },
  };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function renderPicker(options = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  const props = {
    customProviderIds: [],
    queryModels: options.queryModels ?? (async () => ({ rows: options.rows ?? [], recent: 0, total: (options.rows ?? []).length })),
    onSelect: options.onSelect ?? (async () => undefined),
    onSetThinkingLevel: options.onSetThinkingLevel,
    onOpenSettings: () => undefined,
    onClose: options.onClose ?? (() => undefined),
    currentModel: options.currentModel,
    currentModelId: options.currentModelId,
  };
  await act(async () => {
    root = createRoot(container);
    root.render(React.createElement(ModelPicker, props));
  });
  return {
    container,
    q: (selector) => container.querySelector(selector),
    qa: (selector) => [...container.querySelectorAll(selector)],
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function fireMouse(target, type, relatedTarget = null) {
  act(() => {
    target.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, relatedTarget }));
  });
}

function fireClick(target) {
  act(() => {
    target.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
}

async function loadInitial(view, clock) {
  clock.tick(0);
  await flush();
}

test("uses one current source: kernel row.current in chat, defaultModelId in home", async () => {
  const clock = installFakeTimers();
  const rows = [
    { provider: "open-design", id: "eco", name: "Eco", current: true },
    { provider: "open-design", id: "1214", name: "1214" },
  ];
  const chat = await renderPicker({ rows, currentModel: { provider: "open-design", id: "1214", name: "1214" } });
  await loadInitial(chat, clock);
  assert.equal(chat.qa(".mp-row.is-current").length, 1);
  assert.match(chat.q(".mp-row.is-current").getAttribute("title"), /eco$/);
  await chat.unmount();

  const home = await renderPicker({
    rows,
    currentModel: { provider: "open-design", id: "1214", name: "1214" },
    currentModelId: "open-design/1214",
  });
  await loadInitial(home, clock);
  assert.equal(home.qa(".mp-row.is-current").length, 1);
  assert.match(home.q(".mp-row.is-current").getAttribute("title"), /1214$/);
  await home.unmount();
});

test("hover card opens after 180ms, stays open across hover/edit, closes 240ms after leaving", async () => {
  const clock = installFakeTimers();
  let level = "low";
  const levelCalls = [];
  const rows = [
    {
      provider: "open-design",
      id: "1214",
      name: "1214",
      current: true,
      thinking: ["low", "high"],
      thinkingLevel: "low",
    },
  ];
  const view = await renderPicker({
    rows,
    queryModels: async () => ({
      rows: [{ ...rows[0], thinkingLevel: level }],
      recent: 0,
      total: 1,
    }),
    onSetThinkingLevel: async (next) => {
      levelCalls.push(next);
      level = next;
    },
  });
  await loadInitial(view, clock);
  const row = view.q(".mp-row");

  fireMouse(row, "mouseover");
  clock.tick(179);
  assert.equal(view.q(".mp-detail"), null);
  clock.tick(1);
  const detail = view.q(".mp-detail");
  assert.ok(detail);

  // Move from row into the card across the gap. The close timer must be cleared.
  fireMouse(row, "mouseout", detail);
  fireMouse(detail, "mouseover", row);
  clock.tick(300);
  assert.ok(view.q(".mp-detail"));

  // Clicking a level keeps both popups open and updates the selected chip.
  const highButton = view.qa(".mp-detail-level").find((button) => button.textContent === "high");
  act(() => {
    highButton.dispatchEvent(new dom.window.MouseEvent("pointerdown", { bubbles: true }));
    highButton.focus();
  });
  fireClick(highButton);
  await flush();
  assert.deepEqual(levelCalls, ["high"]);
  assert.ok(view.q(".model-picker"));
  assert.ok(view.q(".mp-detail"));
  assert.equal(view.q(".mp-detail-level.is-on").textContent, "high");

  // Leaving both areas closes the card after 240ms but leaves the picker open.
  fireMouse(view.q(".mp-detail"), "mouseout", document.body);
  clock.tick(239);
  assert.ok(view.q(".mp-detail"));
  clock.tick(1);
  assert.equal(view.q(".mp-detail"), null);
  assert.ok(view.q(".model-picker"));
  await view.unmount();
});

test("keyboard navigation opens the detail card for the active row", async () => {
  const clock = installFakeTimers();
  const rows = [
    { provider: "openai", id: "gpt-5", name: "GPT-5", current: true, thinking: ["low", "high"], thinkingLevel: "low" },
  ];
  const view = await renderPicker({ rows, onSetThinkingLevel: async () => undefined });
  await loadInitial(view, clock);

  act(() => {
    dom.window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  });
  clock.tick(180);
  assert.ok(view.q(".mp-row.is-active"));
  const detail = view.q(".mp-detail");
  assert.ok(detail);

  // Focus inside the card keeps it open across a stray mouse-leave timer.
  const levelButton = view.q(".mp-detail-level");
  act(() => levelButton.focus());
  fireMouse(detail, "mouseout", document.body);
  clock.tick(300);
  assert.ok(view.q(".mp-detail"));
  await view.unmount();
});

test("touch first tap opens the card, second tap selects the model", async () => {
  const clock = installFakeTimers();
  const selected = [];
  const rows = [{ provider: "open-design", id: "1214", name: "1214", current: true }];
  const view = await renderPicker({ rows, onSelect: async (row) => selected.push(`${row.provider}/${row.id}`) });
  await loadInitial(view, clock);
  const row = view.q(".mp-row");

  const tap = () => {
    const down = new dom.window.MouseEvent("pointerdown", { bubbles: true });
    Object.defineProperty(down, "pointerType", { value: "touch" });
    act(() => row.dispatchEvent(down));
    fireClick(row);
  };

  tap();
  assert.deepEqual(selected, []);
  assert.ok(view.q(".mp-detail"));
  tap();
  await flush();
  assert.deepEqual(selected, ["open-design/1214"]);
  await view.unmount();
});

test("thinking-level refresh uses the latest search query", async () => {
  const clock = installFakeTimers();
  const calls = [];
  const baseRows = [
    { provider: "open-design", id: "1214", name: "1214", current: true, thinking: ["low", "high"], thinkingLevel: "low" },
  ];
  let resolveLevel;
  const view = await renderPicker({
    rows: baseRows,
    queryModels: async (query) => {
      calls.push(query);
      if (query === "gpt") return { rows: [{ provider: "openai", id: "gpt-5", name: "GPT-5" }], recent: 0, total: 1 };
      return { rows: baseRows, recent: 0, total: 1 };
    },
    onSetThinkingLevel: () => new Promise((resolve) => (resolveLevel = resolve)),
  });
  await loadInitial(view, clock);

  const row = view.q(".mp-row");
  fireMouse(row, "mouseover");
  clock.tick(180);
  fireClick(view.qa(".mp-detail-level").find((button) => button.textContent === "high"));

  const input = view.q(".mp-search input");
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  setValue.call(input, "gpt");
  act(() => input.dispatchEvent(new dom.window.Event("input", { bubbles: true })));
  clock.tick(120);
  await flush();
  assert.ok(view.q(".mp-row").getAttribute("title").includes("gpt-5"));

  act(() => resolveLevel());
  await flush();
  assert.equal(calls.at(-1), "gpt");
  assert.ok(view.q(".mp-row").getAttribute("title").includes("gpt-5"));
  await view.unmount();
});
