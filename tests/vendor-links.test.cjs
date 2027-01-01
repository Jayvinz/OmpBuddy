const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const { ensureVendorWorkspaceLinks } = require("../out/debug/electron/omp/vendorLinks.js");

function makeVendorRoot({ withExistingLink = false } = {}) {
  const vendorRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-vendor-links-"));
  const packagesDir = path.join(vendorRoot, "packages");
  const writePackage = (dir, name) => {
    fs.mkdirSync(path.join(packagesDir, dir, "src"), { recursive: true });
    fs.writeFileSync(path.join(packagesDir, dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
    fs.writeFileSync(path.join(packagesDir, dir, "src", "index.ts"), "export {};\n");
  };
  writePackage("pi-foo", "@oh-my-pi/pi-foo");
  writePackage("no-scope", "plain-name");

  if (withExistingLink) {
    // A real directory at the link location must be left untouched.
    fs.mkdirSync(path.join(vendorRoot, "node_modules", "@oh-my-pi", "pi-foo"), { recursive: true });
    fs.writeFileSync(path.join(vendorRoot, "node_modules", "@oh-my-pi", "pi-foo", "marker.txt"), "real");
  }
  return vendorRoot;
}

function realpathInside(candidate, rootDir) {
  const rel = path.relative(rootDir, fs.realpathSync(candidate));
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

test("creates junctions/symlinks for scoped workspace packages only", () => {
  const vendorRoot = makeVendorRoot();
  try {
    ensureVendorWorkspaceLinks(vendorRoot);
    const link = path.join(vendorRoot, "node_modules", "@oh-my-pi", "pi-foo");
    assert.equal(fs.existsSync(link), true, "scoped workspace link should exist");
    assert.equal(
      realpathInside(link, path.join(vendorRoot, "packages")),
      true,
      "link should resolve into packages/",
    );
    // Runtime code must be reachable through the link.
    assert.equal(
      fs.existsSync(path.join(link, "src", "index.ts")),
      true,
      "package files should be readable through the link",
    );
    // Non-scoped package names are not @oh-my-pi workspace deps; no link for them.
    assert.equal(fs.existsSync(path.join(vendorRoot, "node_modules", "plain-name")), false);
  } finally {
    fs.rmSync(vendorRoot, { recursive: true, force: true });
  }
});

test("is idempotent and keeps existing node_modules entries", () => {
  const vendorRoot = makeVendorRoot({ withExistingLink: true });
  try {
    ensureVendorWorkspaceLinks(vendorRoot);
    ensureVendorWorkspaceLinks(vendorRoot); // second call is a cached no-op
    const link = path.join(vendorRoot, "node_modules", "@oh-my-pi", "pi-foo");
    const marker = path.join(link, "marker.txt");
    assert.equal(fs.existsSync(marker), true, "existing real entry must not be replaced");
    assert.equal(fs.readFileSync(marker, "utf8"), "real");
  } finally {
    fs.rmSync(vendorRoot, { recursive: true, force: true });
  }
});

test("tolerates a missing vendor tree", () => {
  const missing = path.join(os.tmpdir(), "ompbuddy-vendor-links-missing-");
  const tmp = fs.mkdtempSync(missing);
  const vendorRoot = path.join(tmp, "does-not-exist");
  assert.doesNotThrow(() => ensureVendorWorkspaceLinks(vendorRoot));
  fs.rmSync(tmp, { recursive: true, force: true });
});
