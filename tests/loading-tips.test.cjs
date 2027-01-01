const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

let stubLanguage = "zh-CN";

function loadI18nStub() {
  return {
    t: (key, params) => {
      if (!params) return key;
      return key.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (match, name) =>
        params[name] === undefined ? match : String(params[name]),
      );
    },
    getLanguage: () => stubLanguage,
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

test("getLoadingTips picks the pool by UI language", () => {
  const { getLoadingTips } = loadRendererModule("src/lib/loadingTips.ts");
  stubLanguage = "zh-CN";
  const zh = getLoadingTips();
  assert.ok(zh.includes("CPU 已起飞，风扇在劝它冷静"));
  assert.ok(zh.includes("试试输入「/」，快速唤起命令"));
  stubLanguage = "zh-TW";
  const tw = getLoadingTips();
  assert.equal(tw.length, 216);
  assert.ok(tw.includes("資訊梳頭中"), "dedicated zh-TW pool");
  assert.ok(tw.includes("回答沒卡，是它在選最穩那條路"));
  assert.ok(tw.includes("在設定裡開啟記憶，讓我更懂你的專案"));
  assert.notDeepEqual(tw, zh);
  stubLanguage = "en";
  const en = getLoadingTips();
  assert.ok(en.includes("Not stuck — just picking the safest route"));
  assert.ok(en.includes("Try typing \"/\" to quickly find commands"));
  for (const lang of ["ja", "ko", "ru", "ar"]) {
    stubLanguage = lang;
    assert.deepEqual(getLoadingTips(), en);
  }
  stubLanguage = "zh-CN";
});

test("loading tip pools are clean and non-trivial", () => {
  const { getLoadingTips } = loadRendererModule("src/lib/loadingTips.ts");
  stubLanguage = "zh-CN";
  const zh = getLoadingTips();
  stubLanguage = "zh-TW";
  const tw = getLoadingTips();
  stubLanguage = "en";
  const en = getLoadingTips();
  // Curated pool sizes: zh slang 146 + tips 70 (zh-CN and localized zh-TW); en slang 79 + tips 70.
  assert.equal(zh.length, 216);
  assert.equal(tw.length, 216);
  assert.equal(en.length, 149);
  for (const pool of [zh, tw, en]) {
    assert.equal(pool.every((tip) => typeof tip === "string" && tip.trim().length > 0), true);
    assert.equal(new Set(pool).size, pool.length, "no duplicate tips");
  }
  // Brand must be replaced, WorkBuddy-specific features must not leak (both scripts).
  for (const pool of [zh, tw, en]) {
    assert.equal(pool.some((tip) => tip.includes("WorkBuddy")), false);
    for (const banned of [
      "腾讯", "騰訊", "小程序", "小程式", "个性化", "個人化", "积分", "點數",
      "PPT", "海报", "海報", "连接器", "連接器", "乐享", "樂享",
      "问一问", "做一做", "想一想",
      "Tencent", "mini-app", "Personalization", "Craft", "connector", "Lexiang",
    ]) {
      assert.equal(pool.some((tip) => tip.includes(banned)), false, `banned keyword: ${banned}`);
    }
  }
  // zh-TW pool must not leak simplified-only glyphs (hand-localized conversion QA net).
  for (const ch of ["设", "应", "归", "载", "记", "据", "单", "复", "冲", "输", "专", "变", "条", "内"]) {
    assert.equal(tw.some((tip) => tip.includes(ch)), false, `simplified glyph in zh-TW pool: ${ch}`);
  }
});

test("getLoadingTips returns a fresh copy each call", () => {
  const { getLoadingTips } = loadRendererModule("src/lib/loadingTips.ts");
  stubLanguage = "zh-CN";
  const first = getLoadingTips();
  first.push("污染条目");
  assert.equal(getLoadingTips().includes("污染条目"), false);
});

test("pickNextTip handles edges and avoids consecutive repeats", () => {
  const { pickNextTip } = loadRendererModule("src/lib/loadingTips.ts");
  assert.equal(pickNextTip([]), "");
  assert.equal(pickNextTip(["唯一"], null), "唯一");
  assert.equal(pickNextTip(["唯一"], "唯一"), "唯一");
  const tips = ["a", "b", "c"];
  for (let i = 0; i < 500; i++) {
    const current = tips[i % tips.length];
    assert.notEqual(pickNextTip(tips, current), current);
  }
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(pickNextTip(tips, null));
  assert.deepEqual([...seen].sort(), ["a", "b", "c"]);
  assert.ok(tips.includes(pickNextTip(tips, "不在池里的")));
});
