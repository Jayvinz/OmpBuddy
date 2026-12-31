import * as os from "node:os";
import * as path from "node:path";

/** GUI launches on macOS/Linux can miss user-installed binaries (Homebrew, ~/.local/bin) in PATH. */
export function ensureUnixPath(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): void {
  if (platform === "win32") return;
  const home = env.HOME || os.homedir();
  const localBin = home ? path.posix.join(home, ".local/bin") : "";
  const extra =
    platform === "darwin"
      ? ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", localBin]
      : [localBin, "/usr/local/bin"];
  const parts = (env.PATH ?? "").split(":").filter(Boolean);
  for (const dir of extra) {
    if (dir && !parts.includes(dir)) parts.push(dir);
  }
  env.PATH = parts.join(":");
}
