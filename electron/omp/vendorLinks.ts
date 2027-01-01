import fs from "node:fs";
import path from "node:path";

const ensuredRoots = new Set<string>();

/**
 * Recreate workspace-package links inside the vendored oh-my-pi tree.
 *
 * The packaged tree ships `packages/*` as real directories but omits the
 * `node_modules/@oh-my-pi/*` entries (they are duplicates of `packages/*` and
 * are stripped at package time to keep the installer small). Bun resolves
 * `@oh-my-pi/*` imports through those entries, so rebuild them as junctions
 * (Windows) or relative symlinks (macOS/Linux) before the first kernel spawn.
 * Idempotent: existing entries are left untouched, and dev checkouts already
 * have real links from `bun install`, making this a no-op there.
 */
export function ensureVendorWorkspaceLinks(vendorRoot: string): void {
  if (ensuredRoots.has(vendorRoot)) return;
  ensuredRoots.add(vendorRoot);
  const packagesDir = path.join(vendorRoot, "packages");
  const nodeModulesDir = path.join(vendorRoot, "node_modules");
  let entries: string[];
  try {
    entries = fs.readdirSync(packagesDir);
  } catch {
    return; // vendor tree missing (unexpected); kernel startup will surface the real error
  }
  let created = 0;
  for (const dir of entries) {
    let name: unknown;
    try {
      name = JSON.parse(fs.readFileSync(path.join(packagesDir, dir, "package.json"), "utf8")).name;
    } catch {
      continue;
    }
    if (typeof name !== "string" || !name.includes("/")) continue;
    const segments = name.split("/");
    const linkPath = path.join(nodeModulesDir, ...segments);
    if (fs.existsSync(linkPath)) continue;
    try {
      fs.mkdirSync(path.dirname(linkPath), { recursive: true });
      if (process.platform === "win32") {
        // Junctions work without elevated privileges; their absolute target is
        // computed here at runtime, so it matches the actual install location.
        fs.symlinkSync(path.join(packagesDir, dir), linkPath, "junction");
      } else {
        fs.symlinkSync(path.relative(path.dirname(linkPath), path.join(packagesDir, dir)), linkPath);
      }
      created += 1;
    } catch {
      // Best effort: if creation fails, resolution falls back to whatever the
      // packaged tree already contains. Never block kernel startup here.
    }
  }
  if (created > 0) console.log(`[ompbuddy] recreated ${created} vendored workspace links`);
}
