import { packager } from "@electron/packager";
import { flipFuses, FuseVersion, FuseV1Options } from "@electron/fuses";
import fs from "node:fs";
import path from "node:path";
import { root } from "./build.mjs";
import { assertVendorReady } from "./vendor.mjs";

assertVendorReady();
const SKIP_VENDOR_PARTS = new Set(["tests", "test", "__tests__", "site", "bench", ".github", "docs", ".git"]);

const appDir = path.join(root, "out", "prod");
if (!fs.existsSync(path.join(appDir, "electron", "main.js")) || !fs.existsSync(path.join(appDir, "renderer", "index.html"))) {
  console.error("[pibuddy] 缺少 prod 构建产物，请先运行 npm run build:prod");
  process.exit(1);
}
const sourcePkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const appPaths = await packager({
  dir: appDir,
  out: path.join(root, "release"),
  name: "PiBuddy",
  executableName: "PiBuddy",
  electronVersion: sourcePkg.devDependencies.electron,
  platform: "win32",
  arch: "x64",
  overwrite: true,
  prune: false,
  asar: false,
  win32metadata: {
    ProductName: "PiBuddy",
    FileDescription: "PiBuddy — omp desktop",
    CompanyName: "PiBuddy",
  },
  afterComplete: [
    async ({ buildPath }) => {
      const exePath = path.join(buildPath, "PiBuddy.exe");
      console.log("flipping Electron fuses…");
      await flipFuses(exePath, {
        version: FuseVersion.V1,
        [FuseV1Options.RunAsNode]: false,
        [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
        [FuseV1Options.EnableNodeCliInspectArguments]: false,
      });
    },
  ],
});

const releaseDir = appPaths[0];
const resources = path.join(releaseDir, "resources");
console.log("copying Bun runtime…");
fs.copyFileSync(path.join(root, "vendor", "runtime", "bun", "bun.exe"), path.join(resources, "bun.exe"));

console.log("copying native modules…");
const appNodeModules = path.join(resources, "app", "node_modules");
fs.mkdirSync(appNodeModules, { recursive: true });
for (const name of [
  "node-pty",
  "node-addon-api",
  "koffi",
  "@koromix/koffi-win32-x64",
  "node-screenshots",
  "node-screenshots-win32-x64-msvc",
]) {
  const source = path.join(root, "node_modules", name);
  if (!fs.existsSync(source)) throw new Error(`缺少依赖 ${name}，请先运行 npm install`);
  const target = path.join(appNodeModules, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true, force: true });
}

// Bun's workspace node_modules uses symlinks that Windows refuses to copy without privileges;
// dereferencing produces a self-contained vendored omp tree inside the app's resources.
console.log("copying vendored oh-my-pi source…");
const vendorRoot = path.join(root, "vendor", "oh-my-pi");
fs.cpSync(vendorRoot, path.join(resources, "oh-my-pi"), {
  recursive: true,
  dereference: true,
  force: true,
  filter: (src) => {
    const rel = path.relative(vendorRoot, src);
    if (!rel) return true;
    return !rel.split(path.sep).some((part) => SKIP_VENDOR_PARTS.has(part));
  },
});

console.log("packaged:", releaseDir);
