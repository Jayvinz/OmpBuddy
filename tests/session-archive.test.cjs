const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const {
  listSessions,
  normalizeMetaEntry,
  readSessionMeta,
  setSessionArchived,
  setSessionGroup,
  setSessionMode,
  setSessionWorktree,
} = require("../out/debug/electron/sessions.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

function loadRendererModule(rel) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

test("normalizeMetaEntry keeps valid archivedAt and drops invalid values", () => {
  assert.equal(normalizeMetaEntry({ sessionId: "empty" }), null);
  const kept = normalizeMetaEntry({ sessionId: "a", archivedAt: 1234567890 });
  assert.equal(kept.archivedAt, 1234567890);
  for (const bad of [0, -1, NaN, Infinity, 1.5, "123", null]) {
    assert.equal(normalizeMetaEntry({ sessionId: "a", archivedAt: bad }), null, String(bad));
  }
  const withGroup = normalizeMetaEntry({ sessionId: "a", groupCwd: "/tmp/group", archivedAt: -5 });
  assert.ok(withGroup);
  assert.equal(withGroup.archivedAt, undefined);
  assert.equal(withGroup.groupCwd, path.resolve("/tmp/group"));
});

test("setSessionArchived writes, removes and preserves other metadata idempotently", async () => {
  const userDataDir = tempDir("archive-meta");
  const workspace = tempDir("archive-workspace");
  const id = "0190f8c4-7a1b-7cde-8f01-0123456789ab";
  try {
    await setSessionGroup(userDataDir, id, workspace);
    await setSessionMode(userDataDir, id, "cli");
    await setSessionWorktree(userDataDir, {
      sessionId: id,
      groupCwd: workspace,
      path: path.join(workspace, "wt"),
      branch: "task/archive",
      baseBranch: "main",
      repoCwd: workspace,
      createdAt: 123,
    });

    await setSessionArchived(userDataDir, id, true);
    let meta = await readSessionMeta(userDataDir);
    assert.ok(meta[id]);
    const firstArchivedAt = meta[id].archivedAt;
    assert.ok(typeof firstArchivedAt === "number" && Number.isFinite(firstArchivedAt) && firstArchivedAt > 0);
    assert.equal(meta[id].groupCwd, path.resolve(workspace));
    assert.equal(meta[id].mode, "cli");
    assert.equal(meta[id].worktree?.branch, "task/archive");

    await setSessionArchived(userDataDir, id, true);
    meta = await readSessionMeta(userDataDir);
    assert.equal(meta[id].archivedAt, firstArchivedAt);

    await setSessionArchived(userDataDir, id, false);
    meta = await readSessionMeta(userDataDir);
    assert.equal(meta[id].archivedAt, undefined);
    assert.equal(meta[id].groupCwd, path.resolve(workspace));
    assert.equal(meta[id].mode, "cli");
    assert.equal(meta[id].worktree?.branch, "task/archive");

    await setSessionArchived(userDataDir, id, false);
    meta = await readSessionMeta(userDataDir);
    assert.equal(meta[id].archivedAt, undefined);
    assert.equal(meta[id].mode, "cli");

    const soloId = "0190f8c4-7a1b-7cde-8f01-000000000001";
    await setSessionArchived(userDataDir, soloId, true);
    meta = await readSessionMeta(userDataDir);
    assert.ok(meta[soloId]?.archivedAt > 0);
    await setSessionArchived(userDataDir, soloId, false);
    meta = await readSessionMeta(userDataDir);
    assert.equal(meta[soloId], undefined);

    await assert.rejects(() => setSessionArchived(userDataDir, "   ", true));
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("listSessions maps archivedAt and unarchive restores the session", async () => {
  const agentDir = tempDir("archive-agent");
  const userDataDir = tempDir("archive-user");
  const workspace = tempDir("archive-list-workspace");
  const id = "0190f8c4-7a1b-7cde-8f01-0123456789ac";
  try {
    const bucket = path.join(agentDir, "sessions", "test-bucket");
    fs.mkdirSync(bucket, { recursive: true });
    const file = path.join(bucket, `2026-01-01T00-00-00-000Z_${id}.jsonl`);
    const lines = [
      JSON.stringify({ type: "title", v: 1, title: "归档会话", source: "user", updatedAt: new Date().toISOString(), pad: "" }),
      JSON.stringify({ type: "session", id, timestamp: new Date().toISOString(), cwd: workspace }),
      JSON.stringify({
        type: "message",
        message: { role: "assistant", content: [{ type: "text", text: "hi" }], stopReason: "stop" },
      }),
    ];
    fs.writeFileSync(file, `${lines.join("\n")}\n`, "utf8");

    await setSessionArchived(userDataDir, id, true);
    let list = await listSessions(agentDir, userDataDir);
    let row = list.find((session) => session.id === id);
    assert.ok(row);
    assert.ok(typeof row.archivedAt === "number" && row.archivedAt > 0);
    assert.equal(row.title, "归档会话");

    await setSessionArchived(userDataDir, id, false);
    list = await listSessions(agentDir, userDataDir);
    row = list.find((session) => session.id === id);
    assert.ok(row);
    assert.equal(row.archivedAt, undefined);
  } finally {
    fs.rmSync(agentDir, { recursive: true, force: true });
    fs.rmSync(userDataDir, { recursive: true, force: true });
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

test("filterVisibleSessions excludes archived sessions and archivedSessions sorts by archivedAt desc", () => {
  const { archivedSessions, filterVisibleSessions } = loadRendererModule("src/lib/sessionArchive.ts");
  const sessions = [
    { id: "a", archivedAt: 100 },
    { id: "b" },
    { id: "c", archivedAt: 300 },
    { id: "d", archivedAt: 0 },
  ];
  assert.deepEqual(filterVisibleSessions(sessions).map((session) => session.id), ["b", "d"]);
  assert.deepEqual(archivedSessions(sessions).map((session) => session.id), ["c", "a"]);
});
