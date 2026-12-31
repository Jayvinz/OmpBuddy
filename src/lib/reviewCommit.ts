export type ReviewPriority = "P0" | "P1" | "P2" | "P3";

export interface ReviewFinding {
  title: string;
  body: string;
  priority: ReviewPriority;
  confidence: number;
  filePath: string;
  lineStart: number;
  lineEnd: number;
}

export interface ReviewVerdict {
  overallCorrectness: "correct" | "incorrect";
  explanation: string;
  confidence: number;
  findings: ReviewFinding[];
}

export interface CommitSuggestionCommit {
  index: number;
  message: string;
  changes: string[];
}

export interface CommitSuggestion {
  mode: "single" | "split" | "none" | "unknown";
  commits: CommitSuggestionCommit[];
  warnings: string[];
  raw: string;
}

interface VerdictState {
  overall?: "correct" | "incorrect";
  explanation: string;
  confidence?: number;
  findings: ReviewFinding[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizePriority(value: unknown): ReviewPriority | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3) {
    return `P${value}` as ReviewPriority;
  }
  if (typeof value === "string") {
    const match = /^p?([0-3])$/i.exec(value.trim());
    if (match) return `P${match[1]}` as ReviewPriority;
  }
  return null;
}

function normalizeConfidence(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.min(1, Math.max(0, value));
}

function parseFinding(value: unknown): ReviewFinding | null {
  if (!isRecord(value)) return null;
  const title = typeof value.title === "string" ? value.title.trim() : "";
  const body = typeof value.body === "string" ? value.body.trim() : "";
  const fileRaw = value.file_path ?? value.filePath ?? value.path;
  const filePath = typeof fileRaw === "string" ? fileRaw.trim() : "";
  const priority = normalizePriority(value.priority);
  if (!title || !body || !filePath || priority === null) return null;
  const lineStart =
    typeof value.line_start === "number" && Number.isFinite(value.line_start)
      ? value.line_start
      : typeof value.lineStart === "number" && Number.isFinite(value.lineStart)
        ? value.lineStart
        : 0;
  const lineEnd =
    typeof value.line_end === "number" && Number.isFinite(value.line_end)
      ? value.line_end
      : typeof value.lineEnd === "number" && Number.isFinite(value.lineEnd)
        ? value.lineEnd
        : lineStart;
  return {
    title,
    body,
    priority,
    confidence: normalizeConfidence(value.confidence) ?? 0,
    filePath,
    lineStart,
    lineEnd,
  };
}

function addFindings(data: unknown, state: VerdictState): void {
  const items = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data.findings)
      ? data.findings
      : [data];
  for (const item of items) {
    const finding = parseFinding(item);
    if (finding) state.findings.push(finding);
  }
}

function applyVerdictObject(value: Record<string, unknown>, state: VerdictState): void {
  const correctness = value.overall_correctness ?? value.overallCorrectness;
  if (correctness === "correct" || correctness === "incorrect") state.overall = correctness;
  if (typeof value.explanation === "string" && value.explanation.trim()) state.explanation = value.explanation.trim();
  const confidence = normalizeConfidence(value.confidence);
  if (confidence !== null) state.confidence = confidence;
  if (Array.isArray(value.findings)) addFindings(value.findings, state);
}

function applyYieldRecords(records: unknown, state: VerdictState): void {
  const list = Array.isArray(records) ? records : isRecord(records) ? [records] : [];
  for (const record of list) {
    if (!isRecord(record) || record.status === "aborted") continue;
    const labels =
      typeof record.type === "string"
        ? [record.type]
        : Array.isArray(record.type)
          ? record.type.filter((label): label is string => typeof label === "string")
          : [];
    const data = record.data;
    if (labels.length === 0) {
      if (isRecord(data)) applyVerdictObject(data, state);
      continue;
    }
    for (const label of labels) {
      if (label === "findings") addFindings(data, state);
      else if (label === "overall_correctness") {
        const value = isRecord(data) ? data.overall_correctness : data;
        if (value === "correct" || value === "incorrect") state.overall = value;
      } else if (label === "explanation") {
        const value = isRecord(data) ? data.explanation : data;
        if (typeof value === "string" && value.trim()) state.explanation = value.trim();
      } else if (label === "confidence") {
        const confidence = normalizeConfidence(isRecord(data) ? data.confidence : data);
        if (confidence !== null) state.confidence = confidence;
      }
    }
    if (isRecord(data) && labels.some((label) => !["findings", "overall_correctness", "explanation", "confidence"].includes(label))) {
      applyVerdictObject(data, state);
    }
  }
}

function finishVerdict(state: VerdictState): ReviewVerdict | null {
  if (!state.overall && state.findings.length === 0) return null;
  return {
    overallCorrectness: state.overall ?? (state.findings.length > 0 ? "incorrect" : "correct"),
    explanation: state.explanation,
    confidence: state.confidence ?? 0,
    findings: state.findings,
  };
}

function parseJsonRecord(text: string): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const candidates = [trimmed];
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start >= 0 && end > start && (start !== 0 || end !== trimmed.length - 1)) {
    candidates.push(trimmed.slice(start, end + 1));
  }
  for (const candidate of candidates) {
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (isRecord(parsed)) return parsed;
    } catch {
      // try next candidate
    }
  }
  return null;
}

function parseDirectReview(value: unknown): ReviewVerdict | null {
  const state: VerdictState = { explanation: "", findings: [] };
  if (Array.isArray(value)) {
    applyYieldRecords(value, state);
  } else if (isRecord(value)) {
    if (Array.isArray(value.results)) {
      for (const result of value.results) {
        if (!isRecord(result)) continue;
        const structured = result.structuredOutput;
        if (isRecord(structured)) {
          applyVerdictObject(structured, state);
          if (isRecord(structured.data)) applyVerdictObject(structured.data, state);
        }
        const extracted = result.extractedToolData;
        if (isRecord(extracted)) applyYieldRecords(extracted.yield, state);
        if (typeof result.output === "string") {
          const parsed = parseJsonRecord(result.output);
          if (parsed) applyVerdictObject(parsed, state);
        }
        applyVerdictObject(result, state);
      }
    } else if (isRecord(value.extractedToolData)) {
      applyYieldRecords(value.extractedToolData.yield, state);
    } else if (value.yield !== undefined) {
      applyYieldRecords(value.yield, state);
    } else {
      applyVerdictObject(value, state);
    }
  }
  return finishVerdict(state);
}

/** Extract reviewer verdict/findings from task tool details (yield sections) or JSON output text. */
export function parseReviewVerdict(details: unknown, outputText?: string): ReviewVerdict | null {
  const verdicts: ReviewVerdict[] = [];
  if (isRecord(details) && Array.isArray(details.results)) {
    for (const result of details.results) {
      if (!isRecord(result)) continue;
      const state: VerdictState = { explanation: "", findings: [] };
      const structured = result.structuredOutput;
      if (isRecord(structured)) {
        applyVerdictObject(structured, state);
        if (isRecord(structured.data)) applyVerdictObject(structured.data, state);
      }
      const extracted = result.extractedToolData;
      if (isRecord(extracted)) applyYieldRecords(extracted.yield, state);
      if (typeof result.output === "string" && state.findings.length === 0 && !state.overall) {
        const parsed = parseJsonRecord(result.output);
        if (parsed) applyVerdictObject(parsed, state);
      }
      const verdict = finishVerdict(state);
      if (verdict) verdicts.push(verdict);
    }
  }
  if (verdicts.length === 0 && details !== undefined) {
    const direct = parseDirectReview(details);
    if (direct) verdicts.push(direct);
  }
  if (verdicts.length === 0 && outputText) {
    const parsed = parseJsonRecord(outputText);
    if (parsed) {
      const direct = parseDirectReview(parsed);
      if (direct) verdicts.push(direct);
    }
  }
  if (verdicts.length === 0) return null;
  if (verdicts.length === 1) return verdicts[0];
  const findings = verdicts.flatMap((verdict) => verdict.findings);
  const explanation = [...new Set(verdicts.map((verdict) => verdict.explanation).filter(Boolean))].join("\n");
  const confidence = verdicts.reduce((sum, verdict) => sum + verdict.confidence, 0) / verdicts.length;
  return {
    overallCorrectness: verdicts.some((verdict) => verdict.overallCorrectness === "incorrect") ? "incorrect" : "correct",
    explanation,
    confidence,
    findings,
  };
}

/** Parse `omp commit --dry-run` stdout into a read-only single/split suggestion. */
export function parseCommitSuggestionOutput(raw: string): CommitSuggestion {
  const text = raw.replace(/\r\n/g, "\n");
  const warnings = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^(Warning:|⚠)/i.test(line));
  const splitHeader = "Split commit plan (dry run):";
  const splitIndex = text.indexOf(splitHeader);
  if (splitIndex >= 0) {
    const body = text.slice(splitIndex + splitHeader.length);
    const matches = [...body.matchAll(/^Commit (\d+):\s*$/gm)];
    const commits: CommitSuggestionCommit[] = [];
    for (let i = 0; i < matches.length; i += 1) {
      const match = matches[i]!;
      const start = (match.index ?? 0) + match[0].length;
      const end = i + 1 < matches.length ? (matches[i + 1]!.index ?? body.length) : body.length;
      const block = body.slice(start, end).trim();
      const lines = block.split("\n");
      const changesLineIndex = lines.findIndex((line) => line.startsWith("Changes:"));
      let message = block;
      let changes: string[] = [];
      if (changesLineIndex >= 0) {
        message = lines.slice(0, changesLineIndex).join("\n").trim();
        const changesText = lines
          .slice(changesLineIndex)
          .join("\n")
          .replace(/^Changes:\s*/, "")
          .split("\n")[0]!
          .trim();
        if (changesText) {
          const summaryParts = changesText
            .split(/,\s+(?=[^,]+?\s\((?:all|hunks|lines)\b)/)
            .map((change) => change.trim())
            .filter(Boolean);
          changes =
            summaryParts.length > 1 || /\s\((?:all|hunks|lines)\b/.test(changesText)
              ? summaryParts
              : changesText
                  .split(/,\s+/)
                  .map((change) => change.trim())
                  .filter(Boolean);
        }
      }
      if (message) commits.push({ index: Number(match[1]), message, changes });
    }
    if (commits.length > 0) return { mode: "split", commits, warnings, raw };
  }
  const singleHeader = "Generated commit message:";
  const singleIndex = text.indexOf(singleHeader);
  if (singleIndex >= 0) {
    const message = text.slice(singleIndex + singleHeader.length).trim();
    if (message) return { mode: "single", commits: [{ index: 1, message, changes: [] }], warnings, raw };
  }
  if (/No changes to commit/i.test(text)) return { mode: "none", commits: [], warnings, raw };
  return { mode: "unknown", commits: [], warnings, raw };
}
