import * as fs from "node:fs";
import * as path from "node:path";

export type ProviderHealthStatus = "ok" | "failed" | "skipped";

export interface ProviderHealthRecord {
  status: ProviderHealthStatus;
  code?: string;
  message?: string;
  latencyMs?: number;
  testedAt: string;
  configHash: string;
}

export type ProviderHealthMap = Record<string, ProviderHealthRecord>;

/** Stable window-compatible FNV-1a hash (mirrored in src/lib/modelHealth.ts). */
export function computeProviderFingerprint(value: unknown): string {
  const text = JSON.stringify(value ?? null);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export class ModelHealthStore {
  readonly file: string;

  constructor(userDataDir: string) {
    this.file = path.join(userDataDir, "model-health.json");
  }

  get(): ProviderHealthMap {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, "utf8")) as unknown;
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
      const out: ProviderHealthMap = {};
      for (const [id, entry] of Object.entries(raw as Record<string, unknown>)) {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
        const rec = entry as Record<string, unknown>;
        if (!["ok", "failed", "skipped"].includes(String(rec.status))) continue;
        out[id] = {
          status: rec.status as ProviderHealthStatus,
          ...(typeof rec.code === "string" ? { code: rec.code } : {}),
          ...(typeof rec.message === "string" ? { message: rec.message } : {}),
          ...(typeof rec.latencyMs === "number" ? { latencyMs: rec.latencyMs } : {}),
          testedAt: typeof rec.testedAt === "string" ? rec.testedAt : "",
          configHash: typeof rec.configHash === "string" ? rec.configHash : "",
        };
      }
      return out;
    } catch {
      return {};
    }
  }

  set(id: string, record: Omit<ProviderHealthRecord, "testedAt">): ProviderHealthMap {
    const all = this.get();
    all[id] = { ...record, testedAt: new Date().toISOString() };
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const temp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
      fs.writeFileSync(temp, `${JSON.stringify(all, null, 2)}\n`, "utf8");
      fs.renameSync(temp, this.file);
    } catch {
      /* health persistence is best-effort */
    }
    return all;
  }

  clear(id: string): ProviderHealthMap {
    const all = this.get();
    delete all[id];
    try {
      fs.writeFileSync(this.file, `${JSON.stringify(all, null, 2)}\n`, "utf8");
    } catch {
      /* best-effort */
    }
    return all;
  }
}
