import type { BackgroundJob } from "../types";
import { t } from "./i18n";

export function parseBackgroundJobs(data: unknown): BackgroundJob[] {
  if (typeof data !== "object" || data === null || !("jobs" in data) || !Array.isArray(data.jobs)) return [];
  const jobs: BackgroundJob[] = [];
  for (const item of data.jobs) {
    if (typeof item !== "object" || item === null) continue;
    if (!("id" in item) || typeof item.id !== "string" || !item.id) continue;
    if (!("label" in item) || typeof item.label !== "string") continue;
    if (!("startTime" in item) || typeof item.startTime !== "number" || !Number.isFinite(item.startTime)) continue;
    const job: BackgroundJob = { id: item.id, label: item.label, startTime: item.startTime };
    if ("intent" in item && typeof item.intent === "string" && item.intent.trim()) {
      job.intent = item.intent.trim();
    }
    jobs.push(job);
  }
  return jobs;
}

export function sameBackgroundJobs(a: BackgroundJob[], b: BackgroundJob[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((job, index) => {
    const other = b[index];
    return (
      job.id === other.id &&
      job.label === other.label &&
      job.intent === other.intent &&
      job.startTime === other.startTime
    );
  });
}

export function backgroundJobTitle(job: BackgroundJob): string {
  const intent = job.intent?.trim();
  if (!intent) return job.label.trim() || t("后台任务");
  const separator = intent.search(/:(?=\s|$)/);
  return separator > 0 ? intent.slice(0, separator).trim() || intent : intent;
}
