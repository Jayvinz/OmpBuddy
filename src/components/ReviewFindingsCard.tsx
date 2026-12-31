import { useState } from "react";
import { AlertTriangle, ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import type { Toast } from "../types";
import type { ReviewFinding, ReviewPriority, ReviewVerdict } from "../lib/reviewCommit";
import { Markdown } from "./Markdown";
import { t } from "../lib/i18n";

interface ReviewFindingsCardProps {
  verdict: ReviewVerdict;
  onOpenInternalUrl?: (url: string) => boolean;
  onToast?: (kind: Toast["kind"], message: string, title?: string) => void;
}

const PRIORITY_RANK: Record<ReviewPriority, number> = { P0: 0, P1: 1, P2: 2, P3: 3 };

function formatConfidence(confidence: number): string {
  return `${Math.round(Math.max(0, Math.min(1, confidence)) * 100)}%`;
}

function formatLocation(finding: ReviewFinding): string {
  if (finding.lineStart <= 0) return finding.filePath;
  return finding.lineEnd > finding.lineStart
    ? `${finding.filePath}:${finding.lineStart}-${finding.lineEnd}`
    : `${finding.filePath}:${finding.lineStart}`;
}

export function ReviewFindingsCard({ verdict, onOpenInternalUrl, onToast }: ReviewFindingsCardProps) {
  const [open, setOpen] = useState(true);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const findings = [...verdict.findings].sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority] || b.confidence - a.confidence,
  );
  const correct = verdict.overallCorrectness === "correct";
  return (
    <section className="review-card" aria-label={t("Review 结果")}>
      <button type="button" className="review-head" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {correct ? <ShieldCheck size={14} /> : <AlertTriangle size={14} />}
        <span className="review-title">{t("Review 结果")}</span>
        <span className={`review-verdict ${correct ? "is-correct" : "is-incorrect"}`}>
          {correct ? t("通过") : t("需修改")}
        </span>
        <span className="review-confidence" title={t("verdict 置信度")}>
          {t("置信度")}{formatConfidence(verdict.confidence)}
        </span>
        <span className="review-count">{t("{count} 项发现", { count: findings.length })}</span>
        <span className="review-arrow">{open ? <ChevronUp size={14} /> : <ChevronDown size={14} />}</span>
      </button>
      {open && (
        <div className="review-body">
          {verdict.explanation && <div className="review-explanation">{verdict.explanation}</div>}
          {findings.length === 0 ? (
            <div className="review-empty">{correct ? t("未发现问题") : t("没有结构化 finding")}</div>
          ) : (
            <div className="review-findings">
              {findings.map((finding) => {
                const key = `${finding.filePath}:${finding.lineStart}:${finding.title}`;
                const long = finding.body.length > 260 || finding.body.includes("\n");
                const isExpanded = expanded[key] === true;
                return (
                  <article className="review-finding" key={key}>
                    <div className="review-finding-head">
                      <span className={`review-priority is-${finding.priority.toLowerCase()}`}>{finding.priority}</span>
                      <span className="review-finding-title">{finding.title}</span>
                      <span className="review-finding-conf" title={t("finding 置信度")}>
                        {formatConfidence(finding.confidence)}
                      </span>
                    </div>
                    <div className="review-finding-loc" title={formatLocation(finding)}>
                      {formatLocation(finding)}
                    </div>
                    <div className={`review-finding-body ${long && !isExpanded ? "is-collapsed" : ""}`}>
                      <Markdown text={finding.body} onOpenInternalUrl={onOpenInternalUrl} onToast={onToast} />
                    </div>
                    {long && (
                      <button
                        type="button"
                        className="review-expand-btn"
                        onClick={() => setExpanded((prev) => ({ ...prev, [key]: !isExpanded }))}
                      >
                        {isExpanded ? t("收起") : t("展开全文")}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
