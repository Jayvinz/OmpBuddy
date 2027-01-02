const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadTs(rel, stubs = {}) {
  const source = fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    if (stubs[id]) return stubs[id];
    if (id.startsWith(".")) return loadTs(path.join(path.dirname(rel), `${id}.ts`), stubs);
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const providers = loadTs("src/lib/modelProviders.ts", {
  "./modelHealth": { effectiveHealth: (x) => x },
  "./i18n": { t: (key) => key },
});

const base = { id: "atoken", models: [] };

test("switching from none/oauth to key clears stale auth so credentialModeOf reports key", () => {
  for (const auth of ["none", "oauth"]) {
    const provider = { ...base, auth };
    const { provider: next } = providers.switchCredentialMode(provider, "key", {});
    assert.equal(next.auth, undefined);
    assert.equal("auth" in next, false);
    assert.equal(next.apiKey, "");
    assert.equal(providers.credentialModeOf(next), "key");
  }
});

test("switching to none/oauth removes apiKey and sets auth", () => {
  const provider = { ...base, apiKey: "sk-secret" };
  const none = providers.switchCredentialMode(provider, "none", {}).provider;
  assert.equal(none.auth, "none");
  assert.equal("apiKey" in none, false);
  assert.equal(providers.credentialModeOf(none), "none");
  const oauth = providers.switchCredentialMode(provider, "oauth", {}).provider;
  assert.equal(oauth.auth, "oauth");
  assert.equal("apiKey" in oauth, false);
});

test("round trip key -> env -> key restores the typed key from the mode cache", () => {
  const provider = { ...base, apiKey: "sk-secret" };
  const env = providers.switchCredentialMode(provider, "env", {});
  assert.equal(env.provider.apiKey, "");
  assert.equal(env.provider.auth, undefined);
  assert.equal(providers.credentialModeOf(env.provider), "env");
  const back = providers.switchCredentialMode(env.provider, "key", env.cache);
  assert.equal(back.provider.apiKey, "sk-secret");
  assert.equal(providers.credentialModeOf(back.provider), "key");
});

test("switching to command seeds '!' and back to key restores previous value", () => {
  const provider = { ...base, apiKey: "sk-secret" };
  const cmd = providers.switchCredentialMode(provider, "command", {});
  assert.equal(cmd.provider.apiKey, "!");
  assert.equal(providers.credentialModeOf(cmd.provider), "command");
  const back = providers.switchCredentialMode(cmd.provider, "key", cmd.cache);
  assert.equal(back.provider.apiKey, "sk-secret");
});

test("no-op switch returns the same provider object", () => {
  const provider = { ...base, apiKey: "sk-secret" };
  const same = providers.switchCredentialMode(provider, "key", {});
  assert.equal(same.provider, provider);
});

test("ProviderDetail patch merge drops fields explicitly set to undefined", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "src/components/models-v2/ProviderPanels.tsx"), "utf8");
  // Guard the merge contract: undefined keys must be deleted after spreading the old provider.
  assert.match(source, /for \(const key of Object\.keys\(merged\) as Array<keyof CustomProvider>\)/);
  assert.match(source, /if \(merged\[key\] === undefined\) delete merged\[key\]/);
  // switchMode must go through the shared helper rather than hand-rolling auth/apiKey edits.
  assert.match(source, /switchCredentialMode\(provider, target, modeCache\)/);
});

test("explicit credentialMode survives an empty env var name", () => {
  const provider = { ...base, apiKey: "" };
  const { provider: env } = providers.switchCredentialMode(provider, "env", {});
  assert.equal(env.credentialMode, "env");
  assert.equal(env.apiKey, "");
  assert.equal(providers.credentialModeOf(env), "env");
  const { provider: key } = providers.switchCredentialMode(env, "key", {});
  assert.equal(providers.credentialModeOf(key), "key");
  assert.equal(key.apiKey, "");
});
