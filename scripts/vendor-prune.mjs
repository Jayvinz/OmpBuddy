import fs from "node:fs";
import path from "node:path";

/**
 * Dev-only packages found in the vendored node_modules that are never imported
 * at runtime. Verified against omp sources: they are root or workspace
 * devDependencies / build tooling (checked via grep for static imports and
 * package.json dependency declarations). fastembed + onnxruntime-node stay:
 * mnemopi embeddings use them at runtime.
 *
 * Re-verify this list whenever the vendored omp tree is upgraded: a package
 * that moves from devDependency to dependency must be removed from here or
 * the packaged kernel will crash on startup with a module-not-found error.
 */
export const PRUNE_VENDORED_PACKAGES = [
  "@napi-rs/cli", // Rust napi build toolchain (pi-natives devDependency)
  "@oxlint",
  "@oxfmt",
  "oxlint",
  "oxfmt", // lint/format toolchain (root devDependencies)
  "@ts-morph",
  "ts-morph", // codegen tooling (root devDependency)
  "@typescript",
  "typescript", // native typescript 7 toolchain (root devDependency)
  "prettier", // only used by the typescript-edit-benchmark package
  "gpt-tokenizer", // pi-natives devDependency
  "es-toolkit", // only depended on by @napi-rs/cli
];

/**
 * Workspace package names read from each package.json under packages/. Used to
 * identify the node_modules entries that duplicate workspace packages: after a
 * dereferenced copy those entries are real directories whose realpath no
 * longer points into packages/, so names are the only reliable signal.
 */
export function collectWorkspaceNames(packagesDir) {
  const names = new Set();
  let entries;
  try {
    entries = fs.readdirSync(packagesDir);
  } catch {
    return names;
  }
  for (const dir of entries) {
    try {
      const name = JSON.parse(fs.readFileSync(path.join(packagesDir, dir, "package.json"), "utf8")).name;
      if (typeof name === "string" && name) names.add(name);
    } catch {
      /* not a workspace package */
    }
  }
  return names;
}

/**
 * Delete node_modules entries whose name matches a workspace package. The
 * duplicates are replaced at runtime by links recreated in
 * electron/omp/vendorLinks.ts. .bin shims are kept: they are tiny and the app
 * does not recreate them.
 */
export function pruneWorkspaceCopies(nodeModulesDir, workspaceNames) {
  if (!fs.existsSync(nodeModulesDir)) return 0;
  let removed = 0;
  for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    if (entry.name.startsWith("@")) {
      const scopeDir = path.join(nodeModulesDir, entry.name);
      for (const child of fs.readdirSync(scopeDir, { withFileTypes: true })) {
        if (!child.isDirectory()) continue;
        if (workspaceNames.has(`${entry.name}/${child.name}`)) {
          fs.rmSync(path.join(scopeDir, child.name), { recursive: true, force: true });
          removed += 1;
        }
      }
      continue;
    }
    if (workspaceNames.has(entry.name)) {
      fs.rmSync(path.join(nodeModulesDir, entry.name), { recursive: true, force: true });
      removed += 1;
    }
  }
  return removed;
}

/** Find every node_modules directory under rootDir, nested ones included. */
export function collectNodeModulesDirs(rootDir, out = [], depth = 8) {
  if (depth <= 0) return out;
  let entries;
  try {
    entries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const full = path.join(rootDir, entry.name);
    if (entry.name === "node_modules") {
      out.push(full);
      collectNodeModulesDirs(full, out, depth - 1);
    } else {
      collectNodeModulesDirs(full, out, depth - 1);
    }
  }
  return out;
}

/** Delete non-target platform binaries of multi-platform packages (onnxruntime ships all platforms). */
export function pruneForeignPlatformBins(nodeModulesDir, targetPlatform = process.platform, targetArch = process.arch) {
  const onnxBin = path.join(nodeModulesDir, "onnxruntime-node", "bin", "napi-v3");
  if (!fs.existsSync(onnxBin)) return 0;
  let removed = 0;
  for (const plat of fs.readdirSync(onnxBin)) {
    if (plat !== targetPlatform) {
      fs.rmSync(path.join(onnxBin, plat), { recursive: true, force: true });
      removed += 1;
      continue;
    }
    for (const platArch of fs.readdirSync(path.join(onnxBin, plat))) {
      if (platArch !== targetArch) {
        fs.rmSync(path.join(onnxBin, plat, platArch), { recursive: true, force: true });
        removed += 1;
      }
    }
  }
  return removed;
}

/** Delete PDB/LIB/ILK debug artifacts recursively (they never ship). */
export function removeBuildJunk(dir) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      removeBuildJunk(full);
      continue;
    }
    if (/\.(pdb|lib|ilk)$/i.test(entry.name)) fs.rmSync(full, { force: true });
  }
}
