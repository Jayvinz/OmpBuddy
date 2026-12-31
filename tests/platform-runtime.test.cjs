const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const test = require("node:test");
const zlib = require("node:zlib");

function tarHeader(name, size, type) {
  const header = Buffer.alloc(512);
  header.write(name, 0, "utf8");
  header.write("0000644\0", 100, "ascii");
  header.write("0000000\0", 108, "ascii");
  header.write("0000000\0", 116, "ascii");
  header.write(`${size.toString(8).padStart(11, "0")}\0`, 124, "ascii");
  header.write("00000000000\0", 136, "ascii");
  header.fill(0x20, 148, 156);
  header.write(type, 156, "ascii");
  header.write("ustar\0" + "00", 257, "ascii");
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, "ascii");
  return header;
}

function makeTgz(entries) {
  const chunks = [];
  for (const entry of entries) {
    chunks.push(tarHeader(entry.name, entry.data.length, "0"));
    chunks.push(entry.data);
    const pad = (512 - (entry.data.length % 512)) % 512;
    if (pad) chunks.push(Buffer.alloc(pad));
  }
  chunks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(chunks));
}

test("extractTgzFile extracts the matched member and ignores others", async () => {
  const { extractTgzFile } = await import("../scripts/vendor.mjs");
  const tgz = makeTgz([
    { name: "package/package.json", data: Buffer.from('{"name":"x"}') },
    { name: "package/bin/bun", data: Buffer.from("binary-payload") },
  ]);
  const matched = extractTgzFile(tgz, (name) => path.posix.basename(name) === "bun");
  assert.equal(matched?.toString("utf8"), "binary-payload");
  assert.equal(extractTgzFile(tgz, (name) => path.posix.basename(name) === "missing"), null);
});

test("ensureUnixPath appends platform folders once and keeps existing PATH", () => {
  const { ensureUnixPath } = require("../out/debug/electron/platform-env.js");
  const env = { PATH: "/usr/bin:/bin", HOME: "/home/test" };
  ensureUnixPath(env, "darwin");
  ensureUnixPath(env, "darwin");
  assert.equal(
    env.PATH,
    "/usr/bin:/bin:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/home/test/.local/bin",
  );
  const linux = { PATH: "/usr/bin", HOME: "/home/test" };
  ensureUnixPath(linux, "linux");
  assert.equal(linux.PATH, "/usr/bin:/home/test/.local/bin:/usr/local/bin");
  const windows = { PATH: "C:\\Windows" };
  ensureUnixPath(windows, "win32");
  assert.equal(windows.PATH, "C:\\Windows");
});

test("killProcessTree terminates a detached child", async () => {
  const { detachedProcessOption, killProcessTree } = require("../out/debug/electron/process-tree.js");
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
    stdio: "ignore",
    windowsHide: true,
    ...detachedProcessOption,
  });
  await new Promise((resolve, reject) => {
    child.once("spawn", resolve);
    child.once("error", reject);
  });
  const exited = new Promise((resolve) => child.once("exit", () => resolve(true)));
  killProcessTree(child, "SIGKILL");
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(false), 5000);
  });
  const exitedInTime = await Promise.race([exited, timeout]);
  clearTimeout(timer);
  assert.equal(exitedInTime, true);
});
