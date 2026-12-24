const MAX_REFERENCE_LABEL_LENGTH = 999;

interface BacktickRun {
  start: number;
  end: number;
  nextSame: number;
}

interface Segment {
  start: number;
  end: number;
  code: boolean;
}

function normalizeReferenceLabel(label: string): string {
  return label
    .replace(/\\([\\\[\]])/g, "$1")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function parseFenceOpen(line: string): { char: number; length: number } | null {
  let i = 0;

  while (i < line.length && i < 4 && line.charCodeAt(i) === 32) i++;
  if (i > 3) return null;

  const char = line.charCodeAt(i);

  if (char !== 96 && char !== 126) return null;

  let j = i;

  while (j < line.length && line.charCodeAt(j) === char) j++;

  const length = j - i;

  if (length < 3) return null;
  if (char === 96 && line.indexOf("`", j) !== -1) return null;

  return { char, length };
}

function isFenceClose(line: string, fence: { char: number; length: number }): boolean {
  let i = 0;

  while (i < line.length && i < 4 && line.charCodeAt(i) === 32) i++;
  if (i > 3) return false;

  let j = i;

  while (j < line.length && line.charCodeAt(j) === fence.char) j++;

  if (j - i < fence.length) return false;

  for (let k = j; k < line.length; k++) {
    const char = line.charCodeAt(k);

    if (char !== 32 && char !== 9) return false;
  }

  return true;
}

function lineBounds(text: string, start: number): { lineEnd: number; next: number } {
  const newline = text.indexOf("\n", start);

  if (newline === -1) {
    const lineEnd =
      text.length > start && text.charCodeAt(text.length - 1) === 13
        ? text.length - 1
        : text.length;

    return { lineEnd, next: text.length };
  }

  const lineEnd = newline > start && text.charCodeAt(newline - 1) === 13 ? newline - 1 : newline;

  return { lineEnd, next: newline + 1 };
}

function skipFence(text: string, lineStart: number, fence: { char: number; length: number }) {
  const { next } = lineBounds(text, lineStart);
  let pos = next;

  while (pos < text.length) {
    const bounds = lineBounds(text, pos);
    const line = text.slice(pos, bounds.lineEnd);

    pos = bounds.next;

    if (isFenceClose(line, fence)) break;
  }

  return pos;
}

function splitFencedSegments(text: string): Segment[] {
  const segments: Segment[] = [];
  let pos = 0;
  let normalStart = 0;

  while (pos < text.length) {
    const { lineEnd, next } = lineBounds(text, pos);
    const fence = parseFenceOpen(text.slice(pos, lineEnd));

    if (!fence) {
      pos = next;
      continue;
    }

    if (pos > normalStart) {
      segments.push({ start: normalStart, end: pos, code: false });
    }

    const codeStart = pos;

    pos = skipFence(text, pos, fence);
    segments.push({ start: codeStart, end: pos, code: true });
    normalStart = pos;
  }

  if (normalStart < text.length) {
    segments.push({ start: normalStart, end: text.length, code: false });
  }

  return segments;
}

function parseReferenceDefinition(line: string): string | null {
  let i = 0;

  while (i < line.length && i < 4 && line.charCodeAt(i) === 32) i++;
  if (i > 3 || line.charCodeAt(i) !== 91) return null;

  const labelStart = i + 1;
  let j = labelStart;

  while (j < line.length) {
    const char = line.charCodeAt(j);

    if (char === 92) {
      j += 2;
      continue;
    }
    if (char === 91) return null;
    if (char === 93) break;
    j++;
  }

  if (j >= line.length) return null;
  if (line.charCodeAt(j + 1) !== 58) return null;

  const label = line.slice(labelStart, j);

  if (!label.trim()) return null;

  const rest = line.slice(j + 2).trim();

  if (!rest) return null;

  return normalizeReferenceLabel(label);
}

function collectReferenceLabels(text: string): Set<string> {
  const labels = new Set<string>();
  let pos = 0;

  while (pos < text.length) {
    const { lineEnd, next } = lineBounds(text, pos);
    const line = text.slice(pos, lineEnd);
    const fence = parseFenceOpen(line);

    if (fence) {
      pos = skipFence(text, pos, fence);
      continue;
    }

    const label = parseReferenceDefinition(line);

    if (label) labels.add(label);
    pos = next;
  }

  return labels;
}

function buildBacktickRuns(text: string): BacktickRun[] {
  const runs: BacktickRun[] = [];
  const length = text.length;
  let i = 0;

  while (i < length) {
    if (text.charCodeAt(i) !== 96) {
      i++;
      continue;
    }

    let j = i + 1;

    while (j < length && text.charCodeAt(j) === 96) j++;
    runs.push({ start: i, end: j, nextSame: -1 });
    i = j;
  }

  const lastByLength = new Map<number, number>();

  for (let index = runs.length - 1; index >= 0; index--) {
    const run = runs[index];
    const runLength = run.end - run.start;
    const next = lastByLength.get(runLength);

    if (next !== undefined) run.nextSame = next;
    lastByLength.set(runLength, index);
  }

  return runs;
}

function computeDelimiterMatches(
  text: string,
  runs: BacktickRun[] | null,
  needBrackets: boolean,
  needParens: boolean,
): { bracketMatch: Uint32Array | null; parenMatch: Uint32Array | null } {
  const length = text.length;
  const bracketMatch = needBrackets ? new Uint32Array(length) : null;
  const parenMatch = needParens ? new Uint32Array(length) : null;

  if (!bracketMatch && !parenMatch) return { bracketMatch, parenMatch };

  const bracketStack: number[] = [];
  const parenStack: number[] = [];
  let runIndex = 0;
  let i = 0;

  while (i < length) {
    if (runs) {
      while (runIndex < runs.length && runs[runIndex].start < i) runIndex++;

      if (runIndex < runs.length && runs[runIndex].start === i) {
        const run = runs[runIndex];

        if (run.nextSame !== -1) {
          i = runs[run.nextSame].end;
          runIndex = run.nextSame + 1;
          continue;
        }

        i = run.end;
        runIndex++;
        continue;
      }
    }

    const char = text.charCodeAt(i);

    if (char === 92) {
      i += i + 1 < length ? 2 : 1;
      continue;
    }

    if (bracketMatch) {
      if (char === 91) bracketStack.push(i);
      else if (char === 93) {
        const open = bracketStack.pop();

        if (open !== undefined) bracketMatch[open] = i + 1;
      }
    }

    if (parenMatch) {
      if (char === 40) parenStack.push(i);
      else if (char === 41) {
        const open = parenStack.pop();

        if (open !== undefined) parenMatch[open] = i + 1;
      }
    }

    i++;
  }

  return { bracketMatch, parenMatch };
}

function stripImagesFromSegment(
  text: string,
  referenceLabels: Set<string>,
  removedLabels: Set<string>,
): string {
  if (text.indexOf("![") === -1 || text.indexOf("]") === -1) return text;

  const runs = text.indexOf("`") === -1 ? null : buildBacktickRuns(text);
  const needParens = text.indexOf("(") !== -1 && text.indexOf(")") !== -1;
  const { bracketMatch, parenMatch } = computeDelimiterMatches(text, runs, true, needParens);

  if (!bracketMatch) return text;

  const parts: string[] = [];
  const length = text.length;
  let lastCopied = 0;
  let runIndex = 0;
  let i = 0;

  while (i < length) {
    if (runs) {
      while (runIndex < runs.length && runs[runIndex].start < i) runIndex++;

      if (runIndex < runs.length && runs[runIndex].start === i) {
        const run = runs[runIndex];

        if (run.nextSame !== -1) {
          i = runs[run.nextSame].end;
          runIndex = run.nextSame + 1;
          continue;
        }

        i = run.end;
        runIndex++;
        continue;
      }
    }

    const char = text.charCodeAt(i);

    if (char === 92) {
      i += i + 1 < length ? 2 : 1;
      continue;
    }

    if (char === 33 && i + 1 < length && text.charCodeAt(i + 1) === 91) {
      const open = i + 1;
      const altCloseEncoded: number = bracketMatch[open];

      if (altCloseEncoded !== 0) {
        const altClose: number = altCloseEncoded - 1;
        const next = altClose + 1;
        const nextChar = next < length ? text.charCodeAt(next) : 0;
        let replaceEnd = 0;

        if (nextChar === 40) {
          if (parenMatch) {
            const parenCloseEncoded = parenMatch[next];

            if (parenCloseEncoded !== 0) replaceEnd = parenCloseEncoded;
          }
        } else if (nextChar === 91) {
          const labelCloseEncoded = bracketMatch[next];

          if (labelCloseEncoded !== 0) {
            const labelClose = labelCloseEncoded - 1;
            const rawLabelLength = labelClose - next - 1;
            const altLength = altClose - open - 1;
            let labelSource: string | null = null;

            if (rawLabelLength > 0) {
              if (rawLabelLength <= MAX_REFERENCE_LABEL_LENGTH) {
                labelSource = text.slice(next + 1, labelClose);
              }
            } else if (altLength <= MAX_REFERENCE_LABEL_LENGTH) {
              labelSource = text.slice(open + 1, altClose);
            }

            if (labelSource !== null) {
              const label = normalizeReferenceLabel(labelSource);

              if (label && referenceLabels.has(label)) removedLabels.add(label);
            }

            replaceEnd = labelClose + 1;
          }
        } else {
          const altLength = altClose - open - 1;

          if (altLength > 0 && altLength <= MAX_REFERENCE_LABEL_LENGTH) {
            const label = normalizeReferenceLabel(text.slice(open + 1, altClose));

            if (referenceLabels.has(label)) {
              removedLabels.add(label);
              replaceEnd = altClose + 1;
            }
          }
        }

        if (replaceEnd > 0) {
          const alt = text.slice(open + 1, altClose);
          const safeAlt = alt.includes("![") ? alt.replaceAll("![", "[") : alt;

          parts.push(text.slice(lastCopied, i), safeAlt);
          lastCopied = replaceEnd;
          i = replaceEnd;
          continue;
        }
      }

      i++;
      continue;
    }

    i++;
  }

  if (parts.length === 0) return text;

  parts.push(text.slice(lastCopied));
  return parts.join("");
}

function collectUsedReferenceLabelsFromLine(line: string, used: Set<string>): void {
  const pattern = /\[([^\[\]\n]+)\](?:\[([^\[\]\n]*)\])?/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(line)) !== null) {
    const after = line[match.index + match[0].length];

    if (after === "(") continue;

    const label = match[2] ? match[2] : match[1];

    if (label.length <= MAX_REFERENCE_LABEL_LENGTH) {
      used.add(normalizeReferenceLabel(label));
    }
  }
}

function removeUnusedReferenceDefinitions(text: string, removedLabels: Set<string>): string {
  if (removedLabels.size === 0) return text;

  const usedLabels = new Set<string>();
  let pos = 0;

  while (pos < text.length) {
    const { lineEnd, next } = lineBounds(text, pos);
    const line = text.slice(pos, lineEnd);
    const fence = parseFenceOpen(line);

    if (fence) {
      pos = skipFence(text, pos, fence);
      continue;
    }

    if (parseReferenceDefinition(line) === null) {
      collectUsedReferenceLabelsFromLine(line, usedLabels);
    }

    pos = next;
  }

  const parts: string[] = [];
  pos = 0;

  while (pos < text.length) {
    const { lineEnd, next } = lineBounds(text, pos);
    const line = text.slice(pos, lineEnd);
    const fence = parseFenceOpen(line);

    if (fence) {
      const end = skipFence(text, pos, fence);

      parts.push(text.slice(pos, end));
      pos = end;
      continue;
    }

    const definitionLabel = parseReferenceDefinition(line);

    if (
      definitionLabel !== null &&
      removedLabels.has(definitionLabel) &&
      !usedLabels.has(definitionLabel)
    ) {
      pos = next;
      continue;
    }

    parts.push(text.slice(pos, next));
    pos = next;
  }

  return parts.join("");
}

export function stripMarkdownImages(content: string): string {
  if (!content || content.indexOf("![") === -1 || content.indexOf("]") === -1) return content;

  const referenceLabels = collectReferenceLabels(content);
  const removedLabels = new Set<string>();
  const parts: string[] = [];

  for (const segment of splitFencedSegments(content)) {
    if (segment.code) {
      parts.push(content.slice(segment.start, segment.end));
      continue;
    }

    parts.push(
      stripImagesFromSegment(
        content.slice(segment.start, segment.end),
        referenceLabels,
        removedLabels,
      ),
    );
  }

  return removeUnusedReferenceDefinitions(parts.join(""), removedLabels);
}
