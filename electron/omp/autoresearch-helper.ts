/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/omp/autoresearch-helper.js).
 * Reads the vendored omp Autoresearch SQLite store without reimplementing its schema mapping in Electron main.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { pathToFileURL } from "node:url";

const MARKER = "__OB_OMP_AUTORESEARCH__";

interface HelperRequest {
  cwd?: string;
  sessionFile?: string;
}

type ControlMode = "on" | "off" | "clear" | null;

function result(payload: unknown): void {
  process.stdout.write(`\n${MARKER}${JSON.stringify(payload)}\n`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function readControlMode(sessionFile: string | undefined): ControlMode {
  if (!sessionFile) return null;
  let text: string;
  try {
    text = fs.readFileSync(sessionFile, "utf8");
  } catch {
    return null;
  }
  let mode: ControlMode = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isRecord(entry) || entry.type !== "custom" || entry.customType !== "autoresearch-control") continue;
    const data = entry.data;
    if (!isRecord(data)) continue;
    if (data.mode === "on" || data.mode === "off" || data.mode === "clear") mode = data.mode;
  }
  return mode;
}

async function readLatestSessionId(dbPath: string): Promise<number | null> {
  // Static import cannot work: this helper runs under Bun, while tsc compiles against Electron/Node types.
  const moduleName = "bun:sqlite";
  const sqlite = (await import(moduleName)) as {
    Database: new (file: string, options?: { readonly?: boolean }) => {
      query(sql: string): { get(): unknown };
      close(): void;
    };
  };
  const db = new sqlite.Database(dbPath, { readonly: true });
  try {
    const row = db.query("SELECT id FROM sessions ORDER BY id DESC LIMIT 1").get();
    if (!isRecord(row) || typeof row.id !== "number") return null;
    return row.id;
  } finally {
    db.close();
  }
}

async function main(): Promise<void> {
  let request: HelperRequest = {};
  try {
    const raw = fs.readFileSync(0, "utf8").trim();
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    if (isRecord(parsed)) {
      request = {
        cwd: typeof parsed.cwd === "string" ? parsed.cwd : undefined,
        sessionFile: typeof parsed.sessionFile === "string" ? parsed.sessionFile : undefined,
      };
    }
  } catch (err) {
    result({ error: `invalid request: ${errorMessage(err)}` });
    return;
  }
  const cwd = request.cwd || process.cwd();
  const controlMode = readControlMode(request.sessionFile);
  try {
    const cliPath = process.argv[2] ?? "";
    const srcDir = path.dirname(path.resolve(cliPath));
    // Static import cannot work: the vendored omp source path is supplied at runtime via cliPath.
    const storageUrl = pathToFileURL(path.join(srcDir, "autoresearch", "storage.ts")).href;
    const storageMod = (await import(storageUrl)) as {
      openAutoresearchStorageIfExists(cwd: string): Promise<{
        dbPath: string;
        getActiveSession(): Record<string, unknown> | null;
        getSessionById(id: number): Record<string, unknown> | null;
        listRuns(sessionId: number): Array<Record<string, unknown>>;
        close(): void;
      } | null>;
    };
    const storage = await storageMod.openAutoresearchStorageIfExists(cwd);
    if (!storage) {
      result({ dbPath: null, controlMode, session: null, runs: [] });
      return;
    }
    try {
      let session = storage.getActiveSession();
      if (!session) {
        const latestId = await readLatestSessionId(storage.dbPath);
        if (latestId !== null) session = storage.getSessionById(latestId);
      }
      const runs = session && typeof session.id === "number" ? storage.listRuns(session.id) : [];
      result({ dbPath: storage.dbPath, controlMode, session, runs });
    } finally {
      storage.close();
    }
  } catch (err) {
    result({ dbPath: null, controlMode, session: null, runs: [], error: errorMessage(err) });
  }
}

void main();
