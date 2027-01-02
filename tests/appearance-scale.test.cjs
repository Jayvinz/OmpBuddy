const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadTs(rel) {
  const full = path.join(__dirname, "..", rel);
  const source = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const appearance = loadTs("src/lib/appearanceScale.ts");
const menu = loadTs("src/lib/menu.ts");
const {
  SettingsStore,
  normalizeSettings,
  validateSettingsInput,
  validateSettingsInputDetailed,
} = require("../out/debug/electron/store.js");

test("normalizeFontSize accepts only integers 1..6 and falls back to 2", () => {
  for (const level of [1, 2, 3, 4, 5, 6]) assert.equal(appearance.normalizeFontSize(level), level);
  for (const bad of [0, 7, -1, 2.5, "3", null, undefined, NaN, Infinity, {}, []]) {
    assert.equal(appearance.normalizeFontSize(bad), 2, String(bad));
  }
});

test("zoomForFontSize and chatZoomForFontSize match the scale table", () => {
  const table = [
    [1, 0.9, 1],
    [2, 1, 1],
    [3, 1.08, 1],
    [4, 1.16, 1],
    [5, 1.16, 1.1],
    [6, 1.16, 1.2],
  ];
  for (const [level, zoom, chatZoom] of table) {
    assert.equal(appearance.zoomForFontSize(level), zoom, `zoom ${level}`);
    assert.equal(appearance.chatZoomForFontSize(level), chatZoom, `chatZoom ${level}`);
  }
  assert.equal(appearance.zoomForFontSize(0), 1);
  assert.equal(appearance.zoomForFontSize("6"), 1);
  assert.equal(appearance.chatZoomForFontSize(99), 1);
});

test("FONT_SIZE_LEVELS has six entries with unique names and expected values", () => {
  const levels = appearance.FONT_SIZE_LEVELS;
  assert.equal(levels.length, 6);
  assert.deepEqual(levels.map((level) => level.value), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(levels.map((level) => level.name), ["小", "标准（默认）", "较大", "大", "特大", "超大"]);
  assert.equal(new Set(levels.map((level) => level.name)).size, 6);
});

test("applyAppearanceDataset writes normalized attributes to a dataset root", () => {
  const root = { dataset: {} };
  appearance.applyAppearanceDataset(root, 4, true);
  assert.deepEqual(root.dataset, { fontSize: "4", compact: "true" });

  appearance.applyAppearanceDataset(root, 6, false);
  assert.deepEqual(root.dataset, { fontSize: "6", compact: "false" });

  appearance.applyAppearanceDataset(root, 0, "yes");
  assert.deepEqual(root.dataset, { fontSize: "2", compact: "false" });

  appearance.applyAppearanceDataset(root, "3", 1);
  assert.deepEqual(root.dataset, { fontSize: "2", compact: "false" });

  appearance.applyAppearanceDataset(root, undefined, null);
  assert.deepEqual(root.dataset, { fontSize: "2", compact: "false" });
});

test("menu placement converts visual viewport coordinates into zoomed CSS coordinates", () => {
  const viewport = { width: 800, height: 600 };
  const size = { width: 196, height: 300 };
  assert.deepEqual(
    menu.placeMenu({ left: 100, top: 50, bottom: 82 }, size, viewport, 1.16),
    { left: 100 / 1.16, top: 86 / 1.16 },
  );
  assert.deepEqual(
    menu.placeSubmenu({ left: 100, right: 296 }, { top: 150 }, size, viewport, 1.16),
    { left: 300 / 1.16, top: 142 / 1.16 },
  );
  assert.deepEqual(
    menu.placeMenu({ left: 100, top: 50, bottom: 82 }, size, viewport, 0),
    { left: 100, top: 86 },
  );
});

test("effectiveZoom multiplies CSS zoom factors across ancestors", () => {
  const view = { getComputedStyle: (node) => ({ zoom: node.zoom }) };
  const make = (zoom, parent) => ({ zoom, parentElement: parent, ownerDocument: { defaultView: view } });
  const root = make("1.16", null);
  const column = make("1.1", root);
  const child = make("1", column);
  assert.ok(Math.abs(menu.effectiveZoom(child) - 1.276) < 1e-9);
  assert.equal(menu.effectiveZoom(make("1", null)), 1);
  assert.equal(menu.effectiveZoom(null), 1);
});

test("settings store normalizes fontSize and compactMode", () => {
  const defaults = normalizeSettings({});
  assert.equal(defaults.fontSize, 2);
  assert.equal(defaults.compactMode, false);

  for (const level of [1, 2, 3, 4, 5, 6]) {
    assert.equal(normalizeSettings({ fontSize: level }).fontSize, level);
  }
  for (const bad of [0, 7, 2.5, "3", null]) {
    assert.equal(normalizeSettings({ fontSize: bad }).fontSize, 2, String(bad));
  }
  assert.equal(normalizeSettings({ compactMode: true }).compactMode, true);
  for (const bad of [false, "true", 1, null, undefined]) {
    assert.equal(normalizeSettings({ compactMode: bad }).compactMode, false, String(bad));
  }
});

test("settings validation rejects invalid fontSize and compactMode", () => {
  for (const level of [1, 2, 3, 4, 5, 6]) {
    assert.deepEqual(validateSettingsInput({ fontSize: level }), []);
  }
  assert.deepEqual(validateSettingsInput({ compactMode: true }), []);
  assert.deepEqual(validateSettingsInput({ compactMode: false }), []);

  for (const bad of [0, 7, 2.5, "3", null]) {
    const errors = validateSettingsInput({ fontSize: bad });
    assert.ok(errors.some((message) => message.includes("界面字号无效")), `fontSize ${String(bad)}`);
  }
  for (const bad of ["true", 1, null]) {
    const errors = validateSettingsInput({ compactMode: bad });
    assert.ok(errors.some((message) => message.includes("简洁模式无效")), `compactMode ${String(bad)}`);
  }
  const detailed = validateSettingsInputDetailed({ fontSize: 9, compactMode: "yes" });
  assert.equal(detailed.errors.length, 2);
});

test("SettingsStore persists fontSize and compactMode", () => {
  const os = require("node:os");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-appearance-"));
  try {
    const store = new SettingsStore(dir, path.join(dir, "workspace"));
    store.save({ fontSize: 5, compactMode: true });
    assert.equal(store.get().fontSize, 5);
    assert.equal(store.get().compactMode, true);
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));
    assert.equal(onDisk.fontSize, 5);
    assert.equal(onDisk.compactMode, true);
    const reloaded = new SettingsStore(dir, path.join(dir, "workspace"));
    assert.equal(reloaded.get().fontSize, 5);
    assert.equal(reloaded.get().compactMode, true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
