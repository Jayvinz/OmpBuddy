const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const mainTheme = require("../out/debug/electron/theme.js");
const { SettingsStore, normalizeSettings } = require("../out/debug/electron/store.js");

function loadI18nStub() {
  return {
    t: (key, params) => {
      if (!params) return key;
      return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
        params[name] === undefined ? match : String(params[name]),
      );
    },
    getLanguage: () => "zh-CN",
    setLanguage: () => {},
  };
}

function loadRendererModule(rel) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const rendererTheme = loadRendererModule("src/lib/themes.ts");

test("renderer and main theme catalogs stay in sync", () => {
  assert.deepEqual(
    [...rendererTheme.THEME_IDS].sort(),
    [...mainTheme.THEME_IDS].sort(),
  );
  for (const id of rendererTheme.THEME_IDS) {
    assert.equal(rendererTheme.normalizeTheme(id), id);
    assert.equal(mainTheme.normalizeTheme(id), id);
    for (const mode of ["light", "dark"]) {
      assert.deepEqual(rendererTheme.themeShell(id, mode), mainTheme.themeShell(id, mode), `${id}/${mode}`);
    }
  }
});

test("normalizeTheme falls back to light for missing or unknown values", () => {
  assert.equal(rendererTheme.normalizeTheme(undefined), "light");
  assert.equal(rendererTheme.normalizeTheme(null), "light");
  assert.equal(rendererTheme.normalizeTheme(""), "light");
  assert.equal(rendererTheme.normalizeTheme("solarized"), "light");
  assert.equal(mainTheme.normalizeTheme("solarized"), "light");
});

test("resolveTheme maps base, system, and fixed skins to the effective mode", () => {
  const cases = [
    ["light", false, "light", null],
    ["light", true, "light", null],
    ["dark", false, "dark", null],
    ["dark", true, "dark", null],
    ["system", false, "light", null],
    ["system", true, "dark", null],
    ["bamboo-mist", true, "light", "bamboo-mist"],
    ["warm-paper", true, "light", "warm-paper"],
    ["sea-salt", true, "light", "sea-salt"],
    ["deep-sea", false, "dark", "deep-sea"],
  ];
  for (const [theme, prefersDark, mode, skin] of cases) {
    const resolved = rendererTheme.resolveTheme(theme, prefersDark);
    assert.equal(resolved.mode, mode, `${theme}/${prefersDark}`);
    assert.equal(resolved.skin, skin, `${theme}/${prefersDark}`);
    assert.equal(mainTheme.resolveThemeMode(theme, prefersDark), mode, `main ${theme}/${prefersDark}`);
  }
});

test("appearance page exposes basic themes first, then built-in skins", () => {
  assert.deepEqual(rendererTheme.THEMES.slice(0, 3).map((theme) => theme.id), ["light", "dark", "system"]);
  assert.deepEqual(
    rendererTheme.THEMES.filter((theme) => theme.kind === "skin").map((theme) => theme.id),
    ["bamboo-mist", "warm-paper", "sea-salt", "deep-sea"],
  );
  for (const theme of rendererTheme.THEMES) {
    assert.ok(theme.label.trim(), theme.id);
    for (const key of ["main", "sidebar", "bubble", "text", "accent", "border"]) {
      assert.match(theme.swatches[key], /^#[0-9a-f]{6}$/i, `${theme.id}.${key}`);
    }
  }
});

test("normalizeSettings defaults theme to light and keeps valid themes", () => {
  assert.equal(normalizeSettings({}).theme, "light");
  assert.equal(normalizeSettings({ theme: "bogus" }).theme, "light");
  assert.equal(normalizeSettings({ theme: "dark" }).theme, "dark");
  assert.equal(normalizeSettings({ theme: "system" }).theme, "system");
  for (const skin of ["bamboo-mist", "warm-paper", "sea-salt", "deep-sea"]) {
    assert.equal(normalizeSettings({ theme: skin }).theme, skin);
  }
});

test("SettingsStore persists theme and normalizes unknown values on read", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-theme-"));
  const ws = path.join(dir, "workspace");
  const store = new SettingsStore(dir, ws);
  assert.equal(store.get().theme, "light");
  store.save({ theme: "deep-sea" });
  assert.equal(store.get().theme, "deep-sea");
  const onDisk = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));
  assert.equal(onDisk.theme, "deep-sea");
  const reloaded = new SettingsStore(dir, ws);
  assert.equal(reloaded.get().theme, "deep-sea");
  store.save({ theme: "not-a-theme" });
  assert.equal(store.get().theme, "light");
  fs.rmSync(dir, { recursive: true, force: true });
});

test("theme-only settings changes are distinguishable and rollback uses the persisted theme", () => {
  const previous = { theme: "dark", approvalMode: "write", workspaces: ["a"] };
  const themeOnly = { ...previous, theme: "deep-sea" };
  assert.equal(rendererTheme.settingsDifferOutsideTheme(previous, themeOnly), false);
  assert.equal(rendererTheme.settingsDifferOutsideTheme(previous, { ...themeOnly, approvalMode: "yolo" }), true);
  assert.deepEqual(rendererTheme.rollbackTheme({ ...themeOnly, approvalMode: "yolo" }, "light"), {
    ...themeOnly,
    approvalMode: "yolo",
    theme: "light",
  });
});

test("styles and inline styles only reference defined --wb tokens", () => {
  const stylesDir = path.join(__dirname, "..", "src", "styles");
  const definitions = new Set();
  for (const file of ["tokens.css", "themes.css"]) {
    const css = fs.readFileSync(path.join(stylesDir, file), "utf8");
    for (const match of css.matchAll(/(--wb-[a-z0-9-]+)\s*:/g)) definitions.add(match[1]);
  }
  const srcDir = path.join(__dirname, "..", "src");
  const files = fs
    .readdirSync(srcDir, { recursive: true })
    .map(String)
    .filter((file) => /\.(css|ts|tsx)$/.test(file));
  for (const file of files) {
    const content = fs.readFileSync(path.join(srcDir, file), "utf8");
    for (const match of content.matchAll(/var\((--wb-[a-z0-9-]+)/g)) {
      assert.ok(definitions.has(match[1]), `${file}: undefined token ${match[1]}`);
    }
  }
});
