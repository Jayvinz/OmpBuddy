import type { DiffFile, DiffLine } from "../../lib/diff";
import { t } from "../../lib/i18n";

interface DiffViewProps {
  files: DiffFile[];
  mode: "unified" | "split";
  wordWrap: boolean;
}

interface SplitRow {
  old?: DiffLine;
  new?: DiffLine;
}

function buildSplitRows(lines: DiffLine[]): SplitRow[] {
  const rows: SplitRow[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.type === "context") {
      rows.push({ old: line, new: line });
      index += 1;
      continue;
    }
    if (line.type === "del" || line.type === "add") {
      const dels: DiffLine[] = [];
      const adds: DiffLine[] = [];
      while (index < lines.length && (lines[index].type === "del" || lines[index].type === "add")) {
        if (lines[index].type === "del") dels.push(lines[index]);
        else adds.push(lines[index]);
        index += 1;
      }
      const count = Math.max(dels.length, adds.length);
      for (let i = 0; i < count; i += 1) rows.push({ old: dels[i], new: adds[i] });
      continue;
    }
    rows.push({ old: line });
    index += 1;
  }
  return rows;
}

export function DiffView({ files, mode, wordWrap }: DiffViewProps) {
  return (
    <div className={`rp-diff${wordWrap ? " is-wrap" : ""}`}>
      {files.map((file, fileIndex) => (
        <div className="rp-diff-file" key={`${file.oldPath}-${file.newPath}-${fileIndex}`}>
          <div className="rp-diff-file-head">
            <span>{file.newPath || file.oldPath}</span>
            {file.oldPath && file.newPath && file.oldPath !== file.newPath && (
              <span className="rp-diff-old-path">← {file.oldPath}</span>
            )}
          </div>
          {file.hunks.length === 0 && <div className="rp-empty">{t("没有可显示的差异")}</div>}
          {file.hunks.map((hunk, hunkIndex) => (
            <div className="rp-diff-hunk" key={`${hunk.header}-${hunkIndex}`}>
              <div className="rp-diff-hunk-head">{hunk.header}</div>
              {mode === "unified" ? (
                <div className="rp-diff-lines">
                  {hunk.lines.map((line, lineIndex) => (
                    <div className={`rp-diff-line is-${line.type}`} key={lineIndex}>
                      <span className="rp-diff-ln">{line.oldLine ?? ""}</span>
                      <span className="rp-diff-ln">{line.newLine ?? ""}</span>
                      <span className="rp-diff-sign">
                        {line.type === "add" ? "+" : line.type === "del" ? "-" : line.type === "context" ? " " : ""}
                      </span>
                      <span className="rp-diff-text">{line.text || " "}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rp-diff-split">
                  {buildSplitRows(hunk.lines).map((row, rowIndex) => (
                    <div className="rp-diff-split-row" key={rowIndex}>
                      <div className={`rp-diff-split-cell is-old${row.old?.type === "del" ? " is-del" : ""}${row.old?.type === "context" ? " is-context" : ""}`}>
                        <span className="rp-diff-ln">{row.old?.oldLine ?? ""}</span>
                        <span className="rp-diff-text">{row.old ? row.old.text || " " : " "}</span>
                      </div>
                      <div className={`rp-diff-split-cell is-new${row.new?.type === "add" ? " is-add" : ""}${row.new?.type === "context" ? " is-context" : ""}`}>
                        <span className="rp-diff-ln">{row.new?.newLine ?? ""}</span>
                        <span className="rp-diff-text">{row.new ? row.new.text || " " : " "}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
