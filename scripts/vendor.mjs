import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const platformTag = `${process.platform}-${process.arch}`;
export const bunBinaryName = process.platform === "win32" ? "bun.exe" : "bun";
const runtimeDir = path.join(root, "vendor", "runtime", "bun");
const bunPath = path.join(runtimeDir, bunBinaryName);
// Windows bun.exe is Git LFS-tracked; fall back to an ignored path instead of overwriting a pointer.
const bunDownloadPath = path.join(runtimeDir, "downloads", platformTag, bunBinaryName);
const vendorRoot = path.join(root, "vendor", "oh-my-pi");
const nativeDir = path.join(vendorRoot, "packages", "natives", "native");
const addonName = `pi_natives.${platformTag}.node`;
const runtimeAddonPath = path.join(runtimeDir, addonName);
const vendorAddonPath = path.join(nativeDir, addonName);

function isLfsPointer(file) {
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.alloc(128);
    const count = fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.subarray(0, count).toString("utf8").startsWith("version https://git-lfs.github.com/spec/v1");
  } finally {
    fs.closeSync(fd);
  }
}

function isUsableArtifact(file) {
  try {
    if (!fs.statSync(file).isFile() || fs.statSync(file).size < 1024) return false;
    return !isLfsPointer(file);
  } catch {
    return false;
  }
}

function findValidBun() {
  return [bunDownloadPath, bunPath].find(isUsableArtifact);
}

function findValidAddon() {
  const bun = findValidBun();
  const candidates = [runtimeAddonPath, vendorAddonPath];
  if (bun) candidates.push(path.join(path.dirname(bun), addonName));
  return candidates.find(isUsableArtifact);
}

function writeArtifactAtomic(target, bytes, executable = false) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}`;
  try {
    fs.writeFileSync(tmp, bytes);
    if (executable) fs.chmodSync(tmp, 0o755);
    fs.renameSync(tmp, target);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function bunVersion() {
  try {
    return fs.readFileSync(path.join(vendorRoot, ".bun-version"), "utf8").trim() || "1.5.0";
  } catch {
    return "1.5.0";
  }
}

export function nativesVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(nativeDir, "..", "package.json"), "utf8"));
  return pkg.version;
}

function bunPackageName() {
  const osName = process.platform === "win32" ? "windows" : process.platform;
  const arch = process.arch === "arm64" ? "aarch64" : process.arch === "x64" ? "x64" : process.arch;
  return `@oven/bun-${osName}-${arch}`;
}

/** Extract the first matching member from a gzipped npm tarball. */
export function extractTgzFile(tgzBuffer, matcher) {
  const tar = zlib.gunzipSync(tgzBuffer);
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const rawName = header.subarray(0, 100).toString("utf8").replace(/\0[\s\S]*$/, "");
    const prefix = header.subarray(345, 500).toString("utf8").replace(/\0[\s\S]*$/, "");
    const name = prefix ? `${prefix}/${rawName}` : rawName;
    const size = parseInt(header.subarray(124, 136).toString("utf8").replace(/\0[\s\S]*$/, "").trim(), 8);
    if (!Number.isFinite(size) || size < 0) throw new Error(`无法解析 tar 头：${name}`);
    const type = header[156];
    const dataStart = offset + 512;
    if (type !== 0x35 && type !== 0x78 && matcher(name)) {
      return tar.subarray(dataStart, dataStart + size);
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return null;
}

export function packFileFromRegistry(pkg, version, fileBaseName) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-pack-"));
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
    const tgz = fs.readdirSync(tmp).find((name) => name.endsWith(".tgz"));
    if (!tgz) throw new Error(`npm pack ${pkg}@${version} 未生成压缩包`);
    const content = extractTgzFile(
      fs.readFileSync(path.join(tmp, tgz)),
      (name) => path.posix.basename(name) === fileBaseName,
    );
    if (!content) throw new Error(`${pkg}@${version} 中缺少 ${fileBaseName}`);
    return content;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** Populate vendor/runtime/bun for the host platform from npm when Git LFS artifacts are absent. */
export async function ensureVendorRuntime() {
  fs.mkdirSync(runtimeDir, { recursive: true });
  if (!findValidBun()) {
    console.log(`[ompbuddy] 下载 ${platformTag} Bun 运行时…`);
    const target = process.platform === "win32" ? bunDownloadPath : bunPath;
    writeArtifactAtomic(
      target,
      packFileFromRegistry(bunPackageName(), bunVersion(), bunBinaryName),
      process.platform !== "win32",
    );
  }
  if (!findValidAddon()) {
    console.log(`[ompbuddy] 下载 ${platformTag} omp 原生模块…`);
    writeArtifactAtomic(
      runtimeAddonPath,
      packFileFromRegistry(`@oh-my-pi/pi-natives-${platformTag}`, nativesVersion(), addonName),
    );
  }
  // omp's native loader also searches next to the Bun executable; Windows downloads live in a subdirectory.
  const bun = findValidBun();
  const addon = findValidAddon();
  if (bun && addon && path.resolve(addon) === path.resolve(runtimeAddonPath)) {
    const besideBun = path.join(path.dirname(bun), addonName);
    if (path.resolve(besideBun) !== path.resolve(addon)) {
      const tmp = `${besideBun}.tmp-${process.pid}`;
      fs.mkdirSync(path.dirname(besideBun), { recursive: true });
      try {
        fs.copyFileSync(addon, tmp);
        fs.renameSync(tmp, besideBun);
      } finally {
        fs.rmSync(tmp, { force: true });
      }
    }
  }
  return resolveRuntimeArtifacts();
}

export function resolveRuntimeArtifacts() {
  const bun = findValidBun();
  const addon = findValidAddon();
  if (!bun) {
    throw new Error(`Bun 运行时缺失：${bunPath} / ${bunDownloadPath}。请运行 npm run vendor:install`);
  }
  if (!addon) {
    throw new Error(`omp 原生模块缺失（${platformTag}）：${vendorAddonPath}。请运行 npm run vendor:install`);
  }
  return { bun, addon };
}

export function assertVendorReady() {
  const artifacts = resolveRuntimeArtifacts();
  const nodeModules = path.join(vendorRoot, "node_modules");
  if (!fs.existsSync(nodeModules)) {
    throw new Error("内嵌 omp 依赖缺失：vendor/oh-my-pi/node_modules。请运行 npm run vendor:install");
  }
  return artifacts;
}

async function runCli() {
  const action = process.argv[2];
  if (action === "install") {
    const { bun } = await ensureVendorRuntime();
    const bunEnv = { ...process.env };
    const pathKey = Object.keys(bunEnv).find((key) => key.toLowerCase() === "path") ?? "PATH";
    bunEnv[pathKey] = `${path.dirname(bun)}${path.delimiter}${bunEnv[pathKey] ?? ""}`;
    const result = spawnSync(bun, ["install", "--frozen-lockfile"], {
      cwd: vendorRoot,
      env: bunEnv,
      stdio: "inherit",
      windowsHide: true,
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
    assertVendorReady();
    console.log(`[ompbuddy] vendor ready (${platformTag})`);
    return;
  }
  assertVendorReady();
  console.log(`[ompbuddy] vendor ready (${platformTag})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((err) => {
    console.error(`[ompbuddy] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
