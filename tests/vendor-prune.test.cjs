const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

let PRUNE_VENDORED_PACKAGES;
let collectNodeModulesDirs;
let collectWorkspaceNames;
let pruneForeignPlatformBins;
let pruneWorkspaceCopies;
let removeBuildJunk;

test.before(async () => {
  const vendorPrune = await import("../scripts/vendor-prune.mjs");
  ({
    PRUNE_VENDORED_PACKAGES,
    collectNodeModulesDirs,
    collectWorkspaceNames,
    pruneForeignPlatformBins,
    pruneWorkspaceCopies,
    removeBuildJunk,
  } = vendorPrune);
});

function tmp() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-vendor-prune-"));
}
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

test("PRUNE_VENDORED_PACKAGES: every entry is a package or whole scope, no duplicates", () => {
  for (const name of PRUNE_VENDORED_PACKAGES) {
    assert.equal(typeof name, "string");
    assert.ok(name.length > 0);
    // Entries are either "@scope/pkg" or a whole "@scope" directory whose
    // packages are all dev-only (e.g. @oxlint holds only lint bindings).
    const segments = name.split("/");
    assert.ok(segments.length === 1 || segments.length === 2, `unexpected entry form: ${name}`);
  }
  assert.equal(new Set(PRUNE_VENDORED_PACKAGES).size, PRUNE_VENDORED_PACKAGES.length, "no duplicates");
});

test("collectWorkspaceNames reads package names and skips broken package.json", () => {
  const dir = tmp();
  try {
    const packagesDir = path.join(dir, "packages");
    writeJson(path.join(packagesDir, "ai", "package.json"), { name: "@oh-my-pi/pi-ai" });
    writeJson(path.join(packagesDir, "tui", "package.json"), { name: "@oh-my-pi/pi-tui" });
    fs.mkdirSync(path.join(packagesDir, "broken"), { recursive: true });
    fs.writeFileSync(path.join(packagesDir, "broken", "package.json"), "{ not json");
    fs.writeFileSync(path.join(packagesDir, "noname.txt"), "not a package dir");

    const names = collectWorkspaceNames(packagesDir);
    assert.deepEqual([...names].sort(), ["@oh-my-pi/pi-ai", "@oh-my-pi/pi-tui"]);
    // Missing directory yields an empty set instead of throwing.
    assert.equal(collectWorkspaceNames(path.join(dir, "nope")).size, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("pruneWorkspaceCopies removes workspace duplicates, keeps other packages and .bin", () => {
  const dir = tmp();
  try {
    const nm = path.join(dir, "node_modules");
    // Workspace duplicates to prune (scoped and non-scoped).
    writeJson(path.join(nm, "@oh-my-pi", "pi-ai", "package.json"), { name: "@oh-my-pi/pi-ai" });
    fs.mkdirSync(path.join(nm, "snapcompact"), { recursive: true });
    // Workspace-scope package that is NOT a workspace package: must survive.
    writeJson(path.join(nm, "@oh-my-pi", "published", "package.json"), { name: "@oh-my-pi/published" });
    // Regular dependency: must survive.
    fs.mkdirSync(path.join(nm, "zod"), { recursive: true });
    // .bin shims: must survive untouched.
    fs.mkdirSync(path.join(nm, ".bin"), { recursive: true });
    fs.writeFileSync(path.join(nm, ".bin", "omp"), "shim");

    const removed = pruneWorkspaceCopies(nm, new Set(["@oh-my-pi/pi-ai", "snapcompact"]));
    assert.equal(removed, 2);
    assert.equal(fs.existsSync(path.join(nm, "@oh-my-pi", "pi-ai")), false);
    assert.equal(fs.existsSync(path.join(nm, "snapcompact")), false);
    assert.equal(fs.existsSync(path.join(nm, "@oh-my-pi", "published")), true);
    assert.equal(fs.existsSync(path.join(nm, "zod")), true);
    assert.equal(fs.readFileSync(path.join(nm, ".bin", "omp"), "utf8"), "shim");
    assert.equal(pruneWorkspaceCopies(path.join(dir, "missing"), new Set()), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("collectNodeModulesDirs finds nested node_modules and skips hidden dirs", () => {
  const dir = tmp();
  try {
    const rootNm = path.join(dir, "node_modules");
    const nested = path.join(rootNm, "pkg", "node_modules");
    const hidden = path.join(dir, ".cache", "node_modules");
    for (const p of [rootNm, nested, hidden]) fs.mkdirSync(p, { recursive: true });

    const found = collectNodeModulesDirs(dir);
    assert.ok(found.includes(rootNm));
    assert.ok(found.includes(nested), "nested node_modules must be found");
    assert.ok(!found.some((p) => p.startsWith(hidden)), "hidden trees must be skipped");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("pruneForeignPlatformBins keeps only host platform/arch", () => {
  const dir = tmp();
  try {
    const bin = path.join(dir, "node_modules", "onnxruntime-node", "bin", "napi-v3");
    const mk = (plat, arch) => {
      fs.mkdirSync(path.join(bin, plat, arch, "sub"), { recursive: true });
      fs.writeFileSync(path.join(bin, plat, arch, "sub", "onnxruntime_binding.node"), "bin");
    };
    mk(process.platform, process.arch); // keep
    mk(process.platform, `${process.arch}-other`); // foreign arch on host platform: remove
    mk(`other-${process.platform}`, process.arch); // foreign platform: remove

    const removed = pruneForeignPlatformBins(path.join(dir, "node_modules"));
    assert.equal(removed, 2);
    const kept = fs.readdirSync(bin);
    assert.deepEqual(kept, [process.platform]);
    assert.deepEqual(fs.readdirSync(path.join(bin, process.platform)), [process.arch]);
    // No onnxruntime-node package: nothing to do, no crash.
    assert.equal(pruneForeignPlatformBins(path.join(dir, "node_modules", "koffi")), 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("removeBuildJunk deletes pdb/lib/ilk and keeps native binaries", () => {
  const dir = tmp();
  try {
    const pkg = path.join(dir, "node_modules", "node-pty", "prebuilds", "win32-x64");
    fs.mkdirSync(pkg, { recursive: true });
    for (const file of ["pty.node", "pty.pdb", "conpty.lib", "winpty.ilk", "winpty.dll", "README.md"]) {
      fs.writeFileSync(path.join(pkg, file), file);
    }
    removeBuildJunk(dir);
    const left = fs.readdirSync(pkg).sort();
    assert.deepEqual(left, ["README.md", "pty.node", "winpty.dll"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
