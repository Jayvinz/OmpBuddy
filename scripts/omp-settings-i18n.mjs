/**
 * omp settings registry UI text: extract the English source strings rendered by OmpBuddy's settings
 * panel and check src/locales/omp/*.ts translation coverage.
 *
 * Usage:
 *   node scripts/omp-settings-i18n.mjs extract   # run the omp settings helper, rewrite source.json
 *   node scripts/omp-settings-i18n.mjs check     # report coverage; every dictionary must cover every source string
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ompLocaleDir = path.join(root, "src", "locales", "omp");
const sourcePath = path.join(ompLocaleDir, "source.json");
const HELPER = path.join(root, "electron", "omp", "settings-helper.ts");
const CLI =
  process.env.OB_OMP_CLI || path.join(root, "vendor", "oh-my-pi", "packages", "coding-agent", "src", "cli.ts");
const LANGUAGES = ["zh-CN", "zh-TW", "ja", "ko", "ru", "ar"];
const MARKER = "__OB_OMP_SETTINGS__";

function resolveBun() {
  const exe = process.platform === "win32" ? "bun.exe" : "bun";
  const candidates = [
    process.env.OB_BUN,
    path.join(root, "vendor", "runtime", "bun", exe),
    path.join(root, "vendor", "runtime", "bun", "downloads", `${process.platform}-${process.arch}`, exe),
  ].filter(Boolean);
  const found = candidates.find((file) => fs.existsSync(file));
  if (!found) throw new Error("bun runtime not found; run npm run vendor:install");
  return found;
}

function listSnapshot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-omp-i18n-"));
  const cwd = path.join(tmp, "cwd");
  const agentDir = path.join(tmp, "agent");
  fs.mkdirSync(cwd, { recursive: true });
  fs.mkdirSync(agentDir, { recursive: true });
  try {
    const env = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value === undefined) continue;
      const upper = key.toUpperCase();
      if (upper.startsWith("OB_") || upper.startsWith("PI_") || upper.startsWith("OMP_")) continue;
      if (upper === "NODE_OPTIONS" || upper === "ELECTRON_RUN_AS_NODE") continue;
      env[key] = value;
    }
    env.PI_CONFIG_ROOT = path.join(tmp, "config");
    env.PI_CODING_AGENT_DIR = agentDir;
    env.PI_NO_PTY = "1";
    env.NO_COLOR = "1";
    const result = spawnSync(resolveBun(), [HELPER, CLI], {
      cwd,
      env,
      input: JSON.stringify({ action: "list", cwd, agentDir }),
      encoding: "utf8",
      windowsHide: true,
      timeout: 120_000,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    const line = (result.stdout ?? "")
      .split(/\r?\n/)
      .reverse()
      .find((candidate) => candidate.startsWith(MARKER));
    if (!line) throw new Error((result.stderr || "").trim() || `settings helper exited (${result.status ?? "null"})`);
    const payload = JSON.parse(line.slice(MARKER.length));
    if (!payload.ok) throw new Error(payload.error ?? "settings helper failed");
    return payload.snapshot;
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function collectSourceStrings(snapshot) {
  const strings = new Set();
  for (const entry of snapshot.entries) {
    // The advanced tab lists internal keys by id with no UI metadata; ids/config values are not translated.
    if (entry.tab === "advanced") continue;
    if (entry.label && entry.label !== entry.id) strings.add(entry.label);
    if (entry.description) strings.add(entry.description);
    if (entry.warning) strings.add(entry.warning);
    if (entry.group) strings.add(entry.group);
    for (const option of entry.options ?? []) {
      // Theme names and audio devices are machine/runtime values, not translatable UI copy.
      if (option.dynamic) continue;
      if (option.label) strings.add(option.label);
      if (option.description) strings.add(option.description);
    }
  }
  return [...strings].sort();
}

function loadMessages(file) {
  const source = fs.readFileSync(file, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", outputText)(module.exports, module);
  return module.exports.default ?? module.exports;
}

function extract() {
  const snapshot = listSnapshot();
  const strings = collectSourceStrings(snapshot);
  fs.mkdirSync(ompLocaleDir, { recursive: true });
  fs.writeFileSync(sourcePath, `${JSON.stringify(strings, null, 2)}\n`);
  console.log(`[omp-i18n] wrote ${strings.length} source strings to ${path.relative(root, sourcePath)}`);
}

function check() {
  const source = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
  const sourceSet = new Set(source);
  let failed = false;
  for (const lang of LANGUAGES) {
    const file = path.join(ompLocaleDir, `${lang}.ts`);
    if (!fs.existsSync(file)) {
      console.log(`[omp-i18n] ${lang}: dictionary missing (${source.length} untranslated)`);
      failed = true;
      continue;
    }
    const messages = loadMessages(file);
    const keys = Object.keys(messages);
    const missing = source.filter((text) => !Object.hasOwn(messages, text));
    const orphans = keys.filter((key) => !sourceSet.has(key));
    const empty = keys.filter((key) => typeof messages[key] !== "string" || messages[key].trim() === "");
    const covered = source.length - missing.length;
    const percent = ((covered / source.length) * 100).toFixed(1);
    console.log(
      `[omp-i18n] ${lang}: ${covered}/${source.length} (${percent}%) missing=${missing.length} orphan=${orphans.length} empty=${empty.length}`,
    );
    if (orphans.length) {
      console.log(`  orphan sample: ${orphans.slice(0, 5).map((key) => JSON.stringify(key.slice(0, 80))).join(", ")}`);
    }
    if (empty.length) {
      console.log(`  empty sample: ${empty.slice(0, 5).map((key) => JSON.stringify(key.slice(0, 80))).join(", ")}`);
    }
    if (orphans.length || empty.length || missing.length) failed = true;
  }
  if (failed) process.exit(1);
}

const action = process.argv[2];
if (action === "extract") extract();
else if (action === "check") check();
else {
  console.error("usage: node scripts/omp-settings-i18n.mjs <extract|check>");
  process.exit(2);
}
