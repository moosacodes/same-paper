import { CONDITIONS, deltaE00, toLab, type Condition } from "../engine/color.ts";
import { answer, TooCloseError, UnreadableError } from "../engine/read.ts";
import { repairAndRetest } from "../engine/repair.ts";
import { applyCondition, examine, makeTwin, readFigure, type Reading } from "../engine/twin.ts";
import type { Answer, FigureSpec, Raster, Reason, Verdict } from "../engine/types.ts";

export const ALL: Condition[] = ["color", "gray", "protan", "deutan", "tritan"];

/** Two papers to put side by side. Paper B is paper A with two key entries exchanged. */
export interface Papers {
  verdict: Verdict;
  reason: Reason;
  detail: string;
  pair: [string, string];
  a: Raster; b: Raster;
  /** The same two papers as the reader sees them. */
  seenA: Raster; seenB: Raster;
  answerA?: Answer; answerB?: Answer;
}

export interface Repaired { papers: Papers; passed: boolean; unmarked: string[]; verdicts: Partial<Record<Condition, Verdict>> }

const attempt = (f: () => Answer): Answer | undefined => {
  try { return f(); } catch (e) {
    if (e instanceof TooCloseError || e instanceof UnreadableError) return undefined;
    throw e;
  }
};
const same = (x?: Answer, y?: Answer) => JSON.stringify(x) === JSON.stringify(y);

/** Runs the engine, and always produces a second paper, even when the question turns out to be safe. */
export function inspect(im: Raster, spec: FigureSpec, condition: Condition, close = 0, wanted?: [string, string]): Papers {
  const reading: Reading = readFigure(im, spec, close), { swatches, measured } = reading;
  const result = examine(im, spec, condition, close, reading);
  const labels = spec.series.map((s) => s.label), identity = labels.map((_, i) => i);
  const read = ([i, j]: [number, number]) => {
    const order = [...identity];
    [order[i], order[j]] = [j, i];
    return attempt(() => answer(spec, measured, order));
  };
  const original = attempt(() => answer(spec, measured, identity));
  let pair = wanted?.map((w) => labels.indexOf(w)) as [number, number] | undefined;
  pair ??= result.twin?.pair;
  if (!pair) {
    // Nothing failed, so show the strongest challenge: the closest pair, preferring one that changes the answer.
    const view = CONDITIONS[condition][0], seen = swatches.map((s) => toLab(...view(...s.color)));
    let best = Infinity;
    for (const i of identity) for (const j of identity) if (i < j) {
      const other = read([i, j]);
      const score = deltaE00(seen[i], seen[j]) + (other && !same(other, original) ? 0 : 1000);
      if (score < best) { best = score; pair = [i, j]; }
    }
  }
  const [i, j] = pair!;
  const b = makeTwin(im, swatches[i], swatches[j]), view = CONDITIONS[condition][0];
  return {
    verdict: result.verdict, reason: result.reason, detail: result.detail, pair: [labels[i], labels[j]],
    a: im, b, seenA: applyCondition(im, view), seenB: applyCondition(b, view), answerA: original, answerB: read([i, j]),
  };
}

export function mend(im: Raster, spec: FigureSpec, condition: Condition, pair: [string, string]): Repaired {
  const report = repairAndRetest(im, spec, ALL);
  const verdicts: Repaired["verdicts"] = {};
  for (const r of report.results) verdicts[r.condition] = r.verdict;
  return {
    papers: inspect(report.image, spec, condition, spec.kind === "line" ? 0 : 4, pair),
    passed: report.passed, unmarked: report.unmarked, verdicts,
  };
}
