const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const {
  RESTRICTED_OVERLAY_YAML,
  buildKernelTrustArgs,
  ensureRestrictedOverlay,
  isRestricted,
  restrictedOverlayPath,
  setTrustMap,
  trustForWorkspace,
} = require("../out/debug/electron/workspace-trust.js");
const { SettingsStore, normalizeSettings, validateSettingsInput, validateSettingsInputDetailed } = require("../out/debug/electron/store.js");
const { buildCliArgs } = require("../out/debug/electron/omp/cli.js");

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ompbuddy-${prefix}-`));
}

const rendererModuleCache = new Map();
function loadRendererModule(rel) {
  const abs = path.join(__dirname, "..", rel);
  if (rendererModuleCache.has(abs)) return rendererModuleCache.get(abs);
  const source = fs.readFileSync(abs, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  rendererModuleCache.set(abs, module.exports);
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (id === "./i18n" || id === "../lib/i18n") {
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
    if (id.startsWith(".")) {
      const relPath = path.normalize(path.join(path.dirname(rel), `${id}.ts`)).replace(/\\/g, "/");
      return loadRendererModule(relPath);
    }
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

test("trustForWorkspace defaults to trusted and matches paths case-insensitively on win32", () => {
  const ws = path.resolve("/tmp/ompbuddy-Trust/Repo");
  assert.equal(trustForWorkspace(undefined, ws), "trusted");
  assert.equal(trustForWorkspace({}, ws), "trusted");
  assert.equal(trustForWorkspace({}, undefined), "trusted");
  const settings = { workspaceTrust: { [ws]: "restricted" } };
  assert.equal(trustForWorkspace(settings, ws), "restricted");
  assert.equal(isRestricted(settings, ws), true);
  assert.equal(trustForWorkspace(settings, ws.replace(/\\/g, "/")), "restricted");
  const altCase = process.platform === "win32" ? ws.toUpperCase() : ws;
  assert.equal(trustForWorkspace(settings, altCase), "restricted");
  if (process.platform !== "win32") {
    assert.equal(trustForWorkspace(settings, ws.toUpperCase()), "trusted");
  }
  assert.equal(trustForWorkspace({ workspaceTrust: { [ws]: "bogus" } }, ws), "trusted");
});

test("setTrustMap writes restricted, removes trusted entries and keeps other workspaces", () => {
  const ws = path.resolve("/tmp/ompbuddy-Trust/Repo");
  const other = path.resolve("/tmp/ompbuddy-Trust/Other");
  const created = setTrustMap(undefined, ws, "restricted");
  assert.deepEqual(created, { [ws]: "restricted" });

  const kept = setTrustMap({ ...created, [other]: "restricted" }, ws, "trusted");
  assert.deepEqual(kept, { [other]: "restricted" });

  const altCase = process.platform === "win32" ? ws.toUpperCase() : ws;
  const removed = setTrustMap({ [ws]: "restricted", [other]: "restricted" }, altCase, "trusted");
  assert.deepEqual(removed, { [other]: "restricted" });

  assert.deepEqual(setTrustMap(kept, other, "trusted"), {});
});

test("renderer workspace trust helpers mirror behavior and labels", () => {
  const renderer = loadRendererModule("src/lib/workspaceTrust.ts");
  const ws = "/tmp/ompbuddy-Trust/Repo";
  assert.equal(renderer.trustForWorkspace(null, ws), "trusted");
  assert.equal(renderer.trustForWorkspace({ workspaceTrust: { [ws]: "restricted" } }, ws), "restricted");
  assert.equal(renderer.isRestricted({ workspaceTrust: { [`${ws}/`]: "restricted" } }, ws), true);
  assert.equal(renderer.trustForWorkspace({ workspaceTrust: { [ws]: "nope" } }, ws), "trusted");
  const map = renderer.setTrustMap({ "/tmp/a": "restricted", "/tmp/b": "restricted" }, "/tmp/a", "trusted");
  assert.deepEqual(map, { "/tmp/b": "restricted" });
  assert.deepEqual(renderer.setTrustMap(map, "/tmp/c", "restricted"), {
    "/tmp/b": "restricted",
    "/tmp/c": "restricted",
  });
  assert.equal(renderer.trustLabel("restricted"), "受限模式");
  assert.equal(renderer.trustLabel("trusted"), "正常打开");
});

test("buildKernelTrustArgs emits restricted flags only when untrusted", () => {
  const ws = path.resolve("/tmp/ws");
  const overlay = path.resolve("/tmp/userData/restricted-overlay.yml");
  assert.deepEqual(buildKernelTrustArgs(ws, true, overlay), [
    "--untrusted-project",
    "--cwd",
    ws,
    "--config",
    overlay,
  ]);
  assert.deepEqual(buildKernelTrustArgs(ws, false, overlay), []);
  assert.throws(() => buildKernelTrustArgs(ws, true, ""));
});

test("buildCliArgs inserts trust flags before the prompt separator", () => {
  const cli = "vendor/cli.ts";
  const uuid = "0190f8c4-7a1b-7cde-8f01-0123456789ab";
  const ws = path.resolve("/tmp/ws");
  const overlay = path.resolve("/tmp/overlay.yml");
  assert.deepEqual(
    buildCliArgs(cli, {
      sessionId: uuid,
      workspace: ws,
      untrustedProject: true,
      configOverlayPath: overlay,
      prompt: "-fix this bug",
    }),
    [
      cli,
      "--session-id",
      uuid,
      "--untrusted-project",
      "--cwd",
      ws,
      "--config",
      overlay,
      "--",
      "-fix this bug",
    ],
  );
  assert.deepEqual(buildCliArgs(cli, { sessionId: uuid, workspace: ws }), [cli, "--session-id", uuid]);
});

test("ensureRestrictedOverlay writes the bash-disabled overlay only when content differs", () => {
  const dir = tempDir("trust-overlay");
  const file = restrictedOverlayPath(dir);
  assert.equal(file, path.join(dir, "restricted-overlay.yml"));
  assert.equal(ensureRestrictedOverlay(dir), file);
  assert.equal(fs.readFileSync(file, "utf8"), RESTRICTED_OVERLAY_YAML);
  assert.deepEqual(fs.readdirSync(dir), ["restricted-overlay.yml"]);

  fs.writeFileSync(file, "stale: true\n", "utf8");
  assert.equal(ensureRestrictedOverlay(dir), file);
  assert.equal(fs.readFileSync(file, "utf8"), RESTRICTED_OVERLAY_YAML);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("normalizeSettings keeps only absolute restricted workspace entries", () => {
  const mixed = path.join(tempDir("trust-case"), "Repo");
  const other = path.resolve("/tmp/ompbuddy-Trust/Other");
  const settings = normalizeSettings({
    workspaceTrust: {
      [mixed]: "restricted",
      [other]: "trusted",
      "relative/path": "restricted",
      "": "restricted",
      [path.resolve("/tmp/bogus")]: "bogus",
    },
  });
  assert.deepEqual(settings.workspaceTrust, { [mixed]: "restricted" });
  assert.equal(normalizeSettings({}).workspaceTrust, undefined);
  fs.rmSync(path.dirname(mixed), { recursive: true, force: true });
});

test("validateSettingsInputDetailed rejects invalid workspace trust values and shape", () => {
  const ws = path.resolve("/tmp/ws");
  const invalid = validateSettingsInputDetailed({ workspaceTrust: { [ws]: "maybe" } });
  assert.equal(invalid.errors.length, 1);
  assert.match(invalid.errors[0], /信任模式/);
  assert.deepEqual(validateSettingsInput({ workspaceTrust: { [ws]: "restricted" } }), []);
  assert.deepEqual(validateSettingsInput({ workspaceTrust: { [ws]: "trusted" } }), []);
  const badShape = validateSettingsInputDetailed({ workspaceTrust: [] });
  assert.equal(badShape.errors.length, 1);
});

test("SettingsStore persists workspaceTrust through save and reload", () => {
  const dir = tempDir("trust-store");
  const ws = path.join(dir, "ws");
  const store = new SettingsStore(dir, ws);
  const saved = store.save({ workspaceTrust: { [ws]: "restricted" } });
  assert.equal(saved.workspaceTrust[ws], "restricted");
  const raw = JSON.parse(fs.readFileSync(store.file, "utf8"));
  assert.equal(raw.workspaceTrust[ws], "restricted");
  const reloaded = new SettingsStore(dir, ws);
  assert.equal(reloaded.get().workspaceTrust[ws], "restricted");
  fs.rmSync(dir, { recursive: true, force: true });
});
