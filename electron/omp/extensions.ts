import * as fs from "node:fs";
import * as path from "node:path";

export const OMPBUDDY_EXTENSION_FILES = ["ompbuddy-backup.js", "ompbuddy-tool-policy.js"] as const;

/** Install bundled user-level omp extensions into `<agentDir>/extensions`, rewriting only changed files. */
export function ensureOmpBuddyExtensions(agentDir: string): void {
  const sourceDir = path.join(__dirname, "extensions-src");
  const destDir = path.join(agentDir, "extensions");
  for (const name of OMPBUDDY_EXTENSION_FILES) {
    const source = path.join(sourceDir, name);
    let content: string;
    try {
      content = fs.readFileSync(source, "utf8");
    } catch {
      continue;
    }
    const dest = path.join(destDir, name);
    try {
      if (fs.readFileSync(dest, "utf8") === content) continue;
    } catch {
      /* extension not installed yet */
    }
    fs.mkdirSync(destDir, { recursive: true });
    fs.writeFileSync(dest, content, "utf8");
  }
}
