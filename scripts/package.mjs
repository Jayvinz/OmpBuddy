import { packager } from "@electron/packager";
import { flipFuses, FuseVersion, FuseV1Options } from "@electron/fuses";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { root } from "./build.mjs";
import { assertVendorReady, bunBinaryName } from "./vendor.mjs";

const { bun: bunSource, addon: addonSource } = assertVendorReady();
const platform = process.platform;
const arch = process.arch;
if (!["win32", "darwin", "linux"].includes(platform) || !["x64", "arm64"].includes(arch)) {
  throw new Error(`不支持的打包目标：${platform}-${arch}`);
}
const SKIP_VENDOR_PARTS = new Set(["tests", "test", "__tests__", "site", "bench", ".github", "docs", ".git"]);
const APP_NAME = "OmpBuddy";
const APP_ID = "com.ompbuddy.app";
const iconIco = path.join(root, "brand", "icon.ico");
const iconIcns = path.join(root, "brand", "icon.icns");
const iconPng = path.join(root, "brand", "png", "icon-512.png");

const appDir = path.join(root, "out", "prod");
if (!fs.existsSync(path.join(appDir, "electron", "main.js")) || !fs.existsSync(path.join(appDir, "renderer", "index.html"))) {
  console.error("[ompbuddy] 缺少 prod 构建产物，请先运行 npm run build:prod");
  process.exit(1);
}
const sourcePkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const packagerIcon =
  platform === "win32" ? iconIco : platform === "darwin" && fs.existsSync(iconIcns) ? iconIcns : undefined;
const extraResources =
  platform === "win32"
    ? [iconIco]
    : platform === "linux"
      ? [iconPng]
      : [];

const appPaths = await packager({
  dir: appDir,
  out: path.join(root, "release"),
  name: APP_NAME,
  executableName: APP_NAME,
  electronVersion: sourcePkg.devDependencies.electron,
  platform,
  arch,
  overwrite: true,
  prune: false,
  asar: false,
  ...(packagerIcon ? { icon: packagerIcon } : {}),
  ...(extraResources.length > 0 ? { extraResource: extraResources } : {}),
  ...(platform === "darwin"
    ? {
        appBundleId: APP_ID,
        helperBundleId: `${APP_ID}.helper`,
        appCategoryType: "public.app-category.productivity",
      }
    : {}),
  ...(platform === "win32"
    ? {
        win32metadata: {
          ProductName: APP_NAME,
          FileDescription: "OmpBuddy — open-source desktop coding agent built on omp",
          CompanyName: APP_NAME,
          InternalName: APP_NAME,
        },
      }
    : {}),
});

const releaseDir = appPaths[0];
const appBundle = platform === "darwin" ? path.join(releaseDir, "OmpBuddy.app") : null;
const resources = appBundle ? path.join(appBundle, "Contents", "Resources") : path.join(releaseDir, "resources");

console.log("copying Bun runtime…");
fs.copyFileSync(bunSource, path.join(resources, bunBinaryName));
if (platform !== "win32") fs.chmodSync(path.join(resources, bunBinaryName), 0o755);

console.log("copying omp native addon…");
fs.copyFileSync(addonSource, path.join(resources, `pi_natives.${platform}-${arch}.node`));

console.log("copying native modules…");
const screenshotsPackage =
  platform === "win32"
    ? `node-screenshots-win32-${arch}-msvc`
    : platform === "darwin"
      ? `node-screenshots-darwin-${arch}`
      : `node-screenshots-linux-${arch}-gnu`;
const appNodeModules = path.join(resources, "app", "node_modules");
fs.mkdirSync(appNodeModules, { recursive: true });
for (const name of [
  "node-pty",
  "node-addon-api",
  "koffi",
  `@koromix/koffi-${platform}-${arch}`,
  "node-screenshots",
  screenshotsPackage,
  "yauzl",
  "buffer-crc32",
  "fd-slicer",
  "pend",
]) {
  const source = path.join(root, "node_modules", name);
  if (!fs.existsSync(source)) throw new Error(`缺少依赖 ${name}，请先运行 npm install`);
  const target = path.join(appNodeModules, name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.cpSync(source, target, { recursive: true, force: true });
}
if (
  platform === "linux" &&
  !fs.existsSync(path.join(root, "node_modules", "node-pty", "build", "Release", "pty.node"))
) {
  throw new Error(
    "node-pty 在 Linux 上需要原生构建（缺少 node_modules/node-pty/build/Release/pty.node）。请安装 python3/make/g++ 后重新运行 npm ci",
  );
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
    if (/^pi_natives\..*\.node$/.test(path.basename(rel))) return false;
    return !rel.split(path.sep).some((part) => SKIP_VENDOR_PARTS.has(part));
  },
});

const fuseTarget = appBundle ?? path.join(releaseDir, platform === "win32" ? "OmpBuddy.exe" : "OmpBuddy");
console.log("flipping Electron fuses…");
await flipFuses(fuseTarget, {
  version: FuseVersion.V1,
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
});

if (appBundle) {
  // Flipping fuses and adding resources invalidates the bundle signature; Apple Silicon needs a valid ad-hoc signature.
  console.log("ad-hoc signing macOS app…");
  const signed = spawnSync("codesign", ["--force", "--deep", "--sign", "-", appBundle], { stdio: "inherit" });
  if (signed.status !== 0) throw new Error("codesign 失败：无法为 macOS 应用写入临时签名");
}

console.log("packaged:", releaseDir);
