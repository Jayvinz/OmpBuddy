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


function loadModelRoles() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/lib/modelRoles.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    throw new Error("modelRoles should not require runtime modules");
  });
  return module.exports;
}

test("parseRoleSelector distinguishes plain selectors, thinking suffixes and complex values", () => {
  const { parseRoleSelector } = loadModelRoles();

  assert.deepEqual(parseRoleSelector("anthropic/claude-sonnet-4-5:high"), {
    raw: "anthropic/claude-sonnet-4-5:high",
    provider: "anthropic",
    id: "claude-sonnet-4-5",
    thinking: "high",
    complex: false,
  });
  assert.deepEqual(parseRoleSelector("  deepseek/deepseek-v4.1-flash "), {
    raw: "deepseek/deepseek-v4.1-flash",
    provider: "deepseek",
    id: "deepseek-v4.1-flash",
    complex: false,
  });
  // OpenRouter-style ids keep slashes after the provider.
  assert.deepEqual(parseRoleSelector("openrouter/google/gemini-3-pro"), {
    raw: "openrouter/google/gemini-3-pro",
    provider: "openrouter",
    id: "google/gemini-3-pro",
    complex: false,
  });
  // Unknown colon suffix stays part of the id, not a thinking level.
  assert.equal(parseRoleSelector("acme/model:custom").thinking, undefined);
  for (const complex of ["@slow", "a/b, c/d", "anthropic/*", "plain-id", "a/b c"]) {
    assert.equal(parseRoleSelector(complex).complex, true, complex);
  }
});

test("applyRoleDraft sets and deletes roles while preserving unknown keys", () => {
  const { applyRoleDraft } = loadModelRoles();
  const current = { default: "a/b", customRole: "x/y", slow: "c/d:high" };

  const next = applyRoleDraft(current, { smol: " e/f ", slow: null, "": "ignored", task: "" });
  assert.deepEqual(next, { default: "a/b", customRole: "x/y", smol: "e/f" });
  // Input record untouched.
  assert.deepEqual(current, { default: "a/b", customRole: "x/y", slow: "c/d:high" });

  // Clearing a saved role and then editing another role keeps the cleared role deleted.
  const cleared = applyRoleDraft(current, { slow: null });
  const edited = applyRoleDraft(cleared, { plan: "e/f" });
  assert.deepEqual(edited, { default: "a/b", customRole: "x/y", plan: "e/f" });
  assert.equal("slow" in edited, false);
});

test("fallback chain helpers preserve unknown keys and order", () => {
  const { parseFallbackChains, applyFallbackChain, addFallbackItem, moveFallbackItem, sameFallbackChains } = loadModelRoles();
  const parsed = parseFallbackChains({
    default: [" a/b ", ""],
    smol: [],
    "google/*": ["google-vertex/*"],
    bad: "not-an-array",
  });
  assert.deepEqual(parsed, { default: ["a/b"], smol: [], "google/*": ["google-vertex/*"] });

  const added = applyFallbackChain(parsed, "slow", ["c/d"]);
  assert.deepEqual(added.slow, ["c/d"]);
  assert.deepEqual(added["google/*"], ["google-vertex/*"]);
  const cleared = applyFallbackChain(added, "slow", []);
  assert.equal("slow" in cleared, false);
  assert.deepEqual(cleared["google/*"], ["google-vertex/*"]);

  assert.deepEqual(addFallbackItem(["a/b"], "c/d"), ["a/b", "c/d"]);
  assert.deepEqual(addFallbackItem(["a/b"], "a/b"), ["a/b"]);
  assert.deepEqual(addFallbackItem(["a/b"], " "), ["a/b"]);
  assert.deepEqual(moveFallbackItem(["a", "b", "c"], 1, -1), ["b", "a", "c"]);
  assert.deepEqual(moveFallbackItem(["a", "b", "c"], 2, 1), ["a", "b", "c"]);
  assert.equal(sameFallbackChains({ a: ["x", "y"], b: [] }, { b: [], a: ["x", "y"] }), true);
  assert.equal(sameFallbackChains({ a: ["x", "y"] }, { a: ["y", "x"] }), false);
  assert.equal(sameFallbackChains({ a: [] }, {}), false);
});

test("resolveRoleAssignments prefers explicit assignments and auto flags remain visible", () => {
  const { resolveRoleAssignments } = loadModelRoles();
  const rows = [
    {
      provider: "anthropic",
      id: "claude-sonnet-4-5",
      name: "Claude Sonnet",
      roles: [
        { role: "default", label: "DEFAULT", auto: true },
        { role: "smol", label: "SMOL", auto: false },
      ],
    },
    {
      provider: "openai",
      id: "gpt-5-mini",
      name: "GPT-5 mini",
      roles: [{ role: "smol", label: "SMOL", auto: false }],
    },
  ];
  const map = resolveRoleAssignments(rows);
  assert.deepEqual(map.smol, { provider: "anthropic", id: "claude-sonnet-4-5", name: "Claude Sonnet", auto: false });
  assert.deepEqual(map.default, { provider: "anthropic", id: "claude-sonnet-4-5", name: "Claude Sonnet", auto: true });
  assert.equal(map.advisor, undefined);
});

test("advisorSummary maps session state to status kinds and labels", () => {
  const { advisorSummary } = loadModelRoles();

  assert.equal(advisorSummary(null).kind, "unknown");
  assert.equal(advisorSummary({ advisorEnabled: false, advisors: [] }).kind, "off");
  assert.equal(advisorSummary({ advisorEnabled: true, advisors: [] }).kind, "pending");
  assert.equal(
    advisorSummary({
      advisorEnabled: true,
      advisors: [{ name: "advisor", status: "running", model: { provider: "anthropic", id: "claude" } }],
    }).kind,
    "running",
  );
  // Multiple advisors report the most severe status.
  const mixed = advisorSummary({
    advisorEnabled: true,
    advisors: [
      { name: "advisor", status: "running" },
      { name: "reviewer", status: "quota_exhausted" },
      { name: "paused-one", status: "paused" },
    ],
  });
  assert.equal(mixed.kind, "quota_exhausted");
  assert.equal(mixed.tone, "err");
  assert.equal(mixed.entries.length, 3);
  const noModel = advisorSummary({
    advisorEnabled: true,
    advisors: [{ name: "advisor", status: "no_model" }],
  });
  assert.equal(noModel.kind, "no_model");
  assert.equal(noModel.label, "无可用模型");
  // A paused roster entry must not hide another advisor that is running.
  const runningWithPaused = advisorSummary({
    advisorEnabled: true,
    advisors: [
      { name: "Primary Reviewer", status: "running", model: { provider: "mockprov", id: "chat-alpha" } },
      { name: "Paused Reviewer", status: "paused" },
    ],
  });
  assert.equal(runningWithPaused.kind, "running");
  assert.equal(runningWithPaused.label, "运行中");
  assert.equal(runningWithPaused.tone, "ok");
});

test("modelsForRole filters by omp role acceptance rules", () => {
  const { modelsForRole } = loadModelRoles();
  const models = [
    { provider: "anthropic", id: "claude", name: "Claude" },
    { provider: "openai", id: "gpt", name: "GPT" },
    { provider: "local", id: "tiny", name: "Tiny", kind: "tiny" },
    { provider: "google", id: "search", name: "Search", kind: "search" },
    { provider: "google", id: "webchat", name: "Web chat", kind: "chat", webSearch: {} },
    { provider: "openai", id: "img", name: "Image", kind: "image" },
    { provider: "xai", id: "tts", name: "TTS", kind: "tts" },
    { provider: "xai", id: "stt", name: "STT", kind: "stt" },
  ];

  assert.deepEqual(modelsForRole("default", models).map((m) => m.id), ["claude", "gpt", "webchat"]);
  assert.deepEqual(modelsForRole("tiny", models).map((m) => m.id), ["claude", "gpt", "tiny", "webchat"]);
  assert.deepEqual(modelsForRole("memory", models).map((m) => m.id), ["claude", "gpt", "tiny", "webchat"]);
  assert.deepEqual(modelsForRole("web", models).map((m) => m.id), ["search", "webchat"]);
  assert.deepEqual(modelsForRole("judge", models).map((m) => m.id), ["claude", "gpt", "tiny", "webchat"]);
  assert.deepEqual(modelsForRole("image", models).map((m) => m.id), ["img"]);
  assert.deepEqual(modelsForRole("speech", models).map((m) => m.id), ["tts"]);
  assert.deepEqual(modelsForRole("dictation", models).map((m) => m.id), ["stt"]);
  assert.deepEqual(modelsForRole("unknown-role", models), []);
});

test("sameRoleRecord compares non-empty entries", () => {
  const { sameRoleRecord } = loadModelRoles();
  assert.equal(sameRoleRecord({ a: "x/y" }, { a: "x/y", b: "" }), true);
  assert.equal(sameRoleRecord({ a: "x/y" }, { a: "x/z" }), false);
  assert.equal(sameRoleRecord({ a: "x/y" }, {}), false);
});

test("mergeRoleModels keeps kernel chat models and adds catalog models of other kinds", () => {
  const { mergeRoleModels } = loadModelRoles();
  const kernel = [
    { provider: "anthropic", id: "claude", name: "Claude" },
    { provider: "openai", id: "gpt-image", name: "GPT Image", kind: "image" },
  ];
  const catalog = [
    { provider: "anthropic", id: "claude", name: "Claude from catalog" },
    { provider: "openai", id: "gpt-image", name: "Dup image", kind: "image" },
    { provider: "google", id: "imagen", name: "Imagen", kind: "image" },
    { provider: "xai", id: "tts", name: "TTS", kind: "tts" },
  ];
  assert.deepEqual(
    mergeRoleModels(kernel, catalog).map((m) => `${m.id}:${m.kind ?? "chat"}`),
    ["claude:chat", "gpt-image:image", "imagen:image", "tts:tts"],
  );
});

test("modelsForRole accepts chat models for web when web-search metadata is unavailable", () => {
  const { modelsForRole } = loadModelRoles();
  const models = [
    { provider: "anthropic", id: "claude", name: "Claude" },
    { provider: "google", id: "search", name: "Search", kind: "search" },
    { provider: "openai", id: "img", name: "Image", kind: "image" },
  ];
  assert.deepEqual(modelsForRole("web", models).map((m) => m.id), ["search"]);
  assert.deepEqual(
    modelsForRole("web", models, { webSearchUnknown: true }).map((m) => m.id),
    ["claude", "search"],
  );
});
