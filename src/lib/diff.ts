export interface DiffLine {
  type: "context" | "add" | "del" | "meta";
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DiffHunk {
  header: string;
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface DiffFile {
  oldPath: string;
  newPath: string;
  hunks: DiffHunk[];
}

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

function stripPrefix(value: string): string {
  const trimmed = value.trim();
  if (trimmed === "/dev/null") return trimmed;
  return trimmed.replace(/^[ab]\//, "");
}

export function parseUnifiedDiff(unified: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldLine = 0;
  let newLine = 0;

  for (const rawLine of unified.replace(/\r\n/g, "\n").split("\n")) {
    const line = rawLine;
    if (line.startsWith("diff --git ")) {
      const match = line.match(/^diff --git a\/(.+) b\/(.+)$/);
      file = {
        oldPath: match ? match[1] : "",
        newPath: match ? match[2] : "",
        hunks: [],
      };
      files.push(file);
      hunk = null;
      continue;
    }
    if (!file) continue;
    if (line.startsWith("--- ")) {
      file.oldPath = stripPrefix(line.slice(4));
      hunk = null;
      continue;
    }
    if (line.startsWith("+++ ")) {
      file.newPath = stripPrefix(line.slice(4));
      hunk = null;
      continue;
    }
    const hunkMatch = line.match(HUNK_HEADER);
    if (hunkMatch) {
      const oldStart = Number.parseInt(hunkMatch[1], 10);
      const oldLines = hunkMatch[2] === undefined ? 1 : Number.parseInt(hunkMatch[2], 10);
      const newStart = Number.parseInt(hunkMatch[3], 10);
      const newLines = hunkMatch[4] === undefined ? 1 : Number.parseInt(hunkMatch[4], 10);
      hunk = { header: line, oldStart, oldLines, newStart, newLines, lines: [] };
      file.hunks.push(hunk);
      oldLine = oldStart;
      newLine = newStart;
      continue;
    }
    if (!hunk) continue;
    if (line.startsWith("\\")) {
      hunk.lines.push({ type: "meta", text: line });
      continue;
    }
    if (line.startsWith("+")) {
      hunk.lines.push({ type: "add", text: line.slice(1), newLine });
      newLine += 1;
    } else if (line.startsWith("-")) {
      hunk.lines.push({ type: "del", text: line.slice(1), oldLine });
      oldLine += 1;
    } else if (line.startsWith(" ")) {
      hunk.lines.push({ type: "context", text: line.slice(1), oldLine, newLine });
      oldLine += 1;
      newLine += 1;
    } else if (line === "") {
      // A trailing blank line outside the hunk is ignored; inside a hunk it is a context line only when prefixed.
      continue;
    } else {
      hunk.lines.push({ type: "meta", text: line });
    }
  }
  return files;
}
