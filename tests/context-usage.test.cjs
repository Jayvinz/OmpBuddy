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


function loadTsModule(rel, cache = new Map()) {
  if (cache.has(rel)) return cache.get(rel);
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  cache.set(rel, module.exports);
  const localRequire = (id) => {
    if (id === "./i18n" || id === "../lib/i18n") return loadI18nStub();
    if (id === "./messages") return loadTsModule("src/lib/messages.ts", cache);
    throw new Error(`Unexpected require: ${id}`);
  };
  new Function("exports", "module", "require", outputText)(module.exports, module, localRequire);
  return module.exports;
}

function loadContextUsageModule() {
  return loadTsModule("src/lib/contextUsage.ts");
}

test("formatTokenCount matches WorkBuddy K formatting", () => {
  const { formatTokenCount } = loadContextUsageModule();
  assert.equal(formatTokenCount(500), "500");
  assert.equal(formatTokenCount(50_000), "50.0K");
  assert.equal(formatTokenCount(562_100), "562.1K");
});

test("weightedTokenEstimate applies WorkBuddy character weights", () => {
  const { weightedTokenEstimate } = loadContextUsageModule();
  assert.equal(weightedTokenEstimate("a b\n"), 1);
  assert.equal(weightedTokenEstimate("中"), 1.2);
  assert.equal(weightedTokenEstimate("。"), 0.7);
  assert.equal(weightedTokenEstimate("😀"), 0.7);
});

test("distributeWithConservation conserves the exact token total", () => {
  const { distributeWithConservation } = loadContextUsageModule();
  const result = distributeWithConservation(
    { systemPrompt: 4326.85, tools: 8044.4, conversation: 9582.2, mcp: 0, skills: 3141.9 },
    20884,
  );
  assert.equal(
    result.systemPrompt + result.tools + result.conversation + result.mcp + result.skills,
    20884,
  );
  assert.equal(result.version, 1);
  assert.equal(result.mcp, 0);

  const empty = distributeWithConservation({ systemPrompt: 0, tools: 0, conversation: 0, mcp: 0, skills: 0 }, 1234);
  assert.deepEqual(empty, {
    systemPrompt: 0,
    tools: 0,
    conversation: 1234,
    mcp: 0,
    skills: 0,
    version: 1,
  });
  assert.equal(distributeWithConservation({ systemPrompt: 10 }, 0).conversation, 0);
});

test("distributeCategoryPercentages matches the WorkBuddy legend and conserves tenths", () => {
  const { distributeCategoryPercentages } = loadContextUsageModule();
  assert.deepEqual(distributeCategoryPercentages([700, 3200, 600, 4000, 400], 8.9), [
    "0.7%",
    "3.2%",
    "0.6%",
    "4%",
    "0.4%",
  ]);
  assert.deepEqual(distributeCategoryPercentages([0, 0, 0, 0, 0], 8.9), ["0%", "0%", "0%", "0%", "0%"]);
  assert.deepEqual(distributeCategoryPercentages([1, 1, 1], 10), ["3.4%", "3.3%", "3.3%"]);
});

test("buildContextUsageDetails buckets tools, skills, MCP, hidden context, images, and tool calls", () => {
  const { buildContextUsageDetails } = loadContextUsageModule();
  const details = buildContextUsageDetails({
    systemPrompt: ["You are omp.", "<skills>\n- skill-a: does a thing\n</skills>"],
    tools: [
      { name: "read", description: "Read a file", parameters: { type: "object" } },
      { name: "mcp__server_tool", description: "MCP tool", parameters: {} },
      {
        name: "Skill",
        description: "Load a skill. <available_skills>\n- skill-b: from tool\n</available_skills>",
        parameters: {},
      },
      {
        name: "ToolSearch",
        description: "Search tools.\n- mcp__server_other: other tool\n- plain tool",
        parameters: {},
      },
    ],
    messages: [
      {
        role: "user",
        content: [
          {
            type: "text",
            text: 'hello <system-reminder data-role="user-context"><project-context>project rules</project-context></system-reminder>',
          },
          { type: "image" },
        ],
      },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "think" },
          { type: "text", text: "answer" },
          { type: "toolCall", id: "call_1", name: "read", arguments: { path: "a.ts" } },
        ],
      },
      { role: "toolResult", content: [{ type: "text", text: "file contents" }, { type: "image" }] },
      { role: "developer", content: "synthetic reminder" },
      { role: "custom", content: "hidden custom", excludeFromContext: true },
      { role: "compactionSummary", summary: "summary text" },
    ],
    tokens: 10000,
    contextWindow: 100000,
  });
  assert.ok(details);
  assert.equal(details.tokens, 10000);
  assert.equal(details.contextWindow, 100000);
  const c = details.byCategory;
  assert.equal(c.version, 1);
  assert.equal(c.systemPrompt + c.tools + c.conversation + c.mcp + c.skills, 10000);
  assert.ok(c.systemPrompt > 0);
  assert.ok(c.skills > 0);
  assert.ok(c.tools > 0);
  assert.ok(c.mcp > 0);
  assert.ok(c.conversation > 0);
  // Images (user + toolResult) add 170 conversation tokens before conservation.
  const noImages = buildContextUsageDetails({
    systemPrompt: ["You are omp."],
    messages: [{ role: "user", content: "hello" }],
    tokens: 1000,
    contextWindow: 1000,
  });
  const withImages = buildContextUsageDetails({
    systemPrompt: ["You are omp."],
    messages: [
      { role: "user", content: "hello" },
      { role: "user", content: [{ type: "image" }, { type: "image" }] },
    ],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.ok(withImages.byCategory.conversation > noImages.byCategory.conversation);
});

test("buildContextUsageDetails extracts system skills, hidden user context, and MCP-only tools", () => {
  const { buildContextUsageDetails } = loadContextUsageModule();
  const withSkills = buildContextUsageDetails({
    systemPrompt: ["base instructions", "<skills>\n- skill-a: does a thing\n</skills>"],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.ok(withSkills.byCategory.skills > 0);
  assert.ok(withSkills.byCategory.systemPrompt > 0);

  const hidden = buildContextUsageDetails({
    messages: [
      {
        role: "user",
        content: 'hello <system-reminder data-role="user-context"><project-context>rules</project-context></system-reminder>',
      },
    ],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.ok(hidden.byCategory.systemPrompt > 0);
  assert.ok(hidden.byCategory.conversation > 0);

  const plain = buildContextUsageDetails({
    messages: [{ role: "user", content: "hello" }],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.equal(plain.byCategory.systemPrompt, 0);

  const mcpOnly = buildContextUsageDetails({
    tools: [{ name: "mcp__srv_tool", description: "remote tool", parameters: {} }],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.equal(mcpOnly.byCategory.mcp, 1000);
  assert.equal(mcpOnly.byCategory.tools, 0);
});

test("buildContextUsageDetails isolates toolCall, excluded custom, and compaction summary branches", () => {
  const { buildContextUsageDetails } = loadContextUsageModule();

  const toolCallOnly = buildContextUsageDetails({
    systemPrompt: ["base instructions"],
    messages: [
      {
        role: "assistant",
        content: [{ type: "toolCall", id: "call_1", name: "read", arguments: { path: "a.ts" } }],
      },
    ],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.ok(toolCallOnly.byCategory.conversation > 0);

  const excludedOnly = buildContextUsageDetails({
    messages: [{ role: "custom", content: "hidden custom", excludeFromContext: true }],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.equal(excludedOnly.byCategory.systemPrompt, 0);
  assert.equal(excludedOnly.byCategory.conversation, 1000);

  const compaction = buildContextUsageDetails({
    systemPrompt: ["base instructions"],
    messages: [{ role: "compactionSummary", summary: "summary text" }],
    tokens: 1000,
    contextWindow: 1000,
  });
  assert.ok(compaction.byCategory.conversation > 0);
});

test("buildContextUsageDetails rejects invalid usage inputs", () => {
  const { buildContextUsageDetails } = loadContextUsageModule();
  assert.equal(buildContextUsageDetails({ tokens: 0, contextWindow: 1000 }), null);
  assert.equal(buildContextUsageDetails({ tokens: 100, contextWindow: 0 }), null);
  assert.equal(buildContextUsageDetails({ tokens: Number.NaN, contextWindow: 1000 }), null);
  assert.equal(buildContextUsageDetails({ tokens: 100, contextWindow: -1 }), null);
});

test("ContextUsageController auto-opens on load, caches detail, and keeps matching usage", () => {
  const { ContextUsageController } = loadTsModule("src/lib/contextUsageControl.ts");
  const detail = {
    tokens: 50000,
    contextWindow: 562100,
    byCategory: { systemPrompt: 700, tools: 3200, conversation: 600, mcp: 4000, skills: 400, version: 1 },
  };
  const controller = new ContextUsageController();
  assert.equal(controller.click({ running: false, hasLoader: true }), "load");
  assert.equal(controller.snapshot().tip, "loading");
  assert.equal(controller.snapshot().pendingOpen, true);
  const requestId = controller.snapshot().requestId;

  controller.finish(requestId, detail);
  assert.equal(controller.snapshot().open, true);
  assert.equal(controller.snapshot().detail, detail);
  assert.equal(controller.snapshot().tip, "none");

  controller.dismiss();
  const dismissedRequestId = controller.snapshot().requestId;
  assert.equal(controller.click({ running: false, hasLoader: true }), "none");
  assert.equal(controller.snapshot().open, true);
  assert.equal(controller.snapshot().requestId, dismissedRequestId);

  assert.equal(controller.usageChanged(detail.tokens, detail.contextWindow), false);
  assert.equal(controller.snapshot().open, true);
  assert.equal(controller.usageChanged(detail.tokens + 1, detail.contextWindow), true);
  assert.equal(controller.snapshot().open, false);
  assert.equal(controller.snapshot().detail, null);
});

test("ContextUsageController ignores stale results after dismissal or usage change", () => {
  const { ContextUsageController } = loadTsModule("src/lib/contextUsageControl.ts");
  const detail = {
    tokens: 50000,
    contextWindow: 562100,
    byCategory: { systemPrompt: 700, tools: 3200, conversation: 600, mcp: 4000, skills: 400, version: 1 },
  };
  const controller = new ContextUsageController();

  assert.equal(controller.click({ running: false, hasLoader: true }), "load");
  const dismissedId = controller.snapshot().requestId;
  controller.dismiss();
  controller.finish(dismissedId, detail);
  assert.equal(controller.snapshot().open, false);
  assert.equal(controller.snapshot().detail, null);

  assert.equal(controller.click({ running: false, hasLoader: true }), "load");
  const changedId = controller.snapshot().requestId;
  assert.equal(controller.usageChanged(1, 1000), true);
  controller.finish(changedId, detail);
  assert.equal(controller.snapshot().open, false);
  assert.equal(controller.snapshot().detail, null);

  assert.equal(controller.click({ running: true, hasLoader: true }), "none");
  assert.equal(controller.snapshot().tip, "requesting");
  controller.dismiss();
  assert.equal(controller.snapshot().tip, "none");

  assert.equal(controller.click({ running: false, hasLoader: true }), "load");
  const emptyId = controller.snapshot().requestId;
  controller.finish(emptyId, null);
  assert.equal(controller.snapshot().tip, "needMessage");
  controller.dismiss();

  assert.equal(controller.click({ running: false, hasLoader: true }), "load");
  const failedId = controller.snapshot().requestId;
  controller.fail(failedId);
  assert.equal(controller.snapshot().tip, "unavailable");
});
