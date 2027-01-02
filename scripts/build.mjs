import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function writeBundleMetadata(variant) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const outDir = path.join(root, "out", variant);
  fs.mkdirSync(outDir, { recursive: true });
  const bundlePkg = {
    name: pkg.name,
    productName: pkg.productName ?? "OmpBuddy",
    version: pkg.version,
    description: pkg.description,
    main: "electron/main.js",
  };
  fs.writeFileSync(path.join(outDir, "package.json"), `${JSON.stringify(bundlePkg, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, "variant.json"), `${JSON.stringify({ variant })}\n`);
}

export function buildElectron(variant) {
  const outDir = path.join(root, "out", variant, "electron");
  fs.rmSync(outDir, { recursive: true, force: true });
  const tscBin = path.join(root, "node_modules", "typescript", "bin", "tsc");
  const args = [tscBin, "-p", "tsconfig.electron.json", "--outDir", outDir];
  if (variant === "debug") args.push("--sourceMap");
  execFileSync(process.execPath, args, { cwd: root, stdio: "inherit" });
  const extensionsSrc = path.join(root, "electron", "omp", "extensions-src");
  if (fs.existsSync(extensionsSrc)) {
    fs.cpSync(extensionsSrc, path.join(outDir, "omp", "extensions-src"), { recursive: true });
  }
  writeBundleMetadata(variant);
}

export function buildRenderer(variant) {
  const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");
  execFileSync(process.execPath, [viteBin, "build"], {
    cwd: root,
    stdio: "inherit",
    env: { ...process.env, OB_BUILD_VARIANT: variant },
  });
  writeBundleMetadata(variant);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const variant = process.argv[2];
  const electronOnly = process.argv[3] === "electron";
  if (variant !== "debug" && variant !== "prod") {
    console.error("用法: node scripts/build.mjs <debug|prod> [electron]");
    process.exit(2);
  }
  buildElectron(variant);
  if (!electronOnly) buildRenderer(variant);
}
