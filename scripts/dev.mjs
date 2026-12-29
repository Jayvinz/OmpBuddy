import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createServer } from "vite";
import { assertVendorReady } from "./vendor.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);
assertVendorReady();

// Electron main/preload are plain TS compiled to dist-electron; rebuild before every dev launch.
const tscBin = path.join(root, "node_modules", "typescript", "bin", "tsc");
execFileSync(process.execPath, [tscBin, "-p", "tsconfig.electron.json"], { cwd: root, stdio: "inherit" });

let electronProcess = null;
const server = await createServer({ configFile: path.join(root, "vite.config.mts") });
await server.listen();
const url = server.resolvedUrls?.local?.[0];
if (!url) throw new Error("vite dev server did not report a local URL");
console.log(`[pibuddy] renderer: ${url}`);

const electronModule = await import("electron");
const electronPath = electronModule.default ?? electronModule;
electronProcess = spawn(electronPath, ["."], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, PIBUDDY_DEV_URL: url },
});

let closing = false;
async function stopElectron() {
  const child = electronProcess;
  if (!child || child.exitCode !== null) return;
  const { promise, resolve } = Promise.withResolvers();
  const timer = setTimeout(resolve, 3000);
  child.once("exit", () => {
    clearTimeout(timer);
    resolve();
  });
  if (process.platform === "win32" && child.pid) {
    const result = spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    if (result.status !== 0) {
      try {
        child.kill();
      } catch {}
    }
  } else {
    try {
      child.kill("SIGTERM");
    } catch {}
  }
  await promise;
}
async function shutdown(code = 0) {
  if (closing) return;
  closing = true;
  await stopElectron();
  try {
    await server.close();
  } catch {}
  process.exit(code);
}

electronProcess.on("exit", (code) => shutdown(code ?? 0));
process.on("SIGINT", () => shutdown());
process.on("SIGTERM", () => shutdown());
