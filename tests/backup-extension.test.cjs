const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { pathToFileURL } = require("node:url");

const EXTENSION_SOURCE = path.join(__dirname, "..", "electron", "omp", "extensions-src", "ompbuddy-backup.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

async function loadExtension(ompRoot) {
  const dir = tempDir("backup-ext");
  const copy = path.join(dir, "ompbuddy-backup.mjs");
  fs.copyFileSync(EXTENSION_SOURCE, copy);
  const previous = process.env.PI_CONFIG_ROOT;
  process.env.PI_CONFIG_ROOT = ompRoot;
  try {
    const mod = await import(pathToFileURL(copy).href);
    const handlers = new Map();
    mod.default({
      on(event, handler) {
        handlers.set(event, handler);
      },
    });
    return {
      emit: async (event, payload, ctx) => {
        const handler = handlers.get(event);
        return handler ? handler(payload, ctx) : undefined;
      },
    };
  } finally {
    if (previous === undefined) delete process.env.PI_CONFIG_ROOT;
    else process.env.PI_CONFIG_ROOT = previous;
  }
}

function readManifest(ompRoot, sessionId) {
  const file = path.join(ompRoot, "backups", sessionId, "manifest.jsonl");
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

test("backup extension parses sloppy/hashline targets with spaces and patch rename destinations", async () => {
  const ompRoot = tempDir("backup-omp");
  const workspace = tempDir("backup-ws");
  fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
  fs.writeFileSync(path.join(workspace, "my file.txt"), "my original");
  fs.writeFileSync(path.join(workspace, "quoted file.txt"), "quoted original");
  fs.writeFileSync(path.join(workspace, "src", "a.ts"), "a original");
  fs.writeFileSync(path.join(workspace, "src", "b.ts"), "b original");
  fs.writeFileSync(path.join(workspace, "dest b.ts"), "dest original");
  const extension = await loadExtension(ompRoot);
  const ctx = { cwd: workspace, sessionManager: { getSessionId: () => "sess-1" } };
  await extension.emit("session_start", {}, ctx);
  await extension.emit("turn_start", {}, ctx);
  await extension.emit("before_agent_start", {}, ctx);
  await extension.emit(
    "tool_call",
    { toolName: "edit", toolCallId: "t1", input: { input: '@@:open "quoted file.txt"\n@@:find\nold\n@@:rep\nnew' } },
    ctx,
  );
  await extension.emit(
    "tool_call",
    { toolName: "edit", toolCallId: "t2", input: { input: "@@:open my file.txt\n@@:find\nold\n@@:rep\nnew" } },
    ctx,
  );
  await extension.emit(
    "tool_call",
    { toolName: "edit", toolCallId: "t3", input: { input: "[src/a.ts#ABCD]\nPUT 1: x" } },
    ctx,
  );
  await extension.emit(
    "tool_call",
    {
      toolName: "edit",
      toolCallId: "t4",
      input: { input: "[src/a.ts#ABCD]\nPUT 1: x\n[src/b.ts#ABCD]\nPUT 1: y" },
    },
    ctx,
  );
  await extension.emit(
    "tool_call",
    {
      toolName: "edit",
      toolCallId: "t5",
      input: { path: "src/a.ts", edits: [{ op: "update", diff: "@@", rename: "dest b.ts" }] },
    },
    ctx,
  );
  const records = readManifest(ompRoot, "sess-1").filter((record) => record.type === "backup");
  const paths = new Set(records.map((record) => record.relPath));
  for (const expected of ["quoted file.txt", "my file.txt", "src/a.ts", "src/b.ts", "dest b.ts"]) {
    assert.ok(paths.has(expected), `missing backup for ${expected}: ${[...paths].join(", ")}`);
  }
});

test("backup extension keeps round numbers monotonic across session restarts", async () => {
  const ompRoot = tempDir("backup-round-omp");
  const workspace = tempDir("backup-round-ws");
  fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
  fs.writeFileSync(path.join(workspace, "src", "a.ts"), "a original");
  fs.writeFileSync(path.join(workspace, "src", "b.ts"), "b original");
  const ctx = { cwd: workspace, sessionManager: { getSessionId: () => "sess-round" } };
  const first = await loadExtension(ompRoot);
  await first.emit("session_start", {}, ctx);
  await first.emit("turn_start", {}, ctx);
  await first.emit("before_agent_start", {}, ctx);
  await first.emit("tool_call", { toolName: "write", toolCallId: "t1", input: { path: "src/a.ts" } }, ctx);
  assert.equal(Math.max(...readManifest(ompRoot, "sess-round").map((record) => record.round ?? 0)), 1);

  const second = await loadExtension(ompRoot);
  await second.emit("session_start", {}, ctx);
  await second.emit("turn_start", {}, ctx);
  await second.emit("before_agent_start", {}, ctx);
  await second.emit("tool_call", { toolName: "write", toolCallId: "t2", input: { path: "src/b.ts" } }, ctx);
  const records = readManifest(ompRoot, "sess-round").filter((record) => record.type === "backup");
  assert.equal(records.find((record) => record.relPath === "src/b.ts").round, 2);
  assert.equal(Math.max(...records.map((record) => record.round ?? 0)), 2);
});
