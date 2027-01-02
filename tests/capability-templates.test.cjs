const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");

function loadTs(rel) {
  const cache = new Map();
  const load = (file) => {
    if (cache.has(file)) return cache.get(file);
    const source = fs.readFileSync(file, "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    const module = { exports: {} };
    cache.set(file, module.exports);
    const requireLocal = (id) => {
      if (!id.startsWith(".")) {
        throw new Error(`${path.relative(ROOT, file)} should not require runtime module ${id}`);
      }
      return load(path.resolve(path.dirname(file), `${id}.ts`));
    };
    new Function("exports", "module", "require", outputText)(module.exports, module, requireLocal);
    return module.exports;
  };
  return load(path.join(ROOT, rel));
}

const { SKILL_TEMPLATES, EXPERT_TEMPLATES, templatesFor } = loadTs("src/lib/capabilityTemplates.ts");

const BASE = {
  agentDir: "C:/Users/x/OmpBuddy/omp/agent",
  skillsDir: "C:/Users/x/OmpBuddy/omp/agent/skills",
  agentsDir: "C:/Users/x/OmpBuddy/omp/agent/agents",
  workspace: "C:/work/proj",
};

function expectedTarget(template) {
  return template.kind === "skill"
    ? `${BASE.skillsDir}/${template.id}/SKILL.md`
    : `${BASE.agentsDir}/${template.id}.md`;
}

test("templates have unique ids, non-empty one-line metadata and matching kinds", () => {
  const all = [...SKILL_TEMPLATES, ...EXPERT_TEMPLATES];
  assert.equal(new Set(all.map((item) => item.id)).size, all.length);
  for (const template of all) {
    assert.ok(template.id.trim().length > 0);
    assert.ok(template.title.trim().length > 0);
    assert.ok(template.description.trim().length > 0);
    assert.ok(!/[\r\n]/.test(template.description), `${template.id} description should be one line`);
  }
  assert.ok(SKILL_TEMPLATES.every((item) => item.kind === "skill"));
  assert.ok(EXPERT_TEMPLATES.every((item) => item.kind === "expert"));
});

test("templatesFor returns the skill and expert lists with expected titles", () => {
  assert.equal(templatesFor("skill").length, 3);
  assert.equal(templatesFor("expert").length, 2);
  assert.deepEqual(
    templatesFor("skill").map((item) => item.title),
    ["代码评审清单", "提交信息规范", "发布说明生成"],
  );
  assert.deepEqual(
    templatesFor("expert").map((item) => item.title),
    ["测试工程师", "文档工程师"],
  );
  assert.deepEqual(templatesFor("skill"), SKILL_TEMPLATES);
  assert.deepEqual(templatesFor("expert"), EXPERT_TEMPLATES);
});

for (const template of [...SKILL_TEMPLATES, ...EXPERT_TEMPLATES]) {
  test(`${template.id} prompt targets the expected absolute path and frontmatter`, () => {
    const prompt = template.buildPrompt(BASE);
    const target = expectedTarget(template);
    assert.ok(prompt.length > 120, `${template.id} prompt too short`);
    assert.ok(prompt.includes(`\`${target}\``), `${template.id} missing target path ${target}`);
    assert.ok(prompt.includes(`\`${BASE.agentDir}\``), `${template.id} missing agentDir`);
    assert.ok(prompt.includes(`\`${BASE.workspace}\``), `${template.id} missing workspace`);
    assert.ok(prompt.includes(`name: ${template.id}`), `${template.id} missing name field`);
    assert.ok(prompt.includes("description"), `${template.id} missing description field`);
    assert.ok(prompt.includes("frontmatter"), `${template.id} missing frontmatter requirement`);
    assert.ok(!prompt.includes("{{"), `${template.id} has unreplaced placeholder`);
    assert.ok(!prompt.includes("undefined"), `${template.id} contains undefined`);
    if (template.kind === "skill") {
      assert.ok(prompt.includes("检查清单"), `${template.id} missing checklist`);
      assert.ok(prompt.includes("步骤"), `${template.id} missing actionable steps`);
    } else {
      assert.ok(prompt.includes("工作流程"), `${template.id} missing workflow`);
      assert.ok(prompt.includes("输出约定"), `${template.id} missing output conventions`);
      assert.ok(prompt.includes("专长"), `${template.id} missing expertise`);
    }
  });
}

test("buildPrompt falls back to agentDir/skills and agentDir/agents", () => {
  const agentDir = "C:/Users/x/OmpBuddy/omp/agent";
  for (const template of SKILL_TEMPLATES) {
    const prompt = template.buildPrompt({ agentDir });
    assert.ok(prompt.includes(`\`${agentDir}/skills/${template.id}/SKILL.md\``));
  }
  for (const template of EXPERT_TEMPLATES) {
    const prompt = template.buildPrompt({ agentDir });
    assert.ok(prompt.includes(`\`${agentDir}/agents/${template.id}.md\``));
  }
});

test("buildPrompt preserves spaces and Chinese characters in base paths", () => {
  const base = "D:/我的 项目/Omp Buddy/omp/agent";
  const skill = SKILL_TEMPLATES[0].buildPrompt({ agentDir: base });
  assert.ok(skill.includes(`\`${base}/skills/code-review/SKILL.md\``));
  const expert = EXPERT_TEMPLATES[0].buildPrompt({ agentDir: base });
  assert.ok(expert.includes(`\`${base}/agents/test-engineer.md\``));
});

test("buildPrompt normalizes trailing slashes and omits workspace when not provided", () => {
  const prompt = SKILL_TEMPLATES[0].buildPrompt({
    agentDir: "C:/Users/x/OmpBuddy/omp/agent/",
    skillsDir: "C:/Users/x/OmpBuddy/omp/agent/skills/",
  });
  assert.ok(prompt.includes("`C:/Users/x/OmpBuddy/omp/agent/skills/code-review/SKILL.md`"));
  assert.ok(!prompt.includes("skills//code-review"));
  assert.ok(!prompt.includes("当前工作区"));
  assert.ok(!prompt.includes("undefined"));
});

test("buildPrompt keeps Windows backslash bases absolute after normalization", () => {
  const prompt = EXPERT_TEMPLATES[1].buildPrompt({
    agentDir: "C:\\Users\\x\\OmpBuddy\\omp\\agent",
    workspace: "C:\\work\\proj",
  });
  assert.ok(prompt.includes("`C:/Users/x/OmpBuddy/omp/agent/agents/docs-writer.md`"));
  assert.ok(prompt.includes("`C:\\work\\proj`"));
});
