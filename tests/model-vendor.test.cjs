const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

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

const { resolveModelVendor } = loadRendererModule("src/lib/modelVendor.ts");

test("resolves WorkBuddy model list vendors", () => {
  const cases = [
    [{ provider: "workbuddy", id: "hy4.1-flash", name: "Hy4.1 flash" }, "hunyuan"],
    [{ provider: "deepseek", id: "deepseek-v4-1-flash-1214", name: "DeepSeek V4.1 Flash 1214" }, "deepseek"],
    [{ provider: "zai", id: "glm-5.3-flash", name: "GLM-5.3-Flash" }, "glm"],
    [{ provider: "moonshot", id: "kimi-k3", name: "Kimi K3" }, "kimi"],
    [{ provider: "minimax", id: "minimax-m4-highspeed", name: "MiniMax-M4-Highspeed" }, "minimax"],
    [{ provider: "qwen-portal", id: "qwen4-max", name: "Qwen4-Max" }, "qwen"],
    [{ provider: "xai", id: "grok-4", name: "Grok 4" }, "grok"],
    [{ provider: "anthropic", id: "claude-opus-4-6", name: "Claude Opus 4.6" }, "anthropic"],
    [{ provider: "openai", id: "gpt-5", name: "GPT-5" }, "openai"],
    [{ provider: "google", id: "gemini-3.5-flash", name: "Gemini 3.5 Flash" }, "gemini"],
  ];
  for (const [input, expected] of cases) {
    assert.equal(resolveModelVendor(input), expected, `${input.provider}/${input.id}`);
  }
});

test("keeps WorkBuddy priority and fallbacks", () => {
  assert.equal(resolveModelVendor({ provider: "minimax", id: "DeepSeek-Flash", name: "DeepSeek-Flash" }), "deepseek");
  assert.equal(resolveModelVendor({ provider: "openai", id: "o3-mini", name: "o3-mini" }), "openai");
  assert.equal(resolveModelVendor({ provider: "openai-codex", id: "o3-mini", name: "o3-mini" }), "openai");
  assert.equal(resolveModelVendor({ provider: "qwen-portal", id: "coder-model", name: "Coder Model" }), "qwen");
  assert.equal(resolveModelVendor({ provider: "openrouter", id: "deepseek/deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash" }), "deepseek");
  assert.equal(resolveModelVendor({ provider: "amazon-bedrock", id: "qwen.qwen3-235b-a22b", name: "Qwen3 235B" }), "qwen");
  assert.equal(resolveModelVendor({ provider: "my-proxy", id: "my-model", name: "My Model", custom: true }), "custom");
  assert.equal(resolveModelVendor({ provider: "unknown", id: "my-model", name: "My Model" }), "default");
  assert.equal(resolveModelVendor({ provider: "anthropic", id: "claude-mythos-5", name: "Claude Mythos 5" }), "anthropic");
  assert.equal(resolveModelVendor({ provider: "custom", id: "python-model", name: "Python Model", custom: true }), "custom");
  assert.equal(resolveModelVendor({ provider: "", id: "fast-model", name: "Fast" }), "fast");
  assert.equal(resolveModelVendor({ provider: "", id: "auto", name: "Auto" }), "auto");
  assert.equal(resolveModelVendor({ provider: "", id: "deep-model", name: "Deep" }), "deep");
});

test("prototype keys never leak into icon names", () => {
  assert.equal(resolveModelVendor({ provider: "constructor", id: "my-model", name: "My Model" }), "default");
  assert.equal(resolveModelVendor({ id: "constructor", name: "My Model" }), "default");
  assert.equal(resolveModelVendor({ provider: "__proto__", id: "my-model", name: "My Model" }), "default");
  assert.equal(resolveModelVendor({ id: "__proto__", custom: true }), "custom");
});
