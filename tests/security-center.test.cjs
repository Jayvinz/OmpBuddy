const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadTs(rel) {
  const full = path.join(__dirname, "..", rel);
  const source = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const {
  COMMON_APPROVAL_TOOLS,
  TOOL_POLICY_OPTIONS,
  isAbsoluteRestrictedPath,
  mergeToolApproval,
  normalizeRestrictedFolders,
  parseGrantRows,
  policyLabel,
  validateRestrictedFolders,
} = loadTs("src/lib/securityCenter.ts");

test("COMMON_APPROVAL_TOOLS and TOOL_POLICY_OPTIONS expose the expected tools and choices", () => {
  assert.deepEqual([...COMMON_APPROVAL_TOOLS], [
    "read",
    "write",
    "edit",
    "ast_edit",
    "bash",
    "web_search",
    "task",
    "browser",
    "fetch",
    "todo",
  ]);
  assert.deepEqual(
    TOOL_POLICY_OPTIONS.map((option) => option.value),
    ["default", "allow", "prompt", "deny"],
  );
});

test("mergeToolApproval sets allow/prompt/deny, clears with default and preserves unknown keys", () => {
  const original = { browser: "allow", custom_tool: "prompt" };
  assert.deepEqual(mergeToolApproval(original, "bash", "deny"), {
    browser: "allow",
    custom_tool: "prompt",
    bash: "deny",
  });
  assert.deepEqual(mergeToolApproval(original, "bash", "allow"), {
    browser: "allow",
    custom_tool: "prompt",
    bash: "allow",
  });
  assert.deepEqual(mergeToolApproval(original, "bash", "prompt"), {
    browser: "allow",
    custom_tool: "prompt",
    bash: "prompt",
  });
  assert.deepEqual(mergeToolApproval({ ...original, bash: "deny" }, "bash", "default"), original);
  assert.deepEqual(mergeToolApproval(undefined, "read", "default"), {});
  // Input record is not mutated.
  assert.deepEqual(original, { browser: "allow", custom_tool: "prompt" });
});

test("mergeToolApproval rejects invalid policies and empty tool names", () => {
  assert.throws(() => mergeToolApproval({}, "bash", "sometimes"), /无效的审批策略/);
  assert.throws(() => mergeToolApproval({}, "", "allow"), /工具名不能为空/);
  assert.throws(() => mergeToolApproval({}, "   ", "allow"), /工具名不能为空/);
  assert.throws(() => mergeToolApproval({}, 42, "allow"), /工具名不能为空/);
});

test("normalizeRestrictedFolders trims, drops empties/non-strings, dedupes and keeps order", () => {
  const input = [" D:\\work\\proj ", "", "   ", null, 42, "D:\\work\\proj", "D:\\work\\proj\\", "E:/other", "E:/other"];
  assert.deepEqual(normalizeRestrictedFolders(input), ["D:\\work\\proj", "E:/other"]);
  if (process.platform === "win32") {
    assert.deepEqual(normalizeRestrictedFolders(["C:\\Foo", "c:/foo", "C:\\bar"]), ["C:\\Foo", "C:\\bar"]);
  }
});

test("validateRestrictedFolders rejects relative paths and accepts empty or absolute lists", () => {
  assert.equal(validateRestrictedFolders([]), null);
  assert.equal(validateRestrictedFolders(["", "   ", null]), null);
  assert.equal(validateRestrictedFolders(["D:\\work\\proj", "/home/me/proj", "\\\\server\\share"]), null);
  assert.equal(isAbsoluteRestrictedPath("D:\\work"), true);
  assert.equal(isAbsoluteRestrictedPath("/tmp/x"), true);
  assert.equal(isAbsoluteRestrictedPath("relative/path"), false);
  assert.equal(isAbsoluteRestrictedPath("D:relative"), false);
  assert.match(validateRestrictedFolders(["D:\\ok", "relative/path"]), /绝对路径/);
});

test("parseGrantRows maps NUL keys, tolerates missing fields and ignores junk", () => {
  const rows = [
    { key: "write\0D:\\a\\b", tool: "write", approvedAt: "2026-01-02T03:04:05.000Z" },
    { key: "bash\0npm install", tool: "bash", approved_at: "2026-01-01T00:00:00.000Z" },
    { key: "read_only_key" },
    { key: "", tool: "write" },
    null,
    "junk",
    [],
    { key: "edit\0a\0b", tool: "edit", approvedAt: 123 },
  ];
  assert.deepEqual(parseGrantRows(rows), [
    { key: "write\0D:\\a\\b", tool: "write", subject: "D:\\a\\b", approvedAt: "2026-01-02T03:04:05.000Z" },
    { key: "bash\0npm install", tool: "bash", subject: "npm install", approvedAt: "2026-01-01T00:00:00.000Z" },
    { key: "read_only_key", tool: "", subject: "read_only_key", approvedAt: "" },
    { key: "edit\0a\0b", tool: "edit", subject: "a · b", approvedAt: "" },
  ]);
  assert.deepEqual(parseGrantRows(null), []);
  assert.deepEqual(parseGrantRows({ key: "x" }), []);
});

test("policyLabel maps every policy and falls back to default", () => {
  assert.equal(policyLabel("default"), "默认");
  assert.equal(policyLabel("allow"), "允许 allow");
  assert.equal(policyLabel("prompt"), "询问 prompt");
  assert.equal(policyLabel("deny"), "禁止 deny");
  assert.equal(policyLabel(undefined), "默认");
  assert.equal(policyLabel(null), "默认");
  assert.equal(policyLabel("unknown"), "默认");
});
