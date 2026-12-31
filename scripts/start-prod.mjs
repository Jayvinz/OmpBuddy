import { spawn } from "node:child_process";
import path from "node:path";
import { root } from "./build.mjs";

const home = process.env.PB_HOME?.trim();
if (!home || !path.isAbsolute(home)) {
  console.error("[ompbuddy] start:prod 会使用正式 prod profile；请先设置绝对路径的 PB_HOME 做隔离（例如 /tmp/ompbuddy-prod-smoke 或 C:\\Temp\\ompbuddy-prod-smoke）。");
  process.exit(1);
}

const electronModule = await import("electron");
const electronPath = electronModule.default ?? electronModule;
const child = spawn(electronPath, [path.join(root, "out", "prod")], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, PB_HOME: home },
});
child.on("exit", (code) => process.exit(code ?? 0));
