const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { after } = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

// Transpiles a TS file and its relative .ts imports with a tiny CommonJS shim.
function loadTs(rel) {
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
  return load(path.join(ROOT, rel));
}

const locale = loadTs("src/lib/locale.ts");
const LANGS = ["zh-CN", "zh-TW", "en", "ja", "ko", "ru", "ar"];

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => (storage.has(key) ? storage.get(key) : null),
  setItem: (key, value) => storage.set(key, String(value)),
};
globalThis.document = { documentElement: { lang: "", dir: "" } };
const i18n = loadTs("src/lib/i18n.ts");
after(() => {
  delete globalThis.localStorage;
  delete globalThis.document;
});

test("detectLanguage maps BCP-47 tags and falls back to English", () => {
  const cases = {
    "zh-Hant-TW": "zh-TW",
    "zh-Hant": "zh-TW",
    "zh-HK": "zh-TW",
    "zh-MO": "zh-TW",
    "zh-CN": "zh-CN",
    "zh-Hans-CN": "zh-CN",
    "zh-SG": "zh-CN",
    zh: "zh-CN",
    "en-US": "en",
    "en-GB": "en",
    "ja-JP": "ja",
    "ko-KR": "ko",
    "ru-RU": "ru",
    "ar-SA": "ar",
    "ar-EG": "ar",
    "fr-FR": "en",
    "": "en",
  };
  for (const [tag, expected] of Object.entries(cases)) {
    assert.equal(locale.detectLanguage(tag), expected, tag);
  }
  assert.equal(locale.detectLanguage(undefined), "en");
});

test("resolveLanguage prefers a valid stored language over the system tag", () => {
  assert.equal(locale.resolveLanguage("ja", "en-US"), "ja");
  assert.equal(locale.resolveLanguage("fr", "ar-EG"), "ar");
  assert.equal(locale.resolveLanguage(undefined, "zh-Hant-HK"), "zh-TW");
  assert.equal(locale.resolveLanguage(null, "ko"), "ko");
  assert.equal(locale.resolveLanguage(42, "ru"), "ru");
});

test("isRtl flags Arabic only", () => {
  for (const lang of LANGS) assert.equal(locale.isRtl(lang), lang === "ar", lang);
});

test("formatMessage interpolates and keeps missing placeholders", () => {
  assert.equal(locale.formatMessage("已删除 {count} 项任务", { count: 3 }), "已删除 3 项任务");
  assert.equal(locale.formatMessage("{a} / {b}", { a: 1 }), "1 / {b}");
  assert.equal(locale.formatMessage("plain"), "plain");
  assert.equal(locale.formatMessage("plain", { a: 1 }), "plain");
});

test("selectPlural handles English, Russian and Arabic forms with fallback", () => {
  const en = { one: "{count} minute", other: "{count} minutes" };
  assert.equal(locale.selectPlural("en", 1, en), "{count} minute");
  assert.equal(locale.selectPlural("en", 2, en), "{count} minutes");

  const ru = { one: "{count} минуту", few: "{count} минуты", many: "{count} минут", other: "{count} минуты" };
  assert.equal(locale.selectPlural("ru", 1, ru), "{count} минуту");
  assert.equal(locale.selectPlural("ru", 2, ru), "{count} минуты");
  assert.equal(locale.selectPlural("ru", 5, ru), "{count} минут");
  assert.equal(locale.selectPlural("ru", 21, ru), "{count} минуту");

  const ar = { zero: "zero", one: "one", two: "two", few: "few", many: "many", other: "other" };
  assert.equal(locale.selectPlural("ar", 0, ar), "zero");
  assert.equal(locale.selectPlural("ar", 1, ar), "one");
  assert.equal(locale.selectPlural("ar", 2, ar), "two");
  assert.equal(locale.selectPlural("ar", 3, ar), "few");
  assert.equal(locale.selectPlural("ar", 11, ar), "many");
  assert.equal(locale.selectPlural("ar", 100, ar), "other");

  assert.equal(locale.selectPlural("en", 1, { other: "x" }), "x");
  assert.equal(locale.selectPlural("zh-CN", 5, { other: "个" }), "个");
});

test("formatNumber keeps Latin digits for Arabic", () => {
  assert.equal(locale.formatNumber(1234, "en"), "1,234");
  assert.match(locale.formatNumber(1234, "ar"), /^1[,،]234$/);
});

test("t() translates, pluralizes, falls back and updates document direction", () => {
  assert.equal(i18n.getLanguage(), "zh-CN");
  assert.equal(i18n.t("取消"), "取消");
  assert.equal(i18n.t("{count} 个模型", { count: 3 }), "3 个模型");

  i18n.setLanguage("en");
  assert.equal(i18n.getLanguage(), "en");
  assert.equal(storage.get("ompbuddy.language"), "en");
  assert.equal(document.documentElement.lang, "en");
  assert.equal(document.documentElement.dir, "ltr");
  assert.equal(i18n.t("取消"), "Cancel");
  assert.equal(i18n.t("{count} 个模型", { count: 1 }), "1 model");
  assert.equal(i18n.t("{count} 个模型", { count: 3 }), "3 models");
  // params.count wins over other numeric params.
  assert.equal(i18n.t("{count} 个模型", { count: 1, value: 9 }), "1 model");
  // Without params.count, the first numeric param picks the plural form.
  assert.equal(i18n.t("{minutes} 分钟{suffix}", { minutes: 1, suffix: "ago" }), "1 minute ago");
  assert.equal(i18n.t("{minutes} 分钟{suffix}", { minutes: 2, suffix: "ago" }), "2 minutes ago");
  // Unknown key falls back to the key text.
  assert.equal(i18n.t("missing key {value}", { value: 7 }), "missing key 7");

  i18n.setLanguage("ar");
  assert.equal(document.documentElement.dir, "rtl");
  assert.equal(i18n.t("{count} 个模型", { count: 2 }), "نموذجان");

  i18n.setLanguage("zh-CN");
  assert.equal(document.documentElement.dir, "ltr");
});

test("electron/i18n.ts mirrors renderer locale helpers", () => {
  const main = loadTs("electron/i18n.ts");
  const tags = ["zh-Hant-TW", "zh-HK", "zh-CN", "zh", "en-US", "ja-JP", "ko-KR", "ru-RU", "ar-EG", "fr-FR", "", undefined];
  for (const tag of tags) {
    assert.equal(main.detectLanguage(tag), locale.detectLanguage(tag), `detectLanguage(${String(tag)})`);
  }
  const pairs = [
    ["ja", "en-US"],
    ["fr", "ar-EG"],
    [undefined, "zh-Hant-HK"],
    [null, "ko"],
    [42, "ru"],
  ];
  for (const [stored, tag] of pairs) {
    assert.equal(
      main.resolveLanguage(stored, tag),
      locale.resolveLanguage(stored, tag),
      `resolveLanguage(${String(stored)}, ${String(tag)})`,
    );
  }
  const forms = { one: "{count} minute", other: "{count} minutes" };
  for (const n of [0, 1, 2, 5]) {
    assert.equal(main.selectPlural("en", n, forms), locale.selectPlural("en", n, forms), `selectPlural(en, ${n})`);
  }
  assert.equal(main.formatMessage("x {a}", { a: 1 }), locale.formatMessage("x {a}", { a: 1 }));

  main.setMainLanguage("en");
  assert.equal(main.getMainLanguage(), "en");
  assert.equal(main.t("Git 命令执行失败"), "Git command failed");
  assert.equal(main.t("{aliveKernels} 个内核运行中", { aliveKernels: 1 }), "1 kernel running");
  main.setMainLanguage("zh-CN");
  assert.equal(main.getMainLanguage(), "zh-CN");
  assert.equal(main.t("Git 命令执行失败"), "Git 命令执行失败");
});

function loadLocale(rel) {
  return loadTs(rel).default;
}

const placeholderKey = (text) =>
  [...new Set([...text.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map((m) => m[1]))].sort().join(",");

function checkDictionarySet(base, minKeys) {
  test(`${base} dictionaries share keys, placeholders and plural forms`, () => {
    const zh = loadLocale(`${base}/zh-CN.ts`);
    const keys = Object.keys(zh).sort();
    assert.ok(keys.length >= minKeys, `${base} has only ${keys.length} keys`);

    // Duplicate object keys would silently collapse; catch them in the source text.
    for (const lang of LANGS) {
      const source = fs.readFileSync(path.join(ROOT, base, `${lang}.ts`), "utf8");
      const entryLines = source.split("\n").filter((line) => /^\s{2}"/.test(line));
      assert.equal(entryLines.length, keys.length, `${base}/${lang} duplicate or missing entries`);
    }

    for (const lang of LANGS.slice(1)) {
      const dict = loadLocale(`${base}/${lang}.ts`);
      assert.deepEqual(Object.keys(dict).sort(), keys, `${base}/${lang} keys`);
      for (const key of keys) {
        const value = dict[key];
        const forms = typeof value === "string" ? [value] : Object.values(value);
        assert.ok(forms.length > 0, `${lang} empty value for ${key}`);
        for (const text of forms) {
          assert.equal(typeof text, "string", `${lang} non-string form for ${key}`);
          if (typeof value === "string" || text === value.other) {
            assert.equal(placeholderKey(text), placeholderKey(key), `${lang} placeholder mismatch for ${key}`);
          } else {
            const allowed = new Set(placeholderKey(key).split(",").filter(Boolean));
            for (const name of placeholderKey(text).split(",").filter(Boolean)) {
              assert.ok(allowed.has(name), `${lang} unknown placeholder ${name} for ${key}`);
            }
          }
          if (key.includes("{suffix}") && lang !== "zh-TW" && lang !== "ja") {
            assert.ok(!/\p{L}\{suffix\}/u.test(text), `${lang} glues {suffix} to a word for ${key}`);
          }
          if (lang === "zh-TW") {
            assert.ok(!/[设这个为时间开关发现进运选项务问题话记忆审强调试错误载储导删复贴择确认执终录夹网络链结页码编辑视图体态样与将无数据处于当后里内仅从会过还没让对该变换销帮隐显标签输启动词]/.test(text), `zh-TW contains Simplified-only chars for ${key}`);
          } else if (lang !== "ja") {
            assert.ok(!/[\u4e00-\u9fff]/.test(text), `${lang} contains CJK for ${key}`);
          }
        }
        if (typeof value === "object" && value !== null) {
          assert.ok(value.other, `${lang} plural missing other for ${key}`);
          if (lang === "en") assert.ok(value.one, `en plural missing one for ${key}`);
          if (lang === "ru") {
            for (const form of ["one", "few", "many"]) assert.ok(value[form], `ru plural missing ${form} for ${key}`);
          }
          if (lang === "ar") {
            for (const form of ["zero", "one", "two", "few", "many"]) {
              assert.ok(value[form], `ar plural missing ${form} for ${key}`);
            }
          }
        }
      }
    }
  });
}

checkDictionarySet("src/locales", 1000);
checkDictionarySet("electron/locales", 300);
