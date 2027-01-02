// ob-ext-version: 1
import * as fs from "node:fs";
import * as path from "node:path";

const SESSION_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

export default function ompbuddyToolPolicyExtension(pi) {
  const configRoot = process.env.PI_CONFIG_ROOT;
  if (!configRoot) return;
  const policyFile = path.join(configRoot, "mcp-tool-policy.json");
  const removedBySession = new Map();
  let cachedKey = null;
  let cachedDisabled = new Set();

  function readSessionId(ctx) {
    try {
      const id = ctx && ctx.sessionManager && ctx.sessionManager.getSessionId
        ? ctx.sessionManager.getSessionId()
        : "";
      return typeof id === "string" && SESSION_ID_PATTERN.test(id) ? id : "";
    } catch {
      return "";
    }
  }

  function readPolicy() {
    try {
      const stat = fs.statSync(policyFile);
      const key = `${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
      if (cachedKey === key) return cachedDisabled;
      let disabled = new Set();
      try {
        const raw = JSON.parse(fs.readFileSync(policyFile, "utf8"));
        const list = raw && typeof raw === "object" && Array.isArray(raw.disabled) ? raw.disabled : [];
        for (const item of list) {
          if (typeof item === "string" && item) disabled.add(item);
        }
      } catch {
        disabled = new Set();
      }
      cachedKey = key;
      cachedDisabled = disabled;
      return disabled;
    } catch {
      cachedKey = "missing";
      cachedDisabled = new Set();
      return cachedDisabled;
    }
  }

  async function applyPolicy(ctx) {
    try {
      const disabled = readPolicy();
      const active = (pi.getActiveTools() || []).filter((name) => typeof name === "string");
      const allNames = (pi.getAllTools() || []).filter((tool) => tool && typeof tool.name === "string").map((tool) => tool.name);
      const allSet = new Set(allNames);
      const sessionKey = readSessionId(ctx) || "default";
      const removed = removedBySession.get(sessionKey) || new Set();
      const toRemove = active.filter((name) => disabled.has(name));
      const toRestore = [...removed].filter((name) => !disabled.has(name) && allSet.has(name));
      const next = active.filter((name) => !toRemove.includes(name));
      if (toRemove.length === 0 && toRestore.length === 0) return;
      await pi.setActiveTools([...new Set([...next, ...toRestore])]);
      for (const name of toRemove) removed.add(name);
      for (const name of toRestore) removed.delete(name);
      if (removed.size > 0) removedBySession.set(sessionKey, removed);
      else removedBySession.delete(sessionKey);
    } catch (err) {
      console.warn("[ompbuddy-tool-policy] apply failed:", err && err.message ? err.message : String(err));
    }
  }

  pi.on("session_start", async (_event, ctx) => {
    await applyPolicy(ctx);
  });

  pi.on("before_agent_start", async (_event, ctx) => {
    await applyPolicy(ctx);
  });

  pi.on("tool_call", async (event) => {
    try {
      if (!event || typeof event.toolName !== "string") return;
      if (readPolicy().has(event.toolName)) {
        return { block: true, reason: "该 MCP 工具已在 OmpBuddy 中禁用" };
      }
    } catch (err) {
      console.warn("[ompbuddy-tool-policy] tool_call failed:", err && err.message ? err.message : String(err));
    }
  });
}
