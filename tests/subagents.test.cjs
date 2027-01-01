const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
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


const {
  deleteSession,
  listSessions,
  parseVibeLifecycleEvents,
  readSessionSubagentMessages,
  readSessionSubagents,
} = require("../out/debug/electron/sessions.js");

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

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

test("subagent frame parsers normalize lifecycle, progress, and snapshot payloads", () => {
  const { mergeSubagentInfo, parseSubagentLifecycle, parseSubagentProgress, parseSubagentSnapshot } =
    loadTsModule("src/lib/subagents.ts");

  const started = parseSubagentLifecycle({
    id: "黄蓉",
    index: 1,
    agent: "amazing-dev-product-manager",
    agentSource: "bundled",
    description: "产品经理",
    status: "started",
    sessionFile: "/tmp/黄蓉.jsonl",
  });
  assert.equal(started.status, "running");
  assert.equal(started.agent, "amazing-dev-product-manager");
  assert.equal(started.sessionFile, "/tmp/黄蓉.jsonl");

  const progress = parseSubagentProgress({
    index: 1,
    agent: "amazing-dev-product-manager",
    agentSource: "bundled",
    task: "Complete assignment thoroughly:\n\n写 PRD",
    assignment: "写 PRD",
    sessionFile: "/tmp/黄蓉.jsonl",
    progress: {
      id: "黄蓉",
      status: "running",
      durationMs: 1250,
      toolCount: 2,
      description: "整理需求",
      recentTools: [],
      recentOutput: [],
    },
  });
  assert.equal(progress.assignment, "写 PRD");
  assert.equal(progress.durationMs, 1250);
  assert.equal(progress.toolCount, 2);

  const merged = mergeSubagentInfo(started, progress);
  assert.equal(merged.description, "整理需求");
  assert.equal(merged.assignment, "写 PRD");
  assert.equal(merged.sessionFile, "/tmp/黄蓉.jsonl");

  const finished = mergeSubagentInfo(
    merged,
    parseSubagentLifecycle({
      id: "黄蓉",
      index: 1,
      agent: "amazing-dev-product-manager",
      status: "completed",
    }),
  );
  assert.equal(finished.status, "completed");
  assert.equal(finished.assignment, "写 PRD");
  assert.equal(finished.description, "整理需求");
  assert.equal(finished.durationMs, 1250);

  const snapshot = parseSubagentSnapshot({
    id: "黄蓉",
    index: 0,
    agent: "task",
    status: "running",
    task: "Do work",
    assignment: "Implement work",
    lastUpdate: 42,
    progress: { status: "running", tokens: 10, durationMs: 99 },
  });
  assert.equal(snapshot.status, "running");
  assert.equal(snapshot.lastUpdate, 42);
  assert.equal(snapshot.durationMs, 99);
  assert.equal(parseSubagentSnapshot({ id: "x", status: "started" }).status, "running");
  assert.equal(parseSubagentProgress({ progress: { status: "running" } }), null);
});

test("mergeSubagentMessages keeps history and appends only the live tail", () => {
  const { mergeSubagentMessages } = loadTsModule("src/lib/subagents.ts");
  const { toUiMessage } = loadTsModule("src/lib/messages.ts");

  const history = [
    { role: "user", content: [{ type: "text", text: "写 PRD" }] },
    { role: "assistant", content: [{ type: "text", text: "我先看代码" }], timestamp: 100 },
  ];
  const live = [
    toUiMessage(history[0], "live:u"),
    toUiMessage(history[1], "live:a"),
    { key: "live:stream", role: "assistant", content: [{ type: "text", text: "正在分析" }], streaming: true },
  ];

  const merged = mergeSubagentMessages(history, live, "黄蓉");
  assert.equal(merged.length, 3);
  assert.equal(merged[0].key, "sub:黄蓉:hist:0");
  assert.equal(merged[1].key, "sub:黄蓉:hist:1");
  assert.equal(merged[2].key, "live:stream");
  assert.equal(merged[2].streaming, true);

  const missedPrefix = mergeSubagentMessages(history, [live[2]], "黄蓉");
  assert.equal(missedPrefix.length, 3);
  assert.equal(missedPrefix[2].key, "live:stream");

  assert.equal(mergeSubagentMessages([], live, "黄蓉"), live);
});

test("reduceSubagentEvent updates streaming messages and tool states", () => {
  const { reduceSubagentEvent } = loadTsModule("src/lib/subagents.ts");
  let seq = 0;
  const nextKey = () => `k${++seq}`;
  let state = { messages: [], toolStates: {}, openKey: null };

  state = reduceSubagentEvent(
    state,
    { type: "message_start", message: { role: "assistant", content: [{ type: "thinking", thinking: "想" }] } },
    nextKey,
  );
  assert.equal(state.messages.length, 1);
  assert.equal(state.messages[0].key, "k1");
  assert.equal(state.messages[0].streaming, true);
  assert.equal(state.openKey, "k1");

  state = reduceSubagentEvent(
    state,
    {
      type: "message_update",
      message: { role: "assistant", content: [{ type: "text", text: "答" }] },
    },
    nextKey,
  );
  assert.equal(state.messages.length, 1);
  assert.equal(state.messages[0].key, "k1");
  assert.equal(state.messages[0].content[0].text, "答");
  assert.equal(state.messages[0].streaming, true);

  state = reduceSubagentEvent(
    state,
    { type: "message_end", message: { role: "assistant", content: [{ type: "text", text: "答" }] } },
    nextKey,
  );
  assert.equal(state.openKey, null);
  assert.equal(state.messages[0].streaming, false);

  const openState = reduceSubagentEvent(
    state,
    { type: "message_start", message: { role: "assistant", content: [] } },
    nextKey,
  );
  const restarted = reduceSubagentEvent(
    openState,
    { type: "message_start", message: { role: "assistant", content: [{ type: "text", text: "next" }] } },
    nextKey,
  );
  assert.equal(restarted.messages.length, 3);
  assert.equal(restarted.messages[1].streaming, false);
  assert.equal(restarted.messages[2].streaming, true);
  assert.equal(restarted.openKey, "k3");

  let toolState = reduceSubagentEvent(
    state,
    { type: "tool_execution_start", toolCallId: "t1", toolName: "bash", args: { command: "ls" }, intent: "列目录" },
    nextKey,
  );
  assert.equal(toolState.toolStates.t1.status, "running");
  assert.equal(toolState.toolStates.t1.intent, "列目录");
  toolState = reduceSubagentEvent(
    toolState,
    { type: "tool_execution_update", toolCallId: "t1", partialResult: "out" },
    nextKey,
  );
  assert.equal(toolState.toolStates.t1.partialResult, "out");
  toolState = reduceSubagentEvent(
    toolState,
    {
      type: "tool_execution_end",
      toolCallId: "t1",
      result: { content: [{ type: "text", text: "done" }] },
      isError: false,
    },
    nextKey,
  );
  assert.equal(toolState.toolStates.t1.status, "done");
  assert.equal(toolState.toolStates.t1.result.content[0].text, "done");
  assert.equal(
    reduceSubagentEvent(toolState, { type: "tool_execution_update", toolCallId: "missing" }, nextKey),
    toolState,
  );
  assert.equal(reduceSubagentEvent(toolState, { type: "agent_start" }, nextKey), toolState);
});

test("groupChatMessages groups assistant turns and skips tool results", () => {
  const { groupChatMessages } = loadTsModule("src/lib/messages.ts");
  const messages = [
    { key: "u1", role: "user", content: [] },
    { key: "a1", role: "assistant", content: [] },
    { key: "tr", role: "toolResult", content: [] },
    { key: "d", role: "developer", content: [] },
    { key: "a2", role: "assistant", content: [] },
    { key: "u2", role: "user", content: [] },
  ];
  const items = groupChatMessages(messages, 4);
  assert.deepEqual(
    items.map((item) => item.kind),
    ["user", "assistant", "user"],
  );
  const assistant = items[1];
  assert.deepEqual(
    assistant.msgs.map((msg) => msg.key),
    ["a1", "a2"],
  );
  assert.equal(assistant.containsLast, true);
});

test("subagent naming helpers strip the task preamble and fall back for generic agents", () => {
  const { cleanSubagentTaskText, subagentName, subagentRole, subagentStatusText } = loadTsModule("src/lib/subagents.ts");
  assert.equal(
    cleanSubagentTaskText("Complete assignment thoroughly:\n\n整理需求并输出 PRD"),
    "整理需求并输出 PRD",
  );
  assert.equal(subagentRole({ agent: "产品经理（PM）", description: "整理需求" }), "产品经理（PM）");
  assert.equal(subagentRole({ agent: "task", description: "整理需求" }), "整理需求");
  assert.equal(subagentName({ id: "黄蓉", agent: "产品经理（PM）", description: "整理需求" }), "黄蓉");
  assert.equal(subagentName({ id: "整理需求", agent: "task", description: "整理需求" }), "");
  assert.equal(subagentStatusText("running"), "执行中");
});

test("vibe helpers detect tier and worker state labels", () => {
  const { vibeStateText, vibeTierOf } = loadTsModule("src/lib/subagents.ts");
  assert.equal(vibeTierOf({ description: "vibe fast session" }), "fast");
  assert.equal(vibeTierOf({ description: "Vibe Good Session" }), "good");
  assert.equal(vibeTierOf({ vibeTier: "good", description: "anything" }), "good");
  assert.equal(vibeTierOf({ description: "General-purpose subagent" }), null);
  assert.equal(vibeTierOf({ description: "vibe worker" }), null);
  assert.equal(vibeStateText("running"), "运行中");
  assert.equal(vibeStateText("idle"), "待命");
  assert.equal(vibeStateText("stopped"), "已停止");
  assert.equal(vibeStateText(undefined), "");
});

test("parseVibeLifecycleEvents folds spawn, turns, tombstones and ignores malformed entries", () => {
  const lines = [
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v1", action: "spawn", cli: "fast", childSessionFile: "v1.jsonl", createdAt: 100 } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v1", action: "turn-started", turn: 1 } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v1", action: "turn-settled", turn: 1 } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v2", action: "spawn", cli: "good", childSessionFile: "v2.jsonl", createdAt: 200 } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v2", action: "turn-started", turn: 1 } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v2", action: "tombstone", reason: "explicit-kill" } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v3", action: "spawn", cli: "fast", createdAt: 300 } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v3", action: "tombstone", reason: "mode-exit" } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "v3", action: "tombstone-revoked", reason: "mode-exit" } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "bad", action: "spawn", cli: "slow" } },
    { type: "custom", customType: "vibe-session-lifecycle", data: { version: 1, id: "orphan", action: "turn-started", turn: 1 } },
    { type: "message", message: { role: "user", content: "ignored" } },
  ];
  const records = parseVibeLifecycleEvents(lines.map((line) => JSON.stringify(line)).join("\n"));
  assert.equal(records.length, 3);
  assert.deepEqual(records[0], { id: "v1", cli: "fast", childSessionFile: "v1.jsonl", createdAt: 100, state: "idle", turns: 1 });
  assert.deepEqual(records[1], { id: "v2", cli: "good", childSessionFile: "v2.jsonl", createdAt: 200, state: "stopped", turns: 1 });
  assert.deepEqual(records[2], { id: "v3", cli: "fast", childSessionFile: "v3.jsonl", createdAt: 300, state: "idle", turns: 0 });
});

test("readSessionSubagents attaches vibe tier/state and synthesizes missing transcripts", async () => {
  const agentDir = tempDir("vibe-subagents");
  const workspace = path.join(agentDir, "workspace");
  fs.mkdirSync(workspace, { recursive: true });
  const sessionDir = path.join(agentDir, "sessions", "proj");
  fs.mkdirSync(sessionDir, { recursive: true });
  const parentFile = path.join(sessionDir, "2026-01-01T00-00-00-000Z_parent.jsonl");
  const timestamp = "2026-01-01T00:00:00.000Z";
  const lifecycle = (data) => ({ type: "custom", customType: "vibe-session-lifecycle", timestamp, data });
  const parentLines = [
    { type: "session", id: "parent", timestamp, cwd: workspace },
    lifecycle({ version: 1, id: "v-fast", action: "spawn", cli: "fast", childSessionFile: "v-fast.jsonl", createdAt: 1000 }),
    lifecycle({ version: 1, id: "v-fast", action: "turn-started", turn: 1 }),
    lifecycle({ version: 1, id: "v-fast", action: "turn-settled", turn: 1 }),
    lifecycle({ version: 1, id: "v-good", action: "spawn", cli: "good", childSessionFile: "v-good.jsonl", createdAt: 2000 }),
    lifecycle({ version: 1, id: "v-good", action: "turn-started", turn: 1 }),
    lifecycle({ version: 1, id: "v-stopped", action: "spawn", cli: "fast", childSessionFile: "v-stopped.jsonl", createdAt: 3000 }),
    lifecycle({ version: 1, id: "v-stopped", action: "tombstone", reason: "explicit-kill" }),
  ];
  fs.writeFileSync(parentFile, `${parentLines.map((line) => JSON.stringify(line)).join("\n")}\n`);
  const artifactsDir = parentFile.replace(/\.jsonl$/, "");
  fs.mkdirSync(artifactsDir, { recursive: true });
  const child = [
    { type: "session", id: "v-fast", timestamp, cwd: workspace, forkTrigger: "task", parentSession: parentFile },
    { type: "session_init", id: "i1", parentId: null, timestamp, task: "say hi", agent: "sonic", tools: ["read"], systemPrompt: [] },
    { type: "message", id: "m1", parentId: null, timestamp, message: { role: "user", content: [{ type: "text", text: "say hi" }], timestamp: 1100 } },
    { type: "message", id: "m2", parentId: null, timestamp, message: { role: "assistant", content: [{ type: "text", text: "VIBE_FAST_OUTPUT" }], stopReason: "stop", timestamp: 1200 } },
  ];
  fs.writeFileSync(path.join(artifactsDir, "v-fast.jsonl"), `${child.map((line) => JSON.stringify(line)).join("\n")}\n`);

  const transcripts = await readSessionSubagents(agentDir, parentFile);
  const byId = new Map(transcripts.map((item) => [item.id, item]));
  assert.equal(byId.get("v-fast")?.vibeTier, "fast");
  assert.equal(byId.get("v-fast")?.vibeState, "idle");
  assert.equal(byId.get("v-fast")?.status, "completed");
  assert.equal(byId.get("v-good")?.vibeTier, "good");
  assert.equal(byId.get("v-good")?.vibeState, "running");
  assert.equal(byId.get("v-good")?.status, "running");
  assert.equal(byId.get("v-stopped")?.vibeTier, "fast");
  assert.equal(byId.get("v-stopped")?.vibeState, "stopped");
  assert.equal(byId.get("v-stopped")?.status, "aborted");
  const messages = await readSessionSubagentMessages(agentDir, byId.get("v-fast").sessionFile);
  assert.equal(messages.length, 2);
});

test("readSessionSubagents reads nested task transcripts, infers status, and loads messages on demand", async () => {
  const agentDir = tempDir("subagents");
  const workspace = path.join(agentDir, "workspace");
  fs.mkdirSync(workspace, { recursive: true });
  const sessionDir = path.join(agentDir, "sessions", "proj");
  fs.mkdirSync(sessionDir, { recursive: true });
  const parentFile = path.join(sessionDir, "2026-01-01T00-00-00-000Z_parent.jsonl");
  const timestamp = "2026-01-01T00:00:00.000Z";
  const parentLines = [
    { type: "session", id: "parent", timestamp, cwd: workspace },
    { type: "message", id: "p1", parentId: null, timestamp, message: { role: "user", content: "hello" } },
  ];
  fs.writeFileSync(parentFile, `${parentLines.map((line) => JSON.stringify(line)).join("\n")}\n`);

  const artifactsDir = parentFile.replace(/\.jsonl$/, "");
  fs.mkdirSync(artifactsDir, { recursive: true });
  const writeTranscript = (file, lines) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`);
  };
  const blobHash = "a".repeat(64);
  const blobBytes = Buffer.from([137, 80, 78, 71]);
  fs.mkdirSync(path.join(agentDir, "blobs"), { recursive: true });
  fs.writeFileSync(path.join(agentDir, "blobs", blobHash), blobBytes);
  const header = (id) => ({
    type: "session",
    id,
    timestamp,
    cwd: workspace,
    forkTrigger: "task",
    parentSession: parentFile,
  });
  const init = (task, agent, parentToolCallId) => ({
    type: "session_init",
    id: "i1",
    parentId: null,
    timestamp,
    task,
    agent,
    tools: ["read"],
    systemPrompt: [],
    ...(parentToolCallId ? { parentToolCallId } : {}),
  });
  const message = (id, role, rest) => ({
    type: "message",
    id,
    parentId: null,
    timestamp,
    message: { role, ...rest },
  });

  const topFile = path.join(artifactsDir, "黄蓉.jsonl");
  writeTranscript(topFile, [
    header("sub-huangrong"),
    init("Complete assignment thoroughly:\n\n写 PRD", "amazing-dev-product-manager", "call-1"),
    message("m1", "user", { content: [{ type: "text", text: "Complete assignment thoroughly:\n\n写 PRD" }], timestamp: 1000 }),
    message("m2", "assistant", {
      content: [
        { type: "text", text: "已完成" },
        { type: "image", data: `blob:sha256:${blobHash}`, mimeType: "image/png" },
        { type: "image", data: `blob:sha256:${"f".repeat(64)}`, mimeType: "image/png" },
      ],
      stopReason: "stop",
      timestamp: 4000,
    }),
  ]);

  const nestedFile = path.join(artifactsDir, "黄蓉", "黄蓉.郭靖.jsonl");
  writeTranscript(nestedFile, [
    header("sub-guojing"),
    init("Complete assignment thoroughly:\n\n检查目录", "explorer", "call-nested"),
    message("n1", "user", { content: [{ type: "text", text: "Complete assignment thoroughly:\n\n检查目录" }], timestamp: 5000 }),
    message("n2", "assistant", {
      content: [{ type: "toolCall", id: "yield-1", name: "yield", arguments: { result: "ok" } }],
      stopReason: "toolUse",
      timestamp: 7000,
    }),
    message("n3", "toolResult", {
      toolCallId: "yield-1",
      toolName: "yield",
      isError: false,
      content: [{ type: "text", text: "ok" }],
      timestamp: 7100,
    }),
  ]);

  writeTranscript(path.join(artifactsDir, "失败代理.jsonl"), [
    header("sub-length"),
    init("Complete assignment thoroughly:\n\n失败", "task"),
    message("f1", "user", { content: [{ type: "text", text: "失败" }], timestamp: 1000 }),
    message("f2", "assistant", { content: [{ type: "text", text: "截断" }], stopReason: "length", timestamp: 2000 }),
  ]);

  writeTranscript(path.join(artifactsDir, "错误代理.jsonl"), [
    header("sub-bad-yield"),
    init("Complete assignment thoroughly:\n\n错误", "task"),
    message("e1", "user", { content: [{ type: "text", text: "错误" }], timestamp: 1000 }),
    message("e2", "assistant", {
      content: [{ type: "toolCall", id: "yield-bad", name: "yield" }],
      stopReason: "toolUse",
      timestamp: 2000,
    }),
    message("e3", "toolResult", {
      toolCallId: "yield-bad",
      toolName: "yield",
      isError: true,
      content: [{ type: "text", text: "schema error" }],
      timestamp: 2100,
    }),
  ]);

  writeTranscript(path.join(artifactsDir, "等待代理.jsonl"), [
    header("sub-waiting"),
    init("Complete assignment thoroughly:\n\n继续", "task"),
    message("w1", "user", { content: [{ type: "text", text: "开始" }], timestamp: 1000 }),
    message("w2", "assistant", { content: [{ type: "text", text: "完成" }], stopReason: "stop", timestamp: 2000 }),
    message("w3", "user", { content: [{ type: "text", text: "继续" }], timestamp: 3000 }),
  ]);

  writeTranscript(path.join(artifactsDir, "advisor.jsonl"), [
    { type: "session", id: "advisor", timestamp, cwd: workspace },
  ]);

  const transcripts = await readSessionSubagents(agentDir, parentFile);
  const byId = new Map(transcripts.map((item) => [item.id, item]));
  assert.deepEqual(
    [...byId.keys()].sort(),
    ["失败代理", "等待代理", "错误代理", "黄蓉", "黄蓉.郭靖"].sort(),
  );
  assert.equal("messages" in byId.get("黄蓉"), false);
  assert.equal(byId.get("黄蓉").status, "completed");
  assert.equal(byId.get("黄蓉").durationMs, 3000);
  assert.equal(byId.get("黄蓉.郭靖").sessionFile, nestedFile);
  assert.equal(byId.get("黄蓉.郭靖").parentToolCallId, "call-nested");
  assert.equal(byId.get("黄蓉.郭靖").status, "completed");
  assert.equal(byId.get("失败代理").status, "failed");
  assert.equal(byId.get("错误代理").status, "failed");
  assert.equal(byId.get("等待代理").status, "aborted");

  const messages = await readSessionSubagentMessages(agentDir, byId.get("黄蓉").sessionFile);
  assert.equal(messages.length, 2);
  assert.equal(messages[1].content[0].text, "已完成");
  assert.equal(messages[1].content[1].data, blobBytes.toString("base64"));
  assert.equal(messages[1].content[1].mimeType, "image/png");
  assert.equal(messages[1].content[2].data, `blob:sha256:${"f".repeat(64)}`);

  const listed = await listSessions(agentDir);
  assert.deepEqual(
    listed.map((session) => session.id),
    ["parent"],
  );

  const deleted = await deleteSession(agentDir, parentFile);
  assert.equal(deleted.orphanArtifacts, undefined);
  assert.equal(fs.existsSync(parentFile), false);
  assert.equal(fs.existsSync(artifactsDir), false);
  fs.rmSync(agentDir, { recursive: true, force: true });
});
