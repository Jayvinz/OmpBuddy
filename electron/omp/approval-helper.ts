/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/omp/approval-helper.js).
 * Lists and clears the vendored omp approval cache SQLite store without reimplementing its schema in Electron main.
 */
import * as fs from "node:fs";
import * as path from "node:path";

const MARKER = "__OB_APPROVAL__";
const BUSY_TIMEOUT_MS = 5000;

interface HelperRequest {
  action?: string;
  agentDir?: string;
}

interface SqliteDb {
  query(sql: string): { all(): unknown[] };
  run(sql: string): { changes: number | bigint };
  close(): void;
}

function result(payload: unknown): void {
  process.stdout.write(`\n${MARKER}${JSON.stringify(payload)}\n`);
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isNoSuchTable(err: unknown): boolean {
  return errorMessage(err).toLowerCase().includes("no such table");
}

async function openDb(filePath: string, options: { readonly?: boolean; readwrite?: boolean }): Promise<SqliteDb> {
  // Static import cannot work: this helper runs under Bun, while tsc compiles against Electron/Node types.
  const moduleName = "bun:sqlite";
  const sqlite = (await import(moduleName)) as {
    Database: new (file: string, options?: { readonly?: boolean; readwrite?: boolean }) => SqliteDb;
  };
  return new sqlite.Database(filePath, options);
}

function closeDb(db: SqliteDb | undefined): void {
  try {
    db?.close();
  } catch {
    // Closing is best-effort; the connection is going away with the helper process anyway.
  }
}

async function listGrants(filePath: string): Promise<void> {
  if (!fs.existsSync(filePath)) {
    result({ ok: true, grants: [] });
    return;
  }
  let db: SqliteDb | undefined;
  try {
    db = await openDb(filePath, { readonly: true });
    const rows = db.query("SELECT key, tool, approved_at FROM grants ORDER BY approved_at DESC").all();
    const grants = rows
      .filter(isRecord)
      .map((row) => ({
        key: typeof row.key === "string" ? row.key : "",
        tool: typeof row.tool === "string" ? row.tool : "",
        approvedAt: typeof row.approved_at === "string" ? row.approved_at : "",
      }))
      .filter((row) => row.key.length > 0);
    result({ ok: true, grants });
  } catch (err) {
    if (isNoSuchTable(err)) {
      result({ ok: true, grants: [] });
      return;
    }
    result({ ok: false, error: errorMessage(err) });
  } finally {
    closeDb(db);
  }
}

async function clearGrants(filePath: string): Promise<void> {
  if (!fs.existsSync(filePath)) {
    result({ ok: true, cleared: 0 });
    return;
  }
  let db: SqliteDb | undefined;
  try {
    db = await openDb(filePath, { readwrite: true });
    db.run(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    const info = db.run("DELETE FROM grants");
    result({ ok: true, cleared: Number(info.changes ?? 0) });
  } catch (err) {
    if (isNoSuchTable(err)) {
      result({ ok: true, cleared: 0 });
      return;
    }
    result({ ok: false, error: errorMessage(err) });
  } finally {
    closeDb(db);
  }
}

async function main(): Promise<void> {
  let request: HelperRequest = {};
  try {
    const raw = fs.readFileSync(0, "utf8").trim();
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    if (!isRecord(parsed)) {
      result({ ok: false, error: "invalid request" });
      return;
    }
    request = {
      action: typeof parsed.action === "string" ? parsed.action : undefined,
      agentDir: typeof parsed.agentDir === "string" ? parsed.agentDir : undefined,
    };
  } catch (err) {
    result({ ok: false, error: `invalid request: ${errorMessage(err)}` });
    return;
  }
  const agentDir = request.agentDir?.trim() ?? "";
  if (!agentDir) {
    result({ ok: false, error: "agentDir is required" });
    return;
  }
  const filePath = path.join(agentDir, "approval-cache.db");
  if (request.action === "list") {
    await listGrants(filePath);
  } else if (request.action === "clear") {
    await clearGrants(filePath);
  } else {
    result({ ok: false, error: `unknown action: ${String(request.action)}` });
  }
}

void main();
