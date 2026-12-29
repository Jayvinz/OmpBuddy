import { packager } from "@electron/packager";
import { flipFuses, FuseVersion, FuseV1Options } from "@electron/fuses";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertVendorReady } from "./vendor.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
assertVendorReady();
const SKIP_VENDOR_PARTS = new Set(["tests", "test", "__tests__", "site", "bench", ".github", "docs", ".git"]);

const appPaths = await packager({
  dir: root,
  out: path.join(root, "release"),
  name: "PiBuddy",
  executableName: "PiBuddy",
  platform: "win32",
  arch: "x64",
  overwrite: true,
  prune: false,
  asar: false,
  ignore: [
    /^\/vendor(\/|$)/,
    /^\/node_modules(\/|$)/,
    /^\/\.dev-data(\/|$)/,
    /^\/\.tmp(\/|$)/,
    /^\/release(\/|$)/,
    /^\/scripts(\/|$)/,
    /^\/src(\/|$)/,
    /^\/tests(\/|$)/,
    /^\/electron(\/|$)/,
    /^\/index\.html$/,
    /^\/tsconfig.*\.json$/,
    /^\/vite\.config\.mts$/,
    /^\/\.gitignore$/,
  ],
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

const appDir = appPaths[0];
const resources = path.join(appDir, "resources");
console.log("copying Bun runtime…");
fs.copyFileSync(path.join(root, "vendor", "runtime", "bun", "bun.exe"), path.join(resources, "bun.exe"));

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

console.log("packaged:", appDir);
