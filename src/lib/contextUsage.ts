import type { ContextUsageByCategory, ContextUsageDetails } from "../types";
import { isRecord } from "./messages";

export const CONTEXT_USAGE_CATEGORY_KEYS = ["systemPrompt", "tools", "conversation", "mcp", "skills"] as const;
export type ContextUsageCategoryKey = (typeof CONTEXT_USAGE_CATEGORY_KEYS)[number];

const CJK_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x4e00, 0x9fff],
  [0x3400, 0x4dbf],
  [0x20000, 0x2ebef],
  [0xf900, 0xfaff],
  [0x3040, 0x30ff],
  [0xac00, 0xd7af],
];

const IMAGE_TOKENS = 85;

export function formatTokenCount(count: number): string {
  return count >= 1000 ? `${(count / 1000).toFixed(1)}K` : String(count);
}

/** WorkBuddy's character-weighted token estimate: CJK 1.2, ASCII letters/whitespace 0.25, other 0.7. */
export function weightedTokenEstimate(text: string): number {
  let total = 0;
  for (const char of text) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (CJK_RANGES.some(([start, end]) => codePoint >= start && codePoint <= end)) total += 1.2;
    else if (
      (codePoint >= 65 && codePoint <= 90) ||
      (codePoint >= 97 && codePoint <= 122) ||
      codePoint === 32 ||
      codePoint === 9 ||
      codePoint === 10 ||
      codePoint === 13
    ) {
      total += 0.25;
    } else {
      total += 0.7;
    }
  }
  return total;
}

function distributeRemainder(exact: number[], target: number): number[] {
  const floored = exact.map(Math.floor);
  let remaining = target - floored.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - floored[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let i = 0; i < order.length && remaining > 0; i++, remaining--) {
    floored[order[i].index] += 1;
  }
  if (remaining > 0) floored[floored.length - 1] += remaining;
  return floored;
}

export function distributeWithConservation(
  estimates: Partial<Record<ContextUsageCategoryKey, number>>,
  totalTokens: number,
): ContextUsageByCategory {
  const total = Number.isFinite(totalTokens) ? Math.max(0, Math.round(totalTokens)) : 0;
  const result: ContextUsageByCategory = {
    systemPrompt: 0,
    tools: 0,
    conversation: 0,
    mcp: 0,
    skills: 0,
    version: 1,
  };
  if (total <= 0) return result;
  const values = CONTEXT_USAGE_CATEGORY_KEYS.map((key) => {
    const value = estimates[key];
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
  });
  const sum = values.reduce((acc, value) => acc + value, 0);
  if (sum <= 0) {
    result.conversation = total;
    return result;
  }
  const scaled = values.map((value) => (value / sum) * total);
  const distributed = distributeRemainder(scaled, total);
  for (let i = 0; i < CONTEXT_USAGE_CATEGORY_KEYS.length; i++) {
    result[CONTEXT_USAGE_CATEGORY_KEYS[i]] = distributed[i];
  }
  return result;
}

/** Distribute a rounded percentage across categories in tenths, matching WorkBuddy's legend. */
export function distributeCategoryPercentages(values: readonly number[], totalPercent: number): string[] {
  if (!Array.isArray(values) || values.length === 0) return [];
  const safeValues = values.map((value) =>
    typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0,
  );
  const sum = safeValues.reduce((acc, value) => acc + value, 0);
  const target = Number.isFinite(totalPercent) ? Math.round(totalPercent * 10) : 0;
  if (sum <= 0 || target <= 0) return safeValues.map(() => "0%");
  const scaled = safeValues.map((value) => (value / sum) * target);
  const distributed = distributeRemainder(scaled, target);
  return distributed.map((tenths) => `${tenths / 10}%`);
}

function safeJsonStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? "";
  } catch {
    return "";
  }
}

interface ContentParts {
  texts: string[];
  thinking: string[];
  calls: string[];
  images: number;
}

function readContent(content: unknown): ContentParts {
  const parts: ContentParts = { texts: [], thinking: [], calls: [], images: 0 };
  if (typeof content === "string") {
    parts.texts.push(content);
    return parts;
  }
  if (!Array.isArray(content)) return parts;
  for (const block of content) {
    if (!isRecord(block)) continue;
    switch (block.type) {
      case "text":
        if (typeof block.text === "string") parts.texts.push(block.text);
        break;
      case "thinking":
        if (typeof block.thinking === "string") parts.thinking.push(block.thinking);
        break;
      case "toolCall":
        parts.calls.push(
          safeJsonStringify({
            type: "function_call",
            name: block.name,
            callId: block.id,
            arguments: block.arguments ?? {},
          }),
        );
        break;
      case "image":
        parts.images += 1;
        break;
      default:
        break;
    }
  }
  return parts;
}

function splitUserContext(text: string): { conversation: string; system: string } {
  const match = /<system-reminder\s+data-role=["']user-context["'][^>]*>([\s\S]*?)<\/system-reminder>/i.exec(text);
  if (!match || match.index === undefined) return { conversation: text, system: "" };
  const inner = /<([a-zA-Z_][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/i.exec(match[1]);
  const system = inner ? inner[0] : match[1];
  const conversation = (text.slice(0, match.index) + text.slice(match.index + match[0].length)).trim();
  return { conversation, system };
}

function readSystemPrompt(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.filter((block): block is string => typeof block === "string").join("\n");
}

function extractSkillBlocks(text: string): { remainder: string; skills: string } {
  const blocks = text.match(/<skills>[\s\S]*?<\/skills>/g);
  if (!blocks) return { remainder: text, skills: "" };
  return {
    remainder: text.replace(/<skills>[\s\S]*?<\/skills>/g, ""),
    skills: blocks.join("\n"),
  };
}

export interface ContextUsageBuildInput {
  systemPrompt?: unknown;
  tools?: unknown;
  messages?: unknown;
  tokens?: unknown;
  contextWindow?: unknown;
}

export function buildContextUsageDetails(input: ContextUsageBuildInput): ContextUsageDetails | null {
  const tokens = input.tokens;
  const contextWindow = input.contextWindow;
  if (
    typeof tokens !== "number" ||
    !Number.isFinite(tokens) ||
    tokens <= 0 ||
    typeof contextWindow !== "number" ||
    !Number.isFinite(contextWindow) ||
    contextWindow <= 0
  ) {
    return null;
  }
  const totalTokens = Math.round(tokens);

  let systemText = readSystemPrompt(input.systemPrompt);
  let skillsText = "";
  const systemSkills = extractSkillBlocks(systemText);
  systemText = systemSkills.remainder;
  skillsText += systemSkills.skills;

  let toolsEstimate = 0;
  let mcpEstimate = 0;
  if (Array.isArray(input.tools)) {
    for (const rawTool of input.tools) {
      if (!isRecord(rawTool)) continue;
      const name = typeof rawTool.name === "string" ? rawTool.name : "";
      let description = typeof rawTool.description === "string" ? rawTool.description : "";
      let toolForJson: Record<string, unknown> = rawTool;

      if (name === "Skill") {
        const skillMatches = description.match(/<available_skills>[\s\S]*?<\/available_skills>/g);
        if (skillMatches) {
          skillsText += `\n${skillMatches.join("\n")}`;
          description = description.replace(/<available_skills>[\s\S]*?<\/available_skills>/g, "");
          toolForJson = { ...rawTool, description };
        }
      }
      if (name === "ToolSearch") {
        const mcpLines: string[] = [];
        const remainingLines: string[] = [];
        for (const line of description.split("\n")) {
          if (/^[^\n]*\bmcp__[^\n]*$/.test(line)) mcpLines.push(line);
          else remainingLines.push(line);
        }
        if (mcpLines.length > 0) {
          mcpEstimate += weightedTokenEstimate(mcpLines.join("\n"));
          toolForJson = { ...toolForJson, description: remainingLines.join("\n") };
        }
      }

      const estimate = weightedTokenEstimate(safeJsonStringify(toolForJson));
      if (name.startsWith("mcp__")) mcpEstimate += estimate;
      else toolsEstimate += estimate;
    }
  }

  let conversationEstimate = 0;
  let systemMessageEstimate = 0;
  let imageCount = 0;
  const messages = Array.isArray(input.messages) ? input.messages : [];
  for (const rawMessage of messages) {
    if (!isRecord(rawMessage) || rawMessage.excludeFromContext === true) continue;
    const role = typeof rawMessage.role === "string" ? rawMessage.role : "";
    const parts = readContent(rawMessage.content);

    if (role === "developer" || role === "custom" || role === "hookMessage") {
      systemMessageEstimate += weightedTokenEstimate(parts.texts.join("\n"));
      imageCount += parts.images;
      continue;
    }
    if (role === "compactionSummary" || role === "branchSummary") {
      const summary = typeof rawMessage.summary === "string" ? rawMessage.summary : parts.texts.join("\n");
      conversationEstimate += weightedTokenEstimate(summary);
      imageCount += parts.images;
      continue;
    }
    if (role === "user") {
      const split = splitUserContext(parts.texts.join("\n"));
      conversationEstimate += weightedTokenEstimate(split.conversation);
      systemMessageEstimate += weightedTokenEstimate(split.system);
      imageCount += parts.images;
      continue;
    }
    conversationEstimate += weightedTokenEstimate(parts.texts.join("\n"));
    conversationEstimate += weightedTokenEstimate(parts.thinking.join("\n"));
    for (const call of parts.calls) conversationEstimate += weightedTokenEstimate(call);
    imageCount += parts.images;
  }

  const estimates: Record<ContextUsageCategoryKey, number> = {
    systemPrompt: weightedTokenEstimate(systemText) + systemMessageEstimate,
    tools: toolsEstimate,
    conversation: conversationEstimate + imageCount * IMAGE_TOKENS,
    mcp: mcpEstimate,
    skills: weightedTokenEstimate(skillsText),
  };

  return {
    tokens: totalTokens,
    contextWindow,
    byCategory: distributeWithConservation(estimates, totalTokens),
  };
}
