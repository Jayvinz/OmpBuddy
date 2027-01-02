import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const OFFICIAL_KEY_ENV = "OB_OFFICIAL_REMOTE_REGISTRATION_KEY";
const OFFICIAL_KEY_FILE = path.join(root, ".env.official");

function readOfficialRegistrationKey() {
  const fromEnv = (process.env[OFFICIAL_KEY_ENV] ?? "").trim();
  if (fromEnv) return fromEnv;
  try {
    for (const line of fs.readFileSync(OFFICIAL_KEY_FILE, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0 || trimmed.slice(0, eq).trim() !== OFFICIAL_KEY_ENV) continue;
      const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (value) return value;
    }
  } catch {
    /* no local official key file */
  }
  return "";
}

function writeOfficialConfig(variant) {
  const key = readOfficialRegistrationKey();
  const file = path.join(root, "out", variant, "electron", "remote", "official-config.js");
  if (!key) {
    fs.rmSync(file, { force: true });
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `"use strict";\nObject.defineProperty(exports, "__esModule", { value: true });\nexports.OFFICIAL_REMOTE_REGISTRATION_KEY = ${JSON.stringify(key)};\n`,
  );
}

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
  writeOfficialConfig(variant);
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
