import * as fs from "node:fs";
import * as path from "node:path";
import {
  MAX_RUNS_PER_AUTOMATION,
  isTerminalRunStatus,
  normalizeAutomationRecord,
  normalizeRunRecord,
  type Automation,
  type AutomationRun,
  type AutomationSnapshot,
} from "./schedule";
import { t } from "../i18n";

export interface AutomationsFile {
  version: 1;
  automations: Automation[];
  runs: AutomationRun[];
}

export interface NormalizedAutomationsFile {
  automations: Automation[];
  runs: AutomationRun[];
}

export function normalizeAutomationsFile(raw: unknown): NormalizedAutomationsFile {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { automations: [], runs: [] };
  const rec = raw as Record<string, unknown>;
  const automations: Automation[] = [];
  const seenAutomationIds = new Set<string>();
  if (Array.isArray(rec.automations)) {
    for (const item of rec.automations) {
      const automation = normalizeAutomationRecord(item);
      if (!automation || seenAutomationIds.has(automation.id)) continue;
      seenAutomationIds.add(automation.id);
      automations.push(automation);
    }
  }
  const runs: AutomationRun[] = [];
  const seenRunIds = new Set<string>();
  if (Array.isArray(rec.runs)) {
    for (const item of rec.runs) {
      const run = normalizeRunRecord(item);
      if (!run || seenRunIds.has(run.id) || !seenAutomationIds.has(run.automationId)) continue;
      seenRunIds.add(run.id);
      runs.push(run);
    }
  }
  return { automations, runs: pruneAutomationRuns(runs) };
}

export function pruneAutomationRuns(runs: readonly AutomationRun[], maxPerAutomation = MAX_RUNS_PER_AUTOMATION): AutomationRun[] {
  const byAutomation = new Map<string, AutomationRun[]>();
  for (const run of runs) {
    const list = byAutomation.get(run.automationId);
    if (list) list.push(run);
    else byAutomation.set(run.automationId, [run]);
  }
  const keep = new Set<string>();
  for (const list of byAutomation.values()) {
    const active = list.filter((run) => !isTerminalRunStatus(run.status));
    for (const run of active) keep.add(run.id);
    const remaining = Math.max(0, maxPerAutomation - active.length);
    if (remaining === 0) continue;
    const terminal = list
      .filter((run) => isTerminalRunStatus(run.status))
      .sort((a, b) => b.createdAt - a.createdAt);
    for (const run of terminal.slice(0, remaining)) keep.add(run.id);
  }
  return runs.filter((run) => keep.has(run.id));
}

export class AutomationStore {
  readonly file: string;
  automations: Automation[] = [];
  runs: AutomationRun[] = [];
  recoveryWarning?: string;

  constructor(userDataDir: string) {
    this.file = path.join(userDataDir, "automations.json");
    this.load();
  }

  private load(): void {
    let rawText: string;
    try {
      rawText = fs.readFileSync(this.file, "utf8");
    } catch {
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText) as unknown;
    } catch {
      const backup = `${this.file}.corrupt-${Date.now()}`;
      try {
        fs.renameSync(this.file, backup);
        this.recoveryWarning = t("automations.json 无法读取，已保留原文件为 {value}，当前从空配置开始", { value: path.basename(backup) });
      } catch {
        this.recoveryWarning = t("automations.json 无法读取，当前从空配置开始");
      }
      return;
    }
    const normalized = normalizeAutomationsFile(parsed);
    this.automations = normalized.automations;
    this.runs = normalized.runs;
  }

  findAutomation(id: string): Automation | undefined {
    return this.automations.find((item) => item.id === id);
  }

  findRun(id: string): AutomationRun | undefined {
    return this.runs.find((item) => item.id === id);
  }

  snapshot(pendingUi: AutomationSnapshot["pendingUi"]): AutomationSnapshot {
    return {
      automations: this.automations.map((item) => ({ ...item })),
      runs: [...this.runs].sort((a, b) => b.createdAt - a.createdAt).map((item) => ({ ...item })),
      pendingUi,
      ...(this.recoveryWarning ? { recoveryWarning: this.recoveryWarning } : {}),
    };
  }

  save(): void {
    const ids = new Set(this.automations.map((item) => item.id));
    this.runs = pruneAutomationRuns(this.runs.filter((run) => ids.has(run.automationId)));
    const payload: AutomationsFile = {
      version: 1,
      automations: this.automations,
      runs: this.runs,
    };
    const serialized = `${JSON.stringify(payload, null, 2)}\n`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temp = `${this.file}.tmp`;
    fs.writeFileSync(temp, serialized, "utf8");
    try {
      fs.renameSync(temp, this.file);
    } catch {
      fs.writeFileSync(this.file, serialized, "utf8");
      try {
        fs.rmSync(temp, { force: true });
      } catch {
        /* best-effort cleanup */
      }
    }
  }
}
