const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { after } = require("node:test");
const ts = require("typescript");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const dom = new JSDOM(`<!doctype html><html><body></body></html>`, { url: "http://localhost/" });
global.window = dom.window;
global.document = dom.window.document;
for (const key of ["MouseEvent", "Event", "HTMLElement", "HTMLInputElement", "Element", "Node"]) {
  try {
    global[key] = dom.window[key];
  } catch {
    /* read-only globals: react-dom falls back to window.* */
  }
}
const storage = new Map();
global.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
};
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const React = require("react");
const { createRoot } = require("react-dom/client");
const { act } = require("react-dom/test-utils");

const Icon = () => null;

function createLoader() {
  const cache = new Map();
  const load = (file) => {
    if (cache.has(file)) return cache.get(file);
    const source = fs.readFileSync(file, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX,
      },
    });
    const module = { exports: {} };
    cache.set(file, module.exports);
    const requireLocal = (id) => {
      if (id === "react" || id === "react/jsx-runtime") return require(id);
      if (id === "lucide-react") return new Proxy({}, { get: () => Icon });
      if (!id.startsWith(".")) throw new Error(`${path.relative(ROOT, file)} should not require runtime module ${id}`);
      const base = path.resolve(path.dirname(file), id);
      const target = [`.ts`, `.tsx`].map((ext) => `${base}${ext}`).find((candidate) => fs.existsSync(candidate));
      if (!target) throw new Error(`${path.relative(ROOT, file)} cannot resolve ${id}`);
      return load(target);
    };
    new Function("exports", "module", "require", outputText)(module.exports, module, requireLocal);
    return module.exports;
  };
  return (rel) => load(path.join(ROOT, rel));
}

const load = createLoader();
const i18n = load("src/lib/i18n.ts");
const { OmpSettingsPanel, OMP_TABS } = load("src/components/OmpSettingsPanel.tsx");
const zh = load("src/locales/omp/zh-CN.ts").default;
const zhTW = load("src/locales/omp/zh-TW.ts").default;

after(() => {
  delete global.window;
  delete global.document;
  delete global.localStorage;
  delete globalThis.IS_REACT_ACT_ENVIRONMENT;
});

const translated = Object.keys(zh).filter((key) => zh[key] !== key && !key.includes("\n"));
const labelKey = translated.find((key) => key.length <= 24 && !/[{}]/.test(key));
const descKey = translated.find((key) => key.length > 120);
const optionLabelKey = translated.find((key) => key.length <= 16 && key !== labelKey && !/[{}]/.test(key));
const groupKey = translated.find((key) => /^[A-Z][a-z]+$/.test(key)) ?? labelKey;

const baseEntry = {
  secret: false,
  defaultValue: null,
  value: null,
  effective: null,
  isSet: false,
  hasGlobal: false,
  globalValue: null,
  provenance: "default",
};

const snapshot = {
  configPath: "C:/tmp/omp/config.yml",
  tabs: ["model"],
  entries: [
    {
      id: "modelRoles",
      tab: "advanced",
      label: "modelRoles",
      description: "",
      valueType: "object",
      control: "json",
      ...baseEntry,
      hidden: true,
    },
    {
      id: "test.conditional",
      tab: "model",
      label: "Conditional Hidden Row",
      description: "Conditional Hidden Description",
      valueType: "string",
      control: "text",
      ...baseEntry,
      hidden: true,
    },
    {
      id: "test.select",
      tab: "model",
      group: groupKey,
      label: labelKey,
      description: descKey,
      valueType: "enum",
      control: "select",
      options: [
        { value: "a", label: optionLabelKey, description: descKey },
        { value: "b", label: "b-option-label-untouched" },
      ],
      secret: false,
      defaultValue: "a",
      value: "a",
      effective: "a",
      isSet: true,
      hasGlobal: false,
      globalValue: null,
      provenance: "default",
    },
    {
      id: "test.runtime",
      tab: "model",
      label: "Runtime Option Row",
      description: "",
      valueType: "string",
      control: "select",
      options: [
        { value: "", label: "System default" },
        { value: "default", label: "default", dynamic: true },
      ],
      ...baseEntry,
    },
  ],
};

function render(container, root) {
  root.render(
    React.createElement(OmpSettingsPanel, {
      tab: "model",
      snapshot,
      loading: false,
      error: "",
      changes: {},
      onDraft: () => {},
      onRetry: () => {},
    }),
  );
}

test("OmpSettingsPanel localizes labels, descriptions, group headings and option labels", () => {
  assert.ok(labelKey && descKey && optionLabelKey, "zh-CN dictionary should provide translated sample keys");
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    i18n.setLanguage("zh-CN");
    root = createRoot(container);
    render(container, root);
  });

  assert.equal(container.querySelector(".omp-setting-title span").textContent, zh[labelKey]);
  assert.equal(container.querySelector(".settings-desc").textContent, zh[descKey]);
  assert.equal(container.querySelector(".omp-group-title").textContent, zh[groupKey]);
  const optionTexts = Array.from(container.querySelectorAll("select option")).map((option) => option.textContent);
  assert.ok(optionTexts.includes(zh[optionLabelKey]));
  assert.ok(optionTexts.includes("b-option-label-untouched"));

  act(() => {
    i18n.setLanguage("en");
    render(container, root);
  });
  assert.equal(container.querySelector(".omp-setting-title span").textContent, labelKey);
  assert.equal(container.querySelector(".settings-desc").textContent, descKey);

  act(() => root.unmount());
  container.remove();
  i18n.setLanguage("zh-CN");
});

test("OmpSettingsPanel search matches translated text, English source and setting id", () => {
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    i18n.setLanguage("zh-CN");
    root = createRoot(container);
    render(container, root);
  });

  const input = container.querySelector(".omp-search-row input");
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  const search = (text) => {
    act(() => {
      setValue.call(input, text);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    });
    return container.querySelectorAll(".omp-setting").length;
  };

  assert.equal(search(zh[labelKey]), 1);
  assert.match(container.querySelector(".omp-count").textContent, /1/);
  assert.equal(search(labelKey), 1);
  assert.equal(search("test.select"), 1);
  assert.equal(search("zzz-no-such-setting-zzz"), 0);

  act(() => root.unmount());
  container.remove();
});

test("OmpSettingsPanel hides internal and condition-gated entries", () => {
  assert.ok(!OMP_TABS.includes("advanced"), "advanced tab should not be offered");
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    i18n.setLanguage("zh-CN");
    root = createRoot(container);
    render(container, root);
  });

  assert.equal(container.querySelectorAll(".omp-setting").length, 2);
  assert.ok(!container.textContent.includes("modelRoles"));
  assert.ok(!container.textContent.includes("test.conditional"));
  assert.ok(!container.textContent.includes("Conditional Hidden Row"));

  const input = container.querySelector(".omp-search-row input");
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value").set;
  act(() => {
    setValue.call(input, "modelRoles");
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  assert.equal(container.querySelectorAll(".omp-setting").length, 0);

  act(() => root.unmount());
  container.remove();
});

test("OmpSettingsPanel translates static runtime option labels and keeps dynamic values", () => {
  assert.equal(zhTW["default"], "預設");
  const container = document.createElement("div");
  document.body.appendChild(container);
  let root;
  act(() => {
    i18n.setLanguage("zh-TW");
    root = createRoot(container);
    render(container, root);
  });

  const row = Array.from(container.querySelectorAll(".omp-setting")).find(
    (item) => item.querySelector(".omp-setting-title span")?.textContent === "Runtime Option Row",
  );
  assert.ok(row, "runtime option row should render");
  const optionTexts = Array.from(row.querySelectorAll("select option")).map((option) => option.textContent);
  assert.deepEqual(optionTexts, [zhTW["System default"], "default"]);

  act(() => root.unmount());
  container.remove();
});
