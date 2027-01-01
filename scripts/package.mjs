import { packager } from "@electron/packager";
import { flipFuses, FuseVersion, FuseV1Options } from "@electron/fuses";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { root } from "./build.mjs";
import { createInstallers } from "./installer.mjs";
import { assertVendorReady, bunBinaryName } from "./vendor.mjs";
import {
  PRUNE_VENDORED_PACKAGES,
  collectNodeModulesDirs,
  collectWorkspaceNames,
  pruneForeignPlatformBins,
  pruneWorkspaceCopies,
  removeBuildJunk,
} from "./vendor-prune.mjs";

const { bun: bunSource, addon: addonSource } = assertVendorReady();
const platform = process.platform;
const arch = process.arch;
if (!["win32", "darwin", "linux"].includes(platform) || !["x64", "arm64"].includes(arch)) {
  throw new Error(`不支持的打包目标：${platform}-${arch}`);
}
// Per-path-part skips applied anywhere in the vendored tree (tests, docs, benches…).
const SKIP_VENDOR_PARTS = new Set(["tests", "test", "__tests__", "site", "bench", "docs", ".github", ".git", "coverage", "__pycache__"]);
// Top-level vendored entries that are build toolchain / dev-only (Rust sources,
// docs assets, Bazel/Nix glue, SDK docs). Nothing under them is needed at runtime.
const SKIP_VENDOR_TOP_LEVEL = new Set(["crates", "assets", "sdk", "scripts", "bazel", "nix", "infra", ".git", ".github"]);
// Top-level vendored files that are only used when building the vendored tree.
const SKIP_VENDOR_TOP_FILES = new Set([
  "MODULE.bazel.lock",
  "Cargo.lock",
  "Cargo.toml",
  "rust-toolchain.toml",
  "bun.lock",
  "bun.lockb",
]);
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

function humanSize(bytes) {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function treeSize(dir) {
  let size = 0;
  let files = 0;
  const walk = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      try {
        if (entry.isSymbolicLink()) {
          // Never follow directory links (the packaged tree recreates workspace
          // packages as junctions pointing at packages/, so following them
          // would double-count their contents). File links count their target.
          const st = fs.statSync(full);
          if (!st.isDirectory()) {
            size += st.size;
            files += 1;
          }
          continue;
        }
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        size += fs.statSync(full).size;
        files += 1;
      } catch {
        /* vanished mid-walk; ignore */
      }
    }
  };
  try {
    walk(dir);
  } catch {
    return null;
  }
  return { size, files };
}

/** node-pty ships every platform's prebuilds plus Windows PDBs; keep host-only, no debug symbols. */
function copyNodePty(source, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of ["package.json", "lib", "typings"]) {
    if (!fs.existsSync(path.join(source, entry))) continue;
    fs.cpSync(path.join(source, entry), path.join(target, entry), { recursive: true, force: true });
  }
  const buildRelease = path.join(source, "build", "Release");
  if (fs.existsSync(buildRelease)) {
    fs.cpSync(buildRelease, path.join(target, "build", "Release"), { recursive: true, force: true });
  }
  const prebuilds = path.join(source, "prebuilds");
  if (fs.existsSync(prebuilds)) {
    const hostPrefix = platform === "linux" ? `linux-${arch}` : `${platform}-${arch}`;
    for (const dir of fs.readdirSync(prebuilds)) {
      if (!dir.startsWith(hostPrefix)) continue;
      fs.cpSync(path.join(prebuilds, dir), path.join(target, "prebuilds", dir), { recursive: true, force: true });
    }
  }
}

function findStripTool() {
  const candidates = [];
  if (process.env.OMPBUDDY_STRIP) candidates.push(process.env.OMPBUDDY_STRIP);
  if (platform === "win32") {
    const extra = [
      "C:\\Program Files\\LLVM\\bin\\llvm-strip.exe", // GitHub windows runners ship LLVM via Chocolatey
      "C:\\msys64\\usr\\bin\\strip.exe", // MSYS2 fallback (also present on runners, not on PATH)
      "C:\\Program Files\\Microsoft Visual Studio",
      "C:\\Program Files (x86)\\Microsoft Visual Studio",
    ];
    for (const item of extra.slice(0, 2)) if (fs.existsSync(item)) candidates.push(item);
    for (const vsRoot of extra.slice(2)) {
      try {
        for (const year of fs.readdirSync(vsRoot)) {
          for (const edition of fs.readdirSync(path.join(vsRoot, year))) {
            const tool = path.join(vsRoot, year, edition, "VC", "Tools", "Llvm", "x64", "bin", "llvm-strip.exe");
            if (fs.existsSync(tool)) candidates.push(tool);
          }
        }
      } catch {
        /* no VS installation */
      }
    }
  }
  candidates.push("llvm-strip", "strip");
  return candidates.find((tool) => {
    try {
      return spawnSync(tool, ["--version"], { windowsHide: true, stdio: "ignore" }).status === 0;
    } catch {
      return false;
    }
  });
}

/**
 * Strip the vendored omp native addon. The npm-published artifact keeps its
 * full symbol table (~165 MB); stripping is lossless for module loading and
 * roughly halves its size. Operates on the copied resource, falling back to a
 * pristine copy if the tool is missing or fails.
 */
function stripAddon(resourcePath) {
  const tool = findStripTool();
  if (!tool) {
    console.warn("[ompbuddy] 未找到 llvm-strip/strip，跳过原生模块符号剥离（体积将偏大）");
    return;
  }
  const before = fs.statSync(resourcePath).size;
  const args = platform === "darwin" ? ["-x", resourcePath] : ["--strip-all", resourcePath];
  const result = spawnSync(tool, args, { windowsHide: true, stdio: "ignore" });
  const after = result.status === 0 ? fs.statSync(resourcePath).size : before;
  if (result.status !== 0 || after >= before) {
    console.warn(`[ompbuddy] 符号剥离失败（exit=${result.status}），恢复原始文件`);
    fs.copyFileSync(addonSource, resourcePath);
    return;
  }
  console.log(`stripped pi_natives: ${humanSize(before)} → ${humanSize(after)}`);
}

/** Remove optional Electron runtime pieces (unused locales, software Vulkan fallback, bundled licenses). */
function trimElectronDist(dir) {
  const localesKeep = new Set(["en-US.pak", "en-GB.pak", "zh-CN.pak", "zh-TW.pak"]);
  const localesDir = path.join(dir, "locales");
  if (fs.existsSync(localesDir)) {
    for (const name of fs.readdirSync(localesDir)) {
      if (!localesKeep.has(name)) fs.rmSync(path.join(localesDir, name), { recursive: true, force: true });
    }
  }
  const removals =
    platform === "win32"
      ? ["LICENSES.chromium.html", "vk_swiftshader.dll", "vk_swiftshader_icd.json", path.join("resources", "default_app.asar")]
      : ["LICENSES.chromium.html", "libvk_swiftshader.so", path.join("resources", "default_app.asar")];
  for (const rel of removals) fs.rmSync(path.join(dir, rel), { recursive: true, force: true });
}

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

if (!appBundle) trimElectronDist(releaseDir);

console.log("copying Bun runtime…");
fs.copyFileSync(bunSource, path.join(resources, bunBinaryName));
if (platform !== "win32") fs.chmodSync(path.join(resources, bunBinaryName), 0o755);

console.log("copying omp native addon…");
const addonResource = path.join(resources, `pi_natives.${platform}-${arch}.node`);
fs.copyFileSync(addonSource, addonResource);
stripAddon(addonResource);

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
  if (name === "node-pty") {
    copyNodePty(source, target);
    continue;
  }
  fs.cpSync(source, target, { recursive: true, force: true });
}
removeBuildJunk(appNodeModules);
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
const vendoredRoot = path.join(resources, "oh-my-pi");
fs.cpSync(vendorRoot, vendoredRoot, {
  recursive: true,
  dereference: true,
  force: true,
  filter: (src) => {
    const rel = path.relative(vendorRoot, src);
    if (!rel) return true;
    const parts = rel.split(path.sep);
    if (SKIP_VENDOR_TOP_LEVEL.has(parts[0]) || (parts.length === 1 && SKIP_VENDOR_TOP_FILES.has(parts[0]))) {
      return false;
    }
    if (/^pi_natives\..*\.node$/.test(path.basename(rel))) return false;
    return !parts.some((part) => SKIP_VENDOR_PARTS.has(part));
  },
});

console.log("pruning duplicated workspace packages in vendored node_modules…");
const workspaceNames = collectWorkspaceNames(path.join(vendoredRoot, "packages"));
let pruned = 0;
let foreignBins = 0;
for (const nmDir of collectNodeModulesDirs(vendoredRoot)) {
  pruned += pruneWorkspaceCopies(nmDir, workspaceNames);
  for (const pkg of PRUNE_VENDORED_PACKAGES) {
    fs.rmSync(path.join(nmDir, pkg), { recursive: true, force: true });
  }
  foreignBins += pruneForeignPlatformBins(nmDir);
}
console.log(
  `pruned ${pruned} workspace package copies, ${foreignBins} foreign onnx platform bins, and ${PRUNE_VENDORED_PACKAGES.length} dev-only packages (links are recreated at runtime)`,
);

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
const releaseStats = treeSize(releaseDir);
if (releaseStats) {
  console.log(`release size: ${humanSize(releaseStats.size)} (${releaseStats.files} files)`);
  const breakdown = fs
    .readdirSync(releaseDir, { withFileTypes: true })
    .map((entry) => {
      const full = path.join(releaseDir, entry.name);
      if (entry.isFile()) {
        try {
          return { name: entry.name, size: fs.statSync(full).size };
        } catch {
          return null;
        }
      }
      const stats = treeSize(full);
      return stats ? { name: entry.name, size: stats.size } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.size - a.size);
  for (const item of breakdown.slice(0, 12)) console.log(`  ${humanSize(item.size).padEnd(12)} ${item.name}`);
}

console.log("building native installers…");
const installers = createInstallers({ platform, arch, releaseDir, version: sourcePkg.version });
for (const file of installers) {
  console.log(`installer: ${path.basename(file)} (${humanSize(fs.statSync(file).size)})`);
}
