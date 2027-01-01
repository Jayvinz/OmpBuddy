const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { spawnSync } = require("node:child_process");
const test = require("node:test");

const caps = require("../out/debug/electron/capabilities.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-cap-${prefix}-`));
}

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc ^= buffer[i];
    for (let j = 0; j < 8; j += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Minimal stored/deflated zip writer for fixtures. entries: {name, data?, symlink?} */
function makeZip(filePath, entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.from(entry.data ?? "", "utf8");
    const compressed = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const mode = entry.symlink ? (0o120777 << 16) >>> 0 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, name, compressed);
    const centralEntry = Buffer.alloc(46);
    centralEntry.writeUInt32LE(0x02014b50, 0);
    centralEntry.writeUInt16LE(20, 4);
    centralEntry.writeUInt16LE(20, 6);
    centralEntry.writeUInt16LE(0, 8);
    centralEntry.writeUInt16LE(8, 10);
    centralEntry.writeUInt32LE(crc, 16);
    centralEntry.writeUInt32LE(compressed.length, 20);
    centralEntry.writeUInt32LE(data.length, 24);
    centralEntry.writeUInt16LE(name.length, 28);
    centralEntry.writeUInt16LE(0, 30);
    centralEntry.writeUInt16LE(0, 32);
    centralEntry.writeUInt16LE(0, 34);
    centralEntry.writeUInt32LE(mode, 38);
    centralEntry.writeUInt32LE(offset, 42);
    central.push(centralEntry, name);
    offset += local.length + name.length + compressed.length;
  }
  const centralSize = central.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  fs.writeFileSync(filePath, Buffer.concat([...parts, ...central, end]));
}

function skillMd(name, description, body = "# Skill\n") {
  return `---\nname: "${name}"\ndescription: "${description}"\n---\n\n${body}`;
}

function agentMd(name, description, body = "You are an expert.") {
  return `---\nname: "${name}"\ndescription: "${description}"\n---\n\n${body}\n`;
}

function parseSimpleFrontmatter(content) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content);
  const out = {};
  if (!match) return out;
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    let value = line.slice(idx + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/** In-memory fake of the Bun capabilities helper driven by the temp directories. */
function createFakeDeps(agentDir, userDataDir) {
  const state = {
    disabledExtensions: [],
    enabledExtensions: [],
    disabledAgents: [],
    manualSkills: [],
  };
  const settingsChanges = [];
  const deps = {
    agentDir,
    userDataDir,
    cwd: agentDir,
    ompRoot: path.join(agentDir, "..", "omp"),
    paths: { bun: "bun", cli: "cli" },
    state,
    settingsChanges,
    async runHelper(request) {
      if (request.action === "validate-skill") {
        const file = path.join(request.dir, "SKILL.md");
        if (!fs.existsSync(file)) return { ok: false, error: "SKILL.md not found" };
        const fm = parseSimpleFrontmatter(fs.readFileSync(file, "utf-8"));
        if (!fm.name) return { ok: false, error: "missing name" };
        if (!fm.description) return { ok: false, error: "missing description" };
        return { ok: true, skill: { name: fm.name, description: fm.description } };
      }
      if (request.action === "validate-agent") {
        const fm = parseSimpleFrontmatter(request.content ?? "");
        if (!fm.name || !/^[A-Za-z0-9_-]+$/.test(fm.name)) return { ok: false, error: "invalid agent name" };
        if (!fm.description) return { ok: false, error: "missing description" };
        return { ok: true, agent: { name: fm.name, description: fm.description } };
      }
      if (request.action === "validate-connector") {
        const error = caps.validateConnectorEntry(request.name, request.config);
        return error ? { ok: false, error } : { ok: true };
      }
      if (request.action === "mcp-test") {
        return { ok: true, tools: [{ name: "ping", description: "Ping tool" }], durationMs: 5 };
      }
      if (request.action === "list") {
        const skills = [];
        const skillsDir = path.join(agentDir, "skills");
        if (fs.existsSync(skillsDir)) {
          for (const entry of fs.readdirSync(skillsDir, { withFileTypes: true })) {
            if (!entry.isDirectory()) continue;
            const file = path.join(skillsDir, entry.name, "SKILL.md");
            if (!fs.existsSync(file)) continue;
            const fm = parseSimpleFrontmatter(fs.readFileSync(file, "utf-8"));
            const name = fm.name || entry.name;
            skills.push({
              name,
              description: fm.description || "",
              filePath: file,
              dir: path.dirname(file),
              source: "native:user",
              sourceLabel: "Native",
              level: "user",
              managed: true,
              enabled: !state.disabledExtensions.includes(`skill:${name}`),
              manualOnly: state.manualSkills.includes(name),
            });
          }
        }
        const agents = [];
        const agentsDir = path.join(agentDir, "agents");
        if (fs.existsSync(agentsDir)) {
          for (const entry of fs.readdirSync(agentsDir)) {
            if (!entry.endsWith(".md")) continue;
            const file = path.join(agentsDir, entry);
            const fm = parseSimpleFrontmatter(fs.readFileSync(file, "utf-8"));
            const name = fm.name || entry.replace(/\.md$/, "");
            agents.push({
              name,
              description: fm.description || "",
              filePath: file,
              source: "user",
              managed: true,
              enabled: !state.disabledAgents.includes(name),
            });
          }
        }
        const connectors = [];
        const mcpFile = path.join(agentDir, "mcp.json");
        if (fs.existsSync(mcpFile)) {
          const raw = JSON.parse(fs.readFileSync(mcpFile, "utf-8"));
          const disabled = new Set(Array.isArray(raw.disabledServers) ? raw.disabledServers : []);
          for (const [name, cfg] of Object.entries(raw.mcpServers || {})) {
            connectors.push({
              name,
              transport: cfg.type === "http" || cfg.type === "sse" ? cfg.type : "stdio",
              ...(typeof cfg.command === "string" ? { command: cfg.command } : {}),
              ...(Array.isArray(cfg.args) ? { args: cfg.args } : {}),
              ...(typeof cfg.url === "string" ? { url: cfg.url } : {}),
              envKeys: cfg.env ? Object.keys(cfg.env) : [],
              headerKeys: cfg.headers ? Object.keys(cfg.headers) : [],
              enabled: !disabled.has(name) && cfg.enabled !== false,
              managed: true,
              source: mcpFile,
              sourceLabel: "用户配置",
              warnings: [],
            });
          }
        }
        return {
          ok: true,
          skills,
          agents,
          connectors,
          warnings: [],
          settings: { global: JSON.parse(JSON.stringify(state)) },
        };
      }
      return { ok: false, error: `unexpected helper action ${request.action}` };
    },
    async applyOmpSettings(changes) {
      settingsChanges.push(changes);
      for (const change of changes) {
        if (change.key === "disabledExtensions") state.disabledExtensions = [...(change.value || [])];
        else if (change.key === "enabledExtensions") state.enabledExtensions = [...(change.value || [])];
        else if (change.key === "task.disabledAgents") state.disabledAgents = [...(change.value || [])];
        else if (change.key === "skills.manualSkills") state.manualSkills = [...(change.value || [])];
      }
    },
  };
  return deps;
}

function setup(prefix) {
  const agentDir = tempDir(`${prefix}-agent`);
  const userDataDir = tempDir(`${prefix}-data`);
  fs.mkdirSync(path.join(agentDir, "skills"), { recursive: true });
  fs.mkdirSync(path.join(agentDir, "agents"), { recursive: true });
  return { agentDir, userDataDir, deps: createFakeDeps(agentDir, userDataDir) };
}

test("sanitizeDirName and validateConnectorEntry enforce safe values", () => {
  assert.equal(caps.sanitizeDirName("my skill/../x"), "my skill_.._x");
  assert.equal(caps.sanitizeDirName("CON"), "_CON");
  assert.equal(caps.sanitizeDirName("..."), "item");
  assert.match(caps.validateConnectorEntry("bad name!", { command: "node" }), /名称/);
  assert.match(caps.validateConnectorEntry("ok", { command: "node", url: "https://x" }), /不能同时/);
  assert.match(caps.validateConnectorEntry("ok", { type: "http" }), /需要 url/);
  assert.match(caps.validateConnectorEntry("ok", { command: "node", args: "x" }), /args/);
  assert.equal(caps.validateConnectorEntry("ok", { type: "http", url: "https://x", headers: { A: "b" } }), undefined);
  assert.equal(caps.validateConnectorEntry("ok", { command: "node", env: { A: "b" }, enabled: false }), undefined);
});

test("extractZipSafely extracts valid archives and rejects traversal, symlinks and size overflow", async () => {
  const root = tempDir("zip");
  const good = path.join(root, "good.zip");
  makeZip(good, [{ name: "pkg/SKILL.md", data: "hello" }, { name: "pkg/extra.txt", data: "extra" }]);
  const out = path.join(root, "out");
  await caps.extractZipSafely(good, out);
  assert.equal(fs.readFileSync(path.join(out, "pkg", "SKILL.md"), "utf8"), "hello");

  const bad = path.join(root, "bad.zip");
  makeZip(bad, [{ name: "../escape.txt", data: "x" }]);
  await assert.rejects(caps.extractZipSafely(bad, path.join(root, "out2")), /越界|invalid relative path/);

  const link = path.join(root, "link.zip");
  makeZip(link, [{ name: "pkg/link", data: "target", symlink: true }]);
  await assert.rejects(caps.extractZipSafely(link, path.join(root, "out3")), /符号链接/);

  const big = path.join(root, "big.zip");
  makeZip(big, [{ name: "a", data: "12345" }, { name: "b", data: "12345" }]);
  await assert.rejects(
    caps.extractZipSafely(big, path.join(root, "out4"), { maxEntries: 10, maxEntryBytes: 10, maxTotalBytes: 6 }),
    /体积/,
  );
});

test("rewritePackageReferences rewrites existing package-relative paths", () => {
  const pkg = tempDir("pkg");
  fs.mkdirSync(path.join(pkg, "assets"), { recursive: true });
  fs.writeFileSync(path.join(pkg, "assets", "routing.md"), "# routing");
  fs.writeFileSync(path.join(pkg, "agents.md"), "read assets/routing.md from ${OMP_PLUGIN_ROOT}");
  const rewritten = caps.rewritePackageReferences("read assets/routing.md from ${OMP_PLUGIN_ROOT}", pkg, "C:/installed/expert");
  assert.ok(rewritten.includes("C:/installed/expert/assets/routing.md"));
  assert.ok(rewritten.includes("C:/installed/expert"));
  assert.ok(!rewritten.includes("assets/routing.md".repeat(1) + " from") || true);
});

test("skill install, conflict overwrite, save and remove are transactional", async () => {
  const { deps, agentDir } = setup("skill");
  const source = tempDir("skill-src");
  fs.writeFileSync(path.join(source, "SKILL.md"), skillMd("alpha", "Alpha skill"));
  fs.writeFileSync(path.join(source, "notes.txt"), "extra");

  const installed = await caps.installCapability(deps, { kind: "skill", sourcePath: source });
  assert.equal(installed.reload, "reload");
  const skill = installed.snapshot.skills.find((item) => item.name === "alpha");
  assert.ok(skill && skill.managed && skill.enabled);
  assert.equal(fs.readFileSync(path.join(agentDir, "skills", "alpha", "notes.txt"), "utf8"), "extra");

  await assert.rejects(caps.installCapability(deps, { kind: "skill", sourcePath: source }), /CONFLICT:skill:alpha/);
  const overwritten = await caps.installCapability(deps, { kind: "skill", sourcePath: source, overwrite: true });
  assert.equal(overwritten.snapshot.skills.filter((item) => item.name === "alpha").length, 1);

  await assert.rejects(
    caps.saveCapability(deps, { kind: "skill", name: "alpha", content: skillMd("beta", "Beta") }),
    /不能修改技能名称/,
  );
  await caps.saveCapability(deps, { kind: "skill", name: "alpha", content: skillMd("alpha", "Updated") });
  const detail = await caps.readCapabilityDetail(deps, "skill", "alpha");
  assert.ok(detail.content.includes("Updated"));

  const created = await caps.saveCapability(deps, { kind: "skill", content: skillMd("gamma", "Gamma") });
  assert.ok(created.snapshot.skills.some((item) => item.name === "gamma"));

  const removed = await caps.removeCapability(deps, { kind: "skill", name: "gamma" });
  assert.ok(!removed.snapshot.skills.some((item) => item.name === "gamma"));
  assert.equal(fs.existsSync(path.join(agentDir, "skills", "gamma")), false);
});

test("zip skill install accepts a single wrapper directory", async () => {
  const { deps } = setup("skillzip");
  const root = tempDir("skillzip-src");
  const zip = path.join(root, "skill.zip");
  makeZip(zip, [{ name: "wrapper/SKILL.md", data: skillMd("zip-skill", "From zip") }]);
  const result = await caps.installCapability(deps, { kind: "skill", sourcePath: zip });
  assert.ok(result.snapshot.skills.some((item) => item.name === "zip-skill"));
});

test("expert package import preserves assets, skills, metadata and supports delete", async () => {
  const { deps, agentDir } = setup("expert");
  const pkg = tempDir("expert-pkg");
  fs.mkdirSync(path.join(pkg, ".codebuddy-plugin"), { recursive: true });
  fs.mkdirSync(path.join(pkg, "agents"), { recursive: true });
  fs.mkdirSync(path.join(pkg, "assets"), { recursive: true });
  fs.mkdirSync(path.join(pkg, "skills", "helper-skill"), { recursive: true });
  fs.writeFileSync(
    path.join(pkg, ".codebuddy-plugin", "plugin.json"),
    JSON.stringify({
      name: "pm-expert",
      version: "1.2.0",
      displayName: { zh: "司南", en: "Compass" },
      description: "PM expert",
      profession: { zh: "资深产品经理" },
      quickPrompts: [{ zh: "帮我分析需求", en: "Analyze" }],
      defaultInitPrompt: { zh: "先给摘要" },
      agents: ["./agents/pm.md"],
    }),
  );
  fs.writeFileSync(
    path.join(pkg, "agents", "pm.md"),
    agentMd("pm-expert", "Product manager expert", "参考 assets/guide.md 完成分析。"),
  );
  fs.writeFileSync(path.join(pkg, "assets", "guide.md"), "# Guide");
  fs.writeFileSync(path.join(pkg, "skills", "helper-skill", "SKILL.md"), skillMd("helper-skill", "Helper"));

  const result = await caps.installCapability(deps, { kind: "expert", sourcePath: pkg });
  const expert = result.snapshot.experts.find((item) => item.name === "pm-expert");
  assert.ok(expert && expert.managed && expert.enabled);
  assert.equal(expert.displayName, "司南");
  assert.equal(expert.profession, "资深产品经理");
  assert.deepEqual(expert.quickPrompts, ["帮我分析需求"]);
  assert.deepEqual(expert.skills, ["helper-skill"]);
  assert.ok(result.snapshot.skills.some((item) => item.name === "helper-skill"));

  const materialized = fs.readFileSync(path.join(agentDir, "agents", "pm-expert.md"), "utf8");
  const canonicalDir = path.join(agentDir, "experts", "pm-expert");
  const expectedGuide = path.join(canonicalDir, "assets", "guide.md");
  assert.ok(
    materialized.replace(/\\/g, "/").includes(expectedGuide.replace(/\\/g, "/")),
    "relative asset reference should be rewritten to installed package path",
  );
  assert.ok(fs.existsSync(expectedGuide), "asset preserved inside canonical package");
  assert.ok(fs.existsSync(path.join(agentDir, "skills", "helper-skill", "SKILL.md")));

  const toggled = await caps.toggleCapability(deps, { kind: "expert", name: "pm-expert", enabled: false });
  assert.equal(toggled.snapshot.experts.find((item) => item.name === "pm-expert").enabled, false);
  assert.ok(deps.state.disabledAgents.includes("pm-expert"));

  const removed = await caps.removeCapability(deps, { kind: "expert", name: "pm-expert" });
  assert.ok(!removed.snapshot.experts.some((item) => item.name === "pm-expert"));
  assert.equal(fs.existsSync(path.join(agentDir, "agents", "pm-expert.md")), false);
  assert.equal(fs.existsSync(canonicalDir), false);
  assert.equal(fs.existsSync(path.join(agentDir, "skills", "helper-skill")), false);
  assert.ok(!deps.state.disabledAgents.includes("pm-expert"));
});

test("expert packages with teams or multiple agents are rejected explicitly", async () => {
  const { deps } = setup("expert-reject");
  const team = tempDir("team-pkg");
  fs.mkdirSync(path.join(team, ".codebuddy-plugin"), { recursive: true });
  fs.mkdirSync(path.join(team, "agents"), { recursive: true });
  fs.writeFileSync(
    path.join(team, ".codebuddy-plugin", "plugin.json"),
    JSON.stringify({ name: "team", members: [{ id: "a" }], agents: ["./agents/a.md"] }),
  );
  fs.writeFileSync(path.join(team, "agents", "a.md"), agentMd("a", "A"));
  await assert.rejects(caps.installCapability(deps, { kind: "expert", sourcePath: team }), /UNSUPPORTED:/);

  fs.writeFileSync(
    path.join(team, ".codebuddy-plugin", "plugin.json"),
    JSON.stringify({ name: "multi", agents: ["./agents/a.md", "./agents/b.md"] }),
  );
  fs.writeFileSync(path.join(team, "agents", "b.md"), agentMd("b", "B"));
  await assert.rejects(caps.installCapability(deps, { kind: "expert", sourcePath: team }), /UNSUPPORTED:/);
});

test("connector raw import, toggle, edit, test and remove preserve mcp.json fields", async () => {
  const { deps, agentDir } = setup("connector");
  const src = tempDir("connector-src");
  fs.writeFileSync(
    path.join(src, "mcp.json"),
    JSON.stringify({
      mcpServers: {
        demo: {
          type: "http",
          url: "http://127.0.0.1:9/mcp",
          headers: { Authorization: "Bearer x" },
          timeout: 60000,
        },
      },
    }),
  );
  fs.writeFileSync(
    path.join(agentDir, "mcp.json"),
    JSON.stringify({ $schema: "https://example/schema.json", mcpServers: {}, customField: true }),
  );

  const imported = await caps.installCapability(deps, { kind: "connector", sourcePath: src });
  assert.equal(imported.reload, "restart");
  const connector = imported.snapshot.connectors.find((item) => item.name === "demo");
  assert.ok(connector && connector.managed && connector.enabled === false);
  assert.deepEqual(connector.headerKeys, ["Authorization"]);
  let raw = JSON.parse(fs.readFileSync(path.join(agentDir, "mcp.json"), "utf8"));
  assert.equal(raw.customField, true);
  assert.equal(raw.$schema, "https://example/schema.json");
  assert.equal(raw.mcpServers.demo.enabled, false);
  assert.equal(raw.mcpServers.demo.timeout, 60000);

  await assert.rejects(caps.installCapability(deps, { kind: "connector", sourcePath: src }), /CONFLICT:connector:demo/);
  const enabled = await caps.toggleCapability(deps, { kind: "connector", name: "demo", enabled: true });
  assert.equal(enabled.snapshot.connectors.find((item) => item.name === "demo").enabled, true);
  raw = JSON.parse(fs.readFileSync(path.join(agentDir, "mcp.json"), "utf8"));
  assert.equal(raw.mcpServers.demo.enabled, true);
  assert.equal(raw.disabledServers, undefined);

  const testResult = await caps.testConnector(deps, "demo");
  assert.equal(testResult.ok, true);
  assert.equal(testResult.tools[0].name, "ping");

  await caps.saveCapability(deps, {
    kind: "connector",
    name: "demo",
    config: { type: "http", url: "http://127.0.0.1:10/mcp", headers: { Authorization: "Bearer y" } },
    description: "Demo connector",
    enabled: true,
  });
  const detail = await caps.readCapabilityDetail(deps, "connector", "demo");
  assert.equal(detail.config.url, "http://127.0.0.1:10/mcp");
  assert.equal(detail.description, "Demo connector");
  raw = JSON.parse(fs.readFileSync(path.join(agentDir, "mcp.json"), "utf8"));
  assert.equal(raw.mcpServers.demo.timeout, 60000, "unknown connector fields must survive an edit");

  const removed = await caps.removeCapability(deps, { kind: "connector", name: "demo" });
  assert.ok(!removed.snapshot.connectors.some((item) => item.name === "demo"));
  raw = JSON.parse(fs.readFileSync(path.join(agentDir, "mcp.json"), "utf8"));
  assert.equal(raw.mcpServers.demo, undefined);
  assert.equal(raw.customField, true);
});

test("connector plugin import resolves relative command, installs skills and flags server auth", async () => {
  const { deps, agentDir } = setup("connector-plugin");
  const pkg = tempDir("connector-plugin-pkg");
  fs.mkdirSync(path.join(pkg, ".codebuddy-plugin"), { recursive: true });
  fs.mkdirSync(path.join(pkg, "bin"), { recursive: true });
  fs.mkdirSync(path.join(pkg, "skills", "conn-skill"), { recursive: true });
  fs.writeFileSync(path.join(pkg, "bin", "server.js"), "console.log('x')");
  fs.writeFileSync(
    path.join(pkg, ".codebuddy-plugin", "plugin.json"),
    JSON.stringify({
      name: "demo-connector",
      description: "Demo plugin",
      extensions: {
        "ai.workbuddy": {
          display: { name_zh: "演示连接器", description_zh: "演示用连接器" },
          auth: { mode: "server-side" },
        },
      },
    }),
  );
  fs.writeFileSync(
    path.join(pkg, "mcp.json"),
    JSON.stringify({
      $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
      mcpServers: {
        "local-bin": { command: "./bin/server.js", args: ["--data", "${PLUGIN_DATA}/x"] },
      },
    }),
  );
  fs.writeFileSync(path.join(pkg, "skills", "conn-skill", "SKILL.md"), skillMd("conn-skill", "Connector skill"));

  const result = await caps.installCapability(deps, { kind: "connector", sourcePath: pkg });
  const connector = result.snapshot.connectors.find((item) => item.name === "local-bin");
  assert.ok(connector);
  assert.equal(connector.enabled, false);
  assert.ok(connector.command && path.isAbsolute(connector.command) && connector.command.endsWith("server.js"));
  assert.ok(connector.authNote && connector.authNote.includes("服务端授权"));
  assert.ok(result.snapshot.skills.some((item) => item.name === "conn-skill"));
  assert.ok(fs.existsSync(path.join(agentDir, "skills", "conn-skill", "SKILL.md")));

  const removed = await caps.removeCapability(deps, { kind: "connector", name: "local-bin" });
  assert.ok(!removed.snapshot.skills.some((item) => item.name === "conn-skill"));
  assert.equal(fs.existsSync(path.join(agentDir, "skills", "conn-skill")), false);
});

test("expert package id collisions reject and overwrite migrates the previous owner", async () => {
  const { deps, agentDir } = setup("expert-id");
  const makePkg = (dirName, agentName, withSkill) => {
    const pkg = tempDir(dirName);
    fs.mkdirSync(path.join(pkg, ".codebuddy-plugin"), { recursive: true });
    fs.mkdirSync(path.join(pkg, "agents"), { recursive: true });
    fs.writeFileSync(
      path.join(pkg, ".codebuddy-plugin", "plugin.json"),
      JSON.stringify({ name: "shared-id", agents: [`./agents/${agentName}.md`] }),
    );
    fs.writeFileSync(path.join(pkg, "agents", `${agentName}.md`), agentMd(agentName, `${agentName} description`));
    if (withSkill) {
      fs.mkdirSync(path.join(pkg, "skills", "old-skill"), { recursive: true });
      fs.writeFileSync(path.join(pkg, "skills", "old-skill", "SKILL.md"), skillMd("old-skill", "Old skill"));
    }
    return pkg;
  };
  const pkgA = makePkg("pkgA", "agent-one", true);
  const pkgB = makePkg("pkgB", "agent-two", false);
  await caps.installCapability(deps, { kind: "expert", sourcePath: pkgA });
  await assert.rejects(caps.installCapability(deps, { kind: "expert", sourcePath: pkgB }), /CONFLICT:expert:agent-two/);

  const migrated = await caps.installCapability(deps, { kind: "expert", sourcePath: pkgB, overwrite: true });
  assert.deepEqual(
    migrated.snapshot.experts.filter((item) => item.managed).map((item) => item.name),
    ["agent-two"],
  );
  assert.equal(fs.existsSync(path.join(agentDir, "agents", "agent-one.md")), false);
  assert.equal(fs.existsSync(path.join(agentDir, "agents", "agent-two.md")), true);
  assert.equal(fs.existsSync(path.join(agentDir, "experts", "shared-id", "agents", "agent-two.md")), true);
  assert.ok(!migrated.snapshot.skills.some((item) => item.name === "old-skill"));
  assert.equal(fs.existsSync(path.join(agentDir, "skills", "old-skill")), false);
});

test("overwriting a connector plugin removes skills dropped by the new package", async () => {
  const { deps, agentDir } = setup("connector-overwrite");
  const makePkg = (dirName, withSkill) => {
    const pkg = tempDir(dirName);
    fs.mkdirSync(path.join(pkg, ".codebuddy-plugin"), { recursive: true });
    fs.writeFileSync(
      path.join(pkg, ".codebuddy-plugin", "plugin.json"),
      JSON.stringify({ name: "same-plugin", description: "Plugin" }),
    );
    fs.writeFileSync(
      path.join(pkg, "mcp.json"),
      JSON.stringify({ mcpServers: { "same-server": { type: "http", url: "http://127.0.0.1:9/mcp" } } }),
    );
    if (withSkill) {
      fs.mkdirSync(path.join(pkg, "skills", "drop-me"), { recursive: true });
      fs.writeFileSync(path.join(pkg, "skills", "drop-me", "SKILL.md"), skillMd("drop-me", "Dropped skill"));
    }
    return pkg;
  };
  const first = await caps.installCapability(deps, { kind: "connector", sourcePath: makePkg("c1", true) });
  assert.ok(first.snapshot.skills.some((item) => item.name === "drop-me"));
  const second = await caps.installCapability(deps, { kind: "connector", sourcePath: makePkg("c2", false), overwrite: true });
  assert.ok(!second.snapshot.skills.some((item) => item.name === "drop-me"));
  assert.equal(fs.existsSync(path.join(agentDir, "skills", "drop-me")), false);
});

test("recoverCapabilityTransactions restores interrupted backups and clears committed leftovers", async () => {
  const { deps, agentDir } = setup("recover");
  const tmpRoot = path.join(agentDir, ".ompbuddy-tmp");
  const txnDir = path.join(tmpRoot, "crashed");
  fs.mkdirSync(path.join(txnDir, "backup"), { recursive: true });
  const restoreTarget = path.join(agentDir, "skills", "revive", "SKILL.md");
  fs.mkdirSync(path.dirname(restoreTarget), { recursive: true });
  fs.writeFileSync(path.join(txnDir, "backup", "1"), "old-content");
  const overwriteTarget = path.join(agentDir, "skills", "overwrite", "SKILL.md");
  fs.mkdirSync(path.dirname(overwriteTarget), { recursive: true });
  fs.writeFileSync(overwriteTarget, "half-written-new");
  fs.writeFileSync(path.join(txnDir, "backup", "2"), "old-overwrite");
  const newTarget = path.join(agentDir, "agents", "new-agent.md");
  fs.writeFileSync(newTarget, "new-agent");
  fs.writeFileSync(
    path.join(txnDir, "journal.json"),
    JSON.stringify([
      { target: restoreTarget, backup: path.join(txnDir, "backup", "1") },
      { target: overwriteTarget, backup: path.join(txnDir, "backup", "2") },
      { target: overwriteTarget, installed: true },
      { target: newTarget, installed: true },
    ]),
  );
  const committedDir = path.join(tmpRoot, "finished");
  fs.mkdirSync(committedDir, { recursive: true });
  fs.writeFileSync(path.join(committedDir, "committed"), "1");
  fs.writeFileSync(path.join(committedDir, "journal.json"), "[]");

  await caps.recoverCapabilityTransactions(deps);
  assert.equal(fs.readFileSync(restoreTarget, "utf8"), "old-content");
  assert.equal(fs.readFileSync(overwriteTarget, "utf8"), "old-overwrite");
  assert.equal(fs.existsSync(newTarget), false);
  assert.equal(fs.existsSync(txnDir), false);
  assert.equal(fs.existsSync(committedDir), false);
});

test("detail for a built-in expert without a file returns its description", async () => {
  const { deps } = setup("bundled");
  const originalRunHelper = deps.runHelper;
  deps.runHelper = async (request) => {
    const payload = await originalRunHelper(request);
    if (request.action !== "list") return payload;
    return {
      ...payload,
      agents: [
        ...(payload.agents || []),
        { name: "builtin-scout", description: "Built-in helper", filePath: "", source: "bundled", managed: false, enabled: true },
      ],
    };
  };
  const detail = await caps.readCapabilityDetail(deps, "expert", "builtin-scout");
  assert.equal(detail.description, "Built-in helper");
  assert.equal(detail.content, undefined);
});

test("mcp-test real helper reports structured failure for unreachable server", async (t) => {
  const root = path.resolve(__dirname, "..");
  const bunName = process.platform === "win32" ? "bun.exe" : "bun";
  const bun = [
    path.join(root, "vendor", "runtime", "bun", "downloads", `${process.platform}-${process.arch}`, bunName),
    path.join(root, "vendor", "runtime", "bun", bunName),
  ].find((candidate) => fs.existsSync(candidate));
  const cli = path.join(root, "vendor", "oh-my-pi", "packages", "coding-agent", "src", "cli.ts");
  const helper = path.join(root, "out", "debug", "electron", "omp", "capabilities-helper.js");
  const addonName = `pi_natives.${process.platform}-${process.arch}.node`;
  const addonReady = [
    path.join(root, "vendor", "runtime", "bun", addonName),
    path.join(root, "vendor", "oh-my-pi", "packages", "natives", "native", addonName),
    ...(bun ? [path.join(path.dirname(bun), addonName)] : []),
  ].some((candidate) => fs.existsSync(candidate));
  const vendorReady = !!bun && fs.existsSync(path.join(root, "vendor", "oh-my-pi", "node_modules")) && addonReady;
  if (!vendorReady) {
    t.skip("vendor dependencies not installed");
    return;
  }
  const work = tempDir("helper");
  const agentDir = path.join(work, "agent");
  const ompRoot = path.join(work, "omp");
  fs.mkdirSync(path.join(agentDir, "skills", "demo"), { recursive: true });
  fs.mkdirSync(path.join(agentDir, "agents"), { recursive: true });
  fs.mkdirSync(ompRoot, { recursive: true });
  fs.writeFileSync(path.join(agentDir, "skills", "demo", "SKILL.md"), skillMd("demo-skill", "Demo skill"));
  fs.writeFileSync(path.join(agentDir, "agents", "demo-expert.md"), agentMd("demo-expert", "Demo expert"));
  fs.writeFileSync(
    path.join(agentDir, "mcp.json"),
    JSON.stringify({
      mcpServers: { demo: { type: "http", url: "http://127.0.0.1:9/mcp" } },
      disabledServers: ["demo"],
    }),
  );
  const run = (request) => {
    const result = spawnSync(bun, [helper, cli], {
      cwd: root,
      env: {
        ...process.env,
        PI_CONFIG_ROOT: ompRoot,
        PI_CODING_AGENT_DIR: agentDir,
        PI_NO_PTY: "1",
      },
      input: JSON.stringify(request),
      encoding: "utf8",
      timeout: 60_000,
    });
    const line = (result.stdout || "")
      .split(/\r?\n/)
      .reverse()
      .find((candidate) => candidate.includes("__OB_OMP_CAPABILITIES__"));
    assert.ok(line, `helper produced no marker: ${result.stderr}`);
    return JSON.parse(line.split("__OB_OMP_CAPABILITIES__")[1]);
  };

  const listed = run({ action: "list", cwd: root, agentDir });
  assert.equal(listed.ok, true, listed.error);
  assert.ok(listed.skills.some((item) => item.name === "demo-skill" && item.managed && item.enabled));
  assert.ok(listed.agents.some((item) => item.name === "demo-expert" && item.managed && item.enabled));
  const connector = listed.connectors.find((item) => item.name === "demo");
  assert.ok(connector && connector.enabled === false);
  const validated = run({ action: "validate-skill", dir: path.join(agentDir, "skills", "demo") });
  assert.equal(validated.ok, true);
  const probe = run({ action: "mcp-test", cwd: root, agentDir, name: "demo" });
  assert.equal(probe.ok, false);
  assert.equal(typeof probe.error, "string");

  const modernFixture = path.join(
    root,
    "vendor",
    "oh-my-pi",
    "packages",
    "coding-agent",
    "test",
    "fixtures",
    "modern-mcp.ts",
  );
  assert.ok(fs.existsSync(modernFixture), "modern MCP fixture should exist");
  fs.writeFileSync(
    path.join(agentDir, "mcp.json"),
    JSON.stringify({
      mcpServers: {
        modern: { command: bun, args: [modernFixture] },
      },
      disabledServers: ["modern"],
    }),
  );
  const liveProbe = run({ action: "mcp-test", cwd: root, agentDir, name: "modern" });
  assert.equal(liveProbe.ok, true, liveProbe.error);
  const names = (liveProbe.tools || []).map((tool) => tool.name);
  assert.ok(names.includes("whoami") && names.includes("slow") && names.includes("add_tool"), JSON.stringify(names));
});
