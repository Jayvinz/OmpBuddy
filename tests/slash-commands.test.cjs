const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadTs(relativePath) {
  const source = fs.readFileSync(path.join(__dirname, "..", relativePath), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${relativePath} should not require runtime modules`);
  });
  return module.exports;
}

const { getSlashQuery, matchSlashCommands } = loadTs("src/lib/slashCommands.ts");

const commands = [
  { name: "help", aliases: ["?"], description: "Show help", source: "builtin" },
  { name: "skill:ponytail-review", description: "Review a change", source: "skill" },
  { name: "compact", description: "Compact session", source: "builtin" },
  { name: "skill:ponytail-audit", description: "Audit repo", source: "skill" },
  { name: "deploy", description: "Deploy", source: "custom" },
];

test("getSlashQuery only accepts a leading slash without whitespace", () => {
  assert.equal(getSlashQuery("/"), "");
  assert.equal(getSlashQuery("/Pony"), "pony");
  assert.equal(getSlashQuery("hello /x"), null);
  assert.equal(getSlashQuery("/pony review"), null);
  assert.equal(getSlashQuery("/pony\nreview"), null);
});

test("matchSlashCommands matches names and aliases and groups skills first", () => {
  assert.deepEqual(matchSlashCommands(commands, null), { skills: [], commands: [] });

  const all = matchSlashCommands(commands, "");
  assert.deepEqual(
    all.skills.map((cmd) => cmd.name),
    ["skill:ponytail-review", "skill:ponytail-audit"],
  );
  assert.deepEqual(
    all.commands.map((cmd) => cmd.name),
    ["help", "compact", "deploy"],
  );

  const byName = matchSlashCommands(commands, "pony");
  assert.deepEqual(
    byName.skills.map((cmd) => cmd.name),
    ["skill:ponytail-review", "skill:ponytail-audit"],
  );
  assert.deepEqual(byName.commands, []);

  const byAlias = matchSlashCommands(commands, "?");
  assert.deepEqual(byAlias.commands.map((cmd) => cmd.name), ["help"]);

  assert.deepEqual(matchSlashCommands(commands, "missing"), { skills: [], commands: [] });
});
