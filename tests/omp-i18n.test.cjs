const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { after } = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const LANGS = ["zh-CN", "zh-TW", "ja", "ko", "ru", "ar"];
const SOURCE = JSON.parse(fs.readFileSync(path.join(ROOT, "src/locales/omp/source.json"), "utf8"));

// Transpiles TS files and their relative .ts imports with one shared cache so i18n state is shared.
function createLoader() {
  const cache = new Map();
  const load = (file) => {
    if (cache.has(file)) return cache.get(file);
    const source = fs.readFileSync(file, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const module = { exports: {} };
    cache.set(file, module.exports);
    const requireLocal = (id) => {
      if (!id.startsWith(".")) {
        throw new Error(`${path.relative(ROOT, file)} should not require runtime module ${id}`);
      }
      return load(path.resolve(path.dirname(file), `${id}.ts`));
    };
    new Function("exports", "module", "require", outputText)(module.exports, module, requireLocal);
    return module.exports;
  };
  return (rel) => load(path.join(ROOT, rel));
}

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
};
globalThis.document = { documentElement: { lang: "", dir: "" } };

const load = createLoader();
const i18n = load("src/lib/i18n.ts");
const ompI18n = load("src/lib/ompI18n.ts");
const dictionaries = Object.fromEntries(LANGS.map((lang) => [lang, load(`src/locales/omp/${lang}.ts`).default]));

after(() => {
  delete globalThis.localStorage;
  delete globalThis.document;
});

test("ompT translates omp settings text and falls back to English", () => {
  const zh = dictionaries["zh-CN"];
  const translatedKey = Object.keys(zh).find((key) => zh[key] !== key);
  assert.ok(translatedKey, "zh-CN dictionary should translate at least one source string");

  i18n.setLanguage("zh-CN");
  assert.equal(ompI18n.ompT(translatedKey), zh[translatedKey]);
  assert.equal(ompI18n.ompT("Untranslated Omp Test String"), "Untranslated Omp Test String");

  i18n.setLanguage("en");
  assert.equal(ompI18n.ompT(translatedKey), translatedKey);

  const ja = dictionaries.ja;
  const jaKey = Object.keys(ja).find((key) => ja[key] !== key);
  if (jaKey) {
    i18n.setLanguage("ja");
    assert.equal(ompI18n.ompT(jaKey), ja[jaKey]);
  }

  i18n.setLanguage("ar");
  assert.equal(ompI18n.ompT("Untranslated Omp Test String"), "Untranslated Omp Test String");

  i18n.setLanguage("zh-CN");
});

test("ompT keeps literal JSON braces intact", () => {
  const zh = dictionaries["zh-CN"];
  const braceKey = SOURCE.find((text) => text.includes("{") && text.includes("}"));
  assert.ok(braceKey, "source should include descriptions with literal JSON braces");
  i18n.setLanguage("zh-CN");
  assert.equal(ompI18n.ompT(braceKey), zh[braceKey]);
  assert.ok(ompI18n.ompT(braceKey).includes("{"));
});

test("omp dictionaries contain only current source keys with non-empty values", () => {
  const sourceSet = new Set(SOURCE);
  assert.equal(sourceSet.size, SOURCE.length, "source.json contains duplicate strings");

  for (const lang of LANGS) {
    const dict = dictionaries[lang];
    const keys = Object.keys(dict);
    const file = fs.readFileSync(path.join(ROOT, `src/locales/omp/${lang}.ts`), "utf8");
    const entryLines = file.split("\n").filter((line) => /^\s{2}"/.test(line));
    assert.equal(entryLines.length, keys.length, `${lang} duplicate or missing entries`);

    const orphans = keys.filter((key) => !sourceSet.has(key));
    assert.deepEqual(orphans, [], `${lang} has keys missing from source.json`);
    for (const key of keys) {
      assert.equal(typeof dict[key], "string", `${lang} non-string value for ${key}`);
      assert.ok(dict[key].trim().length > 0, `${lang} empty value for ${key}`);
    }
  }
});

test("every omp dictionary covers every settings source string", () => {
  for (const lang of LANGS) {
    const missing = SOURCE.filter((text) => !Object.hasOwn(dictionaries[lang], text));
    assert.deepEqual(missing, [], `${lang} is missing source strings`);
  }
});

test("non-Chinese omp dictionaries follow script rules", () => {
  for (const lang of ["zh-TW", "ja", "ko", "ru", "ar"]) {
    const dict = dictionaries[lang];
    for (const [key, value] of Object.entries(dict)) {
      if (lang === "zh-TW") {
        assert.ok(
          !/[设这个为时间开关发现进运选项务问题话记忆审强调试错误载储导删复贴择确认执终录夹网络链结页码编辑视图体态样与将无数据处于当后里内仅从会过还没让对该变换销帮隐显标签输启动词]/.test(
            value,
          ),
          `zh-TW contains Simplified-only chars for ${key.slice(0, 60)}`,
        );
      } else if (lang !== "ja") {
        assert.ok(!/[\u4e00-\u9fff]/.test(value), `${lang} contains CJK for ${key.slice(0, 60)}`);
      }
    }
  }
});
