export interface AutoresearchMetricRun {
  id: number;
  metric: number | null;
  status: string | null;
  flagged: boolean;
}

export interface AutoresearchChartPoint {
  id: number;
  x: number;
  y: number;
  metric: number;
}

export interface AutoresearchChart {
  points: AutoresearchChartPoint[];
  min: number | null;
  max: number | null;
  baseline: number | null;
  baselineY: number | null;
}

export function loggedAutoresearchRuns<T extends AutoresearchMetricRun>(runs: readonly T[]): T[] {
  return runs
    .filter((run) => run.metric !== null && Number.isFinite(run.metric) && run.status !== null && !run.flagged)
    .slice()
    .sort((a, b) => a.id - b.id);
}

export function autoresearchBaseline(runs: readonly AutoresearchMetricRun[]): number | null {
  const logged = loggedAutoresearchRuns(runs);
  return logged.length > 0 ? (logged[0]!.metric as number) : null;
}

export function autoresearchBest(runs: readonly AutoresearchMetricRun[], direction: "lower" | "higher"): number | null {
  const logged = loggedAutoresearchRuns(runs);
  if (logged.length === 0) return null;
  const values = logged.map((run) => run.metric as number);
  return direction === "higher" ? Math.max(...values) : Math.min(...values);
}

export function formatAutoresearchMetric(value: number | null | undefined, unit?: string): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const text = Number.isInteger(value) ? String(value) : value.toFixed(4).replace(/\.?0+$/, "");
  return unit ? `${text} ${unit}` : text;
}

/** Build normalized SVG coordinates (260x64 viewBox) for the last `maxPoints` logged runs. */
export function autoresearchChart(runs: readonly AutoresearchMetricRun[], maxPoints = 20): AutoresearchChart {
  const allLogged = loggedAutoresearchRuns(runs);
  if (allLogged.length === 0) return { points: [], min: null, max: null, baseline: null, baselineY: null };
  const logged = allLogged.slice(-Math.max(1, maxPoints));
  const values = logged.map((run) => run.metric as number);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const yFor = (value: number) => (span === 0 ? 32 : 54 - ((value - min) / span) * 44);
  const points = logged.map((run, index) => ({
    id: run.id,
    x: logged.length === 1 ? 130 : 10 + (index / (logged.length - 1)) * 240,
    y: yFor(run.metric as number),
    metric: run.metric as number,
  }));
  const baseline = autoresearchBaseline(runs);
  return {
    points,
    min,
    max,
    baseline,
    baselineY: baseline === null ? null : Math.min(54, Math.max(10, yFor(baseline))),
  };
}
