import type { CapabilityTemplate, CapabilityTemplateContext, CapabilityTemplateKind } from "../types";

// Normalizes Windows separators to "/" so prompts stay readable and absolute on every platform.
function joinSlash(base: string, ...parts: string[]): string {
  const root = base.replace(/\\/g, "/").replace(/\/+$/, "");
  const tail = parts.map((part) => part.replace(/^\/+|\/+$/g, "")).filter(Boolean);
  return [root, ...tail].join("/");
}

function contextLines(ctx: CapabilityTemplateContext, dirLabel: string, dir: string): string[] {
  const lines = [`能力目录：\`${ctx.agentDir}\``, `${dirLabel}：\`${dir}\``];
  if (ctx.workspace && ctx.workspace.trim()) lines.push(`当前工作区：\`${ctx.workspace}\``);
  return lines;
}

interface SkillSpec {
  id: string;
  title: string;
  description: string;
  purpose: string;
  steps: string[];
  checklist: string[];
}

function buildSkillPrompt(ctx: CapabilityTemplateContext, spec: SkillSpec): string {
  const skillsDir = ctx.skillsDir || joinSlash(ctx.agentDir, "skills");
  const dir = joinSlash(skillsDir, spec.id);
  const file = joinSlash(dir, "SKILL.md");
  return [
    `请按 omp 规范创建一个名为「${spec.title}」的技能（name: ${spec.id}），并保存到以下绝对路径：`,
    "",
    `\`${file}\``,
    "",
    ...contextLines(ctx, "技能目录", skillsDir),
    "",
    `用途：${spec.purpose}`,
    "",
    "执行步骤：",
    `1. 创建目录 \`${dir}\`（若不存在），并在其中写入 \`SKILL.md\`。`,
    "2. 文件必须以 YAML frontmatter 开头，frontmatter 至少包含 `name` 和 `description` 字段，例如：",
    "   ---",
    `   name: ${spec.id}`,
    `   description: ${spec.description}`,
    "   ---",
    "3. 正文必须是可执行的步骤与检查清单，至少覆盖以下要点：",
    ...spec.steps.map((step, index) => `   ${index + 1}. ${step}`),
    "   - 检查清单：",
    ...spec.checklist.map((item) => `     - ${item}`),
    `4. 保存后重新读取 \`${file}\`，确认 frontmatter 可解析且 name 为 ${spec.id}，并回复已创建文件的绝对路径 \`${file}\`。`,
  ].join("\n");
}

interface ExpertSpec {
  id: string;
  title: string;
  description: string;
  role: string;
  expertise: string[];
  workflow: string[];
  outputs: string[];
}

function buildExpertPrompt(ctx: CapabilityTemplateContext, spec: ExpertSpec): string {
  const agentsDir = ctx.agentsDir || joinSlash(ctx.agentDir, "agents");
  const file = joinSlash(agentsDir, `${spec.id}.md`);
  return [
    `请按 omp 规范创建一个名为「${spec.title}」的专家（子代理）定义（name: ${spec.id}），并保存到以下绝对路径：`,
    "",
    `\`${file}\``,
    "",
    ...contextLines(ctx, "专家目录", agentsDir),
    "",
    `角色定位：${spec.role}`,
    "",
    "执行步骤：",
    `1. 创建目录 \`${agentsDir}\`（若不存在），并在其中写入 \`${spec.id}.md\`。`,
    "2. 文件必须以 YAML frontmatter 开头，frontmatter 至少包含 `name` 和 `description` 字段，例如：",
    "   ---",
    `   name: ${spec.id}`,
    `   description: ${spec.description}`,
    "   ---",
    "3. 正文需说明该专家的专长、工作流程与输出约定，至少包含：",
    `   - 专长：${spec.expertise.join("；")}。`,
    "   - 工作流程：",
    ...spec.workflow.map((step, index) => `     ${index + 1}. ${step}`),
    "   - 输出约定：",
    ...spec.outputs.map((item) => `     - ${item}`),
    `4. 保存后重新读取 \`${file}\`，确认 frontmatter 可解析且 name 为 ${spec.id}，并回复已创建文件的绝对路径 \`${file}\`。`,
  ].join("\n");
}

export const SKILL_TEMPLATES: readonly CapabilityTemplate[] = [
  {
    id: "code-review",
    kind: "skill",
    title: "代码评审清单",
    description: "按正确性、安全、测试与可读性逐项评审代码改动。",
    buildPrompt: (ctx) =>
      buildSkillPrompt(ctx, {
        id: "code-review",
        title: "代码评审清单",
        description: "对代码改动进行系统评审，输出可执行的评审结论。",
        purpose: "用于对代码改动进行系统评审，输出可执行的评审结论。",
        steps: [
          "先通读变更与相关上下文，确认改动目标与影响范围。",
          "按检查清单逐项评审，标注问题所在文件与行号。",
          "按严重程度输出结论与修改建议，区分必须修复与可选优化。",
        ],
        checklist: [
          "正确性：逻辑是否符合需求，边界条件与异常路径是否处理。",
          "安全性：输入校验、权限、注入与敏感信息泄露风险。",
          "测试：是否补充或更新覆盖关键路径与回归的测试。",
          "可读性与可维护性：命名、拆分、重复代码与注释是否清晰。",
        ],
      }),
  },
  {
    id: "commit-style",
    kind: "skill",
    title: "提交信息规范",
    description: "生成符合规范的提交信息，包含标题、正文与页脚约定。",
    buildPrompt: (ctx) =>
      buildSkillPrompt(ctx, {
        id: "commit-style",
        title: "提交信息规范",
        description: "按团队规范生成清晰、可追溯的 Git 提交信息。",
        purpose: "用于生成统一、清晰、可追溯的 Git 提交信息。",
        steps: [
          "查看暂存区与本次改动，提炼变更范围与动机。",
          "按提交信息规范组织 subject、body 与 footer。",
          "检查格式后输出可直接使用的提交说明。",
        ],
        checklist: [
          "subject：使用祈使语气，简洁描述本次变更，并控制在合理长度内。",
          "scope：必要时在 subject 中标注影响模块或范围。",
          "body：说明变更原因、实现方式与影响，避免只重复标题。",
          "footer：标注破坏性变更与关联 issue 引用，并附正反示例。",
        ],
      }),
  },
  {
    id: "release-notes",
    kind: "skill",
    title: "发布说明生成",
    description: "把版本变更整理为分组清晰、含破坏性变更与升级说明的发布说明。",
    buildPrompt: (ctx) =>
      buildSkillPrompt(ctx, {
        id: "release-notes",
        title: "发布说明生成",
        description: "根据版本变更生成结构清晰的发布说明。",
        purpose: "用于根据版本变更生成结构清晰的发布说明。",
        steps: [
          "收集目标版本区间内的提交、合并与已关闭 issue，按类型归类。",
          "突出破坏性变更、升级步骤与迁移注意事项。",
          "按受众组织发布说明，并核对版本号、日期与链接。",
        ],
        checklist: [
          "变更分组：新增功能、问题修复、改进与内部变更分开列出。",
          "破坏性变更：单独醒目列出，说明影响范围与迁移方式。",
          "升级说明：给出依赖、配置与数据迁移步骤。",
          "完整性：核对版本号、日期与链接，避免遗漏或夸大。",
        ],
      }),
  },
];

export const EXPERT_TEMPLATES: readonly CapabilityTemplate[] = [
  {
    id: "test-engineer",
    kind: "expert",
    title: "测试工程师",
    description: "负责测试策略、用例设计与缺陷分析的测试专家。",
    buildPrompt: (ctx) =>
      buildExpertPrompt(ctx, {
        id: "test-engineer",
        title: "测试工程师",
        description: "负责测试策略、用例设计与缺陷分析的测试专家。",
        role: "专注于测试设计与质量保障的专家，负责制定测试策略、设计测试用例并分析测试结果。",
        expertise: [
          "测试策略与测试金字塔",
          "单元测试、集成测试与端到端测试设计",
          "边界值、等价类与异常路径分析",
          "覆盖率分析与缺陷定位",
        ],
        workflow: [
          "确认需求、验收标准与风险点。",
          "制定测试计划，明确范围、环境、数据与优先级。",
          "设计并执行测试用例，记录预期结果与实际结果。",
          "汇总覆盖率与缺陷，输出可执行的修复建议与回归清单。",
        ],
        outputs: [
          "测试计划：范围、策略、环境与进度。",
          "测试用例：前置条件、步骤、预期结果与优先级。",
          "覆盖率与失败报告：用例结果、缺陷描述、复现步骤与风险等级。",
        ],
      }),
  },
  {
    id: "docs-writer",
    kind: "expert",
    title: "文档工程师",
    description: "负责文档结构、写作风格与示例组织的文档专家。",
    buildPrompt: (ctx) =>
      buildExpertPrompt(ctx, {
        id: "docs-writer",
        title: "文档工程师",
        description: "负责文档结构、写作风格与示例组织的文档专家。",
        role: "专注于技术文档写作的专家，负责把需求与实现整理为结构清晰、可维护的文档。",
        expertise: [
          "信息架构与文档结构设计",
          "API 文档、使用指南与迁移说明写作",
          "示例代码与图表组织",
          "术语一致性与风格规范",
        ],
        workflow: [
          "确认目标读者、文档目的与范围。",
          "收集源码、接口与现有文档，梳理信息结构。",
          "按模板撰写文档并补充可运行示例。",
          "校对术语、链接与格式，输出评审与维护清单。",
        ],
        outputs: [
          "文档结构：标题层级、章节划分与导航。",
          "风格规范：语气、术语表与格式约定。",
          "示例：最小可运行代码片段与预期输出。",
        ],
      }),
  },
];

export function templatesFor(kind: CapabilityTemplateKind): readonly CapabilityTemplate[] {
  return kind === "skill" ? SKILL_TEMPLATES : EXPERT_TEMPLATES;
}

export function buildPrompt(template: CapabilityTemplate, ctx: CapabilityTemplateContext): string {
  return template.buildPrompt(ctx);
}
