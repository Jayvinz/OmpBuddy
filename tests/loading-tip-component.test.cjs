// Component-level tests for LoadingTip: quiet period, first pick, rotation,
// hover pause, dismiss and timer cleanup. Runs the real component with the
// real pickNextTip (small pools keep random picks deterministic via the
// no-immediate-repeat rule) inside jsdom with hand-rolled fake timers.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");
const { JSDOM } = require("jsdom");

const dom = new JSDOM(`<!doctype html><html><body></body></html>`, { url: "http://localhost/" });
global.window = dom.window;
global.document = dom.window.document;
for (const key of ["MouseEvent", "HTMLElement", "Element", "Node"]) {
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

const TIPS = ["alpha", "beta", "gamma"];

function loadRendererModule(rel, stubs = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (stubs[id]) return stubs[id];
    if (id === "./i18n" || id === "../lib/i18n") {
      return { t: (key) => key, getLanguage: () => "zh-CN", setLanguage: () => {} };
    }
    if (id === "react/jsx-runtime" || id === "react") return require(id);
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const i18nStub = { t: (key) => key, getLanguage: () => "zh-CN", setLanguage: () => {} };
const loadingTips = loadRendererModule("src/lib/loadingTips.ts");
const { LoadingTip } = loadRendererModule("src/components/LoadingTip.tsx", {
  "../lib/loadingTips": loadingTips,
  "../lib/i18n": i18nStub,
});

function installFakeTimers() {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const win = dom.window;
  win.setTimeout = (fn, delay = 0) => {
    const id = ++seq;
    timers.set(id, { fn, due: now + delay, interval: false });
    return id;
  };
  win.setInterval = (fn, delay = 0) => {
    const id = ++seq;
    timers.set(id, { fn, due: now + delay, interval: true, period: delay });
    return id;
  };
  win.clearTimeout = win.clearInterval = (id) => {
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
        if (timer.interval) timer.due = now + timer.period;
        else timers.delete(nextId);
        act(() => timer.fn());
      }
      now = end;
    },
    pending: () => timers.size,
  };
}

function renderTip(props) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    root = createRoot(container);
    root.render(React.createElement(LoadingTip, props));
  });
  const q = (selector) => container.querySelector(selector);
  const fire = (selector, type) => {
    act(() => {
      q(selector).dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true }));
    });
  };
  return {
    exists: () => !!q(".loading-tip"),
    text: () => q(".loading-tip-text")?.textContent ?? null,
    divider: () => q(".loading-tip-divider")?.textContent ?? null,
    hasDismiss: () => !!q(".loading-tip-dismiss"),
    hover: () => fire(".loading-tip", "mouseover"),
    unhover: () => fire(".loading-tip", "mouseout"),
    clickDismiss: () => fire(".loading-tip-dismiss", "click"),
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

test("quiet for initialDelayMs, then first tip appears with divider and dismiss button", () => {
  const clock = installFakeTimers();
  let dismissed = 0;
  const view = renderTip({
    tips: TIPS,
    initialDelayMs: 4000,
    rotationIntervalMs: 10000,
    onDismiss: () => {
      dismissed += 1;
    },
  });
  assert.equal(view.exists(), false);
  clock.tick(3999);
  assert.equal(view.exists(), false);
  clock.tick(1);
  assert.equal(view.exists(), true);
  assert.ok(TIPS.includes(view.text()));
  assert.equal(view.divider(), "·");
  assert.equal(view.hasDismiss(), true);
  assert.equal(dismissed, 0);
  view.unmount();
});

test("rotates every rotationIntervalMs and never repeats the previous tip", () => {
  const clock = installFakeTimers();
  const view = renderTip({ tips: TIPS, initialDelayMs: 0, rotationIntervalMs: 1000 });
  clock.tick(0);
  const first = view.text();
  clock.tick(1000);
  const second = view.text();
  assert.notEqual(second, first);
  clock.tick(1000);
  assert.notEqual(view.text(), second);
  view.unmount();
});

test("hover pauses rotation, mouse leave resumes it", () => {
  const clock = installFakeTimers();
  const view = renderTip({ tips: TIPS, initialDelayMs: 0, rotationIntervalMs: 1000 });
  clock.tick(0);
  const before = view.text();
  view.hover();
  clock.tick(5000);
  assert.equal(view.text(), before, "paused while hovered");
  view.unhover();
  clock.tick(1000);
  assert.notEqual(view.text(), before, "resumes after leave");
  view.unmount();
});

test("dismiss calls onDismiss once, hides the tip and stops the timers", () => {
  const clock = installFakeTimers();
  let dismissed = 0;
  const view = renderTip({
    tips: TIPS,
    initialDelayMs: 0,
    rotationIntervalMs: 1000,
    onDismiss: () => {
      dismissed += 1;
    },
  });
  clock.tick(0);
  assert.equal(view.exists(), true);
  view.clickDismiss();
  assert.equal(dismissed, 1);
  assert.equal(view.exists(), false);
  clock.tick(60000);
  assert.equal(view.exists(), false, "stays hidden after rotation windows");
  assert.equal(dismissed, 1);
  view.unmount();
});

test("empty pool never renders and never schedules timers", () => {
  const clock = installFakeTimers();
  const view = renderTip({ tips: [], initialDelayMs: 0, rotationIntervalMs: 1000 });
  clock.tick(5000);
  assert.equal(view.exists(), false);
  assert.equal(clock.pending(), 0);
  view.unmount();
});

test("no dismiss button when onDismiss is not provided", () => {
  const clock = installFakeTimers();
  const view = renderTip({ tips: TIPS, initialDelayMs: 0, rotationIntervalMs: 1000 });
  clock.tick(0);
  assert.equal(view.exists(), true);
  assert.equal(view.hasDismiss(), false);
  view.unmount();
});

test("non-positive rotation interval keeps the tip hidden", () => {
  const clock = installFakeTimers();
  const view = renderTip({ tips: TIPS, initialDelayMs: 1000, rotationIntervalMs: 0 });
  clock.tick(5000);
  assert.equal(view.exists(), false);
  view.unmount();
});

test("unmount clears every pending timer", () => {
  const clock = installFakeTimers();
  const view = renderTip({ tips: TIPS, initialDelayMs: 4000, rotationIntervalMs: 10000 });
  clock.tick(4000);
  assert.ok(clock.pending() > 0, "interval is live while mounted");
  view.unmount();
  assert.equal(clock.pending(), 0, "no timer leaks after unmount");
});
