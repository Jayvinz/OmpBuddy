import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { root } from "./build.mjs";

export function run(command, args, label, env) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    windowsHide: true,
    ...(env ? { env: { ...process.env, ...env } } : {}),
  });
  if (result.error) throw new Error(`${label} 启动失败：${result.error.message}`);
  if (result.status !== 0) throw new Error(`${label} 失败（exit=${result.status}）`);
}

export function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

export function cacheDir(name) {
  return path.join(root, "node_modules", ".cache", name);
}

/** Returns the tar executable and args that accept Windows drive-letter paths. */
export function tarTool() {
  const systemTar = process.platform === "win32"
    ? path.join(process.env.SystemRoot || process.env.WINDIR || "C:\\Windows", "System32", "tar.exe")
    : null;
  if (systemTar && fs.existsSync(systemTar)) return { command: systemTar, prefixArgs: [] };
  return { command: "tar", prefixArgs: process.platform === "win32" ? ["--force-local"] : [] };
}

/** Run `npm pack` for a pinned package and extract it into a deterministic cache directory. */
export function fetchNpmPackage(pkg, version, dir) {
  const target = path.join(dir, "pkg");
  if (fs.existsSync(path.join(target, "package.json"))) return target;
  fs.mkdirSync(dir, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(dir, "pack-"));
  try {
    const npmArgs = ["pack", `${pkg}@${version}`, "--pack-destination", tmp, "--silent"];
    const npmCli = [
      path.join(path.dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js"),
      path.join(path.dirname(process.execPath), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"),
    ].find((file) => fs.existsSync(file));
    const result = spawnSync(
      npmCli ? process.execPath : process.platform === "win32" ? "npm.cmd" : "npm",
      npmCli ? [npmCli, ...npmArgs] : npmArgs,
      { cwd: root, encoding: "utf8", windowsHide: true, shell: !npmCli && process.platform === "win32" },
    );
    if (result.status !== 0) {
      throw new Error(`npm pack ${pkg}@${version} 失败：${(result.stderr || result.stdout || "").trim()}`);
    }
    const tgzName = fs.readdirSync(tmp).find((name) => name.endsWith(".tgz"));
    if (!tgzName) throw new Error(`npm pack ${pkg}@${version} 未生成压缩包`);
    fs.mkdirSync(target, { recursive: true });
    const tar = tarTool();
    run(tar.command, [...tar.prefixArgs, "-xzf", path.join(tmp, tgzName), "-C", target, "--strip-components=1"], `解压 ${pkg}`);
    return target;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
