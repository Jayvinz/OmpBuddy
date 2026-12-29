import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bunName = process.platform === "win32" ? "bun.exe" : "bun";
const bunPath = path.join(root, "vendor", "runtime", "bun", bunName);
const vendorRoot = path.join(root, "vendor", "oh-my-pi");
const nativeAddon = path.join(
  vendorRoot,
  "packages",
  "natives",
  "native",
  `pi_natives.${process.platform}-${process.arch}.node`,
);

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

function assertArtifact(file, label) {
  if (!fs.existsSync(file)) {
    throw new Error(`${label}不存在：${file}。请先运行 git lfs install && git lfs pull`);
  }
  if (isLfsPointer(file)) {
    throw new Error(`${label}仍是 Git LFS 指针：${file}。请先运行 git lfs install && git lfs pull`);
  }
  if (fs.statSync(file).size < 1024) {
    throw new Error(`${label}文件异常（${fs.statSync(file).size} 字节）：${file}`);
  }
}

export function assertVendorReady() {
  assertArtifact(bunPath, "Bun 运行时");
  assertArtifact(nativeAddon, "omp 原生模块");
  const nodeModules = path.join(vendorRoot, "node_modules");
  if (!fs.existsSync(nodeModules)) {
    throw new Error("内嵌 omp 依赖缺失：vendor/oh-my-pi/node_modules。请运行 npm run vendor:install");
  }
}

function runCli() {
  const action = process.argv[2];
  if (action === "install") {
    try {
      assertArtifact(bunPath, "Bun 运行时");
      assertArtifact(nativeAddon, "omp 原生模块");
    } catch (err) {
      console.error(`[pibuddy] ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
    const result = spawnSync(bunPath, ["install", "--frozen-lockfile"], {
      cwd: vendorRoot,
      stdio: "inherit",
      windowsHide: true,
    });
    if (result.status !== 0) process.exit(result.status ?? 1);
    try {
      assertVendorReady();
      console.log("[pibuddy] vendor ready");
    } catch (err) {
      console.error(`[pibuddy] ${err instanceof Error ? err.message : String(err)}`);
      process.exit(1);
    }
    return;
  }
  try {
    assertVendorReady();
  } catch (err) {
    console.error(`[pibuddy] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli();
}
