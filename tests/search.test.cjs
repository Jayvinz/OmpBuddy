const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const {
  MATCH_LEVEL,
  RecentVisitsStore,
  SearchService,
  buildSummary,
  classifyTitleLevel,
  collectWorkspaceFiles,
  extractMessageText,
  findHighlights,
  flattenCapabilities,
  normalizeSearchText,
  parseSearchRequest,
  sanitizeIndexableText,
} = require("../out/debug/electron/search.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

function messageEntry(role, text, id = "m1") {
  return {
    type: "message",
    id,
    message: { role, content: [{ type: "text", text }] },
  };
}

function writeSession(dir, id, title, entries, options = {}) {
  const updatedAt = options.updatedAt ?? Date.now();
  const file = path.join(dir, `${id}.jsonl`);
  const lines = [
    JSON.stringify({ type: "title", v: 1, title, source: "user", updatedAt: new Date(updatedAt).toISOString(), pad: "" }),
    JSON.stringify({
      type: "session",
      version: 3,
      id,
      timestamp: new Date(updatedAt).toISOString(),
      cwd: options.cwd ?? "C:\\work\\repo",
    }),
    ...entries.map((entry) => JSON.stringify(entry)),
  ];
  fs.writeFileSync(file, `${lines.join("\n")}\n`, "utf8");
  return {
    id,
    file,
    dir,
    cwd: options.cwd ?? "C:\\work\\repo",
    groupCwd: options.groupCwd ?? options.cwd ?? "C:\\work\\repo",
    title,
    createdAt: updatedAt,
    updatedAt,
    status: options.status ?? "completed",
  };
}

test("normalizeSearchText folds case and full-width punctuation", () => {
  assert.equal(normalizeSearchText("Ａ，。；：【】（）？！"), "ａ,.;:[]()?!");
  assert.equal(normalizeSearchText("Hello，世界。"), "hello,世界.");
  assert.equal(normalizeSearchText("A；B：C【D】（E）？F！"), "a;b:c[d](e)?f!");
});

test("classifyTitleLevel covers exact, prefix, phrase, partial and CJK", () => {
  assert.equal(classifyTitleLevel("Alpha", "alpha"), MATCH_LEVEL.EXACT);
  assert.equal(classifyTitleLevel("Alpha roadmap", "alpha"), MATCH_LEVEL.PREFIX);
  assert.equal(classifyTitleLevel("My alpha roadmap", "alpha"), MATCH_LEVEL.PHRASE);
  assert.equal(classifyTitleLevel("beta alpha", "alpha beta"), MATCH_LEVEL.PARTIAL);
  assert.equal(classifyTitleLevel("工具搜索", "搜索工具"), MATCH_LEVEL.PARTIAL);
  assert.equal(classifyTitleLevel("工具搜索", "搜索"), MATCH_LEVEL.PHRASE);
  assert.equal(classifyTitleLevel("Alpha", "beta"), undefined);
  assert.equal(classifyTitleLevel("", "alpha"), undefined);
});

test("findHighlights returns all occurrences and buildSummary keeps highlight offsets", () => {
  assert.deepEqual(findHighlights("Alpha alpha ALPHA", "alpha"), [
    [0, 5],
    [6, 11],
    [12, 17],
  ]);
  const text = `${"x".repeat(80)} needle ${"y".repeat(220)}`;
  const { summary, highlights } = buildSummary(text, "needle");
  assert.ok(summary.startsWith("…"));
  assert.equal(highlights.length, 1);
  assert.equal(summary.slice(highlights[0][0], highlights[0][1]), "needle");
});

test("sanitizeIndexableText and extractMessageText strip system tags and skip non-text roles", () => {
  assert.equal(
    sanitizeIndexableText("<system-reminder>secret</system-reminder> <user_query>hello</user_query> <image_local_path>x</image_local_path>"),
    "hello",
  );
  const user = extractMessageText({
    type: "message",
    id: "u1",
    message: { role: "user", content: [{ type: "text", text: "  <system-reminder>ignore</system-reminder> find me " }] },
  });
  assert.deepEqual(user, { role: "user", text: "find me", messageId: "u1" });
  const assistant = extractMessageText({
    type: "message",
    id: "a1",
    message: {
      role: "assistant",
      content: [
        { type: "thinking", thinking: "not indexed" },
        { type: "text", text: "answer text" },
      ],
    },
  });
  assert.deepEqual(assistant, { role: "assistant", text: "answer text", messageId: "a1" });
  assert.equal(
    extractMessageText({ type: "message", message: { role: "assistant", content: [{ type: "thinking", thinking: "x" }] } }),
    null,
  );
  assert.equal(extractMessageText({ type: "message", message: { role: "toolResult", content: "x" } }), null);
  assert.equal(extractMessageText({ type: "custom", message: { role: "user", content: "x" } }), null);
  assert.equal(extractMessageText({ type: "message", message: { role: "user", content: "<system-reminder>only</system-reminder>" } }), null);
});

test("parseSearchRequest validates keyword, category and limit", () => {
  assert.throws(() => parseSearchRequest(null), /无效的搜索请求/);
  assert.throws(() => parseSearchRequest({ keyword: "x".repeat(201) }), /关键词过长/);
  assert.throws(() => parseSearchRequest({ keyword: "x", category: "unknown" }), /无效的搜索分类/);
  assert.throws(() => parseSearchRequest({ keyword: "x", limit: "bad" }), /无效的结果数量/);
  const parsed = parseSearchRequest({
    keyword: "  alpha  ",
    category: "task",
    limit: 999,
    currentWorkspace: " C:\\work ",
  });
  assert.deepEqual(parsed, { keyword: "alpha", category: "task", limit: 50, currentWorkspace: "C:\\work" });
  assert.deepEqual(parseSearchRequest({ keyword: "" }), { keyword: "" });
});

test("SearchService.query matches titles and session content with ranking and bestMatch", async (t) => {
  const root = tempDir("search-query");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const userDataDir = path.join(root, "user");
  const sessionsDir = path.join(root, "sessions");
  fs.mkdirSync(sessionsDir, { recursive: true });
  const now = Date.now();
  const sessions = [
    writeSession(sessionsDir, "s1", "Alpha", [messageEntry("user", "hello")], { updatedAt: now }),
    writeSession(sessionsDir, "s2", "Alpha roadmap", [messageEntry("user", "no keyword here")], { updatedAt: now - 1000 }),
    writeSession(sessionsDir, "s3", "Notes", [messageEntry("user", "We discuss alpha here", "m-alpha")], {
      updatedAt: now - 2000,
    }),
    writeSession(sessionsDir, "s4", "System", [messageEntry("user", "<system-reminder>alpha</system-reminder>")], {
      updatedAt: now - 3000,
    }),
  ];
  const service = new SearchService({
    userDataDir,
    getSettings: () => ({ workspaces: ["C:\\work\\repo"], defaultWorkspace: "C:\\work\\repo" }),
    listSessions: async () => sessions,
    now: () => now,
  });

  const response = await service.query({ keyword: "alpha" });
  assert.equal(response.groups.length, 1);
  const taskGroup = response.groups[0];
  assert.equal(taskGroup.category, "task");
  assert.equal(taskGroup.total, 3);
  assert.equal(taskGroup.items.length, 3);
  assert.equal(taskGroup.hasMore, false);
  assert.deepEqual(
    taskGroup.items.map((item) => item.id),
    ["s1", "s2", "s3"],
  );
  assert.equal(taskGroup.items[0].matchLevel, MATCH_LEVEL.EXACT);
  assert.equal(taskGroup.items[1].matchLevel, MATCH_LEVEL.PREFIX);
  assert.equal(taskGroup.items[2].matchLevel, MATCH_LEVEL.CONTENT);
  assert.equal(response.bestMatch && response.bestMatch.id, "s1");

  const contentHit = taskGroup.items[2];
  assert.ok(contentHit.summary.includes("alpha"));
  assert.equal(contentHit.summaryHighlights.length, 1);
  assert.equal(contentHit.summary.slice(...contentHit.summaryHighlights[0]), "alpha");
  assert.equal(contentHit.anchor.matchKeyword, "alpha");
  assert.equal(contentHit.anchor.messageId, "m-alpha");
  assert.equal(taskGroup.items[0].anchor.matchKeyword, undefined);

  const empty = await service.query({ keyword: "   " });
  assert.deepEqual(empty, { groups: [] });

  const limited = await service.query({ keyword: "alpha", category: "task", limit: 1 });
  assert.equal(limited.groups[0].total, 3);
  assert.equal(limited.groups[0].items.length, 1);
  assert.equal(limited.groups[0].hasMore, true);
});

test("SearchService.query previews 3 items per group in all tab and excludes default workspace from groups", async (t) => {
  const root = tempDir("search-groups");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sessionsDir = path.join(root, "sessions");
  fs.mkdirSync(sessionsDir, { recursive: true });
  const now = Date.now();
  const groupA = path.join(root, "group-a");
  const groupB = path.join(root, "group-b");
  const defaultWorkspace = path.join(root, "default");
  const sessions = [];
  for (let index = 1; index <= 5; index += 1) {
    sessions.push(
      writeSession(sessionsDir, `s${index}`, `alpha ${index}`, [], {
        cwd: groupA,
        groupCwd: groupA,
        updatedAt: now - index * 100,
      }),
    );
  }
  sessions.push(writeSession(sessionsDir, "default-task", "alpha default", [], { cwd: defaultWorkspace, groupCwd: defaultWorkspace }));
  const service = new SearchService({
    userDataDir: path.join(root, "user"),
    getSettings: () => ({
      workspaces: [groupA, defaultWorkspace, groupB],
      workspaceNames: { [groupA]: "Alpha Team", [defaultWorkspace]: "Alpha Default" },
      defaultWorkspace,
      pinnedItems: [{ kind: "group", id: groupA }],
    }),
    listSessions: async () => sessions,
    now: () => now,
  });

  const all = await service.query({ keyword: "alpha" });
  const taskGroup = all.groups.find((group) => group.category === "task");
  assert.equal(taskGroup.total, 6);
  assert.equal(taskGroup.items.length, 3);
  assert.equal(taskGroup.hasMore, true);

  const groupResponse = await service.query({ keyword: "alpha", category: "group" });
  assert.equal(groupResponse.groups.length, 1);
  const group = groupResponse.groups[0];
  assert.equal(group.items.length, 1);
  assert.equal(group.items[0].title, "Alpha Team");
  assert.equal(group.items[0].anchor.workspace, groupA);
  assert.equal(group.items[0].meta.taskCount, 5);
});

test("SearchService.query searches current workspace files and capabilities", async (t) => {
  const root = tempDir("search-files");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const workspace = path.join(root, "workspace");
  fs.mkdirSync(path.join(workspace, "src"), { recursive: true });
  fs.mkdirSync(path.join(workspace, "node_modules"), { recursive: true });
  fs.mkdirSync(path.join(workspace, "dist"), { recursive: true });
  fs.writeFileSync(path.join(workspace, "alpha.md"), "x");
  fs.writeFileSync(path.join(workspace, "src", "alpha-helper.ts"), "x");
  fs.writeFileSync(path.join(workspace, "node_modules", "alpha.js"), "x");
  fs.writeFileSync(path.join(workspace, "dist", "alpha.txt"), "x");

  const files = await collectWorkspaceFiles(workspace);
  assert.deepEqual(
    files.map((entry) => entry.rel).sort(),
    ["alpha.md", "src/alpha-helper.ts"],
  );

  const snapshot = {
    skills: [{ name: "alpha-skill", description: "does alpha things" }],
    experts: [{ name: "expert-1", displayName: "Alpha Expert", description: "expert" }],
    connectors: [{ name: "connector-1", description: "alpha connector" }],
  };
  assert.equal(flattenCapabilities(snapshot).length, 3);

  const service = new SearchService({
    userDataDir: path.join(root, "user"),
    getSettings: () => ({ workspaces: [workspace], defaultWorkspace: workspace }),
    listSessions: async () => [],
    listCapabilities: async () => snapshot,
    now: () => Date.now(),
  });

  const fileResponse = await service.query({
    keyword: "alpha",
    category: "file",
    currentWorkspace: workspace,
  });
  const fileGroup = fileResponse.groups[0];
  assert.equal(fileGroup.category, "file");
  assert.deepEqual(
    fileGroup.items.map((item) => item.title).sort(),
    ["alpha-helper.ts", "alpha.md"],
  );
  assert.equal(fileGroup.items[0].anchor.workspace, workspace);
  assert.ok(fileGroup.items.every((item) => item.anchor.path));

  const capabilityResponse = await service.query({
    keyword: "alpha",
    category: "capability",
    currentWorkspace: workspace,
  });
  const capabilityGroup = capabilityResponse.groups[0];
  assert.equal(capabilityGroup.category, "capability");
  assert.equal(capabilityGroup.total, 3);
  assert.ok(capabilityGroup.items.some((item) => item.anchor.capabilityKind === "expert" && item.anchor.name === "expert-1"));
});

test("SearchService recent visits persist, dedupe, enrich and filter deleted sessions", async (t) => {
  const root = tempDir("search-recent");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const userDataDir = path.join(root, "user");
  const sessionsDir = path.join(root, "sessions");
  fs.mkdirSync(sessionsDir, { recursive: true });
  let now = 1_700_000_000_000;
  const sessions = [writeSession(sessionsDir, "s1", "Alpha task", [], { updatedAt: now, status: "working" })];
  const service = new SearchService({
    userDataDir,
    getSettings: () => ({ workspaces: ["C:\\work\\repo"], defaultWorkspace: "C:\\work\\repo" }),
    listSessions: async () => sessions,
    now: () => now,
  });

  await service.trackVisit({
    category: "task",
    id: "s1",
    title: "stale title",
    anchor: { sessionId: "s1", sessionFile: sessions[0].file },
    meta: { workspace: "C:\\work\\repo" },
  });
  now += 1000;
  await service.trackVisit({
    category: "task",
    id: "s1",
    title: "stale title",
    anchor: { sessionId: "s1", sessionFile: sessions[0].file },
  });
  const stored = JSON.parse(fs.readFileSync(path.join(userDataDir, "search-recent.json"), "utf8"));
  assert.equal(stored.items.length, 1);
  assert.equal(stored.items[0].visitCount, 2);

  let recent = await service.recent();
  assert.equal(recent.length, 1);
  assert.equal(recent[0].title, "Alpha task");
  assert.equal(recent[0].meta.status, "working");
  assert.equal(recent[0].visitCount, 2);

  now += 5000;
  await service.trackVisit({ category: "task", id: "s2", title: "Deleted task", anchor: { sessionId: "s2" } });
  recent = await service.recent();
  assert.deepEqual(
    recent.map((visit) => visit.id),
    ["s1"],
  );

  fs.writeFileSync(path.join(userDataDir, "search-recent.json"), "{bad json", "utf8");
  const store = new RecentVisitsStore(userDataDir);
  assert.deepEqual(await store.read(), []);
  assert.deepEqual(await service.recent(), []);
});
